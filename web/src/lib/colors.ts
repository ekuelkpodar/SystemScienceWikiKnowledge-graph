// Field colours: the validated dark-mode categorical palette (8 slots, fixed order, never cycled).
// Colour follows the field, never its rank. Everything else folds into grey.
export const FIELD_COLOR_ORDER = [
  "mathematics",
  "computer science",
  "statistics",
  "physics",
  "engineering",
  "economics",
  "operations research",
  "systems/complexity",
] as const;

const SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const OTHER_COLOR = "#6b6b6b";
export const UNKNOWN_COLOR = "#363a41";

const map = new Map<string, string>(FIELD_COLOR_ORDER.map((f, i) => [f, SERIES[i]]));

export function fieldColor(field: string): string {
  if (field === "unknown") return UNKNOWN_COLOR;
  return map.get(field) ?? OTHER_COLOR;
}

export const LEGEND = [
  ...FIELD_COLOR_ORDER.map((f) => ({ key: f, label: f, color: fieldColor(f) })),
  { key: "other fields", label: "other fields", color: OTHER_COLOR },
  { key: "unknown", label: "field unknown", color: UNKNOWN_COLOR },
];

/** Legend bucket of a field (the 8 coloured ones, "other fields", or "unknown"). */
export function legendKey(field: string): string {
  if (field === "unknown") return "unknown";
  return map.has(field) ? field : "other fields";
}
