// Registro central de arte do jogo (sprites de verdade, cartoon adulto).
//
// COMO ADICIONAR ARTE NOVA (personagem, bicho, chefão, acessório, poder):
//   1. Gere/recorte o sprite transparente e salve em artes/<categoria>/<id>.webp
//      (biblioteca completa em artes/, com fontes e scripts de recorte).
//   2. Rode `python3 artes/montar-atlas.py` — ele empacota nos atlas de
//      client/src/assets/ e regenera atlas-data.ts com os retângulos.
//   3. Registre a chave aqui (CHARACTER_SPRITES / ENEMY_SPRITES /
//      BOSS_SPRITES) ou use a convenção acessorios/<id> e poderes/<id>,
//      que já funciona sem registro nenhum.
// Nenhuma outra parte do código precisa saber onde a arte mora.

import { SPRITE_RECTS, type SpriteRect } from "./atlas-data";
import atlasPersonagens from "./assets/atlas-personagens.webp";
import atlasBichos from "./assets/atlas-bichos.webp";
import atlasAcessorios from "./assets/atlas-acessorios.webp";
import atlasPoderes from "./assets/atlas-poderes.webp";
import atlasAnimacao from "./assets/atlas-animacao.webp";
import atlasPartes from "./assets/atlas-partes.webp";

export const ATLAS_URLS: Record<string, string> = {
  personagens: atlasPersonagens,
  bichos: atlasBichos,
  acessorios: atlasAcessorios,
  poderes: atlasPoderes,
  animacao: atlasAnimacao,
  partes: atlasPartes,
};
// Largura fixa do empacotador (artes/montar-atlas.py); altura sai dos retângulos.
export const ATLAS_W = 2048;
export function atlasHeight(atlas: string): number {
  let h = 0;
  for (const rect of Object.values(SPRITE_RECTS)) {
    if (rect.a === atlas) h = Math.max(h, rect.y + rect.h);
  }
  return h;
}

// Personagens jogáveis na ordem de STRAINS (game.ts), com poses de
// ataque (usar poder) e dano (apanhar) da folha de poses.
export const CHARACTER_SPRITES = [
  { base: "personagens/gronk", ataque: "poses/gronk-ataque", dano: "poses/gronk-dano" },
  { base: "personagens/brutus", ataque: "poses/brutus-ataque", dano: "poses/brutus-dano" },
  { base: "personagens/vex", ataque: "poses/vex-ataque", dano: "poses/vex-dano" },
  { base: "personagens/murk", ataque: "poses/murk-ataque", dano: "poses/murk-dano" },
  { base: "personagens/noctis", ataque: "poses/noctis-ataque", dano: "poses/noctis-dano" },
  { base: "personagens/astra", ataque: "poses/astra-ataque", dano: "poses/astra-dano" },
] as const;

// Chefões na ordem de BOSSES (gen 0..3). A pose de fúria é o mesmo
// desenho; a entrada de fase anima aura, escala e rugido por cima.
export const BOSS_SPRITES = [
  "chefoes/mafioso",
  "chefoes/pirata",
  "chefoes/rainha",
  "chefoes/caos",
] as const;

// Bichos comuns por EnemyKind (game.ts). Convenção: bichos/<kind>.
export const ENEMY_SPRITES: Record<string, string> = {
  bacteria: "bichos/bacteria",
  virus: "bichos/virus",
  paramecio: "bichos/paramecio",
  fungo: "bichos/fungo",
  nk: "bichos/nk",
  esporo: "bichos/esporo",
  caracol: "bichos/caracol",
  aguaviva: "bichos/aguaviva",
  sanguessuga: "bichos/sanguessuga",
  hidra: "bichos/hidra",
  artilheiro: "bichos/artilheiro",
  protetor: "bichos/protetor",
  fantasma: "bichos/fantasma",
  rotifero: "bichos/rotifero",
  bacteriofago: "bichos/bacteriofago",
  ourico: "bichos/ourico",
  lampreia: "bichos/lampreia",
  medusa: "bichos/medusa",
  escaravelho: "bichos/escaravelho",
  salamandra: "bichos/salamandra",
  espectro: "bichos/espectro",
  kraken: "bichos/kraken",
  serafim: "bichos/serafim",
  incubadora: "bichos/incubadora",
  fujao: "bichos/fujao",
  pavio: "bichos/pavio",
};

// Quadros de animação de bicho/chefão (artes/animacao/, gerados por
// artes/gerar-animacoes.py a partir do sprite base aprovado):
// passo-a/passo-b = ciclo de andar, ataque = pose de atacar do bicho.
// Convenção pelo nome do arquivo base, sem registro manual.
export const CHARACTER_NAMES = ["gronk", "brutus", "vex", "murk", "noctis", "astra"] as const;
export const BOSS_NAMES = ["mafioso", "pirata", "rainha", "caos"] as const;
export type AnimFrame = "passo-a" | "passo-b" | "ataque";
export const animSpriteKey = (nome: string, frame: AnimFrame) =>
  `animacao/${nome}-${frame}`;

