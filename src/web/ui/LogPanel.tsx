/**
 * Journal du duel : une ligne discrète (la dernière action) qui s'ouvre sur l'historique complet,
 * rangé par tour et par phase. Chaque action a son pictogramme et la couleur de qui agit ;
 * les noms de cartes se survolent pour afficher la carte ; les chaînes sont lisibles
 * (maillons numérotés, conséquences d'un effet en retrait sous son activation).
 */
import {
  ArrowDownToLine, ArrowUpFromLine, Ban, ChevronDown, ChevronRight, ChevronUp, Coins, Eye, EyeOff, Flame, Ghost, HandHelping,
  Heart, Layers, Link2, PackagePlus, Repeat, RotateCcw, ScrollText, Shield, Skull, Sparkles, Star, Swords, Trophy, Undo2, Wand2, X, Zap,
  type LucideIcon,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LogEntry, LogIcon } from "../protocol.ts";

const ICONS: Record<LogIcon, LucideIcon> = {
  draw: ArrowDownToLine, summon: Star, special: Sparkles, flip: RotateCcw, set: EyeOff, activate: Zap, chain: Link2,
  negate: Ban, attack: Swords, destroy: Skull, damage: Flame, heal: Heart, cost: Coins, tribute: HandHelping,
  material: Layers, banish: Ghost, grave: ArrowUpFromLine, hand: Undo2, deck: PackagePlus, position: Shield,
  control: Repeat, random: Wand2, counter: Layers, equip: Link2, xyz: Layers, win: Trophy, reveal: Eye,
};

type OnHover = (code: number | null) => void;

/** Replay : le journal contient toute la partie ; les lignes déjà jouées (past) sont pleines, on clique pour y aller. */
export interface LogPick { past: number; onPick(index: number): void }

/** Texte d'une ligne : les « noms de cartes » deviennent survolables. */
function LineText({ entry, onHover }: { entry: LogEntry; onHover: OnHover }) {
  const parts = entry.text.split(/« ([^»]*) »/);
  let n = 0;
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{p}</Fragment>;
        const code = entry.codes?.[n++];
        return (
          <b key={i} className="jl__card" data-code={code || undefined} onMouseEnter={code ? () => onHover(code) : undefined} onMouseLeave={code ? () => onHover(null) : undefined}>
            {p}
          </b>
        );
      })}
    </>
  );
}

function Line({ entry, onHover, index, pick }: { entry: LogEntry; onHover: OnHover; index: number; pick?: LogPick }) {
  const Icon = entry.icon ? ICONS[entry.icon] : null;
  const tone = entry.kind === "damage" ? "damage" : entry.kind === "heal" ? "heal" : entry.kind === "win" ? "win" : entry.actor ?? "neutral";
  const when = !pick ? "" : index === pick.past - 1 ? "jl__line--now" : index >= pick.past ? "jl__line--future" : "";
  const Tag = pick ? "button" : "div";
  return (
    <Tag className={`jl__line jl__line--${tone} ${entry.nested ? "jl__line--nested" : ""} ${entry.icon === "chain" ? "jl__line--solve" : ""} ${pick ? "jl__line--pick" : ""} ${when}`}
      onClick={pick ? () => pick.onPick(index) : undefined} title={pick ? "Revoir à partir d'ici" : undefined}>
      <span className="jl__icon">{Icon ? <Icon size={13} aria-hidden /> : null}</span>
      <span className="jl__text">
        {entry.chain !== undefined && <span className="jl__chain" title={`Maillon ${entry.chain} de la chaîne`}>M{entry.chain}</span>}
        <LineText entry={entry} onHover={onHover} />
      </span>
    </Tag>
  );
}

interface Turn { head: LogEntry | null; phases: { name: string | null; items: LogEntry[] }[]; count: number }

/** Regroupe par tour, puis par phase (les phases sans action disparaissent). */
function group(entries: LogEntry[]): Turn[] {
  const turns: Turn[] = [];
  for (const e of entries) {
    if (e.kind === "turn" || turns.length === 0) turns.push({ head: e.kind === "turn" ? e : null, phases: [{ name: null, items: [] }], count: 0 });
    const t = turns[turns.length - 1]!;
    if (e.kind === "turn") continue;
    if (e.kind === "phase") { t.phases.push({ name: e.text, items: [] }); continue; }
    t.phases[t.phases.length - 1]!.items.push(e);
    t.count++;
  }
  for (const t of turns) t.phases = t.phases.filter((p) => p.items.length > 0);
  return turns;
}

