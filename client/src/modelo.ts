// =====================================================================
// MODELO OFICIAL DE PERSONAGEM + PARTES DO CORPO (mecânica aprovada
// pelo Julio nos mockups de 2026-12-27, artes/referencias/mockup-*.webp)
//
// A regra do jogo: poder NÃO gruda membro novo no boneco — ele
// SUBSTITUI a parte do corpo dele. 1º poder de braço troca um braço,
// 2º troca o outro, 3º em diante vira braço extra da mochilinha nas
// costas. Perna rápida substitui as pernas, olho laser deixa os
// olhinhos vermelhos, olho de caramujo substitui os olhos, presa
// vampírica nasce na boca. Passiva da lojinha NÃO aparece no visual
// (decisão do Julio em 2026-12-27: é muita coisa no boneco) — ela
// continua dando o benefício mecânico exatamente igual, só não veste
// capa/bota/lente/frasco/medalhão. Nível maior = parte maior e mais
// brilhante, nunca um item novo empilhado.
//
// COMO ADICIONAR CONTEÚDO NOVO sobre o modelo:
//   Poder/passiva novo: 1 linha em BODY_PARTS abaixo (parte do corpo +
//   sprite em artes/partes/<nome>.webp, recortado por
//   artes/recortar-partes.py + montar-atlas.py). Sem sprite novo, pode
//   apontar pra um ícone desenhado existente (poderes/<id>).
//   Personagem/skin novo: nasce do MODELO (âncoras abaixo); só medir
//   onde ficam topo/olhos/boca/pescoço no sprite dele e acrescentar
//   uma linha em CHARACTER_MODEL — todos os poderes e acessórios já
//   encaixam sozinhos, inclusive o ciclo de andar.
// =====================================================================

import { ACTIVES, MUTATIONS, PASSIVES } from "./game";

// ---- O molde: medidas oficiais em fração do raio r do personagem ----
// Altura de desenho do corpo = 2.58r (spriteHeightFor normaliza pela
// largura). Âncoras verticais são fração da altura do sprite base;
// horizontais, múltiplos de r a partir do centro do corpo.
export const MODEL = {
  bodyHeightR: 2.58,
  // Ombro: onde o braço substituído nasce (socket da arte fica na
  // borda esquerda do sprite da parte; espelha pro outro lado).
  shoulderX: 0.78,
  shoulderY: 0.52, // fração da altura do sprite
  // Quadril/cinto e linha dos pés.
  beltY: 0.80,
  footY: 0.985,
  // Peito: medalhão/núcleo/emblema.
  chestY: 0.70,
  // Costas: centro do casco/asas/capa atrás do corpo.
  backY: 0.46,
  // Tamanhos-base das partes (largura alvo × r, antes do nível).
  size: {
    braco: 1.72, olhos: 1.02, boca: 0.92, cabeca: 1.05, costas: 3.6,
    cauda: 1.55, pernas: 1.42, peito: 0.78, cinto: 1.18, ombros: 1.72,
    aura: 0.9, pele: 1,
  } as Record<BodySlot, number>,
} as const;

// Medidas de cada personagem SOBRE o modelo (fração do sprite base,
// medidas na arte aprovada): centro da cabeça, topo do crânio, olhos,
// boca, pescoço, largura da cabeça e escala do corpo. É a "skin"
// aplicada no molde — nome/rosto/personalidade mudam, as âncoras de
// poder são as mesmas pra todo mundo.
export interface CharacterModel {
  cx: number; top: number; eye: number; mouth: number; neck: number;
  headW: number; sx: number; sy: number;
}
export const CHARACTER_MODEL: CharacterModel[] = [
  { cx: 0.50, top: 0.13, eye: 0.37, mouth: 0.53, neck: 0.64, headW: 1.00, sx: 1.06, sy: 1.02 }, // Gronk
  { cx: 0.50, top: 0.11, eye: 0.31, mouth: 0.46, neck: 0.56, headW: 1.14, sx: 1.20, sy: 0.94 }, // Brutus
  { cx: 0.46, top: 0.17, eye: 0.31, mouth: 0.45, neck: 0.56, headW: 0.80, sx: 0.88, sy: 1.08 }, // Vex
  { cx: 0.52, top: 0.10, eye: 0.39, mouth: 0.56, neck: 0.68, headW: 0.94, sx: 1.00, sy: 0.92 }, // Murk
  { cx: 0.50, top: 0.13, eye: 0.39, mouth: 0.56, neck: 0.67, headW: 0.98, sx: 1.04, sy: 1.00 }, // Noctis
  { cx: 0.42, top: 0.12, eye: 0.43, mouth: 0.59, neck: 0.70, headW: 0.96, sx: 1.00, sy: 0.98 }, // Astra
];

