import React, { useMemo } from "react";
import Svg, { Circle, G, Path, Text as SvgText } from "react-native-svg";
import type { FamilyPerson, FamilyTree, PersonMark } from "../api";
import { fonts } from "../theme";
import { lifespan, siblingIds } from "../utils/familyTree";
import type { FanLayout } from "../utils/fanLayout";
import { MARKS } from "../utils/marks";

// One hue per grandparent's line, in two shades so neighbouring rings differ.
// The spouse's half has its own set.
const LINE_COLORS = [
  [
    ["#cfe0f5", "#e0ebf9"],
    ["#d2ecd8", "#e3f4e7"],
    ["#fbe2c0", "#fdeeda"],
    ["#ecd6ef", "#f4e7f6"],
  ],
  [
    ["#c5ebe8", "#dbf3f1"],
    ["#f6edb4", "#faf4d2"],
    ["#f8d3dc", "#fce6eb"],
    ["#dcdff0", "#eaecf7"],
  ],
];
const PARENT_COLORS = ["#bcd6f2", "#f4cfc4"];
const MIDDLE_COLORS = ["#2c3e50", "#5b3a5e"];
const SIBLING_COLOR = "#0e7c7b";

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
  const large = to - from > 180 ? 1 : 0;
  return `M${a.x} ${a.y} A${outer} ${outer} 0 ${large} 1 ${b.x} ${b.y} L${c.x} ${c.y} A${inner} ${inner} 0 ${large} 0 ${d.x} ${d.y} Z`;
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

// Widths are screen pixels. Someone with both marks gets a gold edge around an orange line.
function markOutline(key: string, d: string, marks: PersonMark[], width: number) {
  const colors = MARKS.filter((m) => marks.includes(m.id)).map((m) => m.color).reverse();
  return colors.map((color, i) => (
    <Path
      key={`m${key}-${i}`}
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={colors.length > 1 && i === 0 ? width * 1.8 : width}
      // The same thickness on screen at any zoom, so it still shows on the whole fan.
      vectorEffect="non-scaling-stroke"
    />
  ));
}

interface Props {
  tree: FamilyTree;
  marks: Record<string, PersonMark[]>;
  layout: FanLayout;
  focusId: string;
  spouseId?: string;
  selectedId: string;
  scale: number;
  onPressPerson: (id: string) => void;
}

