/**
 * Implémentation de DuelEngine sur @n1xx1/ocgcore-wasm (cœur d'EDOPro compilé
 * en WebAssembly), variante synchrone : pas de JSPI, readers synchrones.
 */
import {
  OcgCoreInternal,
  OcgDuelMode,
  OcgLocation,
  OcgLogType,
  OcgMessageType,
  OcgPosition,
  OcgProcessResult,
  OcgQueryFlags,
  type InitializerSync,
  type OcgCoreSync,
  type OcgDuelHandle,
} from "@n1xx1/ocgcore-wasm";
import type {
  CardPlace,
  CardState,
  DuelConfig,
  DuelEngine,
  DuelMessage,
  DuelResponse,
  EngineSnapshot,
  ProcessStatus,
} from "./DuelEngine.ts";

/** Partie interne du cœur exposée par la bibliothèque : le module Emscripten (mémoire WASM). */
interface CoreInternal { module: { HEAP8: Int8Array } }

/**
 * Fonction `createCore` du paquet (export par défaut de dist/index.js). Le paquet
 * npm généré par JSR ré-exporte le module avec `export *`, ce qui perd cet export :
 * chaque environnement la récupère à sa façon (voir nodeCore.ts et le worker web).
 */
export type CreateCore = (options: InitializerSync) => Promise<OcgCoreSync>;

/** Scripts de base chargés avant toute carte (comme le fait le client EDOPro). */
const BOOTSTRAP_SCRIPTS = ["constant.lua", "utility.lua"];

/**
 * Champs demandés au moteur. Pas de TYPE : le décodeur de @n1xx1/ocgcore-wasm 0.1.6
 * ne consomme pas ce champ, ce qui décale la lecture de tout le reste. Le type est
 * repris de la base de cartes (il ne change que pour de rares effets).
 */
const QUERY_FLAGS =
  OcgQueryFlags.CODE | OcgQueryFlags.POSITION
  | OcgQueryFlags.LEVEL | OcgQueryFlags.ATTACK | OcgQueryFlags.DEFENSE
  | OcgQueryFlags.OVERLAY_CARD | OcgQueryFlags.COUNTERS
  | OcgQueryFlags.EQUIP_CARD | OcgQueryFlags.TARGET_CARD
  | OcgQueryFlags.IS_PUBLIC;

const LOG_TYPES = {
  [OcgLogType.ERROR]: "error",
  [OcgLogType.FROM_SCRIPT]: "script",
  [OcgLogType.FOR_DEBUG]: "debug",
  [OcgLogType.UNDEFINED]: "other",
} as const;

export class OcgcoreEngine implements DuelEngine {
  private handle: OcgDuelHandle | null = null;
  private cardReader: DuelConfig["cardReader"] = () => null;
  private quiet = false;

  private constructor(private readonly core: OcgCoreSync) {}

  /** Charge le module WASM (seule étape asynchrone), puis tout est synchrone. */
  static async init(createCore: CreateCore): Promise<OcgcoreEngine> {
    const core = await createCore({ sync: true });
    return new OcgcoreEngine(core);
  }

  get version(): readonly [number, number] {
    return this.core.getVersion();
  }

  create(config: DuelConfig): void {
    if (this.handle) throw new Error("Un duel est déjà en cours sur ce moteur");

    const lp: [number, number] = typeof config.startingLP === "object" ? config.startingLP : [config.startingLP ?? 8000, config.startingLP ?? 8000];
    const team = (p: 0 | 1) => ({
      startingLP: lp[p],
      startingDrawCount: config.startingHand ?? 5,
      drawCountPerTurn: config.drawPerTurn ?? 1,
    });
    const handle = this.core.createDuel({
      flags: config.flags ?? OcgDuelMode.MODE_MR5,
      seed: config.seed,
      team1: team(0),
      team2: team(1),
      cardReader: config.cardReader,
      scriptReader: config.scriptReader,
      errorHandler: (type, text) => { if (!this.quiet) config.onLog?.(LOG_TYPES[type] ?? "other", text); },
    });
    if (!handle) throw new Error("ocgcore : échec de création du duel");
    this.handle = handle;
    this.cardReader = config.cardReader;

    for (const name of BOOTSTRAP_SCRIPTS) {
      const source = config.scriptReader(name);
      if (source === null || !this.core.loadScript(handle, name, source)) {
        throw new Error(`ocgcore : impossible de charger ${name}`);
      }
    }

    // Comme dans EDOPro, c'est l'hôte qui mélange les decks avant de les donner au cœur
    // (le cœur ne mélange pas le deck de départ). Mélange déterministe dérivé de la graine.
    const nextRandom = splitmix64(config.seed[0] ^ config.seed[3]);
    config.decks.forEach((deck, player) => {
      const p = player as 0 | 1;
      const main = config.shuffleDecks === false ? deck.main : shuffled(deck.main, nextRandom);
      for (const code of main) {
        this.core.duelNewCard(handle, {
          team: p, duelist: 0, code, controller: p,
          location: OcgLocation.DECK, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE,
        });
      }
      for (const code of deck.extra) {
        this.core.duelNewCard(handle, {
          team: p, duelist: 0, code, controller: p,
          location: OcgLocation.EXTRA, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE,
        });
      }
    });

    for (const c of config.placements ?? []) {
      const field = c.location === OcgLocation.MZONE || c.location === OcgLocation.SZONE;
      this.core.duelNewCard(handle, {
        team: c.player, duelist: 0, code: c.code, controller: c.player,
        location: c.location as OcgLocation, sequence: c.sequence ?? 0,
        position: (c.position ?? (field ? OcgPosition.FACEUP_ATTACK : OcgPosition.FACEDOWN_DEFENSE)) as OcgPosition,
      });
    }

    this.core.startDuel(handle);
  }