export type BodySlot =
  | "braco" | "olhos" | "boca" | "cabeca" | "costas" | "cauda"
  | "pernas" | "peito" | "cinto" | "ombros" | "aura" | "pele";

export const SLOT_LABEL: Record<BodySlot, string> = {
  braco: "Braço",
  olhos: "Olhos",
  boca: "Boca",
  cabeca: "Cabeça",
  costas: "Costas",
  cauda: "Cauda",
  pernas: "Pernas",
  peito: "Peito",
  cinto: "Cinto",
  ombros: "Ombros",
  aura: "Ao redor",
  pele: "Pele",
};

export interface BodyPartDef {
  slot: BodySlot;
  // Sprite da parte (artes/partes/<nome> ou ícone poderes/<id>).
  sprite: string;
  // Segunda peça do mesmo poder (velocidade = capa + bota).
  sprite2?: string;
  slot2?: BodySlot;
  // O que a parte é, pra carta/compêndio bater com a partida.
  part: string;
  // Ajuste fino de tamanho sobre o tamanho-base do lugar (asas e
  // capa são um pouco menores que o casco, que precisa passar do
  // corpo pra aparecer atrás dele).
  size?: number;
}

const P = (slot: BodySlot, sprite: string, part: string): BodyPartDef =>
  ({ slot, sprite: `partes/${sprite}`, part });
const I = (slot: BodySlot, id: string, part: string): BodyPartDef =>
  ({ slot, sprite: `poderes/${id}`, part });

