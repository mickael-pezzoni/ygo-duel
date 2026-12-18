/** Application : écran de préparation, puis duel (plateau + panneau latéral). */
import { ArrowRight, ChevronLeft, Crown, History as HistoryIcon, House, ChevronRight, Eye, Flag, Gauge, Globe, GraduationCap, Grid3x3, Image, ImageOff, Layers, Link2, LogOut, MessageCircle, Pin, PinOff, Puzzle, RotateCcw, SlidersHorizontal, Swords, TriangleAlert, Volume2, VolumeX, WifiOff, Bell, BellOff, Palette, MonitorCog, X } from "lucide-react";
import { ActionLabel, ICON } from "./icons.tsx";
import { OcgLocation, OcgMessageType, OcgPhase, OcgPosition, OcgResponseType, SelectBattleCMDAction, SelectIdleCMDAction, type SelectFieldPlace } from "@n1xx1/ocgcore-wasm";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { DuelResponse } from "../../engine/DuelEngine.ts";
import { lessonById, type Lesson, type LessonStep } from "../../tutorial/lessons.ts";
import { coach, isCommand } from "../../tutorial/coach.ts";
import { ChapterMap, CoachBubble, LessonDone } from "./Coach.tsx";
import { TutorialPage, chapterKey, chapters, markLessonDone, nextLesson } from "./Tutorial.tsx";
import guideReplay from "../../tutorial/guide-replay.json" with { type: "json" };
import type { PlayerKind } from "../../players/createPlayer.ts";
import type { BoardState, DeckInfo, LogEntry, SeenCard, StartOptions } from "../protocol.ts";
import { LogPanel, type LogPick } from "./LogPanel.tsx";
import type { PileKind } from "./Board.tsx";
import { PixiBoard } from "../pixi/PixiBoard.tsx";
import { matTheme, setMatTheme, THEMES } from "../pixi/themes.ts";
import { quality, QUALITIES, setQuality } from "../pixi/quality.ts";
import { CardView } from "./CardView.tsx";
import { commandActions, onBoard, refKey, selectableCards, selectablePlaces, selectionState, type Action, type CardRef } from "./interaction.ts";
import { PromptPanel } from "./PromptPanel.tsx";
import { PickModal } from "./PickModal.tsx";
import { CardSheet } from "./CardSheet.tsx";
import { LinkModal, myExtra } from "./LinkModal.tsx";
import { isExtraType, linkedExtra } from "./links.ts";
import { setSounds, sfx, soundsOn } from "./sounds.ts";
import { setTips, useTips } from "./cardTips.ts";
import { Lueur } from "./Lueur.tsx";
import { cardName, describeEffect, HINT_ATTACK_TARGET, hintText, yesNoText, type CardIndex } from "./text.ts";
import { loadSavedDuel, useDuel } from "./useDuel.ts";
import { useAccount } from "./account.ts";
import { AccountButton, AccountPill } from "./AccountPanel.tsx";
import { DeckBuilder } from "./DeckBuilder.tsx";
import { OnlineLobby, PartyScreen, useInviteCount } from "./Online.tsx";
import { Home } from "./Home.tsx";
import { HistoryPage } from "./History.tsx";
import { LegendsPage } from "./Legends.tsx";
import { LEGEND_DECKS } from "../legends.ts";
import { ReplayScreen } from "./Replay.tsx";
import { WatchScreen } from "./Watch.tsx";
import { ThemePicker } from "./ThemePicker.tsx";
import { loadUiTheme, saveUiTheme, type UiTheme } from "./uiTheme.ts";
import { recordAiMatch } from "./history.ts";
import { PicturesContext, loadPicturesSetting, missingPictures, pictureUrl, savePicturesSetting, usePictures } from "./pictures.ts";
import { Pic } from "./Pic.tsx";
import { CardZoom } from "./CardZoom.tsx";
import { counterColor, counterLabel } from "./counters.ts";
import { CoinToss } from "./CoinToss.tsx";
import { hoverFilter, installTouch, setZoomActions, usingTouch, type ZoomAction } from "./touch.ts";
import { useRoute } from "./router.ts";
import { install, useInstall, useUpdateReady } from "../pwa.ts";
import { FORMATS, formatInfo, RULES_LABEL } from "../formats.ts";
import { EMOTES, TIMERS, type EndReason } from "../online/net.ts";
import { useTurnClock } from "./turnClock.ts";
import { notifyBlocked, notifyOn, notifySupported, toggleNotify, useTurnNotify } from "./turnNotify.ts";

/** Délai avant de pouvoir réclamer la victoire contre un adversaire déconnecté (comme le serveur). */
const DISCONNECT_GRACE = 60_000;

const SPEEDS = [
  { label: "Lente", delay: 1100 },
  { label: "Normale", delay: 550 },
  { label: "Rapide", delay: 150 },
  { label: "Instant", delay: 0 },
];

installTouch();

