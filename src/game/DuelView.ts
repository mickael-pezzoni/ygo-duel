/**
 * Vue de la partie donnée aux joueurs : état suivi depuis les messages (LP, tour,
 * phase, indices) + lecture du terrain via le moteur, avec masquage de
 * l'information cachée pour le joueur qui regarde (main adverse, cartes verso adverses).
 */
import { OcgHintType, OcgLocation, OcgMessageType, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { CardPlace, DuelEngine, DuelMessage } from "../engine/DuelEngine.ts";

export interface VisibleCard {
  controller: 0 | 1;
  location: number;
  sequence: number;
  /** false si la carte est cachée pour le joueur qui regarde (code et stats inconnus, à 0). */
  known: boolean;
  code: number;
  position: number;
  type: number;
  level: number;
  attack: number;
  defense: number;
  materials: number[];
  counters: number;
  /** Détail des compteurs par type (identifiant ocgcore → nombre). */
  counterTypes?: Record<number, number>;
  /** Carte à laquelle celle-ci est équipée. */
  equipTarget?: CardPlace;
  /** Cartes ciblées en continu par celle-ci (ex. Appel de l'Être Hanté). */
  targets?: CardPlace[];
}

export class DuelView {
  private readonly lpValues: [number, number];
  private turnCount = 0;
  private turnOwner = 0;
  private currentPhase = 0;
  private readonly selectHints: [number | null, number | null] = [null, null];

  constructor(private readonly engine: DuelEngine, startingLP: number | [number, number] = 8000) {
    this.lpValues = typeof startingLP === "object" ? [startingLP[0], startingLP[1]] : [startingLP, startingLP];
  }

  /** Copie indépendante de l'état suivi (pour une simulation), lisant le même moteur. */
  fork(): DuelView {
    const copy = new DuelView(this.engine);
    copy.lpValues[0] = this.lpValues[0];
    copy.lpValues[1] = this.lpValues[1];
    copy.turnCount = this.turnCount;
    copy.turnOwner = this.turnOwner;
    copy.currentPhase = this.currentPhase;
    copy.selectHints[0] = this.selectHints[0];
    copy.selectHints[1] = this.selectHints[1];
    return copy;
  }

  /** À appeler pour chaque message du moteur, dans l'ordre. */
  observe(msg: DuelMessage): void {
    switch (msg.type) {
      case OcgMessageType.NEW_TURN:
        this.turnCount++;
        this.turnOwner = msg.player;
        break;
      case OcgMessageType.NEW_PHASE:
        this.currentPhase = msg.phase;
        break;
      case OcgMessageType.LPUPDATE:
        this.lpValues[msg.player] = msg.lp;
        break;
      case OcgMessageType.DAMAGE:
      case OcgMessageType.PAY_LPCOST:
        this.lpValues[msg.player] = Math.max(0, this.lpValues[msg.player]! - msg.amount);
        break;
      case OcgMessageType.RECOVER:
        this.lpValues[msg.player] = this.lpValues[msg.player]! + msg.amount;
        break;
      case OcgMessageType.HINT:
        if (msg.hint_type === OcgHintType.SELECTMSG) this.selectHints[msg.player] = Number(msg.hint);
        break;
    }
  }

  get turn(): number { return this.turnCount; }
  get turnPlayer(): number { return this.turnOwner; }
  get phase(): number { return this.currentPhase; }
  lp(player: number): number { return this.lpValues[player]!; }

  /** Dernier indice « que sélectionner » (HINTMSG_*) envoyé à ce joueur, ou null. */
  lastSelectHint(player: number): number | null {
    return this.selectHints[player]!;
  }

  /** Cartes de `controller` en `location`, telles que `viewer` peut les voir. */
  cards(viewer: number, controller: 0 | 1, location: number): VisibleCard[] {
    const out: VisibleCard[] = [];
    this.engine.queryLocation(controller, location).forEach((c, sequence) => {
      if (!c) return;
      // Main publique (L'Œil de la Vérité…) : le moteur la signale, l'adversaire la voit.
      const hidden = controller !== viewer
        && ((location === OcgLocation.HAND && !c.isPublic) || location === OcgLocation.DECK || (c.position & OcgPosition.FACEDOWN) !== 0);
      out.push(hidden
        ? { controller, location, sequence, known: false, code: 0, position: c.position, type: 0, level: 0, attack: 0, defense: 0, materials: [], counters: 0 }
        : { controller, location, sequence, known: true, ...c });
    });
    return out;
  }

  /** La carte à un emplacement précis, vue par `viewer` (undefined si vide). */
  cardAt(viewer: number, controller: 0 | 1, location: number, sequence: number): VisibleCard | undefined {
    return this.cards(viewer, controller, location).find((c) => c.sequence === sequence);
  }
}
