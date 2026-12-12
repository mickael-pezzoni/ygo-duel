/**
 * Fiche d'une carte en grand, ouverte par appui long (écrans tactiles, voir touch.ts) ; se ferme d'un tapotement.
 */
import { Link2, Pin, PinOff, Puzzle, X } from "lucide-react";
import { useEffect } from "react";
import { CardSheet } from "./CardSheet.tsx";
import { CounterLine } from "./CounterLine.tsx";
import { ICON } from "./icons.tsx";
import type { CardIndex } from "./text.ts";
import { closeZoom, useZoom, type ZoomAction } from "./touch.ts";

const ICONS = { pin: Pin, unpin: PinOff, links: Link2, materials: Puzzle };

export function CardZoom({ cards }: { cards: CardIndex | null }) {
  const zoom = useZoom();
  useEffect(() => {
    if (!zoom) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") closeZoom(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [zoom]);
  if (!zoom || !cards?.has(zoom.code)) return null;
  const run = (a: ZoomAction) => { closeZoom(); a.run(); };
  return (
    <div className="cardzoom" onClick={closeZoom}>
      <div className="cardzoom__box" onClick={(e) => e.stopPropagation()}>
        <button className="cardzoom__close" onClick={closeZoom} aria-label="Fermer"><X size={20} /></button>
        <CardSheet code={zoom.code} cards={cards} />
        <CounterLine counters={zoom.counters} />
        {zoom.actions.length > 0 && (
          <div className="cardzoom__actions">
            {zoom.actions.map((a, i) => {
              const Icon = a.icon ? ICONS[a.icon] : null;
              return <button key={i} className="btn" disabled={a.disabled} onClick={() => run(a)}>{Icon && <Icon {...ICON} />}{a.label}</button>;
            })}
          </div>
        )}
      </div>
    </div>
  );
}