// Ciclo de andar DESENHADO dos personagens jogáveis: 4 quadros por
// personagem (passo plantado, passagem com joelho levantado, passo
// oposto, passagem oposta), folhas em artes/fontes/andar-*.webp e
// recorte/alinhamento em artes/recortar-andar.py. Personagem novo:
// gerar a folha, rodar o recorte + montar-atlas e o ciclo já funciona
// por esta convenção de nome.
export const WALK_FRAME_COUNT = 4;
export const walkSpriteKey = (nome: string, frame: number) =>
  `animacao/${nome}-andar-${(frame % WALK_FRAME_COUNT) + 1}`;
// Pose de perfil desenhada do meio da virada esquerda<->direita
// (artes/recortar-virada.py): o giro mostra esta pose em vez de só
// espelhar a imagem.
export const turnSpriteKey = (nome: string) => `animacao/${nome}-virada`;

export const accessorySpriteKey = (id: string) => `acessorios/${id}`;
export const powerSpriteKey = (id: string) => `poderes/${id}`;
// Parte do corpo do modelo oficial (client/src/modelo.ts).
export const partSpriteKey = (id: string) => `partes/${id}`;
export const MINI_AMEBA_KEY = "mapas/mini-ameba";
export const DNA_KEY = "mapas/dna";
export const HEAL_KEY = "mapas/cura-gota";
export const COIN_KEY = "mapas/moeda";

export function spriteRect(key: string): SpriteRect | undefined {
  return SPRITE_RECTS[key];
}
export function hasSprite(key: string): boolean {
  return key in SPRITE_RECTS;
}

// ---- carregamento dos atlas (uma vez, sem rede externa: são arquivos
// do próprio pacote do jogo) ----
const images = new Map<string, HTMLImageElement>();
const ready = new Set<string>();
let started = false;

export function preloadSprites() {
  if (started || typeof Image === "undefined") return;
  started = true;
  for (const [nome, url] of Object.entries(ATLAS_URLS)) {
    const img = new Image();
    img.onload = () => ready.add(nome);
    img.src = url;
    images.set(nome, img);
    if (img.complete && img.naturalWidth > 0) ready.add(nome);
  }
}
preloadSprites();

export function spritesReady(): boolean {
  return ready.size >= Object.keys(ATLAS_URLS).length;
}
function atlasImage(nome: string): HTMLImageElement | null {
  const img = images.get(nome);
  return img && ready.has(nome) ? img : null;
}

// Silhueta tingida (flash de dano / veneno / gelo), em cache por sprite+cor.
const tintCache = new Map<string, HTMLCanvasElement>();
function tintedSprite(key: string, rect: SpriteRect, color: string): HTMLCanvasElement | null {
  const cacheKey = `${key}|${color}`;
  const hit = tintCache.get(cacheKey);
  if (hit) return hit;
  const img = atlasImage(rect.a);
  if (!img || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = rect.w;
  canvas.height = rect.h;
  const c = canvas.getContext("2d");
  if (!c) return null;
  c.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  c.globalCompositeOperation = "source-in";
  c.fillStyle = color;
  c.fillRect(0, 0, rect.w, rect.h);
  if (tintCache.size > 220) tintCache.clear();
  tintCache.set(cacheKey, canvas);
  return canvas;
}

export interface DrawSpriteOpts {
  flip?: boolean;
  alpha?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  // Flash de dano: desenha a silhueta nesta cor por cima (0..1 de força).
  flashColor?: string;
  flashAlpha?: number;
  // Âncora vertical: 0.5 = centro, 1 = pés no ponto (padrão do jogo).
  anchorY?: number;
  // Pivô da rotação em fração do tamanho, a partir do centro
  // (-0.5..0.5): a peça gira pelo ponto de encaixe (punho da arma,
  // soquete da cauda, topo da capa) em vez de girar pelo centro e
  // descolar do corpo. Coordenada local do sprite: o flip espelha.
  pivotX?: number;
  pivotY?: number;
}

// Desenha o sprite centrado em (cx, cy) com a altura pedida, mantendo a
// proporção. Retorna false se o atlas ainda não carregou (quem chama
// usa o desenho procedural de reserva nesse primeiro instante).
export function drawSprite(
  ctx: CanvasRenderingContext2D,
  key: string,
  cx: number,
  cy: number,
  height: number,
  opts: DrawSpriteOpts = {},
): boolean {
  const rect = SPRITE_RECTS[key];
  if (!rect) return false;
  const img = atlasImage(rect.a);
  if (!img) return false;
  const w = height * (rect.w / rect.h);
  const anchorY = opts.anchorY ?? 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  if (opts.rotation) ctx.rotate(opts.rotation);
  ctx.scale((opts.flip ? -1 : 1) * (opts.scaleX ?? 1), opts.scaleY ?? 1);
  if (opts.pivotX || opts.pivotY) {
    ctx.translate(-(opts.pivotX ?? 0) * w, -(opts.pivotY ?? 0) * height);
  }
  if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
  ctx.drawImage(
    img, rect.x, rect.y, rect.w, rect.h,
    -w / 2, -height * anchorY, w, height,
  );
  if (opts.flashColor && (opts.flashAlpha ?? 0) > 0) {
    const tint = tintedSprite(key, rect, opts.flashColor);
    if (tint) {
      ctx.globalAlpha *= opts.flashAlpha ?? 1;
      ctx.drawImage(tint, -w / 2, -height * anchorY, w, height);
    }
  }
  ctx.restore();
  return true;
}

export function spriteAspect(key: string): number {
  const rect = SPRITE_RECTS[key];
  return rect ? rect.w / rect.h : 1;
}
