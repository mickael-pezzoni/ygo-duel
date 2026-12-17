/** Accueil : reprendre vite un duel contre l'IA, aller en ligne, retrouver ses decks. */
import { ArrowRight, Globe, GraduationCap, Layers, RotateCcw, Swords, Users } from "lucide-react";
import { useEffect, useState, type CSSProperties, type ReactNode, useRef } from "react";
import { LESSONS } from "../../tutorial/lessons.ts";
import { lessonsDone } from "./Tutorial.tsx";
import type { DeckInfo, StartOptions } from "../protocol.ts";
import { formatInfo } from "../formats.ts";
import { api } from "../online/net.ts";
import { ICON } from "./icons.tsx";
import { useAccount } from "./account.ts";
import { AccountPill } from "./AccountPanel.tsx";
import { setupPrefs, startOptions, useSetupDecks } from "./App.tsx";
import { usePlayerName } from "./Online.tsx";
import type { Route } from "./router.ts";

export function Home({ examples, playing, invites, onStart, onSetup, navigate, footer }: {
  examples: DeckInfo[];
  /** Duel en cours : contre l'IA (le bouton principal y ramène) ou en ligne (pas de « Rejouer », qui l'arrêterait). */
  playing: "ai" | "online" | null;
  /** Invitations à des parties et demandes d'amis en attente (pastille de l'onglet « En ligne »). */
  invites: number;
  onStart(options: Omit<StartOptions, "seed" | "aiDelay">): void;
  /** Écran de choix des decks (en quittant l'écran de fin d'un duel terminé). */
  onSetup(): void;
  navigate(r: Route): void;
  footer?: ReactNode;
}) {
  const account = useAccount();
  const { name } = usePlayerName();
  const duelInProgress = playing === "ai";
  const { builtIn, custom, all, aiDeckFor } = useSetupDecks(examples);
  const prefs = setupPrefs(all, builtIn, custom, aiDeckFor);
  const mine = all.find((d) => d.id === prefs.myDeck);
  const opp = all.find((d) => d.id === prefs.oppDeck);
  // « Rejouer » : seulement un duel déjà choisi (pas les decks proposés par défaut), et jamais pendant un duel.
  const canReplay = prefs.saved && !!mine && !!opp && playing === null;

  // Parties publiques : un coup d'œil, sans rafraîchir en continu (le hall s'en charge).
  const [publicCount, setPublicCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    api.list().then((list) => { if (live) setPublicCount(list.length); }, () => { if (live) setPublicCount(null); });
    return () => { live = false; };
  }, []);

  const myDecks = account.decks;
  const lastDeck = myDecks.at(-1);

  return (
    <div className="home">
      <section className="home__hero">
        <div className="home__intro">
          <p className="home__eyebrow">{name ? `Bon retour, ${name}` : "Bienvenue, duelliste"}</p>
          <h2 className="home__title">Prêt pour le prochain duel&#160;?</h2>
          <p className="home__lead">Choisissez vos decks pour affronter l'IA, ou défiez un ami en ligne.</p>
          <div className="home__cta">
            {duelInProgress ? (
              <button className="hbtn hbtn--gold" onClick={() => navigate({ page: "duel" })}><Swords {...ICON} />Reprendre le duel en cours</button>
            ) : (
              <button className="hbtn hbtn--gold" onClick={onSetup}><Swords {...ICON} />Duel contre l'IA</button>
            )}
            <button className="hbtn" onClick={() => navigate({ page: "online" })}><Globe {...ICON} />Jouer en ligne</button>
          </div>
          {canReplay && (
            <p className="home__deckline">
              <button className="linkbtn home__replay" onClick={() => onStart(startOptions(all, prefs))}><RotateCcw size={13} aria-hidden />Rejouer</button>
              {" "}<b>{mine.name}</b> contre <b>{opp.name}</b>
            </p>
          )}
          <AccountPill />
        </div>
        <div className="home__fan" aria-hidden="true">
          <HomeEmblem />
        </div>
      </section>

      <section className="home__tiles">
        {(() => {
          const ready = LESSONS.filter((l) => !l.soon);
          const done = ready.filter((l) => lessonsDone().has(l.id)).length;
          return (
            <button className="htile" onClick={() => navigate({ page: "tutorial" })}>
              <span className="htile__label"><GraduationCap size={14} aria-hidden />Tutoriel</span>
              <b className="htile__big">{done === 0 ? "Apprendre à jouer" : `${done} / ${ready.length} leçons`}</b>
              <span className="htile__text">Des mini-duels guidés, des bases aux types de cartes.</span>
              <span className="htile__go">{done === 0 ? "Commencer" : "Continuer"}<ArrowRight size={14} aria-hidden /></span>
            </button>
          );
        })()}
        <button className="htile" onClick={() => navigate({ page: "decks", deckId: null })}>
          <span className="htile__label"><Layers size={14} aria-hidden />Mes decks</span>
          <b className="htile__big">{myDecks.length === 0 ? "Aucun deck" : myDecks.length === 1 ? "1 deck" : `${myDecks.length} decks`}</b>
          <span className="htile__text">
            {lastDeck ? <>Dernier : {lastDeck.name} · {lastDeck.main.length} cartes · {formatInfo(lastDeck.format).label}</> : "Créez le vôtre ou importez un .ydk."}
          </span>
          <span className="htile__go">{myDecks.length ? "Ouvrir l'atelier" : "Créer un deck"}<ArrowRight size={14} aria-hidden /></span>
        </button>
        <button className="htile" onClick={() => navigate({ page: "online" })}>
          <span className="htile__label"><Globe size={14} aria-hidden />Parties publiques</span>
          <b className="htile__big">
            {publicCount === null ? "En ligne" : publicCount === 0 ? "Aucune partie" : publicCount === 1 ? "1 joueur attend" : `${publicCount} joueurs attendent`}
          </b>
          <span className="htile__text">{publicCount ? "Rejoignez une partie ouverte." : "Créez une partie, d'autres pourront la rejoindre."}</span>
          <span className="htile__go">Voir les parties<ArrowRight size={14} aria-hidden /></span>
        </button>
        <button className="htile" onClick={() => navigate({ page: "online" })}>
          <span className="htile__label"><Users size={14} aria-hidden />Amis</span>
          <b className="htile__big">
            {account.status !== "user" ? "Avec un compte" : invites === 0 ? "Rien en attente" : `${invites} en attente`}
          </b>
          <span className="htile__text">{account.status !== "user" ? "Ajoutez des amis et invitez-les en un clic." : invites ? "Invitations à jouer et demandes d'amis." : "Invitez vos amis dans une partie."}</span>
          <span className="htile__go">{invites ? "Répondre" : "Voir mes amis"}<ArrowRight size={14} aria-hidden /></span>
        </button>
      </section>

      <footer className="home__foot">
        {footer}
        <span title="Projet de fan gratuit et non officiel, sans lien avec Konami. Yu-Gi-Oh!, les textes et les illustrations des cartes appartiennent à leurs ayants droit.">
          Projet de fan non officiel, sans lien avec Konami
        </span>
      </footer>
    </div>
  );
}

