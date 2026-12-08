/**
 * Tapis vivant : dessiné par la carte graphique (shader), image par image.
 *   - fond aux couleurs des deux camps (rouge en haut, vert au milieu, bleu en bas) ;
 *   - brume d'énergie qui ondule lentement ;
 *   - veines de lumière qui parcourent les bords des zones ;
 *   - cercle magique qui tourne au centre du plateau ;
 *   - le camp du joueur dont c'est le tour s'éclaire (bleu : vous, rouge : l'adversaire).
 */
import { Geometry, Mesh, Shader } from "pixi.js";

const vertex = /* glsl */ `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

const fragment = /* glsl */ `
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform float uTime;
uniform vec2 uSize;     // taille du tapis (px)
uniform vec3 uGrid;     // marge, côté d'une case, écart (px)
uniform float uTurn;    // +1 : votre tour, -1 : celui de l'adversaire (glisse entre les deux)
uniform vec2 uCenter;   // centre du cercle magique (px, dans le tapis)
uniform float uRadius;
uniform float uFlash;   // éclat passager (changement de tour…)
// Thème : fond (haut, milieu, bas), brume (adversaire, vous, intensité), veines, cercle.
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uBot;
uniform vec3 uMistOpp;
uniform vec3 uMistMe;
uniform float uMist;
uniform vec3 uVeinOpp;
uniform vec3 uVeinMe;
uniform vec3 uCircle;
uniform float uStyle;   // motif : 0 losanges, 1 feuillage, 2 lave, 3 eau, 4 étoiles
uniform float uDetail;  // finesse (qualité) : couches de brume, 1 à 4 ; motif du thème à partir de 2

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uDetail) break;
    v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5;
  }
  return v;
}
vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
/** Distance aux bords des cellules de Voronoï (fissures). */
float voronoiEdge(vec2 x) {
  vec2 n = floor(x), f = fract(x);
  float md = 8.0, md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash2(n + g);
      o = 0.5 + 0.45 * sin(uTime * 0.25 + 6.2831 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) { md2 = md; md = d; } else if (d < md2) { md2 = d; }
    }
  }
  return sqrt(md2) - sqrt(md);
}
/** Reflets de lumière au fond de l'eau : réseau de lignes déformé par la houle. */
float caustics(vec2 p, float t) {
  vec2 q = p;
  for (int n = 0; n < 3; n++) q += vec2(sin(q.y * 1.3 + t), cos(q.x * 1.1 - t * 0.8)) * 0.6;
  float a = sin(q.x * 2.0) * sin(q.y * 2.0);
  return pow(1.0 - abs(a), 7.0);
}
float sdRound(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 px = vUV * uSize;
  float y = vUV.y;

  // Fond : les deux camps.
  vec3 col = y < 0.5 ? mix(uTop, uMid, smoothstep(0.0, 0.48, y)) : mix(uMid, uBot, smoothstep(0.52, 1.0, y));

  // Brume d'énergie (bruit déformé par lui-même : volutes).
  vec2 q = px / uSize.y * 2.6;
  // Qualité basse : une seule couche de bruit, sans volutes.
  float warp = uDetail > 1.5 ? fbm(q * 0.8 + vec2(uTime * 0.03, -uTime * 0.02)) : 0.5;
  float n = fbm(q + vec2(uTime * 0.045, -uTime * 0.028) + warp * 1.6);
  if (uDetail < 1.5) n = n * 2.0 - 0.05;
  col += (n - 0.45) * uMist * mix(uMistOpp, uMistMe, y);

  // Motif propre au thème.
  vec2 dq = px / 22.0;
  if (uStyle < 0.5 || uDetail < 1.5) {
    // Losanges très discrets (et motif unique en qualité basse).
    float diamond = min(abs(fract(dq.x + dq.y) - 0.5), abs(fract(dq.x - dq.y) - 0.5));
    col += vec3(0.018) * smoothstep(0.06, 0.0, diamond);
  } else if (uStyle < 1.5) {
    // Lumière qui passe à travers les feuilles, qui bouge avec le vent.
    float leaves = fbm(px / uSize.y * 5.0 + vec2(uTime * 0.05, uTime * 0.03) + warp);
    col += uMistMe * smoothstep(0.55, 0.78, leaves) * 0.12;
    col *= 0.85 + 0.3 * smoothstep(0.3, 0.6, leaves);
  } else if (uStyle < 2.5) {
    // Fissures de lave qui rougeoient et respirent.
    float e = voronoiEdge(px / (uSize.y * 0.16));
    float crack = smoothstep(0.09, 0.0, e);
    float heat = 0.35 + 0.25 * sin(uTime * 1.4 + n * 9.0);
    col += vec3(1.0, 0.32, 0.04) * crack * heat + vec3(1.0, 0.75, 0.3) * smoothstep(0.025, 0.0, e) * heat * 0.6;
  } else if (uStyle < 3.5) {
    // Reflets d'eau qui ondulent.
    float c = caustics(px / uSize.y * 5.0 + 23.0, uTime * 0.45);
    col += vec3(0.55, 0.9, 1.0) * c * 0.14;
  } else {
    // Champ d'étoiles qui scintillent, nébuleuse plus marquée.
    for (int layer = 0; layer < 2; layer++) {
      float size = layer == 0 ? 9.0 : 17.0;
      vec2 sp = px / size + float(layer) * 13.7;
      vec2 id = floor(sp);
      float h = hash(id);
      vec2 at = hash2(id) * 0.6 + 0.2;
      float d = length(fract(sp) - at);
      float tw = 0.45 + 0.55 * sin(uTime * (1.0 + h * 3.0) + h * 100.0);
      float star = step(layer == 0 ? 0.9 : 0.8, h) * smoothstep(layer == 0 ? 0.12 : 0.09, 0.0, d) * tw;
      col += mix(vec3(0.8, 0.85, 1.0), vec3(1.0, 0.85, 0.95), h) * star * (layer == 0 ? 0.7 : 1.0);
    }
    col += mix(uMistOpp, uMistMe, y) * smoothstep(0.5, 0.8, n) * 0.18;
  }

  // Camp du joueur qui a la main : s'éclaire doucement, avec la brume.
  float side = y > 0.5 ? 1.0 : -1.0;
  float lit = clamp(uTurn * side, 0.0, 1.0);
  vec3 tint = side > 0.0 ? vec3(0.31, 0.70, 1.0) : vec3(1.0, 0.38, 0.31);
  col += tint * lit * (0.05 + 0.07 * n) * smoothstep(0.02, 0.5, abs(y - 0.5));
  col += tint * uFlash * 0.12 * smoothstep(0.0, 0.5, abs(y - 0.5)) * step(0.0, uTurn * side);

  // Veines de lumière le long des bords des zones (seulement là où il y a des zones).
  float period = uGrid.y + uGrid.z;
  vec2 g = px - uGrid.x;
  vec2 cell = floor(g / period);
  vec2 m = g - cell * period;
  bool inside = g.x >= -4.0 && g.y >= -4.0 && cell.x < 8.0 && cell.y < 5.0;
  bool hole = (cell.y == 2.0 && cell.x != 2.0 && cell.x != 4.0) || (cell.y == 0.0 && cell.x == 0.0) || (cell.y == 4.0 && cell.x == 7.0);
  if (inside && !hole) {
    vec2 c = m - uGrid.y * 0.5;
    float d = abs(sdRound(c, vec2(uGrid.y * 0.5 - 1.0), 8.0));
    float line = exp(-d * 0.45);
    float wave = pow(0.5 + 0.5 * sin((px.x * 0.7 + px.y) * 0.011 - uTime * 1.3), 10.0);
    float flicker = 0.75 + 0.25 * noise(cell * 3.1 + uTime * 0.6);
    vec3 vein = y > 0.5 ? uVeinMe : uVeinOpp;
    col += vein * line * (0.035 + 0.55 * wave) * flicker;
  }

  // Cercle magique au centre, qui tourne lentement.
  vec2 p = px - uCenter;
  float r = length(p) / uRadius;
  float ang = atan(p.y, p.x);
  float rot = uTime * 0.12;
  float ca = cos(rot), sa = sin(rot);
  vec2 pr = vec2(ca * p.x - sa * p.y, sa * p.x + ca * p.y) / uRadius;
  float ring = smoothstep(0.018, 0.0, abs(r - 1.0)) + smoothstep(0.012, 0.0, abs(r - 0.86)) * 0.8 + smoothstep(0.01, 0.0, abs(r - 0.32)) * 0.6;
  float ticks = step(0.86, r) * step(r, 1.0) * smoothstep(0.35, 0.0, abs(fract((ang - rot * 2.0) * 36.0 / 6.2831853) - 0.5) - 0.32);
  float star = 0.0;
  for (int k = 0; k < 6; k++) {
    float a = float(k) * 1.0471976 + 0.5235988;
    star = max(star, smoothstep(0.012, 0.0, abs(dot(pr, vec2(cos(a), sin(a))) - 0.43)));
  }
  star *= step(r, 0.86);
  float circle = (ring + ticks * 0.6 + star * 0.7) * (0.55 + 0.45 * sin(uTime * 0.9));
  col += uCircle * circle * 0.13 * step(r, 1.05);

  // Vignettage et coins arrondis.
  vec2 uvc = vUV - 0.5;
  col *= 1.0 - dot(uvc, uvc) * 0.9;
  float edge = sdRound(px - uSize * 0.5, uSize * 0.5, 14.0);
  float alpha = smoothstep(0.5, -0.5, edge);
  finalColor = vec4(col * alpha, alpha);
}`;

/** Couleurs du thème passées au shader (voir themes.ts). */
export const THEME_VEC3 = ["uTop", "uMid", "uBot", "uMistOpp", "uMistMe", "uVeinOpp", "uVeinMe", "uCircle"] as const;

export interface LivingMat {
  mesh: Mesh<Geometry, Shader>;
  uniforms: { uTime: number; uTurn: number; uFlash: number; uMist: number; uStyle: number; uDetail: number } & Record<(typeof THEME_VEC3)[number], Float32Array>;
}

/** Tapis vivant sur une grille de points (déjà projetée) ; grid = marge, côté d'une case, écart (à plat). */
export function livingMat(grid: { positions: Float32Array; uvs: Float32Array; indices: Uint32Array }, w: number, h: number, cells: [number, number, number], circle: { x: number; y: number; r: number }): LivingMat {
  const geometry = new Geometry({
    attributes: { aPosition: grid.positions, aUV: grid.uvs },
    indexBuffer: grid.indices,
  });
  const shader = Shader.from({
    gl: { vertex, fragment },
    resources: {
      matUniforms: {
        uTime: { value: 0, type: "f32" },
        uSize: { value: new Float32Array([w, h]), type: "vec2<f32>" },
        uGrid: { value: new Float32Array(cells), type: "vec3<f32>" },
        uTurn: { value: 1, type: "f32" },
        uCenter: { value: new Float32Array([circle.x, circle.y]), type: "vec2<f32>" },
        uRadius: { value: circle.r, type: "f32" },
        uFlash: { value: 0, type: "f32" },
        ...Object.fromEntries(THEME_VEC3.map((k) => [k, { value: new Float32Array(3), type: "vec3<f32>" }])),
        uMist: { value: 0.16, type: "f32" },
        uStyle: { value: 0, type: "f32" },
        uDetail: { value: 4, type: "f32" },
      },
    },
  });
  const mesh = new Mesh({ geometry, shader });
  return { mesh, uniforms: shader.resources.matUniforms.uniforms };
}
