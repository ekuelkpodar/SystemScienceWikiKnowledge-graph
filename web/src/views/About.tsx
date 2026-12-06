import { useEffect, useState } from "react";
import { loadJSON } from "../lib/data";
import { Ext, PageHeader } from "../components/ui";
import { fmt, pct } from "../lib/format";
import { useGraph } from "../lib/graphContext";
import { edgesCsv, graphml, nodesCsv } from "../lib/exportGraph";
import { download } from "../lib/review";

interface Summary { nodes_total: number; people_in_genealogy: number; edges: number; seeds_total: number; seeds_in_genealogy: number; ancestors_added: number; field_known_share: number }

const EDGE_QUERY = `SELECT ?x ?p ?y WHERE {
  VALUES ?x { wd:Q979486 wd:Q725467 … }      # batches of 300 people
  { ?x wdt:P184 ?y . BIND("P184" AS ?p) }     # doctoral advisor
  UNION
  { ?x wdt:P185 ?y . BIND("P185" AS ?p) }     # doctoral student
}`;

export default function About() {
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => void loadJSON<Summary>("summary.json").then(setS), []);
  const { g } = useGraph();
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <PageHeader eyebrow="About & methods" title="How this atlas was built">
        An academic genealogy of systems science, operations research, complexity and information science: who trained
        whom, going back as far as Wikidata records. Built from {s ? fmt(s.seeds_total) : "3,074"} seed scholars and their
        doctoral advisor/student links.
      </PageHeader>

      <div className="space-y-10 text-[15px] leading-relaxed text-ink-2">
        {s && (
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[
              ["People in the genealogy", fmt(s.people_in_genealogy)],
              ["Advisor → student links", fmt(s.edges)],
              ["Seeds with any link", `${fmt(s.seeds_in_genealogy)} of ${fmt(s.seeds_total)}`],
              ["Ancestors added beyond the crawl", fmt(s.ancestors_added)],
              ["People with a recorded field", pct(s.field_known_share, 0)],
            ].map(([k, v]) => (
              <div key={k} className="card p-4"><dt className="text-xs text-ink-3">{k}</dt><dd className="display mt-1 text-2xl text-ink">{v}</dd></div>
            ))}
          </dl>
        )}

        <section>
          <h2 className="display mb-3 text-2xl text-ink">Data</h2>
          <p>Everything comes from <Ext href="https://www.wikidata.org">Wikidata</Ext> (CC0) through its public SPARQL endpoint,
            queried in batches with every response cached so the pipeline is reproducible. A large share of the advisor links
            were imported into Wikidata from the <Ext href="https://www.mathgenealogy.org">Mathematics Genealogy Project</Ext>.</p>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li><strong className="text-ink">Doctoral links</strong>: P184 doctoral advisor and P185 doctoral student, normalised to advisor → student (99.8% are stated in both directions).</li>
            <li><strong className="text-ink">Informal links</strong>: P1066 student of and P802 student, used only between people in the original crawl.</li>
            <li><strong className="text-ink">Ancestors</strong>: the original crawl stopped 4 hops from the seeds, so advisor chains were followed upward until no new advisor appeared, using doctoral links only.</li>
            <li><strong className="text-ink">Attributes</strong>: field of work, occupation, employer, education, citizenship, dates, awards. PhD years are parsed from Math Genealogy-style descriptions (“Ph.D. Stanford University 1995”).</li>
          </ul>
          <pre className="mt-4 overflow-x-auto rounded-lg border hairline bg-panel p-4 text-xs text-ink-2">{EDGE_QUERY}</pre>
        </section>

        <section>
          <h2 className="display mb-3 text-2xl text-ink">Methods</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Fields: each person's field-of-work and occupation values vote for one of 15 broad buckets; ties go to the systems-related fields first. Unknown is kept as unknown in every analysis. The Explore view can fill in colours from advisors and students, and labels these as inferred.</li>
            <li>Founding fathers: shortest advisor paths upward from every seed; ancestors ranked by seeds reached.</li>
            <li>Power laws: discrete maximum-likelihood fits and likelihood-ratio tests (the <code>powerlaw</code> package).</li>
            <li>Schools: Leiden communities (resolution 1, fixed seed) on the undirected genealogy.</li>
            <li>Missing links: gradient boosting on institution, era, field-flow and advisor-activity features, plus node2vec embeddings, evaluated on a time-based split.</li>
            <li>Layout: igraph DrL. All randomness is seeded; the whole pipeline reruns with <code>make all</code>.</li>
          </ul>
        </section>

        <section>
          <h2 className="display mb-3 text-2xl text-ink">Caveats</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li><strong className="text-ink">Coverage bias.</strong> Wikidata and the Mathematics Genealogy Project over-represent Western, and especially US and German, academia and mathematical fields. Absence of a link is not evidence that none exists.</li>
            <li><strong className="text-ink">Missing edges.</strong> Most seeds ({s ? fmt(s.seeds_total - s.seeds_in_genealogy) : "2,295"}) have no advisor or student recorded at all. Howard T. Odum's lineage, for example, stops at his advisor because no advisor is recorded for G. Evelyn Hutchinson.</li>
            <li><strong className="text-ink">Homonyms and duplicates.</strong> Some people have two Wikidata items (often an imported Math Genealogy item next to an older one). These are flagged in a merge-candidate report, never merged automatically.</li>
            <li><strong className="text-ink">Fields are coarse.</strong> More than half of people have no recorded field; field statistics use only those that do.</li>
            <li><strong className="text-ink">Suggested links are suggestions.</strong> The Missing Links view lists model output for human review only.</li>
          </ul>
        </section>

        <section>
          <h2 className="display mb-3 text-2xl text-ink">Download the data</h2>
          <p className="mb-3">The whole genealogy shown in this atlas, for your own analysis. Files are built in your browser from the data already loaded.</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn" disabled={!g} onClick={() => g && download("genealogy-people.csv", nodesCsv(g), "text/csv")}>People (CSV)</button>
            <button className="btn" disabled={!g} onClick={() => g && download("genealogy-advisor-links.csv", edgesCsv(g), "text/csv")}>Advisor links (CSV)</button>
            <button className="btn" disabled={!g} onClick={() => g && download("genealogy.graphml", graphml(g), "application/xml")}>Network (GraphML)</button>
          </div>
          <p className="mt-2 text-xs text-ink-3">GraphML opens in Gephi, Cytoscape, NetworkX and igraph. Links run advisor → student.</p>
        </section>

        <section>
          <h2 className="display mb-3 text-2xl text-ink">Licence</h2>
          <p>Code: MIT. Data: CC0, from Wikidata. Charts can be exported as PNG from each view.</p>
        </section>
      </div>
    </div>
  );
}
