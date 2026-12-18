/**
 * Pages de l'application, côté client (History API) : l'adresse garde l'endroit où l'on est
 * quand on recharge la page.
 *   /            accueil
 *   /ia          préparation d'un duel contre l'IA
 *   /duel        duel en cours
 *   /decks       galerie des decks
 *   /decks/<id>  édition d'un deck
 *   /online      parties en ligne (hall)
 *   /party/<code>  une partie en ligne (salle d'attente, puis duel)
 *   /regarder/<code>  regarder une partie en ligne (spectateur)
 *   /tutoriel      tutoriel (leçons guidées)
 *   /tutoriel/<id> une leçon en cours (reprise au même endroit après un rechargement)
 *   /legendes      duellistes de l'animé, par série
 *   /legendes/<série>  les duellistes d'une série
 *   /historique    historique et statistiques des parties (compte connecté)
 *   /replay/<id>   revoir une de ses parties
 *   /r/<jeton>     replay partagé par lien (lisible sans compte)
 * Anciennes adresses (/en-ligne, /partie/<code>) : toujours reconnues, pour les liens déjà envoyés.
 */
import { useCallback, useEffect, useState } from "react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

export type Route =
  | { page: "home" }
  | { page: "setup" }
  | { page: "duel" }
  | { page: "decks"; deckId: string | null }
  | { page: "online" }
  | { page: "party"; code: string }
  | { page: "watch"; code: string }
  | { page: "history" }
  | { page: "legends"; series: string | null }
  | { page: "tutorial"; lesson?: string | null }
  | { page: "replay"; id: number | null; token: string | null };

function parse(pathname: string): Route {
  const path = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname;
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "duel") return { page: "duel" };
  if (parts[0] === "ia") return { page: "setup" };
  if (parts[0] === "historique") return { page: "history" };
  if (parts[0] === "legendes") return { page: "legends", series: parts[1] ?? null };
  if (parts[0] === "tutoriel") return { page: "tutorial", lesson: parts[1] ?? null };
  if (parts[0] === "replay" && /^\d{1,12}$/.test(parts[1] ?? "")) return { page: "replay", id: Number(parts[1]), token: null };
  if (parts[0] === "r" && /^[\w-]{20,64}$/.test(parts[1] ?? "")) return { page: "replay", id: null, token: parts[1]! };
  if (parts[0] === "decks") return { page: "decks", deckId: parts[1] ?? null };
  if (parts[0] === "online" || parts[0] === "en-ligne") return { page: "online" };
  if ((parts[0] === "party" || parts[0] === "partie" || parts[0] === "regarder") && parts[1]) {
    const code = parts[1].toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (/^[A-Z0-9]{6}$/.test(code)) return parts[0] === "regarder" ? { page: "watch", code } : { page: "party", code };
  }
  return { page: "home" };
}

export function routePath(r: Route): string {
  const path = r.page === "duel" ? "/duel"
    : r.page === "decks" ? `/decks${r.deckId ? `/${encodeURIComponent(r.deckId)}` : ""}`
    : r.page === "online" ? "/online"
    : r.page === "party" ? `/party/${r.code}`
    : r.page === "watch" ? `/regarder/${r.code}`
    : r.page === "setup" ? "/ia"
    : r.page === "history" ? "/historique"
    : r.page === "legends" ? `/legendes${r.series ? `/${encodeURIComponent(r.series)}` : ""}`
    : r.page === "tutorial" ? `/tutoriel${r.lesson ? `/${encodeURIComponent(r.lesson)}` : ""}`
    : r.page === "replay" ? (r.token ? `/r/${r.token}` : `/replay/${r.id}`)
    : "/";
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
