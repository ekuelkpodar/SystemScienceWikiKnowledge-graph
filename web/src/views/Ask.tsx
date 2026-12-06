import { useEffect, useId, useMemo, useState } from "react";
import { loadInstitutions, loadJSON } from "../lib/data";
import { useGraph } from "../lib/graphContext";
import { normalize } from "../lib/graph";
import { describe, hasQuestion, queryFromParams, RELATIONS, runQuery, SORTS, toCsv, type InstIndex } from "../lib/query";
import { fieldColor } from "../lib/colors";
import { buildHash, navigate, setParams, type Route } from "../lib/router";
import { Loading, PageHeader } from "../components/ui";
import { SearchBox } from "../components/SearchBox";
import { fmt } from "../lib/format";

interface Example { id: number; question: string; cypher: string; explanation: string; row_count: number; answer: string; source: string }
interface Answer { question: string; cypher: string; explanation: string; row_count: number; answer: string; model: string }

const API = (import.meta.env.VITE_ASK_API as string | undefined) ?? "http://localhost:8000";
const PAGE = 100;
const INPUT = "rounded-md border hairline bg-raised px-2.5 py-1.5 text-sm text-ink placeholder:text-ink-3";

// Ready-made questions: each is just a link into the builder below.
const STARTERS: { label: string; params: Record<string, string> }[] = [
  { label: "Felix Klein's descendants in computer science", params: { person: "Q76641", rel: "descendants", field: "computer science" } },
  { label: "Systems-science seeds educated at MIT", params: { seeds: "1", inst: "Massachusetts Institute of Technology", instrel: "educated" } },
  { label: "Economists born 1900–1950 with the most students", params: { field: "economics", from: "1900", to: "1950", sort: "students" } },
  { label: "Norbert Wiener's academic ancestors, earliest first", params: { person: "Q178577", rel: "ancestors", sort: "old" } },
  { label: "Operations researchers from the United Kingdom", params: { field: "operations research", country: "United Kingdom" } },
  { label: "Marvin Minsky's students", params: { person: "Q204815", rel: "students" } },
];

