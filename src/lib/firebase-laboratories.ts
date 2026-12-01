import { getAuth } from "@react-native-firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  updateDoc,
  writeBatch,
} from "@react-native-firebase/firestore";

import type { Laboratorium, StatusLaboratorium } from "@/types/siprak";

const db = getFirestore();

export type InputLaboratoriumMassal = {
  nama: string;
  latitude: number;
  longitude: number;
  radiusPresensiMeter: number;
};

function uidAsisten(): string {
  const uid = getAuth().currentUser?.uid;
  if (!uid) throw new Error("Silakan masuk terlebih dahulu.");
  return uid;
}

export async function ambilLaboratorium(): Promise<Laboratorium[]> {
  uidAsisten();
  // Aslab mengelola katalog ruangan bersama; Asprak hanya membacanya untuk sesi.
  const hasil = await getDocs(collection(db, "laboratorium"));

  return hasil.docs
    .map((snapshot) => {
      const data = snapshot.data();

      if (
        typeof data.nama !== "string" ||
        typeof data.asistenUid !== "string" ||
        typeof data.createdAt !== "string" ||
        typeof data.updatedAt !== "string" ||
        (data.status !== "aktif" && data.status !== "diarsipkan")
      ) {
        return null;
      }

      const lokasiLengkap =
        typeof data.latitude === "number" &&
        typeof data.longitude === "number" &&
        typeof data.radiusPresensiMeter === "number";

      return {
        id: snapshot.id,
        nama: data.nama,
        asistenUid: data.asistenUid,
        status: data.status as StatusLaboratorium,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        ...(lokasiLengkap
          ? {
              latitude: data.latitude as number,
              longitude: data.longitude as number,
              radiusPresensiMeter: data.radiusPresensiMeter as number,
            }
          : {}),
      } satisfies Laboratorium;
    })
    .filter((lab): lab is Laboratorium => lab !== null)
    .sort((a, b) => a.nama.localeCompare(b.nama));
}

export async function buatLaboratorium(
  namaInput: string,
): Promise<Laboratorium> {
  const nama = namaInput.trim();
  if (!nama) throw new Error("Nama ruangan/laboratorium wajib diisi.");
  const asistenUid = uidAsisten();
  const waktu = new Date().toISOString();
  const data = {
    nama,
    asistenUid,
    status: "aktif" as const,
    createdAt: waktu,
    updatedAt: waktu,
  };
  const ref = await addDoc(collection(db, "laboratorium"), data);
  return { id: ref.id, ...data };
}

export async function buatLaboratoriumMassal(
  input: InputLaboratoriumMassal[],
): Promise<void> {
  const asistenUid = uidAsisten();
  if (input.length === 0) throw new Error("Tambahkan minimal satu ruangan.");
  if (input.length > 450) {
    throw new Error("Maksimal 450 ruangan dapat disimpan dalam satu impor.");
  }

  const names = input.map((item) => item.nama.trim().toLocaleLowerCase());
  if (names.some((nama) => !nama)) throw new Error("Nama setiap ruangan wajib diisi.");
  if (new Set(names).size !== names.length) {
    throw new Error("Nama ruangan pada daftar impor tidak boleh duplikat.");
  }

  for (const room of input) {
    if (!Number.isFinite(room.latitude) || room.latitude < -90 || room.latitude > 90) {
      throw new Error(`Latitude ruangan ${room.nama} harus antara -90 dan 90.`);
    }
    if (!Number.isFinite(room.longitude) || room.longitude < -180 || room.longitude > 180) {
      throw new Error(`Longitude ruangan ${room.nama} harus antara -180 dan 180.`);
    }
    if (!Number.isFinite(room.radiusPresensiMeter) || room.radiusPresensiMeter < 1 || room.radiusPresensiMeter > 5000) {
      throw new Error(`Radius ruangan ${room.nama} harus antara 1 dan 5000 meter.`);
    }
  }

  const batch = writeBatch(db);
  const timestamp = new Date().toISOString();
  for (const room of input) {
    const reference = doc(collection(db, "laboratorium"));
    batch.set(reference, {
      nama: room.nama.trim(),
      asistenUid,
      status: "aktif",
      createdAt: timestamp,
      updatedAt: timestamp,
      latitude: room.latitude,
      longitude: room.longitude,
      radiusPresensiMeter: room.radiusPresensiMeter,
    });
  }
  await batch.commit();
}

export async function ubahLaboratorium(
  laboratoriumId: string,
  namaInput: string,
): Promise<void> {
  const nama = namaInput.trim();
  if (!nama) throw new Error("Nama ruangan/laboratorium wajib diisi.");
  uidAsisten();
  await updateDoc(doc(db, "laboratorium", laboratoriumId), {
    nama,
    updatedAt: new Date().toISOString(),
  });
}

export async function simpanLokasiLaboratorium(
  laboratoriumId: string,
  input: {
    latitude: number;
    longitude: number;
    radiusPresensiMeter: number;
  },
): Promise<void> {
  if (
    !Number.isFinite(input.latitude) ||
    input.latitude < -90 ||
    input.latitude > 90
  ) {
    throw new Error("Latitude harus berada antara -90 dan 90.");
  }

  if (
    !Number.isFinite(input.longitude) ||
    input.longitude < -180 ||
    input.longitude > 180
  ) {
    throw new Error("Longitude harus berada antara -180 dan 180.");
  }

  if (
    !Number.isFinite(input.radiusPresensiMeter) ||
    input.radiusPresensiMeter < 1 ||
    input.radiusPresensiMeter > 5000
  ) {
    throw new Error("Radius harus antara 1 dan 5000 meter.");
  }

  uidAsisten();

  await updateDoc(doc(db, "laboratorium", laboratoriumId), {
    latitude: input.latitude,
    longitude: input.longitude,
    radiusPresensiMeter: input.radiusPresensiMeter,
    updatedAt: new Date().toISOString(),
  });
}

export async function ubahStatusLaboratorium(
  laboratoriumId: string,
  status: StatusLaboratorium,
): Promise<void> {
  uidAsisten();
  await updateDoc(doc(db, "laboratorium", laboratoriumId), {
    status,
    updatedAt: new Date().toISOString(),
  });
}

export async function hapusLaboratorium(laboratoriumId: string): Promise<void> {
  uidAsisten();
  const jadwal = await getDocs(
    collection(db, "laboratorium", laboratoriumId, "jadwal"),
  );
  const dipakai = jadwal.docs.some((snapshot) => {
    const reservasi = snapshot.data().reservasi;
    return (
      reservasi !== null &&
      typeof reservasi === "object" &&
      Object.values(reservasi).some(
        (item) =>
          item !== null &&
          typeof item === "object" &&
          "status" in item &&
          item.status !== "diarsipkan",
      )
    );
  });

  if (dipakai) {
    throw new Error(
      "Ruangan masih dipakai oleh sesi aktif. Arsipkan ruangan agar tidak dipilih untuk jadwal baru.",
    );
  }
  await Promise.all(jadwal.docs.map((snapshot) => deleteDoc(snapshot.ref)));
  await deleteDoc(doc(db, "laboratorium", laboratoriumId));
}
