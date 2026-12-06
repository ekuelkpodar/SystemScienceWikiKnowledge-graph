// Whole-dataset downloads, generated in the browser from graph.json so the repo carries no extra copies.
import type { GraphData } from "./data";

const csv = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const xml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type G = Pick<GraphData, "n" | "id" | "name" | "fields" | "countries" | "field" | "fieldShown" | "era" | "country" | "depth" | "school" | "desc" | "seed" | "edges" | "informal">;

const country = (g: G, i: number) => (g.country[i] >= 0 ? g.countries[g.country[i]] : "");

export function nodesCsv(g: G): string {
  const out = ["qid,name,born_or_estimated,field_recorded,field_with_inferred,country,is_seed,hops_from_seeds,school,descendants"];
  for (let i = 0; i < g.n; i++) {
    out.push([g.id[i], g.name[i], g.era[i] || "", g.fields[g.field[i]], g.fields[g.fieldShown[i]], country(g, i), g.seed[i],
      g.depth[i] < 0 ? "" : g.depth[i], g.school[i], g.desc[i]].map(csv).join(","));
  }
  return out.join("\n") + "\n";
}

export function edgesCsv(g: G): string {
  const informal = new Set(g.informal);
  const out = ["advisor_qid,student_qid,advisor,student,type"];
  for (let k = 0; k < g.edges.length; k += 2) {
    const a = g.edges[k], s = g.edges[k + 1];
    out.push([g.id[a], g.id[s], g.name[a], g.name[s], informal.has(k / 2) ? "informal" : "doctoral"].map(csv).join(","));
  }
  return out.join("\n") + "\n";
}

/** GraphML (directed advisor -> student) for Gephi, Cytoscape, NetworkX, igraph. */
export function graphml(g: G): string {
  const informal = new Set(g.informal);
  const keys: [string, string, string][] = [["name", "node", "string"], ["born", "node", "int"], ["field", "node", "string"],
    ["country", "node", "string"], ["seed", "node", "boolean"], ["descendants", "node", "int"], ["type", "edge", "string"]];
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
    ...keys.map(([id, on, type]) => `<key id="${id}" for="${on}" attr.name="${id}" attr.type="${type}"/>`),
    '<graph id="genealogy" edgedefault="directed">'];
  for (let i = 0; i < g.n; i++) {
    out.push(`<node id="${g.id[i]}"><data key="name">${xml(g.name[i])}</data>${g.era[i] ? `<data key="born">${g.era[i]}</data>` : ""}` +
      `<data key="field">${xml(g.fields[g.field[i]])}</data>${g.country[i] >= 0 ? `<data key="country">${xml(country(g, i))}</data>` : ""}` +
      `<data key="seed">${g.seed[i] ? "true" : "false"}</data><data key="descendants">${g.desc[i]}</data></node>`);
  }
  for (let k = 0; k < g.edges.length; k += 2) {
    out.push(`<edge source="${g.id[g.edges[k]]}" target="${g.id[g.edges[k + 1]]}"><data key="type">${informal.has(k / 2) ? "informal" : "doctoral"}</data></edge>`);
  }
  out.push("</graph>", "</graphml>");
  return out.join("\n") + "\n";
}