/** Small accessible autocomplete over a list of institution names. */
function InstitutionBox({ inst, value, onPick }: { inst: InstIndex | null; value?: string; onPick: (name: string | undefined) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const norm = useMemo(() => inst?.names.map(normalize) ?? [], [inst]);
  const hits = useMemo(() => {
    const n = normalize(q.trim());
    if (!inst || n.length < 2) return [];
    const out: number[] = [];
    // names are ordered by size, so the first matches are the largest institutions
    for (let i = 0; i < norm.length && out.length < 8; i++) if (norm[i].includes(n)) out.push(i);
    return out;
  }, [inst, norm, q]);
  const pick = (i: number) => { onPick(inst!.names[i]); setQ(""); setOpen(false); };
  return (
    <div className="relative">
      <input id={id} role="combobox" aria-label="Institution" aria-expanded={open && hits.length > 0} aria-controls={`${id}-list`}
        aria-activedescendant={open && hits[active] !== undefined ? `${id}-${active}` : undefined}
        autoComplete="off" value={q} placeholder={value ?? (inst ? "Any institution…" : "Loading institutions…")} disabled={!inst}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((x) => Math.min(x + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((x) => Math.max(x - 1, 0)); }
          else if (e.key === "Enter" && hits[active] !== undefined) { e.preventDefault(); pick(hits[active]); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className={`${INPUT} w-full ${value ? "placeholder:text-ink" : ""}`} />
      {open && hits.length > 0 && inst && (
        <ul id={`${id}-list`} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full min-w-64 overflow-auto rounded-md border hairline bg-raised py-1 shadow-2xl">
          {hits.map((i, k) => (
            <li key={i} id={`${id}-${k}`} role="option" aria-selected={k === active} onMouseEnter={() => setActive(k)}
              onMouseDown={(e) => { e.preventDefault(); pick(i); }}
              className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${k === active ? "bg-rule" : ""}`}>
              <span className="flex-1 truncate text-ink">{inst.names[i]}</span>
              <span className="tabular text-xs text-ink-3">{fmt(new Set([...inst.educated[i], ...inst.employed[i]]).size)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs text-ink-3">
      <span className="eyebrow">{label}</span>
      {children}
    </label>
  );
}

export default function Ask({ route }: { route: Route }) {
  const { g, idx } = useGraph();
  const [inst, setInst] = useState<InstIndex | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [examples, setExamples] = useState<Example[] | null>(null);
  const [live, setLive] = useState<boolean | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Answer | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => void loadInstitutions().then(setInst).catch(() => setInst(null)), []);
  useEffect(() => void loadJSON<Example[]>("ask_examples.json").then(setExamples), []);
  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1500);
    fetch(`${API}/health`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((h) => setLive(Boolean(h.neo4j)))
      .catch(() => setLive(false))
      .finally(() => clearTimeout(t));
    return () => ctl.abort();
  }, []);

  const p = route.params;
  const q = useMemo(() => (idx ? queryFromParams(p, idx.byId) : null), [idx, p]);
  const asked = q ? hasQuestion(q) : false;
  const answer = useMemo(() => (g && idx && q && asked ? runQuery(g, idx, q, inst) : null), [g, idx, q, asked, inst]);
  const queryKey = JSON.stringify({ ...p, example: undefined });
  useEffect(() => setShown(PAGE), [queryKey]);

  if (!g || !idx || !q) return <Loading />;

  const set = (patch: Record<string, string | number | undefined>) => setParams({ ...patch, example: undefined });
  const hasPerson = q.person !== undefined;
  const lineage = hasPerson && (q.rel === "descendants" || q.rel === "ancestors");
  const sorts = SORTS.filter((s) => s.id !== "gen" || lineage);
  const countries = [...g.countries].sort((a, b) => a.localeCompare(b));
  const loadingInst = !!q.inst && !inst;

  const askLLM = async (question: string) => {
    setBusy(true); setErr(null); setResult(null);
    try {
      const r = await fetch(`${API}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question }) });
      const body = await r.json();
      if (!r.ok) throw new Error(body.detail ?? `HTTP ${r.status}`);
      setResult(body);
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    if (!answer) return;
    const url = URL.createObjectURL(new Blob([toCsv(g, idx, answer.rows, g.id, hasPerson)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "genealogy-answer.csv" });
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedExample = examples?.find((e) => String(e.id) === p.example);

  return (
    <div className="mx-auto max-w-5xl px-5 py-10">
      <PageHeader eyebrow="Ask" title="Ask the genealogy a question">
        Build a question from the parts below and it is answered here in your browser, straight from the data: no
        server and no language model. Every answer is a link you can share.
      </PageHeader>

      <section className="card mb-6 p-5" aria-label="Build a question">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <Field label="Show me">
            <select className={INPUT} value={hasPerson ? q.rel : "everyone"} disabled={!hasPerson}
              onChange={(e) => set({ rel: e.target.value, sort: undefined })}>
              {!hasPerson && <option value="everyone">scholars (pick a person to ask about relatives)</option>}
              {RELATIONS.map((r) => <option key={r.id} value={r.id}>the {r.label} of</option>)}
            </select>
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="eyebrow">Person (optional)</span>
            <div className="flex gap-2">
              <div className="flex-1">
                <SearchBox onPick={(i) => set({ person: g.id[i] })} placeholder={hasPerson ? g.name[q.person!] : "Everyone, or search a scholar…"} label="Choose a scholar" />
              </div>
              {hasPerson && <button className="btn" onClick={() => set({ person: undefined, rel: undefined, gen: undefined, sort: undefined })}>Clear</button>}
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-4 border-t hairline pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Field">
            <select className={INPUT} value={q.field ?? ""} onChange={(e) => set({ field: e.target.value || undefined })}>
              <option value="">Any field</option>
              {g.fields.filter((f) => f !== "unknown").map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </Field>
          <Field label="Country">
            <select className={INPUT} value={q.country ?? ""} onChange={(e) => set({ country: e.target.value || undefined })}>
              <option value="">Any country</option>
              {countries.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Born between">
            <span className="flex items-center gap-1.5">
              <input type="number" inputMode="numeric" aria-label="Born from year" placeholder="from" className={`${INPUT} tabular w-full`}
                value={q.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} />
              <span>–</span>
              <input type="number" inputMode="numeric" aria-label="Born to year" placeholder="to" className={`${INPUT} tabular w-full`}
                value={q.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} />
            </span>
          </Field>
          {lineage ? (
            <Field label="Within generations">
              <input type="number" min={1} max={40} placeholder="any" className={`${INPUT} tabular`} value={q.gen ?? ""}
                onChange={(e) => set({ gen: e.target.value || undefined })} />
            </Field>
          ) : (
            <Field label="Minimum students">
              <input type="number" min={1} placeholder="any" className={`${INPUT} tabular`} value={q.minStudents ?? ""}
                onChange={(e) => set({ min: e.target.value || undefined })} />
            </Field>
          )}
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="eyebrow">Institution</span>
            <div className="flex gap-2">
              <select aria-label="Relation to the institution" className={`${INPUT} shrink-0`} value={q.instRel} onChange={(e) => set({ instrel: e.target.value === "any" ? undefined : e.target.value })}>
                <option value="any">studied or worked at</option>
                <option value="educated">studied at</option>
                <option value="employed">worked at</option>
              </select>
              <div className="min-w-0 flex-1"><InstitutionBox inst={inst} value={q.inst} onPick={(name) => set({ inst: name })} /></div>
              {q.inst && <button className="btn" onClick={() => set({ inst: undefined })}>Clear</button>}
            </div>
          </div>
          <Field label="Sort by">
            <select className={INPUT} value={sorts.some((s) => s.id === q.sort) ? q.sort : "desc"} onChange={(e) => set({ sort: e.target.value === "desc" ? undefined : e.target.value })}>
              {sorts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </Field>
          <label className="flex items-center gap-2 self-end pb-1.5 text-sm text-ink-2">
            <input type="checkbox" className="accent-[var(--color-accent)]" checked={q.seedsOnly} onChange={(e) => set({ seeds: e.target.checked ? "1" : undefined })} />
            Systems-science seeds only
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t hairline pt-4">
          <span className="eyebrow mr-1">Try</span>
          {STARTERS.map((s) => <a key={s.label} className="chip" href={buildHash("ask", s.params)}>{s.label}</a>)}
          <a className="chip" href={buildHash("connect")}>How are two scholars related? →</a>
        </div>
      </section>

      {asked && (
        <section className="card mb-10 p-5" aria-live="polite">
          {loadingInst ? <Loading label="Loading the institution index…" /> : answer?.problem ? (
            <p className="text-sm text-ink-2" role="alert">{answer.problem}</p>
          ) : answer && (
            <>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <h2 className="display max-w-2xl text-2xl leading-snug text-ink">{describe(g, q, answer.rows.length)}</h2>
                <div className="flex gap-2">
                  <button className="btn" onClick={() => navigator.clipboard?.writeText(location.href)}>Copy link</button>
                  <button className="btn" onClick={download} disabled={!answer.rows.length}>Download CSV</button>
                  <a className="btn" href={buildHash("ask")}>Start over</a>
                </div>
              </div>

              {answer.rows.length === 0 ? (
                <p className="text-sm text-ink-2">
                  Nothing in the data matches. Wikidata's records are incomplete, so an empty answer means “not
                  recorded”, not “does not exist”. Try removing a filter.
                </p>
              ) : (
                <>
                  {!q.field && answer.byField.length > 1 && (
                    <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2" aria-label="Answer by recorded field">
                      {answer.byField.slice(0, 7).map(([f, n]) => (
                        <li key={f} className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full" style={{ background: fieldColor(f) }} aria-hidden />
                          {f === "unknown" ? "field not recorded" : f} <span className="tabular text-ink-3">{fmt(n)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="overflow-x-auto">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Scholar</th>{lineage && <th>Generations</th>}<th>Born</th><th>Field</th><th>Country</th>
                          <th className="text-right">Students</th><th className="text-right">Descendants</th>
                        </tr>
                      </thead>
                      <tbody>
                        {answer.rows.slice(0, shown).map(({ node, gen }) => (
                          <tr key={node}>
                            <td>
                              <button className="text-left text-ink hover:text-accent" onClick={() => navigate("explore", { node: g.id[node] })}>{g.name[node]}</button>
                              {g.seed[node] === 1 && <span className="ml-2 text-[10px] uppercase tracking-wider text-accent">seed</span>}
                            </td>
                            {lineage && <td className="tabular">{gen}</td>}
                            <td className="tabular">{g.era[node] || "—"}</td>
                            <td>
                              <span className="flex items-center gap-1.5">
                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: fieldColor(g.fields[g.field[node]]) }} aria-hidden />
                                {g.fields[g.field[node]] === "unknown" ? <span className="text-ink-3">not recorded</span> : g.fields[g.field[node]]}
                              </span>
                            </td>
                            <td>{g.country[node] >= 0 ? g.countries[g.country[node]] : <span className="text-ink-3">—</span>}</td>
                            <td className="tabular text-right">{fmt(idx.students[node].length)}</td>
                            <td className="tabular text-right">{fmt(g.desc[node])}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {answer.rows.length > shown && (
                    <div className="mt-4 flex items-center gap-3 text-xs text-ink-3">
                      <button className="btn" onClick={() => setShown((s) => s + 400)}>Show more</button>
                      Showing {fmt(shown)} of {fmt(answer.rows.length)}; the CSV has all of them.
                    </div>
                  )}
                </>
              )}
              <p className="mt-4 text-xs text-ink-3">
                Answered from advisor links and profile facts recorded in Wikidata. “Born” is the birth year, or an
                estimate from the PhD year. Field and country filters match recorded values only: more than half of
                the people have no recorded field, so filtered counts are lower bounds.
              </p>
            </>
          )}
        </section>
      )}

      <section>
        <h2 className="eyebrow mb-3">Free-text questions</h2>
        {live === true ? (
          <form className="card mb-6 p-5" onSubmit={(e) => { e.preventDefault(); if (text.trim().length > 2) askLLM(text.trim()); }}>
            <label htmlFor="ask-q" className="mb-2 block text-sm text-ink-2">
              The local Ask service is running: a language model turns your question into a read-only graph query and
              answers only from the results.
            </label>
            <div className="flex gap-2">
              <input id="ask-q" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. How is Alan Turing related to John von Neumann?"
                className={`${INPUT} flex-1`} />
              <button className="btn" disabled={busy}>{busy ? "Thinking…" : "Ask"}</button>
            </div>
            {err && <p className="mt-3 text-sm text-red-300" role="alert">{err}</p>}
            {result && (
              <div className="mt-5 space-y-3" aria-live="polite">
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{result.answer}</p>
                <details className="text-xs text-ink-3">
                  <summary className="cursor-pointer">Cypher ({result.row_count} rows) · {result.model}</summary>
                  <pre className="mt-2 overflow-x-auto rounded bg-page p-3 text-ink-2">{result.cypher}</pre>
                </details>
              </div>
            )}
          </form>
        ) : (
          <details className="card mb-6 p-5 text-sm text-ink-2">
            <summary className="cursor-pointer text-ink">Typed questions need the optional local service</summary>
            <p className="mt-3">A GraphRAG service can turn a typed question into a read-only Cypher query over a Neo4j
              copy of this graph. It runs on your own machine and isn't reachable from this page. To start it:</p>
            <pre className="mt-3 overflow-x-auto rounded bg-page p-3 text-xs text-ink-2">{`docker compose up -d && make neo4j-load
ANTHROPIC_API_KEY=... make api      # serves http://localhost:8000`}</pre>
          </details>
        )}

        <p className="mb-3 text-sm text-ink-2">Ten worked examples, answered from hand-written queries with no language model:</p>
        {!examples ? <Loading /> : (
          <ul className="space-y-2">
            {examples.map((ex) => {
              const open = selectedExample?.id === ex.id;
              return (
                <li key={ex.id} className="card">
                  <button className="flex w-full items-start justify-between gap-3 p-4 text-left" aria-expanded={open}
                    onClick={() => (live ? (setText(ex.question), askLLM(ex.question)) : setParams({ example: open ? undefined : ex.id }))}>
                    <span className="text-sm text-ink">{ex.question}</span>
                    <span className="shrink-0 text-xs text-ink-3">{live ? "Ask →" : open ? "Hide" : "Show answer"}</span>
                  </button>
                  {open && (
                    <div className="space-y-3 border-t hairline p-4">
                      <p className="text-sm leading-relaxed text-ink-2">{ex.answer}</p>
                      <details className="text-xs text-ink-3">
                        <summary className="cursor-pointer">Reference Cypher ({ex.row_count} rows)</summary>
                        <pre className="mt-2 overflow-x-auto rounded bg-page p-3 text-ink-2">{ex.cypher}</pre>
                      </details>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
