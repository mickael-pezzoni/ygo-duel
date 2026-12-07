/**
 * Petits outils partagés par les routes du serveur (Web Crypto et Request/Response : Node comme Cloudflare).
 */

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

/** Comparaison en temps constant (chaînes de même longueur). */
export const same = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/** Jeton aléatoire (base64url, 256 bits). */
export const token = () => {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });

export async function readJson(req: Request, maxBody = 256 * 1024): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get("content-length") ?? 0) > maxBody) throw new Error("trop gros");
  const text = await req.text();
  if (text.length > maxBody) throw new Error("trop gros");
  if (!text) return null;
  const v = JSON.parse(text) as unknown;
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

export function cookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

/** Derrière HTTPS (directement ou via un proxy). */
export const isHttps = (req: Request) =>
  new URL(req.url).protocol === "https:" || (req.headers.get("x-forwarded-proto") ?? "").split(",")[0]!.trim() === "https";

export const clientIp = (req: Request) =>
  req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || req.headers.get("x-client-ip") || "";

/** Limite simple en mémoire : au plus `max` appels par heure et par clé (adresse IP…). */
export function hourlyLimit(max: number) {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}

/** Requête qui modifie : JSON uniquement (un autre site ne peut pas en envoyer sans autorisation). */
export const jsonOnly = (req: Request) =>
  req.method === "GET" || req.method === "HEAD" || (req.headers.get("content-type") ?? "").startsWith("application/json");