export function App() {
  const duel = useDuel();
  const { state, start, endCoin, resume, currentOptions, finishedMoves, respond, setDelay, timeout, backToSetup, requestCatalog, requestCards } = duel;
  const account = useAccount();
  /** Partie en ligne ouverte (pour y revenir depuis les autres onglets pendant un duel). */
  const [partyCode, setPartyCode] = useState<string | null>(null);
  const invites = useInviteCount();
  const [sounds, setSoundsState] = useState(soundsOn);
  const tips = useTips();
  const [, setNotifyTick] = useState(0);
  const notify = notifyOn();
  const [terrain, setTerrain] = useState(() => matTheme().id);
  const [gfx, setGfx] = useState(() => quality().id);
  const [route, navigate] = useRoute();
  const view = route.page === "home" ? "home" : route.page === "decks" ? "decks" : route.page === "online" || route.page === "party" || route.page === "watch" ? "online"
    : route.page === "history" || route.page === "replay" ? "history" : route.page === "tutorial" ? (route.lesson ? "play" : "tutorial") : route.page === "legends" ? "legends" : "play";
  const inDuel = state.status === "playing" || state.status === "ended";
  const onlineDuel = state.online && inDuel;
  /** Le plateau est affiché (contre l'IA, ou en ligne dans la page de la partie). */
  const onBoard = (inDuel && (state.online ? route.page === "party" : view === "play")) || route.page === "replay" || route.page === "watch";
  // Adresse et état du duel accordés : /duel reprend le duel sauvegardé (ou renvoie à la préparation),
  // /ia pendant un duel mène au duel (/ reste l'accueil).
  useEffect(() => {
    if (state.status === "loading" || state.status === "error") return;
    if (route.page === "duel" && state.status === "setup" && !resume()) navigate({ page: "setup" }, { replace: true });
    // Leçon du tutoriel (/tutoriel/<id>) : au rechargement, on reprend la partie sauvegardée, sinon on la relance.
    if (route.page === "tutorial" && route.lesson && state.status === "setup") {
      const lesson = lessonById(route.lesson);
      if (!lesson) navigate({ page: "tutorial" }, { replace: true });
      else if (loadSavedDuel()?.options.tutorial !== lesson.id || !resume()) launchLesson(lesson, true);
    }
    // Leçon reprise depuis /duel : on la remet à son adresse.
    if (route.page === "duel" && state.status === "playing" && currentOptions()?.tutorial) navigate({ page: "tutorial", lesson: currentOptions()!.tutorial }, { replace: true });
    if (route.page === "setup" && state.status === "playing" && !state.online) navigate({ page: "duel" }, { replace: true });
    // Duel en ligne en cours : « Jouer » et /duel mènent à la partie.
    if ((route.page === "setup" || route.page === "duel") && state.status === "playing" && state.online && partyCode) navigate({ page: "party", code: partyCode }, { replace: true });
  }, [route.page, route.page === "tutorial" && route.lesson, state.status]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Leçon du tutoriel en cours (ou qui vient de finir). */
  const lessonNow = inDuel ? lessonById(currentOptions()?.tutorial ?? "") : undefined;
  const toSetup = () => { backToSetup(); navigate({ page: lessonNow ? "tutorial" : "setup" }); };
  // Duel contre l'IA terminé : ajouté à l'historique du compte (une fois par duel), avec de quoi le revoir.
  const recorded = useRef<StartOptions | null>(null);
  /** Duel contre l'IA perdu au chrono. */
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    if (state.status !== "ended" || state.online || !state.result || account.status !== "user") return;
    const options = currentOptions(), moves = finishedMoves();
    if (!options || !moves || recorded.current === options || options.tutorial) return;
    recorded.current = options;
    void recordAiMatch(options, state.result, moves, options.format, timedOut);
  }, [state.status]); // eslint-disable-line react-hooks/exhaustive-deps
  // Chrono contre l'IA (si choisi) : à zéro, le duel est perdu.
  const aiTimer = !state.online ? currentOptions()?.timer ?? 0 : 0;
  const aiClock = useTurnClock(aiTimer, !state.online && (state.status === "playing" || state.status === "ended") ? state : null, {
    mine: () => { setTimedOut(true); timeout(); },
    opp: () => {},
  });
  // Notification « À vous de jouer » quand le jeu est en arrière-plan.
  useTurnNotify(state, currentOptions()?.online?.oppName ?? "L'IA");
  const [speed, setSpeed] = useState(1);
  const [manualZones, setManualZones] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [uiTheme, setUiTheme] = useState<UiTheme>(loadUiTheme);
  const topbarRef = useCompactBar(onBoard, state.online, () => setToolsOpen(false));
  const [pictures, setPictures] = useState(loadPicturesSetting);
  const lastOptions = useRef<StartOptions | null>(null);
  /** Leçons lancées : le duel guidé a toujours la même graine, le plateau repart quand même de zéro. */
  const lessonLaunch = useRef(0);

  /** Lance une leçon du tutoriel (duel préparé par le worker à partir de la leçon). */
  /** atStep : entrer dans la leçon à cette étape (duel guidé), en rejouant les coups enregistrés jusque-là. */
  function launchLesson(lesson: Lesson, replace = false, atStep = 0) {
    const deck = { name: lesson.title, main: [], extra: [] };
    setTimedOut(false);
    const seed = lesson.seed ?? Math.floor(Math.random() * 2 ** 31);
    const moves = atStep > 0 && lesson.group === "guide" ? (guideReplay.responses as unknown as DuelResponse[]).slice(0, (guideReplay.at as Record<string, number>)[atStep] ?? 0) : undefined;
    lessonLaunch.current++;
    saveStep(seed, moves ? atStep : 0);
    start({ myDeck: deck, oppDeck: deck, goFirst: !!lesson.setup?.goFirst, ai: "heuristic", seed, aiDelay: SPEEDS[speed]!.delay, tutorial: lesson.id }, moves);
    navigate({ page: "tutorial", lesson: lesson.id }, { replace });
  }

  const launch = (options: Omit<StartOptions, "seed" | "aiDelay">) => {
    const full = { ...options, seed: Math.floor(Math.random() * 2 ** 31), aiDelay: SPEEDS[speed]!.delay, startedAt: Date.now() };
    setTimedOut(false);
    lastOptions.current = full;
    start(full);
    navigate({ page: "duel" });
  };

  return (
    <PicturesContext.Provider value={pictures}>
    <div className={`app ${onBoard ? "" : "app--shell"}`} data-ui={onBoard ? undefined : uiTheme}>
      <UpdateBanner />
      <header className={`topbar ${onBoard ? "topbar--board" : ""}`} ref={topbarRef}>
        <div className="topbar__left">
          <h1 className="logo"><img className="logo__mark logo__mark--img" src="/brand/mark.png" alt="" /><b>Duel</b></h1>
          {state.status !== "loading" && state.status !== "error" && (
            <nav className="tabs" aria-label="Navigation">
              <button className={view === "home" ? "is-current" : ""} title="Accueil" onClick={() => navigate({ page: "home" })}><House {...ICON} />Accueil</button>
              <button className={view === "play" ? "is-current" : ""} title="Contre l'IA" onClick={() => navigate({ page: inDuel && !state.online ? "duel" : "setup" })}>
                <Swords {...ICON} />{state.status === "playing" && !state.online ? "Duel en cours" : "Contre l'IA"}
              </button>
              <button className={view === "online" ? "is-current" : ""} title="En ligne"
                onClick={() => navigate(partyCode ? { page: "party", code: partyCode } : { page: "online" })}>
                <Globe {...ICON} />{onlineDuel && state.status === "playing" ? "Duel en ligne" : "En ligne"}
                {invites > 0 && <span className="account__badge tabs__badge">{invites}</span>}
              </button>
              <button className={view === "tutorial" ? "is-current" : ""} title="Tutoriel" onClick={() => navigate({ page: "tutorial" })}><GraduationCap {...ICON} />Tutoriel</button>
              <button className={view === "legends" ? "is-current" : ""} title="Les duellistes de l'animé et leurs decks" onClick={() => navigate({ page: "legends", series: null })}><Crown {...ICON} />Légendes</button>
              <button className={view === "decks" ? "is-current" : ""} title="Mes decks" onClick={() => navigate({ page: "decks", deckId: null })}><Layers {...ICON} />Mes decks</button>
              {account.status === "user" && (
                <button className={view === "history" ? "is-current" : ""} title="Historique des parties" onClick={() => navigate({ page: "history" })}><HistoryIcon {...ICON} />Historique</button>
              )}
            </nav>
          )}
        </div>
        {onBoard && route.page !== "replay" && route.page !== "watch" && (
          <div className="topbar__right">
            <button className={`toggle topbar__more ${toolsOpen ? "is-on" : ""}`} aria-expanded={toolsOpen} title="Réglages du duel"
              onClick={() => setToolsOpen(!toolsOpen)}><SlidersHorizontal {...ICON} />Réglages</button>
            <div className={`topbar__tools ${toolsOpen ? "is-open" : ""}`}>
              {!state.online && <div className="speed" title="Vitesse de jeu de l'IA">
                <span><Gauge {...ICON} />Vitesse de l'IA</span>
                {SPEEDS.map((s, i) => (
                  <button key={i} className={i === speed ? "is-on" : ""} title={s.label}
                    onClick={() => { setSpeed(i); setDelay(s.delay); }}>{s.label}</button>
                ))}
              </div>}
              <div className="speed" title="Qualité graphique : baissez-la si le jeu rame (tablette, petit ordinateur). Essentiel : aucune animation, rien ne bouge.">
                <span><MonitorCog {...ICON} />Qualité</span>
                {QUALITIES.map((q) => (
                  <button key={q.id} className={q.id === gfx ? "is-on" : ""} onClick={() => { setQuality(q.id); setGfx(q.id); }}>{q.name}</button>
                ))}
              </div>
              <button className={`toggle ${pictures ? "is-on" : ""}`} title="Images des cartes"
                onClick={() => { setPictures(!pictures); savePicturesSetting(!pictures); }}>{pictures ? <Image {...ICON} /> : <ImageOff {...ICON} />}Images</button>
              <button className="toggle is-on" title="Ambiance du terrain (cliquer pour changer)"
                onClick={() => {
                  const next = THEMES[(THEMES.findIndex((t) => t.id === terrain) + 1) % THEMES.length]!;
                  setMatTheme(next.id);
                  setTerrain(next.id);
                }}><Palette {...ICON} />Terrain : {THEMES.find((t) => t.id === terrain)?.name ?? "?"}</button>
              <button className={`toggle ${sounds ? "is-on" : ""}`} title="Bruitages : pioche, invocations, attaques, dégâts…"
                onClick={() => { setSounds(!sounds); setSoundsState(!sounds); }}>{sounds ? <Volume2 {...ICON} /> : <VolumeX {...ICON} />}Sons</button>
              {notifySupported() && <button className={`toggle ${notify ? "is-on" : ""}`}
                title={notifyBlocked() ? "Notifications bloquées par le navigateur : autorisez-les dans les réglages du site (icône à gauche de l'adresse)"
                  : "Notification « À vous de jouer » quand le jeu est en arrière-plan (onglet caché, fenêtre réduite)"}
                onClick={() => { void toggleNotify().then(() => setNotifyTick((n) => n + 1)); }}>{notify ? <Bell {...ICON} /> : <BellOff {...ICON} />}Notifs</button>}
              <button className={`toggle ${tips ? "is-on" : ""}`}
                title="Conseils de Lueur dans la fiche des cartes : ce qu'est la carte et comment elle se joue en général (jamais quoi jouer)"
                onClick={() => setTips(!tips)}><Lueur size={16} />Conseils</button>
              <button className={`toggle ${manualZones ? "is-on" : ""}`}
                title="Choisir soi-même la zone où poser chaque carte (sinon : automatiquement, du centre vers les bords)"
                onClick={() => setManualZones(!manualZones)}><Grid3x3 {...ICON} />Zones manuelles</button>
            </div>
            {!state.online && <button className="toggle toggle--quit" onClick={toSetup} title="Quitter le duel"><LogOut {...ICON} /><span>Quitter le duel</span></button>}
          </div>
        )}
        {onBoard ? <AccountButton compact /> : (
          <div className="topbar__end">
            <ThemePicker value={uiTheme} onChange={(t) => { setUiTheme(t); saveUiTheme(t); }} />
            <AccountButton />
          </div>
        )}
      </header>

      {state.status === "loading" && route.page !== "replay" && route.page !== "watch" && <div className="center"><span className="spinner" /> Chargement du moteur et des cartes…</div>}
      {state.status === "error" && route.page !== "replay" && route.page !== "watch" && <div className="center error"><TriangleAlert {...ICON} /> {state.error}</div>}
      {view === "decks" && state.status !== "loading" && state.status !== "error" && (
        <DeckBuilder builtIn={state.decks} catalog={state.catalog} cards={state.cards}
          requestCatalog={requestCatalog} requestCards={requestCards}
          deckId={route.page === "decks" ? route.deckId : null}
          onOpenDeck={(id) => navigate({ page: "decks", deckId: id })}
          onPlay={() => { if (state.status === "ended") toSetup(); else navigate({ page: inDuel ? "duel" : "setup" }); }} />
      )}
      {(route.page === "duel" || (route.page === "tutorial" && route.lesson)) && state.status === "setup" && <div className="center"><span className="spinner" /> Reprise du duel…</div>}
      {route.page === "setup" && state.status === "setup" && (
        <Setup decks={state.decks} loadMs={state.loadMs} error={state.setupError} onStart={launch} onManageDecks={() => navigate({ page: "decks", deckId: null })} />
      )}
      {route.page === "home" && state.status !== "loading" && state.status !== "error" && (
        <Home examples={state.decks} playing={state.status === "playing" ? (state.online ? "online" : "ai") : null} invites={invites}
          onStart={launch} onSetup={() => { if (state.status === "ended" && !state.online) toSetup(); else navigate({ page: "setup" }); }}
          navigate={navigate} footer={<InstallLink />} />
      )}
      {route.page === "online" && state.status !== "loading" && state.status !== "error" && (
        <OnlineLobby onOpenParty={(code) => navigate({ page: "party", code })} onWatch={(code) => navigate({ page: "watch", code })} />
      )}
      {route.page === "party" && state.status !== "loading" && state.status !== "error" && (
        <PartyScreen code={route.code} builtIn={state.decks} duel={duel} onActive={setPartyCode}
          onLeave={() => navigate({ page: "online" })} onWatch={() => navigate({ page: "watch", code: route.code }, { replace: true })}
          renderDuel={(online) => <Duel manualZones={manualZones} state={state} respond={respond} onCoinDone={endCoin} onReplay={() => {}} onSetup={() => {}} online={online} />} />
      )}
      {view === "play" && inDuel && !state.online && (
        <Duel
          key={lessonNow ? `lesson-${currentOptions()?.seed}-${lessonLaunch.current}` : "duel"}
          lesson={lessonNow && { lesson: lessonNow, seed: currentOptions()?.seed ?? 0, onNext: (l) => launchLesson(l), onRetry: () => launchLesson(lessonNow), onMenu: toSetup,
            onDuel: () => { backToSetup(); navigate({ page: "setup" }); } }}
          manualZones={manualZones}
          state={state}
          respond={respond}
          onCoinDone={endCoin}
          onReplay={() => {
            if (lessonNow) return launchLesson(lessonNow);
            // Après un rechargement de la page, le duel a été repris : ses options viennent de la sauvegarde.
            const options = lastOptions.current ?? currentOptions();
            if (options) launch(options);
          }}
          onSetup={toSetup}
          aiClock={{ me: aiClock.me, total: aiTimer, timedOut }}
        />
      )}
      {route.page === "history" && state.status !== "loading" && <HistoryPage navigate={navigate} />}
      {route.page === "legends" && state.status !== "loading" && state.status !== "error" && (
        <LegendsPage series={route.series} navigate={navigate} cards={state.cards} requestCards={requestCards} onChoose={(myDeck, oppDeck) => {
          // Decks des duellistes choisis à l'écran « Contre l'IA » (on peut encore les changer, et choisir qui commence).
          saveSetupPrefs({ ...setupPrefs(LEGEND_DECKS, LEGEND_DECKS, [], (_m, c) => c), myDeck, oppDeck });
          if (state.status === "ended" && !state.online) toSetup();
          else navigate({ page: state.status === "playing" && !state.online ? "duel" : "setup" });
        }} onLegendDuel={(me, opp) => {
          // Duel culte : les decks des deux duellistes, pile ou face pour commencer. Règles GOAT si les deux
          // decks sont de l'époque Duel Monsters, sinon règles actuelles (Synchro, Xyz, Lien…).
          const deck = (d: typeof me.deck) => ({ name: d.name, main: d.main, extra: d.extra });
          const goat = me.deck.format === "goat" && opp.deck.format === "goat";
          launch({ myDeck: deck(me.deck), oppDeck: deck(opp.deck), ai: "simulation", rules: goat ? "GOAT" : "MR5",
            ...(goat ? { format: "goat" as const } : {}), goFirst: Math.random() < 0.5, coinToss: true });
        }} />
      )}
      {route.page === "tutorial" && !route.lesson && state.status !== "loading" && state.status !== "error" && <TutorialPage onPlay={(l, at) => launchLesson(l, false, at)} />}
      {route.page === "replay" && <ReplayScreen key={route.token ?? route.id} id={route.id} token={route.token} navigate={navigate} />}
      {route.page === "watch" && <WatchScreen key={route.code} code={route.code} navigate={navigate} />}
      {view !== "decks" && route.page !== "replay" && route.page !== "watch" && <CardZoom cards={state.cards} />}
    </div>
    </PicturesContext.Provider>
  );
}

