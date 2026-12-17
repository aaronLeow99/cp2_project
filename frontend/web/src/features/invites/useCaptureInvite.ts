import { useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { stashInvite } from "./storage";

/** Capture an activity link's fragment before any auth or share navigation. */
export function useCaptureInvite() {
  const location = useLocation();
  const navigate = useNavigate();
  const slug = /^\/a\/([A-Za-z0-9]{10})$/.exec(location.pathname)?.[1];
  const token = slug && location.hash.startsWith("#invite=") ? location.hash.slice(8) : undefined;
  useLayoutEffect(() => {
    if (slug && token !== undefined) {
      stashInvite(slug, token);
      void navigate(location.pathname + location.search, { replace: true, state: location.state });
    }
  }, [slug, token, navigate, location.pathname, location.search, location.state]);
  return token !== undefined;
}
