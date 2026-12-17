import { Palette } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ICON } from "./icons.tsx";
import { UI_THEMES, type UiTheme } from "./uiTheme.ts";

/** Bouton « Couleur » de la barre du haut (hors duel) : choix de la couleur des menus. */
export function ThemePicker({ value, onChange }: { value: UiTheme; onChange: (theme: UiTheme) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);
  const current = UI_THEMES.find((t) => t.id === value) ?? UI_THEMES[0]!;
  return (
    <div className="thpick" ref={ref}>
      <button className={`thpick__btn ${open ? "is-open" : ""}`} aria-expanded={open} aria-haspopup="true"
        title="Couleur des menus" aria-label={`Couleur des menus : ${current.name}`} onClick={() => setOpen(!open)}>
        <Palette {...ICON} /><span className="thpick__label">Couleur</span>
      </button>
      {open && (
        <div className="thpick__menu" role="menu" aria-label="Couleur des menus">
          {UI_THEMES.map((t) => (
            <button key={t.id} role="menuitemradio" aria-checked={t.id === value} className={t.id === value ? "is-on" : ""}
              onClick={() => { onChange(t.id); setOpen(false); }}>
              <span className="thpick__swatch" style={{ background: t.swatch, borderColor: t.accent }} aria-hidden="true" />
              {t.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
