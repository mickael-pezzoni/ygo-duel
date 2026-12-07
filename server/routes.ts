/**
 * Routes « contenu » du serveur :
 *   /data/scripts/<official|pre-release>/cXXXX.lua  scripts Lua des cartes (decks importés)
 *   /data/pics/<small|full|cropped>/<code>.jpg      images des cartes (copie locale, sinon YGOPRODeck ; cropped : illustration seule)
 *   /data/sounds/<nom>.mp3                          bruitages déposés à la main (jamais versionnés)
 *   /api/decks, /api/cardnames                       relais vers YGOPRODeck (decks en ligne, textes)
 *   /api/format/<id>                                 banlists et cartes autorisées des formats
 */
import type { App, Platform } from "./platform.ts";

const UA = { "User-Agent": "ygo-duel" };

const bytes = (body: Uint8Array, type: string, maxAge: number) =>
  new Response(body as unknown as BodyInit, { headers: { "Content-Type": type, "Cache-Control": `public, max-age=${maxAge}` } });
const jsonText = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "application/json" } });
const notFound = () => new Response(null, { status: 404 });

function cardScripts(p: Platform): App {
  return async (req) => {
    if (!p.script) return null;
    const m = /^\/data\/scripts\/(official|pre-release)\/(c\d+\.lua)$/.exec(new URL(req.url).pathname);
    if (!m) return null;
    const source = await p.script(m[1] as "official" | "pre-release", m[2]!);
    return source === null ? notFound()
      : new Response(source, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" } });
  };
}

const PIC_SOURCES = {
  small: "https://images.ygoprodeck.com/images/cards_small/",
  full: "https://images.ygoprodeck.com/images/cards/",
  /** Illustration seule, sans le cadre (fond du terrain pour les Magies de Terrain). */
  cropped: "https://images.ygoprodeck.com/images/cards_cropped/",
} as const;

/**
 * Images des cartes : copie gardée par le serveur, ou téléchargée une seule fois depuis la banque
 * d'images de YGOPRODeck (qui demande qu'on héberge ses propres copies).
 */
function cardPictures(p: Platform): App {
  const pending = new Map<string, Promise<Picture>>();
  let active = 0;
  const waiters: (() => void)[] = [];
  // Au plus 4 téléchargements simultanés, pour rester poli avec le serveur d'images (sous Node seulement).
  const limited = async <T>(job: () => Promise<T>): Promise<T> => {
    if (!p.sharedIo) return job();
    if (active >= 4) await new Promise<void>((r) => waiters.push(r));
    active++;
    try { return await job(); } finally { active--; waiters.shift()?.(); }
  };
  const download = async (size: keyof typeof PIC_SOURCES, code: string): Promise<Picture> => {
    const key = `pics/${size}/${code}.jpg`;
    const kept = await p.blobs.get(key).catch(() => null);
    if (kept) return kept;
    return limited(async () => {
      for (let attempt = 0; ; attempt++) {
        const res = await fetch(`${PIC_SOURCES[size]}${code}.jpg`, { headers: UA }).catch(() => null);
        if (res?.ok && (res.headers.get("content-type") ?? "").startsWith("image/")) {
          const data = new Uint8Array(await res.arrayBuffer());
          p.waitUntil(p.blobs.put(key, data, "image/jpeg").catch(() => {}));
          return data;
        }
        // Image inexistante : rien à retenter. Sinon (serveur saturé, réseau) : une nouvelle tentative, puis abandon.
        if (res && (res.status === 404 || res.ok)) return "missing";
        if (attempt >= 1) return "failed";
        await new Promise((r) => setTimeout(r, 400));
      }
    });
  };
  const fetchPicture = (size: keyof typeof PIC_SOURCES, code: string) => {
    if (!p.sharedIo) return download(size, code).catch((): Picture => "failed");
    const key = `${size}/${code}`;
    let job = pending.get(key);
    if (!job) {
      job = download(size, code).catch((): Picture => "failed");
      pending.set(key, job);
      // Gardé en mémoire le temps du téléchargement seulement : ensuite, c'est le stockage qui sert.
      void job.then(() => pending.delete(key));
    }
    return job;
  };
  return async (req) => {
    const m = /^\/data\/pics\/(small|full|cropped)\/(\d+|back_high)\.jpg$/.exec(new URL(req.url).pathname);
    if (!m) return null;
    const data = await fetchPicture(m[1] as keyof typeof PIC_SOURCES, m[2]!);
    if (data === "missing") return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=3600" } });
    // Échec passager : à ne pas garder en cache, le navigateur réessaiera.
    if (data === "failed") return new Response(null, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "2" } });
    return bytes(data, "image/jpeg", 604800);
  };
}
/** Image trouvée, inexistante chez la source, ou échec passager. */
type Picture = Uint8Array | "missing" | "failed";

function duelSounds(p: Platform): App {
  return async (req) => {
    const m = /^\/data\/sounds\/([a-z-]+)\.mp3$/.exec(new URL(req.url).pathname);
    if (!m) return null;
    const data = p.sound ? await p.sound(m[1]!) : null;
    return data ? bytes(data, "audio/mpeg", 604800) : notFound();
  };
}

interface RemoteCardText { name: string; nameEn: string; desc: string; kind: string }

/**
 * /api/cardnames?ids=1,2,… : nom (français si possible), nom anglais et texte de cartes absentes de
 * notre base (cartes trop récentes des decks en ligne), pris dans l'API de YGOPRODeck.
 * /api/decks?name=&format=&offset= : relais vers les decks publiés sur YGOPRODeck (le site ne permet
 * pas l'appel direct depuis le navigateur). Seuls ces paramètres passent ; réponses gardées 10 minutes.
 */
