import { useEffect, useRef } from "react";
import { onQuality, quality } from "../pixi/quality.ts";

/**
 * Globe en fil de fer qui tourne doucement, pour illustrer le jeu en ligne : méridiens et parallèles,
 * joueurs (points) et duels (arcs lumineux entre deux points). Couleur prise sur --gold (couleur des menus).
 * Immobile si l'utilisateur réduit les animations ou si la qualité graphique est « Essentiel ».
 */
export function WireGlobe({ size }: { size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const R = size * 0.4, cx = size / 2, cy = size / 2, tilt = 0.38;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    let rgb = "217,173,85";
    const readColor = () => {
      const hex = getComputedStyle(canvas).getPropertyValue("--gold").trim();
      const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
      if (m) rgb = `${parseInt(m[1]!, 16)},${parseInt(m[2]!, 16)},${parseInt(m[3]!, 16)}`;
    };
    readColor();

    // Points sur la sphère (vecteurs unitaires), fixes : les « joueurs ».
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const vec = (lat: number, lon: number) => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)] as const;
    const players = Array.from({ length: 16 }, () => vec(Math.asin(rand() * 1.6 - 0.8), rand() * Math.PI * 2));

    /** Rotation du globe (angle a), puis inclinaison : renvoie [x écran, y écran, profondeur]. */
    const project = (v: readonly [number, number, number], a: number, lift = 1) => {
      const ca = Math.cos(a), sa = Math.sin(a);
      const x = v[0] * ca + v[2] * sa, z0 = -v[0] * sa + v[2] * ca, y0 = v[1];
      const y = y0 * ct - z0 * st, z = y0 * st + z0 * ct;
      return [cx + R * lift * x, cy - R * lift * y, z] as const;
    };
    const slerp = (p: readonly number[], q: readonly number[], t: number) => {
      const dot = Math.max(-1, Math.min(1, p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!));
      const w = Math.acos(dot), s = Math.sin(w) || 1;
      const k1 = Math.sin((1 - t) * w) / s, k2 = Math.sin(t * w) / s;
      return [p[0]! * k1 + q[0]! * k2, p[1]! * k1 + q[1]! * k2, p[2]! * k1 + q[2]! * k2] as const;
    };

    type Arc = { from: number; to: number; start: number; dur: number };
    const newArc = (now: number): Arc => {
      const from = Math.floor(rand() * players.length);
      let to = Math.floor(rand() * players.length);
      if (to === from) to = (to + 3) % players.length;
      return { from, to, start: now + rand() * 900, dur: 2200 + rand() * 1400 };
    };

    const line = (pts: (readonly [number, number, number])[], width: number) => {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!, b = pts[i]!;
        const z = (a[2] + b[2]) / 2;
        ctx.strokeStyle = `rgba(${rgb},${z > 0 ? 0.16 + 0.42 * z : 0.07 + 0.05 * (1 + z)})`;
        ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
    };

    const draw = (now: number, rot: number, arcs: Arc[] | null) => {
      ctx.clearRect(0, 0, size, size);
      const halo = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.35);
      halo.addColorStop(0, `rgba(${rgb},.10)`); halo.addColorStop(0.7, `rgba(${rgb},.05)`); halo.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = halo; ctx.fillRect(0, 0, size, size);
      // Parallèles et méridiens.
      for (let lat = -60; lat <= 60; lat += 30) {
        const r = (lat * Math.PI) / 180, pts = [];
        for (let i = 0; i <= 64; i++) pts.push(project(vec(r, (i / 64) * Math.PI * 2), rot));
        line(pts, lat === 0 ? 1.4 : 1);
      }
      for (let lon = 0; lon < 180; lon += 22.5) {
        const r = (lon * Math.PI) / 180, pts = [];
        for (let i = 0; i <= 64; i++) pts.push(project(vec((i / 64) * Math.PI * 2, r), rot));
        line(pts, 1);
      }
      // Contour.
      ctx.strokeStyle = `rgba(${rgb},.55)`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      // Joueurs.
      players.forEach((p, i) => {
        const [x, y, z] = project(p, rot);
        if (z < 0) return;
        const pulse = arcs ? 0.5 + 0.5 * Math.sin(now / 500 + i) : 0.6;
        ctx.fillStyle = `rgba(${rgb},${0.18 * pulse * z})`;
        ctx.beginPath(); ctx.arc(x, y, 3 + 5 * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${0.5 + 0.5 * z})`;
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
      });
      // Duels : arcs au-dessus de la surface.
      const list = arcs ?? [{ from: 0, to: 5, start: 0, dur: 1 }, { from: 2, to: 9, start: 0, dur: 1 }];
      for (const arc of list) {
        const t = arcs ? (now - arc.start) / arc.dur : 1;
        if (t <= 0) continue;
        const head = Math.min(1, t * 1.6), tail = Math.max(0, t * 1.6 - 0.6);
        const fade = t > 0.85 && arcs ? Math.max(0, (1 - t) / 0.15) : 1;
        const pts = [];
        for (let i = 0; i <= 40; i++) {
          const f = tail + ((head - tail) * i) / 40;
          pts.push(project(slerp(players[arc.from]!, players[arc.to]!, f), rot, 1 + 0.22 * Math.sin(Math.PI * f)));
        }
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1]!, b = pts[i]!;
          const alpha = (b[2] > -0.15 ? 0.9 : 0.25) * (i / pts.length) * fade;
          ctx.strokeStyle = `rgba(${rgb},${alpha})`; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        const h = pts.at(-1)!;
        if (head < 1 && h[2] > -0.15) {
          ctx.fillStyle = `rgba(255,255,255,${0.9 * fade})`;
          ctx.beginPath(); ctx.arc(h[0], h[1], 2.6, 0, Math.PI * 2); ctx.fill();
        }
      }
    };

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0, last = 0, rot = 0.6, frames = 0;
    let arcs: Arc[] = [];
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!last) { last = now; arcs = [newArc(now), newArc(now), newArc(now)]; }
      rot += Math.min(50, now - last) * 0.00018;
      last = now;
      arcs = arcs.map((a) => (now - a.start > a.dur ? newArc(now) : a));
      if (++frames % 30 === 0) readColor();
      draw(now, rot, arcs);
    };
    const restart = () => {
      cancelAnimationFrame(raf); raf = 0; last = 0;
      readColor();
      if (motion.matches || quality().still) draw(0, rot, null);
      else raf = requestAnimationFrame(tick);
    };
    restart();
    motion.addEventListener("change", restart);
    const offQuality = onQuality(restart);
    // Changement de couleur des menus alors que l'animation est arrêtée.
    const observer = new MutationObserver(() => { if (!raf) restart(); });
    const app = canvas.closest(".app");
    if (app) observer.observe(app, { attributes: true, attributeFilter: ["data-ui"] });
    return () => { cancelAnimationFrame(raf); motion.removeEventListener("change", restart); offQuality(); observer.disconnect(); };
  }, [size]);
  return <canvas ref={ref} className="wireglobe" style={{ width: size, height: size }} aria-hidden="true" />;
}
