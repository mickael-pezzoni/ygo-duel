/** Fiche d'une carte : grande image, type, attribut, niveau, ATK/DEF bien visibles, puis le texte. */
import { OcgType } from "@n1xx1/ocgcore-wasm";
import type { CardMeta } from "../protocol.ts";
import { missingPictures, pictureUrl, usePictures } from "./pictures.ts";
import { ATTRIBUTES, RACES, cardKind, isMonster, type CardIndex } from "./text.ts";

const KIND_LABELS: Record<string, string> = {
  normal: "Normal", effect: "Effet", fusion: "Fusion", ritual: "Rituel", synchro: "Synchro",
  xyz: "Xyz", link: "Lien", token: "Jeton", spell: "Magie", trap: "Piège",
};

const ATTRIBUTE_CLASS: Record<number, string> = {
  0x1: "earth", 0x2: "water", 0x4: "fire", 0x8: "wind", 0x10: "light", 0x20: "dark", 0x40: "divine",
};

function spellTrapKind(t: number): string {
  if (t & OcgType.SPELL) {
    return t & OcgType.QUICKPLAY ? "Jeu-Rapide" : t & OcgType.CONTINUOUS ? "Continue" : t & OcgType.EQUIP ? "Équipement"
      : t & OcgType.FIELD ? "Terrain" : t & OcgType.RITUAL ? "Rituelle" : "Normale";
  }
  return t & OcgType.COUNTER ? "Contre-Piège" : t & OcgType.CONTINUOUS ? "Continue" : "Normale";
}

export function CardDetail({ code, cards }: { code: number | null; cards: CardIndex }) {
  const card: CardMeta | undefined = code ? cards.get(code) : undefined;
  const pictures = usePictures();
  if (!card) return <div className="detail detail--empty">Survolez une carte pour l'examiner.</div>;
  const t = card.type;
  const kind = cardKind(t);
  const monster = isMonster(t);
  const level = card.level & 0xff;
  const lscale = (card.level >>> 24) & 0xff;
  const extras = [
    t & OcgType.PENDULUM ? "Pendule" : "", t & OcgType.TUNER ? "Syntoniseur" : "", t & OcgType.FLIP ? "Flip" : "",
    t & OcgType.GEMINI ? "Gémeau" : "", t & OcgType.SPIRIT ? "Spirit" : "", t & OcgType.UNION ? "Union" : "",
    t & OcgType.TOON ? "Toon" : "",
  ].filter(Boolean);
  const race = RACES.find(([bit]) => card.race & bit)?.[1];
  return (
    <div className={`detail detail--${kind}`}>
      <div className="detail__top">
        {pictures && !missingPictures.has(card.code) ? (
          <img className="detail__pic" key={card.code} src={pictureUrl(card.code, "full")} alt=""
            onError={(e) => { e.currentTarget.style.display = "none"; }} />
        ) : <div className={`detail__pic detail__pic--none card--${kind}`} />}
        <div className="detail__info">
          <div className="detail__name">{card.name}</div>
          <div className="detail__chips">
            <span className={`chip chip--kind chip--${kind}`}>
              {monster ? `Monstre ${KIND_LABELS[kind]}` : `${KIND_LABELS[kind]} ${spellTrapKind(t)}`}
            </span>
            {monster && card.attribute > 0 && (
              <span className={`chip chip--attr chip--${ATTRIBUTE_CLASS[card.attribute] ?? "none"}`}>{ATTRIBUTES[card.attribute]}</span>
            )}
            {monster && race && <span className="chip">{race}</span>}
            {extras.map((x) => <span key={x} className="chip chip--sub">{x}</span>)}
          </div>
          {monster && kind !== "link" && level > 0 && (
            <div className={`detail__level ${kind === "xyz" ? "detail__level--rank" : ""}`} title={kind === "xyz" ? "Rang" : "Niveau"}>
              <span className="detail__stars">{"★".repeat(Math.min(level, 13))}</span>
              <span>{kind === "xyz" ? "Rang" : "Niv."} {level}</span>
            </div>
          )}
          {monster && (t & OcgType.PENDULUM) !== 0 && <div className="detail__scale">Échelle {lscale}</div>}
          {monster && (
            <div className="detail__stats">
              <div className="stat stat--atk"><small>ATK</small><b>{card.attack < 0 ? "?" : card.attack}</b></div>
              {kind === "link"
                ? <div className="stat stat--link"><small>LIEN</small><b>{level}</b></div>
                : <div className="stat stat--def"><small>DEF</small><b>{card.defense < 0 ? "?" : card.defense}</b></div>}
            </div>
          )}
        </div>
      </div>
      <p className="detail__desc">{card.desc || "…"}</p>
    </div>
  );
}
