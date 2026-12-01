const crypto = require("node:crypto");
const path = require("node:path");
const cors = require("cors");
const express = require("express");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || "siprak-95f6f" });

const app = express();
const db = getFirestore();
const PORT = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json({ limit: "32kb" }));
app.use(express.urlencoded({ extended: false }));

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw Object.assign(new Error(`Atur ${name} di file server/.env.`), { status: 500 });
  return value;
}

function publicBackendUrl() {
  return requiredEnv("PUBLIC_BACKEND_URL").replace(/\/+$/, "");
}

function fail(res, status, message) {
  res.status(status).json({ error: message });
}

async function verifiedUid(req) {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer (.+)$/i);
  if (!match) throw Object.assign(new Error("Sesi login tidak valid."), { status: 401 });
  const decoded = await getAuth().verifyIdToken(match[1]);
  return decoded.uid;
}

async function praktikanUid(uid) {
  const profile = await db.doc(`users/${uid}`).get();
  if (!profile.exists) return false;
  const data = profile.data();
  return data.peran === "praktikan" || (Array.isArray(data.roles) && data.roles.includes("praktikan"));
}

function apiBase() {
  return process.env.DUITKU_ENVIRONMENT === "production"
    ? "https://passport.duitku.com/webapi/api/merchant"
    : "https://sandbox.duitku.com/webapi/api/merchant";
}