function FanChart({ tree, marks, layout, focusId, spouseId, selectedId, scale, onPressPerson }: Props) {
  const { width, height } = layout;
  // Kept apart from the size, so zooming doesn't redraw hundreds of segments.
  const drawing = useMemo(() => {
  const { segments, rings, center } = layout;
  const middleRadius = rings[0] - 3;
  const outlines: React.ReactNode[] = [];

  // The person in focus fills the middle, or its left half when a spouse has the right.
  const middle = (spouseId ? [focusId, spouseId] : [focusId]).map((id, side) => {
    const person = tree.people[id];
    if (!person) return null;
    const half = `M${center} ${center - middleRadius} A${middleRadius} ${middleRadius} 0 0 ${side} ${center} ${center + middleRadius} Z`;
    const x = spouseId ? center + (side === 0 ? -1 : 1) * middleRadius * 0.47 : center;
    const stroke = id === selectedId ? "#111" : "#fff";
    if (marks[id]?.length) {
      const whole = `M${center} ${center - middleRadius} a${middleRadius} ${middleRadius} 0 1 1 -0.01 0 Z`;
      outlines.push(...markOutline(`c${side}`, spouseId ? half : whole, marks[id], 4));
    }
    return (
      <G key={side} onPress={() => onPressPerson(id)}>
        {spouseId ? (
          <Path d={half} fill={MIDDLE_COLORS[side]} stroke={stroke} strokeWidth={2.5} />
        ) : (
          <Circle cx={center} cy={center} r={middleRadius} fill={MIDDLE_COLORS[0]} stroke={stroke} strokeWidth={2.5} />
        )}
        <Label
          lines={labelLines(person, 3)}
          x={x}
          y={center}
          rotation={0}
          width={spouseId ? middleRadius - 6 : middleRadius * 2 - 8}
          fontSize={spouseId ? 11 : 12}
          color="#fff"
        />
      </G>
    );
  });

  return (
    <>
      {segments.map((segment) => {
        const g = segment.generation;
        const inner = rings[g - 1];
        const outer = rings[g];
        const { from, to } = segment;
        const d = sectorPath(center, inner, outer, from, to);
        const person = segment.id ? tree.people[segment.id] : undefined;
        if (!person) return <Path key={segment.key} d={d} fill="#f6f7f8" stroke="#fff" strokeWidth={1} />;

        const fill =
          g === 1 ? PARENT_COLORS[segment.role === "father" ? 0 : 1] : LINE_COLORS[segment.side][segment.line][g % 2];
        const doubtful = tree.people[segment.childId]?.doubts?.some((x) => x.parent === segment.role);
        if (doubtful) {
          outlines.push(
            <Path key={`d${segment.key}`} d={d} fill="none" stroke="#c0392b" strokeWidth={2} strokeDasharray="5 3" />
          );
        }
        const marked = marks[person.id];
        const markWidth = g >= 6 ? 3 : 4;
        if (person.id === selectedId) {
          // Wider under a mark, so the black still shows around it.
          const width = marked?.length ? markWidth * (marked.length > 1 ? 3 : 2) : 2.5;
          outlines.push(<Path key={`s${segment.key}`} d={d} fill="none" stroke="#111" strokeWidth={width} />);
        }
        if (marked?.length) outlines.push(...markOutline(segment.key, d, marked, markWidth));

        const mid = (from + to) / 2;
        const radius = (inner + outer) / 2;
        const arc = (radius * (to - from) * Math.PI) / 180;
        const depth = outer - inner;
        // Text follows the curve where the segment is wider than it is deep,
        // and otherwise runs outward along the spoke.
        const curved = arc >= Math.max(depth, 60);
        const fontSize = g <= 2 ? 12 : g <= 4 ? 11 : 10;
        const maxLines = Math.floor((curved ? depth - 6 : arc - 2) / (fontSize * 1.15));
        const at = pointAt(center, radius, mid);
        // Turned so the text is never upside down.
        const rotation = curved ? (Math.abs(mid) > 90 ? mid - 180 : mid) : mid >= 0 ? mid - 90 : mid + 90;
        const moreFrom = pointAt(center, outer + 5, from + (to - from) * 0.2);
        const moreTo = pointAt(center, outer + 5, from + (to - from) * 0.8);

        // A dot for someone with brothers or sisters: in a corner of a wide
        // segment, and at the far end of a narrow one, clear of the name.
        const hasSiblings = siblingIds(tree, person.id).length > 0;
        const dotRadius = outer - 5;
        const dot = curved
          ? pointAt(center, dotRadius, from + ((7 / dotRadius) * 180) / Math.PI)
          : pointAt(center, dotRadius, mid);

        return (
          <G key={segment.key} onPress={() => onPressPerson(person.id)}>
            <Path d={d} fill={fill} stroke="#fff" strokeWidth={1} />
            <Label
              lines={labelLines(person, maxLines)}
              x={at.x}
              y={at.y}
              rotation={rotation}
              width={curved ? Math.min(arc, 150) - (hasSiblings ? 30 : 8) : depth - (hasSiblings ? 28 : 8)}
              fontSize={fontSize}
            />
            {hasSiblings ? <Circle cx={dot.x} cy={dot.y} r={3.5} fill={SIBLING_COLOR} stroke="#fff" strokeWidth={1} /> : null}
            {segment.more ? (
              <Path
                d={`M${moreFrom.x} ${moreFrom.y} A${outer + 5} ${outer + 5} 0 0 1 ${moreTo.x} ${moreTo.y}`}
                stroke="#98a2ad"
                strokeWidth={3}
                fill="none"
              />
            ) : null}
          </G>
        );
      })}
      {middle}
      {outlines}
    </>
  );
  }, [tree, marks, layout, focusId, spouseId, selectedId, onPressPerson]);

  return (
    <Svg width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`}>
      {drawing}
    </Svg>
  );
}

export default React.memo(FanChart);
