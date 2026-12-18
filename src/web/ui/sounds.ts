/**
 * Bruitages du duel, synthétisés à la volée (Web Audio). FILES peut en remplacer certains par des
 * enregistrements servis par /data/sounds (fichiers locaux, jamais versionnés : data/sounds/draw.mp3
 * pour la pioche, slash.mp3 pour l'élan d'une attaque, block.mp3 pour un monstre en défense qui tient, destroy.mp3 pour une
 * carte détruite qui éclate, damage.mp3 pour toute perte de LP).
 * Fichier absent : son synthétisé à la place (rien pour slash).
 * Activés / coupés par le bouton « Sons » (mémorisé dans localStorage).
 */

export type Sfx =
  | "draw" | "slide" | "place" | "set" | "destroy" | "tribute" | "material" | "banish" | "activate"
  | "fusion" | "synchro" | "xyz" | "link" | "ritual" | "flip" | "target" | "equip" | "shuffle" | "counter"
  | "slash" | "impact" | "block" | "direct" | "damage" | "bigDamage" | "heal"
  | "myTurn" | "oppTurn" | "battle" | "negated" | "chance" | "win" | "lose";

/**
 * Fichiers de /data/sounds : début du son (silence initial coupé, s), crête mesurée (pour égaliser
 * les volumes) et durée maximale jouée (coupée en fondu).
 */
const FILES: Record<string, { from: number; peak: number; max?: number }> = {
  draw: { from: 0.11, peak: 0.17 },
  slash: { from: 0.05, peak: 0.22, max: 0.6 },
  block: { from: 0.07, peak: 0.99, max: 0.9 },
  destroy: { from: 0.04, peak: 1.44 },
  damage: { from: 0, peak: 1.4 },
};
const buffers = new Map<string, AudioBuffer>();
let loading = false;