function hmac(string, apiKey) {
  return crypto.createHmac("sha256", apiKey).update(string).digest("hex");
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left.toLowerCase(), "utf8");
  const b = Buffer.from(right.toLowerCase(), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function duitkuPost(path, body) {
  const response = await fetch(`${apiBase()}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.Message || result.message || `Duitku merespons HTTP ${response.status}.`);
    error.status = 502;
    throw error;
  }
  return result;
}

function paymentMethodsRequest(amount, merchantCode, apiKey) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const datetime = `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
  const signature = hmac(`${merchantCode}${amount}${datetime}`, apiKey);
  return { merchantcode: merchantCode, amount, datetime, signature };
}

app.post("/duitkuPaymentMethods", async (req, res) => {
    if (req.method !== "POST") return fail(res, 405, "Gunakan POST.");
    try {
      const uid = await verifiedUid(req);
      if (!(await praktikanUid(uid))) return fail(res, 403, "Akun ini bukan praktikan.");
      const amount = Number(req.body?.amount);
      if (!Number.isInteger(amount) || amount < 10000) return fail(res, 400, "Nominal transaksi minimal Rp10.000 menurut Duitku.");
      const result = await duitkuPost("/paymentmethod/getpaymentmethod", paymentMethodsRequest(amount, requiredEnv("DUITKU_MERCHANT_CODE"), requiredEnv("DUITKU_API_KEY")));
      if (String(result.responseCode) !== "00" || !Array.isArray(result.paymentFee)) {
        return fail(res, 502, result.responseMessage || "Metode pembayaran Duitku gagal dimuat.");
      }
      res.json({ paymentMethods: result.paymentFee.map((item) => ({ code: item.paymentMethod, name: item.paymentName, fee: Number(item.totalFee || 0) })) });
    } catch (error) {
      fail(res, error.status || 401, error.message || "Permintaan tidak dapat diproses.");
    }
});

app.post("/duitkuCreatePayment", async (req, res) => {
    if (req.method !== "POST") return fail(res, 405, "Gunakan POST.");
    try {
      const uid = await verifiedUid(req);
      if (!(await praktikanUid(uid))) return fail(res, 403, "Akun ini bukan praktikan.");
      const invoiceId = String(req.body?.invoiceId || "");
      const paymentMethod = String(req.body?.paymentMethod || "");
      if (!invoiceId || invoiceId.includes("/") || !paymentMethod) return fail(res, 400, "Tagihan dan metode pembayaran wajib dipilih.");

      const invoiceRef = db.doc(`denda/${invoiceId}`);
      const invoiceSnapshot = await invoiceRef.get();
      if (!invoiceSnapshot.exists || invoiceSnapshot.data().uid !== uid) return fail(res, 404, "Tagihan tidak ditemukan.");
      const invoice = invoiceSnapshot.data();
      if (invoice.status === "lunas") return fail(res, 409, "Tagihan ini sudah lunas.");
      if (invoice.status === "menunggu_pembayaran" && invoice.paymentUrl) {
        return res.json({ paymentUrl: invoice.paymentUrl, merchantOrderId: invoice.merchantOrderId, reused: true });
      }

      const authUser = await getAuth().getUser(uid);
      const profile = (await db.doc(`users/${uid}`).get()).data() || {};
      const amount = Number(invoice.amount);
      if (!Number.isInteger(amount) || amount < 10000) return fail(res, 400, "Nominal denda belum memenuhi minimum transaksi Duitku Rp10.000.");
      const customerEmail = authUser.email || profile.email;
      if (typeof customerEmail !== "string" || customerEmail.length > 50 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
        return fail(res, 400, "Tambahkan email valid ke akun SIPRAK sebelum membayar denda.");
      }
      const merchantCode = requiredEnv("DUITKU_MERCHANT_CODE");
      const apiKey = requiredEnv("DUITKU_API_KEY");
      const merchantOrderId = `SPK-${crypto.randomUUID()}`;
      const returnUrl = `${publicBackendUrl()}/duitkuPaymentReturn?invoiceId=${encodeURIComponent(invoiceId)}`;
      const signature = hmac(`${merchantCode}${merchantOrderId}${amount}`, apiKey);
      const customerName = String(profile.nama || authUser.displayName || "Praktikan").slice(0, 20);
      const payload = {
        merchantCode,
        paymentAmount: amount,
        paymentMethod,
        merchantOrderId,
        productDetails: `Denda ${invoice.namaPraktikum} pertemuan ${invoice.pertemuan}`.slice(0, 255),
        merchantUserInfo: uid,
        customerVaName: customerName || "Praktikan",
        email: customerEmail,
        callbackUrl: `${publicBackendUrl()}/duitkuCallback`,
        returnUrl,
        signature,
        expiryPeriod: 1440,
      };

      const orderRef = db.doc(`duitkuOrders/${merchantOrderId}`);
      await orderRef.create({ invoiceId, uid, amount, paymentMethod, status: "memproses", createdAt: new Date().toISOString() });
      const result = await duitkuPost("/v2/inquiry", payload);
      if (String(result.statusCode) !== "00" || typeof result.paymentUrl !== "string") {
        await orderRef.update({ status: "gagal", updatedAt: new Date().toISOString() });
        return fail(res, 502, result.statusMessage || "Duitku tidak mengembalikan halaman pembayaran.");
      }

      const transactionRef = invoiceRef.collection("transaksi").doc(merchantOrderId);
      const now = new Date().toISOString();
      await db.runTransaction(async (transaction) => {
        const freshInvoice = await transaction.get(invoiceRef);
        if (!freshInvoice.exists || freshInvoice.data().uid !== uid || freshInvoice.data().status === "lunas") {
          throw Object.assign(new Error("Tagihan berubah saat transaksi dibuat."), { status: 409 });
        }
        transaction.set(transactionRef, {
          merchantOrderId,
          reference: result.reference || "",
          amount,
          paymentMethod,
          paymentUrl: result.paymentUrl,
          status: "menunggu",
          createdAt: now,
          updatedAt: now,
        });
        transaction.update(invoiceRef, {
          status: "menunggu_pembayaran",
          paymentUrl: result.paymentUrl,
          paymentMethod,
          merchantOrderId,
          updatedAt: now,
        });
        transaction.update(orderRef, {
          reference: result.reference || "",
          status: "menunggu",
          updatedAt: now,
        });
      });
      res.json({ paymentUrl: result.paymentUrl, merchantOrderId, reused: false });
    } catch (error) {
      fail(res, error.status || 401, error.message || "Transaksi tidak dapat dibuat.");
    }
});

function callbackBody(req) {
  if (typeof req.body === "string") return Object.fromEntries(new URLSearchParams(req.body));
  if (req.body && typeof req.body === "object") return req.body;
  if (req.rawBody) return Object.fromEntries(new URLSearchParams(req.rawBody.toString("utf8")));
  return {};
}

app.post("/duitkuCallback", async (req, res) => {
    if (req.method !== "POST") return res.status(405).send("Method not allowed");
    try {
      const body = callbackBody(req);
      const { merchantCode, amount, merchantOrderId, signature, reference } = body;
      const apiKey = requiredEnv("DUITKU_API_KEY");
      const expectedSignature = hmac(`${merchantCode}${amount}${merchantOrderId}`, apiKey);
      if (
        merchantCode !== requiredEnv("DUITKU_MERCHANT_CODE") ||
        !merchantOrderId ||
        !safeEqual(signature, expectedSignature)
      ) return res.status(400).send("Invalid signature");

      const orderRef = db.doc(`duitkuOrders/${merchantOrderId}`);
      const orderSnapshot = await orderRef.get();
      if (!orderSnapshot.exists) return res.status(404).send("Order not found");
      const order = orderSnapshot.data();
      if (Number(amount) !== order.amount) return res.status(400).send("Invalid amount");

      const verification = await duitkuPost("/transactionStatus", {
        merchantCode: requiredEnv("DUITKU_MERCHANT_CODE"),
        merchantOrderId,
        signature: hmac(`${requiredEnv("DUITKU_MERCHANT_CODE")}${merchantOrderId}`, apiKey),
      });
      if (Number(verification.amount) !== order.amount) return res.status(400).send("Invalid verified amount");

      let status = "menunggu";
      if (String(verification.statusCode) === "00") status = "lunas";
      else if (String(verification.statusCode) === "02") status = "gagal";

      const invoiceRef = db.doc(`denda/${order.invoiceId}`);
      const transactionRef = invoiceRef.collection("transaksi").doc(merchantOrderId);
      const now = new Date().toISOString();
      const changed = await db.runTransaction(async (transaction) => {
        const [freshOrder, freshInvoice] = await Promise.all([transaction.get(orderRef), transaction.get(invoiceRef)]);
        if (!freshOrder.exists || !freshInvoice.exists) throw new Error("Order or invoice missing");
        const currentOrderStatus = freshOrder.data().status;
        if (currentOrderStatus === "lunas" || currentOrderStatus === "gagal") return false;
        const invoiceData = freshInvoice.data();
        if (invoiceData.status === "lunas") {
          transaction.update(orderRef, { status, reference: reference || verification.reference || "", updatedAt: now });
          transaction.set(transactionRef, { status, reference: reference || verification.reference || "", updatedAt: now }, { merge: true });
          transaction.set(db.doc(`statistikDenda/aslab/riwayat/${merchantOrderId}`), {
            jenis: "pembayaran",
            uid: invoiceData.uid,
            namaPraktikan: invoiceData.namaPraktikan,
            nim: invoiceData.nim,
            kelasId: invoiceData.kelasId,
            namaKelas: invoiceData.namaKelas,
            praktikumId: invoiceData.praktikumId,
            namaPraktikum: invoiceData.namaPraktikum,
            sesiId: invoiceData.sesiId,
            pertemuan: invoiceData.pertemuan,
            amount: order.amount,
            paymentMethod: freshOrder.data().paymentMethod || "",
            status,
            reference: reference || verification.reference || "",
            createdAt: freshOrder.data().createdAt || now,
            updatedAt: now,
          }, { merge: true });
          return false;
        }
        const isCurrentInvoiceOrder = invoiceData.merchantOrderId === merchantOrderId;
        transaction.update(orderRef, { status, reference: reference || verification.reference || "", updatedAt: now });
        transaction.set(transactionRef, { status, reference: reference || verification.reference || "", updatedAt: now }, { merge: true });
        transaction.set(db.doc(`statistikDenda/aslab/riwayat/${merchantOrderId}`), {
          jenis: "pembayaran",
          uid: invoiceData.uid,
          namaPraktikan: invoiceData.namaPraktikan,
          nim: invoiceData.nim,
          kelasId: invoiceData.kelasId,
          namaKelas: invoiceData.namaKelas,
          praktikumId: invoiceData.praktikumId,
          namaPraktikum: invoiceData.namaPraktikum,
          sesiId: invoiceData.sesiId,
          pertemuan: invoiceData.pertemuan,
          amount: order.amount,
          paymentMethod: freshOrder.data().paymentMethod || "",
          status,
          reference: reference || verification.reference || "",
          createdAt: freshOrder.data().createdAt || now,
          updatedAt: now,
        }, { merge: true });
        if (status === "lunas" || isCurrentInvoiceOrder) {
          transaction.update(invoiceRef, {
            status: status === "lunas" ? "lunas" : status === "gagal" ? "gagal" : "menunggu_pembayaran",
            updatedAt: now,
          });
        }
        if (status === "lunas") {
          transaction.set(db.doc("statistikDenda/aslab"), {
            totalTerbayar: FieldValue.increment(order.amount),
            updatedAt: now,
          }, { merge: true });
        }
        return status === "lunas" || (status === "gagal" && isCurrentInvoiceOrder);
      });
      if (changed && (status === "lunas" || status === "gagal")) {
        const invoice = (await invoiceRef.get()).data();
        await sendPaymentStatusPush(invoice, status, order.invoiceId).catch((error) => console.warn("Notifikasi status pembayaran gagal dikirim:", error));
      }
      res.status(200).send("SUCCESS");
    } catch (error) {
      console.error("Duitku callback gagal diverifikasi:", error);
      res.status(500).send("ERROR");
    }
});

app.get("/duitkuPaymentReturn", (req, res) => {
  const invoiceId = String(req.query.invoiceId || "");
  const deepLink = `siprak:///praktikan/tagihan?invoiceId=${encodeURIComponent(invoiceId)}`;
  res.set("content-type", "text/html; charset=utf-8").status(200).send(
    `<!doctype html><html lang="id"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kembali ke SIPRAK</title><body style="font-family:system-ui;max-width:480px;margin:18vh auto;padding:24px;text-align:center"><h2>Pembayaran sedang diverifikasi</h2><p>Status resmi diperbarui dari callback Duitku.</p><a href="${deepLink}" style="display:block;padding:16px;background:#174a78;color:#fff;border-radius:12px;text-decoration:none;font-weight:700">Kembali ke SIPRAK</a></body></html>`,
  );
});

async function sendBillPush(kelasId, praktikumId, uid, invoiceId, amount) {
  const tokens = await db.collection(`kelas/${kelasId}/praktikum/${praktikumId}/pushTokens`).where("uid", "==", uid).get();
  const unique = [...new Set(tokens.docs.map((doc) => doc.data().token).filter((token) => typeof token === "string"))];
  for (let start = 0; start < unique.length; start += 100) {
    const batch = unique.slice(start, start + 100).map((to) => ({
      to,
      title: "Tagihan denda baru",
      body: `Tagihan keterlambatan sebesar Rp${Number(amount).toLocaleString("id-ID")} telah dibuat.`,
      sound: "default",
      channelId: "siprak",
      data: { type: "tagihan_denda", invoiceId },
    }));
    await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(batch),
    });
  }
}