// Mapa poder -> parte do corpo. TODAS as mutações, ativas e passivas
// do catálogo têm linha aqui (conferido em teste): nada fica sem
// lugar no corpo e nada nasce grudado fora do modelo.
export const BODY_PARTS: Record<string, BodyPartDef> = {
  // ---- mutações (habilidades que crescem no corpo) ----
  garra: P("braco", "braco-garra", "Braço-garra de cristal"),
  flagelo: P("cauda", "cauda-flagelo", "Cauda-flagelo"),
  espinhos: { ...P("costas", "costas-espinhos", "Casco de espinhos nas costas"), size: 0.9 },
  olho: P("olhos", "olhos-caramujo", "Olhos de caramujo esticadinhos"),
  carapaca: { ...P("costas", "costas-casco", "Casco de tartaruga nas costas"), size: 0.92 },
  veneno: P("braco", "braco-veneno", "Braço-seringa de toxina"),
  acido: P("braco", "braco-acido", "Braço-borrifador de ácido"),
  eletrico: P("cabeca", "cabeca-eletrico", "Antenas elétricas na cabeça"),
  nucleo: P("peito", "peito-nucleo", "Núcleo magnético no peito"),
  foto: I("cabeca", "foto", "Cloroplastos na cabeça"),
  divisao: I("aura", "divisao", "Mini-amebas ao redor"),
  boca: P("boca", "boca-voraz", "Boca voraz cheia de dentes"),
  membrana: I("pele", "membrana", "Membrana elástica na pele"),
  chifre: P("cabeca", "cabeca-chifre", "Chifre de rinoceronte"),
  cauda: P("cauda", "cauda-escorpiao", "Cauda de escorpião"),
  tentaculos: P("braco", "braco-tentaculo", "Braço-tentáculo de polvo"),
  asas: { ...P("costas", "costas-asas", "Asas de libélula nas costas"), size: 0.98 },
  presas: P("boca", "boca-presas", "Presas vampíricas na boca"),
  camaleao: I("pele", "camaleao", "Pele de camaleão"),
  patas: P("pernas", "pernas-tardigrado", "Pernas de tardígrado"),
  orbita: I("aura", "orbita", "Amebinhas orbitais ao redor"),
  braco: P("braco", "braco-musculo", "Braço musculoso"),
  fogo: P("cabeca", "cabeca-fogo", "Cabelo de fogo"),
  gelo: P("cabeca", "cabeca-gelo", "Cristais de gelo na cabeça"),
  vento: P("braco", "braco-vento", "Braço-ventilador de redemoinho"),
  laser: P("olhos", "olhos-laser", "Olhinhos vermelhos de laser"),
  bumerangue: P("braco", "braco-bumerangue", "Braço-bumerangue de osso"),
  mina: I("cinto", "mina", "Ovos-bomba no cinto"),
  chuva: I("aura", "chuva", "Nuvem de meteoros acima"),
  bolha: P("braco", "braco-bolha", "Braço-canhão de bolhas"),
  lingua: P("boca", "boca-lingua", "Língua de camaleão na boca"),
  nuvem: I("aura", "nuvem", "Nuvem de tempestade acima"),
  flor: P("cabeca", "cabeca-flor", "Flor da vida na cabeça"),
  espelho: P("peito", "peito-espelho", "Peitoral espelho"),
  casca: { ...P("costas", "costas-espinhos", "Casca explosiva nas costas"), size: 0.9 },
  adrenalina: P("peito", "peito-coracao", "Coração de adrenalina no peito"),
  gigante: I("pele", "gigante", "Corpo gigante"),
  sorte: P("peito", "passiva-amuleto", "Amuleto da sorte no peito"),
  // ---- ativas (botão próprio; a parte aparece no corpo igual) ----
  cura: P("cinto", "passiva-frasco", "Frasco de cura no cinto"),
  gosma: P("braco", "braco-veneno", "Braço de gosma venenosa"),
  onda: I("boca", "onda", "Boca do rugido sônico"),
  escudo: P("peito", "passiva-muco", "Emblema da bolha protetora no peito"),
  explosao: P("peito", "peito-nucleo", "Núcleo explosivo no peito"),
  salto: P("pernas", "pernas-mola", "Pernas de mola do salto quântico"),
  furia: P("cabeca", "cabeca-fogo", "Cabelo de fúria flamejante"),
  vortice: P("braco", "braco-vento", "Braço-vórtice"),
  zero: P("cabeca", "cabeca-gelo", "Coroa do zero absoluto"),
  enxame: I("aura", "enxame", "Enxame ao redor"),
  // ---- passivas da lojinha (NÃO vestem o boneco; mapa guardado
  // só como registro — resolveBodyParts ignora passiva) ----
  vitalidade: P("peito", "peito-coracao", "Medalhão de coração no peito"),
  forca: P("ombros", "passiva-ombreiras", "Ombreiras de força"),
  velocidade: {
    ...P("costas", "passiva-capa", "Capa e bota de velocidade"), size: 0.74,
    sprite2: "partes/passiva-botas", slot2: "pernas",
  },
  armadura: P("ombros", "passiva-ombreiras", "Ombreiras de armadura"),
  regeneracao: P("cinto", "passiva-frasco", "Frasco de regeneração no cinto"),
  ima: P("peito", "passiva-ima", "Amuleto ímã no peito"),
  critico: P("olhos", "lente-critico", "Lente dourada de crítico no olho"),
  impulso: P("pernas", "passiva-botas", "Botas de impulso"),
  aprendizado: P("peito", "passiva-dna", "Amuleto de DNA no peito"),
  ganancia: P("cinto", "passiva-bolsa", "Bolsa de moedas no cinto"),
  alcance: I("olhos", "alcance", "Olhos de longo alcance"),
  esquiva: { ...P("costas", "passiva-capa", "Capa escorregadia nas costas"), size: 0.74 },
  "pele-elastica": I("pele", "pele-elastica", "Pele elástica"),
  cilios: P("cabeca", "cabeca-eletrico", "Cílios acelerados na cabeça"),
  faro: I("boca", "faro", "Faro de nutrientes"),
  digestao: P("cinto", "cinto-frascos", "Cinto de frascos de digestão"),
  "nascente-vital": P("cinto", "passiva-frasco", "Frasco da nascente vital no cinto"),
  "membrana-densa": P("peito", "peito-espelho", "Peitoral de membrana densa"),
  sensores: P("olhos", "passiva-lente", "Lente de sensores no olho"),
  bolsa: P("cinto", "passiva-bolsa", "Bolsa de moedas no cinto"),
  "sangue-acido": P("cinto", "passiva-sangue", "Frasco de sangue ácido no cinto"),
  "coracao-duplo": P("peito", "peito-coracao", "Medalhão de coração duplo"),
  reflexos: P("pernas", "passiva-botas", "Botas de reflexos"),
  instinto: P("olhos", "lente-critico", "Lente do instinto assassino"),
  vampirismo: P("boca", "boca-presas", "Presinhas de vampirismo na boca"),
  "cacador-chefoes": I("cabeca", "cacador-chefoes", "Coroa de caçador de chefões"),
  sobrecarga: P("cabeca", "cabeca-eletrico", "Antenas de sobrecarga"),
  "escudo-muco": P("peito", "passiva-muco", "Emblema de muco no peito"),
  "furia-sangue": P("peito", "peito-coracao", "Coração da fúria do sangue"),
  amuleto: P("peito", "passiva-amuleto", "Amuleto primordial no peito"),
  "nucleo-primordial": P("peito", "passiva-nucleo", "Núcleo primordial no peito"),
};

