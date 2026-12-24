import React, { useMemo } from "react";
import Svg, { Circle, G, Path, Text as SvgText } from "react-native-svg";
import type { FamilyPerson, FamilyTree } from "../api";
import { fonts } from "../theme";
import { lifespan } from "../utils/familyTree";

// Ancestors fan out over three quarters of a circle: the father's side on the
// left, the mother's on the right, the gap at the bottom.
const SWEEP = 270;
const START = -SWEEP / 2;
const CENTER_RADIUS = 58;
// The inner rings are wide enough for text that follows the curve; beyond them
// it has to run outward along the spoke, which needs a deeper ring.
const CURVED_RINGS = 3;
const PAD = 12;

// One hue per grandparent's line, in two shades so neighbouring rings differ.
const LINE_COLORS = [
  ["#cfe0f5", "#e0ebf9"],
  ["#d2ecd8", "#e3f4e7"],
  ["#fbe2c0", "#fdeeda"],
  ["#ecd6ef", "#f4e7f6"],
];
const PARENT_COLORS = ["#bcd6f2", "#f4cfc4"];

const radiusAfter = (generation: number) =>
  CENTER_RADIUS + Math.min(generation, CURVED_RINGS) * 62 + Math.max(0, generation - CURVED_RINGS) * 92;

export function fanChartSize(generations: number) {
  const radius = radiusAfter(generations);
  const center = radius + PAD;
  // The ends of the fan sit 45° below the horizontal.
  return { width: center * 2, height: center + radius * Math.SQRT1_2 + PAD, center };
}

// Degrees clockwise from straight up.
function pointAt(center: number, radius: number, degrees: number) {
  const radians = (degrees * Math.PI) / 180;
  return { x: center + radius * Math.sin(radians), y: center - radius * Math.cos(radians) };
}

function sectorPath(center: number, inner: number, outer: number, from: number, to: number) {
  const a = pointAt(center, outer, from);
  const b = pointAt(center, outer, to);
  const c = pointAt(center, inner, to);
  const d = pointAt(center, inner, from);
  return `M${a.x} ${a.y} A${outer} ${outer} 0 0 1 ${b.x} ${b.y} L${c.x} ${c.y} A${inner} ${inner} 0 0 0 ${d.x} ${d.y} Z`;
}

function fit(text: string, width: number, fontSize: number): string {
  const max = Math.floor(width / (fontSize * 0.56));
  if (text.length <= max) return text;
  return max < 2 ? "" : `${text.slice(0, max - 1)}…`;
}

// As much of name and dates as the segment has room for.
function labelLines(person: FamilyPerson, maxLines: number): string[] {
  const firstGiven = person.given.split(" ")[0];
  const years = lifespan(person);
  if (maxLines >= 3) return [person.given || "?", person.surname, years].filter(Boolean);
  const short = [firstGiven, person.surname].filter(Boolean).join(" ") || "?";
  if (maxLines === 2) return [short, years].filter(Boolean);
  return maxLines === 1 ? [short] : [];
}

function Label({
  lines,
  x,
  y,
  rotation,
  width,
  fontSize,
  color = "#1f2933",
}: {
  lines: string[];
  x: number;
  y: number;
  rotation: number;
  width: number;
  fontSize: number;
  color?: string;
}) {
  const lineHeight = fontSize * 1.15;
  return (
    <G transform={`rotate(${rotation} ${x} ${y})`}>
      {lines.map((line, i) => (
        <SvgText
          key={i}
          x={x}
          y={y + (i - (lines.length - 1) / 2) * lineHeight + fontSize * 0.35}
          fontSize={fontSize}
          fontFamily={i === 0 ? fonts.semiBold : fonts.regular}
          fill={color}
          textAnchor="middle"
        >
          {fit(line, width, fontSize)}
        </SvgText>
      ))}
    </G>
  );
}

interface Props {
  tree: FamilyTree;
  focusId: string;
  generations: number;
  selectedId: string;
  scale: number;
  onPressPerson: (id: string) => void;
}

