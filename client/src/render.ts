// Canvas rendering: a primordial soup inside a Petri dish. Everything is
// drawn procedurally — membranes wobble, mutations show on the body.

import {
  ACCESSORIES_RETIRED, ACCESSORY_BY_ID, ACTIVES, ARENA_R, ELITE_AFFIX_BY_ID, MAPS, MUTATIONS,
  SIGNAL_BY_ID, SKINS, STRAINS, equippedIds, statsFor,
  type Enemy, type GameState, type Player,
} from "./game";
import {
  BOSS_NAMES, BOSS_SPRITES, CHARACTER_NAMES, CHARACTER_SPRITES, DNA_KEY,
  ENEMY_SPRITES, HEAL_KEY, MINI_AMEBA_KEY, WALK_FRAME_COUNT,
  accessorySpriteKey, animSpriteKey, drawSprite, hasSprite,
  powerSpriteKey, spriteAspect, spritesReady, turnSpriteKey, walkSpriteKey,
} from "./sprites";
import { WALK_DRAW, WALK_HEAD } from "./walk-fit";
import {
  CHAR_SLOT_FIT, CHARACTER_ANCHORS, CHARACTER_MEASURES, CHARACTER_MODEL,
  MODEL, partSpriteFit, resolveBodyParts,
  type BodyPlacement, type CharacterModel,
} from "./modelo";
import { tr, tf } from "./i18n";

// Opções de clareza/performance (menu Opções + pause): opacidade dos
// efeitos, números de dano, reduzir flash e qualidade. O App empurra
// os valores pra cá; o desenho só obedece.
export interface RenderOptions {
  fxOpacity: number; // 0.25..1
  damageNumbers: boolean;
  damageSize: number; // 0.7..1.6
  reduceFlash: boolean;
  quality: number; // 0 alta, 1 média, 2 baixa (automática ou manual)
}
const renderOpts: RenderOptions = {
  fxOpacity: 0.85,
  damageNumbers: true,
  damageSize: 1,
  reduceFlash: false,
  quality: 0,
};
export function setRenderOptions(opts: Partial<RenderOptions>) {
  Object.assign(renderOpts, opts);
}
export function getRenderOptions(): RenderOptions {
  return renderOpts;
}
// Brilho (shadowBlur) é o efeito mais caro no celular: qualidade
// baixa desliga, média corta pela metade, reduzir flash também alivia.
function sb(n: number): number {
  if (renderOpts.quality >= 2) return 0;
  const mul = (renderOpts.quality === 1 ? 0.45 : 1) * (renderOpts.reduceFlash ? 0.5 : 1);
  return n * mul;
}
const fxA = () => renderOpts.fxOpacity;

export const PLAYER_COLORS = SKINS;

const MAX_BY_ID = new Map(
  [...MUTATIONS, ...ACTIVES].map((d) => [d.id, { max: d.max, color: d.color }]),
);

// Deterministic agar texture.
const BUBBLES: { x: number; y: number; r: number; a: number }[] = [];
const SPECKS: { x: number; y: number; r: number; hue: number }[] = [];
{
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 230; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * (ARENA_R - 60);
    BUBBLES.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 6 + rand() * 42, a: 0.04 + rand() * 0.09 });
  }
  for (let i = 0; i < 460; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * (ARENA_R - 30);
    SPECKS.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 1 + rand() * 2.6, hue: rand() });
  }
}

function blobPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  t: number,
  wobble: number,
  phase = 0,
) {
  ctx.beginPath();
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const w =
      1 +
      Math.sin(a * 3 + t * 3.1 + phase) * wobble +
      Math.sin(a * 5 - t * 4.3 + phase * 2) * wobble * 0.6 +
      Math.sin(a * 2 + t * 1.7) * wobble * 0.5;
    const px = x + Math.cos(a) * r * w;
    const py = y + Math.sin(a) * r * w;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export interface AmebaOpts {
  hurt?: boolean;
  // Tempo restante do flash de dano: a pose de apanhar só segura o
  // começo dele, senão ela também esconde o ciclo de andar.
  hurtT?: number;
  down?: boolean;
  dashing?: boolean;
  shield?: boolean;
  invis?: boolean;
  buff?: boolean;
  accessory?: string | null;
  // Passivas da lojinha: NÃO aparecem no visual (decisão do Julio);
  // o campo fica só pra compatibilidade de quem chama.
  passives?: Record<string, number>;
  // Personagem jogável (índice em STRAINS): silhueta e cara próprias.
  character?: number;
  // Usando poder agora (pose de ataque) e intensidade do andar 0..1.
  attacking?: boolean;
  moving?: number;
  // Retrato (menus/loja/seleção): personagem em pé, de frente.
  portrait?: boolean;
  // Retrato marchando no lugar (herói da tela inicial): ciclo de
  // andar sem sair do palco, pra mostrar o boneco vivo.
  marching?: boolean;
  vx?: number;
  vy?: number;
  // Identidade do jogador pra fase do ciclo de andar acumular por
  // pessoa (sem isto, todo mundo marcharia sincronizado e a fase
  // pularia ao mudar de velocidade). Quem chama passa o objeto do
  // jogador; retrato/menu usa uma chave por personagem.
  entity?: object;
  // Velocidade real em px/s: o ritmo do passo sai daqui (passada de
  // tamanho fixo), não de um relógio genérico.
  speed?: number;
}

// Little animated helpers for max-level power auras.
function drawButterfly(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, color: string, s = 1) {
  const flap = Math.abs(Math.sin(t * 16)) * 0.85 + 0.15;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = color;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side * flap, 1);
    ctx.beginPath();
    ctx.ellipse(6, -3, 7, 4.6, -0.5, 0, Math.PI * 2);
    ctx.ellipse(5, 3.4, 5.4, 3.6, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = "#2b1a33";
  ctx.beginPath();
  ctx.ellipse(0, 0, 1.8, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFlame(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, t: number, seed: number) {
  const flick = 1 + Math.sin(t * 13 + seed * 7) * 0.28;
  const h = size * 2.1 * flick;
  const sway = Math.sin(t * 9 + seed * 5) * size * 0.35;
  const grad = ctx.createLinearGradient(x, y, x + sway, y - h);
  grad.addColorStop(0, "rgba(255,90,30,0.9)");
  grad.addColorStop(0.55, "rgba(255,160,50,0.85)");
  grad.addColorStop(1, "rgba(255,225,120,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x - size * 0.62, y);
  ctx.quadraticCurveTo(x - size * 0.5, y - h * 0.55, x + sway, y - h);
  ctx.quadraticCurveTo(x + size * 0.5, y - h * 0.55, x + size * 0.62, y);
  ctx.closePath();
  ctx.fill();
}

function drawLightning(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, angle: number, t: number, seed: number) {
  ctx.save();
  ctx.strokeStyle = "rgba(255,240,150,0.95)";
  ctx.shadowColor = "#ffe14d";
  ctx.shadowBlur = sb(8);
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y);
  const steps = 4;
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    const jitter = i === steps ? 0 : Math.sin(t * 31 + seed * 9 + i * 4.7) * len * 0.16;
    const px = x + Math.cos(angle) * len * f - Math.sin(angle) * jitter;
    const py = y + Math.sin(angle) * len * f + Math.cos(angle) * jitter;
    ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}


// ---- mythic skin effects: living light around the body ----
// phase "behind" draws auras/rings/orbits under the body; "front" draws
// flames, arcs and shards over it. Everything is a function of t, so the
// menu preview, the shop and the game all animate the same way.
export type MythicFx = "inferno" | "neon" | "tempestade" | "cosmos" | "aurora" | "frostfire";

function drawMythicFx(
  ctx: CanvasRenderingContext2D,
  r: number,
  t: number,
  fx: MythicFx,
  phase: "behind" | "front",
) {
  if (fx === "inferno") {
    if (phase === "behind") {
      const pulse = 1 + Math.sin(t * 5.2) * 0.08;
      const grad = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 2.1 * pulse);
      grad.addColorStop(0, "rgba(255,122,60,0.5)");
      grad.addColorStop(0.55, "rgba(255,60,30,0.22)");
      grad.addColorStop(1, "rgba(255,60,30,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.1 * pulse, 0, Math.PI * 2);
      ctx.fill();
      // Embers spiraling up around the body.
      for (let i = 0; i < 14; i++) {
        const f = ((t * 0.55 + i / 14) % 1 + 1) % 1;
        const a = i * 2.4 + t * 1.6 + f * 2.2;
        const d = r * (1.25 - f * 0.35);
        ctx.fillStyle = `rgba(255,${150 + Math.round((1 - f) * 80)},60,${0.9 - f * 0.75})`;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * d, Math.sin(a) * d - f * r * 0.9, 2.6 - f * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + Math.sin(t * 2.6 + i) * 0.14;
        drawFlame(ctx, Math.cos(a) * r * 1.02, Math.sin(a) * r * 1.02 + r * 0.18, r * 0.34, t, i * 1.9);
      }
      if (Math.sin(t * 7.3) > 0.72) {
        drawLightning(ctx, -r * 0.7, -r * 0.9, r * 1.1, -0.7 + Math.sin(t * 3) * 0.4, t, 4);
      }
    }
    return;
  }
  if (fx === "neon") {
    if (phase === "behind") {
      // Rotating segmented holo-ring + scanning arc.
      ctx.save();
      ctx.shadowColor = "#22d3ee";
      ctx.shadowBlur = sb(14);
      for (let i = 0; i < 6; i++) {
        const start = t * 1.5 + (i / 6) * Math.PI * 2;
        ctx.strokeStyle = i % 2 ? "rgba(255,77,216,0.9)" : "rgba(34,211,238,0.95)";
        ctx.lineWidth = r * 0.09;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.52, start, start + 0.62);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(180,250,255,0.85)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.78, -t * 2.3, -t * 2.3 + 1.15);
      ctx.stroke();
      ctx.restore();
      // Orbiting drone orbs with light trails.
      for (let i = 0; i < 3; i++) {
        const a = t * 2.6 + (i / 3) * Math.PI * 2;
        const ox = Math.cos(a) * r * 1.52;
        const oy = Math.sin(a) * r * 1.52;
        ctx.strokeStyle = "rgba(34,211,238,0.45)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.52, a - 0.55, a);
        ctx.stroke();
        ctx.fillStyle = "#e0fbff";
        ctx.shadowColor = "#22d3ee";
        ctx.shadowBlur = sb(12);
        ctx.beginPath();
        ctx.arc(ox, oy, r * 0.11, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    } else {
      // Circuit traces pulsing over the membrane.
      ctx.strokeStyle = `rgba(140,250,255,${0.55 + Math.sin(t * 6) * 0.3})`;
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      for (let i = 0; i < 5; i++) {
        const a = i * 1.35 + 0.4;
        const x1 = Math.cos(a) * r * 0.3;
        const y1 = Math.sin(a) * r * 0.3;
        const x2 = Math.cos(a) * r * 0.72;
        const y2 = Math.sin(a) * r * 0.72;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.fillStyle = "#ff4dd8";
        ctx.beginPath();
        ctx.arc(x2, y2, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }
  if (fx === "tempestade") {
    if (phase === "behind") {
      const grad = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 2);
      grad.addColorStop(0, "rgba(255,225,77,0.42)");
      grad.addColorStop(0.6, "rgba(109,40,217,0.2)");
      grad.addColorStop(1, "rgba(109,40,217,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2, 0, Math.PI * 2);
      ctx.fill();
      // Storm cloud puffs orbiting overhead.
      for (let i = 0; i < 5; i++) {
        const a = t * 0.9 + (i / 5) * Math.PI * 2;
        const cx = Math.cos(a) * r * 1.35;
        const cy = Math.sin(a) * r * 0.7 - r * 0.75;
        ctx.fillStyle = "rgba(76,55,140,0.85)";
        ctx.beginPath();
        ctx.ellipse(cx, cy, r * 0.42, r * 0.24, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + r * 0.28, cy + r * 0.06, r * 0.3, r * 0.18, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + t * 1.3;
        if (Math.sin(t * 9 + i * 2.7) > 0.25) {
          drawLightning(
            ctx,
            Math.cos(a) * r * 0.85,
            Math.sin(a) * r * 0.85,
            r * 0.95,
            a + Math.sin(t * 5 + i) * 0.5,
            t,
            i * 3.1,
          );
        }
      }
      sparkle(ctx, Math.cos(t * 3.1) * r * 1.25, Math.sin(t * 3.1) * r * 1.25, r * 0.16, "#fff3b3");
    }
    return;
  }
  if (fx === "cosmos") {
    if (phase === "behind") {
      const hue = (t * 26) % 360;
      const grad = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 2.15);
      grad.addColorStop(0, `hsla(${hue} 90% 68% / 0.42)`);
      grad.addColorStop(0.6, `hsla(${(hue + 80) % 360} 85% 55% / 0.2)`);
      grad.addColorStop(1, "rgba(20,8,50,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.15, 0, Math.PI * 2);
      ctx.fill();
      // Tilted planetary ring.
      ctx.save();
      ctx.rotate(-0.42 + Math.sin(t * 0.8) * 0.08);
      ctx.strokeStyle = "rgba(255,200,250,0.75)";
      ctx.lineWidth = r * 0.07;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.72, r * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(140,220,255,0.55)";
      ctx.lineWidth = r * 0.04;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.92, r * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      // Orbiting moons.
      for (let i = 0; i < 3; i++) {
        const a = t * (1.1 + i * 0.35) + i * 2.2;
        const d = r * (1.45 + i * 0.28);
        ctx.fillStyle = ["#ffd1ec", "#bdeaff", "#e4ffb3"][i] ?? "#ffffff";
        ctx.shadowColor = ctx.fillStyle as string;
        ctx.shadowBlur = sb(10);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * d, Math.sin(a) * d * 0.72, r * (0.13 - i * 0.025), 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    } else {
      for (let i = 0; i < 7; i++) {
        const a = i * 2.39 + t * 0.5;
        const d = r * (0.35 + ((i * 37) % 55) / 100);
        sparkle(
          ctx,
          Math.cos(a) * d,
          Math.sin(a) * d,
          r * (0.09 + Math.abs(Math.sin(t * 3.4 + i * 1.7)) * 0.09),
          "#ffffff",
        );
      }
    }
    return;
  }
  if (fx === "aurora") {
    if (phase === "behind") {
      // Flowing light ribbons rotating slowly around the body.
      for (let band = 0; band < 3; band++) {
        const colors = ["rgba(52,211,153,0.5)", "rgba(56,200,255,0.42)", "rgba(199,146,255,0.42)"];
        ctx.strokeStyle = colors[band] ?? colors[0]!;
        ctx.lineWidth = r * (0.3 - band * 0.06);
        ctx.lineCap = "round";
        ctx.beginPath();
        const rr = r * (1.42 + band * 0.24);
        const start = t * (0.55 + band * 0.22) + band * 2.1;
        for (let i = 0; i <= 26; i++) {
          const a = start + (i / 26) * Math.PI * 1.25;
          const wob = Math.sin(a * 3.2 + t * 2.4 + band) * r * 0.13;
          const px = Math.cos(a) * (rr + wob);
          const py = Math.sin(a) * (rr + wob) * 0.86;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      for (let i = 0; i < 10; i++) {
        const a = i * 2.5 + t * 0.7;
        const d = r * (1.3 + ((i * 29) % 50) / 100);
        ctx.fillStyle = `rgba(220,255,240,${0.35 + Math.abs(Math.sin(t * 2.8 + i * 2)) * 0.55})`;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      sparkle(ctx, Math.cos(t * 2.2) * r * 1.18, Math.sin(t * 2.2) * r * 1.05, r * 0.17, "#c8ffe8");
      sparkle(ctx, Math.cos(t * 2.2 + Math.PI) * r * 1.18, Math.sin(t * 2.2 + Math.PI) * r * 1.05, r * 0.13, "#e3ccff");
    }
    return;
  }
  // frostfire: metade gelo, metade fogo, girando sem parar.
  if (phase === "behind") {
    const grad = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 2.05);
    grad.addColorStop(0, "rgba(125,211,252,0.38)");
    grad.addColorStop(0.55, "rgba(255,122,60,0.2)");
    grad.addColorStop(1, "rgba(255,122,60,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.05, 0, Math.PI * 2);
    ctx.fill();
    // Orbiting ice shards.
    for (let i = 0; i < 6; i++) {
      const a = t * 1.9 + (i / 6) * Math.PI * 2;
      const ox = Math.cos(a) * r * 1.5;
      const oy = Math.sin(a) * r * 1.5;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(a + Math.PI / 2 + t * 2);
      ctx.fillStyle = "rgba(200,242,255,0.95)";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.24);
      ctx.lineTo(r * 0.1, 0);
      ctx.lineTo(0, r * 0.24);
      ctx.lineTo(-r * 0.1, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + t * 1.1;
      drawFlame(ctx, Math.cos(a) * r * 1.04, Math.sin(a) * r * 1.04 + r * 0.16, r * 0.3, t, i * 2.3);
    }
    if (Math.sin(t * 6.1) > 0.6) {
      drawLightning(ctx, r * 0.6, -r * 0.95, r * 1, -0.4, t, 7);
    }
    sparkle(ctx, -r * 0.8, r * 0.7, r * 0.14, "#dff6ff");
  }
}

// ---- shop accessories, drawn in the ameba's rotated frame (+x = front) ----

function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x, y, x + s, y);
  ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y);
  ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fill();
}

function drawWings(
  ctx: CanvasRenderingContext2D,
  r: number,
  t: number,
  kind: "small" | "angel" | "dragon",
) {
  const flap = Math.sin(t * (kind === "small" ? 22 : 9)) * (kind === "small" ? 0.4 : 0.22);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(-r * 0.35, side * r * 0.45);
    ctx.rotate(side * (2.25 + flap));
    if (kind === "dragon") {
      const len = r * 2.1;
      ctx.fillStyle = "rgba(120,20,40,0.92)";
      ctx.strokeStyle = "#3a0a18";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.55, -r * 0.85, len, -r * 0.55);
      ctx.quadraticCurveTo(len * 0.8, -r * 0.1, len * 0.88, r * 0.28);
      ctx.quadraticCurveTo(len * 0.6, r * 0.12, len * 0.62, r * 0.55);
      ctx.quadraticCurveTo(len * 0.35, r * 0.3, 0, r * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,150,150,0.6)";
      ctx.lineWidth = 2;
      for (const f of [0.45, 0.7, 0.95]) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len * f, -r * 0.55 * f);
        ctx.stroke();
      }
    } else if (kind === "angel") {
      const len = r * 1.95;
      for (let i = 0; i < 4; i++) {
        const f = 1 - i * 0.17;
        ctx.save();
        ctx.rotate(i * 0.24);
        ctx.fillStyle = i % 2 ? "#eef6ff" : "#ffffff";
        ctx.strokeStyle = "rgba(160,200,235,0.9)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse((len * f) / 2, 0, (len * f) / 2, r * (0.3 - i * 0.035), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else {
      const len = r * 1.15;
      for (let i = 0; i < 2; i++) {
        ctx.save();
        ctx.rotate(i * 0.5);
        ctx.fillStyle = "rgba(255,230,250,0.55)";
        ctx.strokeStyle = "rgba(255,190,235,0.95)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse((len * (1 - i * 0.3)) / 2, 0, (len * (1 - i * 0.3)) / 2, r * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }
}

function drawCape(
  ctx: CanvasRenderingContext2D,
  r: number,
  t: number,
  fill: string,
  trim: string,
  collar: boolean,
) {
  const wave = Math.sin(t * 7) * r * 0.14;
  ctx.fillStyle = fill;
  ctx.strokeStyle = trim;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-r * 0.25, -r * 0.72);
  ctx.quadraticCurveTo(-r * 1.7, -r * 1.05 + wave, -r * 2.15, -r * 0.35 + wave);
  ctx.quadraticCurveTo(-r * 1.85, wave * 1.4, -r * 2.2, r * 0.4 - wave);
  ctx.quadraticCurveTo(-r * 1.6, r * 1.0 - wave, -r * 0.25, r * 0.72);
  ctx.quadraticCurveTo(-r * 0.75, 0, -r * 0.25, -r * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (collar) {
    ctx.fillStyle = fill;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.05, side * r * 0.35);
      ctx.lineTo(-r * 0.55, side * r * 1.15);
      ctx.lineTo(-r * 0.15, side * r * 0.95);
      ctx.lineTo(r * 0.3, side * r * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
}

function drawAccessoryBehind(ctx: CanvasRenderingContext2D, id: string, r: number, t: number) {
  switch (id) {
    case "asinhas":
      drawWings(ctx, r, t, "small");
      break;
    case "asas-anjo":
      drawWings(ctx, r, t, "angel");
      break;
    case "asas-dragao":
      drawWings(ctx, r, t, "dragon");
      break;
    case "capa-heroi":
      drawCape(ctx, r, t, "#d62839", "#8c1220", false);
      break;
    case "capa-vampiro":
      drawCape(ctx, r, t, "#2a0a2e", "#7a1f3a", true);
      break;
    case "manto-real":
      drawCape(ctx, r, t, "#5b21b6", "#ffc24d", true);
      sparkle(ctx, -r * 1.5, -r * 0.5 + Math.sin(t * 7) * r * 0.1, r * 0.14, "#ffe9a8");
      sparkle(ctx, -r * 1.85, r * 0.35, r * 0.11, "#ffe9a8");
      break;
    case "orelhas-raposa": {
      // Big fluffy fox tail sweeping behind.
      const sway = Math.sin(t * 5) * 0.18;
      ctx.save();
      ctx.translate(-r * 0.65, r * 0.25);
      ctx.rotate(Math.PI + 0.5 + sway);
      const grad = ctx.createLinearGradient(0, 0, r * 1.9, 0);
      grad.addColorStop(0, "#e8762a");
      grad.addColorStop(0.72, "#f49a4a");
      grad.addColorStop(1, "#fff3e0");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.34);
      ctx.quadraticCurveTo(r * 1.1, -r * 0.62, r * 1.9, 0);
      ctx.quadraticCurveTo(r * 1.1, r * 0.62, 0, r * 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }
    case "rabo-sereia": {
      const sway = Math.sin(t * 6) * 0.25;
      ctx.save();
      ctx.translate(-r * 0.7, 0);
      ctx.rotate(Math.PI + sway);
      const grad = ctx.createLinearGradient(0, 0, r * 1.6, 0);
      grad.addColorStop(0, "#1fb6a6");
      grad.addColorStop(1, "#7a5cff");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.42);
      ctx.quadraticCurveTo(r * 0.9, -r * 0.3, r * 1.35, 0);
      ctx.quadraticCurveTo(r * 0.9, r * 0.3, 0, r * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 1.6;
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(r * 0.32 * i, 0, r * 0.3, -1.1, 1.1);
        ctx.stroke();
      }
      // tail fin
      ctx.fillStyle = "rgba(150,120,255,0.9)";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(r * 1.3, 0);
        ctx.quadraticCurveTo(r * 1.85, side * r * 0.75, r * 2.05, side * r * 0.95);
        ctx.quadraticCurveTo(r * 1.7, side * r * 0.25, r * 1.45, side * r * 0.1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case "asas-fenix": {
      // Asas de fogo vivo: penas de chama batendo sem parar.
      const flap = Math.sin(t * 8.5) * 0.3;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          const a = side * (2.15 + i * 0.34 + flap * (1 - i * 0.12));
          const len = r * (2.05 - i * 0.24);
          const bx = -r * 0.3 + Math.cos(a) * r * 0.35;
          const by = side * r * 0.42 + Math.sin(a) * r * 0.35;
          const tx = -r * 0.3 + Math.cos(a) * len;
          const ty = side * r * 0.42 + Math.sin(a) * len;
          const grad = ctx.createLinearGradient(bx, by, tx, ty);
          grad.addColorStop(0, "rgba(255,214,120,0.95)");
          grad.addColorStop(0.55, "rgba(255,122,60,0.92)");
          grad.addColorStop(1, "rgba(200,30,20,0.25)");
          ctx.strokeStyle = grad;
          ctx.lineWidth = r * (0.34 - i * 0.04);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(
            (bx + tx) / 2 + Math.sin(t * 11 + i * 2 + side) * r * 0.12,
            (by + ty) / 2,
            tx,
            ty,
          );
          ctx.stroke();
        }
      }
      break;
    }
    case "anel-neon": {
      // Anel holográfico segmentado girando ao redor do corpo.
      ctx.save();
      ctx.shadowColor = "#22d3ee";
      ctx.shadowBlur = sb(16);
      for (let i = 0; i < 7; i++) {
        const start = t * 1.9 + (i / 7) * Math.PI * 2;
        ctx.strokeStyle = i % 2 ? "rgba(255,77,216,0.95)" : "rgba(34,211,238,0.95)";
        ctx.lineWidth = r * 0.1;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.58, start, start + 0.55);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case "manto-galaxia": {
      drawCape(ctx, r, t, "#17103d", "#a86bff", true);
      // Estrelas vivas tecidas no manto.
      for (let i = 0; i < 12; i++) {
        const f = ((i * 37) % 100) / 100;
        const sx = -r * (0.55 + f * 1.45);
        const sy = Math.sin(i * 2.7 + t * 1.4) * r * (0.25 + f * 0.5);
        sparkle(ctx, sx, sy, r * (0.07 + Math.abs(Math.sin(t * 3.6 + i * 1.9)) * 0.08), i % 3 ? "#ffffff" : "#ffd1ec");
      }
      break;
    }
    case "cristais-eternos": {
      // Fragmentos de luz orbitando em dois anéis.
      for (let ring = 0; ring < 2; ring++) {
        const n = ring === 0 ? 5 : 4;
        const dist = r * (1.45 + ring * 0.34);
        const speed = ring === 0 ? 2.1 : -1.5;
        for (let i = 0; i < n; i++) {
          const a = t * speed + (i / n) * Math.PI * 2 + ring;
          const ox = Math.cos(a) * dist;
          const oy = Math.sin(a) * dist * 0.9;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.rotate(a + t * 2.4);
          ctx.shadowColor = ring ? "#ff4dd8" : "#38c8ff";
          ctx.shadowBlur = sb(13);
          ctx.fillStyle = ring ? "rgba(255,170,240,0.95)" : "rgba(190,240,255,0.95)";
          ctx.beginPath();
          ctx.moveTo(0, -r * 0.27);
          ctx.lineTo(r * 0.13, 0);
          ctx.lineTo(0, r * 0.27);
          ctx.lineTo(-r * 0.13, 0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
      break;
    }
    case "mochila-explorador": {
      // Mochila nas costas com bolso, fivelas e cantil.
      ctx.save();
      ctx.translate(-r * 0.92, 0);
      ctx.rotate(Math.sin(t * 6) * 0.06);
      ctx.fillStyle = "#8a5a2b";
      ctx.strokeStyle = "#0a0f12";
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      ctx.beginPath();
      ctx.roundRect(-r * 0.52, -r * 0.78, r * 0.78, r * 1.56, r * 0.34);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#c98a3d";
      ctx.beginPath();
      ctx.roundRect(-r * 0.52, -r * 0.78, r * 0.78, r * 0.5, r * 0.3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#5c7a3c";
      ctx.beginPath();
      ctx.roundRect(-r * 0.44, r * 0.02, r * 0.56, r * 0.62, r * 0.16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#38c8ff";
      ctx.beginPath();
      ctx.arc(-r * 0.16, -r * 0.52, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "capa-rasgada": {
      drawCape(ctx, r, t, "#3a3f4a", "#14181c", true);
      ctx.fillStyle = "#565e6e";
      for (let i = 0; i < 4; i++) {
        const px = -r * (1.25 + (i % 2) * 0.5);
        const py = (i - 1.5) * r * 0.42 + Math.sin(t * 7 + i) * r * 0.08;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - r * 0.34, py + r * 0.14);
        ctx.lineTo(px - r * 0.05, py + r * 0.3);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    default:
      break;
  }
}

function drawHalo(ctx: CanvasRenderingContext2D, r: number, t: number, celestial: boolean) {
  const bob = Math.sin(t * 3.2) * r * 0.07;
  ctx.save();
  ctx.translate(-r * 0.12, bob);
  ctx.shadowColor = "#ffc24d";
  ctx.shadowBlur = sb(celestial ? 22 : 13);
  ctx.strokeStyle = "#ffd76a";
  ctx.lineWidth = r * 0.13;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.58, r * 0.82, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#fff3d6";
  ctx.lineWidth = r * 0.05;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.58, r * 0.82, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  if (celestial) {
    ctx.save();
    ctx.translate(-r * 0.12, bob);
    ctx.strokeStyle = "rgba(255,240,200,0.85)";
    ctx.lineWidth = r * 0.06;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.78, r * 1.05, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    for (let i = 0; i < 4; i++) {
      const a = t * 1.8 + (i / 4) * Math.PI * 2;
      sparkle(
        ctx,
        -r * 0.12 + Math.cos(a) * r * 0.95,
        bob + Math.sin(a) * r * 1.2,
        r * (0.13 + Math.abs(Math.sin(t * 4 + i)) * 0.08),
        "#ffe9a8",
      );
    }
  }
}

function drawCrown(ctx: CanvasRenderingContext2D, r: number, t: number, diamond: boolean) {
  ctx.save();
  ctx.translate(-r * 0.18, 0);
  ctx.rotate(-Math.PI / 2);
  const w = r * 1.15;
  const h = r * (diamond ? 0.78 : 0.66);
  const grad = ctx.createLinearGradient(0, -h, 0, 0);
  grad.addColorStop(0, diamond ? "#fff0b8" : "#ffe08a");
  grad.addColorStop(1, "#e8a81c");
  ctx.fillStyle = grad;
  ctx.strokeStyle = "#9a6a08";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(-w / 2, -h * 0.75);
  ctx.lineTo(-w * 0.25, -h * 0.35);
  ctx.lineTo(0, -h);
  ctx.lineTo(w * 0.25, -h * 0.35);
  ctx.lineTo(w / 2, -h * 0.75);
  ctx.lineTo(w / 2, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#c47f10";
  ctx.fillRect(-w / 2, -r * 0.16, w, r * 0.16);
  const gems = diamond ? ["#7ae0ff", "#ff8ad8", "#ffffff", "#8affc1", "#c792ff"] : ["#ff4d6d", "#38c8ff", "#3ce88a"];
  gems.forEach((color, i) => {
    const gx = (i - (gems.length - 1) / 2) * w * 0.24;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(gx, -r * 0.3, r * (diamond ? 0.1 : 0.085), 0, Math.PI * 2);
    ctx.fill();
  });
  for (const gx of [-w / 2, 0, w / 2]) {
    ctx.fillStyle = diamond ? "#dff6ff" : "#ffd76a";
    ctx.beginPath();
    ctx.arc(gx, gx === 0 ? -h : -h * 0.75, r * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (diamond) {
    sparkle(ctx, -r * 0.75, -r * 0.55, r * (0.12 + Math.abs(Math.sin(t * 5)) * 0.09), "#ffffff");
    sparkle(ctx, r * 0.35, r * 0.6, r * (0.1 + Math.abs(Math.cos(t * 4.2)) * 0.08), "#bdeaff");
  }
}

function drawAccessoryFront(ctx: CanvasRenderingContext2D, id: string, r: number, t: number) {
  switch (id) {
    case "fedora-mafioso": {
      ctx.save();
      ctx.translate(-r * 0.12, 0);
      ctx.rotate(-0.1);
      ctx.fillStyle = "#2b2135";
      ctx.strokeStyle = "#0a0f12";
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.82, r * 1.08, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#3d2f4d";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.52, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#a855f7";
      ctx.lineWidth = r * 0.16;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.56, r * 0.76, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#ffc24d";
      ctx.beginPath();
      ctx.ellipse(r * 0.3, -r * 0.62, r * 0.2, r * 0.09, -0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
    case "oculos-corrida": {
      ctx.save();
      ctx.translate(r * 0.5, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "rgba(56,200,255,0.92)";
      ctx.strokeStyle = "#0a0f12";
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      ctx.beginPath();
      ctx.roundRect(-r * 0.78, -r * 0.3, r * 1.56, r * 0.6, r * 0.28);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = r * 0.1;
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, r * 0.12);
      ctx.lineTo(-r * 0.1, -r * 0.16);
      ctx.moveTo(r * 0.05, r * 0.12);
      ctx.lineTo(r * 0.5, -r * 0.16);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "mascara-gas": {
      ctx.save();
      ctx.translate(r * 0.62, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "#4d5c3c";
      ctx.strokeStyle = "#0a0f12";
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      ctx.beginPath();
      ctx.roundRect(-r * 0.62, -r * 0.42, r * 1.24, r * 0.84, r * 0.34);
      ctx.fill();
      ctx.stroke();
      for (const side of [-1, 1]) {
        ctx.fillStyle = "rgba(190,242,255,0.95)";
        ctx.beginPath();
        ctx.arc(side * r * 0.34, -r * 0.08, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = "#2b3322";
      ctx.beginPath();
      ctx.arc(0, r * 0.42, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "mascara-oni": {
      ctx.save();
      ctx.translate(r * 0.58, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "#c2182e";
      ctx.strokeStyle = "#0a0f12";
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      ctx.beginPath();
      ctx.roundRect(-r * 0.66, -r * 0.5, r * 1.32, r * 1.0, r * 0.4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f7ecd2";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * r * 0.5, -r * 0.42);
        ctx.lineTo(side * r * 0.72, -r * 0.95);
        ctx.lineTo(side * r * 0.3, -r * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffe14d";
        ctx.beginPath();
        ctx.ellipse(side * r * 0.34, -r * 0.05, r * 0.16, r * 0.09, side * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f7ecd2";
        ctx.beginPath();
        ctx.moveTo(side * r * 0.3, r * 0.28);
        ctx.lineTo(side * r * 0.42, r * 0.62);
        ctx.lineTo(side * r * 0.14, r * 0.34);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case "oculos-escuros":
    case "oculos-coracao": {
      const heart = id === "oculos-coracao";
      ctx.strokeStyle = heart ? "#ff4d8d" : "#14181c";
      ctx.lineWidth = r * 0.09;
      ctx.beginPath();
      ctx.moveTo(r * 0.52, -r * 0.34);
      ctx.lineTo(r * 0.52, r * 0.34);
      ctx.stroke();
      for (const side of [-1, 1]) {
        const cx = r * 0.55;
        const cy = side * r * 0.34;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.PI / 2);
        if (heart) {
          ctx.fillStyle = "rgba(255,77,141,0.92)";
          ctx.strokeStyle = "#c2185b";
          ctx.lineWidth = 2;
          const s = r * 0.3;
          ctx.beginPath();
          ctx.moveTo(0, s * 0.95);
          ctx.bezierCurveTo(-s * 1.5, -s * 0.15, -s * 0.75, -s * 1.25, 0, -s * 0.45);
          ctx.bezierCurveTo(s * 0.75, -s * 1.25, s * 1.5, -s * 0.15, 0, s * 0.95);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = "#14181c";
          ctx.beginPath();
          ctx.roundRect(-r * 0.3, -r * 0.24, r * 0.6, r * 0.48, r * 0.14);
          ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.75)";
          ctx.lineWidth = r * 0.07;
          ctx.beginPath();
          ctx.moveTo(-r * 0.18, r * 0.14);
          ctx.lineTo(r * 0.05, -r * 0.15);
          ctx.stroke();
        }
        ctx.restore();
      }
      break;
    }
    case "oculos-vr": {
      ctx.save();
      ctx.translate(r * 0.48, 0);
      ctx.rotate(Math.PI / 2);
      const grad = ctx.createLinearGradient(0, -r * 0.4, 0, r * 0.4);
      grad.addColorStop(0, "#3a3f4a");
      grad.addColorStop(1, "#14181f");
      ctx.fillStyle = grad;
      ctx.strokeStyle = "#38c8ff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-r * 0.72, -r * 0.38, r * 1.44, r * 0.76, r * 0.3);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(56,200,255,0.9)";
      ctx.lineWidth = r * 0.08;
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, 0);
      ctx.lineTo(r * 0.5, 0);
      ctx.stroke();
      ctx.fillStyle = "#38c8ff";
      ctx.beginPath();
      ctx.arc(0, -r * 0.2, r * 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
    case "chapeu-palha": {
      ctx.save();
      ctx.translate(-r * 0.15, 0);
      ctx.fillStyle = "#e8c96a";
      ctx.strokeStyle = "#b8933a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.78, r * 1.02, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f4dc96";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.46, r * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#d62839";
      ctx.lineWidth = r * 0.14;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.5, r * 0.65, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "bone": {
      ctx.save();
      ctx.translate(-r * 0.1, 0);
      ctx.fillStyle = "#2563eb";
      ctx.strokeStyle = "#173a7a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.62, r * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // brim pointing back (virado!)
      ctx.fillStyle = "#1d4fb8";
      ctx.beginPath();
      ctx.ellipse(-r * 0.85, 0, r * 0.42, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 2;
      for (const a of [-0.8, 0, 0.8]) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a + Math.PI) * r * 0.6, Math.sin(a) * r * 0.76);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case "florzinha": {
      const cx = -r * 0.35;
      const cy = -r * 0.72;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + t * 0.6;
        ctx.fillStyle = "#ff8ad8";
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r * 0.2, cy + Math.sin(a) * r * 0.2, r * 0.17, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#ffc24d";
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "lacinho": {
      ctx.save();
      ctx.translate(-r * 0.4, -r * 0.62);
      ctx.rotate(-0.5);
      ctx.fillStyle = "#ff5c9e";
      ctx.strokeStyle = "#c2185b";
      ctx.lineWidth = 2;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(side * r * 0.55, -r * 0.38, side * r * 0.62, 0);
        ctx.quadraticCurveTo(side * r * 0.55, r * 0.38, 0, 0);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = "#ff8ab5";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "bigode": {
      ctx.fillStyle = "#3a2410";
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(r * 0.72, side * r * 0.18);
        ctx.rotate(side * 0.5);
        ctx.beginPath();
        ctx.ellipse(0, side * r * 0.22, r * 0.16, r * 0.42, side * 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case "gravata": {
      ctx.save();
      ctx.translate(r * 0.78, 0);
      ctx.fillStyle = "#7a1f9e";
      ctx.strokeStyle = "#4d1266";
      ctx.lineWidth = 2;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(r * 0.22, side * r * 0.48);
        ctx.lineTo(-r * 0.22, side * r * 0.48);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = "#a83fd1";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "cachecol": {
      ctx.strokeStyle = "#d62839";
      ctx.lineWidth = r * 0.3;
      ctx.beginPath();
      ctx.ellipse(r * 0.28, 0, r * 0.62, r * 0.88, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#ffb3b3";
      ctx.lineWidth = r * 0.09;
      ctx.setLineDash([r * 0.22, r * 0.3]);
      ctx.beginPath();
      ctx.ellipse(r * 0.28, 0, r * 0.62, r * 0.88, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      const sway = Math.sin(t * 6) * r * 0.12;
      ctx.fillStyle = "#d62839";
      ctx.save();
      ctx.translate(-r * 0.3, r * 0.72);
      ctx.rotate(0.7 + sway * 0.02);
      ctx.beginPath();
      ctx.roundRect(-r * 0.16, 0, r * 0.32, r * 0.85, r * 0.1);
      ctx.fill();
      ctx.strokeStyle = "#ffb3b3";
      ctx.lineWidth = r * 0.08;
      for (const fy of [0.25, 0.5, 0.75]) {
        ctx.beginPath();
        ctx.moveTo(-r * 0.16, r * fy);
        ctx.lineTo(r * 0.16, r * fy);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case "orelhas-gato": {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(-r * 0.5, side * r * 0.68);
        ctx.rotate(side * 0.65 + Math.PI);
        ctx.fillStyle = "#3a3f4a";
        ctx.strokeStyle = "#14181c";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.62);
        ctx.lineTo(r * 0.34, r * 0.25);
        ctx.lineTo(-r * 0.34, r * 0.25);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ff8ab5";
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.38);
        ctx.lineTo(r * 0.18, r * 0.16);
        ctx.lineTo(-r * 0.18, r * 0.16);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case "coroa-flores": {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const cx = -r * 0.12 + Math.cos(a) * r * 0.55;
        const cy = Math.sin(a) * r * 0.78;
        const colors = ["#ff8ad8", "#ffc24d", "#ffffff", "#c792ff"];
        ctx.fillStyle = colors[i % colors.length]!;
        for (let k = 0; k < 5; k++) {
          const pa = (k / 5) * Math.PI * 2 + i;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(pa) * r * 0.1, cy + Math.sin(pa) * r * 0.1, r * 0.085, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#ffe14d";
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.07, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "aureola":
      drawHalo(ctx, r, t, false);
      break;
    case "aureola-celestial":
      drawHalo(ctx, r, t, true);
      break;
    case "anteninhas": {
      for (const side of [-1, 1]) {
        const sway = Math.sin(t * 5 + side) * 0.18;
        const bx = -r * 0.45;
        const by = side * r * 0.4;
        const ex = bx - r * 0.55;
        const ey = by + side * r * 0.55 + sway * r;
        ctx.strokeStyle = "#3ce88a";
        ctx.lineWidth = r * 0.09;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx - r * 0.4, by + side * r * 0.15, ex, ey);
        ctx.stroke();
        ctx.shadowColor = "#3ce88a";
        ctx.shadowBlur = sb(14);
        ctx.fillStyle = "#b8ffd9";
        ctx.beginPath();
        ctx.arc(ex, ey, r * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      break;
    }
    case "chapeu-pirata": {
      ctx.save();
      ctx.translate(-r * 0.12, 0);
      ctx.fillStyle = "#1c1c22";
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.72, r * 1.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#2c2c36";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.45, r * 0.66, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffc24d";
      ctx.lineWidth = r * 0.07;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.72, r * 1.05, 0, 0, Math.PI * 2);
      ctx.stroke();
      // skull
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1c1c22";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(r * 0.04, side * r * 0.09, r * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case "fones": {
      ctx.strokeStyle = "#2c2c36";
      ctx.lineWidth = r * 0.17;
      ctx.beginPath();
      ctx.ellipse(-r * 0.08, 0, r * 0.68, r * 0.95, 0, Math.PI * 0.55, Math.PI * 1.45);
      ctx.stroke();
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(-r * 0.08, side * r * 0.95);
        ctx.fillStyle = "#ff5c5c";
        ctx.strokeStyle = "#8c1f1f";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-r * 0.3, -r * 0.2, r * 0.6, r * 0.4, r * 0.16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffd3d3";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.11, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case "moicano": {
      const colors = ["#ff4d6d", "#ff9a3c", "#ffe14d", "#3ce88a", "#38c8ff", "#c792ff"];
      for (let i = 0; i < 6; i++) {
        const f = i / 5;
        const bx = r * (0.55 - f * 1.25);
        const h = r * (0.75 - Math.abs(f - 0.45) * 0.55) * (1 + Math.sin(t * 8 + i) * 0.06);
        ctx.fillStyle = colors[i]!;
        ctx.beginPath();
        ctx.moveTo(bx - r * 0.13, 0);
        ctx.quadraticCurveTo(bx, -h, bx + r * 0.13, 0);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(bx - r * 0.13, 0);
        ctx.quadraticCurveTo(bx, h, bx + r * 0.13, 0);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "chifres": {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(-r * 0.42, side * r * 0.62);
        ctx.rotate(side * 0.85);
        ctx.fillStyle = "#8c1220";
        ctx.strokeStyle = "#4d0812";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(-r * 0.75, -r * 0.18, -r * 1.0, -r * 0.62);
        ctx.quadraticCurveTo(-r * 0.55, -r * 0.28, -r * 0.12, r * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case "capacete": {
      ctx.save();
      ctx.fillStyle = "rgba(200,240,255,0.22)";
      ctx.strokeStyle = "rgba(240,252,255,0.9)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(r * 0.08, 0, r * 1.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = r * 0.1;
      ctx.beginPath();
      ctx.arc(r * 0.08, 0, r * 0.95, Math.PI * 1.05, Math.PI * 1.45);
      ctx.stroke();
      ctx.fillStyle = "#e8eef2";
      ctx.strokeStyle = "#9fb7c4";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-r * 1.18, -r * 0.32, r * 0.34, r * 0.64, r * 0.12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ff5c5c";
      ctx.beginPath();
      ctx.arc(-r * 1.01, 0, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
    case "coroa-ouro":
      drawCrown(ctx, r, t, false);
      break;
    case "coroa-diamante":
      drawCrown(ctx, r, t, true);
      break;
    case "chapeu-mago": {
      ctx.save();
      ctx.translate(-r * 0.15, 0);
      ctx.rotate(-0.22 + Math.sin(t * 2.4) * 0.04);
      ctx.fillStyle = "#4d1f9e";
      ctx.strokeStyle = "#2b0f5c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.8, r * 1.08, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const grad = ctx.createLinearGradient(-r, 0, r * 0.4, 0);
      grad.addColorStop(0, "#7a3fd1");
      grad.addColorStop(1, "#4d1f9e");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(r * 0.42, -r * 0.62);
      ctx.quadraticCurveTo(-r * 0.5, -r * 0.35, -r * 1.55, -r * 0.95);
      ctx.quadraticCurveTo(-r * 0.95, -r * 0.05, -r * 0.75, r * 0.3);
      ctx.quadraticCurveTo(-r * 0.2, r * 0.62, r * 0.42, r * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#ffc24d";
      ctx.lineWidth = r * 0.15;
      ctx.beginPath();
      ctx.ellipse(r * 0.3, 0, r * 0.2, r * 0.64, 0, 0, Math.PI * 2);
      ctx.stroke();
      sparkle(ctx, -r * 0.55, -r * 0.25, r * 0.14, "#ffe14d");
      sparkle(ctx, -r * 0.2, r * 0.32, r * 0.11, "#ffe14d");
      sparkle(ctx, -r * 1.05, -r * 0.55, r * 0.1, "#ffffff");
      ctx.restore();
      break;
    }
    case "terceiro-olho": {
      const cx = -r * 0.42;
      const pulse = 1 + Math.sin(t * 3.6) * 0.07;
      ctx.save();
      ctx.translate(cx, 0);
      ctx.scale(pulse, pulse);
      ctx.shadowColor = "#c792ff";
      ctx.shadowBlur = sb(18);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.34, r * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      const iris = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 0.26);
      iris.addColorStop(0, "#e8d5ff");
      iris.addColorStop(0.55, "#a86bff");
      iris.addColorStop(1, "#4d1f9e");
      ctx.fillStyle = iris;
      ctx.beginPath();
      ctx.arc(r * 0.05, 0, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#14082e";
      ctx.beginPath();
      ctx.ellipse(r * 0.07, 0, r * 0.07, r * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(r * 0.13, -r * 0.09, r * 0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      sparkle(ctx, cx - r * 0.5, -r * 0.62, r * (0.1 + Math.abs(Math.sin(t * 4)) * 0.07), "#e8d5ff");
      sparkle(ctx, cx + r * 0.3, r * 0.66, r * 0.09, "#e8d5ff");
      break;
    }
    case "faixa-karate": {
      // Belt band around the middle with a knot and hanging ends.
      ctx.strokeStyle = "#1c1c28";
      ctx.lineWidth = r * 0.26;
      ctx.beginPath();
      ctx.ellipse(r * 0.05, 0, r * 0.72, r * 0.94, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#c2182e";
      ctx.lineWidth = r * 0.07;
      ctx.beginPath();
      ctx.ellipse(r * 0.05, 0, r * 0.72, r * 0.94, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#1c1c28";
      ctx.beginPath();
      ctx.roundRect(r * 0.62, -r * 0.18, r * 0.34, r * 0.36, r * 0.08);
      ctx.fill();
      const sway = Math.sin(t * 6) * 0.1;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(r * 0.78, side * r * 0.1);
        ctx.rotate(side * (0.5 + sway));
        ctx.fillRect(0, -r * 0.09, r * 0.55, r * 0.18);
        ctx.restore();
      }
      break;
    }
    case "bone-treinador": {
      // Red-and-white trainer cap, brim forward.
      ctx.save();
      ctx.translate(-r * 0.12, 0);
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#b8c4cc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.62, r * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#d62839";
      ctx.beginPath();
      ctx.ellipse(-r * 0.18, 0, r * 0.46, r * 0.8, 0, Math.PI * 0.5, Math.PI * 1.5);
      ctx.fill();
      // front brim
      ctx.fillStyle = "#d62839";
      ctx.beginPath();
      ctx.ellipse(r * 0.72, 0, r * 0.4, r * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#8c1220";
      ctx.stroke();
      // button + badge circle
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(r * 0.05, 0, r * 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#2b2b3a";
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = "#2b2b3a";
      ctx.beginPath();
      ctx.arc(r * 0.05, 0, r * 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
    case "chapeu-capitao": {
      // The captain's straw hat: wider brim, proud red band, battle wear.
      ctx.save();
      ctx.translate(-r * 0.18, 0);
      ctx.rotate(Math.sin(t * 2.4) * 0.05);
      ctx.fillStyle = "#e8c96a";
      ctx.strokeStyle = "#a87f2a";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.95, r * 1.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(168,127,42,0.55)";
      ctx.lineWidth = 1.6;
      for (const f of [0.55, 0.75, 0.9]) {
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.95 * f, r * 1.28 * f, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = "#f7e3a1";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.52, r * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#a87f2a";
      ctx.stroke();
      ctx.strokeStyle = "#d62839";
      ctx.lineWidth = r * 0.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.55, r * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "bandana-ninja": {
      // Forehead band with a steel plate and flowing tails.
      const sway = Math.sin(t * 7) * r * 0.1;
      ctx.strokeStyle = "#1e4f9e";
      ctx.lineWidth = r * 0.16;
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.1, side * r * 0.72);
        ctx.quadraticCurveTo(
          -r * 0.7, side * r * 0.95 + sway,
          -r * 1.35, side * r * 0.75 + sway * 1.6,
        );
        ctx.stroke();
      }
      ctx.fillStyle = "#2563eb";
      ctx.strokeStyle = "#173a7a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(r * 0.22, 0, r * 0.5, r * 0.92, 0, -Math.PI * 0.52, Math.PI * 0.52);
      ctx.lineTo(r * 0.02, r * 0.8);
      ctx.ellipse(r * 0.02, 0, r * 0.42, r * 0.8, 0, Math.PI * 0.5, -Math.PI * 0.5, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // steel plate with an engraved spiral
      ctx.save();
      ctx.translate(r * 0.42, 0);
      ctx.rotate(Math.PI / 2);
      const grad = ctx.createLinearGradient(0, -r * 0.2, 0, r * 0.2);
      grad.addColorStop(0, "#e8eef2");
      grad.addColorStop(1, "#9fb2bd");
      ctx.fillStyle = grad;
      ctx.strokeStyle = "#5c6e78";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-r * 0.52, -r * 0.2, r * 1.04, r * 0.4, r * 0.1);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#42525c";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i <= 36; i++) {
        const f = i / 36;
        const a = f * Math.PI * 4.4;
        const d = r * 0.15 * f;
        const px = Math.cos(a) * d;
        const py = Math.sin(a) * d * 0.8;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.fillStyle = "#5c6e78";
      for (const gx of [-0.42, 0.42]) {
        ctx.beginPath();
        ctx.arc(r * gx, 0, r * 0.045, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case "orelhas-raposa": {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(-r * 0.48, side * r * 0.66);
        ctx.rotate(side * 0.55 + Math.PI);
        ctx.fillStyle = "#e8762a";
        ctx.strokeStyle = "#9a4a12";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.85);
        ctx.quadraticCurveTo(r * 0.4, -r * 0.2, r * 0.36, r * 0.3);
        ctx.lineTo(-r * 0.36, r * 0.3);
        ctx.quadraticCurveTo(-r * 0.4, -r * 0.2, 0, -r * 0.85);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff3e0";
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.85);
        ctx.quadraticCurveTo(r * 0.2, -r * 0.45, r * 0.16, -r * 0.28);
        ctx.lineTo(-r * 0.16, -r * 0.28);
        ctx.quadraticCurveTo(-r * 0.2, -r * 0.45, 0, -r * 0.85);
        ctx.fill();
        ctx.fillStyle = "#5c2e0a";
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.42);
        ctx.lineTo(r * 0.17, r * 0.2);
        ctx.lineTo(-r * 0.17, r * 0.2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case "mascara-ninja": {
      // Dark mask over the lower face, eyes stay sharp.
      ctx.fillStyle = "#23232e";
      ctx.strokeStyle = "#101018";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(r * 0.42, 0, r * 0.58, r * 0.9, 0, -Math.PI * 0.55, Math.PI * 0.55);
      ctx.quadraticCurveTo(r * 0.1, r * 0.55, r * 0.05, 0);
      ctx.quadraticCurveTo(r * 0.1, -r * 0.55, r * 0.42 - r * 0.58 * Math.cos(Math.PI * 0.55), -r * 0.9 * Math.sin(Math.PI * 0.55));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 2;
      for (const fy of [-0.45, 0, 0.45]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.55, r * fy);
        ctx.quadraticCurveTo(r * 0.85, r * fy * 0.8, r * 0.98, r * fy * 0.45);
        ctx.stroke();
      }
      break;
    }
    case "espada-pirata": {
      // A cutlass held at the side, glinting.
      ctx.save();
      ctx.translate(r * 0.25, r * 0.95);
      ctx.rotate(0.9 + Math.sin(t * 3.4) * 0.08);
      ctx.fillStyle = "#8a5a2a";
      ctx.fillRect(-r * 0.09, 0, r * 0.18, r * 0.42);
      ctx.fillStyle = "#c9a227";
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.3, r * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      const grad = ctx.createLinearGradient(0, -r * 1.5, 0, 0);
      grad.addColorStop(0, "#f4f9fc");
      grad.addColorStop(1, "#9fb2bd");
      ctx.fillStyle = grad;
      ctx.strokeStyle = "#5c6e78";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-r * 0.11, 0);
      ctx.quadraticCurveTo(-r * 0.16, -r * 0.9, r * 0.22, -r * 1.55);
      ctx.quadraticCurveTo(r * 0.05, -r * 0.85, r * 0.13, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      sparkle(ctx, r * 0.95, r * 1.15, r * (0.1 + Math.abs(Math.sin(t * 5)) * 0.07), "#ffffff");
      break;
    }
    case "esfera-estrelada": {
      // A wish orb floating beside her, stars inside.
      const a = t * 1.6;
      const cx = Math.cos(a) * r * 1.35;
      const cy = Math.sin(a) * r * 1.35;
      ctx.shadowColor = "#ff9a2a";
      ctx.shadowBlur = sb(18);
      const grad = ctx.createRadialGradient(cx - r * 0.12, cy - r * 0.12, 2, cx, cy, r * 0.42);
      grad.addColorStop(0, "#ffe0b3");
      grad.addColorStop(0.55, "#ff9a2a");
      grad.addColorStop(1, "#d96a08");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#c2182e";
      for (let i = 0; i < 4; i++) {
        const sa = i * 1.7 + 0.4;
        const sx = cx + Math.cos(sa) * r * 0.18;
        const sy = cy + Math.sin(sa) * r * 0.18;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const aa = (k / 10) * Math.PI * 2 - Math.PI / 2;
          const rr = k % 2 ? r * 0.045 : r * 0.1;
          if (k === 0) ctx.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
          else ctx.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      sparkle(ctx, cx + r * 0.45, cy - r * 0.4, r * 0.11, "#ffe0b3");
      break;
    }
    case "cabelo-dourado": {
      // Spiky golden hair standing up with raw energy.
      const spikes: [number, number, number][] = [
        [-0.15, -0.95, 1.05], [-0.55, -0.75, 0.95], [-0.85, -0.35, 0.85],
        [-0.95, 0.15, 0.8], [-0.8, 0.6, 0.9], [-0.45, 0.9, 0.95], [0.05, 1.0, 0.9],
      ];
      for (const [sx, sy, len] of spikes) {
        const bx = sx * r * 0.62;
        const by = sy * r * 0.72;
        const tipX = bx + sx * r * len * 0.95;
        const tipY = by + sy * r * len * 0.95;
        const px = -sy * r * 0.24;
        const py = sx * r * 0.24;
        const grad = ctx.createLinearGradient(bx, by, tipX, tipY);
        grad.addColorStop(0, "#f4b81c");
        grad.addColorStop(1, "#ffe98a");
        ctx.fillStyle = grad;
        ctx.strokeStyle = "#b87a08";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx + px, by + py);
        ctx.quadraticCurveTo(bx + sx * r * 0.4, by + sy * r * 0.4, tipX, tipY);
        ctx.quadraticCurveTo(bx + sx * r * 0.3, by + sy * r * 0.3, bx - px, by - py);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      for (let i = 0; i < 3; i++) {
        const a = t * 3 + i * 2.1;
        sparkle(
          ctx,
          -r * 0.4 + Math.cos(a) * r * 1.15,
          Math.sin(a) * r * 1.15,
          r * (0.09 + Math.abs(Math.sin(t * 6 + i)) * 0.06),
          "#ffe98a",
        );
      }
      break;
    }
    case "coroa-tempestade": {
      drawCrown(ctx, r, t, true);
      // Raios estalando da coroa + faíscas orbitando.
      for (let i = 0; i < 3; i++) {
        if (Math.sin(t * 8.6 + i * 2.4) > 0.15) {
          const a = -Math.PI / 2 + (i - 1) * 0.75 + Math.sin(t * 4 + i) * 0.25;
          drawLightning(ctx, -r * 0.85, (i - 1) * r * 0.42, r * 0.95, a, t, i * 4.2);
        }
      }
      sparkle(ctx, -r * 1.25, Math.sin(t * 5) * r * 0.55, r * 0.15, "#fff3b3");
      break;
    }
    case "aureola-eclipse": {
      // Sol negro: disco escuro com coroa de raios de luz girando.
      const bob = Math.sin(t * 3.2) * r * 0.07;
      ctx.save();
      ctx.translate(-r * 0.95, bob);
      for (let i = 0; i < 12; i++) {
        const a = t * 0.9 + (i / 12) * Math.PI * 2;
        const len = r * (0.52 + Math.abs(Math.sin(t * 3.4 + i * 1.6)) * 0.3);
        ctx.strokeStyle = "rgba(255,220,150,0.9)";
        ctx.lineWidth = r * 0.055;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.34, Math.sin(a) * r * 0.34);
        ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.shadowColor = "#ffc24d";
      ctx.shadowBlur = sb(20);
      ctx.fillStyle = "#0b0620";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#ffe9a8";
      ctx.lineWidth = r * 0.06;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "anel-neon": {
      for (let i = 0; i < 3; i++) {
        const a = -t * 2.9 + (i / 3) * Math.PI * 2;
        ctx.fillStyle = "#e0fbff";
        ctx.shadowColor = "#ff4dd8";
        ctx.shadowBlur = sb(12);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 1.58, Math.sin(a) * r * 1.58, r * 0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      break;
    }
    case "asas-fenix": {
      for (let i = 0; i < 6; i++) {
        const f = ((t * 0.7 + i / 6) % 1 + 1) % 1;
        ctx.fillStyle = `rgba(255,${160 + Math.round((1 - f) * 70)},70,${0.9 - f * 0.8})`;
        ctx.beginPath();
        ctx.arc(-r * (0.7 + f * 1.1), Math.sin(i * 2.9) * r * 0.8 - f * r * 0.7, 2.6 - f * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "cristais-eternos": {
      sparkle(ctx, Math.cos(t * 3.4) * r * 1.2, Math.sin(t * 3.4) * r * 1.2, r * 0.16, "#ffffff");
      sparkle(ctx, Math.cos(t * 3.4 + Math.PI) * r * 1.2, Math.sin(t * 3.4 + Math.PI) * r * 1.2, r * 0.12, "#ffd1ec");
      break;
    }
    case "manto-galaxia": {
      sparkle(ctx, -r * 1.1, -r * 0.75 + Math.sin(t * 4) * 4, r * 0.15, "#ffffff");
      break;
    }
    default:
      break;
  }
}

// =====================================================================
// ARTE NOVA (sprites cartoon de verdade): personagem, bichos e chefões
// desenhados a partir dos atlas em client/src/assets/, com animação de
// andar/respirar, atacar, apanhar, morrer e entrada de fase de chefão.
// O desenho procedural antigo continua abaixo só como reserva do
// primeiro instante (antes do atlas carregar) — menu e partida usam o
// mesmo sprite, então nada fica desencontrado.
// =====================================================================

// Medidas de cada personagem sobre o MODELO OFICIAL (modelo.ts):
// a "skin" (nome/rosto/personalidade) aplicada no molde único —
// âncoras de poder/acessório são as mesmas pra todo mundo.
type CharFit = CharacterModel;
const CHAR_FIT: CharFit[] = CHARACTER_MODEL;

// Encaixe de cada acessório: largura alvo (× r, escalada pela largura
// da cabeça do personagem), em que altura ele ancora e o ajuste fino.
// Largura (não altura): chapéu largo e óculos largo param de estourar
// ou encolher conforme a proporção do recorte.
type FitAnchor = "topo" | "olhos" | "boca" | "pescoco" | "flutua" | "costas";
interface AccessoryFit { w: number; anchor: FitAnchor; dx?: number; dy?: number; rot?: number }
const ACCESSORY_FIT: Record<string, AccessoryFit> = {
  florzinha: { w: 0.62, anchor: "topo", dx: 0.55, dy: -0.02, rot: 0.18 },
  lacinho: { w: 0.88, anchor: "topo", dx: 0.4, dy: 0.02, rot: 0.12 },
  "chapeu-palha": { w: 2.05, anchor: "topo", dy: 0.3 },
  bone: { w: 1.62, anchor: "topo", dy: 0.24 },
  "bone-treinador": { w: 1.58, anchor: "topo", dy: 0.3 },
  "bandana-ninja": { w: 1.68, anchor: "topo", dy: 0.36 },
  "bandana-vermelha": { w: 1.62, anchor: "topo", dy: 0.44 },
  "faixa-karate": { w: 1.72, anchor: "topo", dy: 0.32 },
  "orelhas-gato": { w: 1.48, anchor: "topo", dy: 0.34 },
  "orelhas-raposa": { w: 1.42, anchor: "topo", dy: 0.38 },
  anteninhas: { w: 1.28, anchor: "topo", dy: 0.24 },
  moicano: { w: 1.18, anchor: "topo", dy: 0.46 },
  "cabelo-dourado": { w: 1.54, anchor: "topo", dy: 0.58 },
  chifres: { w: 1.48, anchor: "topo", dy: 0.32 },
  fones: { w: 1.58, anchor: "olhos", dy: -0.08 },
  capacete: { w: 1.74, anchor: "olhos", dy: 0.08 },
  "chapeu-mago": { w: 1.98, anchor: "topo", dy: 0.3 },
  "chapeu-pirata": { w: 1.88, anchor: "topo", dy: 0.32 },
  "chapeu-capitao": { w: 1.82, anchor: "topo", dy: 0.28 },
  "fedora-mafioso": { w: 1.88, anchor: "topo", dy: 0.28 },
  "coroa-ouro": { w: 1.28, anchor: "topo", dy: 0.18 },
  "coroa-diamante": { w: 1.32, anchor: "topo", dy: 0.2 },
  "coroa-tempestade": { w: 1.38, anchor: "topo", dy: 0.34 },
  "coroa-flores": { w: 1.42, anchor: "topo", dy: 0.26 },
  aureola: { w: 1.18, anchor: "flutua", dy: -0.02 },
  "aureola-celestial": { w: 1.38, anchor: "flutua", dy: -0.08 },
  "aureola-eclipse": { w: 1.34, anchor: "flutua", dy: -0.06 },
  "oculos-escuros": { w: 1.48, anchor: "olhos" },
  "oculos-coracao": { w: 1.46, anchor: "olhos" },
  "oculos-corrida": { w: 1.52, anchor: "olhos" },
  "oculos-vr": { w: 1.54, anchor: "olhos", dy: 0.02 },
  monoculo: { w: 0.8, anchor: "olhos", dx: 0.38, dy: 0.06 },
  "terceiro-olho": { w: 0.98, anchor: "olhos", dy: -0.66 },
  bigode: { w: 1.08, anchor: "boca", dy: 0.14 },
  "mascara-ninja": { w: 1.34, anchor: "boca", dy: 0.08 },
  "mascara-gas": { w: 1.38, anchor: "olhos", dy: 0.24 },
  "mascara-oni": { w: 1.48, anchor: "olhos", dy: 0.14 },
  gravata: { w: 0.88, anchor: "pescoco", dy: 0.1 },
  cachecol: { w: 1.52, anchor: "pescoco", dy: -0.1 },
  "corrente-ouro": { w: 1.28, anchor: "pescoco", dy: -0.02 },
  asinhas: { w: 2.35, anchor: "costas", dy: -0.18 },
  "asas-anjo": { w: 2.95, anchor: "costas", dy: -0.14 },
  "asas-dragao": { w: 2.95, anchor: "costas", dy: -0.1 },
  "asas-fenix": { w: 3.05, anchor: "costas", dy: -0.12 },
  "capa-heroi": { w: 2.4, anchor: "costas", dy: 0.42 },
  "capa-rasgada": { w: 2.55, anchor: "costas", dy: 0.36 },
  "capa-vampiro": { w: 2.55, anchor: "costas", dy: 0.38 },
  "manto-real": { w: 2.55, anchor: "costas", dy: 0.4 },
  "manto-galaxia": { w: 2.55, anchor: "costas", dy: 0.4 },
  "mochila-explorador": { w: 1.52, anchor: "costas", dx: -0.95, dy: 0.08 },
  "mochila-jato": { w: 1.62, anchor: "costas", dx: -0.98, dy: 0.04 },
  "espada-pirata": { w: 1.95, anchor: "costas", dx: -1.04, dy: -0.3, rot: -0.42 },
  "esfera-estrelada": { w: 1.08, anchor: "costas", dx: 1.18, dy: -1.0 },
  "anel-neon": { w: 3.15, anchor: "costas", dy: 0.02 },
  "cristais-eternos": { w: 2.95, anchor: "costas", dy: -0.06 },
  "rabo-sereia": { w: 1.38, anchor: "costas", dx: -0.58, dy: 1.08, rot: 0.34 },
};
const SLOT_FIT: Record<string, AccessoryFit> = {
  cabeca: { w: 1.6, anchor: "topo", dy: 0.3 },
  rosto: { w: 1.42, anchor: "olhos" },
  costas: { w: 2.6, anchor: "costas", dy: 0.1 },
};

// Altura de desenho normalizada pela largura: sprite largo (Murk,
// vírus, fujão) não fica gigante só porque o recorte é deitado.
function spriteHeightFor(key: string, r: number, base: number): number {
  const aspect = spriteAspect(key);
  return (r * base) / Math.sqrt(Math.max(1, aspect * 0.94));
}

// Quadro do ciclo de andar: passo-a -> base -> passo-b -> base.
// phase avança com a velocidade; parado fica na base respirando.
function walkFrameKey(nome: string, baseKey: string, phase: number, moving: number): string {
  if (moving < 0.1) return baseKey;
  const step = Math.floor(phase) % 4;
  if (step === 0) return animSpriteKey(nome, "passo-a");
  if (step === 2) return animSpriteKey(nome, "passo-b");
  return baseKey;
}

function outlineStroke(ctx: CanvasRenderingContext2D, r: number) {
  ctx.strokeStyle = "#0a1410";
  ctx.lineWidth = Math.max(2.2, r * 0.075);
  ctx.lineJoin = "round";
}

// =====================================================================
// PARTES DO CORPO (modelo oficial, client/src/modelo.ts): o poder
// SUBSTITUI a parte do boneco com arte desenhada de verdade
// (artes/partes/), encaixada nas âncoras do modelo e acompanhando o
// ciclo de andar — braço balança em oposição à perna, perna
// substituída pisa no ritmo do passo, cabeça segue o quadro.
// Prioridade visual com cosmético da loja: costas cosmética fica
// atrás de tudo, parte de poder vem depois (ainda atrás do corpo);
// chapéu/óculos/máscara cosméticos vão por cima da parte da
// cabeça/olhos/boca. Nada briga, nada empilha.
// =====================================================================
interface PartGeom {
  r: number; t: number; dirSign: number; fit: CharFit; height: number;
  charIdx: number;
  // Âncoras medidas na pose atual (parado/andando interpolados):
  // centro do par de olhos e centro da boca DESTE personagem.
  eye: { x: number; y: number };
  mouth: { x: number; y: number };
  // Transporta uma âncora em frações do sprite base pra pose atual.
  pt: (fx: number, fy: number) => { x: number; y: number };
  eyeSpanPx: number;
  mouthWPx: number;
  phase: number; gait: number; attackPulse: number;
  cosmetic: Set<string>;
}

function calibFor(g: PartGeom, p: BodyPlacement) {
  return CHAR_SLOT_FIT[g.charIdx]?.[p.slot] ?? {};
}
function levelScale(p: BodyPlacement): number {
  return 0.86 + 0.055 * Math.min(p.lvl, 5);
}
function rankScale(p: BodyPlacement): number {
  return p.slot === "braco"
    ? (p.rank <= 1 ? 1 : 0.82)
    : ([1, 0.68, 0.52, 0.42][Math.min(p.rank, 3)] ?? 0.42);
}
// Largura da parte NESTE personagem: olho nasce da distância entre os
// olhos dele, boca da largura da boca dele, braço/cabeça das medidas
// dele; o resto usa o tamanho-base do lugar no modelo.
function partWidth(p: BodyPlacement, g: PartGeom): number {
  const m = CHARACTER_MEASURES[g.charIdx] ?? CHARACTER_MEASURES[0]!;
  const calib = calibFor(g, p);
  let base: number;
  if (p.slot === "olhos" && p.sprite.includes("laser")) {
    base = (g.eyeSpanPx / 0.52) * 0.96;
  } else if (p.slot === "olhos" && p.sprite.includes("caramujo")) {
    base = (g.eyeSpanPx / 0.55) * 0.94;
  } else if (p.slot === "olhos") {
    base = g.r * 0.46; // lente sobre um olho só
  } else if (p.slot === "boca" && p.sprite.includes("voraz")) {
    base = g.mouthWPx * 0.98;
  } else if (p.slot === "boca" && p.sprite.includes("lingua")) {
    base = g.r * 0.92;
  } else if (p.slot === "boca") {
    base = p.sprite.startsWith("poderes/")
      ? g.r * 0.58
      : g.mouthWPx * (p.sprite.includes("presas") ? 0.62 : 0.86);
  } else if (p.slot === "braco") {
    base = m.armW * g.r;
  } else if (p.slot === "cabeca") {
    base = (p.sprite.startsWith("poderes/") ? 0.72 : m.headW * (p.sprite.includes("chifre") ? 0.6 : p.sprite.includes("eletrico") ? 0.82 : 1)) * g.r;
  } else if (p.slot === "pernas") {
    base = m.legW * g.r; // UMA perna; o render desenha as duas
  } else if (p.slot === "costas") {
    base = g.r * (p.sprite.includes("asas") ? 2.9 : p.sprite.includes("capa") ? 2.5 : 2.45);
  } else if (p.slot === "cauda") {
    base = g.r * 1.28;
  } else if (p.slot === "peito") {
    base = g.r * (p.sprite.includes("espelho") ? 0.85 : 0.62);
  } else if (p.slot === "cinto") {
    base = g.r * (p.sprite.includes("cinto-frascos") ? 1.45 : p.sprite.includes("mina") ? 0.58 : 0.38);
  } else if (p.slot === "ombros") {
    base = g.r * 1.66;
  } else {
    base = MODEL.size[p.slot] * g.r;
  }
  return base * p.size * (calib.scale ?? 1) * levelScale(p) * rankScale(p);
}

// Desenha a parte pregada pelo ponto de encaixe da arte dela
// (PART_SPRITE_FIT): o socket do braço fica no ombro, a base do olho
// de caramujo fica sobre os olhos, o fecho da capa fica no pescoço —
// girando/balançando em volta desse ponto, sem orbitar nem descolar.
function drawPartAt(
  ctx: CanvasRenderingContext2D, p: BodyPlacement, g: PartGeom,
  anchorX: number, anchorY: number, w: number,
  opts: {
    flip?: boolean; rotation?: number; scaleX?: number; scaleY?: number;
  } = {},
) {
  const fit = partSpriteFit(p);
  const calib = calibFor(g, p);
  const ax = anchorX + g.dirSign * (calib.dx ?? 0) * g.r;
  const ay = anchorY + (calib.dy ?? 0) * g.r;
  const scaleX = opts.scaleX ?? 1;
  const scaleY = (opts.scaleY ?? 1) * (fit.scaleY ?? 1);
  const h = (w / Math.max(0.2, spriteAspect(p.sprite))) * scaleY;
  const rot = (opts.rotation ?? 0) + (calib.rot ?? 0);
  const axEff = opts.flip ? 1 - fit.ax : fit.ax;
  // Centro do sprite a partir da âncora, girado junto.
  const ox = (0.5 - axEff) * w * scaleX;
  const oy = (0.5 - fit.ay) * h;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const cx = ax + ox * cos - oy * sin;
  const cy = ay + ox * sin + oy * cos;
  drawSprite(ctx, p.sprite, cx, cy, h, {
    flip: opts.flip, rotation: rot, scaleX,
  });
  // Nível máximo: a parte brilha (cresceu e evoluiu, sem item novo).
  if (p.lvl >= p.max) {
    sparkle(ctx, cx + w * 0.32, cy - h * 0.34, 5.5 + Math.sin(g.t * 6 + p.order) * 1.6, "#ffe14d");
  }
  return h;
}

// Parte secundária no mesmo lugar: encolhe (rankScale) e desloca pra
// trás/cima, ainda legível, sem empilhar no mesmo ponto do rosto.
function rankOffset(p: BodyPlacement, g: PartGeom): { dx: number; dy: number } {
  if (p.rank === 0) return { dx: 0, dy: 0 };
  const back = -g.dirSign;
  if (p.slot === "olhos" || p.slot === "boca" || p.slot === "cabeca") {
    return { dx: back * g.r * 0.34 * p.rank, dy: -g.r * 0.16 * p.rank };
  }
  if (p.rank === 1) return { dx: back * g.r * 0.44, dy: g.r * 0.1 };
  if (p.rank === 2) return { dx: -back * g.r * 0.44, dy: g.r * 0.1 };
  return { dx: 0, dy: g.r * 0.26 };
}

function drawArmPart(ctx: CanvasRenderingContext2D, p: BodyPlacement, g: PartGeom) {
  const { r, t } = g;
  const m = CHARACTER_MEASURES[g.charIdx] ?? CHARACTER_MEASURES[0]!;
  const w = partWidth(p, g);
  const shoulderY = g.pt(0.5, m.shoulderY).y;
  if (p.rank >= 2) {
    // 3º poder de braço em diante: braço extra da mochilinha, erguido
    // atrás do ombro acenando no ritmo do passo (mockup aprovado).
    // Menor e mais pra fora/cima pra não tampar a cabeça nem o rosto.
    const i = p.rank - 2;
    const side = -g.dirSign;
    const wave = Math.sin(t * 3.4 + i * 1.7 + g.phase * Math.PI * 2) * 0.16 * (0.4 + g.gait);
    drawPartAt(ctx, p, g,
      side * r * (m.shoulderBackX + 0.18 + i * 0.28),
      shoulderY - r * (0.16 + i * 0.22), w * 0.62, {
        flip: side < 0,
        rotation: side * (-0.58 - i * 0.3 + wave),
      });
    return;
  }
  // 1º braço substitui o braço da frente (pra onde olha), 2º o de
  // trás: o socket nasce NO ombro medido daquele personagem e o
  // braço desce cobrindo o braço original dele, balançando em
  // oposição à perna daquele lado. No golpe ele avança pra frente
  // sem roubar o quadro do andar.
  const side = p.rank === 0 ? g.dirSign : -g.dirSign;
  const shoulderX = side * r * (p.rank === 0 ? m.shoulderFrontX : m.shoulderBackX + 0.38);
  const swingPhase = g.phase * Math.PI * 2 + (p.rank === 0 ? Math.PI : 0);
  const swing = Math.sin(swingPhase) * 0.34 * g.gait
    + Math.sin(t * 2.2 + side * 2) * 0.05 * (1 - g.gait);
  const thrust = p.rank === 0 ? g.attackPulse : g.attackPulse * 0.35;
  const down = 1.22 + swing - thrust * 0.95;
  drawPartAt(ctx, p, g,
    shoulderX + g.dirSign * thrust * r * 0.14,
    shoulderY - thrust * r * 0.08, w, {
      flip: side < 0,
      rotation: side * down,
      scaleX: 1 + thrust * 0.12,
    });
}

// Perna substituída: a arte é UMA perna (mola/tardígrado) e o render
// desenha as duas — a de trás atrás do corpo, a da frente na frente —
// cada uma pregada no quadril dele, com a sola na linha dos pés e o
// comprimento exato quadril->chão daquele personagem (Vex perna
// longa, Murk curtinha). Andando, cada uma levanta/comprime na sua
// fase do passo, alternando como perna de verdade. Era o par de
// botas desenhado na frente do tronco que ficava "jogado no meio do
// boneco" (Salto Quântico no Vex).
function drawLegPart(
  ctx: CanvasRenderingContext2D, p: BodyPlacement, g: PartGeom, front: boolean,
) {
  const { r } = g;
  const m = CHARACTER_MEASURES[g.charIdx] ?? CHARACTER_MEASURES[0]!;
  const w = partWidth(p, g) * (front ? 1 : 0.92);
  const hipY = g.pt(0.5, m.beltY - 0.08).y;
  const footY = g.height / 2;
  const legLen = Math.max(r * 0.4, footY - hipY);
  const naturalH = w / Math.max(0.2, spriteAspect(p.sprite));
  const side = front ? g.dirSign : -g.dirSign;
  const hipX = side * m.hipX * r;
  // Fase desta perna: a da frente pisa num contato, a de trás no outro.
  const ph = g.phase * Math.PI * 2 + (front ? 0 : Math.PI);
  const lift = Math.max(0, Math.sin(ph)) * r * 0.16 * g.gait;
  const swingX = Math.cos(ph) * r * 0.14 * g.gait;
  const contact = Math.pow(0.5 + 0.5 * Math.cos(ph * 2), 2);
  const compress = 1 - contact * 0.1 * g.gait + g.attackPulse * 0.04;
  drawPartAt(ctx, p, g,
    hipX + swingX * 0.4,
    hipY - lift, w, {
      flip: g.dirSign < 0,
      rotation: Math.cos(ph) * 0.14 * g.gait + (front ? 0 : -g.dirSign * 0.05),
      scaleY: (legLen / Math.max(1, naturalH)) * compress,
    });
}

function drawPartsBehind(
  ctx: CanvasRenderingContext2D, parts: BodyPlacement[],
  muts: Record<string, number>, g: PartGeom,
) {
  const { r, t } = g;
  const m = (id: string) => muts[id] ?? 0;
  const meas = CHARACTER_MEASURES[g.charIdx] ?? CHARACTER_MEASURES[0]!;
  const eyeBaseX = CHARACTER_ANCHORS[g.charIdx]?.base.eye[0] ?? 0.5;
  // Aura de fogo/vento atrás do corpo (o cabelo de fogo e o
  // braço-ventilador são a parte; isto é só o efeito ao redor).
  if (m("fogo") > 0 || m("furia") > 0) {
    const lvl = Math.max(m("fogo"), m("furia"));
    for (let i = 0; i < 5 + lvl * 2; i++) {
      const a = (i / (5 + lvl * 2)) * Math.PI * 2 + Math.sin(t * 2.2 + i) * 0.12;
      if (Math.sin(a) > 0.65) continue;
      drawFlame(ctx, Math.cos(a) * r * 1.04, Math.sin(a) * r * 1.06 - r * 0.1,
        r * (0.2 + lvl * 0.04), t, i * 1.7);
    }
  }
  if (m("vento") > 0 || m("vortice") > 0) {
    const lvl = Math.max(m("vento"), m("vortice"));
    ctx.save();
    ctx.strokeStyle = "rgba(220,250,240,0.75)";
    ctx.lineCap = "round";
    for (let i = 0; i < 2 + Math.min(3, lvl); i++) {
      const start = t * (2.6 + lvl * 0.35) + i * 2.1;
      ctx.lineWidth = 3.6 - i * 0.6;
      ctx.beginPath();
      ctx.arc(0, -r * 0.1, r * (1.32 + i * 0.18), start, start + 1.5);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Mochilinha do braço extra, atrás do corpo, balançando no passo.
  if (parts.some((p) => p.slot === "braco" && p.rank >= 2)) {
    const bw = r * 1.35;
    const bh = bw / Math.max(0.2, spriteAspect("partes/costas-mochila-braco"));
    const anchor = g.pt(0.5, meas.chest[1] - 0.14);
    drawSprite(ctx, "partes/costas-mochila-braco",
      -g.dirSign * r * 0.62, anchor.y + Math.sin(g.phase * Math.PI * 4) * r * 0.04 * g.gait,
      bh, { flip: g.dirSign > 0, rotation: Math.sin(g.phase * Math.PI * 2) * 0.05 * g.gait });
  }
  for (const p of parts) {
    const off = rankOffset(p, g);
    if (p.slot === "costas") {
      const w = partWidth(p, g);
      const isCape = p.sprite.includes("capa");
      const isWings = p.sprite.includes("asas");
      if (isCape) {
        // Capa presa pelo fecho no pescoço, voando pra trás com o
        // passo: ondula em atraso em relação ao corpo.
        const neck = g.pt(eyeBaseX + 0.14, meas.chest[1] - 0.16);
        const flap = Math.sin(g.phase * Math.PI * 2 - 0.9) * 0.1 * g.gait
          + Math.sin(t * 5.2 + p.order) * 0.035 * (0.4 + g.gait);
        drawPartAt(ctx, p, g,
          neck.x - g.dirSign * r * 0.1 + off.dx, neck.y + off.dy, w, {
            flip: g.dirSign > 0,
            rotation: -g.dirSign * (0.06 + flap) - g.attackPulse * g.dirSign * 0.12,
            scaleX: 1 + g.gait * 0.08 + Math.sin(g.phase * Math.PI * 4) * 0.03 * g.gait,
          });
      } else if (isWings) {
        const c = g.pt(0.5, meas.shoulderY - 0.1);
        drawPartAt(ctx, p, g,
          -g.dirSign * r * 0.3 + off.dx, c.y + off.dy, w, {
          flip: g.dirSign > 0,
          rotation: -g.dirSign * 0.16 + Math.sin(g.phase * Math.PI * 2) * 0.04 * g.gait,
          scaleX: 1 + Math.sin(t * (7 + g.gait * 13)) * (0.06 + g.gait * 0.07),
          scaleY: 1 + Math.sin(t * (7 + g.gait * 13) + 0.6) * 0.04,
        });
      } else {
        // Casco/espinhos: centro no meio das costas, deslocado pra
        // trás pra espiar pelo ombro e pelo lado, acompanhando o
        // peso do passo — sem virar tapete embaixo do boneco.
        const c = g.pt(0.5, meas.chest[1] - 0.18);
        drawPartAt(ctx, p, g,
          -g.dirSign * r * 0.34 + off.dx,
          c.y + off.dy + Math.sin(g.phase * Math.PI * 4 - 0.5) * r * 0.035 * g.gait,
          w, {
            flip: g.dirSign > 0,
            rotation: Math.sin(g.phase * Math.PI * 2 + p.order) * 0.035 * (0.4 + g.gait),
          });
      }
    } else if (p.slot === "cauda") {
      // Cauda nasce no quadril de trás, fora da silhueta: flagelo
      // ondula pra trás, escorpião curva por cima do ombro de trás.
      const hip = g.pt(0.5, meas.beltY - 0.1);
      const wag = Math.sin(g.phase * Math.PI * 2 + p.order * 1.7) * 0.16 * (0.35 + g.gait)
        + Math.sin(t * 3.6 + p.order) * 0.05;
      const isScorpion = p.sprite.includes("escorpiao");
      drawPartAt(ctx, p, g,
        -g.dirSign * r * (isScorpion ? 0.66 : 0.56) + off.dx,
        hip.y + (isScorpion ? r * 0.12 : -r * 0.3) + off.dy, partWidth(p, g), {
          flip: g.dirSign > 0,
          rotation: -g.dirSign * wag + g.attackPulse * g.dirSign * 0.2,
        });
    } else if (p.slot === "pernas" && p.rank === 0) {
      drawLegPart(ctx, p, g, false);
    } else if (p.slot === "braco" && p.rank !== 0) {
      drawArmPart(ctx, p, g);
    }
  }
}

function drawPartsFront(
  ctx: CanvasRenderingContext2D, parts: BodyPlacement[],
  muts: Record<string, number>, g: PartGeom,
) {
  const { r, t } = g;
  const m = (id: string) => muts[id] ?? 0;
  const meas = CHARACTER_MEASURES[g.charIdx] ?? CHARACTER_MEASURES[0]!;
  const stepSin = Math.sin(g.phase * Math.PI * 2);
  const contact = Math.pow(0.5 + 0.5 * Math.cos(g.phase * Math.PI * 4), 2);

  // Camadas da frente pensadas pra mescla: perna da frente primeiro,
  // depois braço, peito, cinto, e o rosto por cima de tudo — nenhuma
  // habilidade tampa a outra feio numa build combinada.
  const layer = { pernas: 0, braco: 1, ombros: 2, peito: 3, cinto: 4, boca: 5, olhos: 6, cabeca: 7 } as Record<string, number>;
  const front = [...parts].sort((a, b) => (layer[a.slot] ?? 8) - (layer[b.slot] ?? 8));
  for (const p of front) {
    const off = rankOffset(p, g);
    const w = partWidth(p, g);
    if (p.slot === "pernas") {
      if (p.rank === 0) drawLegPart(ctx, p, g, true);
    } else if (p.slot === "braco" && p.rank === 0) {
      drawArmPart(ctx, p, g);
    } else if (p.slot === "ombros") {
      // Ombreiras sentadas nos ombros, subindo/descendo alternadas
      // com o balanço dos braços no passo.
      const c = g.pt(meas.chest[0], meas.shoulderY - 0.02);
      drawPartAt(ctx, p, g, g.eye.x + off.dx, c.y + off.dy, w, {
        rotation: stepSin * 0.055 * g.gait,
        scaleY: 1 + Math.sin(g.phase * Math.PI * 4) * 0.03 * g.gait,
      });
    } else if (p.slot === "peito") {
      // Medalhão/núcleo no peito dele, pulsando com a respiração e
      // com o peso do passo; no golpe ele acende junto.
      const c = g.pt(meas.chest[0], meas.chest[1] + 0.02);
      const pulse = 1 + Math.sin(t * 4.6 + p.order) * 0.04
        + contact * 0.03 * g.gait + g.attackPulse * 0.07;
      drawPartAt(ctx, p, g, c.x + off.dx, c.y + off.dy, w * pulse, {
        rotation: stepSin * 0.03 * g.gait,
      });
    } else if (p.slot === "cinto") {
      // Frasco/bolsa pendurado no cinto dele, balançando como
      // pêndulo em atraso com o passo; cinto de frascos abraça a
      // cintura e só acompanha o peso.
      const belt = g.pt(meas.chest[0], meas.beltY - 0.12);
      if (p.sprite.includes("cinto-frascos")) {
        drawPartAt(ctx, p, g, g.eye.x + off.dx, belt.y + off.dy, w, {
          rotation: stepSin * 0.04 * g.gait,
          scaleY: 1 - contact * 0.04 * g.gait,
        });
      } else {
        const pendulum = Math.sin(g.phase * Math.PI * 2 - 1.1 + p.order) * 0.22 * g.gait
          + Math.sin(t * 3.2 + p.order * 2) * 0.05 * (1 - g.gait);
        drawPartAt(ctx, p, g,
          g.dirSign * r * 0.52 + off.dx, belt.y + off.dy, w, {
            rotation: pendulum,
          });
      }
    } else if (p.slot === "boca") {
      // Boca substituída NO centro da boca dele: presa nasce na boca,
      // boca voraz mastiga no ritmo, língua sai do canto da boca
      // chicoteando — e no golpe a boca abre junto.
      const isTongue = p.sprite.includes("lingua");
      const isVoraz = p.sprite.includes("voraz");
      if (p.id === "onda") {
        // Rugido sônico: sem peça pregada na boca — os arcos sonoros
        // saindo da boca (abaixo) são o visual da habilidade.
      } else if (isTongue) {
        drawPartAt(ctx, p, g,
          g.mouth.x + g.dirSign * g.mouthWPx * 0.3 + off.dx,
          g.mouth.y + off.dy, w, {
            flip: g.dirSign < 0,
            rotation: g.dirSign * (Math.sin(t * 4.4) * 0.16 + g.attackPulse * 0.3),
            scaleX: 1 + g.attackPulse * 0.35 + Math.sin(t * 6.2) * 0.06,
          });
      } else {
        const chomp = isVoraz
          ? 1 + Math.sin(t * (5 + g.gait * 4) + p.order) * 0.09 + g.attackPulse * 0.22
          : 1 + g.attackPulse * 0.14;
        drawPartAt(ctx, p, g,
          g.mouth.x + off.dx,
          g.mouth.y + (isVoraz ? r * 0.02 : -r * 0.04) + off.dy, w, {
            rotation: stepSin * 0.025 * g.gait,
            scaleY: chomp * (p.sprite.includes("presas") ? 0.55 : 1),
          });
      }
    } else if (p.slot === "olhos") {
      if (p.sprite.includes("caramujo")) {
        // Olho de caramujo SUBSTITUI os olhos: a base das hastes
        // cobre os olhos dele e as hastes balançam em atraso com o
        // passo, como antena viva.
        const sway = Math.sin(g.phase * Math.PI * 2 - 0.7) * 0.09 * g.gait
          + Math.sin(t * 2.6 + p.order) * 0.04;
        drawPartAt(ctx, p, g,
          g.eye.x + off.dx, g.eye.y + r * 0.08 + off.dy, w, {
            rotation: sway,
            scaleY: 0.62 + Math.sin(g.phase * Math.PI * 4 - 0.7) * 0.04 * g.gait
              + g.attackPulse * 0.06,
          });
      } else if (p.sprite.includes("laser")) {
        // Olho laser: os olhinhos DELE ficam vermelhos, no lugar
        // exato dos olhos, pulsando — o feixe sai daí.
        const pulse = 1 + Math.sin(t * 6.5) * 0.05 + g.attackPulse * 0.16;
        drawPartAt(ctx, p, g, g.eye.x + off.dx, g.eye.y + off.dy, w * pulse, {
          rotation: stepSin * 0.02 * g.gait,
        });
      } else {
        // Lente de crítico/sensores sobre o olho da frente dele.
        drawPartAt(ctx, p, g,
          g.eye.x + g.dirSign * g.eyeSpanPx * 0.5 + off.dx,
          g.eye.y + off.dy, w, {
            rotation: Math.sin(t * 3.1 + p.order) * 0.04,
            scaleX: 1 + g.attackPulse * 0.1,
          });
      }
    } else if (p.slot === "cabeca") {
      // Parte de cabeça sentada no topo do crânio dele, com o
      // balanço da cabeça no passo; chifre pra frente, flor pro
      // lado de trás, fogo tremulando.
      const top = g.pt(meas.top[0], meas.top[1]);
      let dx = 0;
      if (p.sprite.includes("chifre")) dx = g.dirSign * r * 0.18;
      if (p.sprite.includes("flor")) dx = -g.dirSign * r * 0.26;
      const flicker = p.sprite.includes("fogo")
        ? 1 + Math.sin(t * 11 + p.order) * 0.08 + g.attackPulse * 0.12
        : 1;
      const sink = p.sprite.includes("fogo") ? r * 0.34 : r * 0.26;
      drawPartAt(ctx, p, g, top.x + dx + off.dx, top.y + sink + off.dy, w * flicker, {
        flip: p.sprite.includes("chifre") ? g.dirSign < 0 : g.dirSign > 0,
        rotation: Math.sin(g.phase * Math.PI * 2 - 0.4 + p.order) * 0.06 * g.gait
          + Math.sin(t * 2.8 + p.order * 1.6) * 0.03
          + g.dirSign * g.attackPulse * 0.1,
        scaleY: flicker,
      });
    }
    // aura/pele: o efeito ao redor é desenhado abaixo e nas
    // seções de clones/orbitais/nuvem do drawAmebaSprite.
  }

  // ---- efeitos de pele/aura (não são parte nova, são o brilho dela) ----
  if (m("eletrico") > 0) {
    const lvl = m("eletrico");
    const n = 5 + lvl * 2;
    for (let i = 0; i < n; i++) {
      if (Math.sin(t * 17 + i * 2.9) < 0.3) continue;
      const a = (i / n) * Math.PI * 2;
      drawLightning(ctx, Math.cos(a) * r * 0.98, Math.sin(a) * r * 1.06 - r * 0.1,
        r * 0.46, a, t, i * 1.7);
    }
  }
  if (m("camaleao") > 0) {
    const hue = (t * 60) % 360;
    for (let i = 0; i < 6; i++) {
      const a = i * 1.9 + Math.sin(t * 1.4 + i);
      ctx.fillStyle = `hsla(${(hue + i * 55) % 360} 85% 62% / 0.45)`;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.62, -r * 0.1 + Math.sin(a) * r * 0.72, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (m("membrana") > 0) {
    ctx.save();
    ctx.strokeStyle = `rgba(200,245,255,${0.45 + Math.sin(t * 4) * 0.18})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([9, 7]);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.1, r * 1.16, r * 1.28, 0, t * 0.8, t * 0.8 + Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (m("espelho") > 0) {
    const sweep = ((t * 0.55) % 1.6) - 0.3;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.1, r * 0.96, r * 1.1, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.3)";
    ctx.translate((sweep - 0.5) * r * 2.4, 0);
    ctx.rotate(0.5);
    ctx.fillRect(-r * 0.2, -r * 1.6, r * 0.4, r * 3.2);
    ctx.restore();
  }
  if (m("sorte") > 0) {
    for (let i = 0; i < 4; i++) {
      const a = t * 1.5 + (i / 4) * Math.PI * 2;
      sparkle(ctx, Math.cos(a) * r * 1.28, -r * 0.2 + Math.sin(a) * r * 0.92,
        6 + Math.sin(t * 6 + i) * 2, "#ffe14d");
    }
  }
  if (m("adrenalina") > 0) {
    ctx.save();
    ctx.strokeStyle = `rgba(255,60,80,${0.5 + Math.sin(t * 7) * 0.28})`;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * r * 0.2, r * 0.55);
      ctx.quadraticCurveTo(side * r * 0.55, r * 0.1, side * r * 0.42, -r * 0.45);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (m("bolha") > 0) {
    for (let i = 0; i < 4; i++) {
      const f = ((t * 0.4 + i / 4) % 1 + 1) % 1;
      ctx.save();
      ctx.strokeStyle = "rgba(190,240,255,0.9)";
      ctx.fillStyle = "rgba(190,240,255,0.2)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(Math.sin(i * 2.7 + t) * r * 0.95, r * 0.7 - f * r * 2.1,
        r * (0.11 + f * 0.09), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  if (m("cura") > 0) {
    for (let i = 0; i < 3; i++) {
      const a = t * 1.8 + (i / 3) * Math.PI * 2;
      const px = Math.cos(a) * r * 1.08;
      const py = -r * 0.4 + Math.sin(a) * r * 0.5;
      ctx.fillStyle = "#3ce88a";
      const cs = r * 0.12;
      ctx.fillRect(px - cs * 0.36, py - cs, cs * 0.72, cs * 2);
      ctx.fillRect(px - cs, py - cs * 0.36, cs * 2, cs * 0.72);
    }
  }
  if (m("onda") > 0) {
    ctx.save();
    ctx.strokeStyle = "rgba(140,220,255,0.8)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const f = (t * 1.6 + i / 3) % 1;
      ctx.globalAlpha = 1 - f;
      ctx.beginPath();
      ctx.arc(g.mouth.x + g.dirSign * r * 0.3, g.mouth.y, r * (0.5 + f * 0.85),
        g.dirSign > 0 ? -0.9 : Math.PI - 0.9, g.dirSign > 0 ? 0.9 : Math.PI + 0.9);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// Estado da marcha por jogador. A fase acumula com a DISTÂNCIA
// percorrida dividida pelo comprimento da passada de cada personagem
// (medido na abertura dos pés nos quadros de contato), então o pé
// plantado acompanha o chão sem deslizar em qualquer velocidade.
// gait (0..1) é a intensidade suavizada do andar: sobe rápido ao
// arrancar e desce devagar ao parar, misturando idle<->marcha sem
// corte. flip vira com animação (espreme e abre do outro lado) em
// vez de espelhar seco; lean guarda a inclinação suavizada do corpo
// (avanço, aceleração e curva).
interface WalkState {
  phase: number; lastT: number;
  gait: number;
  flipFrom: boolean; flipTarget: boolean; flipP: number; flipDur: number;
  prevVx: number; prevVy: number; prevSpeed: number;
  turnLean: number; accelLean: number;
  attackPulse: number; wasAttacking: boolean;
}
const walkStates = new WeakMap<object, WalkState>();
const portraitWalkKeys = CHARACTER_NAMES.map(() => ({}));
function walkStateFor(key: object, t: number): WalkState {
  let ws = walkStates.get(key);
  if (!ws) {
    ws = {
      phase: 0, lastT: t, gait: 0,
      flipFrom: false, flipTarget: false, flipP: 1, flipDur: 0.28,
      prevVx: 0, prevVy: 0, prevSpeed: 0,
      turnLean: 0, accelLean: 0,
      attackPulse: 0, wasAttacking: false,
    };
    walkStates.set(key, ws);
  }
  return ws;
}
// Amortecimento exponencial independente da taxa de quadros.
function damp(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}
function smoothstep(v: number): number {
  const c = Math.min(1, Math.max(0, v));
  return c * c * (3 - 2 * c);
}
// Comprimento do ciclo completo (2 passos) em múltiplos de r, medido
// na abertura dos pés de cada personagem: Vex tem perna longa e
// passada larga; Murk/Astra são redondinhos, passo curto e rapidinho
// (é o que deixa o andar legível neles sem deformar o corpo).
const WALK_STRIDE = [2.75, 2.95, 3.55, 2.05, 2.75, 2.75];
// Ritmo interno do ciclo: contato (pé plantado, peso em cima) segura
// mais tempo que a passagem (joelho levantado), como andar de verdade.
// Retorna o quadro atual e quanto já misturou pro próximo (0..1) —
// a mistura curta no fim de cada trecho tira o corte seco entre
// poses sem virar fantasma.
function walkSegment(phase: number): { frame: number; blend: number; segFrac: number } {
  const u = ((phase % 1) + 1) % 1;
  const bounds = [0, 0.3, 0.5, 0.8, 1];
  let frame = 3;
  for (let i = 0; i < 4; i++) {
    if (u < (bounds[i + 1] ?? 1)) { frame = i; break; }
  }
  const start = bounds[frame] ?? 0;
  const end = bounds[frame + 1] ?? 1;
  const segFrac = (u - start) / Math.max(0.001, end - start);
  const blend = smoothstep((segFrac - 0.6) / 0.4);
  return { frame, blend, segFrac };
}

// Olhos no sprite base (fração da largura/altura), medidos na arte:
// parado, o boneco pisca de verdade em vez de ficar estátua.
const CHAR_EYES: { lx: number; rx: number; y: number }[] = [
  { lx: 0.38, rx: 0.58, y: 0.385 }, // Gronk
  { lx: 0.36, rx: 0.55, y: 0.335 }, // Brutus
  { lx: 0.40, rx: 0.57, y: 0.345 }, // Vex
  { lx: 0.38, rx: 0.56, y: 0.425 }, // Murk
  { lx: 0.40, rx: 0.60, y: 0.425 }, // Noctis
  { lx: 0.34, rx: 0.52, y: 0.445 }, // Astra
];
// Quanto o corpo acompanha o passo além dos quadros desenhados.
// Murk/Astra são redondinhos e o pezinho é curto no desenho: o
// gingado/balanço maior é o que deixa o andar inegável neles.
const WALK_AMP = [1, 0.9, 1.1, 1.8, 1.15, 1.4];

// Personagem com sprite de verdade + acessórios nos três encaixes +
// mutações por cima. Andar de verdade: ciclo DESENHADO de 4 quadros
// (passo plantado, passagem com joelho levantado, passo oposto,
// passagem oposta — artes/recortar-andar.py), perna alternando e
// braço balançando em oposição, no ritmo da velocidade real. O
// sobe-e-desce vem dos quadros; por cima só um gingado leve e poeira
// no pé que planta — nada de imagem fixa pulando/flutuando. Parado,
// pose base respirando de leve, pés no chão. Pose de ataque ao usar
// poder, pose de dano ao apanhar. Acessório e mutação seguem a
// cabeça de cada quadro (WALK_HEAD) ancorados nas medidas de cada
// personagem (CHAR_FIT) — nada flutua desencontrado do boneco.
function drawAmebaSprite(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, r: number, facing: number,
  muts: Record<string, number>, t: number, opts: AmebaOpts,
): boolean {
  const charIdx = Math.min(CHARACTER_SPRITES.length - 1, Math.max(0, opts.character ?? 0));
  const set = CHARACTER_SPRITES[charIdx] ?? CHARACTER_SPRITES[0]!;
  const nome = CHARACTER_NAMES[charIdx] ?? "gronk";
  const fit = CHAR_FIT[charIdx] ?? CHAR_FIT[0]!;
  const ch = STRAINS[charIdx] ?? STRAINS[0]!;
  const marching = Boolean(opts.portrait && opts.marching);
  const moving = marching ? 0.55 : opts.portrait ? 0 : Math.min(1, opts.moving ?? 0.55);
  const ws = walkStateFor(opts.entity ?? portraitWalkKeys[charIdx]!, t);
  const dt = Math.min(0.1, Math.max(0, t - ws.lastT));
  ws.lastT = t;
  const speedPx = marching ? 168 : (opts.speed ?? moving * 230);
  const speedF = speedPx / 230;
  const vx = opts.vx ?? Math.cos(facing) * speedPx;
  const vy = opts.vy ?? Math.sin(facing) * speedPx;
  // Sprites nascem virados pra esquerda: espelha quando anda pra
  // direita. Andando pra cima/baixo mantém o último lado (histerese).
  // A virada é um GIRO desenhado, não espelho seco: a pose antiga
  // estreita, entra a pose de perfil desenhada de cada personagem
  // (animacao/<nome>-virada, um olho só, pé pivotando) com a cabeça
  // liderando pro lado novo, e o corpo abre do outro lado. Andando
  // gira um pouco mais rápido que parado, sem perder o passo.
  if (!opts.portrait && Math.abs(Math.cos(facing)) > 0.22) {
    const desired = Math.cos(facing) > 0;
    if (desired !== ws.flipTarget) {
      ws.flipFrom = ws.flipP < 0.5 ? ws.flipFrom : ws.flipTarget;
      ws.flipTarget = desired;
      ws.flipP = 0;
      ws.flipDur = 0.3 - Math.min(1, ws.gait) * 0.07;
    }
  }
  if (ws.flipP < 1) ws.flipP = Math.min(1, ws.flipP + dt / ws.flipDur);
  const turning = !opts.portrait && ws.flipP < 1;
  const turnP = turning ? smoothstep(ws.flipP) : 1;
  // Peso da pose de perfil: sobe, segura no meio do giro e desce.
  const profileW = turning
    ? smoothstep(turnP / 0.38) * (1 - smoothstep((turnP - 0.62) / 0.38))
    : 0;
  const flip = !opts.portrait && (ws.flipP < 0.5 ? ws.flipFrom : ws.flipTarget);
  // Estreitamento corporal do giro (o conjunto afina de perfil sem
  // virar papel): as partes acompanham porque dividem o referencial.
  const flipMag = 1 - profileW * 0.16;
  const dirSign = flip ? 1 : -1;
  const turnDir = ws.flipTarget ? 1 : -1;
  // Intensidade da marcha suavizada: arrancar acende rápido, parar
  // apaga devagar — idle -> andar -> idle sem corte de pose.
  const gaitTarget = opts.down ? 0
    : marching ? 0.8
    : Math.min(1, Math.max(0, (speedPx - 14) / 130));
  ws.gait = damp(ws.gait, gaitTarget, gaitTarget > ws.gait ? 8.5 : 4.2, dt);
  if (Math.abs(ws.gait - gaitTarget) < 0.004) ws.gait = gaitTarget;
  const gait = ws.gait;
  const gaitEase = smoothstep(gait);
  // Fase = distância / passada. Passada alonga um pouco com a
  // velocidade (correndo o passo é mais longo e a cadência sobe
  // menos que proporcional), então o pé plantado não desliza nem
  // em disparada nem andando devagarinho.
  if (!opts.down && gait > 0.02) {
    const stride = Math.max(24, r * (WALK_STRIDE[charIdx] ?? 2.75)
      * (0.8 + 0.24 * Math.pow(Math.min(speedF, 1.9), 0.75)));
    ws.phase += (dt * speedPx * Math.min(1, gait * 1.6)) / stride;
  }
  const phase = ws.phase;
  const seg = walkSegment(phase);
  const frame = seg.frame;
  const nextFrame = (frame + 1) % WALK_FRAME_COUNT;
  const walkKey = walkSpriteKey(nome, frame);
  const nextWalkKey = walkSpriteKey(nome, nextFrame);
  // Pose de apanhar só no comecinho do flash; pose de ataque quem
  // chama já limita a ~0,24s do golpe de verdade.
  const hurtPose = Boolean(opts.hurt) && (opts.hurtT === undefined || opts.hurtT > 0.16);
  // Andando, o ciclo de pernas/braços manda: nem ataque (garra pode
  // bater a cada ~0,21s com sinergia) nem dano trocam o quadro — o
  // golpe aparece no arco/efeito e no avanço do corpo, o dano no
  // flash vermelho. Pose de ataque/dano só com o boneco parado; na
  // transição ela mistura com a marcha pela intensidade do gait.
  const poseKey = hurtPose ? set.dano : opts.attacking ? set.ataque : set.base;
  const key = gait > 0.5 && hasSprite(walkKey) ? walkKey : poseKey;
  const amp = WALK_AMP[charIdx] ?? 1;
  if (!hasSprite(key)) return false;
  const inWalk = gait > 0.03 && hasSprite(walkKey);
  const wd = WALK_DRAW[nome];
  const height = spriteHeightFor(set.base, r, 2.58);
  const spriteW = height * spriteAspect(set.base);
  // Amplitude do corpo: cresce com o gait e com a velocidade, sem
  // tranco ao arrancar/frear. Impulso capricha um pouco mais.
  const bodyAmp = gaitEase * (0.4 + 0.6 * Math.min(1, speedF)) * (opts.dashing ? 1.25 : 1);
  const stepSin = Math.sin(phase * Math.PI * 2);
  const breathe = Math.sin(t * 2.2) * (1 - gaitEase);
  // Peso do passo: corpo desce e absorve no contato (quadros 1 e 3),
  // sobe na passagem (2 e 4) — sobe-e-desce com ritmo de andar, não
  // quique genérico. bobNorm 0 = contato, 1 = passagem.
  const bobNorm = 0.5 - 0.5 * Math.cos(phase * Math.PI * 4 - 0.6);
  const contactPulse = Math.pow(0.5 + 0.5 * Math.cos(phase * Math.PI * 4), 2);
  const bob = bobNorm * r * 0.085 * amp * bodyAmp + breathe * r * 0.02 + profileW * r * 0.045;
  const squashY = 1
    - contactPulse * 0.04 * amp * bodyAmp
    + bobNorm * 0.02 * amp * bodyAmp
    + breathe * 0.02
    + (opts.hurt ? -0.07 : 0) + (opts.attacking && gait <= 0.5 ? 0.04 : 0)
    + (opts.dashing ? -0.05 : 0);
  const squashX = 1
    + contactPulse * 0.026 * amp * bodyAmp
    - bobNorm * 0.014 * amp * bodyAmp
    // Redondinhos (Murk/Astra) gingam de um lado pro outro a cada
    // passo: é o balanço que vende a perninha curta deles.
    + (amp > 1.3 ? stepSin * 0.03 * bodyAmp : 0)
    - breathe * 0.014
    + (opts.dashing ? 0.13 : 0) + (opts.hurt ? 0.09 : 0);
  const cy = y - r * 0.3 - bob;
  // Gingado lateral sobre o pé plantado (um balanço por ciclo).
  const sway = stepSin * r * 0.055 * amp * bodyAmp;
  // Inclinações vivas: rola com o passo, deita pra frente conforme a
  // velocidade, sente a aceleração ao arrancar/frear e deita pra
  // dentro da curva ao trocar de direção — sem giro seco.
  if (dt > 0 && !opts.portrait) {
    const prevSpeed = ws.prevSpeed;
    if (speedPx > 60 && prevSpeed > 60) {
      const cross = ws.prevVx * vy - ws.prevVy * vx;
      const dot = ws.prevVx * vx + ws.prevVy * vy;
      const angVel = Math.max(-4, Math.min(4, Math.atan2(cross, dot) / dt));
      ws.turnLean = damp(ws.turnLean, angVel * 0.022 * Math.min(1, speedF), 9, dt);
    } else {
      ws.turnLean = damp(ws.turnLean, 0, 6, dt);
    }
    const accel = Math.max(-1, Math.min(1, (speedPx - prevSpeed) / dt / 1500));
    const horizFrac = speedPx > 1 ? vx / speedPx : 0;
    ws.accelLean = damp(ws.accelLean, accel * 0.035 * horizFrac, 10, dt);
  }
  ws.prevVx = vx;
  ws.prevVy = vy;
  ws.prevSpeed = speedPx;
  // Golpe andando: avanço rápido na direção do facing que relaxa —
  // o ataque aparece no corpo sem roubar o quadro das pernas.
  if (opts.attacking && !ws.wasAttacking) ws.attackPulse = 1;
  ws.wasAttacking = Boolean(opts.attacking);
  ws.attackPulse = damp(ws.attackPulse, 0, 11, dt);
  const attackOff = ws.attackPulse * r * 0.11 * gaitEase;
  const attackOffX = Math.cos(facing) * attackOff;
  const attackOffY = Math.sin(facing) * attackOff * 0.6;
  const tilt = opts.down
    ? (flip ? 1 : -1) * 1.25
    : stepSin * 0.042 * amp * bodyAmp
      + (opts.portrait ? Math.sin(t * 1.3) * 0.02
        : Math.max(-1, Math.min(1, vx / 260)) * 0.055 * gaitEase
          + Math.sin(facing) * 0.045 * gaitEase
          + ws.turnLean + ws.accelLean
          + Math.sin(t * 1.6) * 0.016 * (1 - gaitEase))
      + (opts.dashing ? Math.max(-1, Math.min(1, vx / 300)) * 0.12 : 0)
      + turnDir * profileW * 0.07
      + (opts.hurt ? (flip ? 0.14 : -0.14) : 0);
  // Cabeça interpolada entre o quadro atual e o próximo (acessório e
  // mutação acompanham sem tremer na troca de pose) e estabilizada:
  // a cabeça quica menos que o corpo, como olhar de quem anda.
  const headA = WALK_HEAD[nome]?.[frame];
  const headB = WALK_HEAD[nome]?.[nextFrame];
  const headDxRaw = ((headA?.dx ?? 0) + ((headB?.dx ?? 0) - (headA?.dx ?? 0)) * seg.blend) * gaitEase;
  const headDyRaw = ((headA?.dy ?? 0) + ((headB?.dy ?? 0) - (headA?.dy ?? 0)) * seg.blend) * gaitEase;
  const headDx = -dirSign * headDxRaw * spriteW - sway * 0.35;
  const headDy = headDyRaw * height - bob * 0.3;
  const accBoost = wd ? 1 + (wd.boost - 1) * gaitEase : 1;
  // Direção do deslocamento pra mistura de poses e poeira.
  const moveLen = Math.hypot(vx, vy);
  const moveDirX = moveLen > 1 ? vx / moveLen : Math.cos(facing);
  const moveDirY = moveLen > 1 ? vy / moveLen : Math.sin(facing);

  ctx.save();
  if (opts.down) ctx.globalAlpha = 0.6;
  if (opts.invis) ctx.globalAlpha = 0.34;
  // Brilho do personagem + sombra dura no chão, sob os pés.
  const glow = ctx.createRadialGradient(x, cy, r * 0.4, x, cy, r * 2.3);
  glow.addColorStop(0, `${ch.color}44`);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, cy, r * 2.3, 0, Math.PI * 2);
  ctx.fill();
  // Sombra acompanha o pé plantado e a altura do corpo: no contato
  // ela firma e alarga sob o passo; na passagem, encolhe e clareia.
  const shadowX = x + sway * 0.35 + stepSin * r * 0.16 * bodyAmp;
  ctx.fillStyle = `rgba(4,12,16,${0.38 - bobNorm * 0.09 * bodyAmp})`;
  ctx.beginPath();
  ctx.ellipse(
    shadowX, y + r * 0.96,
    r * (0.98 - bobNorm * 0.09 * bodyAmp + contactPulse * 0.05 * bodyAmp),
    r * 0.27, 0, 0, Math.PI * 2,
  );
  ctx.fill();
  // Poeirinha só no contato do pé (começo dos quadros 1 e 3),
  // saindo pra trás em relação ao deslocamento, alternando o lado.
  if (inWalk && gait > 0.4 && speedF > 0.32 && !opts.portrait
    && frame % 2 === 0 && seg.segFrac < 0.55) {
    const p = seg.segFrac / 0.55;
    const side = frame === 0 ? -1 : 1;
    const footX = x + side * r * 0.42 - moveDirX * p * r * 0.85;
    const footY = y + r * 0.95 - moveDirY * p * r * 0.35;
    ctx.fillStyle = `rgba(210,240,225,${0.4 * (1 - p) * gaitEase})`;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(
        footX + (i - 1) * r * 0.2 - moveDirY * (i - 1) * r * 0.08,
        footY - p * r * 0.2 + Math.abs(i - 1) * r * 0.04,
        r * (0.13 + p * 0.24), r * (0.06 + p * 0.1), 0, 0, Math.PI * 2,
      );
      ctx.fill();
    }
  }

  // Poeirinha do pé que pivota no meio da virada.
  if (turning && profileW > 0.35 && !opts.down) {
    ctx.fillStyle = `rgba(210,240,225,${0.35 * profileW})`;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(
        x - turnDir * r * (0.2 + i * 0.22), y + r * 0.97 - i * r * 0.05,
        r * (0.16 + i * 0.07), r * 0.07, 0, 0, Math.PI * 2,
      );
      ctx.fill();
    }
  }

  // Acessórios cosméticos em reforma: não vestem o boneco por enquanto
  // (a posse continua guardada; ver ACCESSORIES_RETIRED em game.ts).
  const equipped = ACCESSORIES_RETIRED ? [] : equippedIds(opts.accessory);
  const bySlot = (slot: string) =>
    equipped.find((id) => ACCESSORY_BY_ID.get(id)?.slot === slot);

  // Tudo que veste o boneco gira/balança junto com ele: um único
  // referencial (centro do corpo + inclinação + gingado). flipMag
  // espreme o conjunto de perfil durante a virada de lado.
  ctx.save();
  ctx.translate(x + sway + attackOffX, cy + attackOffY);
  ctx.rotate(tilt);
  ctx.scale(flipMag, 1);
  const headCx = (flip ? 0.5 - fit.cx : fit.cx - 0.5) * spriteW;
  const yAt = (frac: number) => (frac - 0.5) * height * squashY;
  const drawFit = (id: string) => {
    const slot = ACCESSORY_BY_ID.get(id)?.slot ?? "cabeca";
    const f = ACCESSORY_FIT[id] ?? SLOT_FIT[slot] ?? SLOT_FIT.cabeca!;
    const w = f.w * r * (f.anchor === "costas" ? 1 : fit.headW) * accBoost;
    const aspect = spriteAspect(accessorySpriteKey(id));
    const h = w / Math.max(0.2, aspect);
    const dx = dirSign * (f.dx ?? 0) * r;
    const dy = (f.dy ?? 0) * r;
    let ax = headCx + headDx + dx;
    let ay = 0;
    if (f.anchor === "topo") ay = yAt(fit.top) + headDy + dy - h / 2 + r * 0.22;
    else if (f.anchor === "olhos") ay = yAt(fit.eye) + headDy + dy;
    else if (f.anchor === "boca") ay = yAt(fit.mouth) + headDy + dy;
    else if (f.anchor === "pescoco") ay = yAt(fit.neck) + headDy * 0.8 + dy;
    else if (f.anchor === "flutua") ay = yAt(fit.top) + headDy + dy - h / 2 + Math.sin(t * 3.4) * r * 0.05;
    else { ax = dx + headDx * 0.5; ay = r * 0.1 + headDy * 0.7 + dy; }
    drawSprite(ctx, accessorySpriteKey(id), ax, ay, h, {
      flip,
      rotation: dirSign * (f.rot ?? 0),
      alpha: opts.invis ? 0.55 : 1,
    });
  };

  // Acessório das costas atrás de tudo (asas batendo, capa ondulando,
  // mochila espiando pelo ombro em vez de sumir atrás do corpo).
  const costas = bySlot("costas");
  if (costas) {
    const flap = 1 + Math.sin(t * (marching || moving > 0.1 ? 9 : 5.2)) * 0.05;
    ctx.save();
    ctx.scale(flap, 1);
    drawFit(costas);
    ctx.restore();
    if (costas === "asas-fenix" || costas === "manto-galaxia" || costas === "cristais-eternos") {
      for (let i = 0; i < 6; i++) {
        const a = t * 1.6 + (i / 6) * Math.PI * 2;
        sparkle(ctx, Math.cos(a) * r * 1.5, Math.sin(a) * r * 1.2, 5.5,
          costas === "asas-fenix" ? "#ffb84d" : "#c792ff");
      }
    }
    if (costas === "mochila-jato" && (moving > 0.15 || opts.dashing)) {
      // Chama do jato quando anda/impulsiona, saindo da mochila.
      const jx = dirSign * -0.98 * r;
      for (const off of [-0.32, 0.32]) {
        drawFlame(ctx, jx + off * r, r * 0.95, r * (opts.dashing ? 0.62 : 0.4), t, off * 7);
      }
    }
  }

  const parts = resolveBodyParts(muts);

  // Âncoras medidas personagem × pose (modelo.ts): olho e boca dele no
  // sprite base e em cada quadro de andar, interpolados parado ->
  // andando e quadro -> quadro, espelhados na virada. É o que mantém
  // olho laser no olho, presa na boca e braço no ombro em qualquer
  // direção, sem descolar no meio da marcha.
  const walkDrawH = wd ? height * wd.k : height;
  const walkCyOff = wd ? height / 2 - walkDrawH * (wd.foot - 0.5) : 0;
  const walkDrawW = walkDrawH * spriteAspect(walkKey);
  const anchors = CHARACTER_ANCHORS[charIdx] ?? CHARACTER_ANCHORS[0]!;
  const measures = CHARACTER_MEASURES[charIdx] ?? CHARACTER_MEASURES[0]!;
  const mirror = flip ? -1 : 1;
  const posePoint = (
    baseFrac: [number, number],
    walkFrac: (frameIdx: number) => [number, number],
  ) => {
    const idle = {
      x: mirror * (baseFrac[0] - 0.5) * spriteW * squashX,
      y: (baseFrac[1] - 0.5) * height * squashY,
    };
    if (!inWalk || gaitEase <= 0.01) return idle;
    const walkAt = (frameIdx: number) => {
      const f = walkFrac(frameIdx);
      return {
        x: mirror * (f[0] - 0.5) * walkDrawW * squashX,
        y: (walkCyOff + (f[1] - 0.5) * walkDrawH) * squashY,
      };
    };
    const a = walkAt(frame);
    const b = walkAt(nextFrame);
    const walk = {
      x: a.x + (b.x - a.x) * seg.blend,
      y: a.y + (b.y - a.y) * seg.blend,
    };
    return {
      x: idle.x + (walk.x - idle.x) * gaitEase,
      y: idle.y + (walk.y - idle.y) * gaitEase,
    };
  };
  const eyePt = posePoint(anchors.base.eye, (i) => anchors.walk[i]?.eye ?? anchors.base.eye);
  const mouthPt = posePoint(anchors.base.mouth, (i) => anchors.walk[i]?.mouth ?? anchors.base.mouth);
  // No golpe parado a cabeça avança: rosto e partes vão junto.
  const headThrust = dirSign * ws.attackPulse * r * 0.07 * (1 - gaitEase);
  eyePt.x += headThrust;
  mouthPt.x += headThrust;
  // Cabeça lidera o giro: o rosto (e as partes pregadas nele) já
  // aponta pro lado novo enquanto o corpo ainda está de perfil.
  const headLead = turnDir * profileW * r * 0.15;
  eyePt.x += headLead;
  mouthPt.x += headLead;
  // Esticamento vertical da pose de andar (perna longa): âncoras do
  // tronco definidas no sprite base são transportadas em volta do
  // olho até a linha dos pés, igual ao desenho do corpo.
  const idleEyeY = (anchors.base.eye[1] - 0.5) * height * squashY;
  const footY = (height / 2) * squashY;
  const stretch = 1 + gaitEase * (
    (footY - eyePt.y) / Math.max(1, footY - idleEyeY) - 1
  );
  const pt = (fx: number, fy: number) => {
    const idleX = (fx - 0.5) * spriteW * squashX;
    const walkX = (fx - 0.5) * walkDrawW * squashX;
    // Acima do olho (topo do crânio) não estica: a cabeça não cresce
    // andando, senão a parte de cabeça flutua. Abaixo, o esticamento
    // entra aos poucos até a linha dos pés (tronco acompanha a perna
    // longa sem empurrar cinto/peito pra baixo demais).
    const dy = fy - anchors.base.eye[1];
    const factor = dy <= 0
      ? 1
      : 1 + (stretch - 1) * Math.min(1, dy / 0.55) * 0.75;
    return {
      x: mirror * (idleX + (walkX - idleX) * gaitEase) + headThrust,
      y: eyePt.y + dy * height * squashY * factor,
    };
  };
  const partGeom: PartGeom = {
    r, t, dirSign, fit, height, charIdx,
    eye: eyePt, mouth: mouthPt, pt,
    eyeSpanPx: measures.eyeSpan * spriteW * squashX,
    mouthWPx: measures.mouthW * spriteW * squashX,
    phase, gait: gaitEase, attackPulse: ws.attackPulse,
    cosmetic: new Set(equipped.map((id) => ACCESSORY_BY_ID.get(id)?.slot ?? "")),
  };
  drawPartsBehind(ctx, parts, muts, partGeom);

  // Corpo com mistura de poses: a pose parada (idle/ataque/dano)
  // some conforme o gait sobe, e cada quadro de andar mistura pro
  // próximo no fim do trecho — deslocando um tiquinho na direção do
  // passo, como o pé viajando — em vez de cortar seco de desenho.
  // Quadro de andar tem quadro próprio (mais alto, perna desenhada):
  // escala por wd.k e alinha pela linha dos pés, pra não encolher
  // nem flutuar ao sair do idle.
  const drawBody = (
    bodyKey: string, alpha: number, offX: number, offY: number,
    flipOverride: boolean = flip, scaleMul: number = 1,
  ): boolean => {
    if (alpha <= 0.01) return true;
    const isWalkFrame = bodyKey === walkKey || bodyKey === nextWalkKey;
    return drawSprite(ctx, bodyKey, offX, (isWalkFrame ? walkCyOff : 0) + offY,
      isWalkFrame ? walkDrawH : height, {
        flip: flipOverride,
        scaleX: squashX * scaleMul,
        scaleY: squashY,
        alpha: alpha >= 0.99 ? undefined : alpha,
        flashColor: opts.hurt ? "#ff5c5c" : undefined,
        flashAlpha: opts.hurt && !renderOpts.reduceFlash ? 0.42 : 0,
      });
  };
  const drawPoseSet = (alpha: number, flipOverride: boolean, scaleMul: number): boolean => {
    let good = true;
    if (gaitEase < 0.98) {
      good = drawBody(poseKey, alpha * (1 - gaitEase), 0, 0, flipOverride, scaleMul) && good;
    }
    if (inWalk) {
      const shift = r * 0.055 * bodyAmp;
      good = drawBody(walkKey, alpha * gaitEase,
        -moveDirX * seg.blend * shift, -moveDirY * seg.blend * shift * 0.5,
        flipOverride, scaleMul) && good;
      if (seg.blend > 0.01 && hasSprite(nextWalkKey)) {
        good = drawBody(nextWalkKey, alpha * gaitEase * seg.blend,
          moveDirX * (1 - seg.blend) * shift, moveDirY * (1 - seg.blend) * shift * 0.5,
          flipOverride, scaleMul) && good;
      }
    }
    return good;
  };
  let ok = true;
  if (!turning) {
    ok = drawPoseSet(1, flip, 1);
  } else {
    // Giro em três tempos: pose antiga estreita e some, pose de
    // perfil desenhada segura o meio, pose nova abre do outro lado.
    const oldW = 1 - smoothstep(turnP / 0.38);
    const newW = smoothstep((turnP - 0.62) / 0.38);
    const profileKey = turnSpriteKey(nome);
    ok = drawPoseSet(oldW, ws.flipFrom, 1 - 0.3 * smoothstep(turnP / 0.5)) && ok;
    if (hasSprite(profileKey)) {
      ok = drawSprite(ctx, profileKey, turnDir * profileW * r * 0.06, 0, height, {
        flip: ws.flipTarget,
        scaleX: squashX * (0.92 + profileW * 0.08),
        scaleY: squashY,
        alpha: profileW >= 0.99 ? undefined : profileW,
        flashColor: opts.hurt ? "#ff5c5c" : undefined,
        flashAlpha: opts.hurt && !renderOpts.reduceFlash ? 0.42 : 0,
      }) && ok;
    }
    ok = drawPoseSet(newW, ws.flipTarget, 0.7 + 0.3 * smoothstep((turnP - 0.5) / 0.5)) && ok;
  }
  if (!ok) {
    ctx.restore();
    ctx.restore();
    return false;
  }

  drawPartsFront(ctx, parts, muts, partGeom);

  // Piscar: o olho fecha rapidinho a cada poucos segundos, parado
  // ou andando (seguindo a cabeça do quadro) — rosto vivo também
  // no meio da marcha.
  const rosto0 = bySlot("rosto");
  const olhosTrocados = parts.some((p) => p.slot === "olhos" && p.rank === 0
    && (p.sprite.includes("caramujo") || p.sprite.includes("laser")));
  if ((key === set.base || inWalk) && !rosto0 && !olhosTrocados && !opts.down && !opts.hurt
    && !(opts.attacking && gait <= 0.5)) {
    const eyes = CHAR_EYES[charIdx];
    const period = 3.4 + charIdx * 0.37;
    const bt = (t + charIdx * 1.7) % period;
    const closed = bt < 0.16 ? Math.sin((bt / 0.16) * Math.PI) : 0;
    if (eyes && closed > 0.04) {
      ctx.save();
      ctx.strokeStyle = `rgba(8,18,22,${0.88 * closed})`;
      ctx.lineWidth = Math.max(1.8, height * 0.024);
      ctx.lineCap = "round";
      const ey = eyePt.y;
      const len = spriteW * 0.085;
      for (const frac of [eyes.lx, eyes.rx]) {
        const ex = eyePt.x + (frac - (eyes.lx + eyes.rx) / 2) * spriteW * squashX * mirror;
        ctx.beginPath();
        ctx.moveTo(ex - len / 2, ey - len * 0.08);
        ctx.quadraticCurveTo(ex, ey + len * 0.16, ex + len / 2, ey - len * 0.08);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Rosto e cabeça por cima, encaixados nas medidas do personagem.
  const rosto = rosto0;
  if (rosto) drawFit(rosto);
  const cabeca = bySlot("cabeca");
  if (cabeca) drawFit(cabeca);
  ctx.restore();

  const topY = cy - (height / 2) * squashY;
  // Bolha protetora.
  if ((muts["escudo"] ?? 0) > 0 || opts.shield) {
    const pulse = 1 + Math.sin(t * 5.2) * 0.04;
    ctx.strokeStyle = opts.shield ? "rgba(160,240,255,0.95)" : "rgba(160,240,255,0.4)";
    ctx.lineWidth = opts.shield ? 4 : 2.4;
    ctx.fillStyle = opts.shield ? "rgba(160,240,255,0.14)" : "rgba(160,240,255,0.05)";
    ctx.beginPath();
    ctx.ellipse(x, cy, r * 1.32 * pulse, r * 1.48 * pulse, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    sparkle(ctx, x - r * 0.8, cy - r * 0.9, 6, "#dff6ff");
  }

  // Clones da Fissão, orbitais, nuvem e chuva em volta do personagem.
  if ((muts["divisao"] ?? 0) > 0 && !opts.down) {
    const clones = Math.min(5, muts["divisao"] ?? 0);
    for (let i = 0; i < clones; i++) {
      const a = t * 1.9 + (i / clones) * Math.PI * 2;
      const cx = x + Math.cos(a) * r * 1.75;
      const cyy = y + Math.sin(a) * r * 1.15 + Math.sin(t * 6 + i * 2) * r * 0.08;
      drawSprite(ctx, MINI_AMEBA_KEY, cx, cyy, r * 0.95, {
        flip: Math.cos(a + Math.PI / 2) < 0,
        scaleY: 1 + Math.sin(t * 9 + i * 2.2) * 0.08,
      });
    }
  }
  if ((muts["enxame"] ?? 0) > 0 && !opts.down) {
    const n = 2 + Math.min(3, muts["enxame"] ?? 0);
    for (let i = 0; i < n; i++) {
      const a = t * 2.3 + (i / n) * Math.PI * 2;
      drawSprite(ctx, MINI_AMEBA_KEY,
        x + Math.cos(a) * r * 1.85, y + Math.sin(a) * r * 1.05 + Math.sin(t * 7 + i * 2) * r * 0.07,
        r * 0.72, { flip: Math.cos(a + Math.PI / 2) < 0 });
    }
  }
  if ((muts["orbita"] ?? 0) > 0 && !opts.down) {
    const n = 2 + Math.min(4, muts["orbita"] ?? 0);
    ctx.strokeStyle = "rgba(140,230,255,0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 2.05, r * 1.35, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < n; i++) {
      const a = t * 2.7 + (i / n) * Math.PI * 2;
      drawSprite(ctx, DNA_KEY, x + Math.cos(a) * r * 2.05, y + Math.sin(a) * r * 1.35, r * 0.62, {
        rotation: Math.sin(t * 5 + i) * 0.3,
      });
    }
  }
  if (((muts["nuvem"] ?? 0) > 0 || (muts["chuva"] ?? 0) > 0) && !opts.down) {
    const cloudKey = (muts["nuvem"] ?? 0) > 0 ? powerSpriteKey("nuvem") : powerSpriteKey("chuva");
    const cx = x + Math.sin(t * 1.7) * r * 0.35;
    const cyy = topY - r * 0.72 + Math.sin(t * 3.3) * r * 0.07;
    drawSprite(ctx, cloudKey, cx, cyy, r * 1.05, { flip });
    ctx.strokeStyle = "rgba(140,210,255,0.75)";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    for (let i = 0; i < 6; i++) {
      const rx = cx - r * 0.55 + i * r * 0.22;
      const ry = cyy + r * 0.42 + ((t * 130 + i * 37) % Math.max(10, r * 0.8));
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 3, ry + r * 0.24);
      ctx.stroke();
    }
    if ((muts["nuvem"] ?? 0) > 0 && Math.sin(t * 4.7) > 0.72) {
      drawLightning(ctx, cx, cyy + r * 0.4, r * 1.15, Math.PI / 2 + Math.sin(t * 8) * 0.25, t, 5);
    }
  }
  // Aura de poder no nível máximo: faíscas orbitando na cor do poder.
  for (const [id, lvl] of Object.entries(muts)) {
    const def = MAX_BY_ID.get(id);
    if (!def || lvl < def.max) continue;
    for (let i = 0; i < 5; i++) {
      const a = t * 2.1 + (i / 5) * Math.PI * 2 + id.length;
      sparkle(ctx, x + Math.cos(a) * r * 1.5, cy + Math.sin(a) * r * 1.25, 5, def.color);
    }
    break;
  }
  if (opts.buff) {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      if (Math.sin(a) > 0.6) continue;
      drawFlame(ctx, x + Math.cos(a) * r * 1.08, cy + Math.sin(a) * r * 1.1, r * 0.34, t, i * 1.9);
    }
  }
  ctx.restore();
  return true;
}

// Entrada de fase do chefão: rugido com escala, anéis de choque e aura.
// Detecta a virada de estágio (50% e fúria aos 25%) no desenho.
const bossStage = new WeakMap<object, { stage: number; roarAt: number }>();
function bossRoar(e: Enemy, t: number): { stage: number; roar: number } {
  const frac = e.hp / Math.max(1, e.maxHp);
  const stage = frac <= 0.25 ? 2 : frac <= 0.5 ? 1 : 0;
  const prev = bossStage.get(e);
  if (!prev) {
    bossStage.set(e, { stage, roarAt: -10 });
    return { stage, roar: 0 };
  }
  if (stage > prev.stage) {
    prev.stage = stage;
    prev.roarAt = t;
  }
  const p = (t - prev.roarAt) / 0.95;
  return { stage, roar: p >= 0 && p < 1 ? p : 0 };
}

// Jeito de se mover de cada bicho (combina com artes/gerar-animacoes.py):
// marcha, quadrúpede, nada, flutua, pulsa, desliza, gira, parado, pulo.
const ENEMY_LOCO: Record<string, string> = {
  vex: "quadrupede", escaravelho: "quadrupede", salamandra: "quadrupede",
  bacteria: "quadrupede", lampreia: "nada", sanguessuga: "nada",
  kraken: "nada", hidra: "nada", virus: "nada", paramecio: "nada",
  aguaviva: "pulsa", medusa: "pulsa", fantasma: "flutua",
  espectro: "flutua", serafim: "flutua", caracol: "desliza",
  rotifero: "gira", incubadora: "parado", esporo: "pulo", fungo: "pulo",
};
// Quem atira: âncora da arma no sprite (× r, a partir do centro) pra
// clarão do disparo sair da arminha, não do meio do corpo.
const ENEMY_WEAPON: Record<string, { x: number; y: number; color: string }> = {
  nk: { x: 1.28, y: 0.02, color: "#ffb84d" },
  fujao: { x: 1.42, y: -0.34, color: "#7ae0ff" },
  artilheiro: { x: -0.82, y: 0.38, color: "#ff9a3c" },
  medusa: { x: 0, y: -0.12, color: "#c792ff" },
  bacteriofago: { x: 0, y: -0.55, color: "#b8e83c" },
  mafioso: { x: 1.05, y: 0.1, color: "#ffd34d" },
};
const SHOOTERS = new Set(["nk", "fujao", "artilheiro", "medusa"]);

// Detecção de ataque só pelo desenho: quando o temporizador do bicho
// reinicia (atirou/usou a habilidade/investiu) ou o telegrafado acaba,
// dispara a pose de ataque. Não mexe na simulação nem no equilíbrio, e
// funciona igual no solo, no coop (host) e no retrato do compêndio.
interface EnemyAnimState {
  shootT: number; abilityT: number; chargeT: number; touchCd: number;
  telegraph: boolean; attackAt: number; bite: boolean;
}
const enemyAnim = new WeakMap<object, EnemyAnimState>();
function enemyAttack(e: Enemy, t: number): { p: number; bite: boolean } {
  const prev = enemyAnim.get(e);
  if (!prev) {
    enemyAnim.set(e, {
      shootT: e.shootT, abilityT: e.abilityT, chargeT: e.chargeT,
      touchCd: e.touchCd, telegraph: e.telegraphT > 0, attackAt: -10, bite: false,
    });
    return { p: 1, bite: false };
  }
  const fired =
    (e.kind !== "salamandra" && e.shootT > prev.shootT + 1.4) ||
    e.abilityT > prev.abilityT + 1.4 ||
    e.chargeT > prev.chargeT + 1.4 ||
    (prev.telegraph && e.telegraphT <= 0 && e.kind !== "incubadora" && e.kind !== "pavio");
  const bite = e.touchCd > prev.touchCd + 0.3;
  if (fired || bite) {
    prev.attackAt = t;
    prev.bite = bite && !fired;
  }
  prev.shootT = e.shootT;
  prev.abilityT = e.abilityT;
  prev.chargeT = e.chargeT;
  prev.touchCd = e.touchCd;
  prev.telegraph = e.telegraphT > 0;
  return { p: Math.min(1, Math.max(0, (t - prev.attackAt) / 0.36)), bite: prev.bite };
}

// Bicho/chefão com sprite: ciclo de andar de verdade (passo-a/base/
// passo-b) no ritmo da velocidade e no jeito da espécie, pose de
// ataque com clarão na arma, mira telegrafada, flash e recuo ao
// apanhar, veneno/fogo/lentidão tingindo, chefão com aura por estágio
// e rugido ao mudar de fase.
function drawEnemySprite(
  ctx: CanvasRenderingContext2D, e: Enemy, t: number,
  targetAngle: number, distToTarget: number,
): boolean {
  const boss = e.kind === "boss";
  const nome = boss
    ? (BOSS_NAMES[Math.min(3, Math.max(0, e.gen))] ?? "mafioso")
    : e.kind;
  const baseKey = boss
    ? (BOSS_SPRITES[Math.min(3, Math.max(0, e.gen))] ?? BOSS_SPRITES[0]!)
    : ENEMY_SPRITES[e.kind];
  if (!baseKey || !hasSprite(baseKey)) return false;
  const { stage, roar } = boss ? bossRoar(e, t) : { stage: 0, roar: 0 };
  const loco = boss ? "marcha" : (ENEMY_LOCO[e.kind] ?? "marcha");
  const speed = Math.hypot(e.vx, e.vy);
  const speedF = Math.min(1, speed / 140);
  const flip = Math.cos(targetAngle) > 0.05;
  const dirSign = flip ? 1 : -1;
  const attack = enemyAttack(e, t);
  const attacking = attack.p < 1;
  const shooter = SHOOTERS.has(e.kind) || (boss && nome === "mafioso") || e.affix === "atirador";
  // Frequência do passo por locomoção: chefão marcha pesado e lento,
  // pulo e nado são mais rápidos, flutuar/pulsar nunca para de vez.
  const freqBase = boss ? 3.4 : loco === "pulo" ? 7.5 : loco === "nada" ? 6.8
    : loco === "desliza" ? 3.2 : loco === "parado" ? 2.2 : 5.6;
  const alwaysAlive = loco === "flutua" || loco === "pulsa" || loco === "gira" || loco === "parado";
  const moving = e.stunT > 0.05 ? 0
    : alwaysAlive ? Math.max(0.45, speedF)
    : speedF;
  const phase = t * (freqBase + speedF * 3.4) + e.wob * 7;
  const stepSin = Math.sin(phase * Math.PI * 0.5);
  const hop = loco === "pulo" ? Math.abs(Math.sin(phase * Math.PI * 0.5)) : 0;
  const bob = loco === "flutua" || loco === "pulsa"
    ? (Math.sin(t * 3.1 + e.wob * 4) * 0.5 + 0.5) * e.r * 0.14
    : hop * e.r * 0.22 * moving
      + Math.abs(stepSin) * e.r * (boss ? 0.07 : 0.1) * moving
      + (boss && stage === 2 ? Math.abs(Math.sin(t * 9)) * e.r * 0.05 : 0);
  const hurtSquash = e.flashT > 0 ? Math.min(1, e.flashT * 7) : 0;
  const telegraph = e.telegraphT > 0;
  const scalePulse = 1 + (telegraph ? Math.sin(t * 24) * 0.045 : 0)
    + (roar > 0 ? Math.sin(roar * Math.PI) * 0.17 : 0)
    + (boss && stage === 2 ? Math.sin(t * 7.5) * 0.03 : 0)
    + (loco === "pulsa" ? Math.sin(phase * Math.PI * 0.5) * 0.05 : 0);
  const height = spriteHeightFor(baseKey, e.r, boss ? 2.62 : e.kind === "kraken" ? 2.7 : 2.5)
    * scalePulse;
  // Avanço do bote / recuo do tiro / encolhida da mira, na direção do alvo.
  const atkCurve = attacking ? Math.sin(attack.p * Math.PI) : 0;
  const lunge = atkCurve * e.r * (shooter ? -0.17 : attack.bite ? 0.2 : 0.26);
  const windup = telegraph ? -e.r * 0.13 : 0;
  const offX = Math.cos(targetAngle) * (lunge + windup);
  const offY = Math.sin(targetAngle) * (lunge + windup) * 0.55;
  const cx = e.x + offX + (loco === "nada" ? Math.sin(phase * Math.PI * 0.5) * e.r * 0.06 * moving : 0);
  const cy = e.y - e.r * 0.28 - bob + offY;
  const key = attacking && attack.p < 0.78
    ? animSpriteKey(nome, "ataque")
    : walkFrameKey(nome, baseKey, phase, moving);
  const drawH = height * (key.includes("animacao/") ? 1.06 : 1);

  ctx.save();
  if (e.kind === "espectro") {
    ctx.globalAlpha = e.flashT > 0 ? 1 : 0.55 + Math.abs(Math.sin(t * 2.6 + e.wob)) * 0.45;
  }
  if (e.kind === "fantasma") {
    ctx.globalAlpha = e.flashT > 0 || e.poisonT > 0 || e.burnT > 0
      ? 1
      : Math.max(0.16, Math.min(1, 1.35 - distToTarget / 300));
  }
  // Mira do atirador enquanto telegrafa: linha tracejada e retículo
  // na direção do alvo, pra leitura do disparo ficar clara.
  if (telegraph && shooter && e.stunT <= 0) {
    const wx = cx + dirSign * (ENEMY_WEAPON[e.kind]?.x ?? 0.9) * e.r;
    const wy = cy + (ENEMY_WEAPON[e.kind]?.y ?? 0) * e.r;
    const aimLen = e.r * 4.2;
    ctx.save();
    ctx.strokeStyle = `rgba(255,90,90,${0.5 + Math.sin(t * 22) * 0.3})`;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(wx + Math.cos(targetAngle) * aimLen, wy + Math.sin(targetAngle) * aimLen);
    ctx.stroke();
    ctx.setLineDash([]);
    const tx = wx + Math.cos(targetAngle) * aimLen;
    const ty = wy + Math.sin(targetAngle) * aimLen;
    ctx.beginPath();
    ctx.arc(tx, ty, 9 + Math.sin(t * 22) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (telegraph) {
    ctx.save();
    ctx.translate((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5);
    ctx.strokeStyle = `rgba(255,70,70,${0.65 + Math.sin(t * 26) * 0.3})`;
    ctx.lineWidth = 3.6;
    ctx.setLineDash([9, 7]);
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r * 1.5, t * 4, t * 4 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#ff5c5c";
    ctx.strokeStyle = "#0a1410";
    ctx.lineWidth = 4;
    ctx.font = `900 ${Math.max(17, e.r * 0.8)}px "Ameba Display", "Arial Black", sans-serif`;
    ctx.textAlign = "center";
    ctx.strokeText("!", e.x, e.y - e.r * 1.72);
    ctx.fillText("!", e.x, e.y - e.r * 1.72);
    ctx.restore();
  }
  // Sombra dura + aura de estágio/elite.
  ctx.fillStyle = "rgba(4,12,16,0.38)";
  ctx.beginPath();
  ctx.ellipse(e.x, e.y + e.r * 0.95, e.r * (0.98 - bob / (e.r * 6)), e.r * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();
  // Poeira do passo de quem marcha (chefão levanta mais).
  if (moving > 0.5 && (loco === "marcha" || loco === "quadrupede") && e.stunT <= 0) {
    const frac = phase % 1;
    if (frac < 0.4) {
      const side = Math.floor(phase) % 2 === 0 ? -1 : 1;
      ctx.fillStyle = `rgba(210,240,225,${0.3 * (1 - frac / 0.4)})`;
      ctx.beginPath();
      ctx.ellipse(
        e.x + side * e.r * 0.55, e.y + e.r * 0.94 - frac * e.r * 0.2,
        e.r * (0.16 + frac * 0.26), e.r * (0.08 + frac * 0.11), 0, 0, Math.PI * 2,
      );
      ctx.fill();
    }
  }
  if (boss && stage > 0) {
    const auraColor = stage === 2 ? "255,60,40" : "255,170,60";
    const grad = ctx.createRadialGradient(e.x, cy, e.r * 0.5, e.x, cy, e.r * 2.15);
    grad.addColorStop(0, `rgba(${auraColor},${stage === 2 ? 0.4 : 0.26})`);
    grad.addColorStop(1, `rgba(${auraColor},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(e.x, cy, e.r * 2.15, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < (stage === 2 ? 9 : 6); i++) {
      const a = (i / (stage === 2 ? 9 : 6)) * Math.PI * 2 + Math.sin(t * 3 + i) * 0.15;
      if (Math.sin(a) > 0.62) continue;
      drawFlame(ctx, e.x + Math.cos(a) * e.r * 1.22, cy + Math.sin(a) * e.r * 1.22,
        e.r * (stage === 2 ? 0.42 : 0.3), t, i * 2.1 + e.gen);
    }
  }
  if (roar > 0) {
    for (let i = 0; i < 3; i++) {
      const p = Math.min(1, roar * 1.25 - i * 0.16);
      if (p <= 0) continue;
      ctx.strokeStyle = `rgba(255,${stage === 2 ? 80 : 190},60,${(1 - p) * 0.85})`;
      ctx.lineWidth = 6 - i * 1.4;
      ctx.beginPath();
      ctx.arc(e.x, cy, e.r * (1.1 + p * 2.3), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0a1410";
    ctx.lineWidth = 5;
    ctx.font = `900 ${Math.max(20, e.r * 0.52)}px "Ameba Display", "Arial Black", sans-serif`;
    ctx.textAlign = "center";
    const label = stage === 2 ? "🔥 FÚRIA! 🔥" : "⚠ NOVA FASE!";
    ctx.strokeText(label, e.x, e.y - e.r * 1.95 - roar * 16);
    ctx.fillText(label, e.x, e.y - e.r * 1.95 - roar * 16);
  }
  if (e.kind === "protetor") {
    ctx.strokeStyle = `rgba(255,225,77,${0.5 + Math.sin(t * 5) * 0.25})`;
    ctx.lineWidth = 3.4;
    ctx.setLineDash([12, 9]);
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r * 2.1, t * 1.2, t * 1.2 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (e.kind === "serafim") {
    for (let i = 0; i < 5; i++) {
      const a = t * 1.8 + (i / 5) * Math.PI * 2;
      sparkle(ctx, e.x + Math.cos(a) * e.r * 1.5, cy + Math.sin(a) * e.r * 1.2, 6, "#ffe9a8");
    }
  }
  if (e.kind === "pavio" && telegraph) {
    ctx.strokeStyle = `rgba(255,90,40,${0.55 + Math.sin(t * 18) * 0.35})`;
    ctx.lineWidth = 3.4;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.elite ? 165 : 140, t * 1.5, t * 1.5 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const flashColor = e.flashT > 0 && !renderOpts.reduceFlash
    ? "#ffffff"
    : e.burnT > 0 ? "#ff8a3c" : e.poisonT > 0 ? "#7ee83c" : e.slowT > 0 ? "#8ad8ff" : undefined;
  const flashAlpha = e.flashT > 0
    ? Math.min(0.92, hurtSquash)
    : flashColor ? 0.34 : 0;
  const rotation = loco === "gira"
    ? Math.sin(t * 2.6 + e.wob) * 0.16
    : loco === "nada"
      ? Math.sin(phase * Math.PI * 0.5) * 0.09 * moving + Math.sin(targetAngle) * 0.05 * speedF
      : stepSin * 0.045 * moving + Math.sin(targetAngle) * 0.05 * speedF
        + (roar > 0 ? Math.sin(roar * Math.PI * 5) * 0.05 : 0)
        + (attacking && !shooter ? dirSign * atkCurve * 0.07 : 0);
  const ok = drawSprite(ctx, key, cx, cy, drawH, {
    flip,
    rotation,
    scaleX: 1 - Math.abs(stepSin) * 0.04 * moving + hurtSquash * 0.13
      + (attacking ? atkCurve * (shooter ? -0.05 : 0.08) : 0),
    scaleY: 1 + Math.abs(stepSin) * 0.05 * moving - hurtSquash * 0.11
      + (loco === "pulsa" ? Math.sin(phase * Math.PI * 0.5) * 0.06 : 0)
      + (telegraph ? -0.05 : 0),
    flashColor,
    flashAlpha,
  });
  if (!ok) {
    ctx.restore();
    return false;
  }
  // Clarão do disparo saindo da arminha + fumacinha do cano.
  if (attacking && shooter && attack.p < 0.55) {
    const weapon = ENEMY_WEAPON[boss ? nome : e.kind] ?? { x: 0.95, y: 0, color: "#ffb84d" };
    const wx = cx + dirSign * weapon.x * e.r;
    const wy = cy + weapon.y * e.r;
    const fp = 1 - attack.p / 0.55;
    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(targetAngle);
    ctx.globalAlpha = fp;
    ctx.fillStyle = weapon.color;
    ctx.strokeStyle = "#fff3d6";
    ctx.lineWidth = 2;
    const fl = e.r * (0.55 + fp * 0.5);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rr = i % 2 === 0 ? fl : fl * 0.38;
      const px = Math.cos(a) * rr + fl * 0.4;
      const py = Math.sin(a) * rr * 0.7;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(230,240,245,0.55)";
    ctx.beginPath();
    ctx.arc(fl * 0.9, -e.r * 0.16 * (1 - fp), e.r * (0.14 + (1 - fp) * 0.22), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // Rotífero: olhos bravos por cima da boia (a arte é o redemoinho),
  // girando junto com o corpo.
  if (e.kind === "rotifero") {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    for (const side of [-1, 1]) {
      ctx.fillStyle = "#ffffff";
      outlineStroke(ctx, e.r);
      ctx.beginPath();
      ctx.ellipse(side * e.r * 0.34, -e.r * 0.52, e.r * 0.2, e.r * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#12262e";
      ctx.beginPath();
      ctx.arc(side * e.r * 0.34 + dirSign * e.r * 0.06, -e.r * 0.5, e.r * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0a1410";
      ctx.lineWidth = Math.max(3, e.r * 0.12);
      ctx.beginPath();
      ctx.moveTo(side * e.r * 0.12, -e.r * 0.78);
      ctx.lineTo(side * e.r * 0.54, -e.r * 0.66);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (e.poisonT > 0) {
    for (let i = 0; i < 4; i++) {
      const f = ((t * 0.9 + i / 4 + e.wob) % 1 + 1) % 1;
      ctx.fillStyle = `rgba(150,255,90,${0.75 - f * 0.6})`;
      ctx.beginPath();
      ctx.arc(e.x + Math.sin(i * 2.6 + e.wob) * e.r * 0.8, cy + e.r * 0.7 - f * e.r * 1.9, 3.4 + f * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (e.stunT > 0.05) {
    for (let i = 0; i < 3; i++) {
      const a = t * 4.4 + (i / 3) * Math.PI * 2;
      sparkle(ctx, e.x + Math.cos(a) * e.r * 0.85, cy - e.r * 1.25 + Math.sin(a) * e.r * 0.22, 7, "#ffe14d");
    }
  }
  ctx.save();
  ctx.translate(e.x, e.y);
  drawEnemyOverlays(ctx, e, t);
  ctx.restore();
  ctx.restore();
  drawEnemyHpBar(ctx, e);
  return true;
}

// Morte animada: o bicho que some da placa deixa um fantasma do sprite
// expandindo, girando e desvanecendo com anel de impacto (só desenho,
// a simulação não muda). Chefão morre maior e mais devagar.
interface DeathGhost {
  key: string; x: number; y: number; r: number; flip: boolean;
  start: number; boss: boolean; elite: boolean;
}
const deathGhosts: DeathGhost[] = [];
const prevEnemies = new Map<object, { key: string; x: number; y: number; r: number; hp: number; maxHp: number; flip: boolean; boss: boolean; elite: boolean }>();

function updateDeathGhosts(state: GameState, wallT: number) {
  const current = new Set<object>(state.enemies);
  for (const [obj, info] of prevEnemies) {
    if (!current.has(obj)) {
      // Só anima morte de verdade (vida baixa/zerada), não limpeza de horda.
      if (info.hp <= info.maxHp * 0.4 && deathGhosts.length < 42) {
        deathGhosts.push({
          key: info.key, x: info.x, y: info.y, r: info.r, flip: info.flip,
          start: wallT, boss: info.boss, elite: info.elite,
        });
      }
      prevEnemies.delete(obj);
    }
  }
  for (const e of state.enemies) {
    const key = e.kind === "boss"
      ? (BOSS_SPRITES[Math.min(3, Math.max(0, e.gen))] ?? BOSS_SPRITES[0]!)
      : ENEMY_SPRITES[e.kind];
    if (!key) continue;
    prevEnemies.set(e, {
      key, x: e.x, y: e.y, r: e.r, hp: e.hp, maxHp: e.maxHp,
      flip: e.vx > 4, boss: e.kind === "boss", elite: e.elite,
    });
  }
  for (let i = deathGhosts.length - 1; i >= 0; i--) {
    const g = deathGhosts[i]!;
    if (wallT - g.start > (g.boss ? 1.15 : 0.52)) deathGhosts.splice(i, 1);
  }
}

function drawDeathGhosts(ctx: CanvasRenderingContext2D, wallT: number) {
  for (const g of deathGhosts) {
    const dur = g.boss ? 1.15 : 0.52;
    const p = Math.min(1, (wallT - g.start) / dur);
    const ease = 1 - (1 - p) * (1 - p);
    ctx.save();
    ctx.strokeStyle = g.boss
      ? `rgba(255,120,60,${(1 - p) * 0.9})`
      : g.elite ? `rgba(255,194,77,${(1 - p) * 0.9})` : `rgba(190,255,230,${(1 - p) * 0.75})`;
    ctx.lineWidth = g.boss ? 7 : 4;
    ctx.beginPath();
    ctx.arc(g.x, g.y, g.r * (0.7 + ease * (g.boss ? 3.1 : 1.9)), 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < (g.boss ? 14 : 7); i++) {
      const a = (i / (g.boss ? 14 : 7)) * Math.PI * 2 + g.x * 0.01;
      const d = g.r * (0.6 + ease * 2.1);
      ctx.fillStyle = `rgba(255,240,200,${(1 - p) * 0.9})`;
      ctx.beginPath();
      ctx.arc(g.x + Math.cos(a) * d, g.y + Math.sin(a) * d - ease * g.r * 0.5, (g.boss ? 5 : 3.4) * (1 - p * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    drawSprite(ctx, g.key, g.x, g.y - g.r * 0.28 - ease * g.r * 0.55,
      spriteHeightFor(g.key, g.r, g.boss ? 2.62 : 2.5) * (1 + ease * (g.boss ? 0.65 : 0.45)), {
        flip: g.flip,
        alpha: (1 - p) * 0.95,
        rotation: (g.flip ? -1 : 1) * ease * (g.boss ? 0.5 : 0.85),
        scaleX: 1 + ease * 0.25,
        scaleY: 1 - ease * 0.18,
        flashColor: "#ffffff",
        flashAlpha: (1 - p) * 0.75,
      });
    ctx.restore();
  }
}

// Entrada pública: sprite de verdade; o procedural antigo só aparece
// no primeiro instante, antes do atlas terminar de carregar.
// (colorIdx é legado das skins de corpo removidas: o corpo é do
// personagem, "skin" agora é só acessório.)
export function drawAmeba(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, r: number, facing: number,
  muts: Record<string, number>, colorIdx: number, t: number,
  opts: AmebaOpts = {},
) {
  if (spritesReady() && drawAmebaSprite(ctx, x, y, r, facing, muts, t, opts)) return;
  drawAmebaProcedural(ctx, x, y, r, facing, muts, colorIdx, t, opts);
}

function drawAmebaProcedural(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  facing: number,
  muts: Record<string, number>,
  colorIdx: number,
  t: number,
  opts: AmebaOpts = {},
) {
  const skin = SKINS[colorIdx] ?? SKINS[0]!;
  const rainbow = skin.pattern === "rainbow";
  const hue = (t * 55) % 360;
  const c = rainbow
    ? {
        ...skin,
        body: `hsl(${hue} 85% 62%)`,
        deep: `hsl(${(hue + 70) % 360} 80% 38%)`,
        glow: `hsla(${hue} 90% 65% / 0.55)`,
        nucleus: `hsl(${(hue + 140) % 360} 70% 30%)`,
      }
    : skin;
  const m = (id: string) => muts[id] ?? 0;
  const squash = opts.dashing ? 1.22 : 1 + Math.sin(t * 6) * 0.03;

  ctx.save();
  ctx.translate(x, y);
  if (opts.down) ctx.globalAlpha = 0.55;
  if (opts.invis) ctx.globalAlpha = 0.32;
  if (skin.pattern === "ghost") ctx.globalAlpha *= 0.82;

  // Glow
  const glow = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 2.5);
  glow.addColorStop(0, c.glow);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Sombra dura cartoon no chão da placa.
  ctx.fillStyle = "rgba(4,12,16,0.35)";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.94, r * 0.92, r * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();
  if (opts.portrait) {
    // Espelha o eixo da frente pra baixo: rosto em cima, boca embaixo,
    // braços dos lados — retrato em pé a partir do desenho top-down.
    ctx.translate(0, -r * 0.42);
    ctx.transform(0, 1, 1, 0, 0, 0);
    ctx.scale(1 + Math.sin(t * 6) * 0.02, 1);
  } else {
    ctx.rotate(facing);
    ctx.scale(squash, 2 - squash > 0.6 ? 1 / Math.sqrt(squash) : 1);
  }
  // Silhueta do personagem: Brutus largo e parrudão, Vex magro e
  // comprido, Murk redondo… a skin colore, o personagem dá a forma.
  const ch = STRAINS[Math.min(STRAINS.length - 1, Math.max(0, opts.character ?? 0))] ?? STRAINS[0]!;
  ctx.scale(1, ch.shape.bulk);

  // Mythic skin aura/orbits under everything else on the body.
  if (skin.mythic) drawMythicFx(ctx, r, t, skin.mythic, "behind");

  // Flagelo (tail behind)
  if (m("flagelo") > 0) {
    const len = r * (1.5 + m("flagelo") * 0.35);
    ctx.strokeStyle = c.body;
    ctx.lineWidth = 5 + m("flagelo");
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-r * 0.8, 0);
    for (let i = 1; i <= 10; i++) {
      const px = -r * 0.8 - (len * i) / 10;
      const py = Math.sin(t * 11 - i * 0.85) * (4 + i * 1.7);
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Espinhos
  if (m("espinhos") > 0) {
    const n = 7 + m("espinhos") * 3;
    const len = r * (0.34 + m("espinhos") * 0.09);
    ctx.fillStyle = m("veneno") > 0 ? "#b8f28a" : "#eaf6ff";
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.sin(t * 2 + i) * 0.05;
      const bx = Math.cos(a) * r * 0.92;
      const by = Math.sin(a) * r * 0.92;
      const tx = Math.cos(a) * (r + len);
      const ty = Math.sin(a) * (r + len);
      const px = -Math.sin(a) * r * 0.13;
      const py = Math.cos(a) * r * 0.13;
      ctx.beginPath();
      ctx.moveTo(bx + px, by + py);
      ctx.lineTo(tx, ty);
      ctx.lineTo(bx - px, by - py);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Garra arms: one arm at level 1, a second from level 2, thicker and
  // more muscular at 3-4, crackling with lightning at max.
  if (m("garra") > 0) {
    const lvl = m("garra");
    const sides = lvl >= 2 ? [-1, 1] : [-1];
    for (const side of sides) {
      const reach = r * (1.05 + lvl * 0.16) + Math.sin(t * 5.2 + side) * r * 0.14;
      const baseA = side * 0.55;
      const bx = Math.cos(baseA) * r * 0.75;
      const by = Math.sin(baseA) * r * 0.75;
      const swing = Math.sin(t * 5.2 + (side > 0 ? Math.PI : 0)) * 0.28;
      const ex = Math.cos(baseA + swing) * (r + reach * 0.72);
      const ey = Math.sin(baseA + swing) * (r + reach * 0.72);
      const mx = (bx + ex) / 2 + r * 0.18;
      const my = (by + ey) / 2 + side * r * 0.3;
      const thickness = r * (0.36 + Math.max(0, lvl - 1) * 0.09);
      ctx.strokeStyle = c.body;
      ctx.lineWidth = thickness;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
      if (lvl >= 3) {
        // Muscle bulge on the upper arm.
        ctx.fillStyle = c.body;
        ctx.beginPath();
        ctx.arc((bx + mx) / 2, (by + my) / 2, thickness * (0.72 + (lvl - 3) * 0.16), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc((bx + mx) / 2, (by + my) / 2, thickness * 0.62, side > 0 ? 0.4 : Math.PI - 1.4, side > 0 ? 1.5 : Math.PI - 0.3);
        ctx.stroke();
      }
      // Claw
      ctx.fillStyle = "#fff3d6";
      const clawA = Math.atan2(ey - my, ex - mx);
      for (const off of [-0.5, 0, 0.5]) {
        const a = clawA + off;
        const cl = r * (0.42 + lvl * 0.07);
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex + Math.cos(a) * cl, ey + Math.sin(a) * cl);
        ctx.lineTo(ex + Math.cos(a + 0.32) * cl * 0.45, ey + Math.sin(a + 0.32) * cl * 0.45);
        ctx.closePath();
        ctx.fill();
      }
      if (lvl >= 5) {
        drawLightning(ctx, ex, ey, r * 0.85, clawA + Math.sin(t * 7 + side) * 0.5, t, side * 3);
        drawLightning(ctx, mx, my, r * 0.6, clawA - side * 0.9, t, side * 7);
      }
    }
  }

  // Asas de libélula (behind, flapping)
  if (m("asas") > 0) {
    const flap = Math.sin(t * 26) * 0.45;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        const a = side * (1.85 + i * 0.5) + flap * side * (1 - i * 0.4);
        const len = r * (1.5 + m("asas") * 0.14 - i * 0.3);
        ctx.save();
        ctx.translate(-r * 0.15, side * r * 0.25);
        ctx.rotate(a);
        ctx.fillStyle = "rgba(190,235,255,0.4)";
        ctx.strokeStyle = "rgba(220,248,255,0.85)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(len / 2, 0, len / 2, r * 0.24, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Patinhas de tardígrado (paddling legs on both sides)
  if (m("patas") > 0) {
    ctx.strokeStyle = c.deep;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const bx = r * (0.55 - i * 0.36);
        const by = side * r * 0.82;
        const paddle = Math.sin(t * 13 + i * 1.6 + (side > 0 ? Math.PI : 0)) * r * 0.22;
        ctx.lineWidth = r * 0.17;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + paddle, by + side * r * 0.34, bx + paddle * 1.5 - r * 0.12, by + side * r * 0.52);
        ctx.stroke();
        ctx.fillStyle = "#fff3d6";
        ctx.beginPath();
        ctx.arc(bx + paddle * 1.5 - r * 0.12, by + side * r * 0.52, r * 0.07, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Tentáculos de polvo (wiggling around the sides/back)
  if (m("tentaculos") > 0) {
    const n = 4 + Math.min(4, m("tentaculos"));
    for (let i = 0; i < n; i++) {
      const baseA = Math.PI * 0.55 + (i / Math.max(1, n - 1)) * Math.PI * 0.95;
      const len = r * (1.15 + m("tentaculos") * 0.13);
      ctx.strokeStyle = m("eletrico") > 0 ? "#e8a8ff" : "#ff7ac2";
      ctx.lineWidth = r * 0.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(Math.cos(baseA) * r * 0.8, Math.sin(baseA) * r * 0.8);
      for (let seg = 1; seg <= 5; seg++) {
        const f = seg / 5;
        const a = baseA + Math.sin(t * 5.5 + i * 1.8 + seg * 0.9) * 0.32 * f;
        ctx.lineTo(Math.cos(a) * (r * 0.8 + len * f), Math.sin(a) * (r * 0.8 + len * f));
      }
      ctx.stroke();
      // Suckers
      ctx.fillStyle = "rgba(255,230,248,0.9)";
      for (let seg = 2; seg <= 5; seg++) {
        const f = seg / 5;
        const a = baseA + Math.sin(t * 5.5 + i * 1.8 + seg * 0.9) * 0.32 * f;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (r * 0.8 + len * f), Math.sin(a) * (r * 0.8 + len * f), r * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Cauda de escorpião (curved over the back, stinger ready)
  if (m("cauda") > 0) {
    const sway = Math.sin(t * 3.2) * 0.14;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= 6; i++) {
      const f = i / 6;
      const a = Math.PI + 0.5 + f * 1.9 + sway * f;
      const d = r * (0.85 + f * (0.75 + m("cauda") * 0.09));
      pts.push({ x: Math.cos(a) * d, y: Math.sin(a) * d - f * f * r * 0.55 });
    }
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1]!;
      const pt = pts[i]!;
      ctx.strokeStyle = i % 2 ? "#c96a1e" : "#e88a3c";
      ctx.lineWidth = r * (0.34 - i * 0.035);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    }
    const tip = pts[pts.length - 1]!;
    const before = pts[pts.length - 2]!;
    const ta = Math.atan2(tip.y - before.y, tip.x - before.x);
    ctx.fillStyle = m("veneno") > 0 ? "#7ee83c" : "#3a2410";
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x + Math.cos(ta + 0.4) * r * 0.5, tip.y + Math.sin(ta + 0.4) * r * 0.5);
    ctx.lineTo(tip.x + Math.cos(ta - 0.25) * r * 0.18, tip.y + Math.sin(ta - 0.25) * r * 0.18);
    ctx.closePath();
    ctx.fill();
  }

  // Braço Musculoso: one fist arm, two from level 2, huge at 4, lightning at 5.
  if (m("braco") > 0) {
    const lvl = m("braco");
    const sides = lvl >= 2 ? [-1, 1] : [1];
    for (const side of sides) {
      const baseA = side * 1.05;
      const bx = Math.cos(baseA) * r * 0.72;
      const by = Math.sin(baseA) * r * 0.72;
      const punch = Math.max(0, Math.sin(t * 3.4 + (side > 0 ? 0 : Math.PI))) ** 3;
      const reach = r * (0.95 + lvl * 0.13 + punch * 0.55);
      const ex = Math.cos(baseA - side * 0.35) * (r * 0.55 + reach);
      const ey = Math.sin(baseA - side * 0.35) * (r * 0.55 + reach);
      const mx = (bx + ex) / 2 + side * r * 0.34;
      const my = (by + ey) / 2;
      const thickness = r * (0.34 + Math.max(0, lvl - 1) * 0.1);
      ctx.strokeStyle = c.body;
      ctx.lineWidth = thickness;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
      if (lvl >= 3) {
        ctx.fillStyle = c.body;
        ctx.beginPath();
        ctx.arc((bx + mx) / 2, (by + my) / 2, thickness * (0.78 + (lvl - 3) * 0.18), 0, Math.PI * 2);
        ctx.fill();
      }
      // Fist with knuckles
      const fistR = r * (0.3 + lvl * 0.045);
      const fistGrad = ctx.createRadialGradient(ex - fistR * 0.3, ey - fistR * 0.3, 2, ex, ey, fistR * 1.2);
      fistGrad.addColorStop(0, "#ffffff");
      fistGrad.addColorStop(0.35, c.body);
      fistGrad.addColorStop(1, c.deep);
      ctx.fillStyle = fistGrad;
      ctx.beginPath();
      ctx.arc(ex, ey, fistR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.18)";
      ctx.lineWidth = 2;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.arc(ex + fistR * 0.55, ey + k * fistR * 0.42, fistR * 0.24, -1.1, 1.1);
        ctx.stroke();
      }
      if (lvl >= 5) {
        drawLightning(ctx, ex, ey, r * 0.95, Math.atan2(ey, ex) + Math.sin(t * 8 + side) * 0.6, t, side * 11);
        drawLightning(ctx, ex, ey, r * 0.7, Math.atan2(ey, ex) - side * 1.1, t, side * 5);
      }
    }
  }

  // Mitocôndria Flamejante / Fúria: flames licking around the body.
  if (m("fogo") > 0 || opts.buff) {
    const lvl = Math.max(m("fogo"), opts.buff ? 3 : 0);
    const n = 5 + lvl * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.sin(t * 2.2 + i) * 0.12;
      const fx = Math.cos(a) * r * 0.98;
      const fy = Math.sin(a) * r * 0.98;
      drawFlame(ctx, fx, fy, r * (0.2 + lvl * 0.035), t, i * 1.7);
    }
  }

  // Cristais de Gelo: ice shards growing from the back.
  if (m("gelo") > 0) {
    const lvl = m("gelo");
    const n = 3 + lvl;
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i - (n - 1) / 2) * 0.42;
      const bx = Math.cos(a) * r * 0.8;
      const by = Math.sin(a) * r * 0.8;
      const len = r * (0.45 + lvl * 0.11) * (1 - Math.abs(i - (n - 1) / 2) * 0.12);
      const tx = Math.cos(a) * (r * 0.8 + len);
      const ty = Math.sin(a) * (r * 0.8 + len);
      const px = -Math.sin(a) * r * 0.14;
      const py = Math.cos(a) * r * 0.14;
      ctx.fillStyle = "rgba(200,242,255,0.92)";
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx + px, by + py);
      ctx.lineTo(tx, ty);
      ctx.lineTo(bx - px, by - py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (lvl >= 5) {
      for (let i = 0; i < 7; i++) {
        const a = t * 1.4 + (i / 7) * Math.PI * 2;
        sparkle(ctx, Math.cos(a) * r * 1.45, Math.sin(a) * r * 1.45 + Math.sin(t * 3 + i) * 4, 5.5, "#dff6ff");
      }
    }
  }

  // Redemoinho: wind swirls orbiting the body.
  if (m("vento") > 0) {
    const lvl = m("vento");
    ctx.strokeStyle = "rgba(220,250,240,0.75)";
    ctx.lineCap = "round";
    for (let i = 0; i < 2 + Math.min(3, lvl); i++) {
      const rr = r * (1.22 + i * 0.17);
      const start = t * (2.6 + lvl * 0.35) + i * 2.1;
      ctx.lineWidth = 3.4 - i * 0.6;
      ctx.beginPath();
      ctx.arc(0, 0, rr, start, start + 1.5);
      ctx.stroke();
      const ex2 = Math.cos(start + 1.5) * rr;
      const ey2 = Math.sin(start + 1.5) * rr;
      ctx.fillStyle = "rgba(220,250,240,0.85)";
      ctx.beginPath();
      ctx.arc(ex2, ey2, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Casca Explosiva: cracked shell segments on the back.
  if (m("casca") > 0) {
    const lvl = m("casca");
    const n = 3 + Math.min(3, lvl);
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i - (n - 1) / 2) * 0.55;
      const px = Math.cos(a) * r * 0.78;
      const py = Math.sin(a) * r * 0.78;
      ctx.fillStyle = i % 2 ? "#e8c88a" : "#d8ae62";
      ctx.strokeStyle = "rgba(120,85,35,0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(px, py, r * (0.34 + lvl * 0.03), r * 0.26, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(120,85,35,0.6)";
      ctx.beginPath();
      ctx.moveTo(px - r * 0.12, py - r * 0.1);
      ctx.lineTo(px + r * 0.04, py + r * 0.02);
      ctx.lineTo(px - r * 0.06, py + r * 0.14);
      ctx.stroke();
    }
  }

  // Acessório das costas atrás de tudo (asas, capa, mochila…).
  if (!ACCESSORIES_RETIRED) for (const id of equippedIds(opts.accessory)) drawAccessoryBehind(ctx, id, r, t);

  // Corpo do personagem: pés e braços musculosos com punho fechado,
  // balançando no ritmo da corrida. Garra/Braço de mutação substituem
  // os braços-base (nada de quatro braços).
  {
    const swing = Math.sin(t * 7.5) * r * 0.16;
    if (m("patas") === 0) {
      for (const side of [-1, 1]) {
        ctx.fillStyle = c.deep;
        ctx.strokeStyle = "#0a1410";
        ctx.lineWidth = Math.max(2.4, r * 0.09);
        ctx.beginPath();
        if (opts.portrait) {
          ctx.ellipse(r * 1.0, side * r * 0.44 + swing * side * 0.4, r * 0.2, r * 0.34, 0, 0, Math.PI * 2);
        } else {
          ctx.ellipse(-r * 0.52 + swing * side, side * r * 0.58, r * 0.34, r * 0.22, side * 0.35, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();
      }
    }
    if (m("garra") === 0 && m("braco") === 0) {
      for (const side of [-1, 1]) {
        const shX = -r * 0.08;
        const shY = side * r * 0.82;
        const fistX = r * 0.34 + swing * side;
        const fistY = side * r * (1.12 + ch.shape.arm * 0.14);
        const midX = (shX + fistX) / 2 - r * 0.1;
        const midY = (shY + fistY) / 2 + side * r * 0.16;
        ctx.strokeStyle = "#0a1410";
        ctx.lineWidth = r * 0.46 * ch.shape.arm;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(shX, shY);
        ctx.quadraticCurveTo(midX, midY, fistX, fistY);
        ctx.stroke();
        ctx.strokeStyle = c.body;
        ctx.lineWidth = r * 0.36 * ch.shape.arm;
        ctx.beginPath();
        ctx.moveTo(shX, shY);
        ctx.quadraticCurveTo(midX, midY, fistX, fistY);
        ctx.stroke();
        // Punho com nós dos dedos.
        const fistR = r * 0.3 * ch.shape.arm;
        ctx.fillStyle = c.body;
        ctx.strokeStyle = "#0a1410";
        ctx.lineWidth = Math.max(2.4, r * 0.09);
        ctx.beginPath();
        ctx.arc(fistX, fistY, fistR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "rgba(10,20,16,0.55)";
        ctx.lineWidth = Math.max(1.8, r * 0.06);
        for (const k of [-0.45, 0, 0.45]) {
          ctx.beginPath();
          ctx.arc(fistX + fistR * 0.45, fistY + k * fistR, fistR * 0.34, -1.2, 1.2);
          ctx.stroke();
        }
        if (ch.shape.spikes) {
          ctx.fillStyle = "#f7ecd2";
          for (const k of [-0.5, 0, 0.5]) {
            ctx.beginPath();
            ctx.moveTo(fistX + fistR * 0.7, fistY + k * fistR - r * 0.07);
            ctx.lineTo(fistX + fistR * 1.7, fistY + k * fistR * 1.5);
            ctx.lineTo(fistX + fistR * 0.7, fistY + k * fistR + r * 0.07);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }
    // Filhotinhos do Murk grudados nas costas.
    for (let i = 0; i < ch.shape.minis; i++) {
      const a = Math.PI + (i - (ch.shape.minis - 1) / 2) * 0.85;
      const mx = Math.cos(a) * r * 1.02;
      const my = Math.sin(a) * r * 1.02 + Math.sin(t * 5 + i * 2) * r * 0.05;
      ctx.fillStyle = c.body;
      ctx.strokeStyle = "#0a1410";
      ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath();
      ctx.arc(mx, my, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(mx + r * 0.1, my - r * 0.08, r * 0.1, 0, Math.PI * 2);
      ctx.arc(mx + r * 0.1, my + r * 0.12, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#12262e";
      ctx.beginPath();
      ctx.arc(mx + r * 0.15, my - r * 0.08, r * 0.05, 0, Math.PI * 2);
      ctx.arc(mx + r * 0.15, my + r * 0.12, r * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Body
  const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.15, 0, 0, r * 1.25);
  grad.addColorStop(0, opts.hurt ? "#ffb3b3" : "#d8fff0");
  grad.addColorStop(0.35, c.body);
  grad.addColorStop(1, c.deep);
  blobPath(ctx, 0, 0, r, t, opts.down ? 0.01 : 0.02, colorIdx * 2.4);
  ctx.fillStyle = grad;
  ctx.fill();
  // Contorno preto grosso do cartoon limpo.
  ctx.strokeStyle = "#0a1410";
  ctx.lineWidth = Math.max(3, r * 0.11);
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 1.6;
  blobPath(ctx, 0, 0, r * 0.94, t, opts.down ? 0.01 : 0.02, colorIdx * 2.4);
  ctx.stroke();
  // Barriga/peito mais claros: volume de personagem, não de bolha.
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.beginPath();
  ctx.ellipse(r * 0.08, 0, r * 0.58, r * 0.66, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(10,20,16,0.28)";
  ctx.lineWidth = Math.max(1.8, r * 0.05);
  ctx.beginPath();
  ctx.ellipse(r * 0.08, 0, r * 0.58, r * 0.66, 0, Math.PI * 0.35, Math.PI * 1.65);
  ctx.stroke();

  // Skin pattern + camaleão color spots
  if (skin.pattern === "stripes") {
    ctx.save();
    blobPath(ctx, 0, 0, r, t, 0.075, colorIdx * 2.4);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.34)";
    for (let i = -2; i <= 2; i++) {
      ctx.save();
      ctx.rotate(0.6);
      ctx.fillRect(i * r * 0.52 - r * 0.13, -r * 1.4, r * 0.26, r * 2.8);
      ctx.restore();
    }
    ctx.restore();
  }
  if (
    skin.pattern === "spots" || skin.pattern === "stars" || skin.pattern === "cracks" ||
    skin.pattern === "bubbles" || skin.pattern === "lightning" || skin.pattern === "petals" ||
    m("camaleao") > 0
  ) {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39 + 0.6;
      const d = r * (0.25 + ((i * 37) % 60) / 100);
      const px = Math.cos(a) * d;
      const py = Math.sin(a) * d;
      if (skin.pattern === "stars") {
        ctx.fillStyle = "rgba(255,255,220,0.95)";
        const tw = 0.6 + Math.abs(Math.sin(t * 3 + i * 2)) * 0.7;
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(tw, tw);
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const aa = (k / 8) * Math.PI * 2;
          const rr = k % 2 ? r * 0.035 : r * 0.09;
          if (k === 0) ctx.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
          else ctx.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (skin.pattern === "bubbles") {
        const br = r * (0.1 + (i % 3) * 0.045);
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py + Math.sin(t * 2.4 + i * 1.7) * 3, br, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.beginPath();
        ctx.arc(px - br * 0.35, py - br * 0.35, br * 0.28, 0, Math.PI * 2);
        ctx.fill();
      } else if (skin.pattern === "lightning") {
        ctx.fillStyle = `rgba(255,255,255,${0.75 + Math.sin(t * 7 + i * 2.3) * 0.25})`;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a);
        const bs = r * 0.16;
        ctx.beginPath();
        ctx.moveTo(bs * 0.5, -bs);
        ctx.lineTo(-bs * 0.45, bs * 0.15);
        ctx.lineTo(bs * 0.05, bs * 0.15);
        ctx.lineTo(-bs * 0.5, bs);
        ctx.lineTo(bs * 0.5, -bs * 0.1);
        ctx.lineTo(0, -bs * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (skin.pattern === "petals") {
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        ctx.save();
        ctx.translate(px, py + Math.sin(t * 1.8 + i * 2.1) * 3);
        ctx.rotate(t * 0.7 + i * 1.3);
        for (let k = 0; k < 5; k++) {
          const pa = (k / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(
            Math.cos(pa) * r * 0.07, Math.sin(pa) * r * 0.07,
            r * 0.075, r * 0.045, pa, 0, Math.PI * 2,
          );
          ctx.fill();
        }
        ctx.fillStyle = "#ff8ab5";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.04, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (skin.pattern === "cracks") {
        ctx.strokeStyle = `rgba(255,214,120,${0.55 + Math.sin(t * 4 + i) * 0.3})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a + 1) * r * 0.22, py + Math.sin(a + 1) * r * 0.22);
        ctx.lineTo(px + Math.cos(a + 2.1) * r * 0.34, py + Math.sin(a + 2.1) * r * 0.34);
        ctx.stroke();
      } else {
        ctx.fillStyle =
          m("camaleao") > 0
            ? `hsla(${(t * 70 + i * 55) % 360} 85% 65% / 0.75)`
            : "rgba(255,255,255,0.4)";
        ctx.beginPath();
        ctx.arc(px, py, r * (0.09 + (i % 3) * 0.035), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Carapaça (shell plates on the back)
  if (m("carapaca") > 0) {
    ctx.fillStyle = "rgba(159,183,168,0.92)";
    ctx.strokeStyle = "rgba(70,95,82,0.9)";
    ctx.lineWidth = 2;
    const plates = 2 + m("carapaca");
    for (let i = 0; i < plates; i++) {
      const a = Math.PI + (i - (plates - 1) / 2) * 0.52;
      const px = Math.cos(a) * r * 0.62;
      const py = Math.sin(a) * r * 0.62;
      ctx.beginPath();
      ctx.ellipse(px, py, r * 0.42, r * 0.3, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Cloroplastos
  if (m("foto") > 0) {
    ctx.fillStyle = "rgba(46,204,113,0.85)";
    for (let i = 0; i < 2 + m("foto") * 2; i++) {
      const a = i * 2.4 + t * 0.4;
      const d = r * (0.35 + (i % 3) * 0.18);
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * d, Math.sin(a) * d, r * 0.17, r * 0.09, a + 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Glândula de toxina sacs
  if (m("veneno") > 0) {
    for (let i = 0; i < 1 + m("veneno"); i++) {
      const a = 2.2 + i * 1.15;
      const px = Math.cos(a) * r * 0.66;
      const py = Math.sin(a) * r * 0.66;
      const pulse = 1 + Math.sin(t * 4 + i * 2) * 0.18;
      ctx.fillStyle = "rgba(126,232,60,0.9)";
      ctx.beginPath();
      ctx.arc(px, py, r * 0.16 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.beginPath();
      ctx.arc(px - r * 0.05, py - r * 0.05, r * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Vacúolo ácido (big bubble)
  if (m("acido") > 0) {
    const px = r * 0.34;
    const py = r * 0.42;
    const pulse = 1 + Math.sin(t * 3.4) * 0.12;
    ctx.fillStyle = "rgba(216,232,60,0.55)";
    ctx.strokeStyle = "rgba(216,232,60,0.95)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, r * (0.2 + m("acido") * 0.03) * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Nucleus (magnético = rings)
  const nx = -r * 0.34 + Math.sin(t * 1.8) * r * 0.05;
  const ny = Math.cos(t * 1.5) * r * 0.06;
  if (m("nucleo") > 0) {
    for (let i = 0; i < 2; i++) {
      const rr = r * (0.42 + i * 0.2) + Math.sin(t * 3 - i) * 2;
      ctx.strokeStyle = `rgba(255,138,216,${0.75 - i * 0.3})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(nx, ny, rr, rr * 0.42, t * 1.6 + i * 1.1, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const nucGrad = ctx.createRadialGradient(nx - r * 0.08, ny - r * 0.08, 2, nx, ny, r * 0.34);
  nucGrad.addColorStop(0, m("nucleo") > 0 ? "#ffd3f2" : "#b8ffe6");
  nucGrad.addColorStop(1, m("nucleo") > 0 ? "#c94da0" : c.nucleus);
  ctx.fillStyle = nucGrad;
  blobPath(ctx, nx, ny, r * 0.21, t * 0.8, 0.09, 1.3);
  ctx.fill();

  // Boca voraz
  if (m("boca") > 0) {
    const open = 0.35 + Math.abs(Math.sin(t * 4.6)) * (0.3 + m("boca") * 0.08);
    ctx.fillStyle = "#5c1220";
    ctx.beginPath();
    ctx.moveTo(r * 0.45, 0);
    ctx.arc(r * 0.45, 0, r * (0.52 + m("boca") * 0.05), -open, open);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    const teeth = 3 + m("boca");
    for (let i = 0; i < teeth; i++) {
      const a = -open + (2 * open * (i + 0.5)) / teeth;
      const tx = r * 0.45 + Math.cos(a) * r * 0.5;
      const ty = Math.sin(a) * r * 0.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - Math.cos(a) * r * 0.16, ty - Math.sin(a) * r * 0.16);
      ctx.lineTo(tx + Math.cos(a + 0.5) * r * 0.08, ty + Math.sin(a + 0.5) * r * 0.08);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Chifre de rinoceronte: one horn, a second smaller one from level 3,
  // flames on the tip at max.
  if (m("chifre") > 0) {
    const lvl = m("chifre");
    const horns = lvl >= 3 ? [1, 0.55] : [1];
    horns.forEach((scale, hi) => {
      const len = r * (0.75 + lvl * 0.17) * scale;
      const bx = r * (0.78 - hi * 0.34);
      const by = hi === 0 ? 0 : -r * 0.42;
      ctx.fillStyle = "#f7ecd2";
      ctx.strokeStyle = "rgba(160,130,80,0.8)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx, by - r * 0.3 * scale);
      ctx.quadraticCurveTo(bx + len * 0.75, by - r * 0.16 * scale, bx + len, by);
      ctx.quadraticCurveTo(bx + len * 0.75, by + r * 0.16 * scale, bx, by + r * 0.3 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(160,130,80,0.55)";
      for (let i = 1; i <= 3; i++) {
        const f = i / 4;
        ctx.beginPath();
        ctx.moveTo(bx + len * f, by - r * 0.3 * scale * (1 - f));
        ctx.lineTo(bx + len * f, by + r * 0.3 * scale * (1 - f));
        ctx.stroke();
      }
      if (lvl >= 5 && hi === 0) drawFlame(ctx, bx + len, by + r * 0.1, r * 0.24, t, 4);
    });
  }

  // Presas vampíricas (fangs at the front)
  if (m("presas") > 0) {
    const fangLen = r * (0.34 + m("presas") * 0.07);
    for (const side of [-1, 1]) {
      const bx = r * 0.86;
      const by = side * r * 0.3;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "rgba(180,60,80,0.6)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx, by - side * r * 0.1);
      ctx.lineTo(bx + fangLen, by + side * r * 0.05);
      ctx.lineTo(bx + r * 0.05, by + side * r * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // blood drop on the tip
      ctx.fillStyle = "#ff2d55";
      ctx.beginPath();
      ctx.arc(bx + fangLen * 0.92, by + side * r * 0.05, r * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Active-ability organs: cura crosses, gosma sac, rugido throat
  if (m("cura") > 0) {
    ctx.fillStyle = "rgba(60,232,138,0.95)";
    for (let i = 0; i < 2; i++) {
      const px = -r * 0.42 + i * r * 0.3;
      const py = -r * 0.52;
      const s2 = r * 0.09 * (1 + Math.sin(t * 4 + i) * 0.15);
      ctx.fillRect(px - s2 * 0.4, py - s2, s2 * 0.8, s2 * 2);
      ctx.fillRect(px - s2, py - s2 * 0.4, s2 * 2, s2 * 0.8);
    }
  }
  if (m("gosma") > 0) {
    const px = -r * 0.55;
    const py = r * 0.55;
    const pulse = 1 + Math.sin(t * 3.8) * 0.16;
    ctx.fillStyle = "rgba(126,232,60,0.85)";
    ctx.beginPath();
    ctx.arc(px, py, r * (0.2 + m("gosma") * 0.035) * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.arc(px - r * 0.06, py - r * 0.06, r * 0.055, 0, Math.PI * 2);
    ctx.fill();
  }
  if (m("onda") > 0) {
    const px = r * 0.3;
    const py = r * 0.62;
    const pulse = 1 + Math.sin(t * 5.2) * 0.2;
    ctx.fillStyle = "rgba(56,200,255,0.8)";
    ctx.beginPath();
    ctx.ellipse(px, py, r * 0.24 * pulse, r * 0.16 * pulse, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(220,248,255,0.8)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(px, py, r * 0.3 * pulse, -0.6, 1.1);
    ctx.stroke();
  }

  // Flor da Vida: a blooming flower on top, petals opening with level.
  if (m("flor") > 0) {
    const lvl = m("flor");
    const fx = -r * 0.18;
    const fy = -r * 0.92;
    ctx.strokeStyle = "#2e9e5b";
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(fx, fy + r * 0.3);
    ctx.quadraticCurveTo(fx + Math.sin(t * 2.4) * 4, fy + r * 0.12, fx, fy);
    ctx.stroke();
    ctx.fillStyle = "#3ce88a";
    ctx.beginPath();
    ctx.ellipse(fx + r * 0.16, fy + r * 0.18, r * 0.17, r * 0.08, -0.6, 0, Math.PI * 2);
    ctx.fill();
    const petalColors = ["#ff8ad8", "#ffb3e6", "#ff6bc4", "#ffc8ee", "#ff4db0"];
    const petals = 5 + Math.min(3, lvl);
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2 + t * 0.5;
      const d = r * (0.17 + lvl * 0.022);
      ctx.fillStyle = petalColors[i % petalColors.length]!;
      ctx.beginPath();
      ctx.ellipse(
        fx + Math.cos(a) * d, fy + Math.sin(a) * d,
        r * (0.16 + lvl * 0.02), r * 0.1, a, 0, Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.fillStyle = "#ffe14d";
    ctx.beginPath();
    ctx.arc(fx, fy, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }

  // Olho Laser: red crystal lens at the front-top.
  if (m("laser") > 0) {
    const lvl = m("laser");
    const lx = r * 0.52;
    const ly = -r * 0.52;
    const pulse = 1 + Math.sin(t * 6) * 0.14;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(Math.PI / 4);
    const s = r * (0.2 + lvl * 0.03) * pulse;
    const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, s * 1.4);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.4, "#ff8aa8");
    grad.addColorStop(1, "#c21847");
    ctx.fillStyle = grad;
    ctx.shadowColor = "#ff4d6d";
    ctx.shadowBlur = sb(14);
    ctx.beginPath();
    ctx.rect(-s / 1.4, -s / 1.4, s * 1.42, s * 1.42);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = c.deep;
    ctx.lineWidth = r * 0.1;
    ctx.beginPath();
    ctx.moveTo(r * 0.3, -r * 0.3);
    ctx.lineTo(lx, ly);
    ctx.stroke();
  }

  // Membrana Espelho: a shining reflective sheen sweeping the body.
  if (m("espelho") > 0) {
    const lvl = m("espelho");
    const sweep = ((t * 0.55) % 2.4) - 1.2;
    ctx.save();
    blobPath(ctx, 0, 0, r * 0.98, t, 0.075, colorIdx * 2.4);
    ctx.clip();
    const grad = ctx.createLinearGradient(sweep * r - r * 0.5, -r, sweep * r + r * 0.5, r);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.5, `rgba(230,250,255,${0.28 + lvl * 0.07})`);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(-r * 1.3, -r * 1.3, r * 2.6, r * 2.6);
    ctx.restore();
    sparkle(ctx, r * 0.45, -r * 0.55, 6 + lvl, "#ffffff");
  }

  // Núcleo da Sorte: golden stars twinkling around.
  if (m("sorte") > 0) {
    const lvl = m("sorte");
    for (let i = 0; i < 2 + lvl; i++) {
      const a = t * 1.9 + (i / (2 + lvl)) * Math.PI * 2;
      const d = r * (1.28 + Math.sin(t * 3 + i * 2) * 0.1);
      sparkle(ctx, Math.cos(a) * d, Math.sin(a) * d, 5.5 + lvl * 0.8, "#ffc24d");
    }
  }

  // Adrenalina: pulsing red veins.
  if (m("adrenalina") > 0) {
    const lvl = m("adrenalina");
    ctx.strokeStyle = `rgba(255,60,60,${0.45 + Math.sin(t * 7) * 0.3})`;
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    for (let i = 0; i < 2 + lvl; i++) {
      const a = i * 2.5 + 0.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.18, Math.sin(a) * r * 0.18);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.5) * r * 0.55, Math.sin(a + 0.5) * r * 0.55,
        Math.cos(a + 0.25) * r * 0.88, Math.sin(a + 0.25) * r * 0.88,
      );
      ctx.stroke();
    }
  }

  // Bolhas Explosivas: little bubbles forming around the body.
  if (m("bolha") > 0) {
    const lvl = m("bolha");
    for (let i = 0; i < 2 + lvl; i++) {
      const a = t * 1.6 + (i / (2 + lvl)) * Math.PI * 2;
      const d = r * (1.18 + Math.sin(t * 3.2 + i * 1.8) * 0.12);
      const bx = Math.cos(a) * d;
      const by = Math.sin(a) * d;
      const br = r * (0.13 + (i % 3) * 0.035);
      ctx.fillStyle = "rgba(160,225,255,0.35)";
      ctx.strokeStyle = "rgba(220,248,255,0.9)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.arc(bx - br * 0.35, by - br * 0.35, br * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Ovos Explosivos: an egg sac ready to drop.
  if (m("mina") > 0) {
    const lvl = m("mina");
    const px = -r * 0.72;
    const py = r * 0.62;
    const pulse = 1 + Math.sin(t * 4.4) * 0.1;
    ctx.fillStyle = "#fff0f6";
    ctx.strokeStyle = "#ff8ab8";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(px, py, r * (0.24 + lvl * 0.03) * pulse, r * (0.3 + lvl * 0.035) * pulse, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ff8ab8";
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(px + (i - 1) * r * 0.11, py + ((i % 2) - 0.5) * r * 0.16, r * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Espinho Bumerangue: a curved blade riding on the back.
  if (m("bumerangue") > 0) {
    const lvl = m("bumerangue");
    ctx.save();
    ctx.translate(-r * 0.3, -r * 0.78);
    ctx.rotate(Math.sin(t * 2.6) * 0.35 - 0.5);
    ctx.fillStyle = "#f2d38a";
    ctx.strokeStyle = "rgba(150,110,40,0.85)";
    ctx.lineWidth = 2;
    const len = r * (0.55 + lvl * 0.09);
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -len * 0.62, len, 0);
    ctx.quadraticCurveTo(0, -len * 0.2, -len, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Língua de Camaleão: flicks out now and then.
  if (m("lingua") > 0) {
    const flick = Math.max(0, Math.sin(t * 2.1)) ** 6;
    if (flick > 0.04) {
      const len = r * (0.7 + flick * (1.5 + m("lingua") * 0.22));
      ctx.strokeStyle = "#ff7ac2";
      ctx.lineWidth = r * 0.13;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(r * 0.82, r * 0.12);
      ctx.quadraticCurveTo(r * 0.82 + len * 0.55, r * 0.12 - len * 0.14, r * 0.82 + len, r * 0.12);
      ctx.stroke();
      ctx.fillStyle = "#ff4da6";
      ctx.beginPath();
      ctx.arc(r * 0.82 + len, r * 0.12, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Cílios elétricos
  if (m("eletrico") > 0) {
    ctx.strokeStyle = "rgba(255,225,77,0.9)";
    ctx.lineWidth = 2;
    const n = 8 + m("eletrico") * 3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + t * 0.7;
      const bx = Math.cos(a) * r * 0.98;
      const by = Math.sin(a) * r * 0.98;
      const flick = Math.sin(t * 17 + i * 3.7) * 0.14;
      const ex2 = Math.cos(a + flick) * r * (1.18 + m("eletrico") * 0.04);
      const ey2 = Math.sin(a + flick) * r * (1.18 + m("eletrico") * 0.04);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo((bx + ex2) / 2 + Math.sin(t * 23 + i) * 3, (by + ey2) / 2 + Math.cos(t * 19 + i) * 3);
      ctx.lineTo(ex2, ey2);
      ctx.stroke();
    }
  }

  // Olho(s) em haste
  if (m("olho") > 0) {
    const eyes = m("olho") >= 5 ? 5 : m("olho") >= 4 ? 4 : Math.min(3, m("olho"));
    for (let i = 0; i < eyes; i++) {
      const baseA = 0.5 + (i - (eyes - 1) / 2) * 0.55;
      const bx = Math.cos(baseA) * r * 0.7;
      const by = Math.sin(baseA) * r * 0.7;
      const sway = Math.sin(t * 3 + i * 1.7) * 0.16;
      const ex2 = Math.cos(baseA + sway) * r * 1.28;
      const ey2 = Math.sin(baseA + sway) * r * 1.28;
      ctx.strokeStyle = c.deep;
      ctx.lineWidth = r * 0.14;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(ex2, ey2);
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex2, ey2, r * 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#241133";
      ctx.beginPath();
      ctx.arc(ex2 + r * 0.07, ey2, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex2 + r * 0.1, ey2 - r * 0.04, r * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Cara do personagem: olhos semicerrados sob sobrancelha pesada,
    // boca decidida com presa — personalidade de quem veio absorver.
    for (const side of [-1, 1]) {
      const ex2 = r * 0.44;
      const ey2 = side * r * 0.34;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#0a1410";
      ctx.lineWidth = Math.max(2, r * 0.07);
      ctx.beginPath();
      ctx.ellipse(ex2, ey2, r * 0.2, r * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#12262e";
      ctx.beginPath();
      ctx.arc(ex2 + r * 0.07, ey2 - side * r * 0.03, r * (opts.down ? 0.05 : 0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(ex2 + r * 0.1, ey2 - side * r * 0.06, r * 0.035, 0, Math.PI * 2);
      ctx.fill();
      // Pálpebra pesada + sobrancelha brava (grossura por personagem).
      ctx.strokeStyle = "#0a1410";
      ctx.lineWidth = r * 0.11 * ch.shape.brow;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(r * 0.08, side * r * 0.68);
      ctx.lineTo(r * 0.5, side * r * 0.38);
      ctx.stroke();
    }
  }
  // Boca do personagem (a Boca Voraz de mutação assume quando existe).
  if (m("boca") === 0) {
    ctx.strokeStyle = "#0a1410";
    ctx.lineWidth = Math.max(2.4, r * 0.09);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(r * 0.78, -r * 0.32);
    ctx.quadraticCurveTo(r * 0.9, 0, r * 0.78, r * 0.32);
    ctx.stroke();
    if (ch.shape.fangs > 0 && m("presas") === 0) {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#0a1410";
      ctx.lineWidth = Math.max(1.6, r * 0.05);
      const fangSides = ch.shape.fangs >= 2 ? [-1, 1] : [1];
      for (const side of fangSides) {
        ctx.beginPath();
        ctx.moveTo(r * 0.8, side * r * 0.2);
        ctx.lineTo(r * 1.02, side * r * 0.3);
        ctx.lineTo(r * 0.82, side * r * 0.36);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }
  // Traços próprios: orelhas do Noctis, espinhos do Vex, broto do
  // Gronk/Murk/Noctis e fragmento flutuante da Astra.
  if (ch.shape.ears) {
    for (const side of [-1, 1]) {
      ctx.fillStyle = c.body;
      ctx.strokeStyle = "#0a1410";
      ctx.lineWidth = Math.max(2.2, r * 0.08);
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, side * r * 0.78);
      ctx.lineTo(-r * 0.95, side * r * 1.35);
      ctx.lineTo(r * 0.05, side * r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,138,181,0.8)";
      ctx.beginPath();
      ctx.moveTo(-r * 0.28, side * r * 0.85);
      ctx.lineTo(-r * 0.72, side * r * 1.18);
      ctx.lineTo(-r * 0.02, side * r * 0.94);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (ch.shape.spikes) {
    ctx.fillStyle = c.deep;
    ctx.strokeStyle = "#0a1410";
    ctx.lineWidth = Math.max(2, r * 0.07);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + (i - 2) * 0.5;
      const bx = Math.cos(a) * r * 0.92;
      const by = Math.sin(a) * r * 0.92;
      const tx = Math.cos(a) * r * 1.42;
      const ty = Math.sin(a) * r * 1.42;
      const px = -Math.sin(a) * r * 0.16;
      const py = Math.cos(a) * r * 0.16;
      ctx.beginPath();
      ctx.moveTo(bx + px, by + py);
      ctx.lineTo(tx, ty);
      ctx.lineTo(bx - px, by - py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  if (ch.shape.tuft) {
    ctx.strokeStyle = "#0a1410";
    ctx.lineWidth = r * 0.16;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, 0);
    ctx.quadraticCurveTo(-r * 0.95, -r * 0.1, -r * 1.05, r * 0.28 + Math.sin(t * 5) * r * 0.06);
    ctx.stroke();
    ctx.strokeStyle = c.body;
    ctx.lineWidth = r * 0.1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, 0);
    ctx.quadraticCurveTo(-r * 0.95, -r * 0.1, -r * 1.05, r * 0.28 + Math.sin(t * 5) * r * 0.06);
    ctx.stroke();
  }
  if (ch.shape.shard) {
    const bob = Math.sin(t * 3.2) * r * 0.08;
    ctx.save();
    ctx.translate(-r * 0.72, bob);
    ctx.rotate(t * 1.4);
    ctx.fillStyle = "rgba(199,146,255,0.95)";
    ctx.strokeStyle = "#0a1410";
    ctx.lineWidth = Math.max(2, r * 0.07);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.34);
    ctx.lineTo(r * 0.18, 0);
    ctx.lineTo(0, r * 0.34);
    ctx.lineTo(-r * 0.18, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Acessórios da frente nos três encaixes: costas (espada/esfera),
  // rosto (óculos/máscara) e por cima a cabeça (chapéu/coroa).
  if (!ACCESSORIES_RETIRED) for (const id of equippedIds(opts.accessory).reverse()) drawAccessoryFront(ctx, id, r, t);

  // Mythic skin flames/arcs/shards over the body.
  if (skin.mythic) drawMythicFx(ctx, r, t, skin.mythic, "front");

  // Bolha protetora: faint ring when owned, bright bubble while active
  if (m("escudo") > 0 || opts.shield) {
    const active = Boolean(opts.shield);
    ctx.strokeStyle = active ? "rgba(220,190,255,0.95)" : "rgba(199,146,255,0.35)";
    ctx.lineWidth = active ? 4 : 2;
    ctx.setLineDash(active ? [] : [7, 9]);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.32 + Math.sin(t * 4) * 0.04), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (active) {
      ctx.fillStyle = "rgba(199,146,255,0.14)";
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.2, Math.PI * 1.05, Math.PI * 1.5);
      ctx.stroke();
    }
  }

  ctx.restore();

  // Fissão clones orbit in world space (unrotated).
  if (m("divisao") > 0 && !opts.down) {
    const clones = m("divisao");
    for (let i = 0; i < clones; i++) {
      const a = t * 2.2 + (i / clones) * Math.PI * 2;
      const cx = x + Math.cos(a) * (r + 34);
      const cy = y + Math.sin(a) * (r + 34);
      ctx.save();
      const g = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, 18);
      g.addColorStop(0, "#d8fff0");
      g.addColorStop(1, c.deep);
      blobPath(ctx, cx, cy, 15, t * 1.3, 0.1, i * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = "#12262e";
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a + Math.PI / 2) * 4, cy + Math.sin(a + Math.PI / 2) * 4, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  if (!opts.down) {
    // Amebinhas Orbitais: crystal satellites on a fast wide orbit,
    // with a faint orbit ring so the danger zone reads clearly.
    if (m("orbita") > 0) {
      const lvl = m("orbita");
      const n = 1 + lvl;
      const orbitR = r + 52 + lvl * 7;
      ctx.save();
      ctx.strokeStyle = "rgba(107,232,255,0.28)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 10]);
      ctx.beginPath();
      ctx.arc(x, y, orbitR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < n; i++) {
        const a = t * 3.1 + (i / n) * Math.PI * 2;
        const cx = x + Math.cos(a) * orbitR;
        const cy = y + Math.sin(a) * orbitR;
        // motion trail
        for (let k = 1; k <= 3; k++) {
          const ta = a - k * 0.14;
          ctx.fillStyle = `rgba(107,232,255,${0.22 - k * 0.06})`;
          ctx.beginPath();
          ctx.arc(x + Math.cos(ta) * orbitR, y + Math.sin(ta) * orbitR, 13 - k * 3, 0, Math.PI * 2);
          ctx.fill();
        }
        const g = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, 19);
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.45, "#6be8ff");
        g.addColorStop(1, c.deep);
        blobPath(ctx, cx, cy, 16, t * 1.6, 0.1, i * 2.3);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = "#0a2a3a";
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a + Math.PI / 2) * 4.5, cy + Math.sin(a + Math.PI / 2) * 4.5, 2.8, 0, Math.PI * 2);
        ctx.fill();
        if (lvl >= 4) sparkle(ctx, cx, cy - 18, 5, "#dff6ff");
      }
      ctx.restore();
    }

    // Nuvem de Tempestade: a grumpy little cloud hovering overhead.
    if (m("nuvem") > 0) {
      const lvl = m("nuvem");
      const cx = x + Math.sin(t * 1.7 + colorIdx * 2) * 26;
      const cy = y - r - 44 + Math.sin(t * 2.6) * 4;
      ctx.save();
      const cloudGrad = ctx.createRadialGradient(cx, cy - 8, 4, cx, cy, 42);
      cloudGrad.addColorStop(0, "#f4f8ff");
      cloudGrad.addColorStop(0.6, "#a8b8d8");
      cloudGrad.addColorStop(1, "#5c6c96");
      ctx.fillStyle = cloudGrad;
      for (const [ox, oy, orad] of [[-24, 4, 17], [0, -7, 23], [24, 4, 17], [-10, 8, 16], [12, 8, 16]] as const) {
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, orad * (0.85 + lvl * 0.06), 0, Math.PI * 2);
        ctx.fill();
      }
      // grumpy face
      ctx.fillStyle = "#2b3550";
      ctx.beginPath();
      ctx.arc(cx - 8, cy - 2, 2.6, 0, Math.PI * 2);
      ctx.arc(cx + 8, cy - 2, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#2b3550";
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx - 13, cy - 9);
      ctx.lineTo(cx - 4, cy - 5);
      ctx.moveTo(cx + 13, cy - 9);
      ctx.lineTo(cx + 4, cy - 5);
      ctx.stroke();
      // rain + occasional spark
      ctx.strokeStyle = "rgba(140,200,255,0.75)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const rx = cx - 22 + i * 14 + Math.sin(t * 9 + i * 2) * 2;
        const ry = cy + 20 + ((t * 90 + i * 17) % 18);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 3, ry + 8);
        ctx.stroke();
      }
      if (Math.sin(t * 5.3) > 0.72) {
        drawLightning(ctx, cx, cy + 16, 30, Math.PI / 2 + Math.sin(t * 17) * 0.3, t, 3);
      }
      ctx.restore();
    }

    // Chuva de Meteoros: a smaller rain cloud trailing behind.
    if (m("chuva") > 0 && m("nuvem") === 0) {
      const cx = x - Math.cos(facing) * (r + 26) + Math.sin(t * 1.9) * 12;
      const cy = y - r - 34 + Math.sin(t * 2.3) * 4;
      ctx.save();
      ctx.fillStyle = "rgba(200,215,240,0.92)";
      for (const [ox, oy, orad] of [[-16, 3, 13], [0, -5, 17], [16, 3, 13]] as const) {
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, orad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(140,200,255,0.8)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const rx = cx - 14 + i * 14;
        const ry = cy + 15 + ((t * 80 + i * 13) % 15);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2, ry + 7);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Butterflies for the flower / photosynthesis builds.
    const butterflyCount =
      (m("flor") > 0 ? 1 + Math.min(3, m("flor")) : 0) +
      (m("foto") >= 5 ? 2 : 0);
    if (butterflyCount > 0) {
      const colors = ["#ff8ad8", "#8ad8ff", "#ffc24d", "#c792ff", "#3ce88a"];
      for (let i = 0; i < butterflyCount; i++) {
        const a = t * (0.9 + i * 0.17) + i * 2.2;
        const d = r + 30 + Math.sin(t * 1.7 + i * 2) * 14;
        const bx = x + Math.cos(a) * d;
        const by = y + Math.sin(a) * d * 0.72 - r * 0.35 + Math.sin(t * 3.4 + i * 3) * 6;
        drawButterfly(ctx, bx, by, t + i, colors[i % colors.length]!, 0.95);
      }
    }

    // ---- max-level auras: every maxed power celebrates on the body ----
    const maxed = Object.entries(muts).filter(([id, lvl]) => {
      const def = MAX_BY_ID.get(id);
      return def !== undefined && lvl >= def.max;
    });
    maxed.forEach(([id], mi) => {
      const def = MAX_BY_ID.get(id)!;
      const phase = (mi / Math.max(1, maxed.length)) * Math.PI * 2;
      // Orbiting sparkles in the power's color.
      for (let i = 0; i < 3; i++) {
        const a = t * 2.3 + phase + (i / 3) * Math.PI * 2;
        const d = r * 1.52;
        sparkle(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, 5.5, def.color);
      }
      if (id === "eletrico" || id === "nuvem") {
        drawLightning(ctx, x, y - r, r * 0.9, -Math.PI / 2 + Math.sin(t * 6 + mi) * 0.7, t, mi * 3 + 1);
      }
      if (id === "fogo" || id === "furia" || id === "explosao") {
        drawFlame(ctx, x - r * 0.7, y + r * 0.55, r * 0.3, t, mi * 2);
        drawFlame(ctx, x + r * 0.7, y + r * 0.55, r * 0.3, t, mi * 2 + 1);
      }
      if (id === "vento" || id === "asas" || id === "salto") {
        ctx.save();
        ctx.strokeStyle = "rgba(220,250,240,0.8)";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        const start = t * 4.4 + phase;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.68, start, start + 1.25);
        ctx.stroke();
        ctx.restore();
      }
      if (id === "foto" || id === "flor" || id === "cura") {
        // Falling petals / leaves.
        for (let i = 0; i < 3; i++) {
          const fx = x + Math.sin(t * 1.3 + i * 2.4 + mi) * r * 1.25;
          const fy = y - r * 1.5 + ((t * 34 + i * 37 + mi * 19) % (r * 2.6));
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(t * 2.4 + i);
          ctx.fillStyle = id === "flor" ? "rgba(255,138,216,0.9)" : "rgba(120,240,160,0.9)";
          ctx.beginPath();
          ctx.ellipse(0, 0, 6, 3.4, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      if (id === "gosma" || id === "escudo" || id === "bolha" || id === "vortice") {
        for (let i = 0; i < 3; i++) {
          const a = t * 1.8 + phase + i * 2.1;
          const d = r * 1.45;
          ctx.save();
          ctx.strokeStyle = def.color;
          ctx.globalAlpha = 0.75;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d - 6, 6.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (id === "gelo" || id === "zero") {
        for (let i = 0; i < 4; i++) {
          const fx = x + Math.sin(t * 1.1 + i * 1.9 + mi) * r * 1.35;
          const fy = y - r * 1.6 + ((t * 26 + i * 29 + mi * 13) % (r * 2.8));
          sparkle(ctx, fx, fy, 5, "#dff6ff");
        }
      }
    });
  }
}

const ENEMY_STYLE: Record<Enemy["kind"], { body: string; deep: string }> = {
  bacteria: { body: "#ff8a5c", deep: "#b84a1e" },
  virus: { body: "#ff4d8d", deep: "#a8134f" },
  paramecio: { body: "#c792ff", deep: "#6d3bb8" },
  fungo: { body: "#a8c686", deep: "#5c7a3c" },
  nk: { body: "#ff5c5c", deep: "#9e1f1f" },
  esporo: { body: "#d8e8a0", deep: "#8a9a4a" },
  boss: { body: "#ff4d8d", deep: "#7a0f3a" },
  caracol: { body: "#d8b48a", deep: "#8a6535" },
  aguaviva: { body: "#8ad8ff", deep: "#2a7ab8" },
  sanguessuga: { body: "#c94d6d", deep: "#7a1f3a" },
  hidra: { body: "#3ce8c8", deep: "#0d7a68" },
  artilheiro: { body: "#ffb84d", deep: "#a86a14" },
  protetor: { body: "#ffe14d", deep: "#b8960d" },
  fantasma: { body: "#dff6ff", deep: "#7ab8cc" },
  rotifero: { body: "#ff8ad8", deep: "#a83a7c" },
  bacteriofago: { body: "#b8e83c", deep: "#5c7a14" },
  ourico: { body: "#b8c8d8", deep: "#5c7a94" },
  lampreia: { body: "#38c8ff", deep: "#1466a8" },
  medusa: { body: "#a86bff", deep: "#4d1f9e" },
  escaravelho: { body: "#3ce88a", deep: "#0d6e42" },
  salamandra: { body: "#ff7a3c", deep: "#8c2f08" },
  espectro: { body: "#c8b8ff", deep: "#5c4a9e" },
  kraken: { body: "#ff4d6d", deep: "#7a1030" },
  serafim: { body: "#fff3d6", deep: "#c49a3c" },
  incubadora: { body: "#e8a8ff", deep: "#8c3cb8" },
  fujao: { body: "#7ae0ff", deep: "#1e7aa8" },
  pavio: { body: "#4a3a3a", deep: "#241a1a" },
};

const BOSS_STYLE = [
  { body: "#a855f7", deep: "#3b0764", light: "#e9d5ff" },
  { body: "#2f9be8", deep: "#0b3a5c", light: "#bae6fd" },
  { body: "#a8e83c", deep: "#3c5c14", light: "#e4ffb3" },
  { body: "#ff3c3c", deep: "#4d0505", light: "#ffb3a8" },
];

// Acessório característico de cada espécie/chefão (personalidade +
// leitura visual rápida no meio da horda). Desenhado por cima do corpo,
// sempre no topo, com contorno preto grosso do cartoon limpo.
function drawSpeciesAccessory(
  ctx: CanvasRenderingContext2D,
  kind: Enemy["kind"],
  gen: number,
  r: number,
  t: number,
) {
  const ink = "#0a0f12";
  const top = -r * 0.86;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const band = (color: string, y = top, h = r * 0.34) => {
    ctx.fillStyle = color;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(2, r * 0.09);
    ctx.beginPath();
    ctx.roundRect(-r * 0.72, y - h / 2, r * 1.44, h, h * 0.45);
    ctx.fill();
    ctx.stroke();
  };
  const dome = (color: string, w = 0.78, h = 0.62) => {
    ctx.fillStyle = color;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(2, r * 0.09);
    ctx.beginPath();
    ctx.ellipse(0, top + r * 0.08, r * w, r * h, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  const brim = (color: string, w = 1.02) => {
    ctx.fillStyle = color;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(2, r * 0.09);
    ctx.beginPath();
    ctx.ellipse(0, top + r * 0.1, r * w, r * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  const shades = (y = -r * 0.18) => {
    ctx.fillStyle = "#101418";
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(2, r * 0.08);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.roundRect(side * r * 0.62 - r * 0.3, y - r * 0.2, r * 0.6, r * 0.4, r * 0.12);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = Math.max(1.6, r * 0.07);
      ctx.beginPath();
      ctx.moveTo(side * r * 0.62 - r * 0.16, y + r * 0.1);
      ctx.lineTo(side * r * 0.62 + r * 0.08, y - r * 0.12);
      ctx.stroke();
      ctx.strokeStyle = ink;
    }
    ctx.lineWidth = Math.max(2, r * 0.09);
    ctx.beginPath();
    ctx.moveTo(-r * 0.32, y - r * 0.08);
    ctx.lineTo(r * 0.32, y - r * 0.08);
    ctx.stroke();
  };
  const crown = (color: string, points = 3, crack = false) => {
    const w = r * 1.15;
    const y = top + r * 0.16;
    const h = r * 0.52;
    ctx.fillStyle = color;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(2, r * 0.09);
    ctx.beginPath();
    ctx.moveTo(-w / 2, y);
    for (let i = 0; i < points; i++) {
      const x0 = -w / 2 + (w / points) * i;
      ctx.lineTo(x0 + w / points / 2, y - h);
      ctx.lineTo(x0 + w / points, y - h * 0.35);
    }
    ctx.lineTo(w / 2, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (crack) {
      ctx.strokeStyle = "#ff5c3c";
      ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath();
      ctx.moveTo(r * 0.08, y - h * 0.85);
      ctx.lineTo(-r * 0.05, y - h * 0.45);
      ctx.lineTo(r * 0.14, y - h * 0.2);
      ctx.stroke();
    }
  };
  const star = (x: number, y: number, s: number, color: string) => {
    ctx.fillStyle = color;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.6, r * 0.06);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      const d = i % 2 === 0 ? s : s * 0.45;
      const px = x + Math.cos(a) * d;
      const py = y + Math.sin(a) * d;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  if (kind === "boss") {
    if (gen === 0) {
      // Macrófago, o Mafioso: fedora, terno risca de giz, corrente.
      ctx.fillStyle = "#241a30";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * r * 0.18, r * 0.34);
        ctx.lineTo(side * r * 0.95, r * 0.95);
        ctx.lineTo(side * r * 0.4, r * 1.02);
        ctx.lineTo(0, r * 0.55);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = Math.max(1.6, r * 0.045);
      for (const fx of [-0.7, -0.45, 0.45, 0.7]) {
        ctx.beginPath();
        ctx.moveTo(fx * r, r * 0.55);
        ctx.lineTo(fx * r * 1.15, r * 0.98);
        ctx.stroke();
      }
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(-r * 0.16, r * 0.36);
      ctx.lineTo(r * 0.16, r * 0.36);
      ctx.lineTo(0, r * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#7a1f9e";
      ctx.beginPath();
      ctx.moveTo(0, r * 0.42);
      ctx.lineTo(r * 0.09, r * 0.72);
      ctx.lineTo(-r * 0.09, r * 0.72);
      ctx.closePath();
      ctx.fill();
      // Corrente dourada com medalhão.
      ctx.strokeStyle = "#ffc24d";
      ctx.lineWidth = Math.max(3.4, r * 0.13);
      ctx.beginPath();
      ctx.arc(0, r * 0.02, r * 0.66, Math.PI * 0.16, Math.PI * 0.84);
      ctx.stroke();
      ctx.fillStyle = "#ffc24d";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.07);
      ctx.beginPath();
      ctx.arc(0, r * 0.72, r * 0.19, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Fedora roxo com pena dourada.
      brim("#2b2135", 1.12);
      dome("#3d2f4d", 0.8, 0.66);
      band("#a855f7", top + r * 0.02, r * 0.2);
      ctx.fillStyle = "#ffc24d";
      ctx.beginPath();
      ctx.ellipse(r * 0.62, top - r * 0.42, r * 0.3, r * 0.11, -0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (gen === 1) {
      // Leviatã, o Pirata: chapéu de pirata, tapa-olho e gancho.
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(3, r * 0.11);
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, -r * 0.5);
      ctx.lineTo(r * 0.55, r * 0.05);
      ctx.stroke();
      ctx.fillStyle = "#101418";
      ctx.beginPath();
      ctx.arc(r * 0.42, -r * 0.12, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Gancho na lateral.
      ctx.strokeStyle = "#d8e2ec";
      ctx.lineWidth = Math.max(3.4, r * 0.13);
      ctx.beginPath();
      ctx.arc(-r * 1.12, r * 0.42, r * 0.34, Math.PI * 0.9, Math.PI * 2.25);
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.06);
      ctx.beginPath();
      ctx.arc(-r * 1.12, r * 0.42, r * 0.34, Math.PI * 0.9, Math.PI * 2.25);
      ctx.stroke();
      // Chapéu de pirata com caveira.
      ctx.fillStyle = "#171a20";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      ctx.beginPath();
      ctx.ellipse(0, top + r * 0.12, r * 1.14, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      dome("#23262e", 0.86, 0.72);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, top - r * 0.3, r * 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(-r * 0.08, top - r * 0.33, r * 0.055, 0, Math.PI * 2);
      ctx.arc(r * 0.08, top - r * 0.33, r * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(-r * 0.24, top - r * 0.02);
      ctx.lineTo(r * 0.24, top - r * 0.2);
      ctx.moveTo(r * 0.24, top - r * 0.02);
      ctx.lineTo(-r * 0.24, top - r * 0.2);
      ctx.stroke();
      // Brinco dourado.
      ctx.strokeStyle = "#ffc24d";
      ctx.lineWidth = Math.max(2.6, r * 0.09);
      ctx.beginPath();
      ctx.arc(r * 0.98, r * 0.3, r * 0.16, 0, Math.PI * 2);
      ctx.stroke();
    } else if (gen === 2) {
      // Matriarca, a Rainha dos Esporos: manto real e coroa dourada.
      ctx.fillStyle = "#14532d";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * r * 0.25, r * 0.3);
        ctx.quadraticCurveTo(side * r * 1.25, r * 0.55, side * r * 1.05, r * 1.05);
        ctx.lineTo(side * r * 0.35, r * 1.0);
        ctx.quadraticCurveTo(side * r * 0.55, r * 0.6, side * r * 0.25, r * 0.3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = "#ffc24d";
      ctx.lineWidth = Math.max(2.6, r * 0.09);
      ctx.beginPath();
      ctx.arc(0, r * 0.05, r * 0.58, Math.PI * 0.2, Math.PI * 0.8);
      ctx.stroke();
      ctx.fillStyle = "#3ce88a";
      ctx.strokeStyle = ink;
      ctx.beginPath();
      ctx.arc(0, r * 0.66, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      crown("#ffc24d", 4);
      for (let i = -1; i <= 1; i++) {
        ctx.fillStyle = i === 0 ? "#e83a4e" : "#ff8a5c";
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(2, r * 0.07);
        ctx.beginPath();
        ctx.ellipse(i * r * 0.55, top - r * 0.5, r * 0.3, r * 0.17, 0, Math.PI, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff6dd";
        ctx.beginPath();
        ctx.arc(i * r * 0.55 - r * 0.1, top - r * 0.56, r * 0.05, 0, Math.PI * 2);
        ctx.arc(i * r * 0.55 + r * 0.12, top - r * 0.52, r * 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Devorador, o Rei do Caos: capa rasgada, chifres, coroa quebrada.
      ctx.fillStyle = "#2a0a12";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2.4, r * 0.09);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * r * 0.3, r * 0.25);
        ctx.quadraticCurveTo(side * r * 1.35, r * 0.4, side * r * 1.2, r * 1.1);
        ctx.lineTo(side * r * 0.85, r * 0.88);
        ctx.lineTo(side * r * 0.95, r * 1.15);
        ctx.lineTo(side * r * 0.4, r * 0.95);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Chifre curvado.
        ctx.fillStyle = "#f7ecd2";
        ctx.beginPath();
        ctx.moveTo(side * r * 0.62, top + r * 0.22);
        ctx.quadraticCurveTo(side * r * 1.25, top - r * 0.15, side * r * 1.18, top - r * 0.78);
        ctx.quadraticCurveTo(side * r * 0.82, top - r * 0.3, side * r * 0.42, top + r * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#2a0a12";
      }
      crown("#d69a08", 4, true);
    }
    ctx.restore();
    return;
  }

  switch (kind) {
    case "bacteria":
      band("#e83a4e");
      ctx.fillStyle = "#e83a4e";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath();
      ctx.moveTo(r * 0.66, top);
      ctx.lineTo(r * 1.05, top + r * 0.34 + Math.sin(t * 7) * r * 0.06);
      ctx.lineTo(r * 0.6, top + r * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case "virus":
      shades();
      break;
    case "paramecio":
      band("#38c8ff");
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, top, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "fungo":
      brim("#e8c878", 1.05);
      dome("#d8a84d", 0.58, 0.5);
      break;
    case "nk": {
      // Boné virado laranja de atiradora.
      dome("#f97316", 0.8, 0.6);
      ctx.fillStyle = "#ea580c";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.ellipse(-r * 0.92, top + r * 0.1, r * 0.45, r * 0.17, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, top - r * 0.42, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case "esporo":
      dome("#5c7a3c", 0.8, 0.6);
      star(0, top - r * 0.2, r * 0.22, "#ffe14d");
      break;
    case "caracol":
      dome("#b8c8d8", 0.72, 0.72);
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2.4, r * 0.1);
      ctx.beginPath();
      ctx.moveTo(0, top - r * 0.62);
      ctx.lineTo(0, top + r * 0.05);
      ctx.stroke();
      ctx.fillStyle = "#e83a4e";
      ctx.beginPath();
      ctx.ellipse(r * 0.16, top - r * 0.68, r * 0.3, r * 0.13, -0.35, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "aguaviva": {
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(3, r * 0.13);
      ctx.beginPath();
      ctx.arc(0, -r * 0.05, r * 0.88, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
      for (const side of [-1, 1]) {
        ctx.fillStyle = "#7a3cff";
        ctx.strokeStyle = ink;
        ctx.lineWidth = Math.max(2, r * 0.08);
        ctx.beginPath();
        ctx.roundRect(side * r * 0.88 - r * 0.17, -r * 0.34, r * 0.34, r * 0.58, r * 0.14);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case "sanguessuga": {
      ctx.fillStyle = "#7a1230";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.08);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, r * 0.52);
        ctx.lineTo(side * r * 0.52, r * 0.3);
        ctx.lineTo(side * r * 0.52, r * 0.74);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = "#a8134f";
      ctx.beginPath();
      ctx.arc(0, r * 0.52, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case "hidra":
      crown("#ffc24d", 3);
      break;
    case "artilheiro":
      dome("#4d5c3c", 0.86, 0.58);
      brim("#3c4a2e", 0.98);
      star(0, top - r * 0.18, r * 0.18, "#d8e8a0");
      break;
    case "protetor": {
      ctx.strokeStyle = "#b87a14";
      ctx.lineWidth = Math.max(2.4, r * 0.1);
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, r * 0.1);
      ctx.lineTo(0, r * 0.52);
      ctx.lineTo(r * 0.3, r * 0.1);
      ctx.stroke();
      star(0, r * 0.66, r * 0.3, "#ffc24d");
      break;
    }
    case "fantasma":
      brim("#23262e", 0.95);
      ctx.fillStyle = "#2e323c";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.roundRect(-r * 0.52, top - r * 0.78, r * 1.04, r * 0.85, r * 0.08);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#7a3cff";
      ctx.fillRect(-r * 0.52, top - r * 0.16, r * 1.04, r * 0.16);
      break;
    case "rotifero": {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = r * 0.34;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.62, r * 0.92, r * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#e83a4e";
      ctx.lineWidth = r * 0.36;
      for (const a of [0.3, 1.35, 2.4, 3.45, 4.5, 5.55]) {
        ctx.beginPath();
        ctx.ellipse(0, r * 0.62, r * 0.92, r * 0.4, 0, a, a + 0.42);
        ctx.stroke();
      }
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1.8, r * 0.06);
      ctx.beginPath();
      ctx.ellipse(0, r * 0.62, r * 1.09, r * 0.57, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "bacteriofago": {
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2.4, r * 0.1);
      ctx.beginPath();
      ctx.moveTo(0, top + r * 0.1);
      ctx.quadraticCurveTo(r * 0.2, top - r * 0.5, r * 0.42, top - r * 0.72);
      ctx.stroke();
      const pulse = 1 + Math.sin(t * 6) * 0.15;
      ctx.fillStyle = "#b8e83c";
      ctx.beginPath();
      ctx.arc(r * 0.46, top - r * 0.76, r * 0.22 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case "ourico": {
      band("#3c4a56", top + r * 0.22, r * 0.26);
      ctx.fillStyle = "rgba(168,216,255,0.85)";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.09);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(side * r * 0.36, top + r * 0.22, r * 0.27, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case "lampreia":
      band("#23262e");
      ctx.strokeStyle = "#38c8ff";
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(-r * 0.2, top + r * 0.1);
      ctx.lineTo(r * 0.05, top - r * 0.12);
      ctx.lineTo(r * 0.0, top + r * 0.02);
      ctx.lineTo(r * 0.24, top - r * 0.14);
      ctx.stroke();
      break;
    case "medusa":
      crown("#a86bff", 3);
      break;
    case "escaravelho": {
      ctx.fillStyle = "#ffc24d";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(-r * 0.18, top + r * 0.12);
      ctx.quadraticCurveTo(0, top - r * 0.95, r * 0.34, top - r * 0.72);
      ctx.quadraticCurveTo(r * 0.14, top - r * 0.3, r * 0.2, top + r * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case "salamandra":
      band("#ff6a2a");
      ctx.fillStyle = "#ffe14d";
      for (const fx of [-0.42, 0, 0.42]) {
        ctx.beginPath();
        ctx.moveTo(fx * r - r * 0.13, top + r * 0.12);
        ctx.quadraticCurveTo(fx * r, top - r * 0.3, fx * r + r * 0.13, top + r * 0.12);
        ctx.closePath();
        ctx.fill();
      }
      break;
    case "espectro":
      ctx.fillStyle = "rgba(46,38,78,0.92)";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.ellipse(0, top + r * 0.28, r * 0.82, r * 0.78, 0, Math.PI * 0.95, Math.PI * 2.05);
      ctx.quadraticCurveTo(r * 0.3, top - r * 0.55, 0, top - r * 0.62);
      ctx.quadraticCurveTo(-r * 0.55, top - r * 0.4, -r * 0.82, top + r * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case "kraken":
      dome("#23262e", 0.9, 0.6);
      brim("#171a20", 1.08);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, top - r * 0.24, r * 0.19, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(-r * 0.07, top - r * 0.26, r * 0.05, 0, Math.PI * 2);
      ctx.arc(r * 0.07, top - r * 0.26, r * 0.05, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "serafim": {
      ctx.save();
      ctx.translate(0, top - r * 0.34 + Math.sin(t * 3) * r * 0.05);
      ctx.rotate(-0.22);
      ctx.strokeStyle = "#ffe14d";
      ctx.lineWidth = Math.max(3, r * 0.13);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.52, r * 0.18, 0, Math.PI * 0.15, Math.PI * 1.55);
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1.6, r * 0.05);
      ctx.beginPath();
      ctx.moveTo(r * 0.3, -r * 0.16);
      ctx.lineTo(r * 0.42, r * 0.05);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "incubadora": {
      // Avental de mãe chocadora com filhotinhos no bolso.
      ctx.fillStyle = "#fdf6ec";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2.2, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, -r * 0.05);
      ctx.lineTo(r * 0.55, -r * 0.05);
      ctx.lineTo(r * 0.72, r * 0.95);
      ctx.quadraticCurveTo(0, r * 1.12, -r * 0.72, r * 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f3e3c8";
      ctx.beginPath();
      ctx.roundRect(-r * 0.5, r * 0.42, r * 1.0, r * 0.5, r * 0.18);
      ctx.fill();
      ctx.stroke();
      for (const fx of [-0.26, 0.05, 0.34]) {
        ctx.fillStyle = "#e8a8ff";
        ctx.beginPath();
        ctx.arc(fx * r, r * 0.44, r * 0.17, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(fx * r, r * 0.4, r * 0.09, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(fx * r, r * 0.4, r * 0.045, 0, Math.PI * 2);
        ctx.fill();
      }
      band("#e8a8ff", top + r * 0.05, r * 0.26);
      break;
    }
    case "fujao": {
      dome("#38c8ff", 0.78, 0.55);
      ctx.fillStyle = "#1e8fd6";
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.ellipse(-r * 0.85, top + r * 0.12, r * 0.42, r * 0.16, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Tênis de corrida embaixo, um pra cada lado da fuga.
      for (const side of [-1, 1]) {
        const step = Math.sin(t * 14 + side * 2) * r * 0.14;
        ctx.save();
        ctx.translate(side * r * 0.5, r * 0.95 + step);
        ctx.rotate(side * 0.25);
        ctx.fillStyle = "#ffe14d";
        ctx.beginPath();
        ctx.roundRect(-r * 0.34, -r * 0.14, r * 0.68, r * 0.3, r * 0.14);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(-r * 0.34, r * 0.06, r * 0.68, r * 0.1);
        ctx.strokeRect(-r * 0.34, r * 0.06, r * 0.68, r * 0.1);
        ctx.restore();
      }
      break;
    }
    case "pavio": {
      // Pavio aceso soltando faísca: o comportamento se lê de longe.
      ctx.strokeStyle = "#8a5a2b";
      ctx.lineWidth = Math.max(3, r * 0.13);
      ctx.beginPath();
      ctx.moveTo(0, top + r * 0.18);
      ctx.quadraticCurveTo(r * 0.3, top - r * 0.35, r * 0.62, top - r * 0.55);
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1.6, r * 0.05);
      ctx.beginPath();
      ctx.moveTo(0, top + r * 0.18);
      ctx.quadraticCurveTo(r * 0.3, top - r * 0.35, r * 0.62, top - r * 0.55);
      ctx.stroke();
      const flick = 0.8 + Math.abs(Math.sin(t * 17)) * 0.55;
      drawFlame(ctx, r * 0.66, top - r * 0.52, r * 0.3 * flick, t, 7);
      star(r * 0.66, top - r * 0.72, r * 0.2 * flick, "#ffe14d");
      band("#3a3f4a", top + r * 0.16, r * 0.24);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

export function drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy, t: number, targetAngle: number, distToTarget = 999) {
  if (spritesReady() && drawEnemySprite(ctx, e, t, targetAngle, distToTarget)) return;
  const bossStyle = e.kind === "boss" ? (BOSS_STYLE[e.gen] ?? BOSS_STYLE[0]!) : null;
  const s = bossStyle ?? ENEMY_STYLE[e.kind];
  ctx.save();
  ctx.translate(e.x, e.y);
  if (e.kind === "espectro") {
    // Pisca entre mundos: some e volta, mas sempre visível o bastante.
    ctx.globalAlpha = e.flashT > 0 ? 1 : 0.55 + Math.abs(Math.sin(t * 2.6 + e.wob)) * 0.45;
  }
  if (e.kind === "fantasma") {
    // Nearly invisible from afar; materializes as it gets close or hurt.
    const reveal = e.flashT > 0 || e.poisonT > 0 || e.burnT > 0
      ? 1
      : Math.max(0.14, Math.min(1, 1.35 - distToTarget / 300));
    ctx.globalAlpha = reveal;
  }
  const flash = e.flashT > 0;
  const body = flash && !renderOpts.reduceFlash
    ? "#ffffff"
    : e.burnT > 0 ? "#ffb84d" : e.poisonT > 0 ? "#9fe870" : s.body;
  if (e.telegraphT > 0) {
    // Wind-up warning: shaking + red ring so the dash/explosion is readable.
    ctx.translate((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4);
    ctx.strokeStyle = `rgba(255,70,70,${0.65 + Math.sin(t * 26) * 0.3})`;
    ctx.lineWidth = 3.4;
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, e.r * 1.45, t * 4, t * 4 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#ff5c5c";
    ctx.font = `900 ${Math.max(15, e.r * 0.75)}px "Ameba Display", "Arial Black", sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText("!", 0, -e.r * 1.55);
  }

  // Sombra dura cartoon no chão da placa.
  ctx.fillStyle = "rgba(4,12,16,0.35)";
  ctx.beginPath();
  ctx.ellipse(0, e.r * 0.92, e.r * 0.95, e.r * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  if (e.kind === "bacteria") {
    ctx.rotate(targetAngle + Math.sin(t * 6 + e.wob) * 0.2);
    const grad = ctx.createLinearGradient(0, -e.r, 0, e.r);
    grad.addColorStop(0, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * 1.35, e.r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.25)";
    ctx.lineWidth = 2;
    ctx.stroke();
    // Flagella hairs
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + t * 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * e.r * 1.2, Math.sin(a) * e.r * 0.7);
      ctx.lineTo(Math.cos(a) * e.r * 1.55, Math.sin(a) * e.r * 0.95 + Math.sin(t * 12 + i) * 3);
      ctx.stroke();
    }
    ctx.fillStyle = "#3a1408";
    ctx.beginPath();
    ctx.arc(e.r * 0.75, -e.r * 0.25, 3.4, 0, Math.PI * 2);
    ctx.arc(e.r * 0.75, e.r * 0.25, 3.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "virus" || e.kind === "boss") {
    const spikes = e.kind === "boss" ? 16 : 10;
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = e.kind === "boss" ? 7 : 4;
    ctx.lineCap = "round";
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * Math.PI * 2 + t * (e.kind === "boss" ? 0.5 : 1.6) + e.wob;
      const inner = e.r * 0.8;
      const outer = e.r * (1.32 + Math.sin(t * 5 + i) * 0.08);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      ctx.stroke();
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * outer, Math.sin(a) * outer, e.kind === "boss" ? 10 : 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.3, e.r * 0.2, 0, 0, e.r);
    grad.addColorStop(0, flash ? "#ffffff" : (bossStyle?.light ?? "#ffb3d1"));
    grad.addColorStop(0.5, body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r, t, 0.06, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    // Angry eyes toward target
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#ffffff";
    const er = e.r * (e.kind === "boss" ? 0.17 : 0.2);
    ctx.beginPath();
    ctx.arc(e.r * 0.42, -e.r * 0.3, er, 0, Math.PI * 2);
    ctx.arc(e.r * 0.42, e.r * 0.3, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2b0516";
    ctx.beginPath();
    ctx.arc(e.r * 0.5, -e.r * 0.3, er * 0.5, 0, Math.PI * 2);
    ctx.arc(e.r * 0.5, e.r * 0.3, er * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#2b0516";
    ctx.lineWidth = e.kind === "boss" ? 6 : 3;
    ctx.beginPath();
    ctx.moveTo(e.r * 0.3, -e.r * 0.55);
    ctx.lineTo(e.r * 0.62, -e.r * 0.42);
    ctx.moveTo(e.r * 0.3, e.r * 0.55);
    ctx.lineTo(e.r * 0.62, e.r * 0.42);
    ctx.stroke();
    if (e.kind === "boss") {
      // Crown of nuclei
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      for (let i = 0; i < 5; i++) {
        const a = i * 1.9 + t * 0.8;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * e.r * 0.45, Math.sin(a) * e.r * 0.45, e.r * 0.13, 0, Math.PI * 2);
        ctx.fill();
      }
      if (e.gen === 2) {
        // Matriarch: a crown of mushroom caps raining spores.
        for (let i = 0; i < 7; i++) {
          const a = i * 1.35 + e.wob;
          const d = e.r * (0.4 + (i % 3) * 0.24);
          const px = Math.cos(a) * d;
          const py = Math.sin(a) * d - e.r * 0.18;
          ctx.fillStyle = "#e8ffb3";
          ctx.beginPath();
          ctx.ellipse(px, py, e.r * 0.26, e.r * 0.14, 0, Math.PI, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fff6dd";
          ctx.fillRect(px - 3, py, 6, e.r * 0.16);
        }
      }
      if (e.gen === 3) {
        // Devorador: a glowing core that flares when enraged.
        const enraged = e.hp < e.maxHp * 0.33;
        const pulse = 0.5 + Math.sin(t * (enraged ? 10 : 4)) * 0.5;
        ctx.fillStyle = enraged
          ? `rgba(255,${90 + Math.round(pulse * 90)},40,0.95)`
          : "rgba(255,180,90,0.9)";
        ctx.beginPath();
        ctx.arc(-e.r * 0.1, 0, e.r * (0.2 + pulse * 0.07), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,120,60,0.7)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(-e.r * 0.1, 0, e.r * (0.34 + pulse * 0.1), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else if (e.kind === "paramecio") {
    ctx.rotate(targetAngle);
    const grad = ctx.createLinearGradient(0, -e.r, 0, e.r);
    grad.addColorStop(0, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * 1.5, e.r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cilia fringe
    ctx.strokeStyle = "rgba(230,210,255,0.85)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const bx = Math.cos(a) * e.r * 1.5;
      const by = Math.sin(a) * e.r * 0.72;
      const wave = Math.sin(t * 16 + i * 1.3) * 4;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a) * 9 + wave, by + Math.sin(a) * 9);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(60,20,110,0.8)";
    ctx.beginPath();
    ctx.ellipse(-e.r * 0.2, 0, e.r * 0.5, e.r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1d0b38";
    ctx.beginPath();
    ctx.arc(e.r * 1.05, -e.r * 0.22, 3.6, 0, Math.PI * 2);
    ctx.arc(e.r * 1.05, e.r * 0.22, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "fungo") {
    blobPath(ctx, 0, 0, e.r, t * 0.6, 0.1, e.wob);
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.4, e.r * 0.2, 0, 0, e.r * 1.2);
    grad.addColorStop(0, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "rgba(40,60,25,0.6)";
    ctx.lineWidth = 3;
    ctx.stroke();
    // Spore caps
    for (let i = 0; i < 6; i++) {
      const a = i * 1.15 + e.wob;
      const d = e.r * (0.35 + (i % 3) * 0.22);
      const px = Math.cos(a) * d;
      const py = Math.sin(a) * d - 4;
      ctx.fillStyle = "#e8d8a8";
      ctx.beginPath();
      ctx.ellipse(px, py, e.r * 0.24, e.r * 0.13, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff6dd";
      ctx.fillRect(px - 2.5, py, 5, e.r * 0.16);
    }
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#243012";
    ctx.beginPath();
    ctx.arc(e.r * 0.55, -e.r * 0.25, 4.5, 0, Math.PI * 2);
    ctx.arc(e.r * 0.55, e.r * 0.25, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "nk") {
    blobPath(ctx, 0, 0, e.r, t * 1.2, 0.13, e.wob);
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.3, e.r * 0.2, 0, 0, e.r * 1.15);
    grad.addColorStop(0, flash ? "#ffffff" : "#ffc4c4");
    grad.addColorStop(0.5, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = "rgba(120,10,10,0.75)";
    for (let i = 0; i < 7; i++) {
      const a = i * 2.3 + e.wob;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * e.r * 0.5, Math.sin(a) * e.r * 0.5, e.r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(e.r * 0.5, -e.r * 0.28, e.r * 0.18, 0, Math.PI * 2);
    ctx.arc(e.r * 0.5, e.r * 0.28, e.r * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2b0505";
    ctx.beginPath();
    ctx.arc(e.r * 0.58, -e.r * 0.28, e.r * 0.09, 0, Math.PI * 2);
    ctx.arc(e.r * 0.58, e.r * 0.28, e.r * 0.09, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "caracol") {
    ctx.rotate(targetAngle);
    // Slug body
    const grad = ctx.createLinearGradient(0, -e.r, 0, e.r);
    grad.addColorStop(0, flash ? "#ffffff" : "#f2ddba");
    grad.addColorStop(1, s.body);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(e.r * 0.25, 0, e.r * 1.25, e.r * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    // Spiral shell (the armor)
    const shellGrad = ctx.createRadialGradient(-e.r * 0.35, -e.r * 0.3, 3, -e.r * 0.25, 0, e.r * 1.05);
    shellGrad.addColorStop(0, flash ? "#ffffff" : "#e8c88a");
    shellGrad.addColorStop(0.6, "#c49a52");
    shellGrad.addColorStop(1, s.deep);
    ctx.fillStyle = shellGrad;
    ctx.beginPath();
    ctx.arc(-e.r * 0.25, 0, e.r * 0.95, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(90,60,20,0.7)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const f = i / 40;
      const a = f * Math.PI * 4.6 + e.wob;
      const d = e.r * 0.88 * f;
      const px = -e.r * 0.25 + Math.cos(a) * d;
      const py = Math.sin(a) * d;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    // Eye stalks
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      const sway = Math.sin(t * 3 + side) * 3;
      ctx.beginPath();
      ctx.moveTo(e.r * 1.15, side * e.r * 0.3);
      ctx.quadraticCurveTo(e.r * 1.4, side * e.r * 0.5, e.r * 1.45 + sway, side * e.r * 0.62);
      ctx.stroke();
      ctx.fillStyle = "#2b1a08";
      ctx.beginPath();
      ctx.arc(e.r * 1.45 + sway, side * e.r * 0.62, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (e.kind === "aguaviva") {
    const pulse = 1 + Math.sin(t * 4.2 + e.wob) * 0.1;
    // Tentacles
    ctx.strokeStyle = "rgba(138,216,255,0.8)";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    for (let i = 0; i < 7; i++) {
      const bx = (i - 3) * e.r * 0.26;
      ctx.beginPath();
      ctx.moveTo(bx, e.r * 0.42);
      for (let seg = 1; seg <= 4; seg++) {
        ctx.lineTo(
          bx + Math.sin(t * 6 + i * 1.4 + seg * 1.1) * 6,
          e.r * 0.42 + seg * e.r * 0.3,
        );
      }
      ctx.stroke();
    }
    // Dome
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.45, 3, 0, 0, e.r * 1.2);
    grad.addColorStop(0, flash ? "#ffffff" : "#dff6ff");
    grad.addColorStop(0.5, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.globalAlpha *= 0.92;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * pulse, e.r * 0.82, 0, Math.PI, Math.PI * 2);
    ctx.quadraticCurveTo(e.r * 0.5, e.r * 0.55, 0, e.r * 0.42);
    ctx.quadraticCurveTo(-e.r * 0.5, e.r * 0.55, -e.r * pulse, 0);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = Math.min(1, ctx.globalAlpha / 0.92);
    // Electric core + eyes
    ctx.fillStyle = `rgba(255,240,150,${0.65 + Math.sin(t * 9) * 0.3})`;
    ctx.beginPath();
    ctx.arc(0, -e.r * 0.18, e.r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0a2a44";
    ctx.beginPath();
    ctx.arc(-e.r * 0.34, -e.r * 0.32, 3.6, 0, Math.PI * 2);
    ctx.arc(e.r * 0.34, -e.r * 0.32, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "sanguessuga") {
    ctx.rotate(targetAngle);
    const stretch = 1 + Math.sin(t * 10 + e.wob) * 0.16;
    const grad = ctx.createLinearGradient(0, -e.r, 0, e.r);
    grad.addColorStop(0, flash ? "#ffffff" : "#e88aa8");
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * 1.55 * stretch, e.r * 0.66, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(90,15,40,0.55)";
    ctx.lineWidth = 2.4;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.ellipse(i * e.r * 0.42 * stretch, 0, e.r * 0.16, e.r * 0.6, 0, -1.2, 1.2);
      ctx.stroke();
    }
    // Sucker mouth
    ctx.fillStyle = "#5c0f28";
    ctx.beginPath();
    ctx.ellipse(e.r * 1.42 * stretch, 0, e.r * 0.3, e.r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(e.r * 1.42 * stretch + Math.cos(a) * e.r * 0.18, Math.sin(a) * e.r * 0.28, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#2b0516";
    ctx.beginPath();
    ctx.arc(e.r * 0.95, -e.r * 0.34, 3, 0, Math.PI * 2);
    ctx.arc(e.r * 0.95, e.r * 0.34, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "hidra") {
    const heads = e.gen === 0 ? 3 : 2;
    // Necks + heads reaching toward the target
    for (let i = 0; i < heads; i++) {
      const spread = (i - (heads - 1) / 2) * 0.62;
      const a = targetAngle + spread + Math.sin(t * 3.4 + i * 2) * 0.14;
      const hx = Math.cos(a) * e.r * 1.28;
      const hy = Math.sin(a) * e.r * 1.28;
      ctx.strokeStyle = s.deep;
      ctx.lineWidth = e.r * 0.34;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.4) * e.r * 0.75, Math.sin(a + 0.4) * e.r * 0.75,
        hx, hy,
      );
      ctx.stroke();
      const hg = ctx.createRadialGradient(hx - 3, hy - 3, 2, hx, hy, e.r * 0.52);
      hg.addColorStop(0, flash ? "#ffffff" : "#b8fff0");
      hg.addColorStop(1, body);
      ctx.fillStyle = hg;
      blobPath(ctx, hx, hy, e.r * 0.44, t * 1.4, 0.1, i * 2);
      ctx.fill();
      ctx.fillStyle = "#063a30";
      ctx.beginPath();
      ctx.arc(hx + Math.cos(a) * e.r * 0.2, hy + Math.sin(a) * e.r * 0.2, 3.4, 0, Math.PI * 2);
      ctx.fill();
      // little fangs
      ctx.fillStyle = "#ffffff";
      for (const side of [-1, 1]) {
        const fa = a + side * 0.5;
        ctx.beginPath();
        ctx.moveTo(hx + Math.cos(fa) * e.r * 0.4, hy + Math.sin(fa) * e.r * 0.4);
        ctx.lineTo(hx + Math.cos(a) * e.r * 0.62, hy + Math.sin(a) * e.r * 0.62);
        ctx.lineTo(hx + Math.cos(fa) * e.r * 0.28, hy + Math.sin(fa) * e.r * 0.28);
        ctx.closePath();
        ctx.fill();
      }
    }
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.3, 3, 0, 0, e.r * 1.1);
    grad.addColorStop(0, flash ? "#ffffff" : "#a8ffe8");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r * 0.88, t, 0.09, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
  } else if (e.kind === "artilheiro") {
    ctx.rotate(targetAngle);
    // Legs
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const bx = (i - 1) * e.r * 0.5;
        const stepPhase = Math.sin(t * 11 + i * 2 + (side > 0 ? Math.PI : 0)) * 5;
        ctx.beginPath();
        ctx.moveTo(bx, side * e.r * 0.55);
        ctx.lineTo(bx + stepPhase, side * e.r * 1.15);
        ctx.stroke();
      }
    }
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.3, 3, 0, 0, e.r * 1.15);
    grad.addColorStop(0, flash ? "#ffffff" : "#ffe0b3");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r * 0.92, t * 0.9, 0.07, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    // Mortar tube on its back, aimed up-forward
    ctx.save();
    ctx.translate(-e.r * 0.15, 0);
    ctx.rotate(-0.5 + Math.sin(t * 2) * 0.06);
    ctx.fillStyle = "#6e4a12";
    ctx.beginPath();
    ctx.roundRect(-e.r * 0.22, -e.r * 1.05, e.r * 0.44, e.r * 1.05, e.r * 0.16);
    ctx.fill();
    ctx.fillStyle = "#2b1c05";
    ctx.beginPath();
    ctx.ellipse(0, -e.r * 1.05, e.r * 0.22, e.r * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffb84d";
    ctx.beginPath();
    ctx.arc(0, -e.r * 1.12, e.r * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#2b1c05";
    ctx.beginPath();
    ctx.arc(e.r * 0.55, -e.r * 0.3, 3.6, 0, Math.PI * 2);
    ctx.arc(e.r * 0.55, e.r * 0.3, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "protetor") {
    // Shield aura ring
    ctx.strokeStyle = `rgba(255,225,77,${0.4 + Math.sin(t * 4) * 0.18})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, 165, t * 0.7, t * 0.7 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.35, 3, 0, 0, e.r * 1.15);
    grad.addColorStop(0, flash ? "#ffffff" : "#fff6c8");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r, t * 0.8, 0.06, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "rgba(140,105,10,0.8)";
    ctx.lineWidth = 3;
    ctx.stroke();
    // Shield emblem
    ctx.save();
    ctx.rotate(targetAngle);
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.strokeStyle = "#b8960d";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(e.r * 0.62, -e.r * 0.42);
    ctx.quadraticCurveTo(e.r * 0.95, -e.r * 0.38, e.r * 0.92, 0);
    ctx.quadraticCurveTo(e.r * 0.88, e.r * 0.42, e.r * 0.62, e.r * 0.58);
    ctx.quadraticCurveTo(e.r * 0.36, e.r * 0.42, e.r * 0.32, 0);
    ctx.quadraticCurveTo(e.r * 0.29, -e.r * 0.38, e.r * 0.62, -e.r * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#b8960d";
    ctx.beginPath();
    ctx.arc(e.r * 0.62, 0, e.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#4a3805";
    ctx.beginPath();
    ctx.arc(-e.r * 0.28, -e.r * 0.3, 3.8, 0, Math.PI * 2);
    ctx.arc(-e.r * 0.28, e.r * 0.3, 3.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "rotifero") {
    // A spinning wheel of cilia: the whirlpool that drags you in.
    ctx.strokeStyle = "rgba(255,138,216,0.35)";
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, 330, -t * 1.4, -t * 1.4 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.3, 3, 0, 0, e.r * 1.2);
    grad.addColorStop(0, flash ? "#ffffff" : "#ffd1ec");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r, t * 0.7, 0.08, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    // Rotating corona
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + t * 3.2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * e.r * 0.72, Math.sin(a) * e.r * 0.72);
      ctx.lineTo(
        Math.cos(a + 0.45) * e.r * 1.22,
        Math.sin(a + 0.45) * e.r * 1.22,
      );
      ctx.stroke();
    }
    // Spiral mouth
    ctx.strokeStyle = "#5c0f3a";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const f = i / 40;
      const a = f * Math.PI * 5 - t * 4;
      const d = e.r * 0.55 * f;
      const px = Math.cos(a) * d;
      const py = Math.sin(a) * d;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = "#2b0516";
    ctx.beginPath();
    ctx.arc(e.r * 0.62, -e.r * 0.55, 3.6, 0, Math.PI * 2);
    ctx.arc(e.r * 0.62, e.r * 0.55, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "bacteriofago") {
    // The classic phage: faceted head, tail fibers, about to blink.
    ctx.rotate(targetAngle);
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.3, 2, 0, 0, e.r * 1.2);
    grad.addColorStop(0, flash ? "#ffffff" : "#eaffb3");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const px = Math.cos(a) * e.r * 0.92;
      const py = Math.sin(a) * e.r * 0.92;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(60,90,10,0.7)";
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // Tail + fibers trailing behind
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-e.r * 0.8, 0);
    ctx.lineTo(-e.r * 1.7, 0);
    ctx.stroke();
    ctx.lineWidth = 2.6;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-e.r * 1.7, 0);
        ctx.quadraticCurveTo(
          -e.r * 2.1, side * e.r * (0.4 + i * 0.3),
          -e.r * (1.6 + i * 0.25), side * e.r * (0.9 + i * 0.35),
        );
        ctx.stroke();
      }
    }
    ctx.fillStyle = "#243012";
    ctx.beginPath();
    ctx.arc(e.r * 0.4, -e.r * 0.3, 3.4, 0, Math.PI * 2);
    ctx.arc(e.r * 0.4, e.r * 0.3, 3.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "fantasma") {
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.4, 3, 0, 0, e.r * 1.25);
    grad.addColorStop(0, "rgba(255,255,255,0.98)");
    grad.addColorStop(0.6, body);
    grad.addColorStop(1, "rgba(122,184,204,0.55)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, -e.r * 0.12, e.r * 0.95, Math.PI, Math.PI * 2);
    const waves = 5;
    for (let i = 0; i <= waves; i++) {
      const f = i / waves;
      const px = e.r * 0.95 - f * e.r * 1.9;
      const py = e.r * 0.72 + Math.sin(t * 7 + i * 1.6 + e.wob) * e.r * 0.16;
      ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // Hollow eyes + wail mouth, turned toward the target
    ctx.save();
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#16303c";
    ctx.beginPath();
    ctx.ellipse(e.r * 0.42, -e.r * 0.34, e.r * 0.16, e.r * 0.24, 0, 0, Math.PI * 2);
    ctx.ellipse(e.r * 0.42, e.r * 0.34, e.r * 0.16, e.r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(e.r * 0.55, 0, e.r * 0.14, e.r * (0.2 + Math.abs(Math.sin(t * 3.4)) * 0.12), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (e.kind === "ourico") {
    // Bola de espinhos de sílica com olho bravo no meio.
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    const spikeLen = e.r * (e.telegraphT > 0 ? 1.62 : 1.38);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + t * 0.7 + e.wob;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * e.r * 0.72, Math.sin(a) * e.r * 0.72);
      ctx.lineTo(Math.cos(a) * spikeLen, Math.sin(a) * spikeLen);
      ctx.stroke();
      ctx.fillStyle = "#eaf6ff";
      ctx.beginPath();
      ctx.arc(Math.cos(a) * spikeLen, Math.sin(a) * spikeLen, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.3, 3, 0, 0, e.r * 1.1);
    grad.addColorStop(0, flash ? "#ffffff" : "#e8f4ff");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r * 0.88, t * 0.8, 0.05, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(e.r * 0.4, -e.r * 0.28, e.r * 0.19, 0, Math.PI * 2);
    ctx.arc(e.r * 0.4, e.r * 0.28, e.r * 0.19, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#16303c";
    ctx.beginPath();
    ctx.arc(e.r * 0.48, -e.r * 0.28, e.r * 0.09, 0, Math.PI * 2);
    ctx.arc(e.r * 0.48, e.r * 0.28, e.r * 0.09, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "lampreia") {
    // Enguia elétrica com anéis de luz correndo pelo corpo.
    ctx.rotate(targetAngle);
    const stretch = 1 + Math.sin(t * 12 + e.wob) * 0.14;
    const grad = ctx.createLinearGradient(-e.r * 1.8, 0, e.r * 1.6, 0);
    grad.addColorStop(0, s.deep);
    grad.addColorStop(0.6, body);
    grad.addColorStop(1, flash ? "#ffffff" : "#bdeaff");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * 1.75 * stretch, e.r * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cauda em fita
    ctx.strokeStyle = body;
    ctx.lineWidth = e.r * 0.42;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-e.r * 1.5 * stretch, 0);
    ctx.quadraticCurveTo(-e.r * 2.2, Math.sin(t * 13 + e.wob) * e.r * 0.7, -e.r * 2.7, Math.sin(t * 13 + e.wob + 1.4) * e.r * 0.9);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const fx = e.r * (1.05 - i * 0.62) * stretch;
      ctx.strokeStyle = `rgba(255,240,150,${0.55 + Math.abs(Math.sin(t * 9 - i * 1.5)) * 0.45})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(fx, 0, e.r * 0.14, e.r * 0.52, 0, -1.25, 1.25);
      ctx.stroke();
    }
    // Boca circular de lampreia
    ctx.fillStyle = "#0a2a44";
    ctx.beginPath();
    ctx.ellipse(e.r * 1.58 * stretch, 0, e.r * 0.26, e.r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(e.r * 1.58 * stretch + Math.cos(a) * e.r * 0.15, Math.sin(a) * e.r * 0.27, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#0a2a44";
    ctx.beginPath();
    ctx.arc(e.r * 1.05, -e.r * 0.34, 3.2, 0, Math.PI * 2);
    ctx.arc(e.r * 1.05, e.r * 0.34, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "medusa") {
    // Medusa do abismo: cúpula roxa, tentáculos longos e núcleo brilhante.
    ctx.strokeStyle = "rgba(199,146,255,0.85)";
    ctx.lineWidth = 3.6;
    ctx.lineCap = "round";
    for (let i = 0; i < 8; i++) {
      const bx = (i - 3.5) * e.r * 0.24;
      ctx.beginPath();
      ctx.moveTo(bx, e.r * 0.4);
      for (let seg = 1; seg <= 5; seg++) {
        ctx.lineTo(
          bx + Math.sin(t * 5.2 + i * 1.3 + seg * 1.15) * 7,
          e.r * 0.4 + seg * e.r * 0.34,
        );
      }
      ctx.stroke();
      ctx.fillStyle = "#e3ccff";
      ctx.beginPath();
      ctx.arc(bx + Math.sin(t * 5.2 + i * 1.3 + 5.75) * 7, e.r * 2.1, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const pulse = 1 + Math.sin(t * 3.8 + e.wob) * 0.09;
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.5, 3, 0, 0, e.r * 1.25);
    grad.addColorStop(0, flash ? "#ffffff" : "#f0e0ff");
    grad.addColorStop(0.5, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.globalAlpha *= 0.94;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * pulse, e.r * 0.88, 0, Math.PI, Math.PI * 2);
    ctx.quadraticCurveTo(e.r * 0.5, e.r * 0.6, 0, e.r * 0.45);
    ctx.quadraticCurveTo(-e.r * 0.5, e.r * 0.6, -e.r * pulse, 0);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = Math.min(1, ctx.globalAlpha / 0.94);
    ctx.fillStyle = `rgba(255,170,240,${0.7 + Math.sin(t * 8) * 0.3})`;
    ctx.beginPath();
    ctx.arc(0, -e.r * 0.2, e.r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2b0f5c";
    ctx.beginPath();
    ctx.arc(-e.r * 0.36, -e.r * 0.34, 3.8, 0, Math.PI * 2);
    ctx.arc(e.r * 0.36, -e.r * 0.34, 3.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "escaravelho") {
    // Besouro tanque: carapaça segmentada, chifre e pernas marchando.
    ctx.rotate(targetAngle);
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const bx = (i - 1) * e.r * 0.52;
        const stepPhase = Math.sin(t * 12 + i * 2.1 + (side > 0 ? Math.PI : 0)) * 6;
        ctx.beginPath();
        ctx.moveTo(bx, side * e.r * 0.6);
        ctx.lineTo(bx + stepPhase, side * e.r * 1.28);
        ctx.stroke();
      }
    }
    const grad = ctx.createRadialGradient(-e.r * 0.35, -e.r * 0.35, 3, 0, 0, e.r * 1.25);
    grad.addColorStop(0, flash ? "#ffffff" : "#b8ffd8");
    grad.addColorStop(0.5, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * 1.22, e.r * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(8,60,35,0.75)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-e.r * 1.15, 0);
    ctx.lineTo(e.r * 0.75, 0);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(-e.r * (0.15 + i * 0.34), 0, e.r * 0.2, e.r * (0.82 - i * 0.1), 0, -1.35, 1.35);
      ctx.stroke();
    }
    // Chifre de rinoceronte
    ctx.fillStyle = "#e8f4e8";
    ctx.beginPath();
    ctx.moveTo(e.r * 0.95, -e.r * 0.22);
    ctx.quadraticCurveTo(e.r * 1.75, -e.r * 0.1, e.r * 1.95, e.r * 0.28);
    ctx.quadraticCurveTo(e.r * 1.35, e.r * 0.22, e.r * 0.95, e.r * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#063a22";
    ctx.beginPath();
    ctx.arc(e.r * 0.78, -e.r * 0.42, 4, 0, Math.PI * 2);
    ctx.arc(e.r * 0.78, e.r * 0.42, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "salamandra") {
    // Salamandra de lava com crista de chamas e cauda flamejante.
    ctx.rotate(targetAngle);
    const wig = Math.sin(t * 9 + e.wob) * 0.16;
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = e.r * 0.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-e.r * 0.9, 0);
    ctx.quadraticCurveTo(-e.r * 1.8, Math.sin(t * 10 + e.wob) * e.r * 0.55, -e.r * 2.45, Math.sin(t * 10 + e.wob + 1.6) * e.r * 0.8);
    ctx.stroke();
    drawFlame(ctx, -e.r * 2.45, Math.sin(t * 10 + e.wob + 1.6) * e.r * 0.8 + e.r * 0.2, e.r * 0.42, t, e.wob);
    const grad = ctx.createLinearGradient(0, -e.r, 0, e.r);
    grad.addColorStop(0, flash ? "#ffffff" : "#ffd1a8");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * 1.45, e.r * 0.72, wig, 0, Math.PI * 2);
    ctx.fill();
    // Manchas de lava pulsando
    for (let i = 0; i < 6; i++) {
      const px = e.r * (0.95 - i * 0.36);
      const py = Math.sin(i * 2.2 + e.wob) * e.r * 0.34;
      ctx.fillStyle = `rgba(255,225,120,${0.65 + Math.sin(t * 7 + i * 1.8) * 0.35})`;
      ctx.beginPath();
      ctx.arc(px, py, e.r * 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 4; i++) {
      drawFlame(ctx, e.r * (0.55 - i * 0.42), -e.r * 0.42, e.r * 0.3, t, i * 1.7 + e.wob);
    }
    ctx.fillStyle = "#3a1408";
    ctx.beginPath();
    ctx.arc(e.r * 1.08, -e.r * 0.3, 3.8, 0, Math.PI * 2);
    ctx.arc(e.r * 1.08, e.r * 0.3, 3.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "espectro") {
    // Espectro faminto: véu rasgado, olhos vazios e boca enorme.
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.45, 3, 0, 0, e.r * 1.3);
    grad.addColorStop(0, "rgba(255,255,255,0.98)");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, "rgba(90,60,160,0.45)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, -e.r * 0.14, e.r * 0.98, Math.PI, Math.PI * 2);
    const waves = 6;
    for (let i = 0; i <= waves; i++) {
      const f = i / waves;
      const px = e.r * 0.98 - f * e.r * 1.96;
      const py = e.r * (0.85 + (i % 2) * 0.38) + Math.sin(t * 8 + i * 1.7 + e.wob) * e.r * 0.14;
      ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // Garras espectrais
    ctx.strokeStyle = "rgba(200,184,255,0.9)";
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const bx = side * e.r * 0.92;
        const by = e.r * (0.05 + i * 0.22);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + side * e.r * 0.42, by + e.r * 0.18, bx + side * e.r * 0.58, by + e.r * 0.48);
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#1d0b38";
    ctx.beginPath();
    ctx.ellipse(e.r * 0.44, -e.r * 0.36, e.r * 0.17, e.r * 0.27, 0, 0, Math.PI * 2);
    ctx.ellipse(e.r * 0.44, e.r * 0.36, e.r * 0.17, e.r * 0.27, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ff4dd8";
    ctx.beginPath();
    ctx.arc(e.r * 0.48, -e.r * 0.36, 2.6, 0, Math.PI * 2);
    ctx.arc(e.r * 0.48, e.r * 0.36, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1d0b38";
    ctx.beginPath();
    ctx.ellipse(e.r * 0.58, 0, e.r * 0.16, e.r * (0.3 + Math.abs(Math.sin(t * 4.2)) * 0.16), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (e.kind === "kraken") {
    // Mini-chefão: tentáculos enormes com ventosas e olho colossal.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.sin(t * 1.6 + i) * 0.16;
      const reach = e.r * (1.75 + Math.sin(t * 2.6 + i * 1.9) * 0.3);
      ctx.strokeStyle = s.deep;
      ctx.lineWidth = e.r * 0.34;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * e.r * 0.7, Math.sin(a) * e.r * 0.7);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.45) * e.r * 1.35,
        Math.sin(a + 0.45) * e.r * 1.35,
        Math.cos(a + 0.2) * reach,
        Math.sin(a + 0.2) * reach,
      );
      ctx.stroke();
      ctx.fillStyle = "rgba(255,220,235,0.9)";
      for (let seg = 1; seg <= 3; seg++) {
        const f = seg / 4;
        ctx.beginPath();
        ctx.arc(
          Math.cos(a + 0.3 * f) * e.r * (0.85 + f * 0.95),
          Math.sin(a + 0.3 * f) * e.r * (0.85 + f * 0.95),
          e.r * 0.09,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    const grad = ctx.createRadialGradient(-e.r * 0.35, -e.r * 0.4, 4, 0, 0, e.r * 1.2);
    grad.addColorStop(0, flash ? "#ffffff" : "#ffb3c8");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r, t * 0.7, 0.07, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "rgba(90,10,35,0.65)";
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(e.r * 0.38, 0, e.r * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2b0516";
    ctx.beginPath();
    ctx.ellipse(e.r * 0.48, 0, e.r * 0.13, e.r * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#2b0516";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(e.r * 0.08, -e.r * 0.52);
    ctx.lineTo(e.r * 0.62, -e.r * 0.34);
    ctx.stroke();
  } else if (e.kind === "serafim") {
    // Serafim corrompido: asas de luz, auréola quebrada e núcleo dourado.
    const flap = Math.sin(t * 7.5) * 0.32;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(-e.r * 0.25, side * e.r * 0.4);
        ctx.rotate(side * (2.2 + i * 0.3 + flap * (1 - i * 0.15)));
        ctx.fillStyle = i % 2 ? "rgba(255,243,214,0.92)" : "rgba(255,225,150,0.9)";
        ctx.strokeStyle = "rgba(184,140,40,0.8)";
        ctx.lineWidth = 1.8;
        const len = e.r * (1.9 - i * 0.28);
        ctx.beginPath();
        ctx.ellipse(len / 2, 0, len / 2, e.r * (0.3 - i * 0.04), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.35, 3, 0, 0, e.r * 1.15);
    grad.addColorStop(0, flash ? "#ffffff" : "#fffdf4");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r * 0.92, t * 0.9, 0.06, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    // Auréola quebrada flutuando
    ctx.save();
    ctx.translate(-e.r * 0.15, -e.r * 1.28 + Math.sin(t * 3.4) * 3);
    ctx.rotate(Math.sin(t * 2.2) * 0.22);
    ctx.strokeStyle = "#ffd76a";
    ctx.shadowColor = "#ffc24d";
    ctx.shadowBlur = sb(13);
    ctx.lineWidth = e.r * 0.13;
    ctx.beginPath();
    ctx.ellipse(0, 0, e.r * 0.52, e.r * 0.2, 0, 0.35, Math.PI * 1.72);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = `rgba(255,194,77,${0.75 + Math.sin(t * 6) * 0.25})`;
    ctx.beginPath();
    ctx.arc(0, 0, e.r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#4a3805";
    ctx.beginPath();
    ctx.arc(e.r * 0.55, -e.r * 0.3, 3.8, 0, Math.PI * 2);
    ctx.arc(e.r * 0.55, e.r * 0.3, 3.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (e.kind === "incubadora") {
    // Saco de ovos parado: barriga translúcida cheia de ovinhos pulsando,
    // raizinhas grudadas no ágar. Dá pra ler de longe: "vai até lá matar".
    const pulse = 1 + Math.sin(t * 3.2 + e.wob) * 0.045 + (e.telegraphT > 0 ? Math.sin(t * 22) * 0.05 : 0);
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + e.wob;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * e.r * 0.72, Math.sin(a) * e.r * 0.72);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.35) * e.r * 1.12, Math.sin(a + 0.35) * e.r * 1.12,
        Math.cos(a + 0.55) * e.r * 1.34, Math.sin(a + 0.55) * e.r * 1.34,
      );
      ctx.stroke();
    }
    const grad = ctx.createRadialGradient(-e.r * 0.35, -e.r * 0.4, 3, 0, 0, e.r * 1.25);
    grad.addColorStop(0, flash ? "#ffffff" : "#f6dcff");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    ctx.globalAlpha *= 0.94;
    blobPath(ctx, 0, 0, e.r * pulse, t * 0.5, 0.05, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.globalAlpha = Math.min(1, ctx.globalAlpha / 0.94);
    ctx.strokeStyle = "rgba(110,40,150,0.65)";
    ctx.lineWidth = 3;
    ctx.stroke();
    // Ovinhos dentro da barriga, cada um no seu ritmo
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + e.wob;
      const d = e.r * (0.28 + (i % 3) * 0.24);
      const er = e.r * (0.17 + Math.sin(t * 4 + i * 1.7) * 0.025);
      ctx.fillStyle = i % 2 ? "rgba(255,240,255,0.92)" : "rgba(255,190,240,0.92)";
      ctx.beginPath();
      ctx.ellipse(Math.cos(a) * d, Math.sin(a) * d, er * 0.82, er, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(140,60,184,0.75)";
      ctx.beginPath();
      ctx.arc(Math.cos(a) * d, Math.sin(a) * d, er * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }
    // Olhinhos sonolentos de mãe chocando
    ctx.rotate(targetAngle);
    ctx.strokeStyle = "#3c1450";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(e.r * 0.62, side * e.r * 0.3, e.r * 0.13, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
  } else if (e.kind === "fujao") {
    // Atirador covarde: corpo magrelo inclinado pra fuga, olho enorme
    // olhando pra trás (pro jogador) e canhão de esporo na boca.
    ctx.rotate(targetAngle);
    // Perninhas correndo
    ctx.strokeStyle = s.deep;
    ctx.lineWidth = 3.6;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const bx = (i - 1) * e.r * 0.42 - e.r * 0.15;
        const stride = Math.sin(t * 17 + i * 2.1 + (side > 0 ? Math.PI : 0)) * e.r * 0.34;
        ctx.beginPath();
        ctx.moveTo(bx, side * e.r * 0.5);
        ctx.lineTo(bx + stride, side * e.r * 1.08);
        ctx.stroke();
      }
    }
    const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.35, 3, 0, 0, e.r * 1.2);
    grad.addColorStop(0, flash ? "#ffffff" : "#dcf6ff");
    grad.addColorStop(0.55, body);
    grad.addColorStop(1, s.deep);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(-e.r * 0.12, 0, e.r * 1.08, e.r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(20,90,130,0.6)";
    ctx.lineWidth = 2.6;
    ctx.stroke();
    // Canhão de esporo apontado pro jogador
    ctx.fillStyle = "#14506e";
    ctx.beginPath();
    ctx.roundRect(e.r * 0.55, -e.r * 0.2, e.r * 0.72, e.r * 0.4, e.r * 0.16);
    ctx.fill();
    ctx.fillStyle = e.telegraphT > 0 ? "#ffe14d" : "#0a2a3c";
    ctx.beginPath();
    ctx.ellipse(e.r * 1.27, 0, e.r * 0.13, e.r * 0.19, 0, 0, Math.PI * 2);
    ctx.fill();
    // Olhão assustado olhando pra trás + gotas de suor
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(e.r * 0.28, -e.r * 0.42, e.r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0a2a3c";
    ctx.beginPath();
    ctx.arc(e.r * 0.4, -e.r * 0.42, e.r * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(160,230,255,0.95)";
    for (let i = 0; i < 3; i++) {
      const sx = -e.r * (0.7 + ((t * 1.6 + i * 0.37) % 1) * 0.9);
      const sy = -e.r * (0.55 + i * 0.3) + Math.sin(t * 9 + i * 2) * 3;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 3.2, 4.6, 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (e.kind === "pavio") {
    // Bomba ambulante: corpo escuro rachando luz laranja, pavio com
    // faísca em cima. No fim do pavio (telegraph) pisca branco/vermelho
    // e mostra o raio da explosão — impossível não entender.
    const lit = e.telegraphT > 0;
    if (lit) {
      ctx.strokeStyle = `rgba(255,90,40,${0.5 + Math.sin(t * 18) * 0.3})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([10, 9]);
      ctx.beginPath();
      ctx.arc(0, 0, e.elite ? 165 : 140, t * 1.5, t * 1.5 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const blink = lit && Math.sin(t * 26) > 0;
    const grad = ctx.createRadialGradient(-e.r * 0.35, -e.r * 0.4, 3, 0, 0, e.r * 1.2);
    grad.addColorStop(0, flash || blink ? "#ffffff" : "#8a6a5a");
    grad.addColorStop(0.55, blink ? "#ff5c3c" : body);
    grad.addColorStop(1, s.deep);
    blobPath(ctx, 0, 0, e.r * (lit ? 1 + Math.sin(t * 20) * 0.05 : 1), t * 1.1, 0.07, e.wob);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = "rgba(30,18,12,0.8)";
    ctx.lineWidth = 3;
    ctx.stroke();
    // Rachaduras brilhando de dentro pra fora
    ctx.strokeStyle = `rgba(255,${lit ? 120 : 170},60,${lit ? 0.95 : 0.75})`;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    for (let i = 0; i < 5; i++) {
      const a = i * 1.35 + e.wob;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * e.r * 0.18, Math.sin(a) * e.r * 0.18);
      ctx.lineTo(Math.cos(a + 0.3) * e.r * 0.55, Math.sin(a + 0.3) * e.r * 0.55);
      ctx.lineTo(Math.cos(a - 0.15) * e.r * 0.88, Math.sin(a - 0.15) * e.r * 0.88);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(255,190,70,${0.8 + Math.sin(t * (lit ? 18 : 6)) * 0.2})`;
    ctx.beginPath();
    ctx.arc(0, 0, e.r * 0.24, 0, Math.PI * 2);
    ctx.fill();
    // Pavio com faísca
    ctx.strokeStyle = "#c8a878";
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(0, -e.r * 0.92);
    ctx.quadraticCurveTo(e.r * 0.3, -e.r * 1.35, e.r * 0.62, -e.r * 1.42);
    ctx.stroke();
    sparkle(ctx, e.r * 0.66, -e.r * 1.46, lit ? 11 : 8, "#ffe14d");
    // Olhos arregalados de quem sabe o que vai acontecer
    ctx.rotate(targetAngle);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(e.r * 0.5, -e.r * 0.34, e.r * 0.2, 0, Math.PI * 2);
    ctx.arc(e.r * 0.5, e.r * 0.34, e.r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2b1005";
    ctx.beginPath();
    ctx.arc(e.r * 0.58, -e.r * 0.34, e.r * 0.1, 0, Math.PI * 2);
    ctx.arc(e.r * 0.58, e.r * 0.34, e.r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // esporo
    blobPath(ctx, 0, 0, e.r, t * 2, 0.12, e.wob);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.fillStyle = s.deep;
    ctx.beginPath();
    ctx.arc(0, 0, e.r * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Acessório característico da espécie/chefão por cima do corpo.
  drawSpeciesAccessory(ctx, e.kind, e.gen, e.r, t);
  drawEnemyOverlays(ctx, e, t);
  ctx.restore();

  drawEnemyHpBar(ctx, e);
}



// Overlays que valem pro sprite e pro desenho de reserva: elite,
// escudo do protetor, congelado e chamas de queimadura.
// (ctx já transladado pra posição do bicho.)
function drawEnemyOverlays(ctx: CanvasRenderingContext2D, e: Enemy, t: number) {
  // Elite: golden ring + crown, worth a fortune in coins and DNA.
  if (e.elite) {
    ctx.strokeStyle = `rgba(255,194,77,${0.75 + Math.sin(t * 6) * 0.25})`;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(0, 0, e.r * 1.28, t * 2, t * 2 + Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffc24d";
    ctx.strokeStyle = "#b87a14";
    ctx.lineWidth = 1.6;
    const cw = e.r * 0.85;
    const cy = -e.r * 1.52;
    ctx.beginPath();
    ctx.moveTo(-cw / 2, cy + 10);
    ctx.lineTo(-cw / 2, cy - 4);
    ctx.lineTo(-cw / 4, cy + 4);
    ctx.lineTo(0, cy - 12);
    ctx.lineTo(cw / 4, cy + 4);
    ctx.lineTo(cw / 2, cy - 4);
    ctx.lineTo(cw / 2, cy + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Protetor shield bubble on protected allies
  if (e.shieldT > 0 && e.kind !== "protetor") {
    ctx.strokeStyle = `rgba(255,225,77,${0.65 + Math.sin(t * 6) * 0.25})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, e.r * 1.32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,225,77,0.1)";
    ctx.beginPath();
    ctx.arc(0, 0, e.r * 1.32, 0, Math.PI * 2);
    ctx.fill();
  }
  // Frozen shell
  if (e.stunT > 0.05) {
    ctx.fillStyle = "rgba(190,238,255,0.38)";
    ctx.strokeStyle = "rgba(230,250,255,0.9)";
    ctx.lineWidth = 2.4;
    blobPath(ctx, 0, 0, e.r * 1.14, 0, 0.05, e.wob);
    ctx.fill();
    ctx.stroke();
    sparkle(ctx, e.r * 0.5, -e.r * 0.7, 6, "#ffffff");
  }
  // Burning flames
  if (e.burnT > 0) {
    drawFlame(ctx, -e.r * 0.4, e.r * 0.4, e.r * 0.34, t, e.wob);
    drawFlame(ctx, e.r * 0.35, e.r * 0.45, e.r * 0.4, t, e.wob + 2);
  }
}

function drawEnemyHpBar(ctx: CanvasRenderingContext2D, e: Enemy) {
  // HP bar for tougher enemies
  if (e.maxHp > 60 && e.hp < e.maxHp && e.kind !== "boss") {
    const w = e.r * 1.7;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.beginPath();
    ctx.roundRect(e.x - w / 2, e.y - e.r - 16, w, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = "#ff8a5c";
    ctx.beginPath();
    ctx.roundRect(e.x - w / 2, e.y - e.r - 16, w * Math.max(0, e.hp / e.maxHp), 5, 2.5);
    ctx.fill();
  }
}

// =====================================================================
// MAPA redesenhado no cartoon novo: placa de Petri de vidro sobre a
// bancada do laboratório, colônias de ágar com volume, decoração de
// cada tema bem maior e legível, borda com marcações de medição e
// faixa de perigo. Perigos continuam por cima, sem competir com o fundo.
// =====================================================================
const MAP_COLONIES: { x: number; y: number; r: number; seed: number }[] = [];
{
  let seed = 987654;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * (ARENA_R - 130);
    MAP_COLONIES.push({
      x: Math.cos(a) * d, y: Math.sin(a) * d,
      r: 55 + rnd() * 150, seed: rnd() * 10,
    });
  }
}

function drawCartoonMap(
  ctx: CanvasRenderingContext2D,
  map: (typeof MAPS)[number],
  camX: number, camY: number, w: number, h: number, wallT: number,
  focus: Player | undefined,
) {
  // Bancada do laboratório fora da placa: azulejo escuro + brilho.
  const bench = ctx.createRadialGradient(camX, camY, 80, camX, camY, Math.max(w, h) * 0.85);
  bench.addColorStop(0, map.bg[0]);
  bench.addColorStop(0.6, map.bg[1]);
  bench.addColorStop(1, map.bg[2]);
  ctx.fillStyle = bench;
  ctx.fillRect(camX - w / 2 - 40, camY - h / 2 - 40, w + 80, h + 80);
  ctx.strokeStyle = "rgba(255,255,255,0.045)";
  ctx.lineWidth = 2;
  const tile = 150;
  ctx.beginPath();
  for (let gx = Math.floor((camX - w / 2) / tile) * tile; gx < camX + w / 2 + tile; gx += tile) {
    ctx.moveTo(gx, camY - h / 2 - 40);
    ctx.lineTo(gx, camY + h / 2 + 40);
  }
  for (let gy = Math.floor((camY - h / 2) / tile) * tile; gy < camY + h / 2 + tile; gy += tile) {
    ctx.moveTo(camX - w / 2 - 40, gy);
    ctx.lineTo(camX + w / 2 + 40, gy);
  }
  ctx.stroke();

  // Sombra da placa na bancada + vidro externo.
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.beginPath();
  ctx.ellipse(26, 44, ARENA_R + 92, ARENA_R + 78, 0, 0, Math.PI * 2);
  ctx.fill();
  const glass = ctx.createRadialGradient(-ARENA_R * 0.4, -ARENA_R * 0.45, 120, 0, 0, ARENA_R + 90);
  glass.addColorStop(0, "rgba(220,248,255,0.34)");
  glass.addColorStop(0.82, "rgba(160,220,240,0.16)");
  glass.addColorStop(1, "rgba(120,190,220,0.3)");
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R + 84, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#060d12";
  ctx.lineWidth = 7;
  ctx.stroke();

  // Ágar com volume: gradiente, colônias grandes suaves, rachaduras.
  const agar = ctx.createRadialGradient(-ARENA_R * 0.34, -ARENA_R * 0.38, 90, 0, 0, ARENA_R);
  agar.addColorStop(0, map.agar[0]);
  agar.addColorStop(0.55, map.agar[1]);
  agar.addColorStop(1, map.agar[2]);
  ctx.fillStyle = agar;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R, 0, Math.PI * 2);
  ctx.clip();
  for (const c of MAP_COLONIES) {
    if (Math.abs(c.x - camX) > w / 2 + c.r + 60 || Math.abs(c.y - camY) > h / 2 + c.r + 60) continue;
    const grad = ctx.createRadialGradient(c.x - c.r * 0.3, c.y - c.r * 0.35, c.r * 0.1, c.x, c.y, c.r);
    grad.addColorStop(0, `rgba(${map.speckA},0.20)`);
    grad.addColorStop(0.75, `rgba(${map.speckA},0.07)`);
    grad.addColorStop(1, `rgba(${map.speckA},0)`);
    ctx.fillStyle = grad;
    blobPath(ctx, c.x, c.y, c.r, wallT * 0.12, 0.09, c.seed);
    ctx.fill();
    ctx.strokeStyle = `rgba(${map.speckA},0.13)`;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  // Grade de medição da placa, bem discreta.
  ctx.strokeStyle = "rgba(6,24,32,0.13)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let gx = Math.floor((camX - w / 2) / 190) * 190; gx < camX + w / 2 + 190; gx += 190) {
    ctx.moveTo(gx, camY - h / 2 - 30);
    ctx.lineTo(gx, camY + h / 2 + 30);
  }
  for (let gy = Math.floor((camY - h / 2) / 190) * 190; gy < camY + h / 2 + 190; gy += 190) {
    ctx.moveTo(camX - w / 2 - 30, gy);
    ctx.lineTo(camX + w / 2 + 30, gy);
  }
  ctx.stroke();
  // Bolhas cartoon com brilho (poucas, grandes, sem virar gosma).
  let bi = 0;
  for (const b of BUBBLES) {
    bi += 1;
    if (bi % 4 !== 0) continue;
    if (Math.abs(b.x - camX) > w / 2 + 70 || Math.abs(b.y - camY) > h / 2 + 70) continue;
    const rr = b.r * 0.85 + 5;
    ctx.fillStyle = `rgba(${map.bubble},${b.a + 0.05})`;
    ctx.strokeStyle = `rgba(${map.bubble},${b.a + 0.16})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(b.x, b.y, rr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.beginPath();
    ctx.ellipse(b.x - rr * 0.36, b.y - rr * 0.42, rr * 0.2, rr * 0.11, -0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const s of SPECKS) {
    if (Math.abs(s.x - camX) > w / 2 + 30 || Math.abs(s.y - camY) > h / 2 + 30) continue;
    ctx.fillStyle = s.hue > 0.72 ? `rgba(${map.speckB},0.55)` : `rgba(${map.speckA},0.34)`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r + 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  // Decoração do tema, maior e com contorno (leitura de jogo, não ruído).
  if (map.deco !== "none") {
    let di = 0;
    for (const b of BUBBLES) {
      di += 1;
      if (di % 5 !== 0) continue;
      if (Math.abs(b.x - camX) > w / 2 + 110 || Math.abs(b.y - camY) > h / 2 + 110) continue;
      const seed = di * 1.37;
      ctx.save();
      ctx.translate(b.x, b.y);
      if (map.deco === "flowers") {
        const colors = ["#ff8ad8", "#ffffff", "#ffc24d", "#c792ff"];
        ctx.fillStyle = colors[di % colors.length]!;
        ctx.strokeStyle = "rgba(10,20,16,0.55)";
        ctx.lineWidth = 2.4;
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + seed + Math.sin(wallT * 1.6 + seed) * 0.08;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * 17, Math.sin(a) * 17, 13, 9, a, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = "#ffe14d";
        ctx.beginPath();
        ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (map.deco === "lava") {
        const pulse = 0.75 + Math.sin(wallT * 2.4 + seed * 3) * 0.25;
        ctx.shadowColor = "#ff6a2a";
        ctx.shadowBlur = sb(22 * pulse);
        ctx.fillStyle = `rgba(255,${Math.round(90 + pulse * 70)},30,${0.55 + pulse * 0.3})`;
        blobPath(ctx, 0, 0, 30 + (di % 4) * 11, wallT * 0.7, 0.24, seed);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(255,200,110,0.85)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-26, 8);
        ctx.lineTo(-6, -4);
        ctx.lineTo(10, 7);
        ctx.lineTo(28, -8);
        ctx.stroke();
      } else if (map.deco === "stars") {
        const tw = 0.6 + Math.abs(Math.sin(wallT * 2.8 + seed * 4)) * 1.1;
        sparkle(ctx, 0, 0, 13 * tw, di % 4 === 0 ? "#8afff0" : "#e8d5ff");
        sparkle(ctx, 30, 18, 7 * tw, "#ffffff");
      } else if (map.deco === "crystals") {
        ctx.rotate(seed);
        for (const [ox, hh] of [[-18, 38], [0, 56], [18, 32]] as const) {
          const grad = ctx.createLinearGradient(ox, -hh, ox, 12);
          grad.addColorStop(0, "rgba(240,252,255,0.95)");
          grad.addColorStop(1, "rgba(120,200,240,0.75)");
          ctx.fillStyle = grad;
          ctx.strokeStyle = "rgba(10,30,44,0.6)";
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(ox - 11, 12);
          ctx.lineTo(ox, -hh);
          ctx.lineTo(ox + 11, 12);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      } else if (map.deco === "honey") {
        const hr = 34 + (di % 3) * 10;
        ctx.fillStyle = "rgba(255,190,80,0.16)";
        ctx.strokeStyle = "rgba(255,214,120,0.55)";
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
          const px = Math.cos(a) * hr;
          const py = Math.sin(a) * hr;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "rgba(255,230,160,0.5)";
        ctx.beginPath();
        ctx.arc(-hr * 0.3, -hr * 0.32, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (map.deco === "toxic") {
        const pulse = 1 + Math.sin(wallT * 3.4 + seed * 5) * 0.16;
        ctx.fillStyle = "rgba(140,255,70,0.2)";
        ctx.strokeStyle = "rgba(170,255,110,0.7)";
        ctx.lineWidth = 3.2;
        blobPath(ctx, 0, 0, 30 * pulse, wallT * 0.9, 0.16, seed);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "rgba(220,255,170,0.8)";
        for (const [ox, oy, rr] of [[-10, -8, 6], [9, 4, 4.4], [2, -16, 3.4]] as const) {
          ctx.beginPath();
          ctx.arc(ox, oy + Math.sin(wallT * 4 + seed + ox) * 2.4, rr, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (map.deco === "waves") {
        ctx.strokeStyle = "rgba(190,235,255,0.55)";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        for (let row = 0; row < 3; row++) {
          ctx.beginPath();
          for (let k = 0; k <= 5; k++) {
            const px = -42 + k * 17;
            const py = row * 19 - 18 + Math.sin(wallT * 2.2 + seed + k * 1.4) * 4.5;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }
  // Vinheta interna: borda do ágar mais funda, centro legível.
  const vin = ctx.createRadialGradient(0, 0, ARENA_R * 0.55, 0, 0, ARENA_R);
  vin.addColorStop(0, "rgba(0,0,0,0)");
  vin.addColorStop(1, "rgba(0,0,0,0.34)");
  ctx.fillStyle = vin;
  ctx.fillRect(-ARENA_R, -ARENA_R, ARENA_R * 2, ARENA_R * 2);
  ctx.restore();

  // Borda de vidro cartoon: contorno preto, faixa do tema, brilho e
  // marcações de medição como placa de laboratório de verdade.
  ctx.strokeStyle = map.rimGlow;
  ctx.lineWidth = 34;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R + 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#060d12";
  ctx.lineWidth = 17;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R + 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = map.rim;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R + 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R + 20, Math.PI * 1.08, Math.PI * 1.52);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R + 20, Math.PI * 0.14, Math.PI * 0.3);
  ctx.stroke();
  ctx.strokeStyle = "rgba(8,24,32,0.65)";
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const len = i % 6 === 0 ? 30 : 16;
    ctx.moveTo(Math.cos(a) * (ARENA_R + 30), Math.sin(a) * (ARENA_R + 30));
    ctx.lineTo(Math.cos(a) * (ARENA_R + 30 + len), Math.sin(a) * (ARENA_R + 30 + len));
  }
  ctx.stroke();
  // Faixa de perigo listrada num trecho da borda (identidade do lab).
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R + 58, Math.PI * 0.32, Math.PI * 0.52);
  ctx.strokeStyle = "#ffc24d";
  ctx.lineWidth = 15;
  ctx.stroke();
  ctx.setLineDash([26, 26]);
  ctx.strokeStyle = "#0a1418";
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_R + 58, Math.PI * 0.32, Math.PI * 0.52);
  ctx.stroke();
  ctx.restore();
  if (focus && Math.hypot(focus.x, focus.y) > ARENA_R - 190) {
    ctx.strokeStyle = `rgba(255,92,92,${0.4 + Math.sin(wallT * 6) * 0.22})`;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_R - 5, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// ---- minimap: whole dish at a glance (enemies, food/DNA, heals, players) ----
export interface MinimapDot { x: number; y: number; kind?: string; elite?: boolean }
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: {
    arenaR: number;
    self: { x: number; y: number; facing: number } | null;
    players: { x: number; y: number; down?: boolean; score?: number }[];
    enemies: MinimapDot[];
    foods: { x: number; y: number; v?: number }[];
    heals: { x: number; y: number }[];
    wallT: number;
    top?: number;
  },
) {
  const size = Math.max(96, Math.min(148, w * 0.34));
  const cx = w - size / 2 - 10;
  const cy = (opts.top ?? 118) + size / 2;
  if (cy + size / 2 > h - 8) return;
  const scale = (size / 2 - 5) / opts.arenaR;
  const px = (x: number) => cx + x * scale;
  const py = (y: number) => cy + y * scale;
  ctx.save();
  // dish disc
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(4,26,34,0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(140,240,210,0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.clip();
  // camera viewport
  if (opts.self) {
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 1;
    ctx.strokeRect(px(opts.self.x - w / 2), py(opts.self.y - h / 2), w * scale, h * scale);
  }
  // food / DNA: golden crumbs
  ctx.fillStyle = "rgba(255,194,77,0.85)";
  for (const f of opts.foods) {
    ctx.beginPath();
    ctx.arc(px(f.x), py(f.y), (f.v ?? 1) >= 3 ? 2.4 : 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // heals: green pulsing crosses
  for (const hd of opts.heals) {
    const r = 3.4 + Math.sin(opts.wallT * 6) * 1.1;
    ctx.strokeStyle = "#3ce88a";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(px(hd.x) - r, py(hd.y));
    ctx.lineTo(px(hd.x) + r, py(hd.y));
    ctx.moveTo(px(hd.x), py(hd.y) - r);
    ctx.lineTo(px(hd.x), py(hd.y) + r);
    ctx.stroke();
  }
  // enemies: red, boss magenta + big, elite gold ring
  for (const e of opts.enemies) {
    if (e.kind === "boss") {
      ctx.fillStyle = "#ff2e88";
      ctx.shadowColor = "#ff2e88";
      ctx.shadowBlur = sb(8);
      ctx.beginPath();
      ctx.arc(px(e.x), py(e.y), 5.5 + Math.sin(opts.wallT * 5) * 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      // Anti-círculo no minimapa: incubadora roxa maior, pavio laranja
      // pulsante, fujão ciano — pra você saber onde precisa ir.
      const special =
        e.kind === "incubadora" ? { c: "#e8a8ff", r: 3.8 }
        : e.kind === "pavio" ? { c: "#ff9a3c", r: 3 + Math.sin(opts.wallT * 10) * 0.9 }
        : e.kind === "fujao" ? { c: "#7ae0ff", r: 2.8 }
        : null;
      ctx.fillStyle = special?.c ?? "rgba(255,84,84,0.92)";
      ctx.beginPath();
      ctx.arc(px(e.x), py(e.y), special?.r ?? 2.3, 0, Math.PI * 2);
      ctx.fill();
      if (e.elite) {
        ctx.strokeStyle = "#ffc24d";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px(e.x), py(e.y), 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
  // other players: blue (arena rivals purple-ish, bigger = more score)
  for (const pl of opts.players) {
    const r = pl.score !== undefined ? Math.min(6, 2.6 + Math.sqrt(pl.score) * 0.16) : 3.6;
    ctx.fillStyle = pl.down ? "rgba(255,92,92,0.9)" : "#38c8ff";
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(px(pl.x), py(pl.y), r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // self: white-ringed green with facing tick
  if (opts.self) {
    const sx = px(opts.self.x);
    const sy = py(opts.self.y);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(opts.self.facing) * 10, sy + Math.sin(opts.self.facing) * 10);
    ctx.stroke();
    ctx.fillStyle = "#2ee6a8";
    ctx.beginPath();
    ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
  // legend
  ctx.save();
  ctx.font = '700 9px "Ameba Cond", sans-serif';
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(230,255,245,0.75)";
  ctx.fillText(tr("🔴 bicho · 🟡 comida · ✚ vida"), cx, cy + size / 2 + 12);
  ctx.restore();
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: GameState,
  focusIdx: number,
  wallT: number,
) {
  const focus = state.players[focusIdx] ?? state.players[0];
  const camX = focus?.x ?? 0;
  const camY = focus?.y ?? 0;
  const shakeMul = renderOpts.reduceFlash ? 0.22 : 1;
  const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake * shakeMul : 0;
  const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake * shakeMul : 0;
  const map = MAPS[state.map] ?? MAPS[0]!;

  ctx.save();
  ctx.translate(w / 2 - camX + shakeX, h / 2 - camY + shakeY);
  const t = state.t;

  drawCartoonMap(ctx, map, camX, camY, w, h, wallT, focus);

  // Gosma puddles on the agar
  for (const pud of state.puddles) {
    if (Math.abs(pud.x - camX) > w / 2 + 160 || Math.abs(pud.y - camY) > h / 2 + 160) continue;
    const fade = Math.min(1, pud.life / Math.max(0.001, pud.maxLife) * 2.2);
    ctx.save();
    ctx.globalAlpha = 0.75 * fade * fxA();
    const lava = pud.kind === "fogo";
    blobPath(ctx, pud.x, pud.y, pud.r, wallT * 1.4, 0.09, pud.x * 0.01);
    ctx.fillStyle = lava ? "rgba(230,80,25,0.55)" : "rgba(90,200,40,0.5)";
    ctx.fill();
    ctx.strokeStyle = lava ? "rgba(255,170,80,0.9)" : "rgba(160,255,90,0.85)";
    ctx.lineWidth = 3;
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4 + pud.y * 0.01;
      const d = pud.r * (0.3 + (i % 3) * 0.22);
      const bx = pud.x + Math.cos(a) * d;
      const by = pud.y + Math.sin(a) * d;
      const br = 4 + Math.abs(Math.sin(wallT * 3.4 + i * 1.9)) * 7;
      ctx.fillStyle = lava ? "rgba(255,225,120,0.75)" : "rgba(200,255,150,0.65)";
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
    if (lava) {
      drawFlame(ctx, pud.x - pud.r * 0.35, pud.y + pud.r * 0.3, pud.r * 0.3, wallT, pud.x * 0.01);
      drawFlame(ctx, pud.x + pud.r * 0.3, pud.y + pud.r * 0.38, pud.r * 0.36, wallT, pud.y * 0.01);
    }
    ctx.restore();
  }

  // DNA: cristal desenhado, flutuando e pulsando (maior = vale mais).
  for (const g of state.gems) {
    if (Math.abs(g.x - camX) > w / 2 + 40 || Math.abs(g.y - camY) > h / 2 + 40) continue;
    const pulse = 1 + Math.sin(wallT * 5 + g.x * 0.05) * 0.14;
    const size = (g.v >= 3 ? 34 : g.v === 2 ? 28 : 23) * pulse;
    const bobY = Math.sin(wallT * 3.4 + g.y * 0.04) * 2.6;
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.ellipse(g.x, g.y + size * 0.42, size * 0.34, size * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!drawSprite(ctx, DNA_KEY, g.x, g.y + bobY, size, {
      rotation: Math.sin(wallT * 2.6 + g.x * 0.05) * 0.22,
    })) {
      ctx.save();
      ctx.translate(g.x, g.y + bobY);
      ctx.rotate(wallT * 1.8 + g.x);
      ctx.fillStyle = "#ffc24d";
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.4);
      ctx.lineTo(size * 0.28, 0);
      ctx.lineTo(0, size * 0.4);
      ctx.lineTo(-size * 0.28, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (g.v >= 2 && Math.sin(wallT * 6 + g.x) > 0.55) {
      sparkle(ctx, g.x + size * 0.4, g.y - size * 0.42 + bobY, 5.5, "#d8ffd0");
    }
  }

  // Healing droplets: green glowing drop with a white cross, impossible to
  // confuse with the golden DNA. Blinks before expiring.
  for (const hd of state.heals) {
    if (Math.abs(hd.x - camX) > w / 2 + 50 || Math.abs(hd.y - camY) > h / 2 + 50) continue;
    const blink = hd.life < 6 ? (Math.sin(wallT * 10) > 0 ? 1 : 0.25) : 1;
    const bobY = Math.sin(wallT * 3.6 + hd.x * 0.04) * 3;
    const pulse = 1 + Math.sin(wallT * 5.2 + hd.y * 0.05) * 0.14;
    ctx.save();
    ctx.globalAlpha = blink;
    ctx.translate(hd.x, hd.y + bobY);
    ctx.scale(pulse, pulse);
    // halo ring on the agar
    ctx.strokeStyle = "rgba(60,232,138,0.55)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 14 - bobY, 17 + Math.sin(wallT * 4) * 3, 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (spritesReady()) {
      drawSprite(ctx, HEAL_KEY, 0, -2, 44, {});
      sparkle(ctx, 14, -16, 5, "#ffd3e2");
      ctx.restore();
      continue;
    }
    ctx.shadowColor = "#3ce88a";
    ctx.shadowBlur = sb(16);
    const dropGrad = ctx.createRadialGradient(-4, -6, 2, 0, 0, 17);
    dropGrad.addColorStop(0, "#c8ffe2");
    dropGrad.addColorStop(0.45, "#3ce88a");
    dropGrad.addColorStop(1, "#0d9a5c");
    ctx.fillStyle = dropGrad;
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.quadraticCurveTo(13, -2, 12, 5);
    ctx.quadraticCurveTo(11, 16, 0, 16);
    ctx.quadraticCurveTo(-11, 16, -12, 5);
    ctx.quadraticCurveTo(-13, -2, 0, -19);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    const cs = 6.5;
    ctx.fillRect(-cs * 0.36, 2 - cs, cs * 0.72, cs * 2);
    ctx.fillRect(-cs, 2 - cs * 0.36, cs * 2, cs * 0.72);
    ctx.restore();
  }

  // Egg-bombs on the agar, pulsing faster as enemies approach.
  for (const mine of state.mines) {
    if (Math.abs(mine.x - camX) > w / 2 + 80 || Math.abs(mine.y - camY) > h / 2 + 80) continue;
    const near = state.enemies.some(
      (e) => e.hp > 0 && (e.x - mine.x) ** 2 + (e.y - mine.y) ** 2 < 150 * 150,
    );
    const pulse = 1 + Math.sin(wallT * (near ? 14 : 5)) * 0.13;
    ctx.save();
    ctx.translate(mine.x, mine.y);
    ctx.strokeStyle = near ? "rgba(255,92,92,0.75)" : "rgba(255,179,209,0.4)";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, 64, wallT * 1.6, wallT * 1.6 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(0, 13, 15, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.scale(pulse, pulse);
    const eggGrad = ctx.createRadialGradient(-4, -7, 2, 0, 0, 19);
    eggGrad.addColorStop(0, "#ffffff");
    eggGrad.addColorStop(0.6, "#ffe3f0");
    eggGrad.addColorStop(1, "#ff8ab8");
    ctx.fillStyle = eggGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 13.5, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ff8ab8";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = near ? "#ff2d55" : "#ff8ab8";
    for (const [ox, oy] of [[-5, -4], [5, 2], [-2, 8]] as const) {
      ctx.beginPath();
      ctx.arc(ox, oy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Meteor / bomb telegraphs: red circle filling up, rock falling in.
  for (const met of state.meteors) {
    if (Math.abs(met.x - camX) > w / 2 + 160 || Math.abs(met.y - camY) > h / 2 + 160) continue;
    const f = 1 - Math.max(0, met.t) / Math.max(0.01, met.total);
    const danger = met.from === "enemy";
    ctx.save();
    ctx.fillStyle = danger ? "rgba(255,60,60,0.16)" : "rgba(255,150,60,0.15)";
    ctx.beginPath();
    ctx.arc(met.x, met.y, met.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = danger ? "rgba(255,80,80,0.9)" : "rgba(255,170,80,0.9)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(met.x, met.y, met.r, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = danger ? "rgba(255,60,60,0.3)" : "rgba(255,150,60,0.3)";
    ctx.beginPath();
    ctx.arc(met.x, met.y, met.r * f, 0, Math.PI * 2);
    ctx.fill();
    // Falling rock with a fire trail
    const fallY = met.y - (1 - f) * 340;
    const fallX = met.x - (1 - f) * 120;
    const trail = ctx.createLinearGradient(fallX, fallY, fallX - 46, fallY - 130);
    trail.addColorStop(0, danger ? "rgba(255,140,60,0.9)" : "rgba(255,180,80,0.9)");
    trail.addColorStop(1, "rgba(255,90,30,0)");
    ctx.strokeStyle = trail;
    ctx.lineWidth = 13;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(fallX, fallY);
    ctx.lineTo(fallX - 46, fallY - 130);
    ctx.stroke();
    ctx.fillStyle = "#8a5a3a";
    ctx.beginPath();
    ctx.arc(fallX, fallY, 13 + f * 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffb84d";
    ctx.beginPath();
    ctx.arc(fallX - 4, fallY - 4, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Swipe arcs
  for (const s of state.swipes) {
    const a = Math.max(0, s.life / 0.18);
    ctx.save();
    ctx.globalAlpha = a * 0.85 * fxA();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 16 * a + 4;
    ctx.lineCap = "round";
    ctx.shadowColor = s.color;
    ctx.shadowBlur = sb(18);
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.range * (1.06 - a * 0.12), s.angle - 1.05, s.angle + 1.05);
    ctx.stroke();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.range * (1.06 - a * 0.12), s.angle - 0.95, s.angle + 0.95);
    ctx.stroke();
    ctx.restore();
  }

  // Mortes animadas (fantasma do sprite) + inimigos.
  updateDeathGhosts(state, wallT);
  drawDeathGhosts(ctx, wallT);
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    if (Math.abs(e.x - camX) > w / 2 + 160 || Math.abs(e.y - camY) > h / 2 + 160) continue;
    let nearest: Player | undefined;
    let bestD = Infinity;
    for (const p of state.players) {
      const d = (p.x - e.x) ** 2 + (p.y - e.y) ** 2;
      if (d < bestD) { bestD = d; nearest = p; }
    }
    const angle = nearest ? Math.atan2(nearest.y - e.y, nearest.x - e.x) : 0;
    // Shadow
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(e.x, e.y + e.r * 0.85, e.r * 0.95, e.r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    drawEnemy(ctx, e, t + e.wob, angle, Math.sqrt(bestD));
    // Anel de perigo só em chefão/elite: o sprite já tem contorno forte.
    ctx.save();
    if (e.kind === "boss") {
      ctx.strokeStyle = "rgba(255,60,60,0.8)";
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 10]);
      ctx.lineDashOffset = -wallT * 40;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r + 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (e.elite) {
      const affix = e.affix ? ELITE_AFFIX_BY_ID.get(e.affix) : undefined;
      ctx.strokeStyle = affix?.color ?? "#ffc24d";
      ctx.lineWidth = 3.4;
      ctx.setLineDash([10, 7]);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r + 9, wallT * 1.8, wallT * 1.8 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (affix) {
        ctx.font = '900 17px "Ameba Display", sans-serif';
        ctx.textAlign = "center";
        ctx.fillText(affix.icon, e.x, e.y - e.r - 14);
      }
    }
    ctx.restore();
  }

  // Mini-amebas guerreiras (Chamada do Enxame): sprite correndo e
  // socando, na cor do personagem dono pelo anel no chão.
  for (const ally of state.allies) {
    if (Math.abs(ally.x - camX) > w / 2 + 60 || Math.abs(ally.y - camY) > h / 2 + 60) continue;
    const owner = state.players[ally.owner];
    const ownerColor = (STRAINS[owner?.strain ?? 0] ?? STRAINS[0]!).color;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(ally.x, ally.y + 15, 15, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ownerColor;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(ally.x, ally.y + 15, 17 + Math.sin(wallT * 6 + ally.wob) * 2, 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    const bobA = Math.abs(Math.sin(wallT * 11 + ally.wob * 4)) * 4;
    if (!drawSprite(ctx, MINI_AMEBA_KEY, ally.x, ally.y - 6 - bobA, 44, {
      flip: ally.vx > 4,
      scaleY: 1 + Math.sin(wallT * 11 + ally.wob * 4) * 0.07,
      rotation: Math.sin(wallT * 7 + ally.wob) * 0.06,
    })) {
      ctx.fillStyle = ownerColor;
      blobPath(ctx, ally.x, ally.y, 15, wallT * 1.5, 0.12, ally.wob);
      ctx.fill();
    }
  }

  // Beams (Olho Laser, língua, salto quântico)
  for (const beam of state.beams) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, beam.life * 7) * fxA();
    ctx.shadowColor = beam.color;
    ctx.shadowBlur = sb(16);
    ctx.lineCap = "round";
    for (const [width, color] of [[7, beam.color], [2.6, "#ffffff"]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();
    }
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(beam.x2, beam.y2, 6 + Math.sin(wallT * 26) * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Projectiles
  for (const pr of state.projs) {
    ctx.save();
    if (pr.kind === "bumerangue") {
      ctx.translate(pr.x, pr.y);
      ctx.rotate(wallT * 22);
      ctx.shadowColor = "#f2d38a";
      ctx.shadowBlur = sb(12);
      ctx.fillStyle = "#f2d38a";
      ctx.strokeStyle = "rgba(150,110,40,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.quadraticCurveTo(0, -13, 17, 0);
      ctx.quadraticCurveTo(0, -4, -17, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (pr.kind === "bolha") {
      const wob = 1 + Math.sin(wallT * 9 + pr.x * 0.05) * 0.12;
      ctx.shadowColor = "#8ad8ff";
      ctx.shadowBlur = sb(13);
      ctx.fillStyle = "rgba(160,225,255,0.4)";
      ctx.strokeStyle = "rgba(230,250,255,0.95)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, 13 * wob, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.beginPath();
      ctx.arc(pr.x - 4.5, pr.y - 4.5, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,120,160,0.85)";
      ctx.beginPath();
      ctx.arc(pr.x + 3, pr.y + 3, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (pr.kind === "acido") {
      ctx.shadowColor = "#d8e83c";
      ctx.shadowBlur = sb(14);
      ctx.fillStyle = "#e8f46a";
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath();
      ctx.arc(pr.x - 2.5, pr.y - 2.5, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.shadowColor = "#ff5c5c";
      ctx.shadowBlur = sb(12);
      ctx.fillStyle = "#ff7a7a";
      blobPath(ctx, pr.x, pr.y, 8, wallT * 3, 0.18);
      ctx.fill();
      ctx.strokeStyle = "rgba(160,10,30,0.95)";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, 10.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Lightning
  for (const z of state.zaps) {
    const a = Math.max(0, z.life / 0.16);
    ctx.save();
    ctx.globalAlpha = a * fxA();
    ctx.shadowColor = "#ffe14d";
    ctx.shadowBlur = sb(16);
    for (const [width, color] of [[5, "#ffe14d"], [2, "#ffffff"]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      z.pts.forEach((pt, i) => {
        if (i === 0) {
          ctx.moveTo(pt.x, pt.y);
        } else {
          const prev = z.pts[i - 1]!;
          const mx = (prev.x + pt.x) / 2 + (Math.random() - 0.5) * 44;
          const my = (prev.y + pt.y) / 2 + (Math.random() - 0.5) * 44;
          ctx.lineTo(mx, my);
          ctx.lineTo(pt.x, pt.y);
        }
      });
      ctx.stroke();
    }
    ctx.restore();
  }

  // Expanding rings (rugido, cura, esporo explosion)
  for (const ring of state.rings) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, ring.life / 0.45) * fxA();
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = 7;
    ctx.shadowColor = ring.color;
    ctx.shadowBlur = sb(18);
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, ring.r * 0.94, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Colônia: fio de luz entre amebas próximas (bônus ativo).
  if (state.players.length > 1) {
    for (let i = 0; i < state.players.length; i++) {
      for (let j = i + 1; j < state.players.length; j++) {
        const a = state.players[i];
        const b = state.players[j];
        if (!a || !b || a.down || b.down) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > 270) continue;
        ctx.save();
        ctx.globalAlpha = (1 - d / 270) * 0.55 * fxA();
        ctx.strokeStyle = "#2ee6a8";
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 9]);
        ctx.lineDashOffset = -wallT * 46;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Players
  for (const p of state.players) {
    const stats = statsFor(p);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + stats.radius * 0.9, stats.radius * 0.95, stats.radius * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    // Contorno forte do jogador: você sempre se acha no meio do caos.
    ctx.save();
    ctx.strokeStyle = "rgba(2,20,26,0.75)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, stats.radius + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = p.idx === focusIdx ? "#ffffff" : "rgba(168,226,255,0.9)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, stats.radius + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    drawAmeba(ctx, p.x, p.y, stats.radius, p.facing, { ...p.muts, ...p.actives }, p.skin, t, {
      hurt: p.hurtT > 0,
      hurtT: p.hurtT,
      down: p.down,
      dashing: p.dashT > 0,
      shield: p.shieldT > 0,
      invis: p.invisT > 0,
      buff: p.buffT > 0,
      accessory: p.accessory,
      passives: p.passives,
      character: p.strain,
      // Pose de ataque só nos ~0,24s depois do golpe de verdade.
      // swipeT/spitT/zapT são cooldowns (>0 quase sempre): usá-los
      // aqui prendia o boneco na pose estática de ataque e o ciclo
      // de andar nunca aparecia dentro da partida. Dash também não
      // entra: impulsionar é andar bem rápido, perna mexendo.
      attacking: t - p.lastAttackT >= 0 && t - p.lastAttackT < 0.24,
      moving: Math.min(1, Math.hypot(p.vx, p.vy) / 230),
      speed: Math.hypot(p.vx, p.vy),
      vx: p.vx,
      vy: p.vy,
      entity: p,
    });
    // Name + level
    ctx.save();
    ctx.font = '700 13px "Ameba Display", sans-serif';
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(2,20,26,0.55)";
    const label = tf("{0} · Nv {1}", p.name, p.level);
    const tw = ctx.measureText(label).width;
    ctx.beginPath();
    ctx.roundRect(p.x - tw / 2 - 8, p.y - stats.radius - 34, tw + 16, 20, 10);
    ctx.fill();
    ctx.fillStyle = p.idx === 0 ? "#a8ffd9" : "#a8e2ff";
    ctx.fillText(label, p.x, p.y - stats.radius - 20);
    ctx.restore();
    if (p.down) {
      // Revive ring + SOS pulse
      ctx.save();
      ctx.strokeStyle = "rgba(255,92,92,0.9)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, stats.radius + 14 + Math.sin(wallT * 5) * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#2ee6a8";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, stats.radius + 14, -Math.PI / 2, -Math.PI / 2 + p.reviveP * Math.PI * 2);
      ctx.stroke();
      ctx.font = '800 15px "Ameba Display", sans-serif';
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffb3b3";
      ctx.fillText(tr("SOCORRO!"), p.x, p.y + stats.radius + 34);
      ctx.restore();
    }
  }

  // Sinais do coop: emote em bolha sobre a ameba de quem chamou;
  // ping (perigo/vem aqui) como anel pulsante no ponto marcado, com o
  // nome de quem chamou — parceiro acha o lugar sem precisar de chat.
  for (const sig of state.signals) {
    const def = SIGNAL_BY_ID.get(sig.kind);
    if (!def) continue;
    const owner = state.players[sig.player];
    const fade = Math.min(1, sig.life / 0.45);
    const born = Math.min(1, (sig.maxLife - sig.life) / 0.18);
    ctx.save();
    ctx.globalAlpha = fade;
    if (def.ping) {
      const pulse = 1 + Math.sin(wallT * 7) * 0.16;
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 4;
      ctx.shadowColor = def.color;
      ctx.shadowBlur = sb(16);
      ctx.beginPath();
      ctx.arc(sig.x, sig.y, 30 * pulse * born, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sig.x, sig.y, 44 * pulse * born, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.font = "30px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(def.icon, sig.x, sig.y + 4 + Math.sin(wallT * 5) * 4);
      ctx.font = '800 13px "Ameba Display", sans-serif';
      const label = owner ? `${owner.name} · ${tr(def.label)}` : tr(def.label);
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "rgba(2,20,26,0.72)";
      ctx.beginPath();
      ctx.roundRect(sig.x - tw / 2 - 8, sig.y + 34, tw + 16, 21, 10);
      ctx.fill();
      ctx.fillStyle = def.color;
      ctx.fillText(label, sig.x, sig.y + 49);
    } else if (owner) {
      const stats = statsFor(owner);
      const bx = owner.x + stats.radius * 0.85;
      const by = owner.y - stats.radius - 52 + Math.sin(wallT * 4.5 + sig.player) * 4;
      const pop = 0.6 + 0.4 * born;
      ctx.translate(bx, by);
      ctx.scale(pop, pop);
      ctx.fillStyle = "rgba(255,255,255,0.94)";
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 3;
      ctx.shadowColor = def.color;
      ctx.shadowBlur = sb(14);
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      // Rabinho da bolha apontando pra ameba.
      ctx.beginPath();
      ctx.moveTo(-12, 16);
      ctx.lineTo(-24, 34);
      ctx.lineTo(-2, 22);
      ctx.closePath();
      ctx.fillStyle = "rgba(255,255,255,0.94)";
      ctx.fill();
      ctx.font = "27px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(def.icon, 0, 10);
    }
    ctx.restore();
  }

  // Particles
  for (const pt of state.parts) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife) * fxA();
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Floating texts (números de dano podem desligar/encolher)
  for (const tx of state.texts) {
    if (tx.dmg && !renderOpts.damageNumbers) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, tx.life * 1.6);
    const dmgScale = tx.dmg ? renderOpts.damageSize : 1;
    ctx.font = tx.big
      ? `900 ${Math.round(26 * dmgScale)}px "Ameba Display", "Arial Black", sans-serif`
      : `800 ${Math.round(16 * dmgScale)}px "Ameba Display", "Arial Black", sans-serif`;
    ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(2,20,26,0.8)";
    ctx.lineWidth = 4;
    const shown = tr(tx.text);
    ctx.strokeText(shown, tx.x, tx.y);
    ctx.fillStyle = tx.color;
    ctx.fillText(shown, tx.x, tx.y);
    ctx.restore();
  }

  ctx.restore();

  // Partner off-screen arrow
  const partner = state.players.find((p) => p.idx !== focusIdx);
  if (partner && focus) {
    const sx = partner.x - camX + w / 2;
    const sy = partner.y - camY + h / 2;
    if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) {
      const a = Math.atan2(sy - h / 2, sx - w / 2);
      const ex = w / 2 + Math.cos(a) * (Math.min(w, h) / 2 - 46);
      const ey = h / 2 + Math.sin(a) * (Math.min(w, h) / 2 - 46);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(a);
      ctx.fillStyle = partner.down ? "#ff5c5c" : "#38c8ff";
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = sb(12);
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-10, -11);
      ctx.lineTo(-10, 11);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Ping fora da tela: seta na borda apontando pro ponto marcado, pra
  // parceiro longe saber pra onde correr (ou de onde fugir).
  for (const sig of state.signals) {
    const def = SIGNAL_BY_ID.get(sig.kind);
    if (!def?.ping) continue;
    const sx = sig.x - camX + w / 2;
    const sy = sig.y - camY + h / 2;
    if (sx >= -20 && sx <= w + 20 && sy >= -20 && sy <= h + 20) continue;
    const a = Math.atan2(sy - h / 2, sx - w / 2);
    const ex = w / 2 + Math.cos(a) * (Math.min(w, h) / 2 - 52);
    const ey = h / 2 + Math.sin(a) * (Math.min(w, h) / 2 - 52);
    ctx.save();
    ctx.globalAlpha = Math.min(1, sig.life / 0.45);
    ctx.translate(ex, ey);
    ctx.rotate(a);
    ctx.fillStyle = def.color;
    ctx.shadowColor = def.color;
    ctx.shadowBlur = sb(12);
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-11, -12);
    ctx.lineTo(-11, 12);
    ctx.closePath();
    ctx.fill();
    ctx.rotate(-a);
    ctx.font = "20px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(def.icon, 0, -18);
    ctx.restore();
  }

  // Vignette + low-hp pulse
  const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.72);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.42)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
  if (focus && !focus.down && focus.hp / focus.maxHp < 0.28) {
    ctx.fillStyle = `rgba(255,40,40,${(0.1 + Math.sin(wallT * 6) * 0.06) * (renderOpts.reduceFlash ? 0.4 : 1)})`;
    ctx.fillRect(0, 0, w, h);
  }
  drawMinimap(ctx, w, h, {
    arenaR: ARENA_R,
    self: focus ? { x: focus.x, y: focus.y, facing: focus.facing } : null,
    players: state.players
      .filter((p) => p.idx !== focusIdx)
      .map((p) => ({ x: p.x, y: p.y, down: p.down })),
    enemies: state.enemies
      .filter((e) => e.hp > 0)
      .map((e) => ({ x: e.x, y: e.y, kind: e.kind, elite: e.elite })),
    foods: state.gems.map((g) => ({ x: g.x, y: g.y, v: g.v })),
    heals: state.heals,
    wallT,
  });
}