/** Carte emblème d'un deck : les cartes les plus jouées (à 3 exemplaires d'abord). */
export function signatureCards(deck: DeckInfo | undefined, n = 3): number[] {
  if (!deck) return [];
  const count = new Map<number, number>();
  for (const c of deck.main) count.set(c, (count.get(c) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, n).map(([c]) => c);
}

export function DeckFan({ deck }: { deck: DeckInfo | undefined }) {
  const pictures = usePictures();
  const codes = signatureCards(deck);
  // Ordre d'affichage : la carte principale au centre, devant.
  const order = [codes[1], codes[0], codes[2]];
  return (
    <div className="vs__fan">
      {order.map((code, i) => code === undefined ? null : (
        <div key={`${i}-${code}`} className={`vs__card vs__card--${i}`}>
          {pictures && !missingPictures.has(code)
            ? <Pic src={pictureUrl(code, i === 1 ? "full" : "small")} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
            : <span className="vs__back" />}
        </div>
      ))}
    </div>
  );
}

export function DeckPicker({ side, label, value, all, onChange, options }: {
  side: "me" | "ai"; label: string; value: string; all: DeckInfo[]; options: ReactNode; onChange(id: string): void;
}) {
  const deck = all.find((d) => d.id === value);
  /** Sens du dernier changement (animation d'arrivée du nouvel éventail). */
  const [dir, setDir] = useState<1 | -1 | 0>(0);
  const step = (k: 1 | -1) => {
    const i = all.findIndex((d) => d.id === value);
    setDir(k);
    onChange(all[(i + k + all.length) % all.length]!.id);
  };
  const swipe = useSwipe(all.length > 1 ? step : null);
  const n = deck?.main.length ?? 0;
  return (
    <div className={`vs__side vs__side--${side}`}>
      <div className="vs__who">{label}</div>
      <div className="vs__swipe" {...swipe.handlers} style={swipe.style}>
        <div key={value} className={dir ? `vs__enter vs__enter--${dir > 0 ? "next" : "prev"}` : undefined}>
          <DeckFan deck={deck} />
        </div>
      </div>
      <div className="vs__pick">
        <button className="vs__arrow" onClick={() => step(-1)} aria-label="Deck précédent"><ChevronLeft size={20} aria-hidden /></button>
        <div className="vs__name">
          <span title={deck?.name}>{deck?.name ?? "—"}</span>
          <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>{options}</select>
        </div>
        <button className="vs__arrow" onClick={() => step(1)} aria-label="Deck suivant"><ChevronRight size={20} aria-hidden /></button>
      </div>
      {/* Détails discrets : le nombre de cartes en info-bulle, affiché seulement s'il pose problème.
          La ligne garde toujours sa place, pour que le bloc ne change pas de hauteur d'un deck à l'autre. */}
      <div className="vs__counts" title={`${n} cartes · Extra ${deck?.extra.length ?? 0}`}>
        {(n < 40 || n > 60) && <span className="warn" title="Un deck fait 40 à 60 cartes">{n} cartes (40 à 60 attendues)</span>}
        {deck?.format && <span className={`fmt fmt--${deck.format}`}>{formatInfo(deck.format).short}</span>}
      </div>
    </div>
  );
}

/**
 * Glisser horizontal (doigt ou souris) : l'élément suit le geste, et au-delà de 50 px on passe au suivant
 * (vers la gauche) ou au précédent (vers la droite). Le défilement vertical de la page reste possible.
 */
function useSwipe(onStep: ((k: 1 | -1) => void) | null) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const end = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s || e.pointerId !== s.id) return;
    const d = e.clientX - s.x;
    setDx(0);
    if (e.type === "pointerup" && Math.abs(d) > 50 && Math.abs(d) > Math.abs(e.clientY - s.y) * 1.2) onStep?.(d < 0 ? 1 : -1);
  };
  return {
    style: dx ? { transform: `translateX(${dx * 0.5}px) rotate(${dx * 0.02}deg)`, transition: "none" } : undefined,
    handlers: onStep ? {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = start.current;
        if (s && e.pointerId === s.id) setDx(Math.max(-160, Math.min(160, e.clientX - s.x)));
      },
      onPointerUp: end,
      onPointerCancel: end,
    } : {},
  };
}

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string][]; onChange(v: T): void;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      <div className="seg__opts">
        {options.map(([v, text]) => (
          <button key={v} className={v === value ? "is-on" : ""} onClick={() => onChange(v)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

/** Derniers choix de l'écran « Contre l'IA » (decks, qui commence, niveau). */
export interface SetupPrefs { myDeck: string; oppDeck: string; first: "yes" | "no" | "random"; ai: PlayerKind; /** Chrono par tour, en secondes (0 : sans). */ timer: number }
const SETUP_KEY = "ygo.setup";

export function saveSetupPrefs(p: SetupPrefs) {
  try { localStorage.setItem(SETUP_KEY, JSON.stringify(p)); } catch { /* stockage indisponible */ }
}

/** Decks proposés pour un duel contre l'IA : exemples rangés par format, puis vos decks non vides. */
export function useSetupDecks(examples: DeckInfo[]) {
  // Decks sans aucune carte : impossible de lancer un duel avec, ils ne sont pas proposés.
  const custom = useAccount().decks.filter((d) => d.main.length > 0);
  // Exemples rangés par format (Libre, puis Edison, GOAT…), comme dans la liste.
  const fmtRank = (d: DeckInfo) => FORMATS.findIndex((f) => f.id === formatInfo(d.format).id);
  const builtIn = [...examples].sort((a, b) => fmtRank(a) - fmtRank(b));
  // Decks des duellistes de l'animé (page Légendes), après les exemples.
  const all = [...builtIn, ...LEGEND_DECKS, ...custom];
  const isLegend = (id: string) => LEGEND_DECKS.some((d) => d.id === id);
  const formatOf = (id: string) => formatInfo(all.find((x) => x.id === id)?.format).id;
  /** Deck de l'IA dans le format du vôtre : l'actuel s'il convient, sinon un exemple de ce format, sinon un de vos decks. */
  const aiDeckFor = (mine: string, current: string) => {
    const f = formatOf(mine);
    // Un duelliste de l'animé affronte volontiers un autre duelliste.
    if (isLegend(mine) && isLegend(current) && current !== mine) return current;
    if (formatOf(current) === f) return current;
    const same = (d: DeckInfo) => formatInfo(d.format).id === f && d.id !== mine;
    return builtIn.find(same)?.id ?? custom.find(same)?.id ?? current;
  };
  return { builtIn, custom, all, aiDeckFor };
}

/** Choix enregistrés, ramenés aux decks qui existent encore (sinon : votre dernier deck contre un exemple). */
export function setupPrefs(all: DeckInfo[], builtIn: DeckInfo[], custom: DeckInfo[], aiDeckFor: (mine: string, current: string) => string): SetupPrefs & { saved: boolean } {
  let saved: Partial<SetupPrefs> = {};
  try { saved = JSON.parse(localStorage.getItem(SETUP_KEY) ?? "{}") as Partial<SetupPrefs>; } catch { /* rien d'enregistré */ }
  const exists = (id: string | undefined): id is string => !!id && all.some((d) => d.id === id);
  const myDeck = exists(saved.myDeck) ? saved.myDeck : custom.at(-1)?.id ?? builtIn[0]?.id ?? "";
  const oppDeck = exists(saved.oppDeck) ? saved.oppDeck : aiDeckFor(myDeck, builtIn[1]?.id ?? builtIn[0]?.id ?? "");
  const first = saved.first === "yes" || saved.first === "no" ? saved.first : "random";
  // Une seule IA proposée (par simulation) : les anciens choix enregistrés (Stratège, Débutant) sont ignorés.
  const ai: PlayerKind = "simulation";
  // Sans chrono par défaut.
  const timer = TIMERS.some((t) => t.value === saved.timer) ? saved.timer! : 0;
  return { myDeck, oppDeck, first, ai, timer, saved: exists(saved.myDeck) && exists(saved.oppDeck) };
}

/** Options du duel à partir des choix : règles du format de votre deck. */
export function startOptions(all: DeckInfo[], p: SetupPrefs): Omit<StartOptions, "seed" | "aiDelay"> {
  const toChoice = (id: string) => {
    const d = all.find((x) => x.id === id) ?? all[0]!;
    return { name: d.name, main: d.main, extra: d.extra };
  };
  return {
    myDeck: toChoice(p.myDeck), oppDeck: toChoice(p.oppDeck), ai: p.ai,
    rules: formatInfo(all.find((x) => x.id === p.myDeck)?.format).rules,
    format: formatInfo(all.find((x) => x.id === p.myDeck)?.format).id,
    goFirst: p.first === "random" ? Math.random() < 0.5 : p.first === "yes", coinToss: p.first === "random",
    ...(p.timer ? { timer: p.timer } : {}),
  };
}

function Setup({ decks: examples, loadMs, error, onStart, onManageDecks }: {
  decks: DeckInfo[];
  loadMs: number;
  error: string | null;
  onManageDecks(): void;
  onStart(options: Omit<StartOptions, "seed" | "aiDelay">): void;
}) {
  const { builtIn, custom, all, aiDeckFor } = useSetupDecks(examples);
  const saved = setupPrefs(all, builtIn, custom, aiDeckFor);
  const [myDeck, setMine] = useState(saved.myDeck);
  const [oppDeck, setOppDeck] = useState(saved.oppDeck);
  const setMyDeck = (id: string) => { setMine(id); setOppDeck((cur) => aiDeckFor(id, cur)); };
  const [first, setFirst] = useState<"yes" | "no" | "random">(saved.first);
  const [timer, setTimer] = useState(saved.timer);

  // Règles du duel : celles du format de votre deck.
  const myFormat = formatInfo(all.find((x) => x.id === myDeck)?.format);
  const oppFormat = formatInfo(all.find((x) => x.id === oppDeck)?.format);
  const deckOptions = (
    <>
      {FORMATS.map((f) => {
        const list = builtIn.filter((d) => formatInfo(d.format).id === f.id);
        return list.length === 0 ? null : (
          <optgroup key={f.id} label={`Exemples — ${f.label}`}>
            {list.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.main.length})</option>)}
          </optgroup>
        );
      })}
      <optgroup label="Légendes">
        {LEGEND_DECKS.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.main.length})</option>)}
      </optgroup>
      {custom.length > 0 && (
        <optgroup label="Mes decks">
          {custom.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.main.length})</option>)}
        </optgroup>
      )}
    </>
  );

  return (
    <div className="setup">
      <div className="setup__title">
        <small>Contre l'IA</small>
        <h2>Choisissez vos armes</h2>
      </div>
      <AccountPill />
      <div className="vs">
        <DeckPicker side="me" label="Vous" value={myDeck} all={all} options={deckOptions} onChange={setMyDeck} />
        <div className="vs__mid"><span>VS</span></div>
        <DeckPicker side="ai" label="L'IA" value={oppDeck} all={all} options={deckOptions} onChange={setOppDeck} />
      </div>
      <div className="setup__options">
        <Segmented<"yes" | "no" | "random"> label="Qui commence ?" value={first} onChange={setFirst}
          options={[["random", "Pile ou face"], ["yes", "Moi d'abord"], ["no", "L'IA d'abord"]]} />
        <Segmented<string> label="Chrono par tour" value={String(timer)} onChange={(v) => setTimer(Number(v))}
          options={TIMERS.map((t) => [String(t.value), t.value ? t.label : "Sans chrono"])} />
      </div>
      {/* Toujours présent (masqué si inutile) : son apparition ne doit pas décaler l'écran. */}
      <p className="setup__format" style={myFormat.id !== oppFormat.id ? undefined : { visibility: "hidden" }}>
        Formats différents ({myFormat.label} / {oppFormat.label}) : le duel suit les règles de votre deck.
      </p>
      {error && <p className="setup__error"><TriangleAlert {...ICON} /> {error}</p>}
      <button className="duelbtn" onClick={() => {
        // Choix gardés pour le prochain passage (et le « Rejouer » de l'accueil).
        const prefs: SetupPrefs = { myDeck, oppDeck, first, ai: saved.ai, timer };
        saveSetupPrefs(prefs);
        onStart(startOptions(all, prefs));
      }}>Duel !</button>
      <p className="setup__note" title={`Moteur EDOPro prêt en ${loadMs} ms`}>
        {myFormat.id === "libre" ? "" : `${myFormat.label} · `}{RULES_LABEL[myFormat.rules]}
        <span className="setup__dot">·</span>
        <button className="linkbtn" onClick={onManageDecks}>Créer ou importer un deck</button>
        <span className="setup__dot">·</span>
        <InstallLink />
        <span title="Projet de fan gratuit et non officiel, sans lien avec Konami. Yu-Gi-Oh!, les textes et les illustrations des cartes appartiennent à leurs ayants droit.">
          Projet de fan non officiel, sans lien avec Konami
        </span>
      </p>
    </div>
  );
}

