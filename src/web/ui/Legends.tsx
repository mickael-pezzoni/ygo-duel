/**
 * Légendes : les duellistes de l'animé, par série.
 *   /legendes          les séries en grandes affiches (celle survolée s'ouvre)
 *   /legendes/<série>  un duelliste en grand (illustration de sa carte phare), les autres en petites cartes
 * « Jouer avec » / « L'affronter » mènent à l'écran « Contre l'IA » avec les deux decks déjà choisis.
 * Onglet « Duels cultes » : un face-à-face par duel célèbre de la série, les deux decks l'un contre l'autre.
 */
import { OcgType } from "@n1xx1/ocgcore-wasm";
import { ArrowLeft, ArrowLeftRight, Check, ChevronLeft, ChevronRight, Download, Eye, Swords, X } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { DeckInfo } from "../protocol.ts";
import { LEGEND_DUELS, SERIES, duelDeck, duelistById, seriesById, type Duelist, type LegendDuel, type Series } from "../legends.ts";
import { saveMyDecks, useAccount } from "./account.ts";
import { CardSheet } from "./CardSheet.tsx";
import { ICON } from "./icons.tsx";
import type { CardIndex } from "./text.ts";
import { Pic } from "./Pic.tsx";
import { pictureUrl, usePictures } from "./pictures.ts";
import type { Route } from "./router.ts";

interface Actions {
  navigate(r: Route): void;
  /** Duel contre l'IA avec ces deux decks (le vôtre, celui de l'IA). */
  onChoose(myDeck: string, oppDeck: string): void;
  /** Duel direct entre deux duellistes (vous jouez le premier). */
  onLegendDuel(myDeck: DeckInfo, oppDeck: DeckInfo): void;
  /** Cartes détaillées connues (types, textes) et demande de celles qui manquent. */
  cards: CardIndex;
  requestCards(codes: number[]): void;
}

