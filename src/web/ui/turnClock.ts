import { useEffect, useRef, useState } from "react";
import type { useDuel } from "./useDuel.ts";

type DuelState = ReturnType<typeof useDuel>["state"];

/**
 * Temps de réflexion par tour : chaque joueur dispose de `timer` secondes à chaque tour (remis à neuf au tour
 * suivant), décomptées seulement quand c'est à lui de répondre. À zéro : expired.mine() (une fois).
 * L'adversaire (en ligne) a 10 s de marge (délai du réseau) avant expired.opp(). Contre l'IA, seul votre temps compte.
 */
export function useTurnClock(timer: number, state: DuelState | null, expired: { mine(): void; opp(): void }) {
  const [left, setLeft] = useState<[number, number]>([timer, timer]);
  const turn = state?.board?.turn ?? 0;
  const running = !state || state.status !== "playing" ? null : state.request ? 0 : state.waiting ? 1 : null;
  const sent = useRef<[boolean, boolean]>([false, false]);
  const cb = useRef(expired);
  cb.current = expired;
  const leftRef = useRef<[number, number]>([timer, timer]);
  useEffect(() => { leftRef.current = [timer, timer]; setLeft([timer, timer]); sent.current = [false, false]; }, [turn, timer]);
  useEffect(() => {
    if (!timer || running === null) return;
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      // Décompte tenu dans une ref : les rappels (prévenir la salle, perdre contre l'IA) restent hors du rendu.
      const next: [number, number] = [...leftRef.current];
      next[running] -= dt;
      leftRef.current = next;
      setLeft(next);
      if (running === 0 && next[0] <= 0 && !sent.current[0]) { sent.current[0] = true; cb.current.mine(); }
      if (running === 1 && next[1] <= -10 && !sent.current[1]) { sent.current[1] = true; cb.current.opp(); }
    }, 250);
    return () => clearInterval(t);
  }, [timer, running]);
  if (!timer) return { me: null, opp: null, total: timer };
  return { me: Math.max(0, left[0]), opp: Math.max(0, left[1]), total: timer };
}
