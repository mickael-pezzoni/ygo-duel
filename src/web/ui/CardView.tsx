/** Une carte : son image si disponible, sinon dessinée en CSS (nom, niveau, ATK/DEF). */
import { OcgPosition } from "@n1xx1/ocgcore-wasm";
import { useState } from "react";
import { missingPictures, pictureUrl, usePictures } from "./pictures.ts";
import { Pic } from "./Pic.tsx";
import type { SeenCard } from "../protocol.ts";
import { cardKind, isMonster, type CardIndex } from "./text.ts";
import { counterColor, counterLabel } from "./counters.ts";

export interface CardViewProps {
  card: SeenCard;
  cards: CardIndex;
  /** Afficher la face même si le code est connu mais la carte est verso (nos cartes posées). */
  className?: string;
  onClick?: () => void;
  onHover?: (code: number | null) => void;
}

export function CardView({ card, cards, className = "", onClick, onHover }: CardViewProps) {
  const meta = card.code ? cards.get(card.code) : undefined;
  const pictures = usePictures();
  const [broken, setBroken] = useState(false);
  const faceDown = (card.position & OcgPosition.FACEDOWN) !== 0;
  const defense = (card.position & OcgPosition.DEFENSE) !== 0;
  const classes = ["card", defense ? "card--def" : "", className];

  if (!meta) {
    return <div className={[...classes, "card--back"].join(" ")} onClick={onClick} />;
  }

  // Nos cartes posées : on voit le dos comme l'adversaire, mais le survol montre la fiche.
  if (faceDown) {
    return (
      <div className={[...classes, "card--back", "card--mine"].join(" ")} onClick={onClick}
        data-code={card.code} onMouseEnter={() => onHover?.(card.code)} onMouseLeave={() => onHover?.(null)}
        title={`Posée : ${meta.name}`} />
    );
  }

  const kind = cardKind(meta.type);
  const monster = isMonster(meta.type);
  // Stats courantes (moteur) si la carte est sur le terrain/en main, sinon celles de la base.
  const atk = (card.attack || card.defense || card.level ? card.attack : meta.attack) | 0;
  const def = (card.attack || card.defense || card.level ? card.defense : meta.defense) | 0;
  const level = card.level || meta.level;
  // ATK/DEF « ? » (Dieux Égyptiens…) : -2, que le moteur envoie en entier non signé (d'où les « | 0 »).
  const stat = (v: number) => (v < 0 ? "?" : v);

  const statsBar = monster && (
    <div className="card__stats">
      <span className={atk > (meta.attack | 0) ? "up" : atk < (meta.attack | 0) ? "down" : ""}>{stat(atk)}</span>
      <span className="sep">/</span>
      <span className={def > (meta.defense | 0) ? "up" : def < (meta.defense | 0) ? "down" : ""}>{stat(def)}</span>
    </div>
  );
  const materials = card.materials ?? [];
  const counters = card.counters ?? [];
  const badges = (materials.length > 0 || counters.length > 0) && (
    <div className="card__badges">
      {materials.length > 0 && (
        <span className="card__badge card__badge--xyz"
          title={`Matériels Xyz : ${materials.map((m) => cards.get(m)?.name ?? "?").join(", ")}`}>
          ◈{materials.length}
        </span>
      )}
      {counters.map((c) => (
        <span key={c.type} className="card__badge card__badge--counter" title={counterLabel(c)}>
          <i style={{ background: `#${counterColor(c.type).toString(16).padStart(6, "0")}` }} />{c.count}
        </span>
      ))}
    </div>
  );

  if (pictures && !broken && !missingPictures.has(card.code)) {
    return (
      <div
        className={[...classes, "card--pic", `card--${kind}`, faceDown ? "card--set" : ""].join(" ")}
        onClick={onClick}
        data-code={card.code} onMouseEnter={() => onHover?.(card.code)}
        onMouseLeave={() => onHover?.(null)}
        title={meta.name}
      >
        <Pic src={pictureUrl(card.code)} loading="lazy" draggable={false}
          onError={() => { missingPictures.add(card.code); setBroken(true); }} />
        {statsBar}
        {badges}
      </div>
    );
  }

  return (
    <div
      className={[...classes, `card--${kind}`, faceDown ? "card--set" : ""].join(" ")}
      onClick={onClick}
      data-code={card.code} onMouseEnter={() => onHover?.(card.code)}
      onMouseLeave={() => onHover?.(null)}
      title={meta.name}
    >
      <div className="card__name">{meta.name}</div>
      <div className="card__art">
        {monster ? <span className="card__level">{"★".repeat(Math.min(level, 12))}</span>
          : <span className="card__icon">{kind === "spell" ? "MAGIE" : "PIÈGE"}</span>}
      </div>
      {statsBar}
      {badges}
    </div>
  );
}