/** « Installer l'application » (bas de l'écran d'accueil), quand le navigateur le permet. */
export function InstallLink() {
  const state = useInstall();
  const [help, setHelp] = useState(false);
  if (!state) return null;
  return (
    <>
      {state === "prompt"
        ? <button className="linkbtn" onClick={() => void install()}>Installer l'application</button>
        : help
          ? <span>Pour installer : Partager, puis « Sur l'écran d'accueil »</span>
          : <button className="linkbtn" onClick={() => setHelp(true)}>Installer l'application</button>}
      <span className="setup__dot">·</span>
    </>
  );
}

/** Duel en ligne : ce que l'écran de la partie ajoute au plateau (adversaire, chrono, réactions, fin). */
export interface OnlineDuel {
  oppName: string;
  oppOnline: boolean;
  /** Adversaire parti depuis (horodatage), pour le compte à rebours. */
  oppLeftAt: number | null;
  /** Délai écoulé : on peut réclamer la victoire. */
  canClaim: boolean;
  /** Secondes de réflexion restantes pour ce tour (null : sans chrono). */
  clock: { me: number | null; opp: number | null; total: number };
  /** Réactions affichées (bulles), avec une clé pour relancer l'animation. */
  bubbles: { me: { text: string; key: number } | null; opp: { text: string; key: number } | null };
  endReason: EndReason | null;
  /** Revanche demandée : [par moi, par l'adversaire]. */
  rematch: [boolean, boolean];
  onEmote(id: string): void;
  onForfeit(): void;
  onClaim(): void;
  onRematch(): void;
  onLeave(): void;
  /** Spectateurs du duel (pseudos). */
  watchers: string[];
}

/** Spectateur : noms des deux joueurs, réactions, spectateurs et fin du duel (fournis par l'écran du spectateur). */
export interface WatchDuel {
  me: string;
  opp: string;
  bubbles: OnlineDuel["bubbles"];
  watchers: string[];
  /** Fin du duel (fenêtre), affichée par-dessus le plateau. */
  result: ReactNode;
}

export function Duel({ state, respond: rawRespond, onCoinDone, onReplay, onSetup, manualZones, online, replay, watch, aiClock, lesson }: {
  /** Leçon du tutoriel : bulles d'aide, seuls les coups attendus sont permis. */
  lesson?: { lesson: Lesson; seed: number; onNext(lesson: Lesson): void; onMenu(): void; onRetry(): void; onDuel(): void };
  online?: OnlineDuel;
  watch?: WatchDuel;
  /** Contre l'IA avec chrono : votre temps restant pour ce tour, et duel perdu au temps. */
  aiClock?: { me: number | null; total: number; timedOut: boolean };
  /** Replay : noms affichés, journal complet de la partie (lignes cliquables pour y aller). */
  replay?: { me: string; opp: string; log: LogEntry[]; pick?: LogPick };
  /** Fin de l'animation du pile ou face du début. */
  onCoinDone(): void;
  manualZones: boolean;
  state: ReturnType<typeof useDuel>["state"];
  respond(response: DuelResponse): void;
  onReplay(): void;
  onSetup(): void;
}) {
  const { request, cards } = state;
  /** Noms des deux joueurs, quand on regarde (replay, spectateur) au lieu de jouer. */
  const names = replay ?? watch;
  // Pile ou face : la pièce tourne au-dessus du terrain encore vide.
  const board = state.board ?? state.coin?.board ?? null;
  const [hover, setHoverState] = useState<number | null>(null);
  // Au doigt, pas de fiche « au survol » (un tapotement la laisserait affichée) : appui long à la place.
  const setHover = useMemo(() => hoverFilter(setHoverState), []);
  const [hoverCounters, setHoverCounters] = useState<SeenCard["counters"] | null>(null);
  // Actions sous la fiche ouverte par appui long (mêmes que le menu du clic droit).
  const zoomActions = useRef<(code: number) => ZoomAction[]>(() => []);
  useEffect(() => {
    setZoomActions((code) => zoomActions.current(code));
    return () => setZoomActions(null);
  }, []);
  const [logOpen, setLogOpen] = useState(false);
  const [boardReady, setBoardReady] = useState(false);
  // Fin du duel : petite fanfare ou air triste.
  const winner = state.status === "ended" ? state.result?.winner : undefined;
  useEffect(() => {
    if (winner === undefined || !board) return;
    if (winner !== null) sfx(winner === board.me ? "win" : "lose");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winner]);
  // Fiches épinglées au clic droit : deux au plus, [gauche, droite].
  const [pins, setPins] = useState<[number | null, number | null]>([null, null]);
  // Menu du clic droit sur une carte, et fenêtre des monstres liés.
  const [ctxMenu, setCtxMenu] = useState<{ code: number; x: number; y: number } | null>(null);
  const [linksOf, setLinksOf] = useState<number | null>(null);
  useEffect(() => {
    if (!ctxMenu) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.(".ctxmenu")) setCtxMenu(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setCtxMenu(null); };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", key);
    window.addEventListener("wheel", close, true);
    return () => { window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", key); window.removeEventListener("wheel", close, true); };
  }, [ctxMenu]);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [places, setPlaces] = useState<SelectFieldPlace[]>([]);
  const [pile, setPile] = useState<{ player: 0 | 1; kind: PileKind } | null>(null);
  const boardRef = useCardSize();

  // Tutoriel : étape en cours de la leçon et coups attendus.
  // Étape gardée (par partie) : au rechargement de la page, la leçon reprend à la même étape.
  const [stepIdx, setStepIdx] = useState(() => savedStep(lesson?.seed));
  useEffect(() => {
    if (!lesson) return;
    saveStep(lesson.seed, stepIdx);
    // Duel guidé : chaque chapitre passé compte comme fait (sa tuile dans le tutoriel).
    chapters(lesson.lesson).forEach((c) => { if (stepIdx >= c.end) markLessonDone(chapterKey(c.n)); });
  }, [stepIdx]); // eslint-disable-line react-hooks/exhaustive-deps
  const [wrong, setWrong] = useState(0);
  const steps = lesson?.lesson.steps ?? [];
  const step = lesson ? steps[stepIdx] : undefined;
  const mine = !!request && !!board && request.player === board.me;
  const coaching = step && mine ? coach(step, request) : null;
  // Explication (pas de coup attendu) : montrée quand c'est au joueur d'agir, tout attend « Suivant ».
  const explaining = !!step && !step.expect && mine && isCommand(request);
  // Coup attendu ailleurs que dans cette demande de commande : rien d'autre n'est permis.
  const blocked = explaining || (!!step?.expect && !coaching && mine && isCommand(request));
  const respond = useCallback((r: DuelResponse) => {
    if (blocked || (coaching && !coaching.allow(r))) { setWrong((w) => w + 1); return; }
    if (coaching) { setStepIdx((i) => i + 1); setWrong(0); }
    rawRespond(r);
  }, [blocked, coaching, rawRespond]);
  const lessonFinished = !!lesson && (lesson.lesson.goal === "win"
    ? state.status === "ended" && !!board && state.result?.winner === board.me
    : stepIdx >= steps.length);
  // Duel guidé : chapitre en cours (carte des chapitres, bulle) et « Chapitre réussi ! » quand on passe au suivant.
  const chapterList = useMemo(() => (lesson ? chapters(lesson.lesson) : []), [lesson?.lesson]); // eslint-disable-line react-hooks/exhaustive-deps
  // Après le dernier chapitre (fin du duel) : chapterIdx = nombre de chapitres, tous faits.
  const chapterIdx = chapterList.length && stepIdx >= chapterList[chapterList.length - 1]!.end
    ? chapterList.length : chapterList.reduce((cur, c, i) => (stepIdx >= c.start ? i : cur), -1);
  const chapter = chapterList[chapterIdx] ?? null;
  const epilogue = chapterList.length && chapterIdx === chapterList.length ? steps.slice(0, stepIdx + 1).reverse().find((st) => st.epilogue)?.epilogue : undefined;
  const [chapterDone, setChapterDone] = useState<number | null>(null);
  const lastChapter = useRef(chapterIdx);
  useEffect(() => {
    if (chapterIdx > lastChapter.current && lastChapter.current >= 0) setChapterDone(lastChapter.current);
    lastChapter.current = chapterIdx;
  }, [chapterIdx]);
  useEffect(() => {
    if (chapterDone === null) return;
    const id = setTimeout(() => setChapterDone(null), 3200);
    return () => clearTimeout(id);
  }, [chapterDone]);
  useEffect(() => { if (lessonFinished && lesson) { markLessonDone(lesson.lesson.id); chapterList.forEach((c) => markLessonDone(chapterKey(c.n))); } }, [lessonFinished]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tutoriel : une demande de réponse (chaîne) que l'étape n'attend pas passe toute seule, sans distraire.
  const autoPass = !!lesson && mine && request?.type === OcgMessageType.SELECT_CHAIN && !request.forced && !coaching;
  useEffect(() => { if (autoPass) rawRespond({ type: OcgResponseType.SELECT_CHAIN, index: null }); }, [autoPass, state.requestId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Monstre Invoqué Spécialement pendant une leçon (Rituel, Fusion…) : en Attaque d'office, la leçon attaque ensuite avec.
  const autoAttack = !!lesson && mine && request?.type === OcgMessageType.SELECT_POSITION && !coaching
    && !!(request.positions & OcgPosition.FACEUP_ATTACK);
  useEffect(() => { if (autoAttack) rawRespond({ type: OcgResponseType.SELECT_POSITION, position: OcgPosition.FACEUP_ATTACK } as DuelResponse); }, [autoAttack, state.requestId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Fin de leçon : on laisse l'animation du dernier coup (attaque, dommages) se terminer avant le bilan.
  const [doneShown, setDoneShown] = useState(false);
  useEffect(() => {
    if (!lessonFinished) { setDoneShown(false); return; }
    const id = setTimeout(() => setDoneShown(true), 1600);
    return () => clearTimeout(id);
  }, [lessonFinished]);

  // Nouvelle demande : on repart de zéro.
  useEffect(() => { setOpenMenu(null); setSelected([]); setPlaces([]); }, [state.requestId]);

  const allCommands = useMemo(() => {
    let c = request ? commandActions(request, cards) : null;
    // Réponse (chaîne) : chaque effet activable devient une action de sa carte.
    if (request?.type === OcgMessageType.SELECT_CHAIN) {
      c = { byCard: new Map(), global: [] };
      request.selects.forEach((sel, i) => {
        const text = describeEffect(sel.description, cards, "");
        const action: Action = { label: text ? `Activer — ${text}` : "Activer", tone: "primary", response: { type: OcgResponseType.SELECT_CHAIN, index: i } };
        if (onBoard(sel.location)) c!.byCard.set(refKey(sel), [...(c!.byCard.get(refKey(sel)) ?? []), action]);
        else c!.global.push({ ...action, label: `Activer « ${cardName(sel.code, cards)} »${text ? ` — ${text}` : ""}` });
      });
    }
    // Main Phase 1 → Main Phase 2 : on traverse la Battle Phase sans attaquer.
    if (c && request?.type === OcgMessageType.SELECT_IDLECMD && request.to_bp && board?.phase === OcgPhase.MAIN1) {
      const bp = c.global.findIndex((a) => a.label === "Battle Phase");
      c.global.splice(bp + 1, 0, {
        label: "Main Phase 2", tone: "neutral", skipBattle: true,
        response: { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null },
      });
    }
    return c;
  }, [request, cards, board?.phase]);
  // Tutoriel : seules les actions attendues restent proposées.
  const commands = useMemo(() => {
    if (!lesson || !allCommands || !mine) return allCommands;
    if (blocked) return { byCard: new Map<string, Action[]>(), global: [] };
    if (!coaching) return allCommands;
    const ok = (a: Action) => coaching.allow(a.response) && !a.skipBattle;
    const byCard = new Map<string, Action[]>();
    for (const [k, list] of allCommands.byCard) { const kept = list.filter(ok); if (kept.length) byCard.set(k, kept); }
    return { byCard, global: allCommands.global.filter(ok) };
  }, [allCommands, lesson, mine, blocked, coaching]);
  // Tutoriel : les cartes attendues brillent sur le plateau, au-dessus d'un voile sombre.
  const coachOn = !!lesson && openMenu === null && !lessonFinished;
  const spotKey = coaching && coachOn ? coaching.focus.map(refKey).join("|") : "";
  const spotlight = useMemo(() => (spotKey ? new Set(spotKey.split("|")) : undefined), [spotKey]);
  // Changements de phase → piste des phases (à gauche) ; le reste reste dans le panneau.
  const { phaseActions, otherActions } = useMemo(() => {
    const phaseActions: Partial<Record<PhaseKey, Action>> = {};
    const otherActions: Action[] = [];
    for (const a of commands?.global ?? []) {
      const k = phaseKey(a);
      if (k) phaseActions[k] = a;
      else otherActions.push(a);
    }
    return { phaseActions, otherActions };
  }, [commands]);
  /**
   * « M2 » depuis la Main Phase 1. Les règles interdisent d'aller directement en
   * Main Phase 2 : on entre réellement en Battle Phase (l'adversaire peut réagir
   * à l'Étape de Début), puis on en sort sans attaquer. Si quoi que ce soit se
   * passe pendant l'Étape de Début, on s'arrête en Battle Phase et le joueur décide.
   */
  const skipBattle = useRef<{ since: LogEntry | undefined } | null>(null);
  const act = (a: Action) => {
    skipBattle.current = a.skipBattle ? { since: state.log.at(-1) } : null;
    send(a.response);
  };
  useEffect(() => {
    const skip = skipBattle.current;
    if (!request || !skip) return;
    skipBattle.current = null;
    if (request.type !== OcgMessageType.SELECT_BATTLECMD || !request.to_m2) return;
    const start = skip.since ? state.log.lastIndexOf(skip.since) : -1;
    const happened = state.log.slice(start + 1).some((e) => e.kind !== "info" && e.kind !== "turn" && e.kind !== "phase");
    if (!happened) respond({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: null });
  }, [request, respond, state.log]);
  const options = useMemo(() => (request ? selectableCards(request) : null), [request]);
  const freePlaces = useMemo(() => (request ? selectablePlaces(request) : null), [request]);

  const selectable = useMemo(() => {
    const m = new Map<string, "selectable" | "selected">();
    options?.forEach((c, i) => {
      const picked = request?.type === OcgMessageType.SELECT_UNSELECT_CARD
        ? i >= request.select_cards.length : selected.includes(i);
      m.set(refKey(c), picked ? "selected" : "selectable");
    });
    // « Activer l'effet de X ? » : la carte concernée brille, on la survole pour lire sa fiche.
    if (request?.type === OcgMessageType.SELECT_EFFECTYN) m.set(refKey(request), "selectable");
    return m;
  }, [options, selected, request]);

  const placeMap = useMemo(() => {
    const m = new Map<string, "free" | "chosen">();
    freePlaces?.forEach((p) => m.set(refKey({ controller: p.player, location: p.location, sequence: p.sequence }),
      places.some((q) => q.player === p.player && q.location === p.location && q.sequence === p.sequence) ? "chosen" : "free"));
    return m;
  }, [freePlaces, places]);

  const send = (response: DuelResponse) => { setOpenMenu(null); respond(response); };

  // Choix de la cible d'une attaque (HINTMSG_ATTACKTARGET) : un clic suffit, pas de « Valider ».
  const directPick = state.hint === HINT_ATTACK_TARGET;
  const toggle = (i: number) => {
    if (!request) return;
    if (request.type === OcgMessageType.SELECT_UNSELECT_CARD) return send({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: i });
    if (request.type === OcgMessageType.SELECT_CHAIN) return send({ type: OcgResponseType.SELECT_CHAIN, index: i });
    const max = request.type === OcgMessageType.SELECT_CARD || request.type === OcgMessageType.SELECT_TRIBUTE ? request.max
      : request.type === OcgMessageType.SELECT_SUM ? Infinity : 1;
    // Une seule carte à choisir : le clic la sélectionne (on peut en changer), un 2e clic sur elle ou « Valider » confirme.
    // Sauf la cible d'une attaque : un clic suffit, comme avant.
    const single = selectionState(request, [i]);
    if (single?.single && single.ok && (directPick || (selected.length === 1 && selected[0] === i))) return send(single.submit);
    setSelected((s) => s.includes(i) ? s.filter((x) => x !== i) : max === 1 ? [i] : s.length < max ? [...s, i] : s);
  };
  const selection = request ? selectionState(request, selected) : null;
  const isCardPick = request?.type === OcgMessageType.SELECT_CARD || request?.type === OcgMessageType.SELECT_TRIBUTE
    || request?.type === OcgMessageType.SELECT_SUM || request?.type === OcgMessageType.SELECT_UNSELECT_CARD;
  // Une carte au moins hors du terrain (deck, cimetière…) : fenêtre de choix avec toutes les cartes.
  const pickInModal = isCardPick && !!options?.some((c) => !onBoard(c.location));
  const pickOnBoard = isCardPick && !pickInModal && !!options?.length;

  const pickPlace = (place: SelectFieldPlace) => {
    if (!request || (request.type !== OcgMessageType.SELECT_PLACE && request.type !== OcgMessageType.SELECT_DISFIELD)) return;
    const same = (q: SelectFieldPlace) => q.player === place.player && q.location === place.location && q.sequence === place.sequence;
    const next = places.some(same) ? places.filter((q) => !same(q)) : [...places, place];
    if (next.length >= request.count) {
      const type = request.type === OcgMessageType.SELECT_PLACE ? OcgResponseType.SELECT_PLACE : OcgResponseType.SELECT_DISFIELD;
      send({ type, places: next.slice(0, request.count) } as DuelResponse);
    } else setPlaces(next);
  };

  const autoPlace = () => {
    if (!request || !freePlaces || (request.type !== OcgMessageType.SELECT_PLACE && request.type !== OcgMessageType.SELECT_DISFIELD)) return;
    // Zones du joueur d'abord (ou de l'adversaire pour rendre une zone inutilisable), du centre vers les bords.
    const mineFirst = request.type === OcgMessageType.SELECT_PLACE;
    const sorted = [...freePlaces].sort((a, b) =>
      (Number((a.player === request.player) !== mineFirst) - Number((b.player === request.player) !== mineFirst))
      || Math.abs(a.sequence - 2) - Math.abs(b.sequence - 2));
    const type = request.type === OcgMessageType.SELECT_PLACE ? OcgResponseType.SELECT_PLACE : OcgResponseType.SELECT_DISFIELD;
    send({ type, places: sorted.slice(0, request.count) } as DuelResponse);
  };

  /** Zone où une carte de la main a été lâchée : réponse toute trouvée quand le moteur demande où la poser. */
  const dropPlace = useRef<SelectFieldPlace | null>(null);
  /** Position choisie par le glisser (Invocation Spéciale en Attaque ou en Défense). */
  const dropPosition = useRef<number | null>(null);
  // Placement automatique de nos propres cartes (les choix de zone adverse restent manuels).
  useEffect(() => {
    if (request?.type === OcgMessageType.SELECT_IDLECMD || request?.type === OcgMessageType.SELECT_BATTLECMD) {
      dropPlace.current = null;
      dropPosition.current = null;
    }
    if (request?.type === OcgMessageType.SELECT_POSITION && dropPosition.current !== null) {
      const position = dropPosition.current;
      dropPosition.current = null;
      if (request.positions & position) return send({ type: OcgResponseType.SELECT_POSITION, position } as DuelResponse);
    }
    if (request?.type !== OcgMessageType.SELECT_PLACE || !freePlaces?.length) return;
    const drop = dropPlace.current;
    dropPlace.current = null;
    const hit = drop && freePlaces.find((p) => p.player === drop.player && p.location === drop.location && p.sequence === drop.sequence);
    if (hit && request.count === 1) return send({ type: OcgResponseType.SELECT_PLACE, places: [hit] } as DuelResponse);
    if (manualZones) return;
    if (freePlaces.every((p) => p.player === request.player)) autoPlace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.requestId, manualZones]);

  // Élément survolé (carte du plateau, pile, ligne du journal…) : la fiche de survol se place pour ne pas le cacher.
  const hoverAnchor = useRef<DOMRect | null>(null);
  const hoverInHand = useRef(false);
  useEffect(() => {
    const over = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.("[data-code], .jl__card");
      hoverAnchor.current = el ? el.getBoundingClientRect() : new DOMRect(e.clientX - 10, e.clientY - 10, 20, 20);
      hoverInHand.current = !!el?.closest("[data-hand], .jl__card");
    };
    window.addEventListener("pointerover", over, { passive: true });
    return () => window.removeEventListener("pointerover", over);
  }, []);

  const onCard = (ref: CardRef) => {
    const key = refKey(ref);
    const idx = options?.findIndex((c) => refKey(c) === key) ?? -1;
    // Plusieurs effets activables sur la même carte : on propose le choix dans un menu.
    const several = request?.type === OcgMessageType.SELECT_CHAIN && (commands?.byCard.get(key)?.length ?? 0) > 1;
    if (idx >= 0 && !several) return toggle(idx);
    if (commands?.byCard.get(key)?.length) setOpenMenu((m) => (m === key ? null : key));
    else {
      setOpenMenu(null);
      // Tutoriel : carte jouable d'habitude, mais pas celle que la leçon attend → la bulle le rappelle.
      if (lesson && mine && (blocked || coaching) && allCommands?.byCard.get(key)?.length) setWrong((w) => w + 1);
    }
  };

  const coin = state.coin && <CoinToss key={state.coin.id} meFirst={state.coin.meFirst} oppName={online ? online.oppName : "L'IA"} onDone={onCoinDone} />;
  if (!board) return coin || <div className="center"><span className="spinner" /> Mélange des decks…</div>;

  // Fiches épinglées : la première à droite, la seconde à gauche (journal ouvert, à droite : à gauche d'abord).
  const hoverSide: 0 | 1 = (pins[1] !== null || logOpen) && pins[0] === null ? 0 : 1;
  const hoverShown = hover !== null && cards.has(hover) && !pins.includes(hover);
  const togglePin = (code: number) => setPins((p) => {
    const at = p.indexOf(code);
    const next: [number | null, number | null] = [...p];
    if (at >= 0) { next[at] = null; return next; }
    // La carte s'épingle là où sa fiche est affichée ; sinon sur le côté libre ; sinon elle remplace.
    const slot = next[hoverSide] === null ? hoverSide : next[1 - hoverSide] === null ? 1 - hoverSide : hoverSide;
    next[slot] = code;
    return next;
  });
  const me = board.me;
  const opp = (1 - me) as 0 | 1;
  // Avant le premier tour (pile ou face) : personne n'a la main.
  const myTurn = board.turn > 0 && board.turnPlayer === me;
  zoomActions.current = (code) => {
    const meta = cards.get(code);
    if (!meta) return [];
    const pinned = pins.includes(code);
    const out: ZoomAction[] = [{ label: pinned ? "Désépingler la fiche" : "Épingler la fiche", icon: pinned ? "unpin" : "pin", run: () => togglePin(code) }];
    if (isExtraType(meta.type)) out.push({ label: "Matériaux et ce que j'ai", icon: "materials", run: () => setLinksOf(code) });
    else {
      const n = linkedExtra(meta, myExtra(board, cards)).length;
      out.push({ label: n ? `Monstres liés de l'Extra Deck (${n})` : "Aucun monstre lié dans l'Extra Deck", icon: "links", disabled: n === 0, run: () => setLinksOf(code) });
    }
    return out;
  };

  // Demandes sans affichage dédié sur le plateau : le panneau de réponse s'ouvre au centre du terrain.
  const onBoardUi = !request || request.type === OcgMessageType.SELECT_IDLECMD || request.type === OcgMessageType.SELECT_BATTLECMD
    || request.type === OcgMessageType.SELECT_CHAIN || request.type === OcgMessageType.SELECT_EFFECTYN
    || request.type === OcgMessageType.SELECT_YESNO || request.type === OcgMessageType.SELECT_PLACE
    || request.type === OcgMessageType.SELECT_DISFIELD || isCardPick;
  // Réponse « non » des demandes facultatives (activer un effet, enchaîner, confirmer) : déclenchée aussi au clic droit.
  const declineResponse: DuelResponse | null =
    request?.type === OcgMessageType.SELECT_EFFECTYN ? { type: OcgResponseType.SELECT_EFFECTYN, yes: false } as DuelResponse
    : request?.type === OcgMessageType.SELECT_YESNO ? { type: OcgResponseType.SELECT_YESNO, yes: false } as DuelResponse
    : request?.type === OcgMessageType.SELECT_CHAIN && !request.forced ? { type: OcgResponseType.SELECT_CHAIN, index: null }
    : null;
  // Barre de décision unique (enchaîner, activer un effet, oui / non) : une ligne entre les deux terrains.
  const decision: { context: string; question: string; actions: Action[]; no: string } | null = (() => {
    if (request?.type === OcgMessageType.SELECT_CHAIN) {
      return {
        context: [...state.log].reverse().find((e) => e.kind !== "phase")?.text ?? "",
        question: request.forced ? "Vous devez activer un effet" : "Répondre ? Cliquez sur une carte qui brille",
        actions: otherActions, no: "Laisser passer",
      };
    }
    if (request?.type === OcgMessageType.SELECT_EFFECTYN) {
      const effect = request.description >> 20n ? describeEffect(request.description, cards, "") : "";
      return {
        context: effect || "Effet facultatif",
        question: `Activer l'effet de « ${cardName(request.code, cards)} » ?`,
        actions: [{ label: "Activer", tone: "primary", response: { type: OcgResponseType.SELECT_EFFECTYN, yes: true } as DuelResponse }], no: "Non",
      };
    }
    if (request?.type === OcgMessageType.SELECT_YESNO) {
      const t = yesNoText(request.description, cards);
      return {
        context: t.context, question: t.question,
        actions: [{ label: t.yes, tone: "primary", response: { type: OcgResponseType.SELECT_YESNO, yes: true } as DuelResponse }], no: t.no,
      };
    }
    return null;
  })();
  const dialog = state.status === "playing" && request && !onBoardUi ? (
    <div className="boarddialog">
      <PromptPanel
        request={request} hint={state.hint} retry={state.retry} cards={cards}
        globalActions={otherActions} choices={state.choices} requestId={state.requestId} selected={selected} placesChosen={places.length}
        onToggle={toggle} onRespond={send} onGlobal={act} onAutoPlace={autoPlace} onHover={setHover}
      />
    </div>
  ) : null;
  const sum = request?.type === OcgMessageType.SELECT_SUM ? request : null;
  const sumValue = (amount: number) => (amount >>> 16 ? `${amount & 0xffff} ou ${amount >>> 16}` : `${amount & 0xffff}`);
  const unselect = request?.type === OcgMessageType.SELECT_UNSELECT_CARD ? request : null;

  return (
    <div className="duel" onClick={(e) => { if ((e.target as HTMLElement).closest(".card, .menu") === null) setOpenMenu(null); }}
      onContextMenu={(e) => {
        const target = e.target as HTMLElement;
        const onCardEl = target.closest(".card") !== null;
        // Clic droit sur le plateau (hors d'une carte) pendant une demande « activer ou pas ? » : répond non, pour passer vite.
        // Pas ailleurs (journal, fiches…), pour garder le menu du navigateur là où on copie du texte.
        if (!onCardEl && declineResponse && !usingTouch() && target.closest(".duel__board")) { e.preventDefault(); send(declineResponse); return; }
        if (!onCardEl || hover === null || !cards.has(hover)) return;
        e.preventDefault();
        setCtxMenu({ code: hover, x: e.clientX, y: e.clientY });
      }}>
      <main className="duel__board" ref={boardRef}>
        <div className="lpcorner lpcorner--opp">
          <LpBox player={opp} label={names ? names.opp : online ? online.oppName : "IA"} lp={board.players[opp].lp} active={board.turn > 0 && !myTurn} hand={board.players[opp].hand.length}
            turn={`Tour ${board.turn} · ${names ? `${names.opp} joue` : online ? `${online.oppName} joue` : "l'IA joue"}`}
            clock={online?.clock.opp ?? null} clockTotal={online?.clock.total} thinking={!!online && state.waiting} bubble={online?.bubbles.opp ?? watch?.bubbles.opp ?? null} offline={!!online && !online.oppOnline} />
        </div>
        <div className="lpcorner lpcorner--me">
          <LpBox player={me} label={names?.me ?? "Vous"} lp={board.players[me].lp} active={myTurn} turn={`Tour ${board.turn} · ${names ? `${names.me} joue` : "à vous"}`}
            hand={watch ? board.players[me].hand.length : undefined}
            clock={online?.clock.me ?? aiClock?.me ?? null} clockTotal={online?.clock.total ?? aiClock?.total} thinking={(!!online || aiClock?.me != null) && !!request} bubble={online?.bubbles.me ?? watch?.bubbles.me ?? null} />
          {online && state.status === "playing" && <OnlineBar online={online} />}
        </div>
        {online && !online.oppOnline && state.status === "playing" && <NetBanner online={online} />}
        {online && online.watchers.length > 0 && <Watchers names={online.watchers} />}
        <PixiBoard
          board={board} cards={cards} actions={commands?.byCard ?? new Map()} selectable={selectable} places={placeMap}
          openMenu={openMenu} onCard={onCard} plain={!!lesson} spotlight={spotlight}
          onPlace={(r) => pickPlace({ player: r.controller, location: r.location as SelectFieldPlace["location"], sequence: r.sequence })}
          onAction={(a: Action) => send(a.response)}
          onDrop={(a: Action, r: CardRef, position?: number | null) => {
            dropPlace.current = { player: r.controller, location: r.location as SelectFieldPlace["location"], sequence: r.sequence };
            dropPosition.current = position ?? null;
            send(a.response);
          }}
          onPile={(player, kind) => setPile({ player, kind })} onHover={setHover} onHoverCounters={setHoverCounters}
          onReady={() => setBoardReady(true)}
          phaseBar={<PhaseTrack phase={board.phase} myTurn={myTurn} actions={phaseActions} onAction={act}
            extra={request?.type === OcgMessageType.SELECT_IDLECMD || request?.type === OcgMessageType.SELECT_BATTLECMD ? otherActions : []} />}
        />
        {decision && (
          <div className="boardprompt decisionbar" role="group" aria-label={decision.question}>
            {decision.context && <span className="decisionbar__ctx">{decision.context}</span>}
            <span className="decisionbar__q">{decision.question}</span>
            {decision.actions.map((a, i) => <button key={i} className="btn btn--primary" onClick={() => act(a)}><ActionLabel label={a.label} /></button>)}
            {declineResponse && (
              <button className="btn decisionbar__no" title="Raccourci : clic droit" onClick={() => send(declineResponse)}>
                {decision.no}
                {!usingTouch() && (
                  <span className="decisionbar__key">
                    <svg width="11" height="14" viewBox="0 0 11 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><rect x="0.7" y="0.7" width="9.6" height="12.6" rx="4.8" /><path d="M5.5 .7v5H10.3" fill="currentColor" /></svg>
                    clic droit
                  </span>
                )}
              </button>
            )}
          </div>
        )}
        {pickOnBoard && (selection || unselect) && (
          <div className="boardprompt">
            <span className="boardprompt__title">{hintText(state.hint, "Choisissez")}</span>
            {selection && !selection.single && <span className="boardprompt__progress">{selection.progress}</span>}
            {selection && !(selection.single && directPick) && (
              <button className="btn btn--primary" disabled={!selection.ok} onClick={() => send(selection.submit)}>Valider</button>
            )}
            {selection?.cancel && <button className="btn" onClick={() => send(selection.cancel!)}>Annuler</button>}
            {unselect?.can_finish && <button className="btn btn--primary boardprompt__finish" onClick={() => send({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null })}>Terminer</button>}
            {unselect?.can_cancel && !unselect.can_finish && <button className="btn" onClick={() => send({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null })}>Annuler</button>}
          </div>
        )}
        {(request?.type === OcgMessageType.SELECT_PLACE || request?.type === OcgMessageType.SELECT_DISFIELD) && (
          <div className="boardprompt">
            <span className="boardprompt__title">
              {hintText(state.hint, request.count > 1 ? `Choisissez ${request.count} zones` : "Choisissez une zone")}
            </span>
            {request.count > 1 && <span className="boardprompt__progress">{places.length}/{request.count}</span>}
            <button className="btn" onClick={autoPlace}>Au plus simple</button>
          </div>
        )}
        {pickInModal && request && options && (
          <PickModal request={request} title={hintText(state.hint, "Choisissez")} options={options} cards={cards}
            picked={(i) => unselect ? i >= unselect.select_cards.length : selected.includes(i)}
            selection={selection} onPick={toggle} onRespond={send} onHover={setHover}
            extra={sum ? (i) => <span className="pickmodal__value">{sumValue(sum.selects[i]!.amount)}</span> : undefined}
            coach={lesson && coaching?.focus.length ? (i) => coaching.focus.some((f) => refKey(f) === refKey(options[i]!)) : undefined} />
        )}
        {dialog}
        {/* Tant que le terrain n'est pas dessiné : un voile de chargement, plutôt que les phases et les LP seuls. */}
        <div className={`boardloading${boardReady ? " boardloading--done" : ""}`} aria-hidden={boardReady}>
          <span className="spinner" /> Préparation du terrain…
        </div>
        <div className="retrytoast"><StatusBox status={state.status} request={request} retry={state.retry} /></div>
      </main>
      {pins.map((code, side) => code !== null && (
        <div key={side} className={`hovercard hovercard--pinned hovercard--${side ? "right" : "left"}`}>
          <div className="hovercard__box">
            <div className="hovercard__pin">
              <span>Épinglée</span>
              <button onClick={() => togglePin(code)} title="Désépingler"><PinOff size={14} aria-hidden /></button>
            </div>
            <CardSheet code={code} cards={cards} compact tips={lesson ? true : undefined} />
          </div>
        </div>
      ))}
      {hoverShown && (
        <FloatingCard anchor={hoverAnchor.current} inHand={hoverInHand.current} taken={[pins[0] != null, pins[1] != null]}>
          <CardSheet code={hover} cards={cards} compact track={hoverAnchor.current} tips={lesson ? true : undefined} />
          {!!hoverCounters?.length && (
            <div className="hovercard__counters">
              {hoverCounters.map((c) => (
                <span key={c.type}><i style={{ background: `#${counterColor(c.type).toString(16).padStart(6, "0")}` }} />{counterLabel(c)}</span>
              ))}
            </div>
          )}
          <div className="hovercard__hint">Clic droit : épingler, monstres liés…</div>
        </FloatingCard>
      )}
      <LogPanel entries={replay ? replay.log : state.log} onHover={setHover} onOpenChange={setLogOpen} oppName={names?.opp ?? online?.oppName} meName={names?.me}
        pick={replay?.pick} defaultOpen={!!names && window.innerWidth > 1100} />
      {ctxMenu && (() => {
        const meta = cards.get(ctxMenu.code)!;
        const extraCard = isExtraType(meta.type);
        const n = extraCard ? 0 : linkedExtra(meta, myExtra(board, cards)).length;
        const close = () => setCtxMenu(null);
        return (
          <div className="ctxmenu" style={{ left: Math.min(ctxMenu.x, window.innerWidth - 270), top: Math.min(ctxMenu.y, window.innerHeight - 110) }}>
            <div className="ctxmenu__title">{meta.name}</div>
            <button onClick={() => { togglePin(ctxMenu.code); close(); }}>
              {pins.includes(ctxMenu.code) ? <><PinOff {...ICON} />Désépingler la fiche</> : <><Pin {...ICON} />Épingler la fiche</>}
            </button>
            {extraCard
              ? <button onClick={() => { setLinksOf(ctxMenu.code); close(); }}><Puzzle {...ICON} />Matériaux et ce que j'ai</button>
              : <button disabled={n === 0} onClick={() => { setLinksOf(ctxMenu.code); close(); }}>
                  <Link2 {...ICON} />{n ? `Monstres liés de l'Extra Deck (${n})` : "Aucun monstre lié dans l'Extra Deck"}
                </button>}
          </div>
        );
      })()}
      {linksOf !== null && <LinkModal code={linksOf} board={board} cards={cards} onClose={() => setLinksOf(null)} onHover={setHover} />}

      {coin}
      {pile && <PileModal board={board} pile={pile} cards={cards} onClose={() => setPile(null)} onHover={setHover} />}
      {state.status === "ended" && state.result && online && <OnlineResult online={online} result={state.result} me={me} />}
      {state.status === "ended" && watch?.result}
      {chapterList.length > 0 && !(lessonFinished && doneShown) && (
        <ChapterMap names={chapterList.map((c) => c.name)} current={lessonFinished ? chapterList.length : chapterIdx}
          done={chapterDone === null ? null : { n: chapterDone + 1, name: chapterList[chapterDone]!.name, next: chapterList[chapterDone + 1]?.name }} />
      )}
      {lesson && lessonFinished && doneShown && (() => {
        const next = nextLesson(lesson.lesson.id);
        return <LessonDone title={lesson.lesson.title} next={next?.title} onNext={() => next && lesson.onNext(next)}
          onDuel={lesson.lesson.group === "guide" ? lesson.onDuel : undefined} onRetry={lesson.onRetry} onMenu={lesson.onMenu} />;
      })()}
      {lesson && !lessonFinished && step && (explaining || coaching || blocked) && (
        <CoachBubble lesson={chapter ? `Chapitre ${chapter.n} · ${chapter.name}` : epilogue ?? lesson.lesson.title}
          step={chapter ? stepIdx - chapter.start : epilogue ? stepIdx - chapterList[chapterList.length - 1]!.end : stepIdx}
          total={chapter ? chapter.end - chapter.start : epilogue ? steps.length - chapterList[chapterList.length - 1]!.end : steps.length} title={step.title} text={step.text} wrong={wrong}
          dim={openMenu === null}
          anchors={(coaching?.focus ?? []).filter((c) => onBoard(c.location)).map((c) => `[data-ref="${c.controller}-${c.location}-${c.sequence}"]`)}
          targets={[
            // Carte de l'Extra Deck : son bouton « Invocation Spéciale : … » sous la piste des phases.
            ...(coaching?.focus ?? []).filter((c) => !onBoard(c.location) && request?.type === OcgMessageType.SELECT_IDLECMD)
              .flatMap((c) => { const code = request?.type === OcgMessageType.SELECT_IDLECMD && request.special_summons.find((x) => x.location === c.location && x.sequence === c.sequence)?.code; return code ? [`.phasebar__extra [data-code="${code}"]`] : []; }),
            ...(coaching?.phase ? [`.phase[data-phase="${coaching.phase}"]`] : []),
            ...(coaching?.pass ? [".decisionbar__no, .boardprompt__finish"] : []),
            ...(step.focus && board ? focusSelectors(step.focus, board.me) : []),
          ]}
          onNext={explaining ? () => setStepIdx((i) => i + 1) : undefined} onQuit={lesson.onMenu} />
      )}
      {state.status === "ended" && state.result && !online && !watch && !lessonFinished && (
        <div className="overlay">
          <div className={`overlay__box result ${state.result.winner === null ? "result--draw" : state.result.winner === me ? "result--win" : "result--lose"}`}>
            <h2>{state.result.winner === null ? "Match nul" : state.result.winner === me ? "Victoire !" : "Défaite"}</h2>
            {aiClock?.timedOut && <p>Temps écoulé : votre chrono est arrivé à zéro.</p>}
            <p>Tour {state.result.turns} · LP {state.result.lp[me]} contre {state.result.lp[opp]}</p>
            <div className="prompt__buttons">
              <button className="btn btn--primary" onClick={onReplay}><RotateCcw {...ICON} />Rejouer</button>
              <button className="btn" onClick={onSetup}><Layers {...ICON} />Changer de decks</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const PHASES: { ids: number[]; short: string; name: string; key?: PhaseKey }[] = [
  { ids: [OcgPhase.DRAW], short: "DP", name: "Draw" },
  { ids: [OcgPhase.STANDBY], short: "SP", name: "Standby" },
  { ids: [OcgPhase.MAIN1], short: "M1", name: "Main 1" },
  { ids: [OcgPhase.BATTLE_START, OcgPhase.BATTLE_STEP, OcgPhase.DAMAGE, OcgPhase.DAMAGE_CAL, OcgPhase.BATTLE], short: "BP", name: "Battle", key: "bp" },
  { ids: [OcgPhase.MAIN2], short: "M2", name: "Main 2", key: "m2" },
  { ids: [OcgPhase.END], short: "EP", name: "End", key: "ep" },
];

type PhaseKey = "bp" | "m2" | "ep";

/** Repère les changements de phase parmi les actions globales (ils vont sur la piste des phases). */
function phaseKey(a: Action): PhaseKey | null {
  const r = a.response;
  if (r.type === OcgResponseType.SELECT_IDLECMD) {
    if (r.action === SelectIdleCMDAction.TO_BP) return a.skipBattle ? "m2" : "bp";
    if (r.action === SelectIdleCMDAction.TO_EP) return "ep";
  }
  if (r.type === OcgResponseType.SELECT_BATTLECMD) {
    if (r.action === SelectBattleCMDAction.TO_M2) return "m2";
    if (r.action === SelectBattleCMDAction.TO_EP) return "ep";
  }
  return null;
}

/** Barre des phases (entre le terrain et la main) : la phase en cours brille, les phases accessibles sont des boutons. */
function PhaseTrack({ phase, myTurn, actions, onAction, extra }: {
  phase: number; myTurn: boolean;
  actions: Partial<Record<PhaseKey, Action>>; onAction(a: Action): void;
  /** Actions des cartes hors terrain (cimetière, bannies, Extra Deck…). */
  extra: Action[];
}) {
  const current = PHASES.findIndex((p) => p.ids.includes(phase));
  return (
    <div className={`phasebar ${myTurn ? "phases--me" : "phases--opp"}`}>
      <div className="phases__track">
        {PHASES.map((p, i) => {
          const action = p.key ? actions[p.key] : undefined;
          const state = i === current ? "is-current" : i < current ? "is-past" : "";
          // La phase en cours change de clé à chaque changement : son animation d'arrivée rejoue.
          const key = i === current ? `${p.short}-now-${myTurn}` : p.short;
          return action ? (
            <button key={key} data-phase={p.key} className={`phase phase--go ${state}`} onClick={() => onAction(action)}
              title={p.key === "ep" ? "Terminer le tour"
                : p.key === "m2" && phase === OcgPhase.MAIN1 ? "Entrer en Battle Phase sans attaquer, puis Main Phase 2 (on ne peut pas sauter la Battle Phase)"
                : `Passer en ${p.name} Phase`}>
              <span className="phase__short">{p.short}</span><span className="phase__name">{p.key === "ep" ? "Fin du tour" : p.name}</span>
            </button>
          ) : (
            <div key={key} className={`phase ${state}`}>
              <span className="phase__short">{p.short}</span><span className="phase__name">{p.name}</span>
            </div>
          );
        })}
      </div>
      {extra.length > 0 && (
        <div className="phasebar__extra">
          {extra.map((a, i) => <button key={i} className="btn btn--primary" data-code={a.code} onClick={() => onAction(a)}><ActionLabel label={a.label} /></button>)}
        </div>
      )}
    </div>
  );
}

/** Panneau latéral : seulement l'état (qui doit jouer) ; les réponses se font sur le terrain. */
function StatusBox({ status, request, retry }: { status: string; request: unknown; retry: boolean }) {
  // L'état (à vous / l'IA joue) est affiché au-dessus de la main ; ici seulement un refus du moteur.
  if (status !== "playing" || !request || !retry) return null;
  return <div className="prompt"><div className="prompt__retry">Choix refusé par le moteur, recommencez.</div></div>;
}

function LpBox({ label, lp, active, hand, player, turn, clock = null, clockTotal = 0, thinking = false, bubble = null, offline = false }: {
  label: string; lp: number; active: boolean; hand?: number; player: number; turn: string;
  /** Chrono du tour (secondes restantes, durée totale), réflexion en cours, réaction affichée, joueur déconnecté. */
  clock?: number | null; clockTotal?: number; thinking?: boolean; bubble?: { text: string; key: number } | null; offline?: boolean;
}) {
  // Variation de LP affichée quelques secondes (« −1900 » en rouge, « +1000 » en vert).
  const prev = useRef(lp);
  const [delta, setDelta] = useState<{ value: number; id: number } | null>(null);
  useEffect(() => {
    if (lp !== prev.current) setDelta({ value: lp - prev.current, id: Date.now() });
    prev.current = lp;
  }, [lp]);
  useEffect(() => {
    if (!delta) return;
    const t = setTimeout(() => setDelta(null), 1800);
    return () => clearTimeout(t);
  }, [delta]);
  const shown = useCountUp(lp);
  return (
    <div data-lp={player} className={`lp ${active ? "lp--active" : ""} ${delta ? (delta.value < 0 ? "lp--hit" : "lp--heal") : ""} ${clock !== null && thinking && clockLevel(clock, clockTotal || clock) === "danger" ? "lp--hurry" : ""}`}>
      <span className="lp__label">
        {offline && <span className="lp__offline" title="Déconnecté" />}{label}{hand !== undefined && <small className="lp__hand">{hand} en main</small>}
      </span>
      {bubble && <span key={bubble.key} className="lp__bubble">{bubble.text}</span>}
      <div className="lp__main">
        <span className="lp__value"><span className="lp__ghost" aria-hidden>{"8".repeat(Math.max(4, String(shown).length))}</span><span className="lp__digits">{shown}</span></span>
        {clock !== null && <ClockRing left={clock} total={clockTotal || clock} running={thinking} />}
      </div>
      {delta && <span key={delta.id} className="lp__delta">{delta.value > 0 ? "+" : "−"}{Math.abs(delta.value)}</span>}
      {active && <span key={turn} className="lp__turn">{turn}</span>}
      {/* Jauge en 10 segments de 800 LP (un segment entamé reste allumé tant qu'il reste des LP). */}
      <div className="lp__bar" style={{ "--seg": lp > 4000 ? "var(--good)" : lp > 2000 ? "var(--warn)" : "var(--bad)" } as CSSProperties}>
        {Array.from({ length: 10 }, (_, i) => <i key={i} className={i < Math.ceil(Math.min(8000, lp) / 800) ? "is-on" : ""} />)}
      </div>
    </div>
  );
}


/** Niveau du chrono : « warn » sous le quart du temps (20 s au moins), « danger » dans les 10 dernières secondes. */
const clockLevel = (left: number, total: number) => (left <= 10 ? "danger" : left <= Math.max(20, total / 4) ? "warn" : "ok");

/** Chrono du tour : anneau qui se vide, chiffres au centre ; bleu, puis ambre, puis rouge qui bat. Grisé en pause. */
function ClockRing({ left, total, running }: { left: number; total: number; running: boolean }) {
  const R = 18;
  const C = 2 * Math.PI * R;
  const ratio = total > 0 ? Math.min(1, Math.max(0, left / total)) : 0;
  const level = clockLevel(left, total);
  const secs = Math.max(0, Math.ceil(left));
  return (
    <span className={`lpclock lpclock--${level} ${running ? "is-running" : ""}`} role="timer"
      title={running ? "Temps de réflexion restant pour ce tour" : "Chrono en pause (ce n'est pas à ce joueur de répondre)"}>
      <svg viewBox="0 0 44 44" aria-hidden>
        <circle className="lpclock__track" cx="22" cy="22" r={R} />
        <circle className="lpclock__arc" cx="22" cy="22" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - ratio)} />
      </svg>
      <span key={level === "danger" && running ? secs : undefined} className="lpclock__time">{secs >= 60 ? formatClock(secs) : secs}</span>
    </span>
  );
}

const formatClock = (s: number) => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

/** Spectateurs du duel : un œil et leur nombre, les noms au survol. */
function Watchers({ names }: { names: string[] }) {
  const list = names.length > 6 ? `${names.slice(0, 6).join(", ")} et ${names.length - 6} autres` : names.join(", ");
  return (
    <div className="watchers" title={`Spectateurs : ${list}`} aria-label={`${names.length} spectateur${names.length > 1 ? "s" : ""} : ${list}`}>
      <Eye size={14} aria-hidden />{names.length}
    </div>
  );
}

/** Duel en ligne : réactions rapides et abandon. */
function OnlineBar({ online }: { online: OnlineDuel }) {
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="onlinebar">
      <div className="onlinebar__emotes">
        <button className="onlinebar__btn" title="Réagir" onClick={() => setMenu(!menu)}><MessageCircle size={16} aria-hidden /></button>
        {menu && (
          <div className="onlinebar__menu" onMouseLeave={() => setMenu(false)}>
            {EMOTES.map((e) => <button key={e.id} onClick={() => { online.onEmote(e.id); setMenu(false); }}>{e.text}</button>)}
          </div>
        )}
      </div>
      {confirm ? (
        <span className="onlinebar__confirm">
          Abandonner ?
          <button className="btn btn--small btn--danger" onClick={() => { setConfirm(false); online.onForfeit(); }}>Oui</button>
          <button className="btn btn--small" onClick={() => setConfirm(false)}>Non</button>
        </span>
      ) : (
        <button className="onlinebar__btn" title="Abandonner le duel" onClick={() => setConfirm(true)}><Flag size={16} aria-hidden /></button>
      )}
    </div>
  );
}

/** Adversaire déconnecté : on attend son retour, puis on peut réclamer la victoire. */
function NetBanner({ online }: { online: OnlineDuel }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const left = online.oppLeftAt ? Math.max(0, DISCONNECT_GRACE - (now - online.oppLeftAt)) : DISCONNECT_GRACE;
  return (
    <div className="netbanner">
      <WifiOff size={16} aria-hidden />
      <span><b>{online.oppName}</b> s'est déconnecté·e. En attente de son retour…</span>
      {left > 0 || !online.canClaim
        ? <span className="netbanner__count">{formatClock(left / 1000)}</span>
        : <button className="btn btn--small btn--primary" onClick={online.onClaim}>Réclamer la victoire</button>}
    </div>
  );
}

function OnlineResult({ online, result, me }: { online: OnlineDuel; result: NonNullable<ReturnType<typeof useDuel>["state"]["result"]>; me: 0 | 1 }) {
  const win = result.winner === me;
  const draw = result.winner === null;
  const opp = online.oppName;
  const why: Record<EndReason, string> = {
    duel: `Tour ${result.turns} · LP ${result.lp[me]} contre ${result.lp[1 - me]}`,
    forfeit: win ? `${opp} a abandonné.` : "Vous avez abandonné.",
    timeout: win ? `Temps écoulé pour ${opp}.` : "Votre temps de réflexion est écoulé.",
    disconnect: win ? `${opp} ne s'est pas reconnecté·e.` : "Vous avez été déconnecté·e trop longtemps.",
  };
  const [mine, theirs] = online.rematch;
  return (
    <div className="overlay">
      <div className={`overlay__box result ${draw ? "result--draw" : win ? "result--win" : "result--lose"}`}>
        <h2>{draw ? "Match nul" : win ? "Victoire !" : "Défaite"}</h2>
        <p>{why[online.endReason ?? "duel"]}</p>
        {theirs && !mine && <p className="result__offer">{opp} propose une revanche !</p>}
        <div className="prompt__buttons">
          <button className="btn btn--primary" disabled={mine || !online.oppOnline} onClick={online.onRematch}>
            <RotateCcw {...ICON} />{mine ? `En attente de ${opp}…` : theirs ? "Accepter la revanche" : "Revanche"}
          </button>
          <button className="btn" onClick={online.onLeave}><LogOut {...ICON} />Quitter la partie</button>
        </div>
        {!online.oppOnline && <p className="result__note">{opp} a quitté la partie.</p>}
      </div>
    </div>
  );
}

function PileModal({ board, pile, cards, onClose, onHover }: {
  board: BoardState; pile: { player: 0 | 1; kind: PileKind }; cards: CardIndex; onClose(): void; onHover(code: number | null): void;
}) {
  const side = board.players[pile.player];
  const list = pile.kind === "grave" ? side.grave : pile.kind === "banished" ? side.banished : side.extra;
  const title = { grave: "Cimetière", banished: "Cartes bannies", extra: "Extra Deck" }[pile.kind];
  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay__box overlay__box--wide" onClick={(e) => e.stopPropagation()}>
        <h2>{title} {pile.player === board.me ? "(vous)" : "(adversaire)"}</h2>
        <div className="pilegrid">
          {[...list].reverse().map((c, i) => <CardView key={i} card={{ ...c, position: 1 }} cards={cards} onHover={onHover} />)}
        </div>
        <button className="btn" onClick={onClose}>Fermer</button>
      </div>
    </div>
  );
}

/**
 * Taille des cartes du plateau : la plus grande qui fait tenir la main adverse,
 * les 5 rangées de zones et votre main dans l'espace disponible.
 * Fixe --cw / --ch sur le conteneur (les deux, --ch étant dérivé à la racine).
 */
const HAND_TOUCH = 1.3;
function useCardSize() {
  const observer = useRef<ResizeObserver | null>(null);
  // Ref « callback » : le plateau n'apparaît qu'une fois le premier état reçu.
  return useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      if (window.innerWidth <= 1100) { for (const v of ["--cw", "--ch", "--hcw"]) el.style.removeProperty(v); return; }
      const { clientWidth: w, clientHeight: h } = el;
      // Au doigt, votre main est plus grande (HAND_TOUCH fois une carte du terrain).
      const k = window.matchMedia("(pointer: coarse)").matches ? HAND_TOUCH : 1;
      // Hauteur ≈ 5,7 hauteurs de carte (main adverse réduite + 5 rangées) + votre main + marges ;
      // largeur = 8 colonnes de zones (une zone fait une hauteur de carte, pour la position de défense).
      const ch = Math.min((h - 156) / (5.7 + k), (w - 120) / 8);
      const cw = Math.max(40, Math.min(150, ch / 1.46));
      el.style.setProperty("--cw", `${cw.toFixed(1)}px`);
      el.style.setProperty("--ch", `${(cw * 1.46).toFixed(1)}px`);
      el.style.setProperty("--hcw", `${(cw * k).toFixed(1)}px`);
    };
    observer.current = new ResizeObserver(fit);
    observer.current.observe(el);
    fit();
  }, []);
}

/**
 * Barre du haut compacte quand ses réglages ne tiennent pas (tablette, petite fenêtre) : ils passent dans un
 * menu « Réglages ». La largeur nécessaire est mesurée barre dépliée, puis comparée à la largeur disponible.
 * La classe est posée directement sur l'élément (pas par React) pour pouvoir remesurer sans clignotement.
 */
function useCompactBar(onBoard: boolean, online: boolean, close: () => void) {
  const ref = useRef<HTMLElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const apply = () => {
      // Mesurée à chaque fois : la barre devient un rail vertical pendant le duel en paysage, et redevient
      // horizontale en portrait.
      bar.classList.remove("topbar--compact", "topbar--tight");
      const compact = bar.scrollWidth > bar.clientWidth;
      bar.classList.toggle("topbar--compact", compact);
      if (!compact) closeRef.current();
      // Encore trop étroit (portrait) : onglets et boutons réduits.
      bar.classList.toggle("topbar--tight", compact && bar.scrollWidth > bar.clientWidth);
    };
    apply();
    const ro = new ResizeObserver(() => apply());
    ro.observe(bar);
    // Fermeture du menu au toucher ailleurs.
    const outside = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest?.(".topbar__tools, .topbar__more")) closeRef.current();
    };
    window.addEventListener("pointerdown", outside, true);
    return () => { ro.disconnect(); window.removeEventListener("pointerdown", outside, true); };
  }, [onBoard, online]);
  return ref;
}

