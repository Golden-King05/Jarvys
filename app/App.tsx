import React, { useEffect, useState } from "react";
import { ActivityIndicator, Platform, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import { AuthProvider, useAuth } from "./src/AuthContext";
import { fonts } from "./src/theme";
import MainMenu from "./src/components/MainMenu";
import type { AppCommand, LayerCommand, MapData } from "./src/api";
import type { BaseLayerKind } from "./src/utils/baseLayer";
import LoginScreen from "./src/screens/LoginScreen";
import GenealogyScreen from "./src/screens/GenealogyScreen";
import HomeScreen from "./src/screens/HomeScreen";
import InventoryScreen from "./src/screens/InventoryScreen";
import JlosmeScreen from "./src/screens/JlosmeScreen";
import MapScreen from "./src/screens/MapScreen";
import SettingsScreen from "./src/screens/SettingsScreen";
import ToolsScreen, { type ToolKey } from "./src/screens/ToolsScreen";
import TimerBanner from "./src/components/TimerBanner";
import { hasReturn } from "./src/utils/romanoReturn";
import { timer } from "./src/utils/timer";
import TodayScreen from "./src/screens/TodayScreen";
import PlannerScreen from "./src/screens/PlannerScreen";
import NotesScreen from "./src/screens/NotesScreen";
import ReadingScreen from "./src/screens/ReadingScreen";
import TrackersScreen from "./src/screens/TrackersScreen";
import MinistryScreen from "./src/screens/MinistryScreen";

type Tab = "chat" | "map" | "editor" | "genealogy" | "today" | "planner" | "notes" | "reading" | "ministry" | "trackers" | "inventory" | "tools" | "settings";

function AuthedApp() {
  // Coming back from Index Romano's sign-in goes straight to Settings.
  const [tab, setTab] = useState<Tab>(() => (hasReturn() ? "settings" : "chat"));
  // Changing this starts the chat screen afresh, after its history is cleared.
  const [chatVersion, setChatVersion] = useState(0);
  // Which tool is open, so coming back to Tools lands where you were.
  const [tool, setTool] = useState<ToolKey | null>(null);
  // Mounted on first visit and then kept, so the chart keeps your place.
  const [treeOpened, setTreeOpened] = useState(false);
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [verifySignal, setVerifySignal] = useState(0);
  // Lifted out of MapScreen so they survive switching away from the Map tab
  // (MapScreen unmounts when hidden) and so the assistant's set_map_layer
  // tool can change them from the Chat tab too.
  const [showRadar, setShowRadar] = useState(false);
  const [showTimezoneBands, setShowTimezoneBands] = useState(false);
  const [showPins, setShowPins] = useState(true);
  const [showFlights, setShowFlights] = useState(false);
  const [showWikipedia, setShowWikipedia] = useState(false);
  const [showOsm, setShowOsm] = useState(false);
  const [showLidar, setShowLidar] = useState(false);
  const [lidarOpacity, setLidarOpacity] = useState(0.7);
  const [lidarContrast, setLidarContrast] = useState(100);
  const [baseLayer, setBaseLayer] = useState<BaseLayerKind>("map");

  function handleLayerCommand(cmd: LayerCommand) {
    if (cmd.layer === "radar") setShowRadar(cmd.enabled);
    else if (cmd.layer === "timezones") setShowTimezoneBands(cmd.enabled);
    else if (cmd.layer === "pins") setShowPins(cmd.enabled);
    else if (cmd.layer === "flights") setShowFlights(cmd.enabled);
    else if (cmd.layer === "wikipedia") setShowWikipedia(cmd.enabled);
  }

  // Things the chat asks the app to do.
  function handleAppCommand(cmd: AppCommand) {
    if (cmd.type === "timer") return timer.start(cmd.ms, cmd.label);
    if (cmd.type === "stopTimer") return timer.clear();
    if (cmd.screen === "genealogy") setTreeOpened(true);
    if (cmd.screen === "tools") setTool(null);
    // Long enough to read what was said before the screen changes.
    setTimeout(() => setTab(cmd.screen as Tab), 700);
  }

  return (
    <View style={styles.flex}>
      <View style={styles.tabBar}>
        <View style={styles.tabGroup}>
          <TouchableOpacity onPress={() => setTab("chat")}>
            <Text style={tab === "chat" ? styles.tabActive : styles.tab}>Chat</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setTab("map")}>
            <Text style={tab === "map" ? styles.tabActive : styles.tab}>Map</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setTab("editor")}>
            <Text style={tab === "editor" ? styles.tabActive : styles.tab}>JLOSME</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setTreeOpened(true);
              setTab("genealogy");
            }}
          >
            <Text style={tab === "genealogy" ? styles.tabActive : styles.tab}>Genealogy</Text>
          </TouchableOpacity>
        </View>
        <MainMenu
          current={tab}
          onPick={(next) => {
            // Choosing Tools while on it goes back to the list of tools.
            if (next === "tools" && tab === "tools") setTool(null);
            setTab(next);
          }}
        />
      </View>
      <TimerBanner
        onOpen={() => {
          setTool("timer");
          setTab("tools");
        }}
      />
      <View style={styles.flex}>
        <View style={[styles.flex, tab !== "chat" && styles.hidden]}>
          <HomeScreen
            key={chatVersion}
            visible={tab === "chat"}
            onOpenToday={() => setTab("today")}
            onMapData={setMapData}
            verifySignal={verifySignal}
            onLayerCommand={handleLayerCommand}
            onAppCommand={handleAppCommand}
          />
        </View>
        {tab === "map" ? (
          <MapScreen
            mapData={mapData}
            onVerifyMap={() => {
              setTab("chat");
              setVerifySignal((n) => n + 1);
            }}
            showRadar={showRadar}
            setShowRadar={setShowRadar}
            showTimezoneBands={showTimezoneBands}
            setShowTimezoneBands={setShowTimezoneBands}
            showPins={showPins}
            setShowPins={setShowPins}
            showFlights={showFlights}
            setShowFlights={setShowFlights}
            showWikipedia={showWikipedia}
            setShowWikipedia={setShowWikipedia}
            showOsm={showOsm}
            setShowOsm={setShowOsm}
            showLidar={showLidar}
            setShowLidar={setShowLidar}
            lidarOpacity={lidarOpacity}
            setLidarOpacity={setLidarOpacity}
            lidarContrast={lidarContrast}
            setLidarContrast={setLidarContrast}
            baseLayer={baseLayer}
            setBaseLayer={setBaseLayer}
          />
        ) : null}
        {tab === "editor" ? <JlosmeScreen /> : null}
        {treeOpened ? (
          <View style={[styles.flex, tab !== "genealogy" && styles.hidden]}>
            <GenealogyScreen />
          </View>
        ) : null}
        {tab === "inventory" ? <InventoryScreen /> : null}
        {tab === "tools" ? <ToolsScreen tool={tool} onPick={setTool} /> : null}
        {tab === "settings" ? <SettingsScreen onChatCleared={() => setChatVersion((n) => n + 1)} /> : null}
        {tab === "today" ? <TodayScreen onOpen={setTab} /> : null}
        {tab === "planner" ? <PlannerScreen /> : null}
        {tab === "notes" ? <NotesScreen /> : null}
        {tab === "reading" ? <ReadingScreen /> : null}
        {tab === "ministry" ? <MinistryScreen /> : null}
        {tab === "trackers" ? <TrackersScreen /> : null}
      </View>
    </View>
  );
}

