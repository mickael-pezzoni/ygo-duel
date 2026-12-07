/**
 * Image de carte avec « skeleton loading » : tant qu'elle se charge, un reflet balaie sa forme
 * (fond animé de l'image elle-même), puis elle apparaît en fondu. Déjà en cache : affichée tout de suite.
 *
 * loading="lazy" : l'image n'est demandée qu'une fois (presque) visible dans la zone qui défile
 * (le chargement différé du navigateur anticipe trop : des centaines d'images d'un coup dans le catalogue).
 * Échec passager (serveur d'images saturé) : deux nouvelles tentatives avant d'abandonner.
 */
import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react";

const RETRIES = 2;

export function Pic({ className, onError, src, loading, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const ref = useRef<HTMLImageElement | null>(null);
  const [visible, setVisible] = useState(loading !== "lazy");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (visible || !ref.current) return;
    const img = ref.current;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setVisible(true); io.disconnect(); }
    }, { root: scrollParent(img), rootMargin: "150px 0px" });
    io.observe(img);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => setAttempt(0), [src]);

  const url = attempt ? `${src}${src.includes("?") ? "&" : "?"}r=${attempt}` : src;
  return (
    <img
      key={src}
      alt=""
      {...props}
      src={visible ? url : undefined}
      className={`pic ${className ?? ""}`}
      ref={(img) => {
        ref.current = img;
        if (img?.complete && img.naturalWidth) img.classList.add("is-loaded", "is-instant");
      }}
      onLoad={(e) => e.currentTarget.classList.add("is-loaded")}
      onError={(e) => {
        if (!visible) return;
        if (attempt < RETRIES) {
          const next = attempt + 1;
          setTimeout(() => setAttempt((a) => (a < next ? next : a)), 1200 * next);
          return;
        }
        e.currentTarget.classList.add("is-error");
        onError?.(e);
      }}
    />
  );
}

/** Plus proche ancêtre qui défile (sinon la fenêtre). */
function scrollParent(el: HTMLElement): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll") return p;
  }
  return null;
}