export function LegendsPage({ series, ...actions }: Actions & { series: string | null }) {
  const current = seriesById(series);
  if (current && current.duelists.length > 0) return <SeriesScreen series={current} {...actions} />;
  const { navigate } = actions;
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
                <small>{s.year} · {open ? `${s.duelists.length} duelliste${s.duelists.length > 1 ? "s" : ""}` : "bientôt"}</small>
                {open && <span className="lposter__more"><span className="lposter__blurb">{s.blurb}</span><span className="hbtn hbtn--gold">Entrer</span></span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SeriesScreen({ series, navigate, onChoose, onLegendDuel, cards, requestCards }: Actions & { series: Series }) {
  const [viewing, setViewing] = useState<Duelist | null>(null);
  const art = useArt();
  const pictures = usePictures();
  const duels = LEGEND_DUELS.filter((d) => d.series === series.id);
  const [tab, setTab] = useState<"duelists" | "duels">("duelists");
  const [pickedId, setPicked] = useState(series.duelists[0]!.id);
  /** Époque choisie du duelliste affiché (revient à la première quand on change de duelliste). */
  const [eraIdx, setEra] = useState(0);
  const switcher = duels.length > 0 && (
    <div className="lseries__tabs" role="tablist">
      <button role="tab" aria-selected={tab === "duelists"} className={tab === "duelists" ? "is-on" : ""} onClick={() => setTab("duelists")}>Duellistes</button>
      <button role="tab" aria-selected={tab === "duels"} className={tab === "duels" ? "is-on" : ""} onClick={() => setTab("duels")}>Duels cultes</button>
    </div>
  );
  const back = <button className="lseries__back" onClick={() => navigate({ page: "legends", series: null })}><ArrowLeft {...ICON} />Séries</button>;
  if (tab === "duels") return <DuelsScreen series={series} duels={duels} top={<div className="lseries__top">{back}{switcher}</div>} onLegendDuel={onLegendDuel} />;
  const picked = series.duelists.find((d) => d.id === pickedId) ?? series.duelists[0]!;
  const era = picked.eras[eraIdx] ?? picked.eras[0]!;
  // Le duelliste tel qu'il est à l'époque choisie : son deck et sa source.
  const who: Duelist = { ...picked, deck: era.deck, source: era.source };
  const rival = (d: Duelist) => duelistById(d.rival) ?? series.duelists.find((x) => x.id !== d.id) ?? d;
  return (
    <div className="lseries" style={{ "--c": series.color } as CSSProperties}>
      <div key={who.id} className="lseries__art" style={{ "--art": art(who.ace) } as CSSProperties} />
      <div className="lseries__top">{back}{switcher}</div>
      <div className="lseries__hero">
        <p className="home__eyebrow">{series.name}</p>
        <h2 className="lseries__name">{who.name}</h2>
        <p className="lseries__blurb">{who.blurb}</p>
        {picked.eras.length > 1 && (
          <div className="lera" role="radiogroup" aria-label="Époque">
            {picked.eras.map((e, k) => (
              <button key={e.label} role="radio" aria-checked={e === era} className={e === era ? "is-on" : ""} onClick={() => setEra(k)}>{e.label}</button>
            ))}
          </div>
        )}
        <p className="lseries__src">Deck de l'animé · {who.source} · {who.deck.main.length + who.deck.extra.length} cartes</p>
        <div className="lseries__cta">
          <button className="hbtn hbtn--gold" title={`Vous jouez ${who.name}, l'IA joue ${rival(who).name}`}
            onClick={() => onChoose(who.deck.id, rival(who).deck.id)}><Swords {...ICON} />Jouer avec</button>
          <button className="hbtn" title={`L'IA joue ${who.name}, vous jouez ${rival(who).name}`}
            onClick={() => onChoose(rival(who).deck.id, who.deck.id)}>L'affronter</button>
          <button className="hbtn" title="Voir les cartes du deck" onClick={() => setViewing(who)}><Eye {...ICON} />Voir le deck</button>
          <ImportButton who={who} navigate={navigate} />
        </div>
      </div>
      <div className="lroster" role="list">
        {series.duelists.map((d) => (
          <button key={d.id} role="listitem" className={`lroster__who ${d.id === who.id ? "is-on" : ""}`} onClick={() => { setPicked(d.id); setEra(0); }} title={d.name}>
            <span className="lroster__card">{pictures ? <Pic src={pictureUrl(d.ace, "small")} alt="" /> : <span className="lroster__back" />}</span>
            <small>{d.short}</small>
          </button>
        ))}
      </div>
      {viewing && <DeckViewer who={viewing} cards={cards} requestCards={requestCards} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** Cartes du deck d'un duelliste, en lecture seule : la liste à gauche, la fiche de la carte survolée à droite. */
function DeckViewer({ who, cards, requestCards, onClose }: { who: Duelist; cards: CardIndex; requestCards(codes: number[]): void; onClose(): void }) {
  const pictures = usePictures();
  const [shown, setShown] = useState<number>(who.ace);
  const all = useMemo(() => [...new Set([...who.deck.main, ...who.deck.extra])], [who]);
  useEffect(() => { const miss = all.filter((c) => !cards.get(c)?.desc); if (miss.length) requestCards(miss); }, [all]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const group = (codes: number[]) => {
    const counts = new Map<number, number>();
    for (const c of codes) counts.set(c, (counts.get(c) ?? 0) + 1);
    const level = (c: number) => (cards.get(c)?.level ?? 0) & 0xff;
    return [...counts].sort(([a], [b]) => level(b) - level(a) || (cards.get(a)?.name ?? "").localeCompare(cards.get(b)?.name ?? ""));
  };
  const of = (mask: number) => who.deck.main.filter((c) => (cards.get(c)?.type ?? 0) & mask);
  const known = who.deck.main.every((c) => cards.has(c));
  const sections: [string, number[]][] = known
    ? [["Monstres", of(OcgType.MONSTER)], ["Magies", of(OcgType.SPELL)], ["Pièges", of(OcgType.TRAP)], ["Extra Deck", who.deck.extra]]
    : [["Main Deck", who.deck.main], ["Extra Deck", who.deck.extra]];
  return (
    <div className="overlay ldeck" onClick={onClose}>
      <div className="ldeck__box" onClick={(e) => e.stopPropagation()}>
        <header className="ldeck__head">
          <div><p className="home__eyebrow">{who.name}</p><h2>{who.deck.name.replace(/^[^·]*·\s*/, "")}</h2></div>
          <span className="ldeck__count">{who.deck.main.length} cartes{who.deck.extra.length > 0 && ` · Extra ${who.deck.extra.length}`}</span>
          <button className="ldeck__close" onClick={onClose} aria-label="Fermer"><X size={22} /></button>
        </header>
        <div className="ldeck__body">
          <div className="ldeck__list">
            {sections.filter(([, codes]) => codes.length > 0).map(([title, codes]) => (
              <section key={title}>
                <h3>{title} <b>{codes.length}</b></h3>
                <div className="ldeck__grid">
                  {group(codes).map(([code, n]) => (
                    <button key={code} className={`ldeck__card ${code === shown ? "is-on" : ""}`} onMouseEnter={() => setShown(code)} onFocus={() => setShown(code)} onClick={() => setShown(code)}
                      title={cards.get(code)?.name}>
                      {pictures ? <Pic src={pictureUrl(code, "small")} alt={cards.get(code)?.name ?? ""} /> : <span className="ldeck__name">{cards.get(code)?.name ?? code}</span>}
                      {n > 1 && <span className="ldeck__n">×{n}</span>}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <aside className="ldeck__sheet"><CardSheet code={shown} cards={cards} /></aside>
        </div>
      </div>
    </div>
  );
}

/** Copie le deck du duelliste dans « Mes decks » (compte si connecté, sinon stockage local). */
function ImportButton({ who, navigate }: { who: Duelist; navigate(r: Route): void }) {
  const { decks } = useAccount();
  const name = who.deck.name;
  const mine = decks.find((d) => d.name === name);
  if (mine) {
    return <button className="hbtn" title="Ce deck est dans Mes decks" onClick={() => navigate({ page: "decks", deckId: mine.id })}><Check {...ICON} />Dans mes decks</button>;
  }
  const add = () => {
    const { main, extra, format, ignoreBanlist } = who.deck;
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    saveMyDecks([...decks, { id, name, main: [...main], extra: [...extra], ...(format ? { format, ignoreBanlist } : {}) }]);
  };
  return <button className="hbtn" title="Ajouter une copie de ce deck à Mes decks, pour la modifier" onClick={add}><Download {...ICON} />Ajouter à mes decks</button>;
}

/** Duels cultes : un face-à-face à la fois (flèches et clavier pour passer au suivant, traits = position). */
function DuelsScreen({ series, duels, top, onLegendDuel }: Pick<Actions, "onLegendDuel"> & { series: Series; duels: LegendDuel[]; top: ReactNode }) {
  const art = useArt();
  const [i, setI] = useState(0);
  /** Côtés inversés : vous jouez le second duelliste. */
  const [swapped, setSwapped] = useState(false);
  const duel = duels[i]!;
  const [meSide, oppSide] = swapped ? (["b", "a"] as const) : (["a", "b"] as const);
  const [me, opp] = [duelistById(duel[meSide])!, duelistById(duel[oppSide])!];
  const step = (k: number) => { setI((v) => (v + k + duels.length) % duels.length); setSwapped(false); };
  // Flèches gauche / droite du clavier : duel précédent / suivant (sauf pendant une saisie).
  useEffect(() => {
    if (duels.length < 2) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.altKey || e.ctrlKey || e.metaKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [duels.length]);
  return (
    <div className="lseries lduel" style={{ "--c": series.color } as CSSProperties}>
      <div key={`l-${duel.id}-${me.id}`} className="lduel__art lduel__art--me" style={{ "--art": art(me.ace) } as CSSProperties} />
      <div key={`r-${duel.id}-${opp.id}`} className="lduel__art lduel__art--opp" style={{ "--art": art(opp.ace) } as CSSProperties} />
      <div className="lduel__bolt" />
      {top}
      <div className="lduel__names">
        <span className="lduel__name lduel__name--me"><small>Vous</small>{me.short}</span>
        <span className="lduel__vs">VS</span>
        <span className="lduel__name lduel__name--opp"><small>L'IA</small>{opp.short}</span>
      </div>
      <div className="lduel__info">
        <p className="home__eyebrow">{duel.arc}</p>
        <h2 className="lduel__title">{duel.title}</h2>
        <div className="lseries__cta">
          <button className="hbtn hbtn--gold" onClick={() => onLegendDuel(duelDeck(duel, meSide), duelDeck(duel, oppSide))}><Swords {...ICON} />Duel !</button>
          <button className="hbtn" title="Changer de côté" onClick={() => setSwapped(!swapped)}><ArrowLeftRight {...ICON} />Jouer {opp.short}</button>
        </div>
      </div>
      {duels.length > 1 && (
        <>
          <button className="lduel__arrow lduel__arrow--prev" onClick={() => step(-1)} aria-label="Duel précédent" title="Duel précédent (←)"><ChevronLeft size={30} /></button>
          <button className="lduel__arrow lduel__arrow--next" onClick={() => step(1)} aria-label="Duel suivant" title="Duel suivant (→)"><ChevronRight size={30} /></button>
          <div className="lduel__pager" aria-label={`Duel ${i + 1} sur ${duels.length}`}>{duels.map((d, k) => <span key={d.id} className={k === i ? "is-on" : ""} />)}</div>
        </>
      )}
    </div>
  );
}
