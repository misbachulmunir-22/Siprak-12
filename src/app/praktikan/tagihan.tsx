import { useCallback, useState } from "react";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { DataState } from "@/components/DataStates";
import {
  ambilMetodeBayarDuitku,
  ambilRiwayatTransaksiDenda,
  ambilTagihanPraktikan,
  buatPembayaranDenda,
  type MetodeBayarDuitku,
  type TransaksiDenda,
} from "@/lib/firebase-fines";
import type { TagihanDenda } from "@/types/siprak";

const rupiah = (value: number) => `Rp${value.toLocaleString("id-ID")}`;
const tanggal = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(date);
};

function statusTagihan(status: TagihanDenda["status"]) {
  if (status === "lunas") return "Lunas";
  if (status === "menunggu_pembayaran") return "Menunggu pembayaran";
  if (status === "gagal") return "Pembayaran gagal · dapat dicoba lagi";
  return "Belum dibayar";
}

export default function TagihanPraktikanScreen() {
  const params = useLocalSearchParams<{ invoiceId?: string }>();
  const targetInvoiceId = typeof params.invoiceId === "string" ? params.invoiceId : "";
  const [items, setItems] = useState<TagihanDenda[]>([]);
  const [methods, setMethods] = useState<Record<string, MetodeBayarDuitku[]>>({});
  const [histories, setHistories] = useState<Record<string, TransaksiDenda[]>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setItems(await ambilTagihanPraktikan());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Tagihan gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const visibleItems = targetInvoiceId
    ? [...items].sort((a, b) => Number(b.id === targetInvoiceId) - Number(a.id === targetInvoiceId))
    : items;

  async function pilihMetode(item: TagihanDenda) {
    setBusyId(item.id);
    setError("");
    try {
      if (item.amount < 10000) throw new Error("Nominal tagihan di bawah minimum pembayaran Duitku Rp10.000. Hubungi Aslab untuk memeriksa kebijakan denda.");
      const available = await ambilMetodeBayarDuitku(item.amount);
      setMethods((current) => ({ ...current, [item.id]: available }));
      setExpanded(item.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Metode pembayaran gagal dimuat.");
    } finally {
      setBusyId(null);
    }
  }

  async function bayar(item: TagihanDenda, method: MetodeBayarDuitku) {
    setBusyId(item.id);
    setError("");
    try {
      const result = await buatPembayaranDenda(item.id, method.code);
      await WebBrowser.openBrowserAsync(result.paymentUrl);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Halaman pembayaran gagal dibuka.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleHistory(item: TagihanDenda) {
    if (expanded === `history:${item.id}`) {
      setExpanded(null);
      return;
    }
    setExpanded(`history:${item.id}`);
    if (histories[item.id]) return;
    try {
      const history = await ambilRiwayatTransaksiDenda(item.id);
      setHistories((current) => ({ ...current, [item.id]: history }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Riwayat transaksi gagal dimuat.");
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>SIPRAK · PRAKTIKAN</Text>
        <Text style={styles.title}>Tagihan denda</Text>
        <Text style={styles.subtitle}>Tagihan dibuat jika presensi melewati masa toleransi. Pembayaran tidak mengubah status kehadiran.</Text>
        {error ? <View style={styles.error}><Text style={styles.errorText}>{error}</Text><Pressable onPress={() => void load()}><Text style={styles.retry}>Coba lagi</Text></Pressable></View> : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color="#174A78" /><Text style={styles.muted}>Memuat tagihan…</Text></View> : null}
        {!loading && !error && items.length === 0 ? <DataState kind="empty" title="Belum ada tagihan" message="Tagihan keterlambatan akan muncul di sini jika ada." /> : null}
        {!loading ? visibleItems.map((item) => (
          <View key={item.id} style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.amount}>{rupiah(item.amount)}</Text>
              <Text style={[styles.badge, item.status === "lunas" && styles.badgePaid]}>{statusTagihan(item.status)}</Text>
            </View>
            <Text style={styles.course}>{item.namaPraktikum} · Pertemuan {item.pertemuan}</Text>
            <Text style={styles.detail}>{item.namaKelas} · {tanggal(item.waktuHadir)}</Text>
            <Text style={styles.detail}>Terlambat {item.menitTerlambat} menit · toleransi {item.gracePeriodMinutes} menit</Text>
            {item.status !== "lunas" ? (
              <>
                <Pressable disabled={busyId === item.id} onPress={() => void pilihMetode(item)} style={styles.payButton}>
                  {busyId === item.id ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.payButtonText}>{item.status === "menunggu_pembayaran" ? "Lanjutkan pembayaran" : "Bayar denda"}</Text>}
                </Pressable>
                {(methods[item.id] && expanded === item.id) ? (
                  <View style={styles.methodList}>
                    <Text style={styles.methodHeading}>Pilih metode pembayaran</Text>
                    {methods[item.id].map((method) => (
                      <Pressable key={method.code} disabled={busyId === item.id} onPress={() => void bayar(item, method)} style={styles.method}>
                        <Text style={styles.methodName}>{method.name}</Text>
                        <Text style={styles.methodFee}>Biaya layanan {rupiah(method.fee)}</Text>
                      </Pressable>
                    ))}
                    {!methods[item.id].length ? <Text style={styles.muted}>Tidak ada metode pembayaran yang tersedia.</Text> : null}
                  </View>
                ) : null}
              </>
            ) : null}
            <Pressable onPress={() => void toggleHistory(item)} style={styles.historyButton}>
              <Text style={styles.historyText}>{expanded === `history:${item.id}` ? "Tutup riwayat transaksi" : "Riwayat transaksi"}</Text>
            </Pressable>
            {expanded === `history:${item.id}` ? (
              <View style={styles.historyList}>
                {(histories[item.id] ?? []).length ? histories[item.id].map((transaction) => (
                  <View key={transaction.id} style={styles.historyRow}>
                    <Text style={styles.historyName}>{transaction.paymentMethod} · {rupiah(transaction.amount)}</Text>
                    <Text style={styles.detail}>{transaction.status} · {tanggal(transaction.createdAt)}</Text>
                    {transaction.reference ? <Text style={styles.detail}>Referensi Duitku: {transaction.reference}</Text> : null}
                  </View>
                )) : <Text style={styles.muted}>Belum ada transaksi.</Text>}
              </View>
            ) : null}
          </View>
        )) : null}
        {!loading ? <Pressable onPress={() => void load()} style={styles.refresh}><Text style={styles.historyText}>Perbarui status tagihan</Text></Pressable> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F4F7FB" },
  content: { padding: 20, paddingBottom: 36 },
  eyebrow: { color: "#174A78", fontSize: 13, fontWeight: "800", letterSpacing: 1 },
  title: { color: "#172B3A", fontSize: 28, fontWeight: "800", marginTop: 10 },
  subtitle: { color: "#647789", fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 20 },
  card: { backgroundColor: "#FFFFFF", borderColor: "#DCE5EF", borderWidth: 1, borderRadius: 18, padding: 16, marginBottom: 14 },
  cardHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", gap: 8 },
  amount: { color: "#172B4D", fontSize: 22, fontWeight: "800" },
  badge: { color: "#8A4B08", backgroundColor: "#FFF3D6", borderRadius: 20, overflow: "hidden", paddingVertical: 6, paddingHorizontal: 10, fontSize: 12, fontWeight: "700" },
  badgePaid: { color: "#087443", backgroundColor: "#E5F5EC" },
  course: { color: "#172B4D", fontSize: 16, fontWeight: "700", marginTop: 14 },
  detail: { color: "#647789", fontSize: 13, lineHeight: 19, marginTop: 5 },
  payButton: { alignItems: "center", justifyContent: "center", minHeight: 48, borderRadius: 12, backgroundColor: "#174A78", marginTop: 16 },
  payButtonText: { color: "#FFFFFF", fontWeight: "800" },
  methodList: { backgroundColor: "#F4F7FB", borderRadius: 12, marginTop: 12, padding: 12, gap: 8 },
  methodHeading: { color: "#172B4D", fontSize: 14, fontWeight: "800", marginBottom: 3 },
  method: { backgroundColor: "#FFFFFF", borderRadius: 10, padding: 12 },
  methodName: { color: "#172B4D", fontWeight: "700" },
  methodFee: { color: "#647789", fontSize: 12, marginTop: 4 },
  historyButton: { paddingVertical: 12, alignItems: "center" },
  historyText: { color: "#174A78", fontSize: 14, fontWeight: "700" },
  historyList: { borderTopColor: "#E2E8F0", borderTopWidth: 1, paddingTop: 8, gap: 10 },
  historyRow: { paddingVertical: 6 },
  historyName: { color: "#172B4D", fontSize: 14, fontWeight: "700" },
  refresh: { alignItems: "center", padding: 14 },
  loading: { alignItems: "center", gap: 8, paddingVertical: 32 },
  muted: { color: "#647789", fontSize: 13 },
  error: { backgroundColor: "#FCEBEC", padding: 14, borderRadius: 12, marginBottom: 14 },
  errorText: { color: "#B42332", lineHeight: 20 },
  retry: { color: "#174A78", fontWeight: "800", marginTop: 8 },
});
