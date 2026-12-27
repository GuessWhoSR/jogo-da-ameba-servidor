import { useEffect, useRef } from "react";
import { ENEMY_BASE, type Enemy, type EnemyKind } from "./game";
import { drawAmeba, drawEnemy } from "./render";

// Animated ameba preview (menu hero, mutation cards, compendium, shop).
export function AmebaPreview({
  muts,
  passives,
  colorIdx,
  size,
  animate = true,
  accessory = null,
  character = 0,
  className,
  zoom = 0.215,
  march = false,
}: {
  muts: Record<string, number>;
  // Passivas vestidas no boneco (acessório legível do modelo oficial).
  passives?: Record<string, number>;
  colorIdx: number;
  size: number;
  animate?: boolean;
  accessory?: string | null;
  character?: number;
  className?: string;
  zoom?: number;
  march?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mutsRef = useRef(muts);
  mutsRef.current = muts;
  const passivesRef = useRef(passives);
  passivesRef.current = passives;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    let raf = 0;
    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const t = animate ? now / 1000 : 1.4;
      drawAmeba(ctx, size / 2, size / 2, size * zoom, Math.sin(t * 0.7) * 0.16, mutsRef.current, colorIdx, t, {
        accessory,
        passives: passivesRef.current,
        character,
        portrait: true,
        marching: march,
      });
      if (animate) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size, colorIdx, animate, accessory, character, zoom, march]);
  return <canvas ref={ref} className={className} style={className ? undefined : { width: size, height: size }} aria-hidden="true" />;
}

function fakeEnemy(kind: EnemyKind, gen = 0, elite = false, size = 104): Enemy {
  const base = ENEMY_BASE[kind];
  // Scale to the canvas so tentacles/wings/spikes stay inside the portrait.
  const r = Math.min(kind === "boss" ? 52 : 38, Math.max(15, Math.min(base.r, size * 0.24)));
  return {
    kind,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    hp: base.hp,
    maxHp: base.hp,
    r: elite ? r * 1.3 : r,
    speed: base.speed,
    dmg: base.dmg,
    xp: base.xp,
    touchCd: 0,
    poisonT: 0,
    poisonDps: 0,
    burnT: 0,
    burnDps: 0,
    shieldT: 0,
    gen,
    elite,
    affix: null,
    phase: 0,
    slowT: 0,
    slowMul: 0.45,
    stunT: 0,
    shootT: 1.6,
    chargeT: 0,
    abilityT: 0,
    telegraphT: 0,
    wob: 1.3,
    flashT: 0,
  };
}

// Animated creature preview for the bestiary (real in-game drawing).
export function EnemyPreview({
  kind,
  gen = 0,
  elite = false,
  size = 104,
  animate = true,
}: {
  kind: EnemyKind;
  gen?: number;
  elite?: boolean;
  size?: number;
  animate?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fakeRef = useRef<Enemy | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    fakeRef.current = fakeEnemy(kind, gen, elite, size);
    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const t = animate ? now / 1000 : 1.4;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      const e = fakeRef.current ?? fakeEnemy(kind, gen, elite, size);
      fakeRef.current = e;
      e.x = size / 2;
      e.y = size / 2 + 4;
      e.vx = 95;
      e.vy = 0;
      // Loop de demonstração: anda, mira (telegrafado) e ataca com a
      // arma/habilidade, igualzinho à partida.
      e.shootT -= dt;
      e.telegraphT = e.shootT < 0.45 && e.shootT > 0 ? 0.3 : 0;
      if (e.shootT <= 0) e.shootT = 2.6;
      // Close-up distance so the ghost materializes in its portrait.
      drawEnemy(ctx, e, t, Math.sin(t * 0.8) * 0.45, 90);
      if (animate) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [kind, gen, elite, size, animate]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden="true" />;
}
