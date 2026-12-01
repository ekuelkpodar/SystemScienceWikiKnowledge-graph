import { useEffect, useState } from "react";
import { loadJSON } from "../lib/data";
import { setParams, type Route } from "../lib/router";
import { Loading, PageHeader } from "../components/ui";

interface Example { id: number; question: string; cypher: string; explanation: string; row_count: number; answer: string; source: string }
interface Answer { question: string; cypher: string; explanation: string; row_count: number; answer: string; model: string }

const API = (import.meta.env.VITE_ASK_API as string | undefined) ?? "http://localhost:8000";

export default function Ask({ route }: { route: Route }) {
  const [examples, setExamples] = useState<Example[] | null>(null);
  const [live, setLive] = useState<boolean | null>(null);
  const [q, setQ] = useState(route.params.q ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Answer | null>(null);
  const [err, setErr] = useState<string | null>(null);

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

  const ask = async (question: string) => {
    setParams({ q: question });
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

  const selectedExample = examples?.find((e) => String(e.id) === route.params.example);

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <PageHeader eyebrow="Ask" title="Ask the genealogy a question">
        A local GraphRAG service turns your question into a read-only Cypher query over a Neo4j copy of this graph,
        runs it, and answers only from the results, citing every person by Wikidata ID.
      </PageHeader>

      {live === null && <Loading label="Checking for the local Ask service…" />}

      {live === true && (
        <form className="card mb-8 p-5" onSubmit={(e) => { e.preventDefault(); if (q.trim().length > 2) ask(q.trim()); }}>
          <label htmlFor="ask-q" className="eyebrow mb-2 block">Your question</label>
          <div className="flex gap-2">
            <input id="ask-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. How is Alan Turing related to John von Neumann?"
              className="flex-1 rounded-md border hairline bg-raised px-3 py-2 text-sm text-ink placeholder:text-ink-3" />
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
      )}

      {live === false && (
        <div className="card mb-8 border-amber-500/30 p-5 text-sm text-ink-2">
          <p className="mb-2 text-ink">The Ask service runs locally and isn't reachable from this page right now.</p>
          <p>Below are ten example questions answered from the graph: the Cypher was written by hand and the answers are
            generated directly from the query results, with no language model. To ask your own questions, run the service:</p>
          <pre className="mt-3 overflow-x-auto rounded bg-page p-3 text-xs text-ink-2">{`docker compose up -d && make neo4j-load
ANTHROPIC_API_KEY=... make api      # serves http://localhost:8000`}</pre>
        </div>
      )}

      <section>
        <h2 className="eyebrow mb-3">Example questions</h2>
        {!examples ? <Loading /> : (
          <ul className="space-y-2">
            {examples.map((ex) => {
              const open = selectedExample?.id === ex.id;
              return (
                <li key={ex.id} className="card">
                  <button className="flex w-full items-start justify-between gap-3 p-4 text-left" aria-expanded={open}
                    onClick={() => (live ? (setQ(ex.question), ask(ex.question)) : setParams({ example: open ? undefined : ex.id }))}>
                    <span className="text-sm text-ink">{ex.question}</span>
                    <span className="text-xs text-ink-3">{live ? "Ask →" : open ? "Hide" : "Show answer"}</span>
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
