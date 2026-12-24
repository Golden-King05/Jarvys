import React, { useEffect, useLayoutEffect, useRef } from "react";
import type { PanViewProps } from "./PanView";

// A box that pans in any direction by dragging (finger or mouse) and zooms with
// a pinch or the scroll wheel. The gestures are handled here because browsers
// lock a touch scroll to one axis. Half a screen of space surrounds the chart,
// so it can be moved freely even when all of it fits.
export default function PanView({ width, height, focusX, focusY, resetKey, viewport, onZoom, locked, children }: PanViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLDivElement>(null);
  const lastReset = useRef<string | null>(null);
  // The point of the chart in the middle of the view, as a fraction of it.
  const middle = useRef({ x: 0.5, y: 0.5 });
  // The point under the fingers or pointer, which should stay there through a zoom.
  const anchor = useRef<{ x: number; y: number; fx: number; fy: number; at: number } | null>(null);
  const dragged = useRef(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const zoom = useRef(onZoom);
  zoom.current = onZoom;
  const size = useRef({ width, height });
  const pad = { x: viewport.width / 2, y: viewport.height / 2 };

  const remember = () => {
    const el = box.current;
    if (!el || !el.clientWidth) return;
    middle.current = {
      x: (el.scrollLeft + el.clientWidth / 2 - pad.x) / size.current.width,
      y: (el.scrollTop + el.clientHeight / 2 - pad.y) / size.current.height,
    };
  };

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !el.clientWidth) return;
    size.current = { width, height };
    const reset = lastReset.current !== resetKey;
    lastReset.current = resetKey;
    const held = anchor.current && Date.now() - anchor.current.at < 500 ? anchor.current : null;
    anchor.current = null;
    if (!reset && held) {
      el.scrollLeft = pad.x + held.fx * width - held.x;
      el.scrollTop = pad.y + held.fy * height - held.y;
    } else {
      // A fresh chart that fits is centered whole; a bigger one opens on its middle person.
      const x = !reset ? middle.current.x * width : width <= el.clientWidth ? width / 2 : focusX;
      const y = !reset ? middle.current.y * height : height <= el.clientHeight ? height / 2 : focusY;
      el.scrollLeft = pad.x + x - el.clientWidth / 2;
      el.scrollTop = pad.y + y - el.clientHeight / 2;
    }
    remember();
  }, [width, height, resetKey, viewport.width, viewport.height]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const zoomAt = (factor: number, clientX: number, clientY: number) => {
      const view = el.getBoundingClientRect();
      const drawn = chart.current?.getBoundingClientRect();
      if (!drawn?.width) return;
      anchor.current = {
        x: clientX - view.left,
        y: clientY - view.top,
        fx: (clientX - drawn.left) / drawn.width,
        fy: (clientY - drawn.top) / drawn.height,
        at: Date.now(),
      };
      zoom.current(factor);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      // A trackpad pinch arrives as a wheel with Ctrl held, in much smaller steps.
      zoomAt(Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
    };

    const pointers = new Map<number, { x: number; y: number }>();
    const summary = () => {
      const [a, b] = [...pointers.values()];
      return b
        ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) }
        : { ...a, spread: 0 };
    };
    const down = (e: PointerEvent) => {
      if (lockedRef.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      // A finger lifted outside the page can leave a stale entry behind.
      if (e.isPrimary) pointers.clear();
      if (pointers.size === 0) dragged.current = false;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size > 1) dragged.current = true;
    };
    const move = (e: PointerEvent) => {
      const previous = pointers.get(e.pointerId);
      if (!previous) return;
      // A tap wobbles a little; it isn't a drag until it travels.
      if (!dragged.current && Math.hypot(e.clientX - previous.x, e.clientY - previous.y) < 6) return;
      dragged.current = true;
      const before = summary();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const after = summary();
      el.scrollLeft -= after.x - before.x;
      el.scrollTop -= after.y - before.y;
      if (before.spread && after.spread) zoomAt(after.spread / before.spread, after.x, after.y);
    };
    const up = (e: PointerEvent) => pointers.delete(e.pointerId);
    // Stops iOS Safari scrolling or zooming the whole page instead.
    const block = (e: Event) => e.preventDefault();

    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("touchmove", block, { passive: false });
    el.addEventListener("gesturestart", block);
    el.addEventListener("gesturechange", block);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("touchmove", block);
      el.removeEventListener("gesturestart", block);
      el.removeEventListener("gesturechange", block);
    };
  }, []);

  return (
    <div
      ref={box}
      onScroll={remember}
      // Letting go after a drag mustn't also count as tapping a person.
      onClickCapture={(e) => {
        if (dragged.current) e.stopPropagation();
        dragged.current = false;
      }}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "auto",
        scrollbarWidth: "none",
        touchAction: "none",
        overscrollBehavior: "contain",
        cursor: "grab",
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    >
      <div style={{ position: "relative", width: width + pad.x * 2, height: height + pad.y * 2 }}>
        <div ref={chart} style={{ position: "absolute", left: pad.x, top: pad.y, width, height }}>
          {children}
        </div>
      </div>
    </div>
  );
}
