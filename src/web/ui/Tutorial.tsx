/**
 * Page du tutoriel : « Les bases » (leçons à suivre dans l'ordre) et « Par type de carte ».
 * Chaque leçon est un petit duel guidé (src/tutorial/lessons.ts).
 */
import { Check, ChevronDown, Clock } from "lucide-react";
import { Fragment, useState } from "react";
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

/** Leçon suivante du même groupe, déjà écrite. */
export function nextLesson(id: string): Lesson | undefined {
  const lesson = LESSONS.find((l) => l.id === id);
  const list = LESSONS.filter((l) => l.group === lesson?.group && l.family === lesson?.family && l.setup);
  return list.slice(list.findIndex((l) => l.id === id) + 1).find((l) => !l.soon);
}

const ICONS: Record<string, string> = {
  magie: "✦", piege: "⚑", effet: "⚔", rituel: "◈", fusion: "⬡", synchro: "◇", xyz: "▮", pendule: "⇋", lien: "⬢",
};

export function TutorialPage({ onPlay }: { onPlay(lesson: Lesson): void }) {
  const done = lessonsDone();
  // Type déplié (ses mini-leçons s'affichent dessous).
  const [open, setOpen] = useState<string | null>(null);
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
              <Fragment key={l.id}>
                <button className={`ttype ttype--group ${all ? "is-done" : ""} ${isOpen ? "is-open" : ""}`} style={{ "--c": l.color } as React.CSSProperties}
                  aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : l.id)}>
                  <img className="ttype__card" src={pictureUrl(l.cover)} alt="" loading="lazy" />
                  <span className="ttype__text">
                    <span className="ttype__icon" aria-hidden>{ICONS[l.id] ?? "•"}</span>
                    <b>{l.title}{all && <Check size={15} aria-label="terminée" />}</b>
                    <small>{l.summary}</small>
                  </span>
                  <ChevronDown className="ttype__chev" size={18} aria-hidden />
                </button>
                {isOpen && (
                  <div className="tparts" style={{ "--c": l.color } as React.CSSProperties}>
                    {parts.map((p) => (
                      <button key={p.id} className={`tpart ${done.has(p.id) ? "is-done" : ""}`} onClick={() => onPlay(p)}>
                        <img className="tpart__card" src={pictureUrl(p.cover)} alt="" loading="lazy" />
                        <span className="tpart__text">
                          <b>{p.short ?? p.title}{done.has(p.id) && <Check size={13} aria-label="terminée" />}</b>
                          <small>{p.summary}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </Fragment>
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
