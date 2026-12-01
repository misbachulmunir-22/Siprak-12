import { AnimatedSplashOverlay } from "@/components/animated-icon";
import { SiprakProvider, useSiprak } from "@/context/SiprakContext";
import { daftarkanPushToken } from "@/lib/push-notifications";
import * as Notifications from "expo-notifications";
import {
  DarkTheme,
  DefaultTheme,
  router,
  Stack,
  ThemeProvider,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { useColorScheme } from "react-native";

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { authReady, currentUser } = useSiprak();
  const uid = currentUser?.id;
  const peran = currentUser?.peran;
  const [notificationResponse, setNotificationResponse] =
    useState<Notifications.NotificationResponse | null>(null);
  const responseIds = useRef(new Set<string>());
  const routedResponseIds = useRef(new Set<string>());

  useEffect(() => {
    function simpanResponsNotifikasi(
      response: Notifications.NotificationResponse,
    ) {
      const id = response.notification.request.identifier;
      if (responseIds.current.has(id)) return;

      responseIds.current.add(id);
      setNotificationResponse(response);
    }

    const subscription = Notifications.addNotificationResponseReceivedListener(
      simpanResponsNotifikasi,
    );

    const responsTerakhir = Notifications.getLastNotificationResponse();
    if (responsTerakhir) {
      simpanResponsNotifikasi(responsTerakhir);
    }

    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (
      !authReady ||
      currentUser?.peran !== "praktikan" ||
      !notificationResponse
    ) {
      return;
    }

    const idRespons = notificationResponse.notification.request.identifier;
    if (routedResponseIds.current.has(idRespons)) return;

    const data = notificationResponse.notification.request.content.data ?? {};
    const invoiceId = data.invoiceId;
    const sesiId = data.sesiId;
    const type = data.type;

    if (type === "tagihan_denda" && typeof invoiceId === "string") {
      router.push({ pathname: "/praktikan/tagihan", params: { invoiceId } });
      routedResponseIds.current.add(idRespons);
      Notifications.clearLastNotificationResponse();
      return;
    }

    if (typeof sesiId !== "string" || sesiId.length === 0) {
      routedResponseIds.current.add(idRespons);
      Notifications.clearLastNotificationResponse();
      return;
    }

    if (type === "jadwal_diubah") {
      router.push({
        pathname: "/sesi/[id]",
        params: { id: sesiId },
      });
    } else if (
      type === "sesi_dibuka" ||
      type === "izin_diterima" ||
      type === "izin_ditolak"
    ) {
      router.push({
        pathname: "/presensi/[id]",
        params: { id: sesiId },
      });
    } else {
      routedResponseIds.current.add(idRespons);
      Notifications.clearLastNotificationResponse();
      return;
    }

    routedResponseIds.current.add(idRespons);
    Notifications.clearLastNotificationResponse();
  }, [authReady, currentUser?.peran, notificationResponse]);

  useEffect(() => {
    if (!authReady || !uid || peran !== "praktikan") return;

    void daftarkanPushToken(uid)
      .then((token) => {
        if (token) {
          console.info("Token push SIPRAK berhasil disimpan.");
        }
      })
      .catch((error) => {
        console.warn("Gagal mendaftarkan token push:", error);
      });
  }, [authReady, uid, peran]);
  const rutePraktikan = currentUser?.peran === "praktikan" ? "/praktikan" : "/";
  const ruteAsisten = currentUser?.peran === "asisten" ? "/asisten" : "/";

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />

      <Stack.Protected
        guard={authReady && currentUser?.peran === "asisten"}
        redirectTo={rutePraktikan}
      >
        <Stack.Screen name="asisten" />
        <Stack.Screen name="rekap/[id]" />
      </Stack.Protected>

      <Stack.Protected
        guard={authReady && currentUser?.peran === "aslab"}
        redirectTo={rutePraktikan}
      >
        <Stack.Screen name="aslab" />
        <Stack.Screen name="aslab-peserta" />
      </Stack.Protected>

      <Stack.Protected
        guard={authReady && currentUser?.peran === "praktikan"}
        redirectTo={ruteAsisten}
      >
        <Stack.Screen name="praktikan" />
        <Stack.Screen name="presensi/[id]" />
        <Stack.Screen name="presensi/scan" />
      </Stack.Protected>

      <Stack.Protected guard={authReady && currentUser !== null} redirectTo="/">
        <Stack.Screen name="sesi/[id]" />
        <Stack.Screen name="explore" />
        <Stack.Screen name="peta" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <SiprakProvider>
      <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
        <AnimatedSplashOverlay />
        <RootNavigator />
      </ThemeProvider>
    </SiprakProvider>
  );
}
