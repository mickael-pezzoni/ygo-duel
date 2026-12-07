/**
 * Amis et invitations reçues (comptes) : interrogés toutes les 20 s tant qu'un composant s'y intéresse.
 */
import { useEffect, useSyncExternalStore } from "react";
import { api, type FriendsData } from "./net.ts";

let data: FriendsData | null = null;
let error: string | null = null;
const listeners = new Set<() => void>();
let users = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let snapshot: { data: FriendsData | null; error: string | null } = { data, error };

function emit() {
  snapshot = { data, error };
  for (const l of listeners) l();
}

export async function refreshFriends() {
  try {
    data = await api.friends();
    error = null;
  } catch (err) {
    error = (err as Error).message;
  }
  emit();
}

/** Amis du compte connecté (enabled : faux sans compte). */
export function useFriends(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    users++;
    if (users === 1) {
      void refreshFriends();
      timer = setInterval(() => { if (document.visibilityState === "visible") void refreshFriends(); }, 20_000);
    }
    return () => {
      users--;
      if (users === 0 && timer) { clearInterval(timer); timer = null; }
    };
  }, [enabled]);
  const s = useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => snapshot);
  return enabled ? s : { data: null, error: null };
}
