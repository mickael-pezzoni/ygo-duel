/** Accueil : reprendre vite un duel contre l'IA, aller en ligne, retrouver ses decks. */
import { ArrowRight, Globe, Layers, Swords, Users } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { DeckInfo, StartOptions } from "../protocol.ts";
import { formatInfo } from "../formats.ts";
import { api } from "../online/net.ts";
import { ICON } from "./icons.tsx";
import { useAccount } from "./account.ts";
import { AccountPill } from "./AccountPanel.tsx";
import { DeckFan, setupPrefs, startOptions, useSetupDecks } from "./App.tsx";
import { useInviteCount, usePlayerName } from "./Online.tsx";
import type { Route } from "./router.ts";

export function Home({ examples, duelInProgress, onStart, navigate, footer }: {
  examples: DeckInfo[];
  /** Un duel contre l'IA est en cours : le bouton principal y ramène. */
  duelInProgress: boolean;
  onStart(options: Omit<StartOptions, "seed" | "aiDelay">): void;
  navigate(r: Route): void;
  footer?: ReactNode;
}) {
  const account = useAccount();
  const { name } = usePlayerName();
  const invites = useInviteCount();
  const { builtIn, custom, all, aiDeckFor } = useSetupDecks(examples);
  const prefs = setupPrefs(all, builtIn, custom, aiDeckFor);
  const mine = all.find((d) => d.id === prefs.myDeck);
  const opp = all.find((d) => d.id === prefs.oppDeck);
  const ready = !!mine && !!opp;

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
          <p className="home__lead">Lancez un duel contre l'IA en un clic, ou défiez un ami en ligne.</p>
          <div className="home__cta">
            {duelInProgress ? (
              <button className="hbtn hbtn--gold" onClick={() => navigate({ page: "duel" })}><Swords {...ICON} />Reprendre le duel en cours</button>
            ) : (
              <button className="hbtn hbtn--gold" disabled={!ready} onClick={() => onStart(startOptions(all, prefs))}><Swords {...ICON} />Duel rapide contre l'IA</button>
            )}
            <button className="hbtn" onClick={() => navigate({ page: "online" })}><Globe {...ICON} />Jouer en ligne</button>
          </div>
          {ready && !duelInProgress && (
            <p className="home__deckline">
              <b>{mine.name}</b> contre <b>{opp.name}</b> · {prefs.ai === "heuristic" ? "Stratège" : "Débutant"}
              <span className="setup__dot">·</span>
              <button className="linkbtn" onClick={() => navigate({ page: "setup" })}>changer</button>
            </p>
          )}
          <AccountPill />
        </div>
        <div className="home__fan" aria-hidden="true">
          <DeckFan deck={mine} />
        </div>
      </section>

      <section className="home__tiles">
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
            {account.status !== "user" ? "Avec un compte" : invites === 0 ? "Pas d'invitation" : invites === 1 ? "1 invitation" : `${invites} invitations`}
          </b>
          <span className="htile__text">{account.status !== "user" ? "Ajoutez des amis et invitez-les en un clic." : "Invitez vos amis dans une partie."}</span>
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
