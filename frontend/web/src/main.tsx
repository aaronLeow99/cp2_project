import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { fetchReadiness } from "@gatherx/api-client";
import { AuthPage } from "./AuthPage";
import "./styles.css";

const OrganiserPage = lazy(async () => ({
  default: (await import("./organiser/OrganiserPage")).OrganiserPage,
}));

function ReadinessPage() {
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("Checking services…");

  useEffect(() => {
    const controller = new AbortController();
    fetchReadiness(window.location.origin, controller.signal)
      .then(setStatus)
      .catch(() => {
        if (!controller.signal.aborted) setStatus("API unavailable");
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-100 p-6 text-slate-900">
      <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8">
        <a className="text-sm underline" href="/">
          GatherX home
        </a>
        <h1 className="mt-3 text-2xl font-semibold">GatherX service status</h1>
        <p className="mt-4 text-slate-700" role="status">
          {status}
        </p>
        <button
          type="button"
          className="mt-6 rounded-md bg-slate-900 px-4 py-2 text-white"
          onClick={() => {
            setStatus("Checking services…");
            setAttempt((value) => value + 1);
          }}
        >
          Retry
        </button>
      </section>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing React root");
const page = window.location.pathname;
const content =
  page === "/organiser" ? <OrganiserPage /> : page === "/status" ? <ReadinessPage /> : <AuthPage />;
createRoot(root).render(
  <Suspense
    fallback={
      <p role="status" className="p-6">
        Loading GatherX…
      </p>
    }
  >
    {content}
  </Suspense>,
);
