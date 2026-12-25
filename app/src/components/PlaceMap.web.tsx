import React, { useEffect, useRef, useState } from "react";
import { loadLeaflet, type Leaflet } from "../utils/leaflet";
import type { PlaceMapProps } from "./PlaceMap";

// Plain text only: place names come from files and must never be read as HTML.
function label(text: string) {
  const element = document.createElement("span");
  element.textContent = text;
  return element;
}

// Numbered stops of a life, joined in order.
export default function PlaceMap({ points, focus }: PlaceMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet>(null);
  const layer = useRef<Leaflet>(null);
  const [ready, setReady] = useState(false);
  const key = points.map((p) => `${p.n}:${p.lat},${p.lon}`).join("|");

  useEffect(() => {
    let gone = false;
    loadLeaflet().then((L) => {
      if (gone || !box.current) return;
      map.current = L.map(box.current, { scrollWheelZoom: false }).setView([39.8, -98.6], 4);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map.current);
      layer.current = L.layerGroup().addTo(map.current);
      setReady(true);
    });
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const L = (window as unknown as { L?: Leaflet }).L;
    if (!ready || !L || !map.current) return;
    layer.current.clearLayers();
    const spots: [number, number][] = points.map((p) => [p.lat, p.lon]);
    if (spots.length > 1) L.polyline(spots, { color: "#2c3e50", weight: 2, dashArray: "4 6" }).addTo(layer.current);
    for (const p of points) {
      const icon = L.divIcon({
        className: "",
        iconSize: [24, 24],
        html: `<div style="width:24px;height:24px;border-radius:12px;background:#2c3e50;color:#fff;font:600 12px sans-serif;display:flex;align-items:center;justify-content:center;border:2px solid #fff">${Number(p.n)}</div>`,
      });
      L.marker([p.lat, p.lon], { icon }).bindTooltip(label(p.label)).addTo(layer.current);
    }
    if (spots.length) map.current.fitBounds(spots, { padding: [30, 30], maxZoom: 9, animate: false });
  }, [ready, key]);

  useEffect(() => {
    const target = points.find((p) => p.n === focus);
    if (ready && target) map.current?.setView([target.lat, target.lon], 11, { animate: false });
  }, [focus]);

  // Keeps the map's own stacking below anything laid over the page.
  return <div ref={box} style={{ height: 280, borderRadius: 10, overflow: "hidden", isolation: "isolate" }} />;
}
