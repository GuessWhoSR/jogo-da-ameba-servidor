// =====================================================================
// PERSONAGEM EM CAMADAS (sistema aprovado pelo Julio em 2026-12-27,
// exemplos em artes/referencias/ e folhas em artes/fontes/).
//
// Os 6 personagens foram refeitos no MESMO molde (cabeça larga e
// limpa, olhos na mesma altura, peito/barriga lisos, braços nas
// laterais, pernas curtas com pés grandes) mantendo a essência de
// cada um — é o molde que faz toda peça encaixar em todo mundo.
// Habilidade virou ACESSÓRIO: nome, imagem e descrição mudaram pra
// peça vestível grande e legível; efeito, mecânica e balanceamento
// são exatamente os mesmos (game.ts, ids intactos). Passiva da
// lojinha continua fora do visual, só com o benefício.
//
// Camadas (de trás pra frente): costas (capa/asa/mochila/cauda) →
// pernas/botas → tronco (armadura) → cinto → braços-arma (um de cada
// lado, os dois visíveis) → cabeça (chapéu/coroa/capacete) → rosto
// (óculos nos olhos + máscara na boca). Conflito na mesma camada: a
// peça mais forte (nível/raridade) veste cheia; a segunda entra onde
// a camada tem sub-lugar (segundo cinto, segunda peça de cabeça
// atrás) e o resto aparece só pelo efeito do poder.
//
// COMO ADICIONAR CONTEÚDO NOVO:
//   Poder novo: 1 linha em BODY_PARTS (camada + peça em
//   artes/camadas/<id>.webp via artes/recortar-camadas.py +
//   montar-atlas.py). O ícone da carta é a mesma peça
//   (artes/poderes/<id>.webp).
//   Personagem novo: nasce do molde; medir olho/boca/topo e somar
//   uma linha em CHARACTER_ANCHORS + largura em CHAR_WIDTH.
// =====================================================================

import { ACTIVES, MUTATIONS, PASSIVES } from "./game";

export type BodySlot =
  | "costas" | "pernas" | "tronco" | "cinto" | "braco" | "cabeca" | "rosto" | "aura";

export const SLOT_LABEL: Record<BodySlot, string> = {
  costas: "Costas",
  pernas: "Botas",
  tronco: "Armadura",
  cinto: "Cinto",
  braco: "Arma",
  cabeca: "Cabeça",
  rosto: "Rosto",
  aura: "Ao redor",
};

// Sub-lugar dentro da camada: costas tem capa/asa/mochila/cauda
// (vestem juntas), rosto tem olhos (óculos) e boca (máscara).
export type BodySub = "capa" | "asa" | "mochila" | "cauda" | "olhos" | "boca";

export interface BodyPartDef {
  slot: BodySlot;
  sub?: BodySub;
  // O que a peça é, pra carta/compêndio bater com a partida.
  part: string;
  // Ajuste fino de tamanho sobre o tamanho-base da camada.
  size?: number;
}

const D = (slot: BodySlot, part: string, sub?: BodySub, size?: number): BodyPartDef =>
  ({ slot, part, sub, size });

