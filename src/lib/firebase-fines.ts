import { getAuth } from "@react-native-firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  where,
} from "@react-native-firebase/firestore";

import type { StatusTagihanDenda, TagihanDenda } from "@/types/siprak";

const db = getFirestore();
const ENDPOINT = process.env.EXPO_PUBLIC_SIPRAK_API_URL?.replace(/\/+$/, "");

export type MetodeBayarDuitku = { code: string; name: string; fee: number };
export type TransaksiDenda = {
  id: string;
  merchantOrderId: string;
  reference?: string;
  amount: number;
  paymentMethod: string;
  status: "menunggu" | "lunas" | "gagal" | "memproses";
  createdAt: string;
  updatedAt: string;
};
export type RiwayatDendaAslab = {
  id: string;
  jenis: "tagihan" | "pembayaran";
  namaPraktikan: string;
  nim: string;
  namaKelas: string;
  namaPraktikum: string;
  pertemuan: number;
  amount: number;
  status: string;
  paymentMethod?: string;
  updatedAt: string;
};

function stringField(value: unknown) {
  return typeof value === "string" ? value : "";
}

function statusField(value: unknown): value is StatusTagihanDenda {
  return ["belum_dibayar", "menunggu_pembayaran", "lunas", "gagal"].includes(String(value));
}

function bacaTagihan(id: string, value: Record<string, unknown>): TagihanDenda | null {
  if (
    !statusField(value.status) ||
    typeof value.uid !== "string" ||
    typeof value.kelasId !== "string" ||
    typeof value.praktikumId !== "string" ||
    typeof value.sesiId !== "string" ||
    typeof value.amount !== "number" ||
    typeof value.pertemuan !== "number"
  ) return null;

  return {
    id,
    uid: value.uid,
    kelasId: value.kelasId,
    praktikumId: value.praktikumId,
    sesiId: value.sesiId,
    namaPraktikan: stringField(value.namaPraktikan),
    nim: stringField(value.nim),
    namaKelas: stringField(value.namaKelas),
    namaPraktikum: stringField(value.namaPraktikum),
    pertemuan: value.pertemuan,
    waktuHadir: stringField(value.waktuHadir),
    menitTerlambat: Number(value.menitTerlambat || 0),
    gracePeriodMinutes: Number(value.gracePeriodMinutes || 0),
    amount: value.amount,
    status: value.status,
    createdAt: stringField(value.createdAt),
    updatedAt: stringField(value.updatedAt),
    ...(typeof value.paymentUrl === "string" ? { paymentUrl: value.paymentUrl } : {}),
    ...(typeof value.paymentMethod === "string" ? { paymentMethod: value.paymentMethod } : {}),
    ...(typeof value.merchantOrderId === "string" ? { merchantOrderId: value.merchantOrderId } : {}),
  };
}

export async function ambilTagihanPraktikan(): Promise<TagihanDenda[]> {
  const uid = getAuth().currentUser?.uid;
  if (!uid) throw new Error("Silakan masuk terlebih dahulu.");
  const snapshot = await getDocs(query(collection(db, "denda"), where("uid", "==", uid)));
  return snapshot.docs
    .flatMap((item) => {
      const value = bacaTagihan(item.id, item.data());
      return value ? [value] : [];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function ambilRiwayatTransaksiDenda(invoiceId: string): Promise<TransaksiDenda[]> {
  const invoice = await getDocs(collection(db, "denda", invoiceId, "transaksi"));
  return invoice.docs.map((item) => ({ id: item.id, ...item.data() }) as TransaksiDenda)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function postAutentikasi<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const user = getAuth().currentUser;
  if (!user) throw new Error("Silakan masuk terlebih dahulu.");
  if (!ENDPOINT) throw new Error("Alamat server pembayaran belum diatur pada EXPO_PUBLIC_SIPRAK_API_URL.");
  const token = await user.getIdToken();
  const response = await fetch(`${ENDPOINT}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(result.error || "Permintaan pembayaran gagal.");
  return result;
}

export async function ambilMetodeBayarDuitku(amount: number) {
  const result = await postAutentikasi<{ paymentMethods: MetodeBayarDuitku[] }>("duitkuPaymentMethods", { amount });
  return result.paymentMethods;
}

export async function buatPembayaranDenda(invoiceId: string, paymentMethod: string) {
  const result = await postAutentikasi<{ paymentUrl: string; merchantOrderId: string }>("duitkuCreatePayment", { invoiceId, paymentMethod });
  return result;
}

export async function ambilStatistikDendaAslab() {
  const result = await getDoc(doc(db, "statistikDenda", "aslab"));
  return result.exists() ? result.data() : { jumlahTagihan: 0, totalDenda: 0, totalTerbayar: 0 };
}

export async function ambilRiwayatDendaAslab(): Promise<RiwayatDendaAslab[]> {
  const result = await getDocs(query(
    collection(db, "statistikDenda", "aslab", "riwayat"),
    orderBy("updatedAt", "desc"),
    limit(8),
  ));
  return result.docs.flatMap((item) => {
    const value = item.data();
    if (
      (value.jenis !== "tagihan" && value.jenis !== "pembayaran") ||
      typeof value.namaPraktikan !== "string" ||
      typeof value.namaKelas !== "string" ||
      typeof value.namaPraktikum !== "string" ||
      typeof value.pertemuan !== "number" ||
      typeof value.amount !== "number" ||
      typeof value.status !== "string" ||
      typeof value.updatedAt !== "string"
    ) return [];
    return [{
      id: item.id,
      jenis: value.jenis,
      namaPraktikan: value.namaPraktikan,
      nim: typeof value.nim === "string" ? value.nim : "",
      namaKelas: value.namaKelas,
      namaPraktikum: value.namaPraktikum,
      pertemuan: value.pertemuan,
      amount: value.amount,
      status: value.status,
      ...(typeof value.paymentMethod === "string" ? { paymentMethod: value.paymentMethod } : {}),
      updatedAt: value.updatedAt,
    }];
  });
}
