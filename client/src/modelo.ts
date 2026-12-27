// =====================================================================
// MODELO OFICIAL DE PERSONAGEM + PARTES DO CORPO (mecânica aprovada
// pelo Julio nos mockups de 2026-12-27, artes/referencias/mockup-*.webp)
//
// A regra do jogo: poder NÃO gruda membro novo no boneco — ele
// SUBSTITUI a parte do corpo dele. 1º poder de braço troca um braço,
// 2º troca o outro, 3º em diante vira braço extra da mochilinha nas
// costas. Perna rápida substitui as pernas, olho laser deixa os
// olhinhos vermelhos, olho de caramujo substitui os olhos, presa
// vampírica nasce na boca. Passiva vira acessório legível (capa/bota
// de velocidade, ombreira de armadura, lente de crítico, frasco no
// cinto, medalhão de vida). Nível maior = parte maior e mais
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
  espinhos: P("costas", "costas-espinhos", "Casco de espinhos nas costas"),
  olho: P("olhos", "olhos-caramujo", "Olhos de caramujo esticadinhos"),
  carapaca: P("costas", "costas-casco", "Casco de tartaruga nas costas"),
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
  asas: { ...P("costas", "costas-asas", "Asas de libélula nas costas"), size: 0.72 },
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
  casca: P("costas", "costas-espinhos", "Casca explosiva nas costas"),
  adrenalina: P("peito", "peito-coracao", "Coração de adrenalina no peito"),
  gigante: I("pele", "gigante", "Corpo gigante"),
  sorte: P("peito", "passiva-amuleto", "Amuleto da sorte no peito"),
  // ---- ativas (botão próprio; a parte aparece no corpo igual) ----
  cura: P("cinto", "passiva-frasco", "Frasco de cura no cinto"),
  gosma: P("braco", "braco-veneno", "Braço de gosma venenosa"),
  onda: I("boca", "onda", "Boca do rugido sônico"),
  escudo: P("peito", "passiva-muco", "Emblema da bolha protetora no peito"),
  explosao: I("peito", "explosao", "Núcleo explosivo no peito"),
  salto: P("pernas", "pernas-mola", "Pernas de mola do salto quântico"),
  furia: P("cabeca", "cabeca-fogo", "Cabelo de fúria flamejante"),
  vortice: P("braco", "braco-vento", "Braço-vórtice"),
  zero: P("cabeca", "cabeca-gelo", "Coroa do zero absoluto"),
  enxame: I("aura", "enxame", "Enxame ao redor"),
  // ---- passivas da lojinha (acessório legível, sem poluir) ----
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
  passives: Record<string, number> = {},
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
  for (const [id, lvl] of Object.entries(muts)) push(id, lvl);
  for (const [id, lvl] of Object.entries(passives)) push(id, lvl);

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
  const def = BODY_PARTS[id];
  return def ? `${SLOT_LABEL[def.slot]} · ${def.part}` : null;
}