// Mapa poder -> peça vestível. TODAS as mutações e ativas têm linha
// aqui (conferido na grade personagem × peça): nada flutua, nada é
// adesivo — cada poder é um equipamento grande numa camada.
export const BODY_PARTS: Record<string, BodyPartDef> = {
  // ---- mutações ----
  garra: D("braco", "Manopla de Garra de Cristal"),
  flagelo: D("pernas", "Botas Propulsoras"),
  espinhos: D("costas", "Manto de Espinhos de Sílica", "capa"),
  olho: D("rosto", "Óculos de Mira do Predador", "olhos"),
  carapaca: D("tronco", "Armadura de Carapaça", undefined, 0.86),
  veneno: D("cinto", "Cinto de Frascos de Toxina"),
  acido: D("braco", "Canhão de Ácido"),
  eletrico: D("cabeca", "Capacete Bobina Tesla"),
  nucleo: D("cinto", "Cinto Magnético"),
  foto: D("cabeca", "Chapéu Solar de Folhas"),
  divisao: D("costas", "Mochila de Ovos", "mochila"),
  boca: D("rosto", "Máscara Mandíbula Voraz", "boca"),
  membrana: D("tronco", "Colete de Membrana Elástica", undefined, 0.8),
  chifre: D("cabeca", "Capacete de Chifre"),
  cauda: D("costas", "Cauda de Escorpião Mecânica", "cauda"),
  tentaculos: D("costas", "Mochila de Tentáculos", "mochila"),
  asas: D("costas", "Asas de Libélula", "asa"),
  presas: D("rosto", "Máscara Vampírica", "boca"),
  camaleao: D("costas", "Capa de Camaleão", "capa"),
  patas: D("pernas", "Botas de Tardígrado"),
  orbita: D("cinto", "Cinto Orbital"),
  braco: D("braco", "Manopla de Pedra"),
  fogo: D("costas", "Capa de Fogo", "capa"),
  gelo: D("cabeca", "Coroa de Gelo"),
  vento: D("braco", "Manopla Turbina de Vento"),
  laser: D("rosto", "Óculos Laser", "olhos"),
  bumerangue: D("braco", "Bumerangue de Osso"),
  mina: D("cinto", "Cinto de Ovos-Bomba"),
  chuva: D("cabeca", "Capacete de Meteoro"),
  bolha: D("braco", "Canhão de Bolhas"),
  lingua: D("braco", "Chicote de Língua"),
  nuvem: D("cabeca", "Coroa da Tempestade"),
  flor: D("cabeca", "Chapéu Flor da Vida"),
  espelho: D("tronco", "Armadura Espelho"),
  casca: D("costas", "Mochila Casca Explosiva", "mochila"),
  adrenalina: D("cinto", "Cinto de Adrenalina"),
  gigante: D("aura", "Corpo gigante"),
  sorte: D("cinto", "Cinto da Sorte"),
  // ---- ativas (botão próprio; a peça veste igual) ----
  cura: D("cinto", "Cinto Médico de Cura"),
  gosma: D("braco", "Canhão de Gosma"),
  onda: D("rosto", "Máscara Megafone Sônico", "boca"),
  escudo: D("tronco", "Peitoral Bolha Protetora"),
  explosao: D("cinto", "Cinto de Dinamite"),
  salto: D("pernas", "Botas de Mola"),
  furia: D("cabeca", "Capacete Crista de Fúria"),
  vortice: D("braco", "Manopla Vórtice"),
  zero: D("cabeca", "Coroa do Zero Absoluto"),
  enxame: D("costas", "Mochila do Enxame", "mochila"),
};

const MAX_BY_ID = new Map(
  [...MUTATIONS, ...ACTIVES, ...PASSIVES].map((d) => [d.id, d.max]),
);
const RARITY_RANK: Record<string, number> = {
  comum: 0, raro: 1, epico: 2, lendario: 3, mitico: 4,
};
const RARITY_BY_ID = new Map(
  [...MUTATIONS, ...ACTIVES, ...PASSIVES].map((d) => [d.id, RARITY_RANK[d.rarity] ?? 0]),
);
const KIND_BY_ID = new Map<string, "mutacao" | "ativa" | "passiva">([
  ...MUTATIONS.map((d) => [d.id, "mutacao"] as const),
  ...ACTIVES.map((d) => [d.id, "ativa"] as const),
  ...PASSIVES.map((d) => [d.id, "passiva"] as const),
]);

export interface BodyPlacement {
  id: string;
  slot: BodySlot;
  sub?: BodySub;
  // Sprite da peça (camadas/<id>).
  sprite: string;
  lvl: number;
  max: number;
  kind: "mutacao" | "ativa" | "passiva";
  // Posição na camada: 0 = peça principal, 1 = segunda peça do
  // sub-lugar. Quem passa do limite da camada não entra (só efeito).
  rank: number;
  size: number;
  order: number;
}

// Quantas peças cada camada veste de uma vez (o resto é só efeito).
const SLOT_CAP: Record<BodySlot, number> = {
  costas: 4, pernas: 1, tronco: 2, cinto: 2, braco: 2, cabeca: 2, rosto: 2, aura: 1,
};

