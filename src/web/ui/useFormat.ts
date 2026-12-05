/**
 * Règles de construction d'un format, prêtes pour l'éditeur : limite d'exemplaires par carte
 * (banlist) et cartes autorisées. Les numéros de YGOPRODeck sont ramenés à ceux de notre catalogue
 * (par le numéro, sinon par le nom : variantes d'illustration).
 */
import { useEffect, useState } from "react";
import { formatInfo, type FormatId, type FormatPayload } from "../formats.ts";
import type { CatalogCard } from "../protocol.ts";
import { codeByName } from "./similar.ts";
import { fold, LIMITS } from "./deckRules.ts";

export interface FormatRules {
  id: FormatId;
  /** Exemplaires autorisés (0 à 3). */
  limit(code: number): number;
  /** Carte autorisée dans le format (sortie avant la date du format). */
  legal(code: number): boolean;
  /** Statut banlist, si la carte en a un. */
  status(code: number): 0 | 1 | 2 | null;
  /** Données encore en chargement, ou indisponibles. */
  state: "ready" | "loading" | "error";
  /** Le format restreint les cartes autorisées (période). */
  hasPool: boolean;
  updated?: string;
}

/** Aucune restriction (format libre, ou « ignorer la banlist » pour la partie banlist). */
export const FREE: FormatRules = { id: "libre", limit: () => LIMITS.copies, legal: () => true, status: () => null, state: "ready", hasPool: false };

const payloads = new Map<FormatId, Promise<FormatPayload | null>>();
function fetchFormat(id: FormatId): Promise<FormatPayload | null> {
  let p = payloads.get(id);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}api/format/${id}`)
      .then((r) => (r.ok ? (r.json() as Promise<FormatPayload>) : null))
      .catch(() => null);
    payloads.set(id, p);
    void p.then((d) => { if (!d) payloads.delete(id); });
  }
  return p;
}

function build(payload: FormatPayload, catalog: CatalogCard[], ignoreBanlist: boolean): FormatRules {
  const known = new Set(catalog.map((c) => c.code));
  const names = codeByName(catalog);
  const ours = (code: number, name: string) => (known.has(code) ? code : names.get(fold(name)));
  const limits = new Map<number, 0 | 1 | 2>();
  for (const [code, limit, name] of payload.banlist) {
    const c = ours(code, name);
    if (c !== undefined) limits.set(c, limit as 0 | 1 | 2);
  }
  let pool: Set<number> | null = null;
  if (payload.pool) {
    pool = new Set();
    for (const [code, name] of payload.pool) { const c = ours(code, name); if (c !== undefined) pool.add(c); }
  }
  return {
    id: payload.id,
    limit: (code) => (ignoreBanlist ? LIMITS.copies : limits.get(code) ?? LIMITS.copies),
    legal: (code) => !pool || pool.has(code),
    status: (code) => limits.get(code) ?? null,
    state: "ready",
    hasPool: pool !== null,
    updated: payload.updated,
  };
}

export function useFormat(id: FormatId | undefined, catalog: CatalogCard[] | null, ignoreBanlist = false): FormatRules {
  const info = formatInfo(id);
  const [rules, setRules] = useState<FormatRules>(FREE);
  useEffect(() => {
    if (!info.remote) { setRules(FREE); return; }
    if (!catalog) { setRules({ ...FREE, id: info.id, state: "loading" }); return; }
    let live = true;
    setRules({ ...FREE, id: info.id, state: "loading" });
    void fetchFormat(info.id).then((p) => {
      if (!live) return;
      setRules(p ? build(p, catalog, ignoreBanlist) : { ...FREE, id: info.id, state: "error" });
    });
    return () => { live = false; };
  }, [info.id, info.remote, catalog, ignoreBanlist]);
  return rules;
}

/** Règles de tous les formats (galerie des decks). */
export function useAllFormats(catalog: CatalogCard[] | null): Record<FormatId, FormatRules> {
  return {
    libre: FREE,
    tcg: useFormat("tcg", catalog),
    ocg: useFormat("ocg", catalog),
    edison: useFormat("edison", catalog),
    goat: useFormat("goat", catalog),
  };
}

/** Règles d'un deck : son format, banlist ignorée si demandé. */
export function deckRulesOf(all: Record<FormatId, FormatRules>, deck: { format?: FormatId; ignoreBanlist?: boolean }): FormatRules {
  const r = all[deck.format ?? "libre"] ?? FREE;
  return deck.ignoreBanlist ? { ...r, limit: () => LIMITS.copies } : r;
}
