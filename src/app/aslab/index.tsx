import { getAuth } from "@react-native-firebase/auth";
import {
  collection,
  getFirestore,
  getDocs,
} from "@react-native-firebase/firestore";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ambilSemuaKelasAslab } from "@/lib/firebase-classes";
import { ambilAnggotaPraktikum, ambilPraktikumKelasAslab } from "@/lib/firebase-practicums";
import { ambilLaboratorium } from "@/lib/firebase-laboratories";
import { ambilRiwayatDendaAslab, ambilStatistikDendaAslab, type RiwayatDendaAslab } from "@/lib/firebase-fines";
import { waktuSesiMasihAkanDatang } from "@/lib/session-schedule-time";
import type { Laboratorium, Sesi } from "@/types/siprak";

type Rentang = "hari" | "minggu" | "bulan";
type DataDashboard = {
  labs: Laboratorium[];
  sessions: Sesi[];
  praktikanAktif: number;
  fines: { jumlahTagihan: number; totalDenda: number; totalTerbayar: number };
  financeHistory: RiwayatDendaAslab[];
};

const db = getFirestore();
const LABEL_RENTANG: Record<Rentang, string> = {
  hari: "Hari",
  minggu: "Minggu",
  bulan: "Bulan",
};

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Terjadi kesalahan. Coba lagi.";
}