// Resolve a build nas camadas do molde. Dentro da camada manda a
// força da peça (nível relativo, depois raridade, depois ordem de
// aquisição): a mais forte veste cheia e legível, nunca um monte de
// pecinha encolhida brigando no mesmo ponto.
export function resolveBodyParts(
  muts: Record<string, number>,
): BodyPlacement[] {
  const all: BodyPlacement[] = [];
  let order = 0;
  for (const [id, lvl] of Object.entries(muts)) {
    const def = BODY_PARTS[id];
    if (!def || lvl <= 0) continue;
    const kind = KIND_BY_ID.get(id) ?? "mutacao";
    if (kind === "passiva") continue; // passiva: benefício sem visual
    all.push({
      id, slot: def.slot, sub: def.sub, sprite: `camadas/${id}`, lvl,
      size: def.size ?? 1, max: MAX_BY_ID.get(id) ?? 5, kind, rank: 0,
      order: order++,
    });
  }
  const strength = (p: BodyPlacement) =>
    p.lvl / p.max + (RARITY_BY_ID.get(p.id) ?? 0) * 0.22;
  const groups = new Map<string, BodyPlacement[]>();
  for (const p of all) {
    // Costas e rosto têm sub-lugares que vestem juntos: cada
    // sub-lugar resolve seu próprio conflito.
    const key = (p.slot === "costas" || p.slot === "rosto")
      ? `${p.slot}:${p.sub ?? ""}` : p.slot;
    const list = groups.get(key) ?? [];
    list.push(p);
    groups.set(key, list);
  }
  const out: BodyPlacement[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => strength(b) - strength(a) || a.order - b.order);
    const slot = list[0]?.slot ?? "aura";
    const cap = (slot === "costas" || slot === "rosto") ? 1 : SLOT_CAP[slot];
    list.slice(0, cap).forEach((p, i) => {
      p.rank = i;
      out.push(p);
    });
  }
  return out;
}

// Rótulo pra carta de evolução/compêndio/pause: a mesma peça que
// aparece vestida no boneco dentro da partida.
export function bodyPartLabel(id: string): string | null {
  if (KIND_BY_ID.get(id) === "passiva") {
    return "Passiva · só benefício, sem visual no boneco";
  }
  const def = BODY_PARTS[id];
  return def ? `${SLOT_LABEL[def.slot]} · ${def.part}` : null;
}

// =====================================================================
// Âncoras do molde (frações do sprite base, medidas nas folhas novas
// artes/fontes/): centro do par de olhos, centro da boca e topo da
// cabeça de cada personagem. Como todos nasceram do mesmo molde, os
// números são vizinhos — a diferença é só a essência de cada um
// (Brutus mais largo, Vex mais estreito e espinhento...). O render
// interpola parado -> andando; os quadros de andar têm a cabeça na
// mesma altura do idle, então a peça não descola no passo.
// Ordem: Gronk, Brutus, Vex, Murk, Noctis, Astra (STRAINS).
// =====================================================================
export interface CharacterAnchors {
  eye: [number, number];
  mouth: [number, number];
  top: number;      // topo da cabeça (fração da altura)
  shoulderY: number;
  beltY: number;
  width: number;    // largura do corpo em relação ao molde (peça acompanha)
}
export const CHARACTER_ANCHORS: CharacterAnchors[] = [
  { eye: [0.50, 0.235], mouth: [0.50, 0.335], top: 0.055, shoulderY: 0.40, beltY: 0.71, width: 1.0 },   // Gronk
  { eye: [0.52, 0.255], mouth: [0.52, 0.365], top: 0.045, shoulderY: 0.40, beltY: 0.70, width: 1.16 },  // Brutus
  { eye: [0.50, 0.285], mouth: [0.50, 0.385], top: 0.10, shoulderY: 0.43, beltY: 0.72, width: 0.9 },    // Vex (espinhos)
  { eye: [0.50, 0.265], mouth: [0.50, 0.375], top: 0.06, shoulderY: 0.42, beltY: 0.72, width: 0.96 },   // Murk
  { eye: [0.50, 0.30], mouth: [0.50, 0.415], top: 0.07, shoulderY: 0.44, beltY: 0.73, width: 0.98 },    // Noctis
  { eye: [0.50, 0.33], mouth: [0.50, 0.44], top: 0.075, shoulderY: 0.46, beltY: 0.74, width: 0.97 },    // Astra
];