function loadFiles(c: AudioContext) {
  if (loading) return;
  loading = true;
  for (const name of Object.keys(FILES)) {
    void fetch(`${import.meta.env.BASE_URL}data/sounds/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => c.decodeAudioData(b))
      .then((buf) => buffers.set(name, buf))
      .catch(() => { /* indisponible : son synthétisé à la place */ });
  }
}

/** Joue un fichier (volume égalisé, silence initial coupé). Faux s'il n'est pas (encore) chargé. */
function file(c: AudioContext, name: string, vol = 1, delay = 0, rate = 1): boolean {
  const buf = buffers.get(name);
  const info = FILES[name];
  if (!buf || !info) return false;
  const at = c.currentTime + delay;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = c.createGain();
  const level = Math.min(4, 0.9 / info.peak) * vol;
  g.gain.setValueAtTime(level, at);
  const length = Math.min(buf.duration - info.from, info.max ?? Infinity);
  if (info.max) {
    g.gain.setValueAtTime(level, at + length - 0.25);
    g.gain.linearRampToValueAtTime(0.0001, at + length);
  }
  src.connect(g).connect(master!);
  src.start(at, info.from, length);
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
  // Appelé depuis un clic : le navigateur autorise à démarrer le son à ce moment-là.
  if (on && audio(true)) sfx("place"); // petit son de confirmation
}

/**
 * Contexte audio. Safari : un contexte créé ou relancé hors d'un geste du joueur peut se dire « en marche »
 * (icône de son dans la barre d'adresse) tout en restant muet. Il n'est donc créé et relancé que pendant
 * un geste (gesture) ; ailleurs, tant qu'il ne tourne pas, les bruitages sont simplement sautés.
 */
function audio(gesture = false): AudioContext | null {
  if (!enabled) return null;
  if (!ctx && !gesture) return null;
  if (!ctx) {
    // webkitAudioContext : anciennes versions de Safari (avant 14.1).
    const Ctor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try { ctx = new Ctor(); } catch { return null; }
    // Coupé par le système (appel, autre application…) : abandonné, recréé au prochain geste.
    const mine = ctx;
    mine.addEventListener("statechange", () => { if ((mine.state as string) === "interrupted" && ctx === mine) reset(); });
    master = ctx.createGain();
    master.gain.value = 0.45;
    // Un léger compresseur évite que les sons superposés saturent.
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(ctx.destination);
    loadFiles(ctx);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  // « interrupted » : Safari, après un appel, une autre application qui joue du son, un changement d'onglet…
  if (ctx.state !== "running") {
    if (!gesture) return null;
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

/** Son vide joué pendant un geste du joueur : les anciennes versions d'iOS ne débloquent le son qu'ainsi. */
function unlock(c: AudioContext) {
  try {
    const src = c.createBufferSource();
    src.buffer = c.createBuffer(1, 1, 22050);
    src.connect(c.destination);
    src.start(0);
  } catch { /* rien */ }
}

// Les navigateurs n'autorisent le son qu'après une interaction : on (ré)veille le contexte à chaque geste.
// Safari ne compte pas l'appui (pointerdown, touchstart) comme une interaction, seulement le relâcher du doigt,
// le clic et le clavier : ce sont ces gestes-là qui créent et relancent le son.
if (typeof window !== "undefined") {
  // iPhone / iPad : sans cela, le son du jeu (Web Audio) est coupé par le mode silencieux, comme une sonnerie.
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) try { session.type = "playback"; } catch { /* rien */ }
  const wake = () => {
    if (!enabled || (ctx && ctx.state === "running")) return;
    const c = audio(true);
    if (c) unlock(c);
  };
  for (const type of ["pointerup", "touchend", "click", "keydown"]) {
    window.addEventListener(type, wake, { capture: true, passive: true });
  }
  // Safari : après un passage dans un autre onglet, le contexte peut se dire « en marche » tout en restant muet.
  // On le ferme quand la page est cachée ; le prochain geste en crée un neuf.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") reset(); });
}

/** Abandonne le contexte audio (et ce qui en dépend) : recréé au prochain geste du joueur. */
function reset() {
  const old = ctx;
  ctx = null;
  master = null;
  noiseBuf = null;
  buffers.clear();
  loading = false;
  if (old) void old.close().catch(() => {});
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

/** Courbe de saturation (tanh) : plus drive est grand, plus le son est écrasé et « sale ». */
const curves = new Map<number, Float32Array>();
function curve(drive: number): Float32Array {
  let k = curves.get(drive);
  if (!k) {
    k = new Float32Array(1024);
    for (let i = 0; i < k.length; i++) k[i] = Math.tanh(drive * ((i / (k.length - 1)) * 2 - 1)) / Math.tanh(drive);
    curves.set(drive, k);
  }
  return k;
}

function tone(c: AudioContext, o: { type?: OscillatorType; f0: number; f1?: number; at?: number; dur: number; vol: number; attack?: number; drive?: number; lp?: number }) {
  const at = c.currentTime + (o.at ?? 0);
  const osc = c.createOscillator();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.f0, at);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, at + o.dur);
  let out: AudioNode = osc;
  if (o.drive) { // saturation, puis passe-bas pour garder le grain sans aigus criards
    const sh = c.createWaveShaper();
    sh.curve = curve(o.drive) as Float32Array<ArrayBuffer>;
    sh.oversample = "2x";
    out = out.connect(sh);
  }
  if (o.lp) {
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = o.lp;
    out = out.connect(f);
  }
  out.connect(env(c, at, o.vol, o.attack ?? 0.005, o.dur));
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

const notes = (c: AudioContext, freqs: number[], step: number, o: { type?: OscillatorType; dur: number; vol: number; at0?: number }) =>
  freqs.forEach((f, i) => tone(c, { type: o.type ?? "triangle", f0: f, at: (o.at0 ?? 0) + i * step, dur: o.dur, vol: o.vol }));

export function sfx(name: Sfx) {
  const c = audio();
  if (!c) return;
  switch (name) {
    case "draw": // pioche : l'enregistrement (légèrement varié à chaque carte), sinon le son synthétisé
      if (file(c, "draw", 1, 0, 0.94 + Math.random() * 0.12)) break;
    // fallthrough
    case "slide": // frottement de carte qui glisse
      noise(c, { type: "bandpass", f0: 1800, f1: 5200, q: 1.4, dur: 0.16, vol: 0.35, attack: 0.02 });
      break;
    case "place": // carte claquée sur le tapis : claquement net (audible même sur de petits haut-parleurs) + corps
      noise(c, { type: "bandpass", f0: 3200, f1: 1400, q: 1.2, dur: 0.05, vol: 0.75, attack: 0.002 });
      noise(c, { type: "bandpass", f0: 900, f1: 400, q: 1, dur: 0.11, vol: 0.6, attack: 0.003 });
      tone(c, { type: "triangle", f0: 320, f1: 140, dur: 0.1, vol: 0.3 });
      break;
    case "set": // posée face cachée : plus feutré, glissé puis petit claquement
      noise(c, { type: "bandpass", f0: 2400, f1: 4200, q: 1.4, dur: 0.07, vol: 0.25, attack: 0.02 });
      noise(c, { type: "bandpass", f0: 2200, f1: 1000, q: 1.2, at: 0.06, dur: 0.05, vol: 0.55, attack: 0.002 });
      noise(c, { type: "bandpass", f0: 700, f1: 300, q: 1, at: 0.06, dur: 0.09, vol: 0.45, attack: 0.003 });
      break;
    case "destroy": // éclatement : l'enregistrement (verre brisé), sinon le son synthétisé
      if (file(c, "destroy")) break;
      noise(c, { type: "highpass", f0: 2500, f1: 700, dur: 0.35, vol: 0.45 });
      noise(c, { type: "bandpass", f0: 400, f1: 120, q: 0.8, dur: 0.3, vol: 0.4 });
      tone(c, { type: "sawtooth", f0: 220, f1: 55, dur: 0.3, vol: 0.12 });
      break;
    case "tribute": // l'âme qui s'élève : souffle et accord montant, doux
      noise(c, { type: "bandpass", f0: 600, f1: 3200, q: 0.9, dur: 0.7, vol: 0.18, attack: 0.18 });
      notes(c, [392, 494, 587, 784], 0.09, { type: "sine", dur: 0.7, vol: 0.09 });
      break;
    case "material": // tourbillon aspiré
      noise(c, { type: "bandpass", f0: 300, f1: 2400, q: 2, dur: 0.55, vol: 0.3, attack: 0.08 });
      tone(c, { type: "sine", f0: 180, f1: 720, dur: 0.55, vol: 0.18 });
      break;
    case "banish": // déchirure dimensionnelle
      tone(c, { type: "sawtooth", f0: 900, f1: 2600, dur: 0.28, vol: 0.06 });
      noise(c, { type: "highpass", f0: 3000, f1: 8000, dur: 0.3, vol: 0.18, attack: 0.03 });
      tone(c, { type: "sine", f0: 140, f1: 60, dur: 0.35, vol: 0.25 });
      break;
    case "fusion": // tourbillon grave qui s'enroule, puis accord mystérieux
      noise(c, { type: "bandpass", f0: 200, f1: 1800, q: 2.5, dur: 0.75, vol: 0.28, attack: 0.15 });
      tone(c, { type: "sawtooth", f0: 110, f1: 220, dur: 0.75, vol: 0.06 });
      notes(c, [294, 370, 440, 587], 0.06, { type: "triangle", at0: 0.7, dur: 0.7, vol: 0.1 });
      break;
    case "synchro": // anneaux : arpège cristallin qui monte, puis souffle
      notes(c, [523, 659, 784, 1047, 1319, 1568], 0.08, { type: "sine", dur: 0.35, vol: 0.1 });
      noise(c, { type: "highpass", f0: 2500, f1: 7000, at: 0.55, dur: 0.4, vol: 0.14, attack: 0.05 });
      break;
    case "xyz": // spirale : grave qui descend, scintillements dorés
      tone(c, { type: "sine", f0: 330, f1: 82, dur: 0.9, vol: 0.25, attack: 0.1 });
      for (let i = 0; i < 6; i++) tone(c, { type: "triangle", f0: 1400 + i * 180, at: 0.1 + i * 0.1, dur: 0.15, vol: 0.05 });
      notes(c, [220, 330, 440], 0.05, { type: "triangle", at0: 0.8, dur: 0.6, vol: 0.12 });
      break;
    case "link": // verrouillage numérique : bips montants puis impact
      for (let i = 0; i < 4; i++) tone(c, { type: "square", f0: 700 + i * 220, at: i * 0.09, dur: 0.06, vol: 0.05 });
      tone(c, { type: "sine", f0: 180, f1: 70, at: 0.6, dur: 0.3, vol: 0.4 });
      noise(c, { type: "bandpass", f0: 3000, at: 0.6, dur: 0.15, vol: 0.2 });
      break;
    case "ritual": // incantation : bourdon grave et cloche
      tone(c, { type: "sawtooth", f0: 73, dur: 1.1, vol: 0.06, attack: 0.3 });
      tone(c, { type: "sine", f0: 146, dur: 1.1, vol: 0.12, attack: 0.3 });
      notes(c, [392, 587, 784], 0.18, { type: "sine", at0: 0.5, dur: 0.9, vol: 0.1 });
      break;
    case "flip": // carte retournée : petit « flap »
      noise(c, { type: "bandpass", f0: 1500, f1: 3500, q: 1.5, dur: 0.08, vol: 0.4, attack: 0.01 });
      noise(c, { type: "bandpass", f0: 2400, f1: 1200, q: 1.5, at: 0.16, dur: 0.06, vol: 0.45, attack: 0.002 });
      break;
    case "target": // verrouillage de cible
      tone(c, { type: "square", f0: 1320, dur: 0.05, vol: 0.05 });
      tone(c, { type: "square", f0: 1760, at: 0.09, dur: 0.08, vol: 0.05 });
      break;
    case "equip": // déclic métallique
      tone(c, { type: "triangle", f0: 2093, dur: 0.25, vol: 0.08 });
      tone(c, { type: "triangle", f0: 3136, at: 0.04, dur: 0.3, vol: 0.06 });
      noise(c, { type: "highpass", f0: 4000, dur: 0.05, vol: 0.2 });
      break;
    case "shuffle": // cartes battues
      for (let i = 0; i < 7; i++) noise(c, { type: "bandpass", f0: 2600 + (i % 2) * 700, q: 2, at: i * 0.06, dur: 0.05, vol: 0.22, attack: 0.005 });
      break;
    case "counter": // petit jeton posé
      tone(c, { type: "sine", f0: 1046, dur: 0.12, vol: 0.12 });
      tone(c, { type: "sine", f0: 1568, at: 0.05, dur: 0.15, vol: 0.08 });
      break;
    case "activate": // carillon magique
      notes(c, [659, 988, 1319, 1760], 0.055, { dur: 0.4, vol: 0.13 });
      noise(c, { type: "highpass", f0: 5000, dur: 0.3, vol: 0.06, attack: 0.05 });
      break;
    case "slash": // élan de l'attaque (le coup lui-même, pas ses conséquences) : seulement l'enregistrement
      file(c, "slash");
      break;
    case "block": // coup arrêté par un monstre en défense qui tient : l'enregistrement, sinon l'impact synthétisé
      if (file(c, "block")) break;
    // fallthrough
    case "impact":
      tone(c, { type: "sine", f0: 160, f1: 40, dur: 0.3, vol: 0.6 });
      noise(c, { type: "lowpass", f0: 3000, f1: 300, dur: 0.22, vol: 0.55 });
      noise(c, { type: "highpass", f0: 4000, dur: 0.12, vol: 0.2 });
      break;
    case "direct":
      tone(c, { type: "sine", f0: 120, f1: 35, dur: 0.4, vol: 0.6 });
      noise(c, { type: "lowpass", f0: 2000, f1: 200, dur: 0.3, vol: 0.5 });
      break;
    case "damage": // perte de LP : l'enregistrement, sinon un coup sourd et saturé, comme un coup encaissé
      if (file(c, "damage")) break;
      noise(c, { type: "bandpass", f0: 2600, f1: 900, q: 1.1, dur: 0.04, vol: 0.7, attack: 0.001 }); // claquement d'attaque
      tone(c, { type: "sine", f0: 170, f1: 38, dur: 0.38, vol: 0.9, attack: 0.002 }); // coup dans la poitrine
      tone(c, { type: "sawtooth", f0: 110, f1: 42, dur: 0.32, vol: 0.32, attack: 0.002, drive: 6, lp: 1400 }); // grain écrasé
      tone(c, { type: "sawtooth", f0: 117, f1: 44, dur: 0.32, vol: 0.2, attack: 0.002, drive: 6, lp: 1400 }); // désaccordé : douloureux
      noise(c, { type: "lowpass", f0: 3500, f1: 180, dur: 0.24, vol: 0.6, attack: 0.001 });
      break;
    case "bigDamage": // grosse perte de LP : même coup, plus lourd, avec une secousse et un grondement
      if (file(c, "damage", 1.1, 0, 0.85)) { // l'enregistrement, ralenti (plus grave) et suivi d'un grondement
        noise(c, { type: "lowpass", f0: 400, f1: 60, at: 0.1, dur: 0.9, vol: 0.4, attack: 0.04 });
        break;
      }
      noise(c, { type: "bandpass", f0: 3000, f1: 700, q: 1, dur: 0.06, vol: 0.8, attack: 0.001 });
      tone(c, { type: "sine", f0: 160, f1: 28, dur: 0.7, vol: 1, attack: 0.002 });
      tone(c, { type: "sawtooth", f0: 100, f1: 32, dur: 0.6, vol: 0.38, attack: 0.002, drive: 9, lp: 1200 });
      tone(c, { type: "sawtooth", f0: 106, f1: 34, dur: 0.6, vol: 0.26, attack: 0.002, drive: 9, lp: 1200 });
      noise(c, { type: "lowpass", f0: 3000, f1: 120, dur: 0.5, vol: 0.65, attack: 0.001 });
      tone(c, { type: "sine", f0: 120, f1: 30, at: 0.14, dur: 0.5, vol: 0.6, attack: 0.002 }); // contrecoup
      noise(c, { type: "lowpass", f0: 400, f1: 60, at: 0.1, dur: 0.9, vol: 0.4, attack: 0.04 }); // grondement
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

/** Son des invocations spectaculaires (sans animations). */
const SUMMON_SFX: Record<string, Sfx> = { fusion: "fusion", synchro: "synchro", xyz: "xyz", link: "link", ritual: "ritual" };

/** Son d'un déplacement selon sa cause (sinon « place »). */
const MOVE_SFX: Record<string, Sfx> = {
  destroy: "destroy", spent: "slide", tribute: "tribute", fusion: "material", synchro: "material", link: "material", material: "material", banish: "banish",
};

/**
 * Sans animations : la cible d'une attaque a-t-elle tenu ? Ni elle ni l'attaquant ne sont détruits par ce
 * combat, ce qui est le cas d'un monstre en défense plus solide que l'attaque.
 */
function holds(events: { kind: string; [k: string]: unknown }[], attack: { [k: string]: unknown }): boolean {
  const id = (r: unknown) => { const f = r as { controller: number; location: number; sequence: number }; return `${f.controller}-${f.location}-${f.sequence}`; };
  for (let i = events.indexOf(attack as never) + 1; i < events.length; i++) {
    const e = events[i]!;
    if (e.kind === "attack" || e.kind === "turn" || e.kind === "phase") break;
    if (e.kind === "move" && e.cause === "destroy" && (id(e.from) === id(attack.from) || id(e.from) === id(attack.to))) return false;
  }
  return true;
}

/** Écart entre deux cartes piochées d'affilée (ms), pour que chaque son de pioche s'entende. */
export const DRAW_STEP = 170;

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
    else if (k === "draw") {
      // Un son par carte piochée, en rythme (main de départ comprise).
      if (!played.has("draw")) (e.codes as unknown[]).forEach((_, i) => setTimeout(() => sfx("draw"), i * DRAW_STEP));
      played.add("draw");
    }
    else if (k === "activate") once("activate");
    else if (k === "summon" && SUMMON_SFX[e.style as string]) once(SUMMON_SFX[e.style as string]!);
    else if (k === "flip") once("flip", 40);
    else if (k === "target") once("target");
    else if (k === "equip") once("equip");
    else if (k === "shuffle" || k === "handShuffle" || k === "setShuffle") once("shuffle");
    else if (k === "pileSwap") once("slide");
    else if (k === "counter") once("counter");
    else if (k === "negated") once("negated");
    else if (k === "attack") {
      once("slash");
      once(e.to ? (holds(events, e) ? "block" : "impact") : "direct", 250);
    }
    else if (k === "move") once(MOVE_SFX[e.cause as string] ?? "place", 60);
    else if (k === "lp") once((e.delta as number) < 0 ? ((e.delta as number) <= -2000 ? "bigDamage" : "damage") : "heal", 120);
    else if (k === "coin" || k === "dice") once("chance");
  }
}
