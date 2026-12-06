import { useEffect, useState } from "react";
import { loadDetail, loadJSON, type PersonDetail, type School } from "../lib/data";
import { useGraph } from "../lib/graphContext";
import { fieldColor } from "../lib/colors";
import { navigate } from "../lib/router";
import { fmt, years, wikidata } from "../lib/format";
import { Ext } from "./ui";

/** Photo-free profile of one scholar. */
export function ProfilePanel({ index, onSelect, onClose }: { index: number; onSelect: (i: number) => void; onClose: () => void }) {
  const { g, idx } = useGraph();
  const [d, setD] = useState<PersonDetail | undefined | null>(null);
  const [schools, setSchools] = useState<Map<number, School>>(new Map());
  const qid = g?.id[index];

  useEffect(() => {
    if (!qid) return;
    setD(null);
    let live = true;
    loadDetail(qid).then((x) => live && setD(x));
    return () => {
      live = false;
    };
  }, [qid]);
  useEffect(() => {
    loadJSON<{ communities: School[] }>("schools.json").then((s) => setSchools(new Map(s.communities.map((c) => [c.id, c]))));
  }, []);

  if (!g || !idx || !qid) return null;
  const field = g.fields[g.field[index]];
  const shown = g.fields[g.fieldShown[index]];
  const advisors = idx.advisors[index];
  const students = [...idx.students[index]].sort((a, b) => g.desc[b] - g.desc[a]);
  const school = schools.get(g.school[index]);

  const PersonLink = ({ i }: { i: number }) => (
    <button onClick={() => onSelect(i)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-raised">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: fieldColor(g.fields[g.fieldShown[i]]) }} aria-hidden />
      <span className="flex-1 truncate text-ink">{g.name[i]}</span>
      {g.seed[i] === 1 && <span className="text-[10px] uppercase tracking-wider text-accent">seed</span>}
    </button>
  );

  return (
    <aside aria-label={`Profile of ${g.name[index]}`} className="flex h-full flex-col overflow-hidden">
      <div className="flex items-start justify-between gap-3 border-b hairline p-5">
        <div>
          <p className="eyebrow mb-1">{g.seed[index] ? "Systems-science seed" : g.depth[index] < 0 ? "Ancestor (beyond crawl)" : `Depth ${g.depth[index]} from seeds`}</p>
          <h2 className="display text-2xl leading-tight text-ink">{g.name[index]}</h2>
          <p className="mt-1 text-sm text-ink-2">
            {years(d?.birth, d?.death) || (g.era[index] ? `active c. ${g.era[index] + 29}` : "dates unknown")}
            {d?.phd ? ` · PhD ${d.phd}` : ""}
          </p>
        </div>
        <button onClick={onClose} className="btn" aria-label="Close profile">Close</button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
        {d === null && <p className="text-ink-3">Loading profile…</p>}
        {d?.description && <p className="text-ink-2">{d.description}</p>}

        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2">
          <dt className="text-ink-3">Field</dt>
          <dd className="flex items-center gap-2 text-ink">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: fieldColor(shown) }} aria-hidden />
            {field !== "unknown" ? field : shown !== "unknown" ? <span>{shown} <span className="text-ink-3">(inferred from neighbours)</span></span> : "unknown"}
          </dd>
          {d?.country && (<><dt className="text-ink-3">Country</dt><dd className="text-ink">{d.country}</dd></>)}
          {d?.educatedAt && (<><dt className="text-ink-3">Educated at</dt><dd className="text-ink">{d.educatedAt.join(" · ")}</dd></>)}
          {d?.employer && (<><dt className="text-ink-3">Employer</dt><dd className="text-ink">{d.employer.join(" · ")}</dd></>)}
          {d?.awards && (<><dt className="text-ink-3">Awards</dt><dd className="text-ink">{d.awards.join(" · ")}</dd></>)}
          <dt className="text-ink-3">Descendants</dt>
          <dd className="tabular text-ink">{fmt(g.desc[index])} <span className="text-ink-3">in dataset</span></dd>
          {school && (
            <>
              <dt className="text-ink-3">School</dt>
              <dd>
                <button className="text-left text-accent hover:underline" onClick={() => navigate("explore", { school: school.id })}>
                  {school.label}
                </button>
                <span className="text-ink-3"> · {fmt(school.size)} people</span>
              </dd>
            </>
          )}
        </dl>

        {d?.mergeCandidate && (
          <p className="rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-200">
            Possibly a duplicate Wikidata item — listed in the merge-candidate report.
          </p>
        )}

        <section>
          <h3 className="eyebrow mb-2">Advisors ({advisors.length})</h3>
          {advisors.length ? advisors.map((i) => <PersonLink key={i} i={i} />) : <p className="text-ink-3">None recorded in Wikidata.</p>}
        </section>
        <section>
          <h3 className="eyebrow mb-2">Students ({students.length})</h3>
          {students.slice(0, 40).map((i) => <PersonLink key={i} i={i} />)}
          {students.length > 40 && <p className="mt-1 text-ink-3">+{students.length - 40} more (see Lineage)</p>}
          {!students.length && <p className="text-ink-3">None recorded.</p>}
        </section>

        <div className="flex flex-wrap gap-3 border-t hairline pt-4">
          <Ext href={wikidata(qid)}>Wikidata {qid}</Ext>
          {d?.wikipedia && <Ext href={d.wikipedia}>Wikipedia</Ext>}
          <button className="text-accent hover:underline" onClick={() => navigate("lineage", { person: qid })}>Open lineage →</button>
          <button className="text-accent hover:underline" onClick={() => navigate("connect", { a: qid })}>Connect to someone →</button>
          <button className="text-accent hover:underline" onClick={() => navigate("ask", { person: qid })}>Ask about descendants →</button>
        </div>
      </div>
    </aside>
  );
}
