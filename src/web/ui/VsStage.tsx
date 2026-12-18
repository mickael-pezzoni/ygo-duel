/**
 * Face-à-face plein écran (même mise en scène que les duels cultes des Légendes) :
 * l'illustration de la carte phare de chaque deck en fond, de part et d'autre d'un éclair doré,
 * le nom des deux camps en grand avec le VS au milieu, et les réglages du duel en bas.
 * Sert à l'écran « Contre l'IA » et à la salle d'attente d'une partie en ligne.
 */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import type { DeckInfo } from "../protocol.ts";
import { formatInfo } from "../formats.ts";
import { signatureCards, useSwipe } from "./App.tsx";
import { pictureUrl, usePictures } from "./pictures.ts";

export interface StageSide {
  /** Petite étiquette au-dessus du nom (« Vous », « L'IA », pseudo…). */
  label: ReactNode;
  deck: DeckInfo | undefined;
  /** Texte à la place du nom de deck quand il n'y en a pas encore. */
  placeholder?: string;
  /** Pour changer de deck (flèches, liste) ; absent : le deck est affiché seulement. */
  pick?: { all: DeckInfo[]; options: ReactNode; onChange(id: string): void };
  /** Sous le nom (avertissement, état « prêt »…). */
  extra?: ReactNode;
}

export function VsStage({ me, opp, top, children }: { me: StageSide; opp: StageSide; top?: ReactNode; children: ReactNode }) {
  const pictures = usePictures();
  const art = (deck: DeckInfo | undefined) => {
    const code = signatureCards(deck, 1)[0];
    return pictures && code !== undefined ? `url("${pictureUrl(code, "cropped")}")` : "none";
  };
  return (
    <div className="vstage">
      <div key={`l-${me.deck?.id}`} className="vstage__art vstage__art--me" style={{ "--art": art(me.deck) } as CSSProperties} />
      <div key={`r-${opp.deck?.id}`} className="vstage__art vstage__art--opp" style={{ "--art": art(opp.deck) } as CSSProperties} />
      <div className="vstage__bolt" />
      {top}
      <span className="vstage__vs">VS</span>
      {/* En bas : le choix de chaque deck dans sa colonne, les réglages du duel au milieu. */}
      <div className="vstage__bottom">
        <StageName side="me" {...me} />
        <div className="vstage__info">{children}</div>
        <StageName side="opp" {...opp} />
      </div>
    </div>
  );
}

function StageName({ side, label, deck, placeholder, pick, extra }: StageSide & { side: "me" | "opp" }) {
  const [dir, setDir] = useState<1 | -1 | 0>(0);
  const step = pick && pick.all.length > 1 ? (k: 1 | -1) => {
    const i = pick.all.findIndex((d) => d.id === deck?.id);
    setDir(k);
    pick.onChange(pick.all[(i + k + pick.all.length) % pick.all.length]!.id);
  } : null;
  // Glisser le nom vers la gauche ou la droite (au doigt) change aussi de deck.
  const swipe = useSwipe(step);
  const n = deck?.main.length ?? 0;
  return (
    <div className={`vstage__side vstage__side--${side}`}>
      <small className="vstage__who">{label}</small>
      <div className="vstage__pick" {...swipe.handlers} style={swipe.style}>
        {step && <button className="vstage__arrow" onClick={() => step(-1)} aria-label="Deck précédent"><ChevronLeft size={26} aria-hidden /></button>}
        <div className={`vstage__name ${pick ? "is-pick" : ""}`}>
          <span key={deck?.id} className={dir ? `vstage__enter vstage__enter--${dir > 0 ? "next" : "prev"}` : undefined} title={deck?.name}>
            {deck?.name ?? placeholder ?? "—"}
          </span>
          {pick && <select value={deck?.id} onChange={(e) => pick.onChange(e.target.value)} aria-label={typeof label === "string" ? label : "Deck"}>{pick.options}</select>}
        </div>
        {step && <button className="vstage__arrow" onClick={() => step(1)} aria-label="Deck suivant"><ChevronRight size={26} aria-hidden /></button>}
      </div>
      {/* Ligne toujours réservée : le bloc garde sa hauteur d'un deck à l'autre. */}
      <div className="vstage__counts" title={deck ? `${n} cartes · Extra ${deck.extra.length}` : undefined}>
        {deck && <span>{n} cartes{deck.extra.length ? ` · Extra ${deck.extra.length}` : ""}</span>}
        {deck && (n < 40 || n > 60) && <span className="warn" title="Un deck fait 40 à 60 cartes">40 à 60 attendues</span>}
        {deck?.format && <span className={`fmt fmt--${deck.format}`}>{formatInfo(deck.format).short}</span>}
      </div>
      {extra}
    </div>
  );
}
