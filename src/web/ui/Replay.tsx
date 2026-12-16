/**
 * Lecteur de replay : la partie est rejouée sur le vrai plateau, par un moteur à part (son propre worker, pour ne
 * jamais toucher au duel en cours), avec lecture, pause, étape par étape, tour par tour et vitesse.
 */
import { ChevronLeft, ChevronRight, Check, Eye, Link2, Pause, Play, SkipBack, SkipForward, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ICON } from "./icons.tsx";
import { Duel } from "./App.tsx";
import { CardZoom } from "./CardZoom.tsx";
import { useDuel } from "./useDuel.ts";
import { fetchReplay, fetchShared, opponentLabel, replayOptions, shareMatch, shareUrl, type MatchSummary, type ReplayData } from "./history.ts";
import type { Route } from "./router.ts";

const SPEEDS = [0.5, 1, 2, 4];
/** Pause entre deux étapes en lecture (ms, à vitesse ×1), après leurs animations. */
const STEP_PAUSE = 650;

type Loaded = { match: MatchSummary; replay: ReplayData; owner: string | null };

export function ReplayScreen({ id, token, navigate }: { id: number | null; token: string | null; navigate(r: Route): void }) {
  const duel = useDuel();
  const { state, loadReplay, seekReplay, revealReplay, setSpeed, endCoin } = duel;
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState(1);
  const [reveal, setReveal] = useState(true);
  const [shared, setShared] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  /** Dernier lien copié (tout le replay ou à partir d'un tour). */
  const [link, setLink] = useState<string | null>(null);
  /** Tour de départ demandé par le lien (?turn=N), appliqué une fois le replay prêt. */
  const startTurn = useRef(Number(new URLSearchParams(location.search).get("turn")) || 0);

  useEffect(() => {
    let live = true;
    const job = token ? fetchShared(token).then((r) => ({ ...r, owner: r.owner })) : fetchReplay(id!).then((r) => ({ ...r, owner: null }));
    job.then((r) => { if (live) { setData(r); setShared(r.match.shared ?? null); } }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [id, token]);

  // Moteur prêt et partie chargée : on lance la lecture.
  useEffect(() => {
    if (!data || state.status !== "setup") return;
    const { options, moves } = replayOptions(data.replay, data.match.kind);
    loadReplay(options, moves);
  }, [data, state.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const rp = state.replay;
  const last = rp ? rp.steps.length - 1 : 0;
  const pos = rp?.pos ?? -1;
  const turn = rp && pos >= 0 ? rp.steps[pos]!.turn : 0;
  /** Première étape de chaque tour (frise). */
  const turnStarts = useMemo(() => {
    const out: { turn: number; step: number }[] = [];
    rp?.steps.forEach((s, i) => { if (s.turn > 0 && out.at(-1)?.turn !== s.turn) out.push({ turn: s.turn, step: i }); });
    return out;
  }, [rp?.steps]);
  const lastTurn = turnStarts.at(-1)?.turn ?? 0;

  // Lecture : étape suivante une fois les animations de la précédente terminées.
  useEffect(() => {
    if (!playing || !rp || !rp.settled) return;
    if (rp.pos >= last) { setPlaying(false); return; }
    const t = setTimeout(() => seekReplay(rp.pos + 1, true), STEP_PAUSE / speed);
    return () => clearTimeout(t);
  }, [playing, rp?.pos, rp?.settled, speed, last]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (p: number) => { setPlaying(false); seekReplay(Math.max(0, Math.min(last, p)), false); };
  const step = (k: 1 | -1) => (k === 1 && rp?.settled && pos < last ? (setPlaying(false), seekReplay(pos + 1, true)) : go(pos + k));
  const turnStep = (k: 1 | -1) => {
    const cur = turnStarts.findIndex((t) => t.turn === turn);
    // Reculer : début du tour en cours, ou du précédent si on y est déjà.
    const target = k === 1 ? turnStarts[cur + 1]?.step ?? last
      : turnStarts[cur]?.step === pos ? turnStarts[Math.max(0, cur - 1)]?.step ?? 0 : turnStarts[cur]?.step ?? 0;
    go(target);
  };
  const toggle = () => {
    if (!rp) return;
    if (!playing && pos >= last) go(0);
    setPlaying(!playing);
  };

  // Raccourcis : espace (lecture), flèches (étape), Maj + flèches (tour).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, select, textarea")) return;
      if (e.key === " ") { e.preventDefault(); toggle(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); if (e.shiftKey) turnStep(1); else step(1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); if (e.shiftKey) turnStep(-1); else step(-1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Lien avec ?turn=N : on démarre au début de ce tour.
  useEffect(() => {
    if (!rp || rp.pos < 0 || !startTurn.current) return;
    const t = turnStarts.find((x) => x.turn >= startTurn.current);
    startTurn.current = 0;
    if (t && t.step > 0) go(t.step);
  }, [rp?.pos]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Copie le lien de partage : tout le replay, ou à partir du tour affiché (fromTurn). */
  const share = async (fromTurn: boolean) => {
    if (!data) return;
    setShareOpen(false);
    try {
      const t = token ?? shared ?? await shareMatch(data.match.id);
      if (!token) setShared(t);
      const url = shareUrl(t, fromTurn ? turn : undefined);
      // Retour discret sur le bouton ; le lien ne s'affiche que si la copie échoue.
      const ok = await (navigator.clipboard?.writeText(url).then(() => true, () => false) ?? Promise.resolve(false));
      setLink(ok ? null : url);
      if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2500); }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (error && !data) {
    return (
      <div className="replay replay--msg">
        <p className="setup__error"><TriangleAlert {...ICON} /> {error}</p>
        <button className="btn" onClick={() => navigate(token ? { page: "home" } : { page: "history" })}>{token ? "Accueil" : "Retour à l'historique"}</button>
      </div>
    );
  }
  if (!data) return <div className="center"><span className="spinner" /> Chargement du replay…</div>;

  const m = data.match;
  const opp = opponentLabel(m);
  const me = data.owner ?? "Vous";
  const title = m.result === "draw" ? `Match nul contre ${opp}` : `${m.result === "win" ? "Victoire" : "Défaite"}${data.owner ? ` de ${data.owner}` : ""} contre ${opp}`;
  const date = new Date(m.playedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="replay">
      <div className="replay__head">
        <button className="btn btn--small" onClick={() => navigate(token ? { page: "home" } : { page: "history" })}>
          <ChevronLeft {...ICON} />{token ? "Accueil" : "Historique"}
        </button>
        <div className="replay__title">
          <b>Replay · {title}</b>
          <span><i className="hdot hdot--me" />{m.myDeck} contre <i className="hdot hdot--opp" />{m.oppDeck} · {date}</span>
        </div>
        <label className="replay__reveal" title="Main de l'adversaire visible ; ses cartes posées restent face verso, mais leur fiche s'affiche au survol">
          <input type="checkbox" checked={reveal} onChange={(e) => { setReveal(e.target.checked); revealReplay(e.target.checked); }} />
          <Eye {...ICON} />Cartes de l'adversaire
        </label>
        <div className="replay__sharewrap">
          <button className={`btn btn--small${copied ? " replay__copied" : ""}`} onClick={() => setShareOpen((o) => !o)} aria-expanded={shareOpen} aria-live="polite"
            title="Copier un lien : la personne qui l'ouvre peut revoir cette partie, sans compte">
            {copied ? <><Check {...ICON} />Lien copié</> : <><Link2 {...ICON} />Partager</>}
          </button>
          {shareOpen && (
            <div className="replay__sharemenu" role="menu">
              <button role="menuitem" onClick={() => void share(false)}>Partager le replay</button>
              <button role="menuitem" disabled={turn <= 1} onClick={() => void share(true)}>Partager à partir du tour {turn || 1}</button>
            </div>
          )}
        </div>
      </div>
      {link && (
        <div className="replay__share">
          <span>Copiez ce lien :</span>
          <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Lien de partage du replay" />
        </div>
      )}
      {rp?.error && <p className="replay__warn"><TriangleAlert {...ICON} /> {rp.error}</p>}

      <div className="replay__board">
        {state.status === "error" ? <div className="center error"><TriangleAlert {...ICON} /> {state.error}</div>
          : state.status === "loading" || !rp
          ? <div className="center"><span className="spinner" /> Préparation du replay…</div>
          : <Duel state={state} respond={() => {}} onCoinDone={endCoin} onReplay={() => {}} onSetup={() => {}} manualZones={false}
              replay={{ me, opp, log: rp.log, pick: { past: state.log.length, onPick: (i) => go(rp.steps.findIndex((s) => s.log > i)) } }} />}
      </div>

      <CardZoom cards={state.cards} />
      <div className="replay__bar">
        <div className="replay__track">
          <div className="replay__rail"><div className="replay__fill" style={{ width: `${last > 0 ? (Math.max(0, pos) / last) * 100 : 0}%` }} /></div>
          {turnStarts.map((t) => (
            <button key={t.turn} className={`replay__turn ${t.turn <= turn ? "is-past" : ""}`} style={{ left: `${last > 0 ? (t.step / last) * 100 : 0}%` }}
              onClick={() => go(t.step)} title={`Aller au tour ${t.turn}`} aria-label={`Aller au tour ${t.turn}`}>{t.turn}</button>
          ))}
        </div>
        <div className="replay__controls">
          <span className="replay__where">Tour <b>{turn}</b>{lastTurn ? ` / ${lastTurn}` : ""} · étape {Math.max(0, pos) + 1} / {last + 1}</span>
          <div className="replay__buttons">
            <button className="rbtn" onClick={() => turnStep(-1)} title="Tour précédent (Maj + ←)" aria-label="Tour précédent"><SkipBack {...ICON} /></button>
            <button className="rbtn" onClick={() => step(-1)} title="Étape précédente (←)" aria-label="Étape précédente"><ChevronLeft {...ICON} /></button>
            <button className="rbtn rbtn--play" onClick={toggle} title="Lecture / pause (espace)" aria-label={playing ? "Pause" : "Lecture"}>
              {playing ? <Pause size={22} aria-hidden /> : <Play size={22} aria-hidden />}
            </button>
            <button className="rbtn" onClick={() => step(1)} title="Étape suivante (→)" aria-label="Étape suivante"><ChevronRight {...ICON} /></button>
            <button className="rbtn" onClick={() => turnStep(1)} title="Tour suivant (Maj + →)" aria-label="Tour suivant"><SkipForward {...ICON} /></button>
          </div>
          <div className="replay__speed" role="group" aria-label="Vitesse">
            {SPEEDS.map((v) => (
              <button key={v} className={v === speed ? "is-on" : ""} aria-pressed={v === speed}
                onClick={() => { setSpeedState(v); setSpeed(v); }}>×{String(v).replace(".", ",")}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
