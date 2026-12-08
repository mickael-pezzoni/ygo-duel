/**
 * Fiche de carte, dans le style du plateau : grande image avec un halo à la couleur du type, nom en relief,
 * pastilles (type, race, niveau), texte de la carte, ATK (orange) et DEF (bleu) comme pendant les combats.
 */
import { OcgType } from "@n1xx1/ocgcore-wasm";
import { missingPictures, pictureUrl, usePictures } from "./pictures.ts";
import { Pic } from "./Pic.tsx";
import { ATTRIBUTES, RACES, cardKind, isMonster, type CardIndex } from "./text.ts";

const KIND_LABELS: Record<string, string> = {
  normal: "Normal", effect: "Effet", fusion: "Fusion", ritual: "Rituel", synchro: "Synchro",
  xyz: "Xyz", link: "Lien", token: "Jeton", spell: "Carte Magie", trap: "Carte Piège",
};
const ATTR_GLYPH: Record<number, string> = { 0x1: "TER", 0x2: "EAU", 0x4: "FEU", 0x8: "VENT", 0x10: "LUM", 0x20: "TÉN", 0x40: "DIV" };
const ATTR_CLASS: Record<number, string> = { 0x1: "earth", 0x2: "water", 0x4: "fire", 0x8: "wind", 0x10: "light", 0x20: "dark", 0x40: "divine" };

function spellTrapKind(t: number): string {
  if (t & OcgType.SPELL) {
    return t & OcgType.QUICKPLAY ? "Jeu-Rapide" : t & OcgType.CONTINUOUS ? "Continue" : t & OcgType.EQUIP ? "Équipement"
      : t & OcgType.FIELD ? "Terrain" : t & OcgType.RITUAL ? "Rituelle" : "";
  }
  return t & OcgType.COUNTER ? "Contre" : t & OcgType.CONTINUOUS ? "Continue" : "";
}

export function CardSheet({ code, cards, compact }: { code: number | null; cards: CardIndex; compact?: boolean }) {
  const card = code ? cards.get(code) : undefined;
  const pictures = usePictures();
  if (!card) return <div className="sheet sheet--empty"><div className="sheet__ghost" /><p>Survolez une carte pour l'examiner</p></div>;
  const t = card.type;
  const kind = cardKind(t);
  const monster = isMonster(t);
  const level = card.level & 0xff;
  const race = RACES.find(([bit]) => card.race & bit)?.[1];
  const typeLine = monster
    ? [race, kind !== "normal" ? KIND_LABELS[kind] : "", t & OcgType.TUNER ? "Syntoniseur" : "", t & OcgType.FLIP ? "Flip" : "",
       kind === "normal" || t & OcgType.EFFECT ? (kind === "normal" ? "Normal" : "Effet") : ""].filter((x, i, a) => x && a.indexOf(x) === i).join(" / ")
    : null;
  const kindLabel = monster
    ? (kind === "normal" ? "Monstre Normal" : kind === "effect" ? "Monstre à Effet" : `Monstre ${KIND_LABELS[kind]}`)
    : `${KIND_LABELS[kind]}${spellTrapKind(t) ? ` · ${spellTrapKind(t)}` : ""}`;
  const extras = monster
    ? [race, t & OcgType.TUNER ? "Syntoniseur" : "", t & OcgType.FLIP ? "Flip" : "", kind !== "normal" && kind !== "effect" && t & OcgType.EFFECT ? "Effet" : ""].filter(Boolean)
    : [];
  void typeLine;
  return (
    <div className={`sheet sheet--${kind} ${compact ? "sheet--compact" : ""}`}>
      <div className="sheet__stage">
        {pictures && !missingPictures.has(card.code)
          ? <Pic className="sheet__pic" src={pictureUrl(card.code, "full")} />
          : <div className={`sheet__pic sheet__pic--none card--${kind}`} />}
      </div>
      <div className="sheet__plate">
        <div className="sheet__name">
          <span>{card.name}</span>
          {monster && card.attribute > 0 && (
            <span className={`sheet__attr sheet__attr--${ATTR_CLASS[card.attribute] ?? "none"}`} title={ATTRIBUTES[card.attribute]}>
              {ATTR_GLYPH[card.attribute] ?? "?"}
            </span>
          )}
          {!monster && <span className={`sheet__attr sheet__attr--${kind}`}>{kind === "spell" ? "MAG" : "PIÈ"}</span>}
        </div>
        <div className="sheet__chips">
          <span className="sheet__chip sheet__chip--kind">{kindLabel}</span>
          {extras.map((x) => <span key={x} className="sheet__chip">{x}</span>)}
          {monster && kind !== "link" && level > 0 && (
            <span className="sheet__chip sheet__chip--level" title={kind === "xyz" ? "Rang" : "Niveau"}>
              {kind === "xyz" ? "Rang" : "Niv."} {level} <i>{kind === "xyz" ? "✦" : "★"}</i>
            </span>
          )}
          {kind === "link" && <span className="sheet__chip sheet__chip--level">Lien {level}</span>}
        </div>
        <div className="sheet__text">
          <p>{card.desc || "…"}</p>
        </div>
        {monster && (
          <div className="sheet__stats">
            <span className="sheet__stat sheet__stat--atk"><small>ATK</small><b>{card.attack < 0 ? "?" : card.attack}</b></span>
            {kind === "link"
              ? <span className="sheet__stat sheet__stat--link"><small>LIEN</small><b>{level}</b></span>
              : <span className="sheet__stat sheet__stat--def"><small>DEF</small><b>{card.defense < 0 ? "?" : card.defense}</b></span>}
          </div>
        )}
      </div>
    </div>
  );
}
