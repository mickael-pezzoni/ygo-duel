/**
 * Bruitages du duel. Cartes et dés : vrais enregistrements (pack « Casino Audio » de Kenney, CC0,
 * dans public/sounds) ; le reste (attaques, dégâts, invocations…) est synthétisé à la volée (Web Audio).
 * Activés / coupés par le bouton « Sons » (mémorisé dans localStorage).
 */

export type Sfx =
  | "draw" | "place" | "set" | "destroy" | "summon" | "special" | "activate"
  | "charge" | "impact" | "direct" | "damage" | "bigDamage" | "heal"
  | "myTurn" | "oppTurn" | "battle" | "negated" | "chance" | "win" | "lose" | "shuffle" | "slide";

/** Enregistrements : nom de base → nombre de variantes (fichiers public/sounds/<nom>-<n>.ogg). */
const SAMPLES: Record<string, number> = { "card-slide": 8, "card-place": 4, "card-shove": 4, "dice-throw": 3, "card-shuffle": 0 };
const buffers = new Map<string, AudioBuffer>();
let loading = false;

function loadSamples(c: AudioContext) {
  if (loading) return;
  loading = true;
  const base = import.meta.env.BASE_URL + "sounds/";
  for (const [name, n] of Object.entries(SAMPLES)) {
    const files = n === 0 ? [name] : Array.from({ length: n }, (_, i) => `${name}-${i + 1}`);
    for (const f of files) {
      void fetch(`${base}${f}.ogg`).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b))
        .then((buf) => buffers.set(f, buf)).catch(() => { /* son indisponible : on se tait */ });
    }
  }
}

/** Joue une variante au hasard d'un enregistrement, avec une légère variation de hauteur. */
function sample(c: AudioContext, name: string, vol = 1, at = 0): boolean {
  const n = SAMPLES[name] ?? 0;
  const key = n === 0 ? name : `${name}-${1 + Math.floor(Math.random() * n)}`;
  const buf = buffers.get(key);
  if (!buf) return false;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = 0.94 + Math.random() * 0.12;
  const g = c.createGain();
  g.gain.value = vol;
  src.connect(g).connect(master!);
  src.start(c.currentTime + at);
  return true;
}

const KEY = "ygo.sounds";
let enabled = localStorage.getItem(KEY) !== "0";
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

export function soundsOn(): boolean { return enabled; }
export function setSounds(on: boolean) {
  enabled = on;
  localStorage.setItem(KEY, on ? "1" : "0");
}

function audio(): AudioContext | null {
  if (!enabled) return null;
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return null; }
    master = ctx.createGain();
    master.gain.value = 0.45;
    // Un léger compresseur évite que les sons superposés saturent.
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    loadSamples(ctx);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
// Les navigateurs n'autorisent le son qu'après une interaction : on réveille le contexte au premier clic.
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => { if (enabled) audio(); }, { once: true });
}

/** Enveloppe : attaque rapide, décroissance exponentielle. */
function env(c: AudioContext, at: number, peak: number, attack: number, decay: number): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  g.connect(master!);
  return g;
}

function tone(c: AudioContext, o: { type?: OscillatorType; f0: number; f1?: number; at?: number; dur: number; vol: number; attack?: number }) {
  const at = c.currentTime + (o.at ?? 0);
  const osc = c.createOscillator();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.f0, at);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, at + o.dur);
  osc.connect(env(c, at, o.vol, o.attack ?? 0.005, o.dur));
  osc.start(at);
  osc.stop(at + (o.attack ?? 0.005) + o.dur + 0.05);
}

function noise(c: AudioContext, o: { type: BiquadFilterType; f0: number; f1?: number; q?: number; at?: number; dur: number; vol: number; attack?: number }) {
  const at = c.currentTime + (o.at ?? 0);
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const filter = c.createBiquadFilter();
  filter.type = o.type;
  filter.Q.value = o.q ?? 1;
  filter.frequency.setValueAtTime(o.f0, at);
  if (o.f1) filter.frequency.exponentialRampToValueAtTime(o.f1, at + o.dur);
  src.connect(filter).connect(env(c, at, o.vol, o.attack ?? 0.005, o.dur));
  src.start(at, Math.random() * 0.5);
  src.stop(at + (o.attack ?? 0.005) + o.dur + 0.05);
}