function Root() {
  const { loading, token } = useAuth();

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return token ? <AuthedApp /> : <LoginScreen />;
}

// iOS Safari rubber-bands the whole page by default — nothing here uses that
// scroll (every screen manages its own internal scrolling), so left alone it
// just lets a stray swipe drag the entire app up/down past its own edges,
// revealing blank space above or below and leaving things like the map
// mid-drag until you scroll back. Locking html/body to the viewport size
// with overflow hidden stops the outer page itself from ever scrolling.
function useLockPageScrollOnWeb() {
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const html = document.documentElement;
    const prevHtml = { overflow: html.style.overflow, height: html.style.height };
    const prevBody = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      width: document.body.style.width,
      height: document.body.style.height,
    };
    html.style.overflow = "hidden";
    html.style.height = "100%";
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.width = "100%";
    document.body.style.height = "100%";
    // overscrollBehavior isn't in React Native Web's DOM style typings.
    (document.body.style as unknown as { overscrollBehavior: string }).overscrollBehavior = "none";
    return () => {
      html.style.overflow = prevHtml.overflow;
      html.style.height = prevHtml.height;
      document.body.style.overflow = prevBody.overflow;
      document.body.style.position = prevBody.position;
      document.body.style.width = prevBody.width;
      document.body.style.height = prevBody.height;
    };
  }, []);
}

export default function App() {
  useLockPageScrollOnWeb();
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  if (!fontsLoaded) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.flex}>
      <StatusBar style="auto" />
      <AuthProvider>
        <Root />
      </AuthProvider>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hidden: { display: "none" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  tabBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  tabGroup: { flexDirection: "row", gap: 18 },
  tab: { fontFamily: fonts.regular, fontSize: 16, color: "#888" },
  tabActive: { fontFamily: fonts.semiBold, fontSize: 16, color: "#000" },
});