function History({ entries, onHover, oppName, meName, pick }: { entries: LogEntry[]; onHover: OnHover; oppName: string; meName: string; pick?: LogPick }) {
  const ref = useRef<HTMLDivElement>(null);
  const turns = useMemo(() => group(entries), [entries]);
  const indexOf = useMemo(() => new Map(entries.map((e, i) => [e, i])), [entries]);
  // Replay : on suit la ligne en cours (et son tour est ouvert), pas la fin du journal.
  const focus = useMemo(() => {
    if (!pick) return turns.length - 1;
    const now = entries[pick.past - 1];
    const i = now ? turns.findIndex((t) => t.head === now || t.phases.some((p) => p.items.includes(now))) : 0;
    return i < 0 ? 0 : i;
  }, [pick?.past, turns, entries]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pick) ref.current?.querySelector(".jl__line--now")?.scrollIntoView({ block: "center" });
  }, [pick?.past]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tours repliés/dépliés à la main ; par défaut, seuls les deux derniers sont ouverts.
  const [toggled, setToggled] = useState<Set<number>>(new Set());
  const stick = useRef(true);
  useEffect(() => { if (stick.current && !pick) ref.current?.scrollTo({ top: ref.current.scrollHeight }); }, [entries]); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    const el = ref.current!;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };
  if (turns.every((t) => t.count === 0)) return <div className="jl__empty">Rien ne s'est encore passé.</div>;
  return (
    <div className="jl__scroll" ref={ref} onScroll={onScroll}>
      {turns.map((t, i) => {
        const recent = i >= focus - 1 && i <= focus;
        const open = recent !== toggled.has(i);
        const toggle = () => setToggled((o) => { const s = new Set(o); if (s.has(i)) s.delete(i); else s.add(i); return s; });
        return (
          <section key={i} className={`jl__turn jl__turn--${t.head?.actor ?? "neutral"}`}>
            {t.head && (
              <button className="jl__turnhead" onClick={toggle} aria-expanded={open}>
                {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                <span className="jl__turnname">{t.head.text.replace(/\s*—.*$/, "")}</span>
                <span className="jl__who">{t.head.actor === "me" ? meName : oppName}</span>
                {!open && <span className="jl__count">{t.count} action{t.count > 1 ? "s" : ""}</span>}
              </button>
            )}
            {open && t.phases.map((p, k) => (
              <div key={k} className="jl__phase">
                {p.name && <div className="jl__phasename">{p.name}</div>}
                {p.items.map((e, j) => <Line key={j} entry={e} onHover={onHover} index={indexOf.get(e) ?? -1} pick={pick} />)}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

/** Barre repliée (dernière action) ; l'historique s'ouvre au clic. */
export function LogPanel({ entries, onHover, onOpenChange, oppName = "L'IA", meName = "Vous", pick, defaultOpen = false }: {
  entries: LogEntry[]; onHover: OnHover; onOpenChange?(open: boolean): void; oppName?: string; meName?: string;
  /** Replay : journal de toute la partie, lignes cliquables. */
  pick?: LogPick;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  const seen = pick ? entries.slice(0, pick.past) : entries;
  const last = [...seen].reverse().find((e) => e.kind !== "turn" && e.kind !== "phase");
  const turn = [...seen].reverse().find((e) => e.kind === "turn");
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const lastText: ReactNode = last ? <LineText entry={last} onHover={() => {}} /> : "—";
  return (
    <>
      {open && (
        <aside className="jl" aria-label="Journal du duel">
          <header className="jl__head">
            <span><ScrollText size={15} aria-hidden />Journal du duel</span>
            <button className="jl__close" onClick={() => { setOpen(false); onHover(null); }} title="Fermer (Échap)"><X size={16} aria-hidden /></button>
          </header>
          <History oppName={oppName} meName={meName} entries={entries} onHover={onHover} pick={pick} />
        </aside>
      )}
      <button className={`jl__bar ${open ? "is-open" : ""}`} onClick={() => setOpen((o) => !o)} title={open ? "Fermer le journal" : "Voir l'historique du duel"}>
        <span className="jl__barlabel"><ScrollText size={14} aria-hidden />Journal{turn ? ` · ${turn.text.replace(/\s*—.*$/, "")}` : ""}</span>
        <span className="jl__last">{lastText}</span>
        <span className="jl__caret">{open ? <ChevronDown size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />}</span>
      </button>
    </>
  );
}