  process(): ProcessStatus {
    const status = this.core.duelProcess(this.requireHandle());
    switch (status) {
      case OcgProcessResult.END: return "end";
      case OcgProcessResult.WAITING: return "waiting";
      default: return "continue";
    }
  }

  messages(): DuelMessage[] {
    return this.core.duelGetMessage(this.requireHandle()).map(markOverlay);
  }

  respond(response: DuelResponse): void {
    this.core.duelSetResponse(this.requireHandle(), response);
  }

  queryLocation(controller: 0 | 1, location: number): (CardState | null)[] {
    const cards = this.core.duelQueryLocation(this.requireHandle(), {
      flags: QUERY_FLAGS as OcgQueryFlags,
      controller,
      location: location as OcgLocation,
    });
    return cards.map((c) =>
      c && c.code !== undefined
        ? withLinks(c, {
            code: c.code,
            position: c.position ?? 0,
            type: this.cardReader(c.code)?.type ?? 0,
            level: c.level ?? 0,
            attack: c.attack ?? 0,
            defense: c.defense ?? 0,
            materials: c.overlayCards ?? [],
            counters: Object.values(c.counters ?? {}).reduce((s, n) => s + n, 0),
            ...(hasCounters(c.counters) ? { counterTypes: { ...c.counters } } : {}),
            ...(c.isPublic ? { isPublic: true } : {}),
          })
        : null,
    );
  }

  /**
   * Instantané = copie de toute la mémoire WebAssembly du cœur (~17 Mo). Tout l'état du duel
   * (cartes, Lua, générateur aléatoire) y vit ; côté JS, la bibliothèque ne garde que les
   * fonctions de lecture, qui ne changent pas. Valable seulement sur ce moteur-ci.
   */
  snapshot(): EngineSnapshot {
    return { bytes: new Uint8Array(this.memory()).slice() };
  }

  restore(snapshot: EngineSnapshot): void {
    // La mémoire ne rétrécit jamais : au-delà de l'instantané, ce qui reste est libre pour l'allocateur.
    new Uint8Array(this.memory()).set(snapshot.bytes);
  }

  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
  }

  runScript(name: string, source: string): boolean {
    return this.core.loadScript(this.requireHandle(), name, source);
  }

  private memory(): ArrayBufferLike {
    // Relire HEAP8 à chaque fois : la vue change quand la mémoire grandit.
    return (this.core as unknown as Record<symbol, CoreInternal>)[OcgCoreInternal]!.module.HEAP8.buffer;
  }

  destroy(): void {
    if (this.handle) this.core.destroyDuel(this.handle);
    this.handle = null;
  }

  private requireHandle(): OcgDuelHandle {
    if (!this.handle) throw new Error("Aucun duel créé (appeler create() d'abord)");
    return this.handle;
  }
}

/** Liens d'équipement et cibles continues (seulement s'il y en a, pour garder les objets légers). */
function hasCounters(c: Record<number, number> | undefined): c is Record<number, number> {
  return !!c && Object.values(c).some((n) => n > 0);
}

function withLinks(
  c: { equipCard?: { controller: number; location: number; sequence: number } | null; targetCards?: { controller: number; location: number; sequence: number }[] },
  state: CardState,
): CardState {
  const place = (l: { controller: number; location: number; sequence: number }): CardPlace =>
    ({ controller: l.controller as 0 | 1, location: l.location, sequence: l.sequence });
  if (c.equipCard) state.equipTarget = place(c.equipCard);
  if (c.targetCards?.length) state.targets = c.targetCards.map(place);
  return state;
}

/** Générateur splitmix64 (entiers 64 bits non signés). */
function splitmix64(seed: bigint): () => bigint {
  let state = BigInt.asUintN(64, seed);
  return () => {
    state = BigInt.asUintN(64, state + 0x9e3779b97f4a7c15n);
    let z = state;
    z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  };
}

/** Mélange de Fisher-Yates. */
function shuffled<T>(items: readonly T[], next: () => bigint): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Number(next() % BigInt(i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Le wrapper retire le bit OVERLAY des positions de matériels Xyz (il ne reste
 * que l'emplacement du monstre Xyz, plus `overlay_sequence`) : un matériel
 * attaché ressemble alors à une carte qui arrive dans la zone du monstre, ou
 * dans l'Extra Deck si le Xyz n'est pas encore invoqué. On remet le bit pour
 * que les consommateurs (journal, suivi du terrain, masquage) les distinguent.
 */
function markOverlay(msg: DuelMessage): DuelMessage {
  if (msg.type !== OcgMessageType.MOVE) return msg;
  const fix = <T extends { location: number; overlay_sequence?: number }>(l: T): T =>
    l.overlay_sequence !== undefined ? { ...l, location: l.location | OcgLocation.OVERLAY } : l;
  return { ...msg, from: fix(msg.from), to: fix(msg.to) };
}
