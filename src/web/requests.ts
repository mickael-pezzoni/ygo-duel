/**
 * Demandes du moteur que l'interface sait présenter à l'humain. Les autres
 * (ordre des cartes / de la chaîne) sont jouées automatiquement par le worker.
 */
import { OcgMessageType } from "@n1xx1/ocgcore-wasm";

export const HUMAN_REQUEST_TYPES: ReadonlySet<number> = new Set<number>([
  OcgMessageType.SELECT_IDLECMD,
  OcgMessageType.SELECT_BATTLECMD,
  OcgMessageType.SELECT_EFFECTYN,
  OcgMessageType.SELECT_YESNO,
  OcgMessageType.SELECT_OPTION,
  OcgMessageType.SELECT_CARD,
  OcgMessageType.SELECT_CHAIN,
  OcgMessageType.SELECT_PLACE,
  OcgMessageType.SELECT_DISFIELD,
  OcgMessageType.SELECT_POSITION,
  OcgMessageType.SELECT_TRIBUTE,
  OcgMessageType.SELECT_UNSELECT_CARD,
  OcgMessageType.SELECT_SUM,
  OcgMessageType.SELECT_COUNTER,
  OcgMessageType.ANNOUNCE_CARD,
  OcgMessageType.ANNOUNCE_NUMBER,
  OcgMessageType.ANNOUNCE_RACE,
  OcgMessageType.ANNOUNCE_ATTRIB,
  OcgMessageType.ROCK_PAPER_SCISSORS,
]);