const notes = (c: AudioContext, freqs: number[], step: number, o: { type?: OscillatorType; dur: number; vol: number }) =>
  freqs.forEach((f, i) => tone(c, { type: o.type ?? "triangle", f0: f, at: i * step, dur: o.dur, vol: o.vol }));

export function sfx(name: Sfx) {
  const c = audio();
  if (!c) return;
  switch (name) {
    case "draw": // carte tirée du deck
    case "slide": // carte qui glisse (vers la main, le cimetière…)
      if (!sample(c, "card-slide", name === "draw" ? 1.6 : 1.2)) noise(c, { type: "bandpass", f0: 1800, f1: 5200, q: 1.4, dur: 0.16, vol: 0.35, attack: 0.02 });
      break;
    case "place": // carte posée sur le tapis
      if (!sample(c, "card-place", 1.6)) {
        noise(c, { type: "lowpass", f0: 900, f1: 200, dur: 0.09, vol: 0.5 });
        tone(c, { f0: 150, f1: 70, dur: 0.09, vol: 0.35 });
      }
      break;
    case "set": // carte posée face cachée, poussée sur le tapis
      if (!sample(c, "card-shove", 1.6)) {
        noise(c, { type: "lowpass", f0: 600, f1: 150, dur: 0.08, vol: 0.4 });
        tone(c, { f0: 110, f1: 60, dur: 0.08, vol: 0.3 });
      }
      break;
    case "shuffle":
      sample(c, "card-shuffle", 1.4);
      break;
    case "destroy": // éclatement
      noise(c, { type: "highpass", f0: 2500, f1: 700, dur: 0.35, vol: 0.45 });
      noise(c, { type: "bandpass", f0: 400, f1: 120, q: 0.8, dur: 0.3, vol: 0.4 });
      tone(c, { type: "sawtooth", f0: 220, f1: 55, dur: 0.3, vol: 0.12 });
      break;
    case "summon": // montée lumineuse
      tone(c, { type: "triangle", f0: 220, f1: 660, dur: 0.28, vol: 0.22, attack: 0.03 });
      noise(c, { type: "bandpass", f0: 1200, f1: 4000, q: 2, dur: 0.25, vol: 0.12, attack: 0.04 });
      tone(c, { f0: 880, at: 0.22, dur: 0.35, vol: 0.12 });
      break;
    case "special":
      tone(c, { type: "triangle", f0: 260, f1: 1040, dur: 0.35, vol: 0.22, attack: 0.03 });
      tone(c, { type: "sine", f0: 390, f1: 1560, dur: 0.35, vol: 0.1, attack: 0.03 });
      noise(c, { type: "bandpass", f0: 2000, f1: 7000, q: 2, dur: 0.3, vol: 0.14, attack: 0.05 });
      notes(c, [1046, 1318, 1568], 0.06, { type: "sine", dur: 0.3, vol: 0.08 });
      break;
    case "activate": // carillon magique
      notes(c, [659, 988, 1319, 1760], 0.055, { dur: 0.4, vol: 0.13 });
      noise(c, { type: "highpass", f0: 5000, dur: 0.3, vol: 0.06, attack: 0.05 });
      break;
    case "charge": // élan de l'attaquant
      noise(c, { type: "bandpass", f0: 300, f1: 2400, q: 1.2, dur: 0.38, vol: 0.4, attack: 0.15 });
      break;
    case "impact":
      tone(c, { type: "sine", f0: 160, f1: 40, dur: 0.3, vol: 0.6 });
      noise(c, { type: "lowpass", f0: 3000, f1: 300, dur: 0.22, vol: 0.55 });
      noise(c, { type: "highpass", f0: 4000, dur: 0.12, vol: 0.2 });
      break;
    case "direct":
      tone(c, { type: "sine", f0: 120, f1: 35, dur: 0.4, vol: 0.6 });
      noise(c, { type: "lowpass", f0: 2000, f1: 200, dur: 0.3, vol: 0.5 });
      break;
    case "damage": // perte de LP
      tone(c, { type: "square", f0: 330, f1: 140, dur: 0.32, vol: 0.09 });
      tone(c, { type: "sine", f0: 110, f1: 55, dur: 0.3, vol: 0.35 });
      break;
    case "bigDamage":
      tone(c, { type: "square", f0: 300, f1: 90, dur: 0.55, vol: 0.1 });
      tone(c, { type: "sawtooth", f0: 150, f1: 45, dur: 0.6, vol: 0.12 });
      tone(c, { type: "sine", f0: 90, f1: 30, dur: 0.6, vol: 0.5 });
      noise(c, { type: "lowpass", f0: 1500, f1: 100, dur: 0.5, vol: 0.4 });
      break;
    case "heal":
      notes(c, [523, 659, 784, 1047], 0.07, { type: "sine", dur: 0.35, vol: 0.14 });
      break;
    case "myTurn":
      notes(c, [523, 784], 0.12, { type: "triangle", dur: 0.5, vol: 0.16 });
      break;
    case "oppTurn":
      notes(c, [392, 294], 0.12, { type: "triangle", dur: 0.5, vol: 0.14 });
      break;
    case "battle": // tambour de guerre
      tone(c, { f0: 100, f1: 50, dur: 0.25, vol: 0.5 });
      tone(c, { f0: 100, f1: 50, at: 0.16, dur: 0.35, vol: 0.55 });
      noise(c, { type: "lowpass", f0: 600, at: 0.16, dur: 0.2, vol: 0.25 });
      break;
    case "negated":
      tone(c, { type: "square", f0: 180, dur: 0.12, vol: 0.08 });
      tone(c, { type: "square", f0: 140, at: 0.13, dur: 0.2, vol: 0.08 });
      break;
    case "chance":
      if (sample(c, "dice-throw", 1.4)) break;
      for (let i = 0; i < 5; i++) noise(c, { type: "bandpass", f0: 3000, q: 4, at: i * 0.07, dur: 0.03, vol: 0.25 });
      break;
    case "win":
      notes(c, [523, 659, 784, 1047, 784, 1047], 0.11, { type: "triangle", dur: 0.45, vol: 0.16 });
      break;
    case "lose":
      notes(c, [392, 370, 349, 262], 0.22, { type: "triangle", dur: 0.6, vol: 0.15 });
      break;
  }
}

/**
 * Sons d'un lot d'événements quand les animations sont coupées :
 * un son par type d'action, sans attendre (pas de minutage visuel à suivre).
 */
export function sfxForEvents(events: { kind: string; [k: string]: unknown }[], me: number) {
  if (!enabled) return;
  const played = new Set<Sfx>();
  const once = (s: Sfx, delay = 0) => {
    if (played.has(s)) return;
    played.add(s);
    if (delay) setTimeout(() => sfx(s), delay); else sfx(s);
  };
  for (const e of events) {
    const k = e.kind;
    if (k === "turn") once(e.player === me ? "myTurn" : "oppTurn");
    else if (k === "draw") once("draw");
    else if (k === "summon") once(e.special ? "special" : "summon");
    else if (k === "activate") once("activate");
    else if (k === "negated") once("negated");
    else if (k === "attack") { once("charge"); once(e.to ? "impact" : "direct", 250); }
    else if (k === "move") once(e.destroyed ? "destroy" : e.faceDown ? "set" : "place", 60);
    else if (k === "lp") once((e.delta as number) < 0 ? ((e.delta as number) <= -2000 ? "bigDamage" : "damage") : "heal", 120);
    else if (k === "coin" || k === "dice") once("chance");
  }
}
