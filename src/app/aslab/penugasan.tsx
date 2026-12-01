import RoleSwitcher from "@/components/role-switcher";
import { useSiprak } from "@/context/SiprakContext";
import { ambilSemuaKelasAslab } from "@/lib/firebase-classes";
import {
    ambilDaftarAsisten,
    ambilPraktikumKelasAslab,
    tugaskanBeberapaAsistenKePraktikum,
} from "@/lib/firebase-practicums";
import type { KelasPraktikum, Pengguna, Praktikum } from "@/types/siprak";
import { useEffect, useState } from "react";
import { bagikanTemplateCsv, cariKolom, parseCsv, pilihFileCsv } from "@/lib/csv-import";
import {
    ActivityIndicator,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

function pesanError(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Terjadi kesalahan. Coba lagi.";
}

export default function AslabScreen() {
  const { currentUser } = useSiprak();

  const [kelasList, setKelasList] = useState<KelasPraktikum[]>([]);
  const [praktikumList, setPraktikumList] = useState<Praktikum[]>([]);
  const [asistenList, setAsistenList] = useState<Pengguna[]>([]);
  const [kelasTerpilih, setKelasTerpilih] = useState("");
  const [praktikumTerpilih, setPraktikumTerpilih] = useState("");
  const [asistenTerpilih, setAsistenTerpilih] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [berhasil, setBerhasil] = useState("");

  useEffect(() => {
    let masihAktif = true;

    async function muatData() {
      try {
        const kelasPromise = ambilSemuaKelasAslab().catch((error) => {
          console.error("[aslab] query kelas ditolak:", error);
          throw error;
        });

        const asistenPromise = ambilDaftarAsisten().catch((error) => {
          console.error("[aslab] query daftar Asprak ditolak:", error);
          throw error;
        });

        const [kelas, asisten] = await Promise.all([
          kelasPromise,
          asistenPromise,
        ]);

        if (!masihAktif) return;

        setKelasList(kelas);
        setAsistenList(asisten);
      } catch (e) {
        if (masihAktif) setError(pesanError(e));
      } finally {
        if (masihAktif) setLoading(false);
      }
    }

    void muatData();

    return () => {
      masihAktif = false;
    };
  }, []);

  async function pilihKelas(kelasId: string) {
    setKelasTerpilih(kelasId);
    setPraktikumTerpilih("");
    setAsistenTerpilih([]);
    setPraktikumList([]);
    setBerhasil("");
    setError("");

    try {
      setPraktikumList(await ambilPraktikumKelasAslab(kelasId));
    } catch (e) {
      setError(pesanError(e));
    }
  }

  async function unduhTemplateAsprak() {
    setError("");
    try {
      await bagikanTemplateCsv("template-nim-asprak-siprak.csv", "nim\n");
    } catch (e) {
      setError(pesanError(e));
    }
  }

  async function imporAsprakCsv() {
    setError("");
    setBerhasil("");
    try {
      const content = await pilihFileCsv();
      if (content === null) return;
      const parsed = parseCsv(content);
      if (!parsed.length) throw new Error("File CSV tidak berisi data.");
      const header = parsed[0];
      const nimIndex = cariKolom(header, ["nim", "nomor induk mahasiswa"], 0);
      const hasHeader = header.some((cell) => ["nim", "nomor induk mahasiswa"].includes(cell.trim().toLocaleLowerCase()));
      const values = hasHeader ? parsed.slice(1) : parsed;
      const nims = [...new Set(values.map((row) => (row[nimIndex] ?? "").trim()).filter(Boolean))];
      const matched = asistenList.filter((asisten) => asisten.nim && nims.includes(asisten.nim));
      const matchedNims = new Set(matched.map((asisten) => asisten.nim));
      const missing = nims.filter((nim) => !matchedNims.has(nim));
      if (!matched.length) throw new Error("Tidak ada NIM Asprak yang cocok pada daftar akun.");
      setAsistenTerpilih((selected) => [...new Set([...selected, ...matched.map((asisten) => asisten.id)])]);
      if (missing.length) setError(`${missing.length} NIM tidak cocok dengan akun Asprak dan tidak dipilih.`);
      else setBerhasil(`${matched.length} Asprak dari CSV dipilih. Tinjau pilihan sebelum menyimpan.`);
    } catch (e) {
      setError(pesanError(e));
    }
  }

  async function tugaskanAsisten() {
    if (!kelasTerpilih || !praktikumTerpilih || !asistenTerpilih.length) {
      setError("Pilih setidaknya satu Asprak.");
      return;
    }

    const existing = praktikumDipilih?.asistenUids ?? [];
    const totalAfter = new Set([...existing, ...asistenTerpilih]).size;
    if (totalAfter > 10) {
      setError("Maksimal 10 Asprak dapat ditugaskan pada satu praktikum.");
      return;
    }
    const kelasDipilih = kelasList.find((kelas) => kelas.id === kelasTerpilih);
    const totalAsistenKelas = new Set([...(kelasDipilih?.asistenUids ?? []), ...asistenTerpilih]).size;
    if (totalAsistenKelas > 20) {
      setError("Maksimal 20 Asprak dapat terdaftar pada satu kelas.");
      return;
    }

    setBusy(true);
    setError("");
    setBerhasil("");

    try {
      await tugaskanBeberapaAsistenKePraktikum(
        kelasTerpilih,
        praktikumTerpilih,
        asistenTerpilih,
      );

      setPraktikumList(await ambilPraktikumKelasAslab(kelasTerpilih));
      setBerhasil(`${asistenTerpilih.length} Asprak berhasil ditugaskan ke praktikum.`);
      setAsistenTerpilih([]);
    } catch (e) {
      setError(pesanError(e));
    } finally {
      setBusy(false);
    }
  }

  const praktikumDipilih = praktikumList.find(
    (item) => item.id === praktikumTerpilih,
  );
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.eyebrow}>SIPRAK · ASLAB</Text>
        <Text style={styles.title}>Penugasan Asprak</Text>
        <Text style={styles.subtitle}>
          Halo, {currentUser?.nama}. Pilih praktikum dan Asprak yang bertanggung
          jawab.
        </Text>

        <RoleSwitcher />

        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#174A78" />
            <Text style={styles.helper}>Memuat kelas dan daftar Asprak…</Text>
          </View>
        ) : (
          <>
            <Text style={styles.sectionTitle}>1. Pilih kelas</Text>
            {kelasList.length === 0 ? (
              <Text style={styles.empty}>Belum ada kelas.</Text>
            ) : (
              kelasList.map((kelas) => (
                <Pressable
                  key={kelas.id}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: kelasTerpilih === kelas.id,
                  }}
                  onPress={() => void pilihKelas(kelas.id)}
                  style={[
                    styles.option,
                    kelasTerpilih === kelas.id && styles.optionSelected,
                  ]}
                >
                  <Text style={styles.optionTitle}>{kelas.nama}</Text>
                </Pressable>
              ))
            )}

            {kelasTerpilih ? (
              <>
                <Text style={styles.sectionTitle}>2. Pilih praktikum</Text>
                {praktikumList.length === 0 ? (
                  <Text style={styles.empty}>
                    Tidak ada praktikum di kelas ini.
                  </Text>
                ) : (
                  praktikumList.map((praktikum) => (
                    <Pressable
                      key={praktikum.id}
                      accessibilityRole="button"
                      accessibilityState={{
                        selected: praktikumTerpilih === praktikum.id,
                      }}
                      onPress={() => {
                        setPraktikumTerpilih(praktikum.id);
                        setAsistenTerpilih([]);
                        setBerhasil("");
                        setError("");
                      }}
                      style={[
                        styles.option,
                        praktikumTerpilih === praktikum.id &&
                          styles.optionSelected,
                      ]}
                    >
                      <Text style={styles.optionTitle}>{praktikum.nama}</Text>
                      <Text style={styles.helper}>
                        {praktikum.asistenUids.length} Asprak ditugaskan
                      </Text>
                    </Pressable>
                  ))
                )}
              </>
            ) : null}

            {praktikumTerpilih ? (
              <>
                <Text style={styles.sectionTitle}>3. Pilih Asprak</Text>
                <View style={styles.importActions}>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => void unduhTemplateAsprak()} style={styles.importButton}>
                    <Text style={styles.importButtonText}>Unduh template NIM</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => void imporAsprakCsv()} style={styles.importButton}>
                    <Text style={styles.importButtonText}>Impor pilihan dari CSV</Text>
                  </Pressable>
                </View>
                <Text style={styles.helper}>Pilih satu atau beberapa Asprak, atau impor daftar NIM. Maksimal 10 Asprak per praktikum.</Text>
                {asistenList.length === 0 ? (
                  <Text style={styles.empty}>
                    Belum ada akun dengan peran Asprak.
                  </Text>
                ) : (
                  asistenList.map((asisten) => {
                    const terpilih = asistenTerpilih.includes(asisten.id);
                    const sudahAda =
                      praktikumDipilih?.asistenUids.includes(asisten.id) ??
                      false;

                    return (
                      <Pressable
                        key={asisten.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: terpilih }}
                        onPress={() => {
                          setAsistenTerpilih((selected) => terpilih
                            ? selected.filter((uid) => uid !== asisten.id)
                            : [...selected, asisten.id]);
                          setBerhasil("");
                          setError("");
                        }}
                        style={[
                          styles.option,
                          terpilih && styles.optionSelected,
                        ]}
                      >
                        <View style={styles.assistantOptionHeader}>
                          <Text style={styles.optionTitle}>{asisten.nama}</Text>
                          <Text style={[styles.checkmark, terpilih && styles.checkmarkSelected]}>{terpilih ? "✓" : "＋"}</Text>
                        </View>
                        <Text style={styles.helper}>
                          {asisten.nim ? `NIM ${asisten.nim} · ` : ""}
                          {sudahAda ? "Sudah ditugaskan" : "Belum ditugaskan"}
                        </Text>
                      </Pressable>
                    );
                  })
                )}
              </>
            ) : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}
            {berhasil ? <Text style={styles.success}>{berhasil}</Text> : null}

            <Pressable
              accessibilityRole="button"
              disabled={
                busy ||
                !kelasTerpilih ||
                !praktikumTerpilih ||
                !asistenTerpilih.length
              }
              onPress={() => void tugaskanAsisten()}
              style={[
                styles.primaryButton,
                busy && styles.buttonDisabled,
              ]}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  {`Tugaskan ${asistenTerpilih.length} Asprak`}
                </Text>
              )}
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#F4F7FB",
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  eyebrow: {
    color: "#174A78",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 1,
  },
  title: {
    color: "#172B3A",
    fontSize: 28,
    fontWeight: "800",
    marginTop: 10,
  },
  subtitle: {
    color: "#647789",
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 16,
  },
  sectionTitle: {
    color: "#172B3A",
    fontSize: 18,
    fontWeight: "800",
    marginTop: 24,
    marginBottom: 10,
  },
  importActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 4 },
  importButton: { backgroundColor: "#E8F0FC", borderRadius: 11, paddingHorizontal: 12, paddingVertical: 10 },
  importButtonText: { color: "#174A78", fontSize: 13, fontWeight: "800" },
  assistantOptionHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  checkmark: { color: "#647789", fontSize: 20, fontWeight: "800" },
  checkmarkSelected: { color: "#174A78" },
  option: {
    backgroundColor: "#FFFFFF",
    borderColor: "#DCE5EF",
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
    padding: 16,
  },
  optionSelected: {
    backgroundColor: "#E8F0FC",
    borderColor: "#174A78",
    borderWidth: 2,
  },
  optionTitle: {
    color: "#172B3A",
    fontSize: 16,
    fontWeight: "700",
  },
  helper: {
    color: "#647789",
    fontSize: 14,
    marginTop: 5,
  },
  empty: {
    color: "#647789",
    fontSize: 14,
    paddingVertical: 8,
  },
  loading: {
    alignItems: "center",
    paddingVertical: 40,
  },
  error: {
    color: "#B42332",
    fontSize: 14,
    lineHeight: 20,
    marginTop: 18,
  },
  success: {
    color: "#087443",
    fontSize: 14,
    marginTop: 18,
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: "#174A78",
    borderRadius: 14,
    justifyContent: "center",
    marginTop: 24,
    minHeight: 54,
    paddingHorizontal: 16,
  },
  secondaryButton: {
    alignItems: "center",
    backgroundColor: "#E8F0FC",
    borderRadius: 14,
    justifyContent: "center",
    marginTop: 12,
    minHeight: 54,
    paddingHorizontal: 16,
  },
  secondaryButtonText: {
    color: "#174A78",
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
  },
  buttonDisabled: {
    backgroundColor: "#8294A5",
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
  },
});