function youGiOhProDeck(): App {
  const cardTexts = new Map<number, RemoteCardText>();
  const cache = new Map<string, { at: number; body: string }>();

  const cardNames = async (url: URL) => {
    const ids = [...new Set((url.searchParams.get("ids") ?? "").split(",").filter((x) => /^\d{1,10}$/.test(x)).map(Number))].slice(0, 80);
    const wanted = ids.filter((id) => !cardTexts.has(id));
    if (wanted.length) {
      type Card = { id: number; name: string; desc: string; type: string };
      const get = async (lang: string) => {
        try {
          const r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${wanted.join(",")}${lang}`, { headers: UA });
          const body = (await r.json()) as { data?: Card[] };
          return new Map((body.data ?? []).map((c) => [c.id, c]));
        } catch {
          return new Map<number, Card>();
        }
      };
      const [en, fr] = await Promise.all([get(""), get("&language=fr")]);
      for (const id of wanted) {
        const e = en.get(id);
        const f = fr.get(id);
        if (e || f) cardTexts.set(id, { name: f?.name ?? e!.name, nameEn: e?.name ?? f!.name, desc: f?.desc ?? e!.desc, kind: e?.type ?? f!.type });
      }
      if (cardTexts.size > 5000) cardTexts.clear();
    }
    const out: Record<number, RemoteCardText> = {};
    for (const id of ids) { const t = cardTexts.get(id); if (t) out[id] = t; }
    return jsonText(JSON.stringify(out));
  };

  return async (req) => {
    const url = new URL(req.url);
    if (url.pathname === "/api/cardnames") return cardNames(url);
    if (url.pathname !== "/api/decks") return null;
    const query = new URLSearchParams();
    for (const key of ["name", "format", "offset"]) {
      const value = url.searchParams.get(key);
      if (value) query.set(key, value.slice(0, 80));
    }
    const key = query.toString();
    let hit = cache.get(key);
    if (!hit || Date.now() - hit.at > 600_000) {
      try {
        const r = await fetch(`https://ygoprodeck.com/api/decks/getDecks.php?${key}`, { headers: UA });
        const body = await r.text();
        if (!r.ok || !body.trimStart().startsWith("[")) throw new Error(String(r.status));
        hit = { at: Date.now(), body };
        if (cache.size > 500) cache.clear();
        cache.set(key, hit);
      } catch {
        return jsonText("[]", 502);
      }
    }
    return jsonText(hit.body);
  };
}

/** Formats connus : nom de la banlist chez YGOPRODeck, et format de la liste des cartes autorisées (sinon : toutes). */
export const FORMAT_SOURCES: Record<string, { banlist: string; pool?: string }> = {
  tcg: { banlist: "TCG" },
  ocg: { banlist: "OCG" },
  edison: { banlist: "Edison", pool: "edison" },
  goat: { banlist: "Goat", pool: "goat" },
};

/** Banlist ([code, 0|1|2, nom]) et cartes autorisées ([code, nom], ou null) d'un format, d'après YGOPRODeck. */
export async function downloadFormat(id: string): Promise<string> {
  const src = FORMAT_SOURCES[id]!;
  const get = async (url: string) => {
    const r = await fetch(url, { headers: UA });
    if (!r.ok) throw new Error(`${url} : ${r.status}`);
    return r.json();
  };
  const LIMIT: Record<string, number> = { Forbidden: 0, Limited: 1, "Semi-Limited": 2 };
  const ban = (await get(`https://ygoprodeck.com/api/banlist/getBanList.php?list=${src.banlist}`)) as { id: number; name: string; status_text: string }[];
  const banlist = ban.filter((c) => c.status_text in LIMIT).map((c) => [c.id, LIMIT[c.status_text], c.name]);
  let pool: [number, string][] | null = null;
  if (src.pool) {
    const cards = (await get(`https://db.ygoprodeck.com/api/v7/cardinfo.php?format=${src.pool}`)) as { data: { id: number; name: string; card_images?: { id: number }[] }[] };
    pool = [];
    for (const c of cards.data) {
      pool.push([c.id, c.name]);
      for (const img of c.card_images ?? []) if (img.id !== c.id) pool.push([img.id, c.name]);
    }
  }
  return JSON.stringify({ id, updated: new Date().toISOString().slice(0, 10), banlist, pool });
}

/**
 * /api/format/<id> : téléchargé à la première demande puis gardé ; après 7 jours, l'ancienne copie
 * est servie pendant qu'une nouvelle est téléchargée en arrière-plan.
 */
function formats(p: Platform): App {
  const refreshing = new Set<string>();
  const refresh = async (id: string) => {
    const body = await downloadFormat(id);
    await p.blobs.put(`formats/${id}.json`, new TextEncoder().encode(body), "application/json");
    return body;
  };
  return async (req) => {
    const m = /^\/api\/format\/([a-z]+)$/.exec(new URL(req.url).pathname);
    if (!m || !FORMAT_SOURCES[m[1]!]) return null;
    const id = m[1]!;
    const kept = await p.blobs.get(`formats/${id}.json`).catch(() => null);
    if (kept) {
      const body = new TextDecoder().decode(kept);
      const stale = Date.now() - Date.parse((JSON.parse(body) as { updated: string }).updated) > 7 * 86_400_000;
      if (stale && !refreshing.has(id)) {
        refreshing.add(id);
        p.waitUntil(refresh(id).catch(() => {}).finally(() => refreshing.delete(id)));
      }
      return jsonText(body);
    }
    try {
      return jsonText(await refresh(id));
    } catch {
      return jsonText("null", 502);
    }
  };
}

export function contentRoutes(p: Platform): App[] {
  return [cardScripts(p), cardPictures(p), duelSounds(p), youGiOhProDeck(), formats(p)];
}
