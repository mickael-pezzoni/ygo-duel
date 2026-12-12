/** Ligne « Compteur Magie ×2 » sous la fiche d'une carte (survol à la souris, fiche ouverte au doigt). */
import { counterColor, counterLabel } from "./counters.ts";

export function CounterLine({ counters }: { counters: { type: number; count: number }[] | null | undefined }) {
  if (!counters?.length) return null;
  return (
    <div className="hovercard__counters">
      {counters.map((c) => (
        <span key={c.type}><i style={{ background: `#${counterColor(c.type).toString(16).padStart(6, "0")}` }} />{counterLabel(c)}</span>
      ))}
    </div>
  );
}
