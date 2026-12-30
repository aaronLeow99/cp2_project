import { Navigate, useSearchParams } from "react-router";

/** /search?q= of older links: search is part of Explore (ui-spec 11, D-39). */
export function SearchRoute() {
  const [params] = useSearchParams();
  const next = new URLSearchParams(params);
  // It never applied here.
  next.delete("cat");
  const query = next.toString();
  return <Navigate replace to={query ? `/explore?${query}` : "/explore"} />;
}
