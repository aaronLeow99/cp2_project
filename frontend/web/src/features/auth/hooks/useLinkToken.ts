import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

/**
 * The secret of an emailed link, `#token=...`. A fragment never reaches the server or a Referer
 * header; it is removed from the address bar as soon as the page opens, so it is not left in the
 * history. Opening the page does not use the link: the page posts the token on a click.
 */
export function useLinkToken(): string | null {
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get("token"));
  useEffect(() => {
    if (location.hash) {
      void navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    }
  }, [location.hash, location.pathname, location.search, navigate]);
  return token || null;
}
