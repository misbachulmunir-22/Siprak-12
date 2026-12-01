import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ConfirmationModal } from "@/components/ConfirmationModal";
import { DataState, SkeletonCards } from "@/components/DataStates";
import {
  ambilLaboratorium,
  buatLaboratorium,
  hapusLaboratorium,
  simpanLokasiLaboratorium,
  ubahLaboratorium,
  ubahStatusLaboratorium,
  buatLaboratoriumMassal,
} from "@/lib/firebase-laboratories";
import { bagikanTemplateCsv, cariKolom, parseCsv, pilihFileCsv } from "@/lib/csv-import";
import type { Laboratorium } from "@/types/siprak";

type BarisLaboratorium = {
  id: string;
  nama: string;
  latitude: string;
  longitude: string;
  radius: string;
};

function barisLaboratoriumKosong(): BarisLaboratorium {
  return { id: `${Date.now()}-${Math.random()}`, nama: "", latitude: "", longitude: "", radius: "50" };
}

function angkaDariInput(value: string): number {
  return Number(value.trim().replace(",", "."));
}

export default function LaboratoriumManagerScreen() {
  const router = useRouter();

  const [items, setItems] = useState<Laboratorium[]>([]);
  const [editing, setEditing] = useState<Laboratorium | null>(null);
  const [name, setName] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [radius, setRadius] = useState("50");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [modal, setModal] = useState(false);
  const [bulkModal, setBulkModal] = useState(false);
  const [bulkRows, setBulkRows] = useState<BarisLaboratorium[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState("");

  const [pendingDelete, setPendingDelete] = useState<Laboratorium | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");

    try {
      setItems(await ambilLaboratorium());
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Data ruangan gagal dimuat.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  function openForm(item?: Laboratorium) {
    setEditing(item ?? null);
    setName(item?.nama ?? "");
    setLatitude(
      typeof item?.latitude === "number" ? String(item.latitude) : "",
    );
    setLongitude(
      typeof item?.longitude === "number" ? String(item.longitude) : "",
    );
    setRadius(
      typeof item?.radiusPresensiMeter === "number"
        ? String(item.radiusPresensiMeter)
        : "50",
    );
    setFormError("");
    setModal(true);
  }

  function openBulkForm() {
    setBulkRows([barisLaboratoriumKosong(), barisLaboratoriumKosong()]);
    setBulkError("");
    setBulkModal(true);
  }

  function updateBulkRow(id: string, field: keyof Omit<BarisLaboratorium, "id">, value: string) {
    setBulkRows((rows) => rows.map((row) => row.id === id ? { ...row, [field]: value } : row));
  }

  async function downloadRoomTemplate() {
    setBulkError("");
    try {
      await bagikanTemplateCsv(
        "template-ruangan-siprak.csv",
        "nama,latitude,longitude,radiusPresensiMeter\n",
      );
    } catch (error) {
      setBulkError(error instanceof Error ? error.message : "Template gagal dibagikan.");
    }
  }

  async function importRoomsCsv() {
    setBulkError("");
    try {
      const content = await pilihFileCsv();
      if (content === null) return;
      const parsed = parseCsv(content);
      if (parsed.length === 0) throw new Error("File CSV tidak berisi data.");
      const header = parsed[0];
      const nameIndex = cariKolom(header, ["nama", "name", "ruangan"], 0);
      const latIndex = cariKolom(header, ["latitude", "lat"], 1);
      const lngIndex = cariKolom(header, ["longitude", "lng", "lon"], 2);
      const radiusIndex = cariKolom(header, ["radiuspresensimeter", "radius", "radius (meter)"], 3);
      const hasHeader = header.some((cell) => ["nama", "name", "ruangan"].includes(cell.trim().toLocaleLowerCase()));
      const values = hasHeader ? parsed.slice(1) : parsed;
      const rows = values.map((row, index) => ({
        id: `csv-${Date.now()}-${index}`,
        nama: row[nameIndex] ?? "",
        latitude: row[latIndex] ?? "",
        longitude: row[lngIndex] ?? "",
        radius: row[radiusIndex] || "50",
      }));
      if (rows.length === 0) throw new Error("CSV hanya memiliki header. Tambahkan baris ruangan.");
      setBulkRows(rows);
    } catch (error) {
      setBulkError(error instanceof Error ? error.message : "File CSV tidak dapat dibaca.");
    }
  }

  async function saveBulkRooms() {
    setBulkError("");
    const rows = bulkRows.filter((row) => row.nama.trim() || row.latitude.trim() || row.longitude.trim());
    if (rows.length === 0) {
      setBulkError("Isi minimal satu baris ruangan.");
      return;
    }

    const namaYangAda = new Set(items.map((item) => item.nama.trim().toLocaleLowerCase()));
    const duplicate = rows.find((row) => namaYangAda.has(row.nama.trim().toLocaleLowerCase()));
    if (duplicate) {
      setBulkError(`Nama ruangan “${duplicate.nama}” sudah ada. Ubah namanya atau hapus baris tersebut.`);
      return;
    }

    const invalid = rows.find((row) => !row.nama.trim() || !row.latitude.trim() || !row.longitude.trim() || !row.radius.trim());
    if (invalid) {
      setBulkError("Lengkapi nama, koordinat, dan radius pada setiap baris yang diisi.");
      return;
    }

    setBulkBusy(true);
    try {
      await buatLaboratoriumMassal(rows.map((row) => ({
        nama: row.nama,
        latitude: angkaDariInput(row.latitude),
        longitude: angkaDariInput(row.longitude),
        radiusPresensiMeter: angkaDariInput(row.radius),
      })));
      setBulkModal(false);
      await load();
    } catch (error) {
      setBulkError(error instanceof Error ? error.message : "Ruangan gagal disimpan.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function save() {
    setFormError("");

    if (!name.trim()) {
      setFormError("Nama ruangan/laboratorium wajib diisi.");
      return;
    }

    if (!latitude.trim() || !longitude.trim() || !radius.trim()) {
      setFormError("Isi latitude, longitude, dan radius presensi.");
      return;
    }

    const latitudeNumber = angkaDariInput(latitude);
    const longitudeNumber = angkaDariInput(longitude);
    const radiusNumber = angkaDariInput(radius);

    if (
      !Number.isFinite(latitudeNumber) ||
      latitudeNumber < -90 ||
      latitudeNumber > 90
    ) {
      setFormError("Latitude harus berupa angka antara -90 dan 90.");
      return;
    }

    if (
      !Number.isFinite(longitudeNumber) ||
      longitudeNumber < -180 ||
      longitudeNumber > 180
    ) {
      setFormError("Longitude harus berupa angka antara -180 dan 180.");
      return;
    }

    if (
      !Number.isFinite(radiusNumber) ||
      radiusNumber < 1 ||
      radiusNumber > 5000
    ) {
      setFormError("Radius harus antara 1 dan 5000 meter.");
      return;
    }

    setBusy(true);

    try {
      let laboratorium = editing;

      if (laboratorium) {
        await ubahLaboratorium(laboratorium.id, name);
      } else {
        laboratorium = await buatLaboratorium(name);
        setEditing(laboratorium);
      }

      await simpanLokasiLaboratorium(laboratorium.id, {
        latitude: latitudeNumber,
        longitude: longitudeNumber,
        radiusPresensiMeter: radiusNumber,
      });

      setModal(false);
      await load();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Data laboratorium gagal disimpan.",
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(item: Laboratorium) {
    setLoadError("");

    try {
      await ubahStatusLaboratorium(
        item.id,
        item.status === "aktif" ? "diarsipkan" : "aktif",
      );
      await load();
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Gagal mengubah status.",
      );
    }
  }

  function confirmDelete(item: Laboratorium) {
    setDeleteError("");
    setPendingDelete(item);
  }

  async function deleteRoom() {
    if (!pendingDelete) return;

    setDeleteBusy(true);
    setDeleteError("");

    try {
      await hapusLaboratorium(pendingDelete.id);
      setPendingDelete(null);
      await load();
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : "Ruangan gagal dihapus.",
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable onPress={() => router.replace("/aslab")}>
          <Text style={styles.back}>‹ Kembali ke portal Aslab</Text>
        </Pressable>

        <Text style={styles.eyebrow}>PANEL ASLAB</Text>
        <Text style={styles.title}>Ruangan & laboratorium</Text>
        <Text style={styles.subtitle}>
          Atur titik lokasi dan radius presensi setiap laboratorium.
        </Text>

        <View style={styles.topActions}>
          <Pressable style={styles.add} onPress={() => openForm()}>
            <Text style={styles.addText}>+ Satu ruangan</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={openBulkForm}>
            <Text style={styles.secondaryText}>Tambah massal</Text>
          </Pressable>
        </View>

        {loading ? <SkeletonCards count={3} /> : null}

        {!loading && loadError ? (
          <DataState
            kind="error"
            compact
            title="Ruangan belum bisa dimuat"
            message={loadError}
            actionLabel="Coba lagi"
            onAction={() => void load()}
          />
        ) : null}

        {!loading && !loadError
          ? items.map((item) => {
              const punyaLokasi =
                typeof item.latitude === "number" &&
                typeof item.longitude === "number" &&
                typeof item.radiusPresensiMeter === "number";

              return (
                <View key={item.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.name}>{item.nama}</Text>
                    <Text
                      style={[
                        styles.badge,
                        item.status === "diarsipkan" && styles.archived,
                      ]}
                    >
                      {item.status === "aktif" ? "Aktif" : "Diarsipkan"}
                    </Text>
                  </View>

                  {punyaLokasi ? (
                    <View style={styles.locationBox}>
                      <Text style={styles.locationTitle}>Lokasi presensi</Text>
                      <Text style={styles.locationText}>
                        {item.latitude}, {item.longitude}
                      </Text>
                      <Text style={styles.locationText}>
                        Radius {item.radiusPresensiMeter} meter
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.missingLocation}>
                      Lokasi presensi belum diatur.
                    </Text>
                  )}

                  <View style={styles.actions}>
                    <Pressable
                      style={styles.secondary}
                      onPress={() => openForm(item)}
                    >
                      <Text style={styles.secondaryText}>
                        {punyaLokasi ? "Edit" : "Atur lokasi"}
                      </Text>
                    </Pressable>

                    <Pressable
                      style={styles.secondary}
                      onPress={() => void changeStatus(item)}
                    >
                      <Text style={styles.secondaryText}>
                        {item.status === "aktif" ? "Arsip" : "Unarsip"}
                      </Text>
                    </Pressable>

                    <Pressable
                      style={styles.delete}
                      onPress={() => confirmDelete(item)}
                    >
                      <Text style={styles.deleteText}>Hapus</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          : null}

        {!loading && !loadError && !items.length ? (
          <DataState
            kind="empty"
            title="Belum ada ruangan"
            message="Tambahkan laboratorium, lalu isi koordinat dan radius presensinya."
            actionLabel="+ Tambah ruangan"
            onAction={() => openForm()}
          />
        ) : null}
      </ScrollView>

      <Modal
        visible={modal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!busy) setModal(false);
        }}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.scrim}
            onPress={() => {
              if (!busy) setModal(false);
            }}
          />

          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View style={styles.modal}>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.modalTitle}>
                  {editing ? "Edit laboratorium" : "Tambah laboratorium"}
                </Text>

                <Text style={styles.fieldLabel}>Nama ruangan</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Contoh: Lab Komputer 1"
                  style={styles.input}
                  editable={!busy}
                />

                <Text style={styles.fieldLabel}>Latitude</Text>
                <TextInput
                  value={latitude}
                  onChangeText={setLatitude}
                  placeholder="-6.893"
                  style={styles.input}
                  keyboardType="decimal-pad"
                  autoCapitalize="none"
                  editable={!busy}
                />

                <Text style={styles.fieldLabel}>Longitude</Text>
                <TextInput
                  value={longitude}
                  onChangeText={setLongitude}
                  placeholder="107.610"
                  style={styles.input}
                  keyboardType="decimal-pad"
                  autoCapitalize="none"
                  editable={!busy}
                />

                <Text style={styles.fieldLabel}>Radius presensi (meter)</Text>
                <TextInput
                  value={radius}
                  onChangeText={setRadius}
                  placeholder="50"
                  style={styles.input}
                  keyboardType="number-pad"
                  editable={!busy}
                />

                {formError ? (
                  <Text style={styles.error}>{formError}</Text>
                ) : null}
              </ScrollView>
              <View style={styles.actions}>
                <Pressable
                  style={styles.secondary}
                  disabled={busy}
                  onPress={() => setModal(false)}
                >
                  <Text style={styles.secondaryText}>Batal</Text>
                </Pressable>

                <Pressable
                  style={[styles.add, busy && styles.disabledButton]}
                  disabled={busy}
                  onPress={() => void save()}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.addText}>Simpan</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal
        visible={bulkModal}
        transparent
        animationType="slide"
        onRequestClose={() => { if (!bulkBusy) setBulkModal(false); }}
      >
        <View style={styles.modalRoot}>
          <Pressable style={styles.scrim} onPress={() => { if (!bulkBusy) setBulkModal(false); }} />
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
            <View style={styles.modal}>
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <Text style={styles.modalTitle}>Tambah ruangan massal</Text>
                <Text style={styles.subtitle}>Impor CSV atau edit daftar ruangan di bawah. Setiap ruangan harus memiliki nama, koordinat, dan radius presensi.</Text>
                <View style={styles.bulkActions}>
                  <Pressable style={styles.secondary} onPress={() => void downloadRoomTemplate()}>
                    <Text style={styles.secondaryText}>Unduh template CSV</Text>
                  </Pressable>
                  <Pressable style={styles.secondary} onPress={() => void importRoomsCsv()}>
                    <Text style={styles.secondaryText}>Pilih file CSV</Text>
                  </Pressable>
                </View>
                {bulkRows.map((row, index) => (
                  <View key={row.id} style={styles.bulkRoomRow}>
                    <View style={styles.bulkRowHeader}>
                      <Text style={styles.bulkRowTitle}>Ruangan {index + 1}</Text>
                      <Pressable disabled={bulkBusy} onPress={() => setBulkRows((rows) => rows.filter((item) => item.id !== row.id))}>
                        <Text style={styles.removeRow}>Hapus</Text>
                      </Pressable>
                    </View>
                    <TextInput value={row.nama} onChangeText={(value) => updateBulkRow(row.id, "nama", value)} placeholder="Nama ruangan" style={styles.input} editable={!bulkBusy} />
                    <View style={styles.coordinateRow}>
                      <TextInput value={row.latitude} onChangeText={(value) => updateBulkRow(row.id, "latitude", value)} placeholder="Latitude" keyboardType="decimal-pad" style={[styles.input, styles.coordinateInput]} editable={!bulkBusy} />
                      <TextInput value={row.longitude} onChangeText={(value) => updateBulkRow(row.id, "longitude", value)} placeholder="Longitude" keyboardType="decimal-pad" style={[styles.input, styles.coordinateInput]} editable={!bulkBusy} />
                    </View>
                    <TextInput value={row.radius} onChangeText={(value) => updateBulkRow(row.id, "radius", value)} placeholder="Radius presensi (meter)" keyboardType="number-pad" style={styles.input} editable={!bulkBusy} />
                  </View>
                ))}
                <Pressable style={styles.secondary} onPress={() => setBulkRows((rows) => [...rows, barisLaboratoriumKosong()])}>
                  <Text style={styles.secondaryText}>+ Tambah baris</Text>
                </Pressable>
                {bulkError ? <Text style={styles.error}>{bulkError}</Text> : null}
              </ScrollView>
              <View style={styles.actions}>
                <Pressable style={styles.secondary} disabled={bulkBusy} onPress={() => setBulkModal(false)}><Text style={styles.secondaryText}>Batal</Text></Pressable>
                <Pressable style={[styles.add, bulkBusy && styles.disabledButton]} disabled={bulkBusy} onPress={() => void saveBulkRooms()}>
                  {bulkBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.addText}>Simpan {bulkRows.length} ruangan</Text>}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <ConfirmationModal
        visible={pendingDelete !== null}
        title="Hapus ruangan?"
        message={
          pendingDelete
            ? `Ruangan ${pendingDelete.nama} akan dihapus. Ruangan yang memiliki jadwal tersimpan tidak dapat dihapus.`
            : ""
        }
        confirmLabel="Hapus ruangan"
        busy={deleteBusy}
        error={deleteError}
        onCancel={() => {
          if (!deleteBusy) setPendingDelete(null);
        }}
        onConfirm={() => void deleteRoom()}
      />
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
  topActions: { flexDirection: "row", gap: 10, marginBottom: 6 },
  bulkActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  bulkRoomRow: { backgroundColor: "#F4F7FB", borderRadius: 13, marginBottom: 10, padding: 12 },
  bulkRowHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  bulkRowTitle: { color: "#172B3A", fontWeight: "800" },
  removeRow: { color: "#B42332", fontWeight: "700", padding: 4 },
  coordinateRow: { flexDirection: "row", gap: 8 },
  coordinateInput: { flex: 1, minWidth: 0 },
  back: {
    color: "#075985",
    fontWeight: "700",
    marginBottom: 24,
  },
  eyebrow: {
    color: "#174A78",
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 1.2,
  },
  title: {
    color: "#172B3A",
    fontSize: 25,
    fontWeight: "800",
    marginTop: 6,
  },
  subtitle: {
    color: "#647789",
    fontSize: 14,
    lineHeight: 20,
    marginTop: 5,
    marginBottom: 16,
  },
  add: {
    backgroundColor: "#075985",
    borderRadius: 13,
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: "center",
    alignItems: "center",
  },
  addText: {
    color: "#FFFFFF",
    fontWeight: "800",
  },
  disabledButton: {
    opacity: 0.6,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderColor: "#E2E8F0",
    borderWidth: 1,
    borderRadius: 16,
    padding: 15,
    marginTop: 12,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  name: {
    color: "#172B3A",
    fontWeight: "800",
    fontSize: 16,
    flexShrink: 1,
  },
  badge: {
    color: "#16794A",
    backgroundColor: "#E8F7EE",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 12,
    fontWeight: "700",
    overflow: "hidden",
  },
  archived: {
    color: "#9A5B00",
    backgroundColor: "#FFF4DF",
  },
  locationBox: {
    backgroundColor: "#F4F7FB",
    borderRadius: 12,
    marginTop: 14,
    padding: 12,
  },
  locationTitle: {
    color: "#172B3A",
    fontSize: 13,
    fontWeight: "800",
  },
  locationText: {
    color: "#526273",
    fontSize: 13,
    marginTop: 5,
  },
  missingLocation: {
    color: "#9A5B00",
    fontSize: 13,
    marginTop: 14,
  },
  actions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
    flexWrap: "wrap",
  },
  secondary: {
    backgroundColor: "#E8F2FA",
    borderRadius: 11,
    minHeight: 40,
    paddingHorizontal: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    color: "#075985",
    fontWeight: "700",
  },
  delete: {
    backgroundColor: "#FEF0EF",
    borderRadius: 11,
    minHeight: 40,
    paddingHorizontal: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  deleteText: {
    color: "#B42318",
    fontWeight: "700",
  },
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(15,23,42,0.4)",
  },
  modal: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "90%",
    padding: 22,
    paddingBottom: 32,
  },
  modalTitle: {
    color: "#172B3A",
    fontSize: 21,
    fontWeight: "800",
  },
  modalSubtitle: {
    color: "#647789",
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
    marginBottom: 12,
  },
  fieldLabel: {
    color: "#334155",
    fontSize: 14,
    fontWeight: "700",
    marginTop: 12,
  },
  input: {
    borderColor: "#D6E2ED",
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 14,
    minHeight: 50,
    color: "#172B3A",
    marginTop: 7,
  },
  helper: {
    color: "#647789",
    fontSize: 13,
    lineHeight: 19,
    marginTop: 12,
  },
  error: {
    color: "#B42318",
    backgroundColor: "#FEF0EF",
    padding: 12,
    borderRadius: 12,
    marginTop: 12,
  },
});
