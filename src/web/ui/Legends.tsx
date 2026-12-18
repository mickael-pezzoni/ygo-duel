/**
 * Légendes : les duellistes de l'animé, par série.
 *   /legendes          les séries en grandes affiches (celle survolée s'ouvre)
 *   /legendes/<série>  un duelliste en grand (illustration de sa carte phare), les autres en losanges
 * « Jouer avec » / « L'affronter » mènent à l'écran « Contre l'IA » avec les deux decks déjà choisis.
 */
import { ArrowLeft, Swords } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { SERIES, seriesById, type Duelist, type Series } from "../legends.ts";
import { ICON } from "./icons.tsx";
import { pictureUrl, usePictures } from "./pictures.ts";
import type { Route } from "./router.ts";

export function LegendsPage({ series, navigate, onChoose }: {
  series: string | null;
  navigate(r: Route): void;
  /** Duel contre l'IA avec ces deux decks (le vôtre, celui de l'IA). */
  onChoose(myDeck: string, oppDeck: string): void;
}) {
  const current = seriesById(series);
  if (current && current.duelists.length > 0) return <SeriesScreen series={current} navigate={navigate} onChoose={onChoose} />;
  return <SeriesPicker navigate={navigate} />;
}

/** Illustration d'une carte en fond (rien si les images sont coupées). */
function useArt() {
  const pictures = usePictures();
  return (code: number) => pictures ? `url("${pictureUrl(code, "cropped")}")` : "none";
}

function SeriesPicker({ navigate }: { navigate(r: Route): void }) {
  const art = useArt();
  return (
    <div className="legends">
      <div className="legends__head">
        <p className="home__eyebrow">Les duellistes de l'animé</p>
        <h2 className="home__title">Légendes</h2>
      </div>
      <div className="lposters">
        {SERIES.map((s) => {
          const open = s.duelists.length > 0;
          return (
            <button key={s.id} className={`lposter ${open ? "" : "is-soon"}`} disabled={!open}
              style={{ "--c": s.color, "--art": art(s.ace) } as CSSProperties}
              onClick={() => navigate({ page: "legends", series: s.id })}>
              <span className="lposter__art" />
              <span className="lposter__text">
                <b>{s.name}</b>
                <small>{s.year} · {open ? `${s.duelists.length} duellistes` : "bientôt"}</small>
                {open && <span className="lposter__more"><span className="lposter__blurb">{s.blurb}</span><span className="hbtn hbtn--gold">Entrer</span></span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SeriesScreen({ series, navigate, onChoose }: { series: Series; navigate(r: Route): void; onChoose(myDeck: string, oppDeck: string): void }) {
  const art = useArt();
  const [pickedId, setPicked] = useState(series.duelists[0]!.id);
  const who = series.duelists.find((d) => d.id === pickedId) ?? series.duelists[0]!;
  const rival = (d: Duelist) => series.duelists.find((x) => x.id === d.rival) ?? series.duelists.find((x) => x.id !== d.id) ?? d;
  return (
    <div className="lseries" style={{ "--c": series.color } as CSSProperties}>
      <div key={who.id} className="lseries__art" style={{ "--art": art(who.ace) } as CSSProperties} />
      <button className="lseries__back" onClick={() => navigate({ page: "legends", series: null })}><ArrowLeft {...ICON} />Séries</button>
      <div className="lseries__hero">
        <p className="home__eyebrow">{series.name}</p>
        <h2 className="lseries__name">{who.name}</h2>
        <p className="lseries__blurb">{who.blurb}</p>
        <p className="lseries__src">Deck officiel · {who.source} · {who.deck.main.length + who.deck.extra.length} cartes</p>
        <div className="lseries__cta">
          <button className="hbtn hbtn--gold" title={`Vous jouez ${who.name}, l'IA joue ${rival(who).name}`}
            onClick={() => onChoose(who.deck.id, rival(who).deck.id)}><Swords {...ICON} />Jouer avec</button>
          <button className="hbtn" title={`L'IA joue ${who.name}, vous jouez ${rival(who).name}`}
            onClick={() => onChoose(rival(who).deck.id, who.deck.id)}>L'affronter</button>
        </div>
      </div>
      <div className="lroster" role="list">
        {series.duelists.map((d) => (
          <button key={d.id} role="listitem" className={`lroster__who ${d.id === who.id ? "is-on" : ""}`} onClick={() => setPicked(d.id)} title={d.name}>
            <span className="lroster__gem"><span style={{ "--art": art(d.ace) } as CSSProperties} /></span>
            <small>{d.short}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
