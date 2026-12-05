/**
 * Image de carte avec « skeleton loading » : tant qu'elle se charge, un reflet balaie sa forme
 * (fond animé de l'image elle-même), puis elle apparaît en fondu. Déjà en cache : affichée tout de suite.
 */
import type { ImgHTMLAttributes } from "react";

export function Pic({ className, onError, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  return (
    <img
      key={props.src}
      alt=""
      {...props}
      className={`pic ${className ?? ""}`}
      ref={(img) => { if (img?.complete && img.naturalWidth) img.classList.add("is-loaded", "is-instant"); }}
      onLoad={(e) => e.currentTarget.classList.add("is-loaded")}
      onError={(e) => { e.currentTarget.classList.add("is-error"); onError?.(e); }}
    />
  );
}
