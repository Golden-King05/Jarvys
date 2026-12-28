// How many of the base unit each unit is. Temperature is worked out separately.
export const UNITS = {
  Length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 },
  Weight: { g: 0.001, kg: 1, oz: 0.028349523125, lb: 0.45359237, ton: 907.18474 },
  Temperature: { "°F": 1, "°C": 1, K: 1 },
  Volume: { mL: 0.001, L: 1, tsp: 0.00492892159375, tbsp: 0.01478676478125, "fl oz": 0.0295735295625, cup: 0.2365882365, pt: 0.473176473, qt: 0.946352946, gal: 3.785411784 },
  Area: { "sq ft": 0.09290304, "sq m": 1, acre: 4046.8564224, hectare: 10000, "sq mi": 2589988.110336, "sq km": 1e6 },
  Speed: { mph: 0.44704, "km/h": 0.2777777778, "m/s": 1, knots: 0.5144444444 },
} as const;

export type UnitKind = keyof typeof UNITS;

export function convertUnit(kind: UnitKind, value: number, from: string, to: string): number {
  if (kind === "Temperature") {
    const celsius = from === "°F" ? ((value - 32) * 5) / 9 : from === "K" ? value - 273.15 : value;
    return to === "°F" ? (celsius * 9) / 5 + 32 : to === "K" ? celsius + 273.15 : celsius;
  }
  const table = UNITS[kind] as Record<string, number>;
  return (value * table[from]) / table[to];
}