function FanChart({ tree, focusId, generations, selectedId, scale, onPressPerson }: Props) {
  // rows[g][k] is the ancestor in slot k of generation g; bit by bit, k spells
  // out the path there (0 = father, 1 = mother).
  const rows = useMemo(() => {
    const result: (string | undefined)[][] = [[focusId]];
    for (let g = 1; g <= generations; g++) {
      result.push(
        result[g - 1].flatMap((id) => {
          const person = id ? tree.people[id] : undefined;
          return [person?.father, person?.mother];
        })
      );
    }
    return result;
  }, [tree, focusId, generations]);

  const { width, height, center } = fanChartSize(generations);
  const focus = tree.people[focusId];
  const outlines: React.ReactNode[] = [];

  return (
    <Svg width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`}>
      {rows.slice(1).map((row, index) => {
        const g = index + 1;
        const inner = radiusAfter(g - 1);
        const outer = radiusAfter(g);
        const middle = (inner + outer) / 2;
        const slot = SWEEP / row.length;
        const arc = (middle * slot * Math.PI) / 180;
        const curved = g <= CURVED_RINGS;
        const fontSize = g <= 2 ? 12 : g <= 4 ? 11 : g <= 6 ? 10 : 8.5;
        const textWidth = curved ? Math.min(arc, 150) - 8 : outer - inner - 8;
        const maxLines = Math.floor((curved ? outer - inner - 6 : arc - 2) / (fontSize * 1.15));

        return row.map((id, k) => {
          const from = START + k * slot;
          const mid = from + slot / 2;
          const d = sectorPath(center, inner, outer, from, from + slot);
          const person = id ? tree.people[id] : undefined;
          if (!person) return <Path key={`${g}-${k}`} d={d} fill="#f6f7f8" stroke="#fff" strokeWidth={1} />;

          const fill = g === 1 ? PARENT_COLORS[k] : LINE_COLORS[k >> (g - 2)][g % 2];
          const childId = rows[g - 1][k >> 1];
          const role = k % 2 === 0 ? "father" : "mother";
          const doubtful = childId ? tree.people[childId]?.doubts?.some((x) => x.parent === role) : false;
          if (doubtful) {
            outlines.push(
              <Path key={`d${g}-${k}`} d={d} fill="none" stroke="#d9730d" strokeWidth={2} strokeDasharray="5 3" />
            );
          }
          if (person.id === selectedId) {
            outlines.push(<Path key={`s${g}-${k}`} d={d} fill="none" stroke="#111" strokeWidth={2.5} />);
          }

          const at = pointAt(center, middle, mid);
          // Turned so the text is never upside down.
          const rotation = curved ? (Math.abs(mid) > 90 ? mid - 180 : mid) : mid >= 0 ? mid - 90 : mid + 90;
          const more = g === generations && (person.father || person.mother);
          const moreFrom = pointAt(center, outer + 5, from + slot * 0.2);
          const moreTo = pointAt(center, outer + 5, from + slot * 0.8);

          return (
            <G key={`${g}-${k}`} onPress={() => onPressPerson(person.id)}>
              <Path d={d} fill={fill} stroke="#fff" strokeWidth={1} />
              <Label
                lines={labelLines(person, maxLines)}
                x={at.x}
                y={at.y}
                rotation={rotation}
                width={textWidth}
                fontSize={fontSize}
              />
              {more ? (
                <Path
                  d={`M${moreFrom.x} ${moreFrom.y} A${outer + 5} ${outer + 5} 0 0 1 ${moreTo.x} ${moreTo.y}`}
                  stroke="#98a2ad"
                  strokeWidth={3}
                  fill="none"
                />
              ) : null}
            </G>
          );
        });
      })}

      {focus ? (
        <G onPress={() => onPressPerson(focus.id)}>
          <Circle
            cx={center}
            cy={center}
            r={CENTER_RADIUS - 3}
            fill="#2c3e50"
            stroke={focus.id === selectedId ? "#111" : "#fff"}
            strokeWidth={2.5}
          />
          <Label
            lines={labelLines(focus, 3)}
            x={center}
            y={center}
            rotation={0}
            width={CENTER_RADIUS * 2 - 14}
            fontSize={12}
            color="#fff"
          />
        </G>
      ) : null}
      {outlines}
    </Svg>
  );
}

export default React.memo(FanChart);
