/**
 * Lueur, la mascotte du jeu : un petit esprit de flamme dorée qui guide le joueur
 * (bulle du tutoriel, fin de leçon, astuces de la fiche de carte).
 * mood : « content » par défaut, « oups » quand le joueur se trompe, « fier » en fin de leçon.
 */
import { useId } from "react";

export type LueurMood = "content" | "oups" | "fier";

export function Lueur({ size = 56, mood = "content", className = "" }: { size?: number; mood?: LueurMood; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={`lueur lueur--${mood} ${className}`} width={size} height={size * 190 / 170} viewBox="0 0 170 190" aria-hidden>
      <defs>
        <radialGradient id={`${id}b`} cx="50%" cy="60%" r="60%">
          <stop offset="0" stopColor="#fff4cf" /><stop offset=".45" stopColor="#f0cd84" /><stop offset="1" stopColor="#c9772f" />
        </radialGradient>
        <radialGradient id={`${id}h`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#f0cd84" stopOpacity=".45" /><stop offset="1" stopColor="#f0cd84" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="85" cy="110" rx="80" ry="78" fill={`url(#${id}h)`} />
      <path d="M85 18 C100 50 140 70 135 118 C131 152 108 172 85 172 C62 172 39 152 35 118 C32 88 55 78 62 58 C66 74 72 80 78 82 C76 60 78 38 85 18Z" fill={`url(#${id}b)`} />
      <path d="M118 60 C128 48 126 36 120 28 C134 38 136 54 128 66Z" fill="#f0cd84" opacity=".8" />
      <path d="M50 70 C42 60 44 48 48 42 C36 52 38 66 44 74Z" fill="#f0cd84" opacity=".7" />
      {mood === "fier" ? (
        <g stroke="#2a1840" strokeWidth="5" fill="none" strokeLinecap="round">
          <path d="M57 120 Q68 108 79 120" /><path d="M91 120 Q102 108 113 120" />
        </g>
      ) : (
        <g>
          <ellipse cx="68" cy="118" rx="11" ry="14" fill="#2a1840" /><ellipse cx="102" cy="118" rx="11" ry="14" fill="#2a1840" />
          <circle cx="72" cy="113" r="4" fill="#fff" /><circle cx="106" cy="113" r="4" fill="#fff" />
        </g>
      )}
      {mood === "oups"
        ? <path d="M76 148 Q85 141 94 148" stroke="#2a1840" strokeWidth="4" fill="none" strokeLinecap="round" />
        : <path d={mood === "fier" ? "M73 140 Q85 155 97 140" : "M76 142 Q85 150 94 142"} stroke="#2a1840" strokeWidth="4" fill="none" strokeLinecap="round" />}
      <ellipse cx="56" cy="136" rx="7" ry="4" fill="#e8846a" opacity=".55" /><ellipse cx="114" cy="136" rx="7" ry="4" fill="#e8846a" opacity=".55" />
      <circle cx="30" cy="70" r="3" fill="#f0cd84" /><circle cx="146" cy="96" r="2.5" fill="#f0cd84" /><circle cx="140" cy="160" r="2" fill="#f0cd84" />
    </svg>
  );
}
