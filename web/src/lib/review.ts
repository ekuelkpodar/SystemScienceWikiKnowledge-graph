// Human review of suggested advisor links, and export of the accepted ones as a Wikidata
// QuickStatements batch (P184 = doctoral advisor, S854 = reference URL). Nothing is sent anywhere:
// the reviewer downloads the batch and submits it to Wikidata themselves.
export type Status = "accept" | "reject";
export interface Decision { status: Status; source?: string }
export type Review = Record<string, Decision>; // keyed by `${student_qid}>${advisor_qid}`

export interface Link { student_qid: string; student: string; advisor_qid: string; advisor: string }

export const linkKey = (l: Pick<Link, "student_qid" | "advisor_qid">) => `${l.student_qid}>${l.advisor_qid}`;

export function validSource(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url.trim());
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".");
  } catch {
    return false;
  }
}

/** Accepted links that carry a usable reference URL: the only ones that are exported. */
export function exportable<T extends Link>(links: T[], review: Review): T[] {
  return links.filter((l) => review[linkKey(l)]?.status === "accept" && validSource(review[linkKey(l)]?.source));
}

/** QuickStatements V1 (tab-separated): student P184 advisor, referenced by URL. */
export function quickStatements(links: Link[], review: Review): string {
  return exportable(links, review)
    .map((l) => `${l.student_qid}\tP184\t${l.advisor_qid}\tS854\t"${review[linkKey(l)].source!.trim().replace(/"/g, "%22")}"`)
    .join("\n") + "\n";
}

export function counts(links: Link[], review: Review) {
  let accepted = 0, rejected = 0;
  for (const l of links) {
    const s = review[linkKey(l)]?.status;
    if (s === "accept") accepted++;
    else if (s === "reject") rejected++;
  }
  return { accepted, rejected, pending: links.length - accepted - rejected, exportable: exportable(links, review).length };
}

export function reviewCsv(links: Link[], review: Review): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = links
    .filter((l) => review[linkKey(l)])
    .map((l) => [l.student_qid, l.student, l.advisor_qid, l.advisor, review[linkKey(l)].status, review[linkKey(l)].source ?? ""].map(esc).join(","));
  return ["student_qid,student,advisor_qid,advisor,decision,source_url", ...rows].join("\n") + "\n";
}

const STORE = "missing-links-review-v1";
export function loadReview(): Review {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") as Review;
  } catch {
    return {};
  }
}
export function saveReview(r: Review) {
  try {
    localStorage.setItem(STORE, JSON.stringify(r));
  } catch {
    /* private mode: the review still works for this visit */
  }
}

export function download(filename: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
