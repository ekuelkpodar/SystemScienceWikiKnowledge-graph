import { lazy, Suspense, useEffect } from "react";
import { GraphProvider } from "./lib/graphContext";
import { buildHash, useRoute, VIEWS } from "./lib/router";
import { Loading } from "./components/ui";
import { Explore } from "./views/Explore";

const Lineage = lazy(() => import("./views/Lineage"));
const Connect = lazy(() => import("./views/Connect"));
const Seeds = lazy(() => import("./views/Seeds"));
const Ideas = lazy(() => import("./views/Ideas"));
const Founders = lazy(() => import("./views/Founders"));
const FieldFlow = lazy(() => import("./views/FieldFlow"));
const Schools = lazy(() => import("./views/Schools"));
const PowerLaws = lazy(() => import("./views/PowerLaws"));
const MissingLinks = lazy(() => import("./views/MissingLinks"));
const Ask = lazy(() => import("./views/Ask"));
const About = lazy(() => import("./views/About"));

export function App() {
  const route = useRoute();
  useEffect(() => {
    const label = VIEWS.find((v) => v.id === route.view)?.label;
    document.title = `${label} · Systems Science Genealogy`;
  }, [route.view]);

  return (
    <GraphProvider>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-raised focus:px-3 focus:py-2"
        onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b hairline bg-page/90 backdrop-blur">
        <nav aria-label="Views" className="flex h-14 items-center gap-6 overflow-x-auto px-5">
          <a href={buildHash("explore")} className="display shrink-0 text-lg text-ink">
            Systems Science <span className="italic text-ink-2">Genealogy</span>
          </a>
          <ul className="flex gap-1 text-sm">
            {VIEWS.map((v) => (
              <li key={v.id}>
                <a href={buildHash(v.id)} aria-current={route.view === v.id ? "page" : undefined}
                  className={`block whitespace-nowrap rounded-md px-2.5 py-1.5 ${route.view === v.id ? "bg-raised text-ink" : "text-ink-2 hover:text-ink"}`}>
                  {v.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="outline-none">
        <Suspense fallback={<Loading />}>
          {route.view === "explore" && <Explore route={route} />}
          {route.view === "lineage" && <Lineage route={route} />}
          {route.view === "connect" && <Connect route={route} />}
          {route.view === "seeds" && <Seeds route={route} />}
          {route.view === "ideas" && <Ideas route={route} />}
          {route.view === "founders" && <Founders route={route} />}
          {route.view === "flow" && <FieldFlow route={route} />}
          {route.view === "schools" && <Schools />}
          {route.view === "powerlaws" && <PowerLaws route={route} />}
          {route.view === "missing" && <MissingLinks route={route} />}
          {route.view === "ask" && <Ask route={route} />}
          {route.view === "about" && <About />}
        </Suspense>
      </main>
    </GraphProvider>
  );
}