/**
 * Fiche de survol aux places des deux fiches épinglées, centrée en hauteur.
 * Carte de la main (ou hors du plateau) : toujours au même endroit, à gauche (à droite si une fiche épinglée
 * occupe la gauche). Carte du terrain : du côté qui ne la cache pas (l'autre côté si la gauche la couvrirait).
 */
function FloatingCard({ anchor, inHand, taken, children }: { anchor: DOMRect | null; inHand: boolean; taken: [boolean, boolean]; children: ReactNode }) {
  let side: 0 | 1 = taken[0] && !taken[1] ? 1 : 0;
  if (!inHand && anchor) {
    const vw = window.innerWidth, w = Math.min(580, vw - 16);
    const covers = (s: 0 | 1) => (s === 0 ? anchor.left < 72 + w : anchor.right > vw - 18 - w);
    if (covers(side)) side = covers((1 - side) as 0 | 1) ? (anchor.left + anchor.width / 2 < vw / 2 ? 1 : 0) : (1 - side) as 0 | 1;
  }
  return <div className={`hovercard hovercard--float hovercard--${side ? "right" : "left"}`}><div className="hovercard__box">{children}</div></div>;
}

/** Valeur affichée qui « défile » jusqu'à la nouvelle valeur (compteur de LP). */
function useCountUp(value: number, ms = 600): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const origin = from.current;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const v = Math.round(origin + (value - origin) * (1 - (1 - k) ** 3));
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/** Étape de la leçon en cours, gardée avec la graine de sa partie (reprise après un rechargement). */
const STEP_KEY = "ygo.tutoriel.etape";
function savedStep(seed: number | undefined): number {
  try {
    const s = JSON.parse(localStorage.getItem(STEP_KEY) ?? "null") as { seed: number; step: number } | null;
    return s && seed !== undefined && s.seed === seed ? s.step : 0;
  } catch { return 0; }
}
function saveStep(seed: number, step: number) {
  try { localStorage.setItem(STEP_KEY, JSON.stringify({ seed, step })); } catch { /* stockage indisponible */ }
}