const MAX_BY_ID = new Map(
  [...MUTATIONS, ...ACTIVES, ...PASSIVES].map((d) => [d.id, d.max]),
);
const KIND_BY_ID = new Map<string, "mutacao" | "ativa" | "passiva">([
  ...MUTATIONS.map((d) => [d.id, "mutacao"] as const),
  ...ACTIVES.map((d) => [d.id, "ativa"] as const),
  ...PASSIVES.map((d) => [d.id, "passiva"] as const),
]);

export interface BodyPlacement {
  id: string;
  slot: BodySlot;
  sprite: string;
  lvl: number;
  max: number;
  kind: "mutacao" | "ativa" | "passiva";
  // Posição dentro do lugar do corpo: 0 = parte principal (tamanho
  // cheio), 1/2 = parte secundária menor e deslocada. Braço: 0 e 1
  // são os dois braços do boneco, 2+ é braço extra da mochila.
  rank: number;
  size: number;
  // Ordem de aquisição (ordem das chaves do registro do jogador).
  order: number;
}

// Resolve a build inteira nos lugares do modelo. Conflito no mesmo
// lugar nunca empilha bagunça: a parte mais forte (mutação > ativa >
// passiva, depois nível) fica no tamanho cheio e as outras encolhem
// e deslocam pro lado, ainda legíveis. Braço é a exceção aprovada:
// os dois primeiros substituem os braços, o resto sai da mochila.
export function resolveBodyParts(
  muts: Record<string, number>,
): BodyPlacement[] {
  const all: BodyPlacement[] = [];
  let order = 0;
  const push = (id: string, lvl: number) => {
    const def = BODY_PARTS[id];
    if (!def || lvl <= 0) return;
    const kind = KIND_BY_ID.get(id) ?? "mutacao";
    all.push({
      id, slot: def.slot, sprite: def.sprite, lvl, size: def.size ?? 1,
      max: MAX_BY_ID.get(id) ?? 5, kind, rank: 0, order: order++,
    });
    if (def.sprite2 && def.slot2) {
      all.push({
        id, slot: def.slot2, sprite: def.sprite2, lvl, size: 1,
        max: MAX_BY_ID.get(id) ?? 5, kind, rank: 0, order: order++,
      });
    }
  };
  // Só habilidade que ganha/upar veste o boneco. Passiva fica fora
  // do visual (benefício mecânico intacto, em game.ts).
  for (const [id, lvl] of Object.entries(muts)) {
    if (KIND_BY_ID.get(id) === "passiva") continue;
    push(id, lvl);
  }

  const bySlot = new Map<BodySlot, BodyPlacement[]>();
  for (const p of all) {
    const list = bySlot.get(p.slot) ?? [];
    list.push(p);
    bySlot.set(p.slot, list);
  }
  const kindRank = { mutacao: 0, ativa: 1, passiva: 2 } as const;
  for (const [slot, list] of bySlot) {
    if (slot === "braco") {
      // Ordem de aquisição manda: 1º braço, 2º braço, 3º+ mochila.
      list.sort((a, b) => a.order - b.order);
    } else {
      list.sort((a, b) =>
        kindRank[a.kind] - kindRank[b.kind]
        || b.lvl / b.max - a.lvl / a.max
        || a.order - b.order);
    }
    list.forEach((p, i) => { p.rank = i; });
  }
  return all;
}

