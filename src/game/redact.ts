/**
 * Masquage des messages du moteur pour un joueur donné. ocgcore envoie tout en
 * clair (c'est le serveur EDOPro qui filtre) : sans ce filtre, le journal d'un
 * humain révélerait les pioches et les cartes posées de l'adversaire.
 */
import { OcgLocation, OcgMessageType, OcgPosition } from "@n1xx1/ocgcore-wasm";
import type { DuelMessage } from "../engine/DuelEngine.ts";

const PRIVATE_ZONES = OcgLocation.DECK | OcgLocation.HAND | OcgLocation.EXTRA;

interface Place { controller: number; location: number; position: number }

/** La carte à cet endroit est-elle cachée pour `viewer` ? */
function hiddenFor(viewer: number, p: Place): boolean {
  if (p.location === 0) return true;
  if (p.controller === viewer) return false;
  return (p.location & PRIVATE_ZONES) !== 0 || (p.position & OcgPosition.FACEDOWN) !== 0;
}

/** Renvoie le message tel que `viewer` a le droit de le voir (copie si modifié). */
export function redactFor(viewer: number, msg: DuelMessage): DuelMessage {
  switch (msg.type) {
    case OcgMessageType.DRAW:
      if (msg.player === viewer) return msg;
      return { ...msg, drawn: msg.drawn.map((d) => ({ ...d, code: 0 })) };
    case OcgMessageType.MOVE:
      // Connue si visible avant OU après le déplacement.
      if (hiddenFor(viewer, msg.from) && hiddenFor(viewer, msg.to)) return { ...msg, card: 0 };
      return msg;
    case OcgMessageType.SET:
      return msg.controller === viewer ? msg : { ...msg, code: 0 };
    case OcgMessageType.SHUFFLE_HAND:
    case OcgMessageType.SHUFFLE_EXTRA:
      return msg.player === viewer ? msg : { ...msg, cards: msg.cards.map(() => 0) };
    default:
      return msg;
  }
}
