import React, { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_DEFAULT } from "react-native-maps";

export interface PlaceMapProps {
  points: { n: number; lat: number; lon: number; label: string }[];
  // The number of the stop to bring into view.
  focus?: number;
}

export default function PlaceMap({ points, focus }: PlaceMapProps) {
  const map = useRef<MapView>(null);
  const spots = points.map((p) => ({ latitude: p.lat, longitude: p.lon }));

  useEffect(() => {
    if (spots.length) map.current?.fitToCoordinates(spots, { edgePadding: { top: 30, right: 30, bottom: 30, left: 30 } });
  }, [points.length]);

  useEffect(() => {
    const target = points.find((p) => p.n === focus);
    if (target) {
      map.current?.animateToRegion({ latitude: target.lat, longitude: target.lon, latitudeDelta: 0.3, longitudeDelta: 0.3 });
    }
  }, [focus]);

  return (
    <View style={styles.box}>
      <MapView ref={map} provider={PROVIDER_DEFAULT} style={StyleSheet.absoluteFill}>
        <Polyline coordinates={spots} strokeColor="#2c3e50" strokeWidth={2} />
        {points.map((p) => (
          <Marker key={p.n} coordinate={{ latitude: p.lat, longitude: p.lon }} title={`${p.n}. ${p.label}`} />
        ))}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: 280, borderRadius: 10, overflow: "hidden" },
});
