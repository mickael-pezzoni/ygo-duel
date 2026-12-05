/**
 * Fenêtre « liens » ouverte depuis le menu du clic droit :
 *  - sur une carte : les monstres de votre Extra Deck qui la nomment ou peuvent l'utiliser ;
 *  - sur un monstre de l'Extra Deck : ses matériaux et ce que vous avez déjà pour l'invoquer.
 */
import { X } from "lucide-react";
import { useEffect } from "react";
import type { BoardState, CardMeta, SeenCard } from "../protocol.ts";
import { CardView } from "./CardView.tsx";
import { isExtraType, linkBetween, linkedExtra, materialsLine } from "./links.ts";
import type { CardIndex } from "./text.ts";

export interface Owned { card: CardMeta; where: string }

/** Vos cartes visibles (main, terrain, cimetière, bannies), avec leur zone. */
export function ownedCards(board: BoardState, cards: CardIndex): Owned[] {
  const side = board.players[board.me];
  const out: Owned[] = [];
  const add = (list: (SeenCard | null)[], where: string) => {
    for (const c of list) { const m = c?.code ? cards.get(c.code) : undefined; if (m) out.push({ card: m, where }); }
  };
  add(side.hand, "main");
  add(side.mzone, "terrain");
  add(side.szone, "terrain");
  add(side.grave, "cimetière");
  add(side.banished, "bannie");
  return out;
}

/** Monstres de votre Extra Deck (métadonnées connues). */
export function myExtra(board: BoardState, cards: CardIndex): CardMeta[] {
  return board.players[board.me].extra.map((c) => cards.get(c.code)).filter((m): m is CardMeta => !!m);
}

const tile = (m: CardMeta) => ({ code: m.code, position: 1, attack: m.attack, defense: m.defense, level: m.level & 0xff });

function OwnedList({ extra, owned, cards, onHover }: { extra: CardMeta; owned: Owned[]; cards: CardIndex; onHover(code: number | null): void }) {
  const mine = owned.map((o) => ({ ...o, link: linkBetween(o.card, extra) })).filter((o) => o.link);
  if (mine.length === 0) return <div className="links__none">Aucune carte utilisable en main, sur le terrain ou au cimetière pour l'instant.</div>;
  return (
    <div className="links__owned">
      {mine.map((o, i) => (
        <div key={i} className={`links__mat ${o.link!.strong ? "is-strong" : ""}`}>
          <CardView card={tile(o.card)} cards={cards} onHover={onHover} />
          <span><b>{o.card.name}</b><small>{o.where} · {o.link!.reason}</small></span>
        </div>
      ))}
    </div>
  );
}

export function LinkModal({ code, board, cards, onClose, onHover }: {
  code: number; board: BoardState; cards: CardIndex; onClose(): void; onHover(code: number | null): void;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const card = cards.get(code);
  if (!card) return null;
  const owned = ownedCards(board, cards);
  const extraMode = isExtraType(card.type);
  const linked = extraMode ? [] : linkedExtra(card, myExtra(board, cards));
  return (
    <div className="overlay overlay--top" onClick={onClose}>
      <div className="overlay__box overlay__box--wide links" onClick={(e) => e.stopPropagation()}>
        <div className="links__head">
          <CardView card={tile(card)} cards={cards} onHover={onHover} />
          <div>
            <h2>{card.name}</h2>
            <p className="links__sub">{extraMode ? "Matériaux, et ce que vous avez déjà" : "Monstres liés dans votre Extra Deck"}</p>
          </div>
          <button className="links__close" onClick={onClose} title="Fermer (Échap)"><X size={18} aria-hidden /></button>
        </div>
        <div className="links__body">
          {extraMode && (
            <>
              <div className="links__materials">{materialsLine(card) || "Matériaux non précisés dans le texte."}</div>
              <OwnedList extra={card} owned={owned} cards={cards} onHover={onHover} />
            </>
          )}
          {!extraMode && linked.length === 0 && <div className="links__none">Aucun monstre de votre Extra Deck ne nomme cette carte ni ne peut l'utiliser.</div>}
          {!extraMode && linked.map(({ card: e, link }) => (
            <div key={e.code} className={`links__row ${link.strong ? "is-strong" : ""}`}>
              <CardView card={tile(e)} cards={cards} onHover={onHover} />
              <div className="links__info">
                <div className="links__name">{e.name}</div>
                <div className="links__reason">{link.reason}</div>
                <div className="links__materials">{materialsLine(e)}</div>
                <div className="links__have">Vous avez :</div>
                <OwnedList extra={e} owned={owned} cards={cards} onHover={onHover} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
