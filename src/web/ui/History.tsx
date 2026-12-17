/** Historique des parties (compte connecté) : filtres, bilan, liste avec replays, statistiques. */
import { ChevronLeft, ChevronRight, LogIn, Play, Timer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ICON } from "./icons.tsx";
import { openLogin, useAccount } from "./account.ts";
import { durationText, fetchMatches, opponentLabel, type MatchSummary } from "./history.ts";
import type { Route } from "./router.ts";

type KindFilter = "all" | "ai" | "online";
type Period = "7" | "30" | "all";
type Sort = "recent" | "long" | "losses" | "opponent";

const RESULT_LABEL = { win: "Victoire", loss: "Défaite", draw: "Nul" } as const;
const RESULT_LETTER = { win: "V", loss: "D", draw: "N" } as const;
const DAY = 86_400_000;

export function HistoryPage({ navigate }: { navigate(r: Route): void }) {
  const account = useAccount();
  const [matches, setMatches] = useState<MatchSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<KindFilter>("all");
  const [period, setPeriod] = useState<Period>("all");
  const [deck, setDeck] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (account.status !== "user") return;
    let live = true;
    fetchMatches().then((m) => { if (live) setMatches(m); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [account.status]);

  // Période et deck d'abord ; le type d'adversaire ensuite (les onglets affichent leur nombre de parties).
  const base = useMemo(() => {
    const since = period === "all" ? 0 : Date.now() - Number(period) * DAY;
    return (matches ?? []).filter((m) => m.playedAt >= since && (!deck || m.myDeck === deck));
  }, [matches, period, deck]);
  const list = useMemo(() => base.filter((m) => kind === "all" || m.kind === kind), [base, kind]);
  const sorted = useMemo(() => {
    const out = [...list];
    if (sort === "long") out.sort((a, b) => (b.turns ?? 0) - (a.turns ?? 0) || b.playedAt - a.playedAt);
    else if (sort === "losses") out.sort((a, b) => rank(a) - rank(b) || b.playedAt - a.playedAt);
    else if (sort === "opponent") out.sort((a, b) => opponentLabel(a).localeCompare(opponentLabel(b)) || b.playedAt - a.playedAt);
    return out;
  }, [list, sort]);
  const decks = useMemo(() => [...new Set((matches ?? []).map((m) => m.myDeck))].sort((a, b) => a.localeCompare(b)), [matches]);
  const stats = useMemo(() => computeStats(list), [list]);
  // Retour à la première page dès qu'un filtre ou le tri change.
  useEffect(() => setPage(0), [kind, period, deck, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const rows = sorted.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  if (account.status === "checking") return <div className="center"><span className="spinner" /> Chargement…</div>;
  if (account.status !== "user") {
    return (
      <div className="hist">
        <div className="hist__gate">
          <img className="hist__badge hist__badge--big" src="/brand/badge.png" alt="" />
          <h2>Historique des parties</h2>
          <p>Connectez-vous pour garder vos parties, voir vos statistiques et revoir vos duels.</p>
          <button className="hbtn hbtn--gold" onClick={() => openLogin()}><LogIn {...ICON} />Se connecter</button>
        </div>
      </div>
    );
  }

  const tabs: [KindFilter, string][] = [["all", "Toutes"], ["ai", "Contre l'IA"], ["online", "En ligne"]];
  return (
    <div className="hist">
      <div className="hist__head">
        <div className="hist__headl">
          <img className="hist__badge" src="/brand/badge.png" alt="" />
          <div>
          <p className="home__eyebrow">Votre parcours</p>
          <h2 className="hist__title">Historique</h2>
          <p className="hist__lead">Vos parties terminées, contre l'IA et en ligne, avec leur replay.</p>
          </div>
        </div>
        <div className="hist__filters">
          <label>Période
            <select value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
              <option value="all">Depuis toujours</option><option value="30">30 derniers jours</option><option value="7">7 derniers jours</option>
            </select>
          </label>
          <label>Deck
            <select value={deck} onChange={(e) => setDeck(e.target.value)}>
              <option value="">Tous mes decks</option>
              {decks.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="seg hist__tabs" role="group" aria-label="Type d'adversaire">
        <div className="seg__opts">
          {tabs.map(([id, label]) => (
            <button key={id} className={kind === id ? "is-on" : ""} onClick={() => setKind(id)}>
              {label} <span className="hist__count">{base.filter((m) => id === "all" || m.kind === id).length}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <p className="setup__error">{error}</p>}
      {!matches && !error && <div className="center"><span className="spinner" /> Chargement des parties…</div>}
      {matches && matches.length === 0 && (
        <div className="hist__empty">
          <img className="hist__badge hist__badge--big" src="/brand/badge.png" alt="" />
          <p>Aucune partie pour l'instant. Vos prochains duels, contre l'IA ou en ligne, apparaîtront ici.</p>
          <button className="hbtn hbtn--gold" onClick={() => navigate({ page: "setup" })}>Lancer un duel</button>
        </div>
      )}

      {matches && matches.length > 0 && (
        <>
          <section className="hist__kpis" aria-label="Bilan">
            <div className="hkpi">
              <span className="hkpi__label">Parties</span>
              <b className="hkpi__big">{stats.total}</b>
              <span className="hkpi__text">{stats.wins} V · {stats.losses} D · {stats.draws} N</span>
            </div>
            <div className="hkpi">
              <span className="hkpi__label">Taux de victoire</span>
              <b className="hkpi__big hkpi__big--gold">{stats.total ? `${pct(stats.wins, stats.total)} %` : "—"}</b>
              <div className="hbar"><div style={{ width: `${pct(stats.wins, stats.total)}%` }} /></div>
              <span className="hkpi__text">{stats.first.n ? `En commençant : ${pct(stats.first.w, stats.first.n)} %` : " "}</span>
            </div>
            <div className="hkpi">
              <span className="hkpi__label">Série en cours</span>
              <b className="hkpi__big">{streakText(stats.streak)}</b>
              <span className="hkpi__text">Record : {stats.best} victoire{stats.best > 1 ? "s" : ""} d'affilée</span>
            </div>
            <div className="hkpi">
              <span className="hkpi__label">Durée moyenne</span>
              <b className="hkpi__big">{stats.avgDuration === null ? (stats.avgTurns === null ? "—" : `${stats.avgTurns} tours`) : durationText(stats.avgDuration)}</b>
              <span className="hkpi__text">
                {[stats.avgDuration !== null && stats.avgTurns !== null ? `${stats.avgTurns} tours` : null,
                  stats.longest !== null ? `la plus longue : ${durationText(stats.longest)}` : null].filter(Boolean).join(" · ") || " "}
              </span>
            </div>
          </section>

          <div className="hist__main">
            <section className="hist__list" aria-label="Parties">
              <div className="hist__listhead">
                <h3>Parties</h3>
                <label>Trier
                  <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                    <option value="recent">Plus récentes</option><option value="long">Plus longues</option>
                    <option value="losses">Défaites d'abord</option><option value="opponent">Par adversaire</option>
                  </select>
                </label>
              </div>
              {sorted.length === 0 ? <p className="hist__none">Aucune partie avec ces filtres.</p> : (
                <div className="hist__scroll">
                  <table className="htable">
                    <thead><tr>
                      <th scope="col">Résultat</th><th scope="col">Adversaire</th><th scope="col">Decks</th>
                      <th scope="col">Tours</th><th scope="col">Durée</th><th scope="col">Fin</th><th scope="col">Date</th><th scope="col"><span className="sr-only">Replay</span></th>
                    </tr></thead>
                    <tbody>
                      {rows.map((m) => (
                        <tr key={m.id}>
                          <td><span className={`hres hres--${m.result}`}>{RESULT_LABEL[m.result]}</span></td>
                          <td><div className="hcell"><b>{opponentLabel(m)}</b><span className={`hkind hkind--${m.kind}`}>{m.kind === "ai" ? "IA" : "Joueur en ligne"}</span></div></td>
                          <td><div className="hcell"><span><i className="hdot hdot--me" />{m.myDeck}</span><span className="hcell__soft"><i className="hdot hdot--opp" />{m.oppDeck}</span></div></td>
                          <td>{m.turns ?? "—"}</td>
                          <td className="hcell__soft">
                            {m.duration === null ? "—" : durationText(m.duration)}
                            {m.timer > 0 && <span className="htimer" title={`Chrono : ${durationText(m.timer)} par tour`}><Timer size={11} aria-hidden />{durationText(m.timer)}</span>}
                          </td>
                          <td className="hcell__soft">{endText(m)}</td>
                          <td className="hcell__soft">{dateText(m.playedAt)}</td>
                          <td>{m.replay && <button className="hreplay" onClick={() => navigate({ page: "replay", id: m.id, token: null })}><Play size={12} aria-hidden />Revoir</button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {pages > 1 && (
                <nav className="hpager" aria-label="Pages de l'historique">
                  <span className="hpager__info">{current * PAGE_SIZE + 1}–{current * PAGE_SIZE + rows.length} sur {sorted.length}</span>
                  <div className="hpager__btns">
                    <button className="hpager__btn" disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Page précédente"><ChevronLeft size={16} aria-hidden /></button>
                    {pageList(current, pages).map((n, i) => n < 0
                      ? <span key={`gap${i}`} className="hpager__gap">…</span>
                      : <button key={n} className={`hpager__btn${n === current ? " hpager__btn--on" : ""}`} aria-current={n === current ? "page" : undefined} onClick={() => setPage(n)}>{n + 1}</button>)}
                    <button className="hpager__btn" disabled={current === pages - 1} onClick={() => setPage(current + 1)} aria-label="Page suivante"><ChevronRight size={16} aria-hidden /></button>
                  </div>
                </nav>
              )}
            </section>

            <aside className="hist__side">
              <section className="hpanel">
                <h3>10 dernières parties</h3>
                <div className="hform">
                  {list.slice(0, 10).map((m) => (
                    <span key={m.id} className={`hform__pip hres--${m.result}`} title={`${RESULT_LABEL[m.result]} contre ${opponentLabel(m)}`}>{RESULT_LETTER[m.result]}</span>
                  ))}
                </div>
              </section>
              <RatePanel title="Par adversaire" rows={stats.byOpponent} />
              <RatePanel title="Par deck" rows={stats.byDeck} />
              {stats.rivals.length > 0 && (
                <section className="hpanel">
                  <h3>Rivaux</h3>
                  {stats.rivals.map((r) => (
                    <div key={r.name} className="hrival">
                      <span className="hrival__who"><span className="hrival__avatar">{r.name.slice(0, 1).toUpperCase()}</span>{r.name}</span>
                      <span className="hrival__score"><b>{r.w}</b> – {r.l}</span>
                    </div>
                  ))}
                  <p className="hpanel__note">Votre bilan face à vos adversaires en ligne les plus fréquents.</p>
                </section>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

function RatePanel({ title, rows }: { title: string; rows: { label: string; w: number; n: number }[] }) {
  if (rows.length === 0) return null;
  return (
    <section className="hpanel">
      <h3>{title}</h3>
      {rows.map((r) => (
        <div key={r.label} className="hrate">
          <div className="hrate__line"><span>{r.label}</span><span className="hcell__soft">{pct(r.w, r.n)} % · {r.w}/{r.n}</span></div>
          <div className="hbar"><div style={{ width: `${pct(r.w, r.n)}%` }} /></div>
        </div>
      ))}
    </section>
  );
}

const rank = (m: MatchSummary) => (m.result === "loss" ? 0 : m.result === "draw" ? 1 : 2);
const pct = (w: number, n: number) => (n ? Math.round((w / n) * 100) : 0);
const streakText = (s: { result: MatchSummary["result"]; n: number } | null) =>
  !s ? "—" : s.result === "win" ? `${s.n} victoire${s.n > 1 ? "s" : ""}` : s.result === "loss" ? `${s.n} défaite${s.n > 1 ? "s" : ""}` : `${s.n} nul${s.n > 1 ? "s" : ""}`;

function computeStats(list: MatchSummary[]) {
  const wins = list.filter((m) => m.result === "win").length;
  const losses = list.filter((m) => m.result === "loss").length;
  // Série en cours (parties les plus récentes d'abord) et meilleure série de victoires.
  const recent = [...list].sort((a, b) => b.playedAt - a.playedAt);
  let streak: { result: MatchSummary["result"]; n: number } | null = null;
  for (const m of recent) {
    if (!streak) streak = { result: m.result, n: 1 };
    else if (m.result === streak.result) streak.n++;
    else break;
  }
  let best = 0, run = 0;
  for (const m of [...recent].reverse()) { run = m.result === "win" ? run + 1 : 0; best = Math.max(best, run); }
  const withTurns = list.filter((m) => m.turns !== null);
  const timed = list.filter((m) => m.duration !== null);
  const first = list.filter((m) => m.wentFirst);
  const group = (key: (m: MatchSummary) => string) => {
    const map = new Map<string, { label: string; w: number; n: number }>();
    for (const m of list) {
      const k = key(m);
      const g = map.get(k) ?? { label: k, w: 0, n: 0 };
      g.n++;
      if (m.result === "win") g.w++;
      map.set(k, g);
    }
    return [...map.values()].sort((a, b) => b.n - a.n);
  };
  const rivals = new Map<string, { name: string; w: number; l: number; n: number }>();
  for (const m of list) {
    if (m.kind !== "online") continue;
    const r = rivals.get(m.opponent) ?? { name: m.opponent, w: 0, l: 0, n: 0 };
    r.n++;
    if (m.result === "win") r.w++;
    if (m.result === "loss") r.l++;
    rivals.set(m.opponent, r);
  }
  return {
    total: list.length, wins, losses, draws: list.length - wins - losses, streak, best,
    avgTurns: withTurns.length ? Math.round(withTurns.reduce((s, m) => s + m.turns!, 0) / withTurns.length) : null,
    avgDuration: timed.length ? Math.round(timed.reduce((s, m) => s + m.duration!, 0) / timed.length) : null,
    longest: timed.length ? Math.max(...timed.map((m) => m.duration!)) : null,
    first: { n: first.length, w: first.filter((m) => m.result === "win").length },
    byOpponent: group((m) => (m.kind === "ai" ? opponentLabel(m) : "Joueurs en ligne")),
    byDeck: group((m) => m.myDeck).slice(0, 6),
    rivals: [...rivals.values()].sort((a, b) => b.n - a.n).slice(0, 3),
  };
}

function endText(m: MatchSummary): string {
  if (m.reason === "forfeit") return m.result === "win" ? "Abandon adverse" : "Abandon";
  if (m.reason === "timeout") return "Temps écoulé";
  if (m.reason === "disconnect") return "Déconnexion";
  if (m.reason === "turns") return "Limite de tours";
  if (m.myLp !== null && m.oppLp !== null) return `LP ${m.myLp} à ${m.oppLp}`;
  return "—";
}

function dateText(t: number): string {
  const d = new Date(t);
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const today = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(today) - day(d)) / DAY);
  if (diff === 0) return `Aujourd'hui, ${time}`;
  if (diff === 1) return `Hier, ${time}`;
  return `${d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" })}, ${time}`;
}

const PAGE_SIZE = 20;

/** Numéros de page à afficher (base 0) ; -1 = « … ». Toujours la première, la dernière et les voisines de la page courante. */
function pageList(current: number, pages: number): number[] {
  const keep = new Set([0, pages - 1, current - 1, current, current + 1].filter((n) => n >= 0 && n < pages));
  const out: number[] = [];
  let prev = -1;
  for (const n of [...keep].sort((a, b) => a - b)) {
    if (n - prev === 2) out.push(n - 1);
    else if (n - prev > 2) out.push(-1);
    out.push(n);
    prev = n;
  }
  return out;
}
