/**
 * Routes serveur du jeu, partagées par le serveur de développement (Vite, voir vite.config.ts)
 * et le serveur de production (server/main.ts) :
 *   /data/scripts/<official|pre-release>/cXXXX.lua  scripts Lua des cartes (decks importés)
 *   /data/pics/<small|full|cropped>/<code>.jpg      images des cartes (cache local, sinon YGOPRODeck ; cropped : illustration seule)
 *   /data/sounds/<nom>.mp3                          bruitages déposés à la main (jamais versionnés)
 *   /api/decks, /api/cardnames                       relais vers YGOPRODeck (decks en ligne, textes)
 *   /api/format/<id>                                 banlists et cartes autorisées des formats
 *   /api/auth/…, /api/me, /api/me/decks/…            comptes joueurs (voir server/accounts.ts)
 *
 * Uniquement des modules Node intégrés : le serveur de production tourne sans node_modules.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { accounts } from "./accounts.ts";

export type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void | Promise<void>;

export interface ApiDirs {
  /** Clone de ProjectIgnis/CardScripts (sous-dossiers official/ et pre-release/). */
  scripts: string;
  /** Dossier inscriptible : pics/, sounds/, formats/. */
  cache: string;
  /** Base SQLite des comptes (défaut : <cache>/ygo.sqlite). */
  db?: string;
}

const UA = { "User-Agent": "ygo-duel" };

/** Sert /data/scripts/<official|pre-release>/cXXXX.lua depuis le clone de CardScripts. */
function cardScripts(dir: string): Handler {
  return async (req, res, next) => {
    const match = /^\/data\/scripts\/(official|pre-release)\/(c\d+\.lua)$/.exec(req.url?.split("?")[0] ?? "");
    if (!match) return next();
    try {
      const source = await readFile(normalize(join(dir, match[1]!, match[2]!)), "utf8");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.end(source);
    } catch {
      res.statusCode = 404;
      res.end();
    }
  };
}

const PIC_SOURCES = {
  small: "https://images.ygoprodeck.com/images/cards_small/",
  full: "https://images.ygoprodeck.com/images/cards/",
  /** Illustration seule, sans le cadre (fond du terrain pour les Magies de Terrain). */
  cropped: "https://images.ygoprodeck.com/images/cards_cropped/",
} as const;

/**
 * Sert /data/pics/<small|full|cropped>/<code>.jpg : image prise dans le cache local, ou téléchargée une
 * seule fois depuis la banque d'images de YGOPRODeck (qui demande qu'on héberge ses propres copies).
 */
function cardPictures(dir: string): Handler {
  const pending = new Map<string, Promise<Buffer | null>>();
  let active = 0;
  const waiters: (() => void)[] = [];
  // Au plus 4 téléchargements simultanés, pour rester poli avec le serveur d'images.
  const limited = async <T>(job: () => Promise<T>): Promise<T> => {
    if (active >= 4) await new Promise<void>((r) => waiters.push(r));
    active++;
    try { return await job(); } finally { active--; waiters.shift()?.(); }
  };
  const fetchPicture = (size: keyof typeof PIC_SOURCES, code: string) => {
    const key = `${size}/${code}`;
    let job = pending.get(key);
    if (!job) {
      const file = join(dir, size, `${code}.jpg`);
      job = readFile(file).catch(() => limited(async () => {
        const res = await fetch(`${PIC_SOURCES[size]}${code}.jpg`, { headers: UA });
        if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
        const data = Buffer.from(await res.arrayBuffer());
        await mkdir(join(dir, size), { recursive: true });
        await writeFile(file, data);
        return data;
      })).catch(() => null);
      pending.set(key, job);
      void job.then((data) => { if (!data) pending.delete(key); });
    }
    return job;
  };
  return async (req, res, next) => {
    const match = /^\/data\/pics\/(small|full|cropped)\/(\d+|back_high)\.jpg$/.exec(req.url?.split("?")[0] ?? "");
    if (!match) return next();
    const data = await fetchPicture(match[1] as keyof typeof PIC_SOURCES, match[2]!);
    if (!data) { res.statusCode = 404; res.end(); return; }
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=604800");
    res.end(data);
  };
}

/** Sert /data/sounds/<nom>.mp3 : fichiers déposés à la main dans le dossier des sons. */
function duelSounds(dir: string): Handler {
  return async (req, res, next) => {
    const match = /^\/data\/sounds\/([a-z-]+)\.mp3$/.exec(req.url?.split("?")[0] ?? "");
    if (!match) return next();
    const data = await readFile(join(dir, `${match[1]}.mp3`)).catch(() => null);
    if (!data) { res.statusCode = 404; res.end(); return; }
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "public, max-age=604800");
    res.end(data);
  };
}

interface RemoteCardText { name: string; nameEn: string; desc: string; kind: string }
const cardTexts = new Map<number, RemoteCardText>();