function tanggalJakarta(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function batasTanggal(rentang: Rentang, now = new Date()) {
  const today = tanggalJakarta(now);
  const [year, month, day] = today.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (rentang === "hari") return { mulai: today, selesai: today };
  if (rentang === "minggu") {
    const hari = date.getUTCDay();
    const selisihKeSenin = hari === 0 ? -6 : 1 - hari;
    date.setUTCDate(date.getUTCDate() + selisihKeSenin);
    const mulai = date.toISOString().slice(0, 10);
    date.setUTCDate(date.getUTCDate() + 6);
    return { mulai, selesai: date.toISOString().slice(0, 10) };
  }

  const mulai = `${year}-${String(month).padStart(2, "0")}-01`;
  const selesai = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { mulai, selesai };
}

function parseSesi(
  id: string,
  kelasId: string,
  praktikumId: string,
  data: Record<string, unknown>,
): Sesi | null {
  if (
    typeof data.praktikum !== "string" ||
    typeof data.pertemuan !== "number" ||
    typeof data.kelas !== "string" ||
    typeof data.lab !== "string" ||
    typeof data.tanggal !== "string" ||
    typeof data.jamMulai !== "string" ||
    typeof data.jamSelesai !== "string" ||
    !["belum_dibuka", "dibuka", "ditutup", "diarsipkan"].includes(String(data.status))
  ) {
    return null;
  }

  return {
    id,
    kelasId,
    praktikumId,
    praktikum: data.praktikum,
    pertemuan: data.pertemuan,
    kelas: data.kelas,
    lab: data.lab,
    ...(typeof data.ruanganId === "string" ? { ruanganId: data.ruanganId } : {}),
    tanggal: data.tanggal,
    jamMulai: data.jamMulai,
    jamSelesai: data.jamSelesai,
    status: data.status as Sesi["status"],
  };
}

async function ambilDataDashboard(): Promise<DataDashboard> {
  if (!getAuth().currentUser?.uid) throw new Error("Silakan masuk terlebih dahulu.");

  const [labs, kelas, fines, financeHistory] = await Promise.all([
    ambilLaboratorium(),
    ambilSemuaKelasAslab(),
    ambilStatistikDendaAslab(),
    ambilRiwayatDendaAslab(),
  ]);
  const aktifitasPerKelas = await Promise.all(
    kelas
      .filter((item) => item.status === "aktif")
      .map(async (item) => ({
        kelas: item,
        praktikum: await ambilPraktikumKelasAslab(item.id),
      })),
  );

  const targets = aktifitasPerKelas.flatMap(({ kelas: itemKelas, praktikum }) =>
    praktikum
      .filter((item) => item.status === "aktif")
      .map((item) => ({ kelas: itemKelas, praktikum: item })),
  );

  const [sessionsByPraktikum, membersByPraktikum] = await Promise.all([
    Promise.all(
      targets.map(async ({ kelas: itemKelas, praktikum }) => {
        const snapshots = await getDocs(
          collection(db, "kelas", itemKelas.id, "praktikum", praktikum.id, "sesi"),
        );
        return snapshots.docs
          .map((snapshot) => parseSesi(snapshot.id, itemKelas.id, praktikum.id, snapshot.data()))
          .filter((session): session is Sesi => session !== null);
      }),
    ),
    Promise.all(
      targets.map(({ kelas: itemKelas, praktikum }) =>
        ambilAnggotaPraktikum(itemKelas.id, praktikum.id),
      ),
    ),
  ]);

  const activeUid = new Set(
    membersByPraktikum.flatMap((members) =>
      members.filter((member) => member.status === "aktif").map((member) => member.uid),
    ),
  );

  return {
    labs: labs.filter((lab) => lab.status === "aktif"),
    sessions: sessionsByPraktikum.flat().sort((a, b) =>
      `${a.tanggal}T${a.jamMulai}`.localeCompare(`${b.tanggal}T${b.jamMulai}`),
    ),
    praktikanAktif: activeUid.size,
    financeHistory,
    fines: {
      jumlahTagihan: Number(fines.jumlahTagihan || 0),
      totalDenda: Number(fines.totalDenda || 0),
      totalTerbayar: Number(fines.totalTerbayar || 0),
    },
  };
}

function labelStatus(sesi: Sesi) {
  if (sesi.status === "dibuka") return "Berlangsung";
  if (sesi.status === "diarsipkan") return "Diarsipkan";
  if (sesi.status === "ditutup") return "Selesai";
  return "Belum dibuka";
}

export default function DashboardAslabScreen() {
  const [rentang, setRentang] = useState<Rentang>("hari");
  const [data, setData] = useState<DataDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const muat = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      setData(await ambilDataDashboard());
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void muat(), 0);
    return () => clearTimeout(timer);
  }, [muat]);

  const hasil = useMemo(() => {
    const batas = batasTanggal(rentang);
    const sessions = (data?.sessions ?? []).filter(
      (sesi) => sesi.tanggal >= batas.mulai && sesi.tanggal <= batas.selesai,
    );
    const berlangsung = sessions.filter((sesi) => sesi.status === "dibuka");
    const berikutnya = sessions.filter(
      (sesi) => sesi.status === "belum_dibuka" && waktuSesiMasihAkanDatang(sesi.tanggal, sesi.jamMulai),
    );
    const riwayat = sessions.filter((sesi) => sesi.status === "ditutup" || sesi.status === "diarsipkan");
    return { sessions, berlangsung, berikutnya, riwayat };
  }, [data, rentang]);

  const sessionsPerLab = (lab: Laboratorium) =>
    hasil.sessions.filter((sesi) =>
      sesi.ruanganId ? sesi.ruanganId === lab.id : sesi.lab.toLocaleLowerCase() === lab.nama.toLocaleLowerCase(),
    );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>SIPRAK · ASLAB</Text>
        <Text style={styles.title}>Dashboard lab</Text>
        <Text style={styles.subtitle}>Ringkasan kegiatan praktikum dan kondisi laboratorium.</Text>

        <View style={styles.segmentRow}>
          {(Object.keys(LABEL_RENTANG) as Rentang[]).map((item) => (
            <Pressable
              key={item}
              accessibilityRole="button"
              accessibilityState={{ selected: rentang === item }}
              onPress={() => setRentang(item)}
              style={[styles.segment, rentang === item && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, rentang === item && styles.segmentTextActive]}>{LABEL_RENTANG[item]}</Text>
            </Pressable>
          ))}
        </View>

        {loading ? (
          <View style={styles.loading}><ActivityIndicator color="#174A78" /><Text style={styles.muted}>Memuat data dashboard…</Text></View>
        ) : error ? (
          <View style={styles.errorCard}>
            <Text style={styles.cardTitle}>Dashboard belum dapat dimuat</Text>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void muat(true)} style={styles.button}>
              <Text style={styles.buttonText}>{refreshing ? "Memuat…" : "Coba lagi"}</Text>
            </Pressable>
          </View>
        ) : data ? (
          <>
            <View style={styles.metrics}>
              <Metric label="Laboratorium aktif" value={data.labs.length} />
              <Metric label="Praktikan aktif" value={data.praktikanAktif} />
              <Metric label="Sesi berjalan" value={hasil.berlangsung.length} />
              <Metric label="Sesi berikutnya" value={hasil.berikutnya.length} />
              <Metric label="Tagihan denda" value={data.fines.jumlahTagihan} />
              <Metric label="Total denda (Rp)" value={data.fines.totalDenda} />
              <Metric label="Dibayar (Rp)" value={data.fines.totalTerbayar} />
            </View>

            <Text style={styles.sectionTitle}>Status laboratorium</Text>
            {data.labs.length === 0 ? <Text style={styles.muted}>Belum ada laboratorium aktif.</Text> : data.labs.map((lab) => {
              const sessions = sessionsPerLab(lab);
              const current = sessions.find((sesi) => sesi.status === "dibuka");
              const next = sessions.find((sesi) =>
                sesi.status === "belum_dibuka" && waktuSesiMasihAkanDatang(sesi.tanggal, sesi.jamMulai),
              );
              const detail = current ?? next;
              return (
                <View key={lab.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{lab.nama}</Text>
                  <Text style={[styles.status, current ? styles.statusLive : styles.statusIdle]}>
                    {current ? "Sedang berlangsung" : next ? "Ada sesi berikutnya" : "Tidak ada sesi pada rentang ini"}
                  </Text>
                  {detail ? <SessionLine sesi={detail} /> : null}
                </View>
              );
            })}

            <Text style={styles.sectionTitle}>Aktivitas sesi · {LABEL_RENTANG[rentang].toLowerCase()}</Text>
            {hasil.sessions.length === 0 ? <Text style={styles.muted}>Belum ada sesi pada rentang waktu ini.</Text> : hasil.sessions.map((sesi) => (
              <SessionLine key={`${sesi.kelasId}/${sesi.praktikumId}/${sesi.id}`} sesi={sesi} />
            ))}
            <Text style={styles.sectionTitle}>Riwayat keuangan denda</Text>
            {data.financeHistory.length === 0 ? <Text style={styles.muted}>Belum ada tagihan atau pembayaran tercatat.</Text> : data.financeHistory.map((item) => (
              <View key={item.id} style={styles.financeRow}>
                <View style={styles.financeMain}>
                  <Text style={styles.financeTitle}>{item.jenis === "tagihan" ? "Tagihan dibuat" : `Pembayaran · ${item.status}`}</Text>
                  <Text style={styles.muted}>{item.namaPraktikan} · {item.nim}</Text>
                  <Text style={styles.muted}>{item.namaPraktikum} · Kelas {item.namaKelas} · Pertemuan {item.pertemuan}</Text>
                  <Text style={styles.muted}>{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.updatedAt))}{item.paymentMethod ? ` · ${item.paymentMethod}` : ""}</Text>
                </View>
                <Text style={styles.financeAmount}>Rp{item.amount.toLocaleString("id-ID")}</Text>
              </View>
            ))}
            <Text style={styles.note}>Ringkasan keuangan dihitung dari tagihan dan callback pembayaran Duitku yang terverifikasi.</Text>
            <Pressable accessibilityRole="button" onPress={() => void muat(true)} style={styles.refreshButton}>
              <Text style={styles.refreshText}>{refreshing ? "Memuat ulang…" : "Muat ulang dashboard"}</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <View style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>;
}

