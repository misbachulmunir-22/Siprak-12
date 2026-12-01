import { getAuth } from "@react-native-firebase/auth";
import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from "@react-native-firebase/firestore";

import type { AnggotaKelas, Pengguna, Peran, Praktikum } from "@/types/siprak";

const db = getFirestore();

function uidAsisten(): string {
  const uid = getAuth().currentUser?.uid;
  if (!uid) throw new Error("Silakan masuk terlebih dahulu.");
  return uid;
}

function adalahPeran(value: unknown): value is Peran {
  return value === "praktikan" || value === "asisten" || value === "aslab";
}

type PenugasanPraktikumAsisten = {
  kelasId: string;
  praktikumId: string;
};

function bacaPenugasanPraktikum(value: unknown): PenugasanPraktikumAsisten[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PenugasanPraktikumAsisten[] => {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.kelasId !== "string" ||
      typeof item.praktikumId !== "string"
    ) {
      return [];
    }
    return [{ kelasId: item.kelasId, praktikumId: item.praktikumId }];
  });
}

async function ambilPenugasanPraktikumAsisten(
  uid: string,
): Promise<PenugasanPraktikumAsisten[]> {
  const snapshots = await getDocs(
    collection(db, "users", uid, "penugasanPraktikum"),
  );
  return snapshots.docs.flatMap((snapshot) =>
    bacaPenugasanPraktikum([snapshot.data()]),
  );
}

function bacaPraktikum(
  id: string,
  kelasId: string,
  data: Record<string, unknown>,
): Praktikum | null {
  if (
    data.kelasId !== kelasId ||
    typeof data.nama !== "string" ||
    typeof data.asistenUid !== "string" ||
    typeof data.createdAt !== "string" ||
    typeof data.updatedAt !== "string" ||
    (data.status !== "aktif" && data.status !== "diarsipkan")
  ) {
    return null;
  }

  return {
    id,
    kelasId,
    asistenUids: Array.isArray(data.asistenUids)
      ? data.asistenUids.filter(
          (uid): uid is string => typeof uid === "string",
        )
      : [data.asistenUid],
    nama: data.nama,
    asistenUid: data.asistenUid,
    status: data.status,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    ...(typeof data.gracePeriodMinutes === "number"
      ? { gracePeriodMinutes: data.gracePeriodMinutes }
      : {}),
    ...(typeof data.lateFeeAmount === "number"
      ? { lateFeeAmount: data.lateFeeAmount }
      : {}),
    ...(data.legacyMigrasiSelesai === true
      ? { legacyMigrasiSelesai: true }
      : {}),
  };
}

export async function ambilDaftarAsisten(): Promise<Pengguna[]> {
  uidAsisten();

  const berdasarkanPeranUtama = await getDocs(
    query(collection(db, "users"), where("peran", "==", "asisten")),
  );

  const dokumenUnik = new Map(
    berdasarkanPeranUtama.docs.map(
      (snapshot) => [snapshot.id, snapshot] as const,
    ),
  );

  return [...dokumenUnik.values()]
    .flatMap((snapshot): Pengguna[] => {
      const data = snapshot.data();
      const rolesDariData = Array.isArray(data.roles)
        ? data.roles.filter(adalahPeran)
        : [];
      const roles = [
        ...new Set<Peran>([
          ...(adalahPeran(data.peran) ? [data.peran] : []),
          ...rolesDariData,
        ]),
      ];

      if (typeof data.nama !== "string" || !roles.includes("asisten")) {
        return [];
      }

      return [
        {
          id: snapshot.id,
          nama: data.nama,
          peran: adalahPeran(data.peran) ? data.peran : "asisten",
          roles,
          ...(typeof data.nim === "string" ? { nim: data.nim } : {}),
        },
      ];
    })
    .sort((a, b) => a.nama.localeCompare(b.nama));
}

export function praktikumRef(kelasId: string, praktikumId: string) {
  return doc(db, "kelas", kelasId, "praktikum", praktikumId);
}