/**
 * Emblème de l'accueil en 3D : légèrement incliné au repos, il suit la souris (inclinaison et reflet).
 * Seule la transformation change (pas de filtre redessiné), pour rester fluide. Immobile si l'utilisateur réduit les animations.
 */
function HomeEmblem() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const hero = el?.closest(".home__hero") as HTMLElement | null;
    if (!el || !hero || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = el.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 1.2)));
      const y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height * 1.2)));
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty("--ry", `${x * 18}deg`);
        el.style.setProperty("--rx", `${-y * 14}deg`);
        el.style.setProperty("--gx", `${50 + x * 40}%`);
        el.style.setProperty("--gy", `${50 + y * 40}%`);
        el.classList.add("is-tracking");
      });
    };
    const leave = () => {
      cancelAnimationFrame(raf);
      for (const p of ["--ry", "--rx", "--gx", "--gy"]) el.style.removeProperty(p);
      el.classList.remove("is-tracking");
    };
    hero.addEventListener("pointermove", move);
    hero.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(raf); hero.removeEventListener("pointermove", move); hero.removeEventListener("pointerleave", leave); };
  }, []);
  return (
    <div className="emblem3d" ref={ref} aria-hidden="true">
      <div className="emblem3d__tilt">
        {[3, 2, 1].map((i) => <img key={i} className="home__emblem emblem3d__depth" style={{ "--z": i } as CSSProperties} src="/brand/emblem.webp" alt="" />)}
        <img className="home__emblem" src="/brand/emblem.webp" alt="" />
        <span className="emblem3d__glare" />
      </div>
    </div>
  );
}