/** Ce que montre une étape de leçon : un sélecteur par forme entourée (une par joueur pour les zones). */
function focusSelectors(focus: NonNullable<LessonStep["focus"]>, me: number): string[] {
  const players = [me, 1 - me];
  // Chaque case entourée à part, sur sa vraie forme.
  const slots = (loc: number, seqs: number[]) => players.flatMap((p) => seqs.map((q) => `[data-ref="${p}-${loc}-${q}"]`));
  const pile = (loc: number) => players.map((p) => `[data-pile="${p}-${loc}"]`);
  switch (focus) {
    case "phases": return [".phases__track"];
    case "lp": return [".lpcorner--me", ".lpcorner--opp"];
    case "field": return players.map((p) => [OcgLocation.MZONE, OcgLocation.SZONE].flatMap((l) => [0, 1, 2, 3, 4].map((q) => `[data-ref="${p}-${l}-${q}"]`)).join(", "));
    case "hand": return [`[data-ref^="${me}-${OcgLocation.HAND}-"]`];
    case "monsters": return slots(OcgLocation.MZONE, [0, 1, 2, 3, 4]);
    case "spells": return slots(OcgLocation.SZONE, [0, 1, 2, 3, 4]);
    case "fieldzone": return slots(OcgLocation.SZONE, [5]);
    // Les deux Zones Monstre Extra sont partagées : chacune entourée à part.
    case "emz": return [5, 6].map((q) => players.map((p) => `[data-ref="${p}-${OcgLocation.MZONE}-${q}"]`).join(", "));
    case "deck": return pile(OcgLocation.DECK);
    case "grave": return pile(OcgLocation.GRAVE);
    case "banished": return pile(OcgLocation.REMOVED);
    case "extra": return pile(OcgLocation.EXTRA);
  }
}

/** Nouvelle version du jeu en ligne : proposer de recharger (un duel en cours reprend où il en était). */
function UpdateBanner() {
  const ready = useUpdateReady();
  const [hidden, setHidden] = useState(false);
  if (!ready || hidden) return null;
  return (
    <div className="updatebar" role="status">
      <span>Une nouvelle version du jeu est disponible.</span>
      <button className="btn btn--primary" onClick={() => location.reload()}>Mettre à jour</button>
      <button className="updatebar__close" title="Plus tard" onClick={() => setHidden(true)}><X size={14} aria-hidden /></button>
    </div>
  );
}
