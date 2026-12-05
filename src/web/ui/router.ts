/**
 * Pages de l'application, côté client (History API) : l'adresse garde l'endroit où l'on est
 * quand on recharge la page.
 *   /            préparation du duel
 *   /duel        duel en cours
 *   /decks       galerie des decks
 *   /decks/<id>  édition d'un deck
 */
import { useCallback, useEffect, useState } from "react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

export type Route =
  | { page: "setup" }
  | { page: "duel" }
  | { page: "decks"; deckId: string | null };

function parse(pathname: string): Route {
  const path = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname;
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "duel") return { page: "duel" };
  if (parts[0] === "decks") return { page: "decks", deckId: parts[1] ?? null };
  return { page: "setup" };
}

export function routePath(r: Route): string {
  const path = r.page === "duel" ? "/duel" : r.page === "decks" ? `/decks${r.deckId ? `/${encodeURIComponent(r.deckId)}` : ""}` : "/";
  return BASE + path;
}

export function useRoute(): [Route, (r: Route, opts?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState(() => parse(location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(parse(location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navigate = useCallback((r: Route, opts?: { replace?: boolean }) => {
    const url = routePath(r);
    if (url !== location.pathname) history[opts?.replace ? "replaceState" : "pushState"](null, "", url);
    setRoute(r);
  }, []);
  return [route, navigate];
}
