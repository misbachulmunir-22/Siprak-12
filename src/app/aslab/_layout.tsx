import { Tabs } from "expo-router";

import { TabBarIcon } from "@/components/TabBarIcon";

export default function AslabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#174A78",
        tabBarInactiveTintColor: "#7A8793",
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
        },
        tabBarStyle: {
          backgroundColor: "#FFFFFF",
          borderTopColor: "#E2E8F0",
          paddingTop: 6,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Dashboard",
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              color={color}
              size={size}
              name={{ android: "dashboard", ios: "chart.bar.fill", web: "dashboard" }}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="penugasan"
        options={{
          title: "Asprak",
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              color={color}
              size={size}
              name={{ android: "assignment_ind", ios: "person.2.fill", web: "assignment_ind" }}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="kelas"
        options={{
          title: "Kelas",
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              color={color}
              size={size}
              name={{ android: "menu_book", ios: "book", web: "menu_book" }}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="laboratorium"
        options={{
          title: "Ruangan",
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              color={color}
              size={size}
              name={{ android: "meeting_room", ios: "building.2.fill", web: "meeting_room" }}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profil"
        options={{
          title: "Profil",
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              color={color}
              size={size}
              name={{ android: "account_circle", ios: "person.crop.circle", web: "account_circle" }}
            />
          ),
        }}
      />
    </Tabs>
  );
}