async function sendPaymentStatusPush(invoice, status, invoiceId) {
  if (!invoice) return;
  const tokens = await db.collection(`kelas/${invoice.kelasId}/praktikum/${invoice.praktikumId}/pushTokens`).where("uid", "==", invoice.uid).get();
  const unique = [...new Set(tokens.docs.map((doc) => doc.data().token).filter((token) => typeof token === "string"))];
  const paid = status === "lunas";
  const messages = unique.map((to) => ({
    to,
    title: paid ? "Pembayaran denda berhasil" : "Pembayaran denda gagal",
    body: paid ? "Pembayaranmu telah diverifikasi Duitku." : "Pembayaran belum berhasil. Buka tagihan untuk mencoba kembali.",
    sound: "default",
    channelId: "siprak",
    data: { type: "tagihan_denda", invoiceId },
  }));
  for (let start = 0; start < messages.length; start += 100) {
    await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(messages.slice(start, start + 100)),
    });
  }
}

async function processLateFeeForAttendance(attendanceSnapshot, identifiers) {
    const { kelasId, praktikumId, sesiId, praktikanUid } = identifiers;
    const sessionRef = db.doc(`kelas/${kelasId}/praktikum/${praktikumId}/sesi/${sesiId}`);
    const practicumRef = db.doc(`kelas/${kelasId}/praktikum/${praktikumId}`);
    const memberRef = db.doc(`kelas/${kelasId}/praktikum/${praktikumId}/anggota/${praktikanUid}`);
    const [sessionSnapshot, practicumSnapshot, memberSnapshot] = await Promise.all([sessionRef.get(), practicumRef.get(), memberRef.get()]);
    if (!sessionSnapshot.exists || !practicumSnapshot.exists || !memberSnapshot.exists) return;
    const session = sessionSnapshot.data();
    const practicum = practicumSnapshot.data();
    const member = memberSnapshot.data();
    const grace = practicum.gracePeriodMinutes;
    const amount = practicum.lateFeeAmount;
    if (!Number.isInteger(grace) || grace < 0 || !Number.isInteger(amount) || amount < 10000) {
      console.warn("Kebijakan denda belum diatur untuk praktikum", { kelasId, praktikumId });
      return;
    }
    if (member.status !== "aktif" || session.status !== "dibuka") return;

    const attendedAt = attendanceSnapshot.createTime.toDate();
    const sessionStart = new Date(`${session.tanggal}T${session.jamMulai}:00+07:00`);
    const lateAfter = sessionStart.getTime() + grace * 60_000;
    if (!Number.isFinite(lateAfter) || attendedAt.getTime() <= lateAfter) return;
    const minutesLate = Math.ceil((attendedAt.getTime() - sessionStart.getTime()) / 60_000);
    const invoiceId = `${kelasId}__${praktikumId}__${sesiId}__${praktikanUid}`;
    const invoiceRef = db.doc(`denda/${invoiceId}`);
    const profile = (await db.doc(`users/${praktikanUid}`).get()).data() || {};
    const now = new Date().toISOString();
    const invoice = {
      uid: praktikanUid,
      kelasId,
      praktikumId,
      sesiId,
      namaPraktikan: member.nama || profile.nama || "Praktikan",
      nim: member.nim || profile.nim || "",
      namaKelas: session.kelas || "",
      namaPraktikum: session.praktikum || practicum.nama || "",
      pertemuan: session.pertemuan,
      waktuHadir: attendedAt.toISOString(),
      menitTerlambat: minutesLate,
      gracePeriodMinutes: grace,
      amount,
      status: "belum_dibayar",
      createdAt: now,
      updatedAt: now,
    };
    const created = await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(invoiceRef);
      if (existing.exists) return false;
      transaction.create(invoiceRef, invoice);
      transaction.set(db.doc("statistikDenda/aslab"), {
        jumlahTagihan: FieldValue.increment(1),
        totalDenda: FieldValue.increment(amount),
        updatedAt: now,
      }, { merge: true });
      transaction.set(db.doc(`statistikDenda/aslab/riwayat/tagihan__${invoiceId}`), {
        jenis: "tagihan",
        uid: praktikanUid,
        namaPraktikan: invoice.namaPraktikan,
        nim: invoice.nim,
        kelasId,
        namaKelas: invoice.namaKelas,
        praktikumId,
        namaPraktikum: invoice.namaPraktikum,
        sesiId,
        pertemuan: invoice.pertemuan,
        amount,
        status: "belum_dibayar",
        createdAt: now,
        updatedAt: now,
      }, { merge: true });
      return true;
    });
    if (created) {
      await sendBillPush(kelasId, praktikumId, praktikanUid, invoiceId, amount).catch((error) => console.warn("Notifikasi tagihan gagal dikirim:", error));
    }
}

function startAttendanceListener() {
  return db.collectionGroup("presensi").onSnapshot((snapshot) => {
    for (const change of snapshot.docChanges()) {
      if (change.type !== "added") continue;
      const segments = change.doc.ref.path.split("/");
      if (
        segments.length !== 8 ||
        segments[0] !== "kelas" ||
        segments[2] !== "praktikum" ||
        segments[4] !== "sesi" ||
        segments[6] !== "presensi"
      ) continue;

      void processLateFeeForAttendance(change.doc, {
        kelasId: segments[1],
        praktikumId: segments[3],
        sesiId: segments[5],
        praktikanUid: segments[7],
      }).catch((error) => console.error("Gagal memproses tagihan keterlambatan:", error));
    }
  }, (error) => {
    console.error("Listener presensi Firestore terputus:", error);
  });
}

app.get("/health", (_req, res) => res.json({ ok: true }));

let stopAttendanceListener = () => {};
const server = app.listen(PORT, "0.0.0.0", () => {
  console.info(`SIPRAK Express API aktif pada port ${PORT}.`);
  stopAttendanceListener = startAttendanceListener();
});

function shutdown() {
  stopAttendanceListener();
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
