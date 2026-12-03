import { OcgLocation, type SelectFieldPlace } from "@n1xx1/ocgcore-wasm";

/**
 * Zones libres d'après field_mask (bit à 1 = zone indisponible), relatif au joueur qui choisit :
 * bits 0-6 Zones Monstre, 8-15 Zones Magie/Piège (13 = Terrain, 14-15 = Pendule), +16 pour l'adversaire.
 */
export function freePlaces(player: number, mask: number): SelectFieldPlace[] {
  const places: SelectFieldPlace[] = [];
  for (let bit = 0; bit < 32; bit++) {
    if (mask & (1 << bit)) continue;
    const local = bit % 16;
    if (local === 7) continue; // bit inutilisé
    places.push({
      player: bit < 16 ? player : 1 - player,
      location: local < 8 ? OcgLocation.MZONE : OcgLocation.SZONE,
      sequence: local < 8 ? local : local - 8,
    });
  }
  return places;
}