// Rótulo pra carta de evolução/compêndio/pause: a mesma parte que
// aparece no boneco dentro da partida.
export function bodyPartLabel(id: string): string | null {
  if (KIND_BY_ID.get(id) === "passiva") {
    return "Passiva · só benefício, sem visual no boneco";
  }
  const def = BODY_PARTS[id];
  return def ? `${SLOT_LABEL[def.slot]} · ${def.part}` : null;
}

// =====================================================================
// CALIBRAÇÃO PERSONAGEM × SKILL (2026-12-27, pedido do Julio depois de
// testar: olho fora do olho, presa fora da boca, parte desenquadrada).
//
// O problema era estrutural: uma âncora genérica (centro da cabeça,
// fração do sprite base) servia pra todo mundo — e andando o corpo
// muda de altura/proporção (quadros desenhados mais altos, perna
// longa), então a parte descolava do rosto no meio da marcha.
//
// Agora cada personagem tem as âncoras MEDIDAS na arte dele, pose a
// pose: centro do par de olhos e centro da boca no sprite base e em
// cada um dos 4 quadros de andar (frações do sprite daquela pose,
// conferidas com marcadores sobre a arte). O render interpola
// parado -> andando e quadro -> quadro, então a parte fica pregada
// no olho/boca dele em qualquer direção e na virada. As outras
// âncoras (topo, ombro, peito, cinto) são medidas por personagem em
// frações do sprite base e o render as transporta pra pose atual
// esticando em volta do olho até a linha dos pés — o mesmo
// esticamento que o desenho de andar faz com o corpo.
//
// Personagem novo: medir olho/boca nas 5 poses + as medidas abaixo,
// acrescentar uma linha em cada tabela e conferir na grade
// personagem × skill (artes/MODELO.md explica o processo).
// =====================================================================

export interface PoseAnchors {
  // Centro do par de olhos e centro da boca, fração do sprite da pose.
  eye: [number, number];
  mouth: [number, number];
}
export interface CharacterAnchors {
  base: PoseAnchors;
  // Quadros de andar 1..4 (animacao/<nome>-andar-1..4).
  walk: PoseAnchors[];
}
// Ordem: Gronk, Brutus, Vex, Murk, Noctis, Astra (STRAINS).
export const CHARACTER_ANCHORS: CharacterAnchors[] = [
  { // Gronk
    base: { eye: [0.384, 0.377], mouth: [0.416, 0.524] },
    walk: [
      { eye: [0.567, 0.386], mouth: [0.555, 0.477] },
      { eye: [0.412, 0.256], mouth: [0.430, 0.329] },
      { eye: [0.412, 0.397], mouth: [0.430, 0.487] },
      { eye: [0.412, 0.256], mouth: [0.436, 0.329] },
    ],
  },
  { // Brutus
    base: { eye: [0.347, 0.338], mouth: [0.342, 0.465] },
    walk: [
      { eye: [0.596, 0.372], mouth: [0.608, 0.454] },
      { eye: [0.428, 0.224], mouth: [0.440, 0.316] },
      { eye: [0.404, 0.393], mouth: [0.410, 0.474] },
      { eye: [0.422, 0.241], mouth: [0.428, 0.329] },
    ],
  },
  { // Vex
    base: { eye: [0.282, 0.326], mouth: [0.303, 0.463] },
    walk: [
      { eye: [0.329, 0.316], mouth: [0.351, 0.426] },
      { eye: [0.312, 0.268], mouth: [0.323, 0.363] },
      { eye: [0.301, 0.305], mouth: [0.312, 0.416] },
      { eye: [0.312, 0.268], mouth: [0.323, 0.358] },
    ],
  },
  { // Murk (os filhotinhos fazem parte do sprite; o rosto é o do pai)
    base: { eye: [0.395, 0.391], mouth: [0.384, 0.534] },
    walk: [
      { eye: [0.395, 0.390], mouth: [0.384, 0.534] },
      { eye: [0.395, 0.390], mouth: [0.384, 0.534] },
      { eye: [0.395, 0.390], mouth: [0.384, 0.534] },
      { eye: [0.395, 0.390], mouth: [0.384, 0.534] },
    ],
  },
  { // Noctis
    base: { eye: [0.384, 0.456], mouth: [0.368, 0.623] },
    walk: [
      { eye: [0.426, 0.438], mouth: [0.395, 0.596] },
      { eye: [0.426, 0.403], mouth: [0.395, 0.529] },
      { eye: [0.411, 0.460], mouth: [0.384, 0.609] },
      { eye: [0.411, 0.403], mouth: [0.395, 0.531] },
    ],
  },
  { // Astra (o cristal flutuante entra na caixa do sprite)
    base: { eye: [0.568, 0.489], mouth: [0.547, 0.601] },
    walk: [
      { eye: [0.405, 0.478], mouth: [0.395, 0.590] },
      { eye: [0.411, 0.449], mouth: [0.400, 0.556] },
      { eye: [0.400, 0.483], mouth: [0.384, 0.596] },
      { eye: [0.500, 0.466], mouth: [0.547, 0.579] },
    ],
  },
];