export function anggotaPraktikumRef(
  kelasId: string,
  praktikumId: string,
  uid: string,
) {
  return doc(db, "kelas", kelasId, "praktikum", praktikumId, "anggota", uid);
}

export async function ambilPraktikumKelas(
  kelasId: string,
): Promise<Praktikum[]> {
  const uid = uidAsisten();
  const kelasSnapshot = await getDoc(doc(db, "kelas", kelasId));

  if (!kelasSnapshot.exists()) {
    throw new Error("Kelas tidak ditemukan.");
  }

  const koleksiPraktikum = collection(db, "kelas", kelasId, "praktikum");
  const dokumenPraktikum =
    kelasSnapshot.data().asistenUid === uid
      ? (await getDocs(koleksiPraktikum)).docs
      : await Promise.all(
          (await ambilPenugasanPraktikumAsisten(uid))
            .filter((item) => item.kelasId === kelasId)
            .map((item) => getDoc(praktikumRef(kelasId, item.praktikumId))),
        );

  return dokumenPraktikum
    .flatMap((snapshot) =>
      snapshot.exists()
        ? [bacaPraktikum(snapshot.id, kelasId, snapshot.data())].filter(
            (item): item is Praktikum => item !== null,
          )
        : [],
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function ambilPraktikumKelasAslab(
  kelasId: string,
): Promise<Praktikum[]> {
  uidAsisten();

  const hasil = await getDocs(collection(db, "kelas", kelasId, "praktikum"));

  return hasil.docs
    .flatMap((snapshot): Praktikum[] => {
      const data = snapshot.data();

      if (
        data.kelasId !== kelasId ||
        typeof data.nama !== "string" ||
        typeof data.asistenUid !== "string" ||
        typeof data.createdAt !== "string" ||
        typeof data.updatedAt !== "string" ||
        (data.status !== "aktif" && data.status !== "diarsipkan")
      ) {
        return [];
      }

      return [
        {
          id: snapshot.id,
          kelasId,
          asistenUid: data.asistenUid,
          asistenUids: Array.isArray(data.asistenUids)
            ? data.asistenUids.filter(
                (uid): uid is string => typeof uid === "string",
              )
            : [data.asistenUid],
          nama: data.nama,
          status: data.status,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
          ...(typeof data.gracePeriodMinutes === "number"
            ? { gracePeriodMinutes: data.gracePeriodMinutes }
            : {}),
          ...(typeof data.lateFeeAmount === "number"
            ? { lateFeeAmount: data.lateFeeAmount }
            : {}),
          ...(data.legacyMigrasiSelesai === true
            ? { legacyMigrasiSelesai: true }
            : {}),
        } satisfies Praktikum,
      ];
    })
    .sort((a, b) => a.nama.localeCompare(b.nama));
}

export async function ambilSemuaPraktikumAsisten(): Promise<Praktikum[]> {
  const uid = uidAsisten();

  const [kelasPemilik, penugasan] = await Promise.all([
    getDocs(query(collection(db, "kelas"), where("asistenUid", "==", uid))),
    ambilPenugasanPraktikumAsisten(uid),
  ]);

  const dokumenKelas = new Map(
    kelasPemilik.docs.map((kelasDoc) => [kelasDoc.id, kelasDoc] as const),
  );

  const semua = await Promise.all(
    [...dokumenKelas.values()].map(async (kelasDoc) => {
      const isPemilikKelas = kelasDoc.data().asistenUid === uid;
      const courses = await ambilPraktikumKelas(kelasDoc.id);
      const oldName = kelasDoc.data().praktikum;
      const legacyId = `legacy-${kelasDoc.id}`;
      let legacy = courses.find((c) => c.id === legacyId);
      if (
        isPemilikKelas &&
        typeof oldName === "string" &&
        oldName.trim() &&
        !legacy
      ) {
        const now = new Date().toISOString();
        legacy = {
          id: legacyId,
          asistenUids: [uid],
          kelasId: kelasDoc.id,
          nama: oldName,
          asistenUid: uid,
          status:
            kelasDoc.data().status === "diarsipkan" ? "diarsipkan" : "aktif",
          createdAt: now,
          updatedAt: now,
          legacyMigrasiSelesai: false,
        };
        await setDoc(praktikumRef(kelasDoc.id, legacyId), legacy);
        courses.push(legacy);
      }
      if (isPemilikKelas && legacy && legacy.legacyMigrasiSelesai !== true) {
        const now = new Date().toISOString();
        const oldMembers = await getDocs(
          collection(db, "kelas", kelasDoc.id, "anggota"),
        );
        const oldSessions = await getDocs(
          collection(db, "kelas", kelasDoc.id, "sesi"),
        );
        const currentRooms = await getDocs(collection(db, "laboratorium"));
        const roomByName = new Map(
          currentRooms.docs.flatMap((room) =>
            typeof room.data().nama === "string"
              ? [
                  [
                    room.data().nama.trim().toLocaleLowerCase(),
                    room.id,
                  ] as const,
                ]
              : [],
          ),
        );
        await Promise.all(
          oldMembers.docs.map(async (member) => {
            const destination = anggotaPraktikumRef(
              kelasDoc.id,
              legacyId,
              member.id,
            );
            if (!(await getDoc(destination)).exists())
              await setDoc(destination, {
                ...member.data(),
                praktikumId: legacyId,
              });
          }),
        );
        await Promise.all(
          oldSessions.docs.map(async (session) => {
            const source = session.data();
            const roomName =
              typeof source.lab === "string" ? source.lab.trim() : "";
            let ruanganId: string | undefined;
            if (roomName) {
              ruanganId = roomByName.get(roomName.toLocaleLowerCase());
              if (!ruanganId) {
                ruanganId = `legacy-${uid.slice(0, 10)}-${
                  roomName
                    .toLocaleLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, "")
                    .slice(0, 50) || "ruangan"
                }`;
                const roomRef = doc(db, "laboratorium", ruanganId);
                if (!(await getDoc(roomRef)).exists()) {
                  const timestamp = new Date().toISOString();
                  await setDoc(roomRef, {
                    nama: roomName,
                    asistenUid: uid,
                    status: "aktif",
                    createdAt: timestamp,
                    updatedAt: timestamp,
                  });
                }
                roomByName.set(roomName.toLocaleLowerCase(), ruanganId);
              }
            }
            if (ruanganId && typeof source.tanggal === "string") {
              const scheduleRef = doc(
                db,
                "laboratorium",
                ruanganId,
                "jadwal",
                source.tanggal,
              );
              await runTransaction(db, async (transaction) => {
                const schedule = await transaction.get(scheduleRef);
                const reservasi = (
                  schedule.exists() &&
                  schedule.data().reservasi &&
                  typeof schedule.data().reservasi === "object"
                    ? schedule.data().reservasi
                    : {}
                ) as Record<string, unknown>;
                transaction.set(scheduleRef, {
                  tanggal: source.tanggal,
                  reservasi: {
                    ...reservasi,
                    [session.id]: {
                      sesiId: session.id,
                      kelasId: kelasDoc.id,
                      praktikumId: legacyId,
                      jamMulai: source.jamMulai,
                      jamSelesai: source.jamSelesai,
                      status: source.status,
                    },
                  },
                });
              });
            }
            const nestedSession = doc(
              db,
              "kelas",
              kelasDoc.id,
              "praktikum",
              legacyId,
              "sesi",
              session.id,
            );
            const existingNested = await getDoc(nestedSession);
            if (!existingNested.exists())
              await setDoc(nestedSession, {
                ...source,
                ...(ruanganId ? { ruanganId, reservasiId: session.id } : {}),
                kelasId: kelasDoc.id,
                praktikumId: legacyId,
                legacySumber: true,
              });
            else if (
              ruanganId &&
              (typeof existingNested.data().ruanganId !== "string" ||
                typeof existingNested.data().reservasiId !== "string")
            ) {
              await updateDoc(nestedSession, {
                ruanganId,
                reservasiId: session.id,
                updatedAt: new Date().toISOString(),
              });
            }
            for (const subcollectionName of ["presensi", "izin"] as const) {
              const children = await getDocs(
                collection(
                  db,
                  "kelas",
                  kelasDoc.id,
                  "sesi",
                  session.id,
                  subcollectionName,
                ),
              );
              await Promise.all(
                children.docs.map(async (child) => {
                  const destination = doc(
                    db,
                    "kelas",
                    kelasDoc.id,
                    "praktikum",
                    legacyId,
                    "sesi",
                    session.id,
                    subcollectionName,
                    child.id,
                  );
                  if (!(await getDoc(destination)).exists())
                    await setDoc(destination, child.data());
                }),
              );
            }
          }),
        );
        await updateDoc(praktikumRef(kelasDoc.id, legacyId), {
          legacyMigrasiSelesai: true,
          updatedAt: now,
        });
        legacy.legacyMigrasiSelesai = true;
      }
      return courses;
    }),
  );
  const kunciPraktikumPemilik = new Set(
    semua
      .flat()
      .map((praktikum) => `${praktikum.kelasId}/${praktikum.id}`),
  );
  const praktikumDitugaskan = await Promise.all(
    penugasan
      .filter(
        (item) =>
          !kunciPraktikumPemilik.has(`${item.kelasId}/${item.praktikumId}`),
      )
      .map(async (item) => {
        const snapshot = await getDoc(
          praktikumRef(item.kelasId, item.praktikumId),
        );
        return snapshot.exists()
          ? bacaPraktikum(snapshot.id, item.kelasId, snapshot.data())
          : null;
      }),
  );

  return [
    ...semua.flat(),
    ...praktikumDitugaskan.filter(
      (item): item is Praktikum => item !== null,
    ),
  ];
}

/** Membaca seluruh keanggotaan praktikum aktif untuk daftar peserta asisten. */
export async function ambilSemuaAnggotaAktifPraktikum(): Promise<
  AnggotaKelas[]
> {
  uidAsisten();
  const hasil = await getDocs(
    query(collectionGroup(db, "anggota"), where("status", "==", "aktif")),
  );
  return hasil.docs.flatMap((snapshot) => {
    const parts = snapshot.ref.path.split("/");
    if (parts.length !== 6 || parts[0] !== "kelas" || parts[2] !== "praktikum")
      return [];
    const data = snapshot.data();
    if (
      typeof data.uid !== "string" ||
      typeof data.nama !== "string" ||
      typeof data.nim !== "string" ||
      typeof data.joinedAt !== "string"
    )
      return [];
    return [
      {
        uid: data.uid,
        praktikumId: parts[3],
        nama: data.nama,
        nim: data.nim,
        status: "aktif" as const,
        joinedAt: data.joinedAt,
      },
    ];
  });
}

export async function buatPraktikum(
  kelasId: string,
  namaInput: string,
): Promise<Praktikum> {
  const nama = namaInput.trim();
  if (!nama) throw new Error("Nama praktikum wajib diisi.");
  const asistenUid = uidAsisten();
  const kelasSnapshot = await getDoc(doc(db, "kelas", kelasId));

  if (!kelasSnapshot.exists()) throw new Error("Kelas tidak ditemukan.");
  if (kelasSnapshot.data().status !== "aktif") {
    throw new Error("Praktikum hanya dapat ditambahkan ke kelas aktif.");
  }

  const waktu = new Date().toISOString();
  const pemilikUid =
    typeof kelasSnapshot.data().asistenUid === "string"
      ? kelasSnapshot.data().asistenUid
      : asistenUid;
  const data = {
    kelasId,
    nama,
    asistenUids: [pemilikUid],
    asistenUid: pemilikUid,
    status: "aktif" as const,
    createdAt: waktu,
    updatedAt: waktu,
  };
  const ref = await addDoc(collection(db, "kelas", kelasId, "praktikum"), data);
  return { id: ref.id, ...data };
}

export async function ubahPraktikum(
  kelasId: string,
  praktikumId: string,
  namaInput: string,
): Promise<void> {
  const nama = namaInput.trim();
  if (!nama) throw new Error("Nama praktikum wajib diisi.");
  uidAsisten();
  await updateDoc(praktikumRef(kelasId, praktikumId), {
    nama,
    updatedAt: new Date().toISOString(),
  });
}

export async function simpanKebijakanDendaPraktikum(
  kelasId: string,
  praktikumId: string,
  input: { gracePeriodMinutes: number; lateFeeAmount: number },
): Promise<void> {
  uidAsisten();
  if (
    !Number.isInteger(input.gracePeriodMinutes) ||
    input.gracePeriodMinutes < 0 ||
    input.gracePeriodMinutes > 120
  ) {
    throw new Error("Masa toleransi harus bilangan bulat antara 0–120 menit.");
  }
  if (
    !Number.isInteger(input.lateFeeAmount) ||
    input.lateFeeAmount < 10000 ||
    input.lateFeeAmount > 1_000_000
  ) {
    throw new Error("Nominal denda harus antara Rp10.000–Rp1.000.000 agar dapat dibayar melalui Duitku.");
  }
  await updateDoc(praktikumRef(kelasId, praktikumId), {
    ...input,
    updatedAt: new Date().toISOString(),
  });
}

export async function tugaskanAsistenKePraktikum(
  kelasId: string,
  praktikumId: string,
  asistenUidTujuan: string,
): Promise<void> {
  return tugaskanBeberapaAsistenKePraktikum(kelasId, praktikumId, [asistenUidTujuan]);
}

export async function tugaskanBeberapaAsistenKePraktikum(
  kelasId: string,
  praktikumId: string,
  asistenUidsInput: string[],
): Promise<void> {
  uidAsisten();

  const targetUids = [...new Set(asistenUidsInput.map((uid) => uid.trim()).filter(Boolean))];
  if (targetUids.length === 0) {
    throw new Error("Pilih setidaknya satu Asprak.");
  }
  if (targetUids.length > 10) {
    throw new Error("Maksimal 10 Asprak dapat ditugaskan sekaligus.");
  }

  const kelasDokumen = doc(db, "kelas", kelasId);
  const praktikumDokumen = praktikumRef(kelasId, praktikumId);
  const profilAsistenDokumen = targetUids.map((uid) => doc(db, "users", uid));

  await runTransaction(db, async (transaksi) => {
    const [kelasSnapshot, praktikumSnapshot, profilSnapshots] = await Promise.all([
      transaksi.get(kelasDokumen),
      transaksi.get(praktikumDokumen),
      Promise.all(profilAsistenDokumen.map((profil) => transaksi.get(profil))),
    ]);

    if (
      !kelasSnapshot.exists() ||
      !praktikumSnapshot.exists() ||
      profilSnapshots.some((profil) => !profil.exists())
    ) {
      throw new Error("Kelas, praktikum, atau profil Asprak tidak ditemukan.");
    }

    for (const profilSnapshot of profilSnapshots) {
      const profil = profilSnapshot.data() ?? {};
      const memilikiPeranAsisten =
        profil.peran === "asisten" ||
        (Array.isArray(profil.roles) && profil.roles.includes("asisten"));

      if (!memilikiPeranAsisten) {
        throw new Error("Semua akun tujuan harus memiliki peran Asprak.");
      }
    }

    const dataKelas = kelasSnapshot.data();
    const dataPraktikum = praktikumSnapshot.data();

    if (
      dataPraktikum.kelasId !== kelasId ||
      typeof dataPraktikum.asistenUid !== "string" ||
      typeof dataKelas.asistenUid !== "string"
    ) {
      throw new Error("Data kelas atau praktikum tidak valid.");
    }

    const daftarAsistenPraktikum = Array.isArray(dataPraktikum.asistenUids)
      ? dataPraktikum.asistenUids.filter(
          (uid): uid is string => typeof uid === "string",
        )
      : [dataPraktikum.asistenUid];

    const daftarAsistenKelas = Array.isArray(dataKelas.asistenUids)
      ? dataKelas.asistenUids.filter(
          (uid): uid is string => typeof uid === "string",
        )
      : [dataKelas.asistenUid];

    const asistenPraktikumBerikutnya = [...new Set([
      ...daftarAsistenPraktikum,
      dataPraktikum.asistenUid,
      ...targetUids,
    ])];
    const asistenKelasBerikutnya = [
      ...new Set([...daftarAsistenKelas, dataKelas.asistenUid, ...targetUids]),
    ];
    if (asistenPraktikumBerikutnya.length > 10) {
      throw new Error("Maksimal 10 Asprak dapat ditugaskan pada satu praktikum.");
    }
    if (asistenKelasBerikutnya.length > 20) {
      throw new Error("Maksimal 20 Asprak dapat terdaftar pada satu kelas.");
    }
    const updatedAt = new Date().toISOString();
    const idPenugasan = `${kelasId}__${praktikumId}`;

    transaksi.update(praktikumDokumen, {
      asistenUids: asistenPraktikumBerikutnya,
      updatedAt,
    });

    transaksi.update(kelasDokumen, {
      asistenUids: asistenKelasBerikutnya,
      updatedAt,
    });

    for (const targetUid of targetUids) {
      transaksi.set(doc(db, "users", targetUid, "penugasanPraktikum", idPenugasan), {
        uid: targetUid,
        kelasId,
        praktikumId,
        namaKelas: dataKelas.nama,
        namaPraktikum: dataPraktikum.nama,
        updatedAt,
      });
    }
  });
}

export async function ubahStatusPraktikum(
  kelasId: string,
  praktikumId: string,
  status: "aktif" | "diarsipkan",
): Promise<void> {
  uidAsisten();
  await updateDoc(praktikumRef(kelasId, praktikumId), {
    status,
    updatedAt: new Date().toISOString(),
  });
}

export async function hapusPraktikum(
  kelasId: string,
  praktikumId: string,
): Promise<void> {
  uidAsisten();
  const [anggota, sesi] = await Promise.all([
    getDocs(
      collection(db, "kelas", kelasId, "praktikum", praktikumId, "anggota"),
    ),
    getDocs(collection(db, "kelas", kelasId, "praktikum", praktikumId, "sesi")),
  ]);
  if (anggota.size > 0 || sesi.size > 0) {
    throw new Error(
      "Praktikum masih memiliki peserta atau sesi. Arsipkan agar riwayatnya tetap aman.",
    );
  }
  await deleteDoc(praktikumRef(kelasId, praktikumId));
}

export async function ambilAnggotaPraktikum(
  kelasId: string,
  praktikumId: string,
): Promise<AnggotaKelas[]> {
  uidAsisten();
  const hasil = await getDocs(
    collection(db, "kelas", kelasId, "praktikum", praktikumId, "anggota"),
  );
  return hasil.docs
    .flatMap((snapshot) => {
      const data = snapshot.data();
      if (
        typeof data.uid !== "string" ||
        typeof data.nama !== "string" ||
        typeof data.nim !== "string" ||
        typeof data.joinedAt !== "string" ||
        (data.status !== "aktif" && data.status !== "nonaktif")
      ) {
        return [];
      }
      return [
        {
          uid: data.uid,
          praktikumId,
          nama: data.nama,
          nim: data.nim,
          status: data.status,
          joinedAt: data.joinedAt,
        },
      ];
    })
    .sort((a, b) => a.nama.localeCompare(b.nama));
}

export async function tambahAnggotaPraktikum(
  kelasId: string,
  praktikumId: string,
  nimInput: string,
): Promise<void> {
  const asistenUid = uidAsisten();
  const nim = nimInput.trim();
  if (!nim) throw new Error("NIM wajib diisi.");

  const kelasRef = doc(db, "kelas", kelasId);
  const courseRef = praktikumRef(kelasId, praktikumId);

  const [kelasSnapshot, praktikumSnapshot, indeksNim, profilPengelolaSnapshot] = await Promise.all([
    getDoc(kelasRef),
    getDoc(courseRef),
    getDoc(doc(db, "nim_index", nim)),
    getDoc(doc(db, "users", asistenUid)),
  ]);

  if (!kelasSnapshot.exists() || !praktikumSnapshot.exists()) {
    throw new Error("Kelas atau praktikum tidak ditemukan.");
  }

  const dataKelas = kelasSnapshot.data();
  const dataPraktikum = praktikumSnapshot.data();
  const profilPengelola = profilPengelolaSnapshot.data();
  const adalahAslab =
    profilPengelola?.peran === "aslab" ||
    (Array.isArray(profilPengelola?.roles) && profilPengelola.roles.includes("aslab"));

  const pemilikKelas = dataKelas.asistenUid === asistenUid;
  const asistenDiPraktikum = Array.isArray(dataPraktikum.asistenUids)
    ? dataPraktikum.asistenUids.includes(asistenUid)
    : dataPraktikum.asistenUid === asistenUid;

  if (!adalahAslab && !pemilikKelas && !asistenDiPraktikum) {
    throw new Error("Kamu tidak memiliki akses untuk mengelola praktikum ini.");
  }

  if (dataKelas.status !== "aktif" || dataPraktikum.status !== "aktif") {
    throw new Error(
      "Peserta hanya dapat ditambahkan ke kelas dan praktikum aktif.",
    );
  }

  if (!indeksNim.exists() || typeof indeksNim.data().uid !== "string") {
    throw new Error("NIM tersebut belum memiliki akun SIPRAK.");
  }

  const praktikanUid = indeksNim.data().uid as string;
  const profilSnapshot = await getDoc(doc(db, "users", praktikanUid));

  if (!profilSnapshot.exists()) {
    throw new Error("Profil praktikan tidak ditemukan.");
  }

  const profil = profilSnapshot.data();
  const memilikiPeranPraktikan =
    profil.peran === "praktikan" ||
    (Array.isArray(profil.roles) && profil.roles.includes("praktikan"));

  if (
    !memilikiPeranPraktikan ||
    typeof profil.nama !== "string" ||
    typeof profil.nim !== "string"
  ) {
    throw new Error("Akun tersebut bukan praktikan yang valid.");
  }

  const anggotaRef = anggotaPraktikumRef(kelasId, praktikumId, praktikanUid);
  const anggotaLama = await getDoc(anggotaRef);

  if (anggotaLama.exists()) {
    if (anggotaLama.data().status === "aktif") {
      throw new Error("Praktikan ini sudah aktif di praktikum.");
    }

    await updateDoc(anggotaRef, { status: "aktif" });
    return;
  }

  await setDoc(anggotaRef, {
    uid: praktikanUid,
    praktikumId,
    nama: profil.nama,
    nim: profil.nim,
    status: "aktif",
    joinedAt: new Date().toISOString(),
  });
}

export async function ubahStatusAnggotaPraktikum(
  kelasId: string,
  praktikumId: string,
  anggotaUid: string,
  status: "aktif" | "nonaktif",
): Promise<void> {
  uidAsisten();
  await updateDoc(anggotaPraktikumRef(kelasId, praktikumId, anggotaUid), {
    status,
  });
}

export async function hapusAnggotaPraktikum(
  kelasId: string,
  praktikumId: string,
  anggotaUid: string,
): Promise<void> {
  uidAsisten();
  await deleteDoc(anggotaPraktikumRef(kelasId, praktikumId, anggotaUid));
}

export async function ambilPraktikanPraktikum(
  kelasId: string,
  praktikumId: string,
  namaKelas: string,
  namaPraktikum: string,
): Promise<Pengguna[]> {
  const anggota = await ambilAnggotaPraktikum(kelasId, praktikumId);
  return anggota
    .filter((item) => item.status === "aktif")
    .map((item) => ({
      id: item.uid,
      nama: item.nama,
      nim: item.nim,
      peran: "praktikan" as const,
      kelas: namaKelas,
      kelasId,
      praktikumId,
      namaPraktikum,
    }));
}
