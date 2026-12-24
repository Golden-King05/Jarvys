import React, { useCallback, useEffect, useRef } from "react";
import { ScrollView, StyleSheet } from "react-native";

export interface PanViewProps {
  width: number;
  height: number;
  // The point, in content units, to bring to the middle when `resetKey` changes.
  focusX: number;
  focusY: number;
  resetKey: string;
  viewport: { width: number; height: number };
  // Pinching or scrolling the wheel asks to multiply the scale by this.
  onZoom: (factor: number) => void;
  // Stops dragging from moving the view, so it can be used to draw instead.
  locked?: boolean;
  children: React.ReactNode;
}

export default function PanView({ width, height, focusX, focusY, resetKey, viewport, locked, children }: PanViewProps) {
  const down = useRef<ScrollView>(null);
  const across = useRef<ScrollView>(null);

  const recenter = useCallback(() => {
    across.current?.scrollTo({ x: Math.max(0, focusX - viewport.width / 2), animated: false });
    down.current?.scrollTo({ y: Math.max(0, focusY - viewport.height / 2), animated: false });
  }, [focusX, focusY, viewport.width, viewport.height]);

  useEffect(recenter, [resetKey, width, height]);

  return (
    <ScrollView ref={down} scrollEnabled={!locked}>
      <ScrollView ref={across} scrollEnabled={!locked} horizontal contentContainerStyle={styles.holder} onContentSizeChange={recenter}>
        {children}
      </ScrollView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  holder: { minWidth: "100%", justifyContent: "center" },
});
