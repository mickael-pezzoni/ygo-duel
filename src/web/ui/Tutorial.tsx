/**
 * Page du tutoriel : « Les bases » (leçons à suivre dans l'ordre) et « Par type de carte ».
 * Chaque leçon est un petit duel guidé (src/tutorial/lessons.ts).
 */
import { Check, Clock } from "lucide-react";
import { useState } from "react";
import { LESSONS, type Lesson } from "../../tutorial/lessons.ts";
import { pictureUrl } from "./pictures.ts";

const KEY = "ygo.tutoriel";

/** Leçons terminées (navigateur). */
export function lessonsDone(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function markLessonDone(id: string) {
  const done = lessonsDone();
  done.add(id);
  try { localStorage.setItem(KEY, JSON.stringify([...done])); } catch { /* stockage plein ou bloqué */ }
}

/**
 * Le parcours : toutes les leçons dans l'ordre, les bases puis chaque type de carte (ses styles à la suite).
 * Lancé depuis « Commencer le parcours », il enchaîne les leçons et finit sur un vrai duel.
 */
export const PATH: Lesson[] = [
  ...LESSONS.filter((l) => l.group === "bases"),
  ...LESSONS.filter((l) => l.group === "types" && !l.family).flatMap((t) => {
    const parts = LESSONS.filter((p) => p.family === t.id);
    return parts.length ? parts : [t];
  }),
].filter((l) => l.setup && !l.soon);

const PATH_KEY = "ygo.parcours";
/** Leçon jouée dans le parcours (et non choisie dans la liste). */
export function inPath(): boolean {
  try { return localStorage.getItem(PATH_KEY) === "1"; } catch { return false; }
}
export function setInPath(on: boolean) {
  try { if (on) localStorage.setItem(PATH_KEY, "1"); else localStorage.removeItem(PATH_KEY); } catch { /* stockage bloqué */ }
}
/** Place d'une leçon dans le parcours (à partir de 1). */
export function pathStep(id: string): { n: number; total: number } | null {
  const i = PATH.findIndex((l) => l.id === id);
  return i < 0 ? null : { n: i + 1, total: PATH.length };
}

/** Leçon suivante : celle du parcours, sinon la suivante du même groupe, déjà écrite. */
export function nextLesson(id: string): Lesson | undefined {
  if (inPath()) {
    const i = PATH.findIndex((l) => l.id === id);
    if (i >= 0) return PATH[i + 1];
  }
  const lesson = LESSONS.find((l) => l.id === id);
  const list = LESSONS.filter((l) => l.group === lesson?.group && l.family === lesson?.family && l.setup);
  return list.slice(list.findIndex((l) => l.id === id) + 1).find((l) => !l.soon);
}

const ICONS: Record<string, string> = {
  magie: "✦", piege: "⚑", effet: "⚔", rituel: "◈", fusion: "⬡", synchro: "◇", xyz: "▮", pendule: "⇋", lien: "⬢",
};

export function TutorialPage({ onPlay }: { onPlay(lesson: Lesson, path?: boolean): void }) {
  const done = lessonsDone();
  const pathDone = PATH.filter((l) => done.has(l.id)).length;
  const pathAll = pathDone === PATH.length;
  const pathNext = PATH.find((l) => !done.has(l.id)) ?? PATH[0]!;
  // Type déplié (ses mini-leçons s'affichent dessous).
  const [open, setOpen] = useState<string | null>(null);
  // Style survolé dans l'éventail : son nom s'affiche dessous (un seul texte, rien ne se chevauche).
  const [hoverPart, setHoverPart] = useState<Lesson | null>(null);
  const bases = LESSONS.filter((l) => l.group === "bases");
  const types = LESSONS.filter((l) => l.group === "types" && !l.family);
  const doneCount = bases.filter((l) => done.has(l.id)).length;
  // Prochaine leçon conseillée : la première des bases pas encore faite.
  const next = bases.find((l) => !l.soon && !done.has(l.id));
  return (
    <div className="tuto"><div className="tuto__in">
      <p className="tuto__eyebrow">Apprendre à jouer</p>
      <h2 className="tuto__title">Tutoriel</h2>
      <p className="tuto__lead">Des mini-duels guidés : une bulle vous montre quoi faire, pas à pas.</p>

      <section className="tpath">
        <img className="tpath__card" src={pictureUrl(pathNext.cover)} alt="" />
        <div className="tpath__text">
          <b>{pathAll ? "Parcours terminé" : pathDone ? "Reprendre le parcours" : "Le parcours complet"}</b>
          <small>
            Toutes les leçons dans l'ordre, des bases jusqu'aux monstres Lien, puis un vrai duel contre l'IA pour tout mettre en pratique.
            {pathDone > 0 && pathDone < PATH.length && <> Prochaine étape : <em>{pathNext.title}</em>.</>}
          </small>
          <span className="tpath__bar" aria-hidden><i style={{ width: `${(pathDone / PATH.length) * 100}%` }} /></span>
          <span className="tpath__count">{pathDone} / {PATH.length} étapes</span>
        </div>
        <button className="btn btn--primary tpath__go" onClick={() => onPlay(pathNext, true)}>
          {pathAll ? "Le refaire" : pathDone ? "Reprendre" : "Commencer le parcours"}
        </button>
      </section>

      <h3 className="tuto__h">Les bases <span>{doneCount} / {bases.length} terminées</span></h3>
      <div className="tuto__lessons">
        {bases.map((l, i) => (
          <button key={l.id} className={`tlesson ${done.has(l.id) ? "is-done" : ""} ${next === l ? "is-next" : ""}`}
            disabled={l.soon} onClick={() => onPlay(l)}>
            <span className="tlesson__art">
              <img className="tlesson__card" src={pictureUrl(l.cover)} alt="" loading="lazy" />
              <span className="tlesson__n">{done.has(l.id) ? <Check size={15} aria-hidden /> : i + 1}</span>
            </span>
            <span className="tlesson__text"><b>{l.title}</b><small>{l.summary}</small></span>
            <span className="tlesson__time">{l.soon ? "Bientôt" : <><Clock size={12} aria-hidden />2-3 min</>}</span>
          </button>
        ))}
      </div>

      <h3 className="tuto__h">Par type de carte <span>Choisissez une carte, on vous montre quand et comment la jouer</span></h3>
      <div className="tuto__types">
        {types.map((l) => {
          const parts = LESSONS.filter((p) => p.family === l.id);
          if (parts.length) {
            const all = parts.every((p) => done.has(p.id));
            const isOpen = open === l.id;
            return (
              // Au survol (ou au toucher), la carte s'ouvre en éventail sur les styles : un clic lance la mini-leçon.
              <div key={l.id} className={`ttype ttype--group ${all ? "is-done" : ""} ${isOpen ? "is-open" : ""}`} style={{ "--c": l.color } as React.CSSProperties}
                role="group" aria-label={l.title} onClick={() => setOpen(isOpen ? null : l.id)} onMouseLeave={() => isOpen && setOpen(null)}>
                <img className="ttype__card" src={pictureUrl(l.cover)} alt="" loading="lazy" />
                <span className="ttype__text">
                  <span className="ttype__icon" aria-hidden>{ICONS[l.id] ?? "•"}</span>
                  <b>{l.title}{all && <Check size={15} aria-label="terminée" />}</b>
                  <small>{l.summary}</small>
                </span>
                <span className="tfan" style={{ "--n": parts.length } as React.CSSProperties}>
                  {parts.map((p, i) => (
                    <button key={p.id} className={`tfan__item ${done.has(p.id) ? "is-done" : ""}`} style={{ "--i": i, "--n": parts.length } as React.CSSProperties}
                      aria-label={`${p.title} : ${p.summary}`} onClick={(e) => { e.stopPropagation(); onPlay(p); }}
                      onMouseEnter={() => setHoverPart(p)} onFocus={() => setHoverPart(p)} onMouseLeave={() => setHoverPart(null)}>
                      <img src={pictureUrl(p.cover)} alt="" loading="lazy" />
                      {done.has(p.id) && <Check className="tfan__done" size={13} aria-hidden />}
                    </button>
                  ))}
                  <span className="tfan__caption" aria-hidden>
                    {hoverPart?.family === l.id
                      ? <><b>{hoverPart.title}</b>{hoverPart.summary}</>
                      : <><b>{l.title}</b>Choisissez un style</>}
                  </span>
                </span>
              </div>
            );
          }
          return (
          <button key={l.id} className={`ttype ${done.has(l.id) ? "is-done" : ""}`} style={{ "--c": l.color } as React.CSSProperties}
            disabled={l.soon} onClick={() => onPlay(l)}>
            <img className="ttype__card" src={pictureUrl(l.cover)} alt="" loading="lazy" />
            <span className="ttype__text">
              <span className="ttype__icon" aria-hidden>{ICONS[l.id] ?? "•"}</span>
              <b>{l.title}{done.has(l.id) && <Check size={15} aria-label="terminée" />}</b>
              <small>{l.summary}</small>
              {l.soon && <em>Bientôt</em>}
            </span>
          </button>
          );
        })}
      </div>
    </div></div>
  );
}