// Medidas do corpo de cada personagem (frações do sprite base, salvo
// onde diz × r): é o que faz a MESMA skill ter tamanho/posição
// próprios em cada um — olho laser nasce da distância entre os olhos
// DELE, presa da largura da boca DELE, braço do ombro DELE.
export interface CharacterMeasures {
  eyeSpan: number;   // distância entre os centros dos olhos (fração da largura)
  mouthW: number;    // largura da boca (fração da largura)
  top: [number, number];    // topo do crânio (onde a parte de cabeça senta)
  shoulderX: number; // ombro a partir do centro do rosto (× r)
  shoulderY: number; // altura do ombro (fração da altura)
  chest: [number, number];  // centro do peito (medalhão/núcleo)
  beltY: number;     // altura do cinto (fração da altura)
  headW: number;     // largura da parte de cabeça (× r)
  armW: number;      // comprimento do braço substituído (× r)
  shoulderFrontX: number; // ombro da frente a partir do centro (× r)
  shoulderBackX: number;  // ombro de trás a partir do centro (× r)
  hipX: number;      // quadril de cada perna a partir do centro (× r)
  legW: number;      // largura de UMA perna substituída (× r)
}
export const CHARACTER_MEASURES: CharacterMeasures[] = [
  { eyeSpan: 0.20, mouthW: 0.30, top: [0.50, 0.09], shoulderX: 0.92, shoulderY: 0.56, chest: [0.44, 0.66], beltY: 0.78, headW: 1.15, armW: 1.28, shoulderFrontX: 0.68, shoulderBackX: 0.78, hipX: 0.38, legW: 0.52 }, // Gronk
  { eyeSpan: 0.19, mouthW: 0.26, top: [0.42, 0.07], shoulderX: 1.02, shoulderY: 0.52, chest: [0.40, 0.62], beltY: 0.76, headW: 1.28, armW: 1.38, shoulderFrontX: 0.80, shoulderBackX: 0.90, hipX: 0.42, legW: 0.56 }, // Brutus
  { eyeSpan: 0.17, mouthW: 0.30, top: [0.30, 0.05], shoulderX: 0.80, shoulderY: 0.48, chest: [0.38, 0.58], beltY: 0.70, headW: 0.88, armW: 1.32, shoulderFrontX: 0.50, shoulderBackX: 0.66, hipX: 0.30, legW: 0.46 }, // Vex: braço e perna longos
  { eyeSpan: 0.18, mouthW: 0.16, top: [0.42, 0.08], shoulderX: 0.88, shoulderY: 0.64, chest: [0.40, 0.68], beltY: 0.80, headW: 1.08, armW: 1.02, shoulderFrontX: 0.78, shoulderBackX: 0.88, hipX: 0.40, legW: 0.50 }, // Murk
  { eyeSpan: 0.20, mouthW: 0.28, top: [0.47, 0.08], shoulderX: 0.95, shoulderY: 0.68, chest: [0.42, 0.72], beltY: 0.82, headW: 1.12, armW: 1.06, shoulderFrontX: 0.74, shoulderBackX: 0.84, hipX: 0.38, legW: 0.48 }, // Noctis
  { eyeSpan: 0.18, mouthW: 0.30, top: [0.40, 0.05], shoulderX: 0.82, shoulderY: 0.68, chest: [0.42, 0.72], beltY: 0.83, headW: 1.02, armW: 0.96, shoulderFrontX: 0.68, shoulderBackX: 0.78, hipX: 0.36, legW: 0.46 }, // Astra
];

