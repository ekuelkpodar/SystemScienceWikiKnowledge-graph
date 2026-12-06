import { useEffect, useMemo, useState } from "react";
import { loadJSON } from "../lib/data";
import { navigate, setParams, type Route } from "../lib/router";
import { Ext, Loading, PageHeader } from "../components/ui";
import { fmt, wikidata } from "../lib/format";
import { counts, download, linkKey, loadReview, quickStatements, reviewCsv, saveReview, validSource, type Review, type Status } from "../lib/review";

interface Sugg {
  student_qid: string; student: string; student_year: number | null; student_depth: number | null;
  advisor_qid: string; advisor: string; advisor_year: number | null;
  score: number; margin_over_next: number; candidates_considered: number;
  shared_institutions: string[]; advisor_students_at_institution: number; year_gap: number | null; same_field: boolean | null;
}
interface ML {
  split: Record<string, number>;
  results: Record<string, { auc: number; mrr: number; "hits@1": number; "hits@10": number; "hits@50": number; n_queries: number }>;
  students_without_advisor_scored: number;
  suggestions: Sugg[];
  disclaimer: string;
}

export default function MissingLinks({ route }: { route: Route }) {
  const [d, setD] = useState<ML | null>(null);
  useEffect(() => void loadJSON<ML>("missing_links.json").then(setD), []);
  const [review, setReview] = useState<Review>(loadReview);
  const tally = useMemo(() => counts(d?.suggestions ?? [], review), [d, review]);
  if (!d) return <Loading />;
  const q = (route.params.q ?? "").toLowerCase();
  const show = route.params.show ?? "";
  const rows = d.suggestions.filter((s) => {
    const st = review[linkKey(s)]?.status;
    if (show && (show === "pending" ? st !== undefined : st !== show)) return false;
    return !q || `${s.student} ${s.advisor} ${s.shared_institutions.join(" ")}`.toLowerCase().includes(q);
  });
  const update = (s: Sugg, patch: { status?: Status | null; source?: string }) => {
    setReview((old) => {
      const next = { ...old };
      const k = linkKey(s);
      if (patch.status === null) delete next[k];
      else next[k] = { ...old[k], ...(patch.status ? { status: patch.status } : {}), ...(patch.source !== undefined ? { source: patch.source } : {}) } as Review[string];
      saveReview(next);
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-7xl px-5 py-10">
      <PageHeader eyebrow="Missing links" title="Advisors Wikidata might be missing">
        A model trained on advisor links up to 2004 ranked the true advisor of {fmt(d.split.test_queries)} later students
        among 100 candidates each. We then scored candidate advisors for {fmt(d.students_without_advisor_scored)} people with
        a doctorate but no recorded advisor. <strong className="text-ink">These are suggestions to check, not facts:</strong>{" "}
        verify each on Wikidata or the Mathematics Genealogy Project before editing anything.
      </PageHeader>

      <section className="card mb-8 overflow-x-auto p-5">
        <h2 className="mb-3 text-base font-semibold text-ink">How well does it work? (students with PhD year ≥ {d.split.T_test})</h2>
        <table className="table">
          <thead><tr><th>Method</th><th>ROC-AUC</th><th>MRR</th><th>Hits@1</th><th>Hits@10</th><th>Hits@50</th></tr></thead>
          <tbody>{Object.entries(d.results).map(([k, v]) => (
            <tr key={k}><td className="text-ink">{k}</td>{[v.auc, v.mrr, v["hits@1"], v["hits@10"], v["hits@50"]].map((x, i) => <td key={i} className="tabular">{x.toFixed(3)}</td>)}</tr>
          ))}</tbody>
        </table>
        <p className="mt-3 text-xs text-ink-3">
          Only {d.split.test_students_seen_in_train_graph} of the test students appear in the earlier graph at all, so
          link-structure methods (common neighbours, Adamic–Adar) have nothing to work with; institution, era and field
          carry the signal. Real candidate pools contain only advisors from the student's own institution, which is harder
          than the test, so expect the top suggestion to be right less often than Hits@1 suggests.
        </p>
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="ml-q">Filter suggestions</label>
        <input id="ml-q" value={route.params.q ?? ""} onChange={(e) => setParams({ q: e.target.value || undefined })} placeholder="Filter by name or institution…"
          className="w-full max-w-md rounded-md border hairline bg-raised px-3 py-2 text-sm text-ink placeholder:text-ink-3" />
        <div className="flex gap-1.5" role="group" aria-label="Filter by review status">
          {([["", "All"], ["pending", `To review ${tally.pending}`], ["accept", `Accepted ${tally.accepted}`], ["reject", `Rejected ${tally.rejected}`]] as const).map(([id, label]) => (
            <button key={id} className={`chip ${show === id ? "chip-on" : ""}`} aria-pressed={show === id} onClick={() => setParams({ show: id || undefined })}>{label}</button>
          ))}
        </div>
        <span className="tabular text-xs text-ink-3">{rows.length} of {d.suggestions.length} suggestions</span>
      </div>

      <section className="card mb-4 p-4 text-sm text-ink-2" aria-label="Review and contribute">
        <p>
          <strong className="text-ink">Review, then contribute.</strong> Check a suggestion against a source (a thesis
          record, the Mathematics Genealogy Project, a university page), mark it, and paste the source link. Accepted
          links that have a source export as a{" "}
          <Ext href="https://www.wikidata.org/wiki/Help:QuickStatements">QuickStatements</Ext> batch that adds the
          doctoral advisor to Wikidata with that reference. Your review is kept in this browser only; nothing is sent
          anywhere until you submit the batch to Wikidata yourself.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn" disabled={!tally.exportable} onClick={() => download("advisor-links.quickstatements.txt", quickStatements(d.suggestions, review))}>
            Download QuickStatements ({tally.exportable})
          </button>
          <button className="btn" disabled={!(tally.accepted + tally.rejected)} onClick={() => download("advisor-link-review.csv", reviewCsv(d.suggestions, review), "text/csv")}>
            Download my review (CSV)
          </button>
          {tally.accepted > tally.exportable && (
            <span className="text-xs text-amber-200">{tally.accepted - tally.exportable} accepted without a valid source link will not be exported.</span>
          )}
        </div>
      </section>
      <div className="card overflow-x-auto p-2">
        <table className="table">
          <thead><tr><th>Student</th><th>Suggested advisor</th><th>Score</th><th>Evidence</th><th>Verify</th><th>Your review</th></tr></thead>
          <tbody>{rows.map((s) => {
            const dec = review[linkKey(s)];
            return (
            <tr key={linkKey(s)}>
              <td><button className="text-left text-ink hover:text-accent" onClick={() => navigate("explore", { node: s.student_qid })}>{s.student}</button>
                <div className="text-xs text-ink-3">{s.student_year ? `PhD/era ${s.student_year}` : ""}{s.student_depth === 0 ? " · seed" : ""}</div></td>
              <td><button className="text-left text-ink hover:text-accent" onClick={() => navigate("explore", { node: s.advisor_qid })}>{s.advisor}</button>
                <div className="text-xs text-ink-3">{s.advisor_year ? `c. ${s.advisor_year}` : ""}</div></td>
              <td className="tabular">{s.score.toFixed(3)}<div className="text-xs text-ink-3">+{s.margin_over_next.toFixed(3)} vs next of {s.candidates_considered}</div></td>
              <td className="text-xs">{s.shared_institutions.join(", ")} · advisor had {s.advisor_students_at_institution} students there
                {s.year_gap !== null ? ` · ${s.year_gap}-year gap` : ""}{s.same_field === true ? " · same field" : s.same_field === false ? " · different field" : ""}</td>
              <td className="whitespace-nowrap text-xs"><Ext href={wikidata(s.student_qid)}>student</Ext> · <Ext href={wikidata(s.advisor_qid)}>advisor</Ext></td>
              <td className="min-w-52">
                <div className="flex gap-1.5">
                  <button className={`chip ${dec?.status === "accept" ? "chip-on" : ""}`} aria-pressed={dec?.status === "accept"}
                    onClick={() => update(s, { status: dec?.status === "accept" ? null : "accept" })}>Correct</button>
                  <button className={`chip ${dec?.status === "reject" ? "chip-on" : ""}`} aria-pressed={dec?.status === "reject"}
                    onClick={() => update(s, { status: dec?.status === "reject" ? null : "reject" })}>Wrong</button>
                </div>
                {dec?.status === "accept" && (
                  <input type="url" aria-label={`Source link for ${s.student}`} placeholder="Source link (https://…)" value={dec.source ?? ""}
                    onChange={(e) => update(s, { source: e.target.value })}
                    className={`mt-2 w-full rounded-md border bg-raised px-2 py-1 text-xs text-ink placeholder:text-ink-3 ${dec.source && !validSource(dec.source) ? "border-amber-500/60" : "hairline"}`} />
                )}
              </td>
            </tr>
            );
          })}</tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-ink-3">{d.disclaimer}</p>
    </div>
  );
}
