/**
 * Astuces de Lueur (la mascotte) dans la fiche de carte : comment se joue ce genre de carte,
 * en une ou deux phrases, sans supposer que le joueur connaît les règles.
 */
import { OcgLocation, OcgType } from "@n1xx1/ocgcore-wasm";
import { useSyncExternalStore } from "react";
import { cardKind } from "./text.ts";

function summonRule(level: number): string {
  if (level <= 4) return "Niveau 4 ou moins : il s'Invoque directement depuis la main.";
  if (level <= 6) return "Niveau 5 ou 6 : sacrifiez 1 de vos monstres pour l'Invoquer.";
  return "Niveau 7 ou plus : sacrifiez 2 de vos monstres pour l'Invoquer.";
}

export function cardTip(type: number, level: number): { label: string; text: string } | null {
  const kind = cardKind(type);
  if (type & OcgType.PENDULUM && kind !== "spell" && kind !== "trap") return { label: "Monstre Pendule", text: "Il se pose aussi comme une Magie, à un bord du Terrain. Avec deux Échelles posées, vous Invoquez plusieurs monstres d'un coup." };
  switch (kind) {
    case "normal": return { label: "Monstre Normal", text: `Pas d'effet : il compte sur son ATK et sa DEF. ${summonRule(level)}` };
    case "effect":
      if (type & OcgType.FLIP) return { label: "Monstre Flip", text: `Posez-le face verso : son effet se déclenche quand il est retourné face recto, s'il est attaqué ou si vous le retournez à un tour suivant. ${summonRule(level)}` };
      return { label: "Monstre à Effet", text: `Lisez son texte : il fait plus qu'attaquer. ${summonRule(level)}` };
    case "ritual": return { label: "Monstre Rituel", text: "Il s'Invoque avec sa Magie Rituelle, en sacrifiant des monstres dont les Niveaux font au moins le sien." };
    case "fusion": return { label: "Monstre Fusion", text: "Il attend dans l'Extra Deck. Fusionnez les monstres écrits en haut de son texte, avec « Polymérisation » par exemple." };
    case "synchro": return { label: "Monstre Synchro", text: "Il attend dans l'Extra Deck. Envoyez au Cimetière 1 Syntoniseur et d'autres monstres dont les Niveaux font exactement le sien." };
    case "xyz": return { label: "Monstre Xyz", text: "Il attend dans l'Extra Deck. Empilez des monstres du même Niveau que son Rang : il les détache pour utiliser son effet." };
    case "link": return { label: "Monstre Lien", text: "Il attend dans l'Extra Deck. Envoyez au Cimetière autant de monstres que son chiffre Lien. Ses flèches pointent des zones." };
    case "token": return { label: "Jeton", text: "Créé par un effet. Il disparaît dès qu'il quitte le Terrain." };
    case "spell":
      if (type & OcgType.QUICKPLAY) return { label: "Magie Jeu-Rapide", text: "Depuis la main pendant votre tour, ou posée face verso : alors même pendant le tour adverse." };
      if (type & OcgType.CONTINUOUS) return { label: "Magie Continue", text: "Elle reste sur le Terrain et agit tant qu'elle est face recto." };
      if (type & OcgType.EQUIP) return { label: "Magie d'Équipement", text: "Elle s'attache à un monstre et le modifie. Si ce monstre quitte le Terrain, elle est détruite." };
      if (type & OcgType.FIELD) return { label: "Magie de Terrain", text: "Elle va dans la Zone Terrain et change le jeu, souvent pour les deux joueurs." };
      if (type & OcgType.RITUAL) return { label: "Magie Rituelle", text: "Elle Invoque un Monstre Rituel : sacrifiez des monstres dont les Niveaux font au moins le sien." };
      return { label: "Magie Normale", text: "Jouez-la pendant votre tour : elle s'applique une fois, puis va au Cimetière." };
    case "trap":
      if (type & OcgType.COUNTER) return { label: "Contre-Piège", text: "Posez-le d'abord. Il répond à une autre carte, et seul un autre Contre-Piège peut lui répondre." };
      if (type & OcgType.CONTINUOUS) return { label: "Piège Continu", text: "Posez-le d'abord, activez-le dès le tour suivant : il reste face recto et continue d'agir." };
      return { label: "Piège Normal", text: "Posez-le face verso d'abord : il s'active dès le tour suivant, même pendant le tour adverse." };
  }
  return null;
}

/** Conseil au survol d'une zone vide ou d'une pile du plateau : à quoi elle sert. */
export function zoneTip(location: number, sequence: number, mine: boolean): { label: string; text: string } | null {
  const whose = mine ? "Votre" : "Son";
  switch (location) {
    case OcgLocation.MZONE:
      if (sequence >= 5) return { label: "Zone Monstre Extra", text: "Partagée : chaque joueur peut en occuper une. Un monstre de l'Extra Deck peut s'y placer ; un monstre Lien doit y aller, sauf si une flèche Lien lui ouvre une autre case." };
      return { label: "Zone Monstre", text: "Un monstre par case : face recto en Attaque, ou face verso en Défense." };
    case OcgLocation.SZONE:
      if (sequence === 5) return { label: "Zone Terrain", text: "Pour une Magie de Terrain, qui agit sur les deux joueurs. Une seule à la fois par joueur." };
      return { label: "Zone Magie et Piège", text: `Une Magie ou un Piège, joué face recto ou posé face verso.${sequence === 0 || sequence === 4 ? " Les cases des deux bouts servent aussi de Zones Pendule." : ""}` };
    case OcgLocation.DECK: return { label: mine ? "Votre Deck" : "Son Deck", text: "La pioche, face verso : une carte piochée à chaque tour. Qui ne peut plus piocher perd le duel." };
    case OcgLocation.GRAVE: return { label: `${whose} Cimetière`, text: "Les cartes détruites, sacrifiées ou utilisées, face recto. Cliquez pour le consulter." };
    case OcgLocation.REMOVED: return { label: mine ? "Vos cartes bannies" : "Ses cartes bannies", text: "Retirées du jeu, le plus souvent face recto : bien plus dures à récupérer qu'au Cimetière." };
    case OcgLocation.EXTRA: return { label: `${whose} Extra Deck`, text: "Monstres Fusion, Synchro, Xyz et Lien, hors de la pioche : ils viennent par Invocation Spéciale en réunissant leurs conditions." };
    default: return null;
  }
}

/* Option « Conseils » (réglages du duel) : afficher ces astuces dans les vrais duels. Toujours affichées dans le tutoriel. */
const KEY = "ygo.conseils";
let enabled = (() => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } })();
const listeners = new Set<() => void>();

export function tipsOn(): boolean { return enabled; }
export function setTips(on: boolean) {
  enabled = on;
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* stockage indisponible */ }
  listeners.forEach((f) => f());
}
export function useTips(): boolean {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, tipsOn);
}