function SessionLine({ sesi }: { sesi: Sesi }) {
  return (
    <View style={styles.session}>
      <Text style={styles.sessionStatus}>{labelStatus(sesi)}</Text>
      <Text style={styles.sessionTitle}>{sesi.praktikum} · Pertemuan {sesi.pertemuan}</Text>
      <Text style={styles.muted}>Kelas {sesi.kelas} · {sesi.lab}</Text>
      <Text style={styles.muted}>{sesi.tanggal} · {sesi.jamMulai}–{sesi.jamSelesai}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F4F7FB" },
  content: { padding: 20, paddingBottom: 40 },
  eyebrow: { color: "#174A78", fontSize: 13, fontWeight: "800", letterSpacing: 1 },
  title: { color: "#172B3A", fontSize: 28, fontWeight: "800", marginTop: 10 },
  subtitle: { color: "#647789", fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 18 },
  segmentRow: { flexDirection: "row", backgroundColor: "#E8F0FC", borderRadius: 14, padding: 4, marginBottom: 18 },
  segment: { flex: 1, alignItems: "center", borderRadius: 11, paddingVertical: 11 },
  segmentActive: { backgroundColor: "#174A78" },
  segmentText: { color: "#52677A", fontWeight: "700" },
  segmentTextActive: { color: "#FFFFFF" },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metric: { width: "47%", minHeight: 100, backgroundColor: "#FFFFFF", borderRadius: 16, padding: 16, justifyContent: "center" },
  metricValue: { color: "#174A78", fontSize: 28, fontWeight: "800" },
  metricLabel: { color: "#647789", fontSize: 13, fontWeight: "600", marginTop: 5 },
  sectionTitle: { color: "#172B3A", fontSize: 19, fontWeight: "800", marginTop: 26, marginBottom: 12 },
  card: { backgroundColor: "#FFFFFF", borderRadius: 16, marginBottom: 12, padding: 16 },
  cardTitle: { color: "#172B3A", fontSize: 17, fontWeight: "800" },
  status: { fontSize: 13, fontWeight: "800", marginTop: 8 },
  statusLive: { color: "#087443" },
  statusIdle: { color: "#52677A" },
  session: { backgroundColor: "#FFFFFF", borderRadius: 15, marginBottom: 10, padding: 16 },
  financeRow: { backgroundColor: "#FFFFFF", borderColor: "#E2E8F0", borderWidth: 1, borderRadius: 14, flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, padding: 14, marginBottom: 10 },
  financeMain: { flex: 1 },
  financeTitle: { color: "#172B3A", fontSize: 14, fontWeight: "800" },
  financeAmount: { color: "#174A78", fontSize: 14, fontWeight: "800" },
  sessionStatus: { color: "#174A78", fontSize: 13, fontWeight: "800", marginBottom: 5 },
  sessionTitle: { color: "#172B3A", fontSize: 16, fontWeight: "800", marginBottom: 4 },
  muted: { color: "#647789", fontSize: 14, lineHeight: 20, marginTop: 4 },
  loading: { alignItems: "center", paddingVertical: 40, gap: 10 },
  errorCard: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 18, marginTop: 10 },
  errorText: { color: "#B42332", fontSize: 14, lineHeight: 21, marginTop: 8 },
  button: { backgroundColor: "#174A78", borderRadius: 12, marginTop: 16, paddingVertical: 14, alignItems: "center" },
  buttonText: { color: "#FFFFFF", fontWeight: "800" },
  note: { color: "#647789", fontSize: 13, lineHeight: 19, marginTop: 16 },
  refreshButton: { borderColor: "#174A78", borderRadius: 12, borderWidth: 1, alignItems: "center", marginTop: 18, padding: 13 },
  refreshText: { color: "#174A78", fontWeight: "800" },
});
