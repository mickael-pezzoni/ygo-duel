/** Pile ou face du début de duel : la pièce est lancée, retombe du côté de celui qui commence. */
import { useEffect, useState } from "react";
import { sfx } from "./sounds.ts";
import { quality } from "../pixi/quality.ts";

const FLIP_MS = 1900;
const SHOW_MS = 1300;

export function CoinToss({ meFirst, oppName, onDone }: { meFirst: boolean; oppName: string; onDone(): void }) {
  // Qualité Essentiel : pas de lancer, la pièce est déjà retombée.
  const [flip] = useState(() => (quality().still ? 0 : FLIP_MS));
  const [landed, setLanded] = useState(flip === 0);
  useEffect(() => {
    if (flip) sfx("chance");
    const a = setTimeout(() => { setLanded(true); sfx("place"); }, flip);
    const b = setTimeout(onDone, flip + SHOW_MS);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="cointoss" onClick={onDone} title="Cliquer pour passer">
      <p className="cointoss__rule">Face : vous · Pile : {oppName}</p>
      <div className="cointoss__stage">
        <div className={`cointoss__coin ${meFirst ? "cointoss__coin--face" : "cointoss__coin--pile"}`}
          style={{ animationDuration: `${flip || 1}ms` }}>
          <div className="cointoss__side cointoss__side--face"><span>Face</span><b>Vous</b></div>
          <div className="cointoss__side cointoss__side--pile"><span>Pile</span><b>{oppName}</b></div>
        </div>
        <div className="cointoss__shadow" style={{ animationDuration: `${flip || 1}ms` }} />
      </div>
      <h2 className={`cointoss__result ${landed ? "cointoss__result--shown" : ""}`}>
        {meFirst ? "Face ! Vous commencez" : `Pile ! ${oppName} commence`}
      </h2>
    </div>
  );
}
