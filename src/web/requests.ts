/**
 * Demandes du moteur que l'interface sait présenter à l'humain. Les autres
 * (annonces, tris, compteurs…) sont jouées automatiquement par le worker.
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
]);
