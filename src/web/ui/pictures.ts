/** Affichage des images de cartes (servies et mises en cache par le serveur, voir vite.config.ts). */
import { createContext, useContext } from "react";

export const PicturesContext = createContext(true);
export const usePictures = () => useContext(PicturesContext);

export const pictureUrl = (code: number, size: "small" | "full" | "cropped" = "small") =>
  `${import.meta.env.BASE_URL}data/pics/${size}/${code}.jpg`;

/** Codes dont l'image est introuvable : on n'essaie plus. */
export const missingPictures = new Set<number>();

const KEY = "ygo.pictures";
export function loadPicturesSetting(): boolean {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}
export function savePicturesSetting(on: boolean): void {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* stockage indisponible */ }
}