// Ajuste fino por personagem × lugar do corpo, por cima das medidas:
// dx/dy em × r (dx positivo = pra frente, pra onde ele olha), scale
// multiplica o tamanho da parte, rot gira (rad). Só entra aqui o que
// a grade personagem × skill mostrou torto naquele personagem.
export interface SlotCalib { dx?: number; dy?: number; scale?: number; rot?: number }
export const CHAR_SLOT_FIT: Partial<Record<BodySlot, SlotCalib>>[] = [
  {},                                                            // Gronk
  { cabeca: { scale: 0.94 } },                                   // Brutus
  { boca: { scale: 0.92 }, olhos: { scale: 0.94 }, cabeca: { scale: 0.9 } }, // Vex
  { boca: { scale: 1.3 }, costas: { scale: 0.92 } },             // Murk: boca pequena, parte cresce pra ler
  {},                                                            // Noctis
  { cabeca: { dx: -0.06 } },                                     // Astra
];

// Onde cada sprite de parte "gruda" (ponto de âncora dentro da arte,
// fração da largura/altura) e como ele escala. Braço gruda pelo
// socket verde da borda, olho de caramujo pela base das hastes, capa
// pelo fecho, perna pela sola — é isso que mantém a parte pregada no
// corpo quando ela balança/gira na animação, em vez de orbitar o
// centro do desenho. Sprite sem linha usa o centro (0.5, 0.5).
export interface PartSpriteFit {
  ax: number; ay: number;
  scaleY?: number; // achata a arte (perna: largura da passada sem altura de gigante)
}
export const PART_SPRITE_FIT: Record<string, PartSpriteFit> = {
  "partes/olhos-laser": { ax: 0.5, ay: 0.55 },
  "partes/olhos-caramujo": { ax: 0.5, ay: 0.96 },
  "partes/lente-critico": { ax: 0.46, ay: 0.42 },
  "partes/passiva-lente": { ax: 0.46, ay: 0.42 },
  "partes/boca-presas": { ax: 0.5, ay: 0.08 },
  "partes/boca-voraz": { ax: 0.5, ay: 0.5 },
  "partes/boca-lingua": { ax: 0.04, ay: 0.5 },
  "partes/passiva-capa": { ax: 0.16, ay: 0.14 },
  "partes/cauda-escorpiao": { ax: 0.12, ay: 0.88 },
  "partes/cauda-flagelo": { ax: 0.08, ay: 0.3 },
  "partes/pernas-mola": { ax: 0.5, ay: 0.04 },
  "partes/pernas-tardigrado": { ax: 0.5, ay: 0.04 },
  "partes/passiva-botas": { ax: 0.5, ay: 0.98, scaleY: 0.82 },
  "partes/passiva-frasco": { ax: 0.5, ay: 0.08 },
  "partes/passiva-sangue": { ax: 0.5, ay: 0.08 },
  "partes/passiva-bolsa": { ax: 0.5, ay: 0.1 },
  "partes/cinto-frascos": { ax: 0.5, ay: 0.42 },
  "partes/passiva-ombreiras": { ax: 0.5, ay: 0.3 },
};
// Padrão por lugar quando o sprite não tem linha própria.
export const SLOT_SPRITE_FIT: Partial<Record<BodySlot, PartSpriteFit>> = {
  braco: { ax: 0.05, ay: 0.5 },   // socket na borda esquerda da arte
  cabeca: { ax: 0.5, ay: 0.94 },  // base da parte senta no crânio
  pernas: { ax: 0.5, ay: 0.04 },
  cinto: { ax: 0.5, ay: 0.1 },    // pendura do cinto pra baixo
};
export function partSpriteFit(p: BodyPlacement): PartSpriteFit {
  return PART_SPRITE_FIT[p.sprite]
    ?? SLOT_SPRITE_FIT[p.slot]
    ?? { ax: 0.5, ay: 0.5 };
}
