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

/** Le duel guidé : un seul duel complet, découpé en chapitres (mis en avant en haut de la page). */
export const GUIDE = LESSONS.find((l) => l.group === "guide")!;

export interface Chapter { n: number; name: string; start: number; end: number; summary: string; cover: number; cover2?: number; chain?: number[] }
/** Chapitres d'une leçon (duel guidé) : nom, étapes [start, end), tuile. La fin du duel (epilogue) n'en est pas un. */
export function chapters(lesson: Lesson): Chapter[] {
  const steps = lesson.steps ?? [];
  const outro = steps.findIndex((st) => st.epilogue);
  const list = steps.flatMap((st, i) => (st.chapter ? [{ name: st.chapter, start: i, summary: st.chapterSummary ?? "", cover: st.chapterCover ?? lesson.cover, cover2: st.chapterCover2, chain: st.chapterChain }] : []));
  return list.map((c, i) => ({ ...c, n: i + 1, end: list[i + 1]?.start ?? (outro >= 0 ? outro : steps.length) }));
}
/** Chapitre fait (clé dans les leçons terminées). */
export const chapterKey = (n: number) => `${GUIDE.id}#${n}`;

/** Leçon suivante : celle du parcours, sinon la suivante du même groupe, déjà écrite. */
export function nextLesson(id: string): Lesson | undefined {
  const lesson = LESSONS.find((l) => l.id === id);
  const list = LESSONS.filter((l) => l.group === lesson?.group && l.family === lesson?.family && l.setup);
  return list.slice(list.findIndex((l) => l.id === id) + 1).find((l) => !l.soon);
}

const ICONS: Record<string, string> = {
  magie: "✦", piege: "⚑", effet: "⚔", rituel: "◈", fusion: "⬡", synchro: "◇", xyz: "▮", pendule: "⇋", lien: "⬢",
};

export function TutorialPage({ onPlay }: { onPlay(lesson: Lesson, atStep?: number): void }) {
  const done = lessonsDone();
  const guideDone = done.has(GUIDE.id);
  // Type déplié (ses mini-leçons s'affichent dessous).
  const [open, setOpen] = useState<string | null>(null);
  // Style survolé dans l'éventail : son nom s'affiche dessous (un seul texte, rien ne se chevauche).
  const [hoverPart, setHoverPart] = useState<Lesson | null>(null);
  const chaps = chapters(GUIDE);
  const types = LESSONS.filter((l) => l.group === "types" && !l.family);
  const isDone = (c: Chapter) => guideDone || done.has(chapterKey(c.n));
  const doneCount = chaps.filter(isDone).length;
  // Prochain chapitre conseillé : le premier pas encore fait.
  const next = chaps.find((c) => !isDone(c));
  return (
    <div className="tuto"><div className="tuto__in">
      <p className="tuto__eyebrow">Apprendre à jouer</p>
      <h2 className="tuto__title">Tutoriel</h2>
      <p className="tuto__lead">Des mini-duels guidés : une bulle vous montre quoi faire, pas à pas.</p>

      <section className={`tpath ${guideDone ? "is-done" : ""}`}>
        <img className="tpath__card" src={pictureUrl(GUIDE.cover)} alt="" />
        <div className="tpath__text">
          <b>{GUIDE.title}</b>
          <small>{GUIDE.summary} Comptez un quart d'heure. Chaque chapitre ci-dessous s'ouvre aussi seul, pour réviser.</small>
        </div>
        <button className="btn btn--primary tpath__go" onClick={() => onPlay(GUIDE)}>
          {guideDone ? "Le refaire" : "Commencer le duel guidé"}
        </button>
      </section>

      <h3 className="tuto__h">Les bases <span>Les chapitres du duel guidé · {doneCount} / {chaps.length} terminés</span></h3>
      <div className="tuto__lessons">
        {chaps.map((c) => (
          <button key={c.name} className={`tlesson ${isDone(c) ? "is-done" : ""} ${next === c ? "is-next" : ""}`} onClick={() => onPlay(GUIDE, c.start)}>
            <span className="tlesson__art">
              {c.chain ? (
                // Une chaîne : les maillons s'empilent, le dernier joué au-dessus (il s'appliquera en premier).
                <span className="tlesson__chain">
                  {c.chain.map((code, i) => (
                    <span key={i} className="tlesson__link" style={{ "--i": i } as React.CSSProperties}>
                      <img src={pictureUrl(code)} alt="" loading="lazy" />
                      <b><i>{i + 1}</i></b>
                    </span>
                  ))}
                </span>
              ) : c.cover2 ? (
                <span className="tlesson__stack">
                  <img className="tlesson__card tlesson__card--back" src={pictureUrl(c.cover2)} alt="" loading="lazy" />
                  <img className="tlesson__card tlesson__card--front" src={pictureUrl(c.cover)} alt="" loading="lazy" />
                </span>
              ) : <img className="tlesson__card" src={pictureUrl(c.cover)} alt="" loading="lazy" />}
              <span className="tlesson__n">{isDone(c) ? <Check size={15} aria-hidden /> : c.n}</span>
            </span>
            <span className="tlesson__text"><b>{c.name}</b><small>{c.summary}</small></span>
            <span className="tlesson__time"><Clock size={12} aria-hidden />Chapitre {c.n}</span>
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
