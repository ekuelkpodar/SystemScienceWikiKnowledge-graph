export const fmt = (n: number) => n.toLocaleString("en-US");
export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;

export function years(birth?: number | null, death?: number | null): string {
  if (!birth && !death) return "";
  return `${birth ?? "?"}–${death ?? ""}`;
}

export const wikidata = (qid: string) => `https://www.wikidata.org/wiki/${qid}`;