/**
 * Sert /api/cardnames?ids=1,2,… : nom (français si possible), nom anglais et texte de cartes
 * absentes de notre base (cartes trop récentes des decks en ligne), pris dans l'API de YGOPRODeck.
 */
async function cardNames(url: URL, res: ServerResponse) {
  const ids = [...new Set((url.searchParams.get("ids") ?? "").split(",").filter((x) => /^\d{1,10}$/.test(x)).map(Number))].slice(0, 80);
  const wanted = ids.filter((id) => !cardTexts.has(id));
  if (wanted.length) {
    const get = async (lang: string) => {
      try {
        const r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${wanted.join(",")}${lang}`, { headers: UA });
        const body = (await r.json()) as { data?: { id: number; name: string; desc: string; type: string }[] };
        return new Map((body.data ?? []).map((c) => [c.id, c]));
      } catch {
        return new Map<number, { id: number; name: string; desc: string; type: string }>();
      }
    };
    const [en, fr] = await Promise.all([get(""), get("&language=fr")]);
    for (const id of wanted) {
      const e = en.get(id);
      const f = fr.get(id);
      if (e || f) cardTexts.set(id, { name: f?.name ?? e!.name, nameEn: e?.name ?? f!.name, desc: f?.desc ?? e!.desc, kind: e?.type ?? f!.type });
    }
  }
  const out: Record<number, RemoteCardText> = {};
  for (const id of ids) { const t = cardTexts.get(id); if (t) out[id] = t; }
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(out));
}

/**
 * Sert /api/decks?name=&format=&offset= : relais vers la base de decks publiée par les joueurs sur
 * YGOPRODeck (le site ne permet pas l'appel direct depuis le navigateur). Seuls ces paramètres
 * passent ; réponses gardées 10 minutes. Sert aussi /api/cardnames.
 */
function onlineDecks(): Handler {
  const cache = new Map<string, { at: number; body: string }>();
  return async (req, res, next) => {
    const url = new URL(req.url ?? "/", "http://local");
    if (url.pathname === "/api/cardnames") return cardNames(url, res);
    if (url.pathname !== "/api/decks") return next();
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
        res.statusCode = 502;
        res.end("[]");
        return;
      }
    }
    res.setHeader("Content-Type", "application/json");
    res.end(hit.body);
  };
}

/** Formats connus : nom de la banlist chez YGOPRODeck, et format de la liste des cartes autorisées (sinon : toutes). */
const FORMAT_SOURCES: Record<string, { banlist: string; pool?: string }> = {
  tcg: { banlist: "TCG" },
  ocg: { banlist: "OCG" },
  edison: { banlist: "Edison", pool: "edison" },
  goat: { banlist: "Goat", pool: "goat" },
};

/**
 * Sert /api/format/<id> : banlist ([code, 0|1|2, nom]) et cartes autorisées ([code, nom], ou null),
 * d'après YGOPRODeck. Téléchargé à la première demande puis gardé sur disque (rafraîchi après 7 jours,
 * l'ancienne copie servant si le site ne répond pas).
 */
function formats(dir: string): Handler {
  const pending = new Map<string, Promise<string | null>>();
  const download = async (id: string): Promise<string> => {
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
  };
  const load = (id: string) => {
    let job = pending.get(id);
    if (!job) {
      const file = join(dir, `${id}.json`);
      job = (async () => {
        const cached = await readFile(file, "utf8").catch(() => null);
        const fresh = cached && Date.now() - Date.parse(JSON.parse(cached).updated) < 7 * 86_400_000;
        if (cached && fresh) return cached;
        try {
          const body = await download(id);
          await mkdir(dir, { recursive: true });
          await writeFile(file, body);
          return body;
        } catch {
          return cached;
        }
      })();
      pending.set(id, job);
      void job.then(() => pending.delete(id));
    }
    return job;
  };
  return async (req, res, next) => {
    const match = /^\/api\/format\/([a-z]+)$/.exec(req.url?.split("?")[0] ?? "");
    if (!match || !FORMAT_SOURCES[match[1]!]) return next();
    const body = await load(match[1]!);
    if (!body) { res.statusCode = 502; res.end("null"); return; }
    res.setHeader("Content-Type", "application/json");
    res.end(body);
  };
}

/** Toutes les routes, enchaînées : `next()` est appelé si aucune ne correspond. */
export function createApi(dirs: ApiDirs): Handler {
  const handlers = [
    cardScripts(dirs.scripts),
    cardPictures(join(dirs.cache, "pics")),
    duelSounds(join(dirs.cache, "sounds")),
    onlineDecks(),
    formats(join(dirs.cache, "formats")),
    accounts(dirs.db ?? join(dirs.cache, "ygo.sqlite")),
  ];
  return (req, res, next) => {
    const run = (i: number): void => {
      const h = handlers[i];
      if (!h) return next();
      void Promise.resolve(h(req, res, () => run(i + 1))).catch(() => {
        if (!res.headersSent) res.statusCode = 500;
        res.end();
      });
    };
    run(0);
  };
}
