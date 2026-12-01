import { useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useSiprak } from "@/context/SiprakContext";
import type { Peran } from "@/types/siprak";

const namaPeran: Record<Peran, string> = {
  praktikan: "Praktikan",
  asisten: "Asprak",
  aslab: "Aslab",
};

export default function RoleSwitcher() {
  const router = useRouter();
  const { currentUser, switchRole } = useSiprak();

  if (!currentUser) return null;

  const roles = [
    ...new Set(currentUser.roles ?? [currentUser.peran]),
  ];

  if (roles.length < 2) return null;

  function pilihPeran(peran: Peran) {
    switchRole(peran);

    const tujuan: Href =
      peran === "praktikan"
        ? "/praktikan"
        : peran === "asisten"
          ? "/asisten"
          : "/aslab";

    router.replace(tujuan);
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Ganti portal</Text>
      <Text style={styles.subtitle}>Pilih peran yang ingin digunakan.</Text>

      <View style={styles.options}>
        {roles.map((peran) => {
          const aktif = currentUser.peran === peran;

          return (
            <Pressable
              key={peran}
              accessibilityRole="button"
              accessibilityState={{ selected: aktif }}
              disabled={aktif}
              onPress={() => pilihPeran(peran)}
              style={[styles.option, aktif && styles.optionActive]}
            >
              <Text style={[styles.optionText, aktif && styles.optionTextActive]}>
                {namaPeran[peran]}
                {aktif ? " · Aktif" : ""}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
    marginBottom: 20,
    padding: 18,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
  },
  title: {
    color: "#17324D",
    fontSize: 18,
    fontWeight: "700",
  },
  subtitle: {
    color: "#60758B",
    fontSize: 14,
  },
  options: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  option: {
    minHeight: 42,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#CCD8E6",
    borderRadius: 14,
    backgroundColor: "#F4F7FB",
  },
  optionActive: {
    borderColor: "#174A78",
    backgroundColor: "#E7F0FC",
  },
  optionText: {
    color: "#40566D",
    fontSize: 14,
    fontWeight: "600",
  },
  optionTextActive: {
    color: "#174A78",
  },
});