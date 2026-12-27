// Actions for Jogo da Ameba — versão standalone (Render).
//
// Base copiada do Space, com duas diferenças de identidade:
// 1. Conta com usuário + senha (server/src/auth.ts): a sessão httpOnly
//    é resolvida pelo servidor HTTP e chega aqui como ctx.accountKey;
//    logado, TODA ação age no progresso da conta, em qualquer
//    aparelho, sem código de sincronização.
// 2. Sem conta, continua valendo o código fixo AMEBA-XXXX-XXXX (e o
//    código comprido de sincronização com a cópia do Muse), como
//    caminho de convidado/migração — ninguém é obrigado a ter conta.
// O banco é Postgres externo (Neon) via DATABASE_URL, com arquivo
// JSON local de fallback (ver server/src/db.ts). O coop autoritativo
// mora em match.ts; solo roda no cliente e só salva aqui.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function makeCode(): string {
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

// Verified identity when the platform provides one; share-link guests fall
// back to a per-session id (nothing is stored in the browser, so the
// public link can be published). A player can instead sign in with their
// FIXED access code (AMEBA-XXXX-XXXX, issued once and never changed):
// the client then sends clientId "acct:<code>" and every action resolves
// to that account's progress row in this database, so progress saved
// under the code is there again on the next visit, on any device. The
// Muse copy and the public browser copy have separate databases (the
// platform gives a published copy its own), so the same code exists in
// both places but each keeps its own saved progress; the long sync code
// below is the one-time bridge that merges progress between the two.
function normalizeAccessCode(raw: string): string | null {
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const rest = compact.startsWith("AMEBA") ? compact.slice(5) : compact;
  if (rest.length !== 8 || ![...rest].every((ch) => CODE_ALPHABET.includes(ch))) {
    return null;
  }
  return `AMEBA-${rest.slice(0, 4)}-${rest.slice(4)}`;
}

async function resolvePlayerKey(ctx: Ctx, clientId: string): Promise<string> {
  // Conta com usuário/senha logada (sessão httpOnly): ela manda na
  // identidade, seja qual for o clientId que o cliente mandou. É isso
  // que faz o progresso seguir a pessoa entre aparelhos.
  if (ctx.accountKey) return ctx.accountKey;
  if (clientId.startsWith("acct:")) {
    const code = normalizeAccessCode(clientId.slice(5));
    if (code) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.progress)
        .where(eq(schema.progress.code, code))
        .limit(1);
      if (rows[0]) return rows[0].playerKey;
      // Unknown code here: resolve to its would-be account key without
      // creating anything. Accounts are created only by the explicit
      // sign-in/sync flows, never as a side effect of gameplay actions.
      return `code:${code}`;
    }
  }
  const viewer = ctx.viewer;
  if (viewer?.source === "peer") return `peer:${viewer.museId}`;
  if (viewer?.source === "local" && viewer.onBehalfOf) {
    return `peer:${viewer.onBehalfOf.museId}`;
  }
  if (viewer?.isOwner) return "owner";
  return `guest:${clientId}`;
}

// Powers locked behind clearing a difficulty; mirrors LOCKED_BY in game.ts.
const LOCKED_BY: Record<string, number> = {
  presas: 0, camaleao: 0, escudo: 0, vortice: 0, cauda: 1, onda: 1, enxame: 1,
  asas: 2, nuvem: 2, tentaculos: 3, zero: 3,
};
const ALL_POWERS = [
  "garra", "flagelo", "espinhos", "olho", "carapaca", "veneno", "acido",
  "eletrico", "nucleo", "foto", "divisao", "boca", "membrana", "chifre",
  "cauda", "tentaculos", "asas", "presas", "camaleao", "patas",
  "orbita", "braco", "fogo", "gelo", "vento", "laser", "bumerangue",
  "mina", "chuva", "bolha", "lingua", "nuvem", "flor", "espelho",
  "casca", "adrenalina", "gigante", "sorte",
  "cura", "gosma", "onda", "escudo",
  "explosao", "salto", "furia", "vortice", "zero", "enxame",
];

function unlockedIds(cleared: number): string[] {
  return ALL_POWERS.filter((id) => {
    const req = LOCKED_BY[id];
    return req === undefined || cleared > req;
  });
}

// Accessory shop prices; mirrors ACCESSORIES in game.ts. The server is the
// authority on price and balance so the wallet can't be faked by the client.
const ACCESSORY_PRICES: Record<string, number> = {
  florzinha: 40, "chapeu-palha": 50, lacinho: 55, "oculos-escuros": 60,
  bigode: 65, gravata: 70, bone: 80, cachecol: 90, "faixa-karate": 95,
  "orelhas-gato": 220, "oculos-coracao": 240, asinhas: 260,
  "coroa-flores": 280, aureola: 300, anteninhas: 320, "chapeu-pirata": 350,
  fones: 380, "capa-heroi": 420,
  "bone-treinador": 280, "bandana-ninja": 300, "orelhas-raposa": 320,
  "chapeu-capitao": 380,
  moicano: 800, chifres: 850, "asas-anjo": 900, "rabo-sereia": 900,
  "capa-vampiro": 950, capacete: 1000, "oculos-vr": 1050, "coroa-ouro": 1100,
  "mascara-ninja": 800, "espada-pirata": 850, "esfera-estrelada": 900,
  "cabelo-dourado": 950,
  "chapeu-mago": 2400, "asas-dragao": 2600, "aureola-celestial": 2900,
  "manto-real": 3100, "coroa-diamante": 3400, "terceiro-olho": 3600,
  "asas-fenix": 4800, "anel-neon": 5400, "coroa-tempestade": 6000,
  "aureola-eclipse": 6800, "manto-galaxia": 7600, "cristais-eternos": 8500,
  "oculos-corrida": 110, "mochila-explorador": 130, "mascara-gas": 360,
  "capa-rasgada": 450, "fedora-mafioso": 900, "mascara-oni": 950,
  // Exclusivos da reformulação visual (no fim: a ordem vira índice no
  // código de sincronização, então acessório novo sempre entra no fim).
  "corrente-ouro": 1500, "bandana-vermelha": 2400, "monoculo": 1100,
  "mochila-jato": 2800,
};

// Encaixe de cada acessório (espelha ACCESSORIES em game.ts): cabeça,
// rosto e costas equipados ao mesmo tempo. O equipado mora na mesma
// coluna de sempre como "cabeca|rosto|costas"; id único antigo é lido
// no encaixe certo, sem migração e sem ninguém perder o que comprou.
const ACCESSORY_SLOTS: Record<string, "cabeca" | "rosto" | "costas"> = {
  florzinha: "cabeca", "chapeu-palha": "cabeca", lacinho: "cabeca",
  "oculos-escuros": "rosto", bigode: "rosto", gravata: "rosto",
  bone: "cabeca", cachecol: "rosto", "faixa-karate": "cabeca",
  "orelhas-gato": "cabeca", "oculos-coracao": "rosto", asinhas: "costas",
  "coroa-flores": "cabeca", aureola: "cabeca", anteninhas: "cabeca",
  "chapeu-pirata": "cabeca", fones: "cabeca", "capa-heroi": "costas",
  "bone-treinador": "cabeca", "bandana-ninja": "cabeca",
  "orelhas-raposa": "cabeca", "chapeu-capitao": "cabeca",
  moicano: "cabeca", chifres: "cabeca", "asas-anjo": "costas",
  "rabo-sereia": "costas", "capa-vampiro": "costas", capacete: "cabeca",
  "oculos-vr": "rosto", "coroa-ouro": "cabeca", "mascara-ninja": "rosto",
  "espada-pirata": "costas", "esfera-estrelada": "costas",
  "cabelo-dourado": "cabeca", "chapeu-mago": "cabeca",
  "asas-dragao": "costas", "aureola-celestial": "cabeca",
  "manto-real": "costas", "coroa-diamante": "cabeca",
  "terceiro-olho": "rosto", "asas-fenix": "costas", "anel-neon": "costas",
  "coroa-tempestade": "cabeca", "aureola-eclipse": "cabeca",
  "manto-galaxia": "costas", "cristais-eternos": "costas",
  "oculos-corrida": "rosto", "mochila-explorador": "costas",
  "mascara-gas": "rosto", "capa-rasgada": "costas",
  "fedora-mafioso": "cabeca", "mascara-oni": "rosto",
  "corrente-ouro": "rosto", "bandana-vermelha": "cabeca",
  monoculo: "rosto", "mochila-jato": "costas",
};
type EquippedSlots = { cabeca: string | null; rosto: string | null; costas: string | null };
function parseEquippedSlots(value: string | null | undefined): EquippedSlots {
  const out: EquippedSlots = { cabeca: null, rosto: null, costas: null };
  if (!value) return out;
  for (const part of value.split("|")) {
    const id = part.trim();
    const slot = ACCESSORY_SLOTS[id];
    if (slot) out[slot] = id;
  }
  return out;
}
function encodeEquippedSlots(eq: EquippedSlots): string | null {
  if (!eq.cabeca && !eq.rosto && !eq.costas) return null;
  return `${eq.cabeca ?? ""}|${eq.rosto ?? ""}|${eq.costas ?? ""}`;
}
function withEquippedSlot(
  value: string | null | undefined,
  slot: "cabeca" | "rosto" | "costas",
  id: string | null,
): string | null {
  const eq = parseEquippedSlots(value);
  eq[slot] = id;
  return encodeEquippedSlots(eq);
}
// Valida um equipado vindo do cliente (sala/arena): só ids que existem,
// um por encaixe, devolvido na forma canônica.
function sanitizeEquipped(value: string | null | undefined): string | null {
  return encodeEquippedSlots(parseEquippedSlots(value));
}

function parseOwned(json: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(json ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// Acessórios cosméticos em reforma (espelha ACCESSORIES_RETIRED em
// game.ts): compra/equipe recusados com aviso, sem tocar em posse,
// equipado, moedas ou Fragmentos de ninguém. Os registros ficam
// guardados pra converter/devolver quando os novos acessórios
// entrarem — ninguém perde o que comprou nem paga de novo.
const ACCESSORIES_RETIRED = true;
const ACCESSORIES_RETIRED_MSG =
  "Os acessórios estão em reforma pra combinar com o visual novo. O que você já comprou continua guardado na sua conta.";

// 🔮 Lojinha de Fragmentos: preços espelham FRAGMENT_ITEMS em game.ts.
// O servidor é a autoridade em preço, saldo e rotação semanal da skin.
const FRAGMENT_PRICES: Record<string, number> = {
  "acessorio-semana": 120,
  "cepa-primordial": 90,
  "titulo-lenda": 70,
  "essencia-dobrada": 25,
  "passiva-inicial": 15,
  "reroll-ban-extra": 10,
};
// Acessório em destaque da semana (espelha FRAGMENT_ACCESSORY_IDS em
// game.ts). Skin agora é só acessório; as skins de corpo antigas foram
// convertidas (ver ensureSkinConversion abaixo).
const FRAGMENT_ACCESSORY_IDS = [
  "corrente-ouro",
  "mochila-jato",
  "monoculo",
  "bandana-vermelha",
];
function fragmentAccessoryIdForDate(date: Date): string {
  const start = new Date(date.getFullYear(), 0, 1);
  const week = Math.floor((date.getTime() - start.getTime()) / (7 * 24 * 3600 * 1000));
  return FRAGMENT_ACCESSORY_IDS[week % FRAGMENT_ACCESSORY_IDS.length] ?? FRAGMENT_ACCESSORY_IDS[0]!;
}
// Skins exclusivas de Fragmentos do sistema antigo: quem comprou recebe
// os 120 🔮 de volta na conversão e o id sai dos itens permanentes.
const LEGACY_FRAGMENT_SKIN_IDS = [
  "fragmento-violeta",
  "coracao-de-petri",
  "eclipse-dourado",
  "aurora-fragmentada",
];
// Conversão das skins de corpo removidas: cada skin que o jogador já
// tinha desbloqueado (por dificuldade fechada ou chefões absorvidos)
// vira moedas da loja, uma única vez por skin. Valor: 150 base +
// 150 por dificuldade exigida + 30 por chefão exigido + 500 nas
// míticas. As duas iniciais valem 0 (todo mundo tinha). Quem alcançar
// o marco depois recebe o mesmo valor uma vez — ninguém perde o que
// conquistou e ninguém ganha duas vezes (ids pagos ficam gravados).
const LEGACY_SKIN_VALUES: { id: string; clearedReq: number; bossesReq: number; coins: number }[] = [
  { id: "verde", clearedReq: 0, bossesReq: 0, coins: 0 },
  { id: "azul", clearedReq: 0, bossesReq: 0, coins: 0 },
  { id: "rosa", clearedReq: 0, bossesReq: 1, coins: 180 },
  { id: "dourada", clearedReq: 1, bossesReq: 0, coins: 300 },
  { id: "cosmica", clearedReq: 2, bossesReq: 0, coins: 450 },
  { id: "lava", clearedReq: 3, bossesReq: 0, coins: 600 },
  { id: "prisma", clearedReq: 4, bossesReq: 0, coins: 750 },
  { id: "fantasma", clearedReq: 5, bossesReq: 0, coins: 900 },
  { id: "sakura", clearedReq: 0, bossesReq: 2, coins: 210 },
  { id: "mel", clearedReq: 0, bossesReq: 3, coins: 240 },
  { id: "trovao", clearedReq: 0, bossesReq: 4, coins: 270 },
  { id: "oceano", clearedReq: 0, bossesReq: 6, coins: 330 },
  { id: "veneno", clearedReq: 0, bossesReq: 8, coins: 390 },
  { id: "gelo", clearedReq: 3, bossesReq: 0, coins: 600 },
  { id: "pordosol", clearedReq: 0, bossesReq: 10, coins: 450 },
  { id: "galaxia", clearedReq: 0, bossesReq: 12, coins: 510 },
  { id: "sombra", clearedReq: 0, bossesReq: 15, coins: 600 },
  { id: "menta", clearedReq: 0, bossesReq: 5, coins: 300 },
  { id: "cafe", clearedReq: 0, bossesReq: 7, coins: 360 },
  { id: "fenix", clearedReq: 0, bossesReq: 18, coins: 1190 },
  { id: "neon", clearedReq: 0, bossesReq: 22, coins: 1310 },
  { id: "tempestade-viva", clearedReq: 0, bossesReq: 26, coins: 1430 },
  { id: "cosmos-infinito", clearedReq: 0, bossesReq: 30, coins: 1550 },
  { id: "aurora-celestial", clearedReq: 0, bossesReq: 34, coins: 1670 },
  { id: "gelo-fogo", clearedReq: 5, bossesReq: 0, coins: 1400 },
  { id: "extincao-carmesim", clearedReq: 6, bossesReq: 0, coins: 1550 },
  { id: "vazio-primordial", clearedReq: 7, bossesReq: 0, coins: 1700 },
];
interface SkinConversion { coins: number; fragments: number; skins: string[] }
function parseSkinConversion(json: string | null | undefined): SkinConversion {
  try {
    const raw = JSON.parse(json ?? "null") as Partial<SkinConversion> | null;
    if (!raw || typeof raw !== "object") return { coins: 0, fragments: 0, skins: [] };
    return {
      coins: typeof raw.coins === "number" ? raw.coins : 0,
      fragments: typeof raw.fragments === "number" ? raw.fragments : 0,
      skins: Array.isArray(raw.skins) ? raw.skins.filter((x): x is string => typeof x === "string") : [],
    };
  } catch {
    return { coins: 0, fragments: 0, skins: [] };
  }
}
// Roda na leitura do progresso: converte o que ainda não foi convertido
// e devolve a linha atualizada. Conta/progresso nunca é apagado.
async function ensureSkinConversion(ctx: Ctx, key: string): Promise<ProgressRow | undefined> {
  const row = await getProgressRow(ctx, key);
  if (!row) return row;
  const done = parseSkinConversion(row.skinConversion);
  const items = parseOwned(row.fragmentItems);
  const legacyOwned = items.filter((id) => LEGACY_FRAGMENT_SKIN_IDS.includes(id));
  const newlyUnlocked = LEGACY_SKIN_VALUES.filter(
    (skin) =>
      skin.coins > 0 &&
      row.cleared >= skin.clearedReq &&
      row.bossesTotal >= skin.bossesReq &&
      !done.skins.includes(skin.id),
  );
  if (newlyUnlocked.length === 0 && legacyOwned.length === 0 && row.preferredSkin === 0) {
    return row;
  }
  const coinsGain = newlyUnlocked.reduce((sum, skin) => sum + skin.coins, 0);
  const fragmentsGain = legacyOwned.length * 120;
  const next: SkinConversion = {
    coins: done.coins + coinsGain,
    fragments: done.fragments + fragmentsGain,
    skins: [...done.skins, ...newlyUnlocked.map((skin) => skin.id), ...legacyOwned],
  };
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.progress)
    .set({
      coins: row.coins + coinsGain,
      fragments: row.fragments + fragmentsGain,
      fragmentItems: JSON.stringify(items.filter((id) => !LEGACY_FRAGMENT_SKIN_IDS.includes(id))),
      preferredSkin: 0,
      skinConversion: JSON.stringify(next),
      updatedAt: new Date(),
    })
    .where(eq(schema.progress.id, row.id));
  return getProgressRow(ctx, key);
}
const FRAGMENT_PER_MISSION = 6;
const FRAGMENT_ALL_MISSIONS_BONUS = 10;
// Desafio semanal: Fragmentos por meta (horda 10, horda 15, vitória),
// uma vez por meta por semana. Espelha WEEKLY_TIERS de community.ts.
const WEEKLY_TIER_FRAGMENTS = [15, 10, 15];

const fragmentView = z.object({
  fragments: z.number(),
  items: z.array(z.string()),
  passiveCharges: z.number(),
  rerollCharges: z.number(),
  essenceBoostRuns: z.number(),
  title: z.string().nullable(),
});
function toFragmentView(row: ProgressRow | undefined): z.infer<typeof fragmentView> {
  return {
    fragments: row?.fragments ?? 0,
    items: parseOwned(row?.fragmentItems),
    passiveCharges: row?.fragmentPassiveCharges ?? 0,
    rerollCharges: row?.fragmentRerollCharges ?? 0,
    essenceBoostRuns: row?.essenceBoostRuns ?? 0,
    title: row?.equippedTitle ?? null,
  };
}

// Powers picked in recent runs, newest first; they rest in the next runs.
function parseLastPicks(json: string | null | undefined): string[] {
  return parseOwned(json).filter((id) => ALL_POWERS.includes(id)).slice(0, 16);
}

// Fontes de dano do perfil: poderes + passiva/talento que devolvem dano.
const DAMAGE_SOURCE_IDS = [...ALL_POWERS, "sangue-acido", "casca-espinhosa"];

// Dano da vida inteira por poder (perfil): JSON { poderId: dano }.
function parseLifetimeDamage(json: string | null | undefined): Record<string, number> {
  try {
    const parsed = JSON.parse(json ?? "{}") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [id, dmg] of Object.entries(parsed as Record<string, unknown>)) {
      if (DAMAGE_SOURCE_IDS.includes(id) && typeof dmg === "number" && dmg > 0) {
        out[id] = Math.min(1e12, Math.round(dmg));
      }
    }
    return out;
  } catch {
    return {};
  }
}

const preferencesView = z.object({
  name: z.string(),
  muted: z.boolean(),
  difficulty: z.number(),
  skin: z.number(),
  lastPicks: z.array(z.string()),
  fxOpacity: z.number(),
  damageNumbers: z.boolean(),
  damageSize: z.number(),
  reduceFlash: z.boolean(),
  qualityMode: z.number(),
  strain: z.number(),
  discovered: z.array(z.string()),
  // Idioma escolhido ("pt"/"en"); null = nunca escolheu (vale o do aparelho).
  language: z.enum(["pt", "en"]).nullable(),
});

type ProgressRow = typeof schema.progress.$inferSelect;

function toPreferences(row: ProgressRow | undefined): z.infer<typeof preferencesView> {
  return {
    name: row?.displayName ?? "",
    muted: (row?.muted ?? 0) === 1,
    difficulty: Math.min(6, Math.max(0, row?.preferredDifficulty ?? 0)),
    skin: Math.min(40, Math.max(0, row?.preferredSkin ?? 0)),
    lastPicks: parseLastPicks(row?.lastPicks),
    fxOpacity: Math.min(100, Math.max(25, row?.fxOpacity ?? 85)),
    damageNumbers: (row?.damageNumbers ?? 1) === 1,
    damageSize: Math.min(160, Math.max(70, row?.damageSize ?? 100)),
    reduceFlash: (row?.reduceFlash ?? 0) === 1,
    qualityMode: Math.min(3, Math.max(0, row?.qualityMode ?? 0)),
    strain: Math.min(5, Math.max(0, row?.preferredStrain ?? 0)),
    discovered: parseOwned(row?.discovered).slice(0, 80),
    language: row?.language === "en" ? "en" : row?.language === "pt" ? "pt" : null,
  };
}

// Árvore de talentos: espelho de TALENTS em game.ts. O servidor é a
// autoridade em custo, pré-requisito e saldo de essência.
const TALENT_DEFS: Record<string, { branch: string; tier: number; maxRank: number; baseCost: number }> = {
  "membrana-viva": { branch: "corpo", tier: 1, maxRank: 5, baseCost: 12 },
  "pele-grossa": { branch: "corpo", tier: 1, maxRank: 5, baseCost: 12 },
  "regeneracao-primordial": { branch: "corpo", tier: 2, maxRank: 4, baseCost: 28 },
  "corpo-escorregadio": { branch: "corpo", tier: 2, maxRank: 4, baseCost: 20 },
  "casca-espinhosa": { branch: "corpo", tier: 3, maxRank: 3, baseCost: 30 },
  "segunda-chance": { branch: "corpo", tier: 4, maxRank: 1, baseCost: 180 },
  "garras-afiadas": { branch: "predacao", tier: 1, maxRank: 5, baseCost: 12 },
  "olho-predador": { branch: "predacao", tier: 1, maxRank: 5, baseCost: 12 },
  "presas-vampiras": { branch: "predacao", tier: 2, maxRank: 4, baseCost: 30 },
  "alcance-predador": { branch: "predacao", tier: 2, maxRank: 4, baseCost: 20 },
  "golpe-fatal": { branch: "predacao", tier: 3, maxRank: 3, baseCost: 30 },
  "matador-de-chefoes": { branch: "predacao", tier: 4, maxRank: 1, baseCost: 180 },
  "nado-veloz": { branch: "mobilidade", tier: 1, maxRank: 5, baseCost: 12 },
  "ima-natural": { branch: "mobilidade", tier: 1, maxRank: 5, baseCost: 12 },
  "impulso-agil": { branch: "mobilidade", tier: 2, maxRank: 4, baseCost: 20 },
  "ancora-viva": { branch: "mobilidade", tier: 2, maxRank: 4, baseCost: 20 },
  "adrenalina-permanente": { branch: "mobilidade", tier: 3, maxRank: 3, baseCost: 30 },
  "fantasma-da-placa": { branch: "mobilidade", tier: 4, maxRank: 1, baseCost: 180 },
  "dna-esperto": { branch: "evolucao", tier: 1, maxRank: 5, baseCost: 12 },
  "ganancia-primordial": { branch: "evolucao", tier: 1, maxRank: 5, baseCost: 12 },
  "essencia-viva": { branch: "evolucao", tier: 2, maxRank: 4, baseCost: 20 },
  "sorte-primordial": { branch: "evolucao", tier: 2, maxRank: 4, baseCost: 24 },
  "dna-inicial": { branch: "evolucao", tier: 3, maxRank: 3, baseCost: 30 },
  "mente-primordial": { branch: "evolucao", tier: 4, maxRank: 1, baseCost: 180 },
};
const TALENT_TIER_POINTS = [0, 3, 8, 14];

function parseTalents(json: string | null | undefined): Record<string, number> {
  try {
    const parsed = JSON.parse(json ?? "{}") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [id, rank] of Object.entries(parsed as Record<string, unknown>)) {
      const def = TALENT_DEFS[id];
      if (def && typeof rank === "number" && rank > 0) {
        out[id] = Math.min(def.maxRank, Math.floor(rank));
      }
    }
    return out;
  } catch {
    return {};
  }
}

// Curva nova de custo (espelho de talentCost em game.ts): base do ramo
// acessível, andares de cima e lendários bem mais caros.
const TALENT_TIER_COST_MUL = [1, 1.7, 3.0, 3.6];
function talentCost(def: { baseCost: number; tier: number }, currentRank: number): number {
  const tierMul = TALENT_TIER_COST_MUL[def.tier - 1] ?? 1;
  const growth = def.tier === 1 ? 1.55 : 1.8;
  return Math.round(def.baseCost * tierMul * Math.pow(growth, currentRank));
}

function branchPoints(talents: Record<string, number>, branch: string): number {
  return Object.entries(TALENT_DEFS)
    .filter(([, def]) => def.branch === branch)
    .reduce((sum, [id, def]) => sum + Math.min(def.maxRank, talents[id] ?? 0), 0);
}

function talentSpent(talents: Record<string, number>): number {
  let total = 0;
  for (const [id, def] of Object.entries(TALENT_DEFS)) {
    const rank = Math.min(def.maxRank, talents[id] ?? 0);
    for (let r = 0; r < rank; r++) total += talentCost(def, r);
  }
  return total;
}

const talentsView = z.record(z.string(), z.number());

const walletView = z.object({
  coins: z.number(),
  owned: z.array(z.string()),
  equipped: z.string().nullable(),
});

async function getProgressRow(ctx: Ctx, key: string) {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.progress)
    .where(eq(schema.progress.playerKey, key))
    .limit(1);
  return rows[0];
}

// Fixed access code (AMEBA-XXXX-XXXX): issued once per account and never
// changed — it is the player's no-password sign-in on any device.
// Whoever holds the code can sign into the account, so the UI tells the
// player to keep it private. Each copy of the game (Muse, public link)
// has its own database, so the code creates/loads the account in the
// copy where it is typed; the sync code below merges progress between
// copies when the player switches places.
function makePlayerCode(): string {
  const part = () =>
    Array.from({ length: 4 }, () =>
      CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)],
    ).join("");
  return `AMEBA-${part()}-${part()}`;
}

async function ensurePlayerCode(ctx: Ctx, key: string): Promise<string> {
  const db = ctx.db<typeof schema>();
  const existing = await getProgressRow(ctx, key);
  if (existing?.code) return existing.code;
  if (key.startsWith("code:")) {
    // The account key itself carries the fixed access code; issuing a
    // different random code here would break the player's one code.
    const code = key.slice(5);
    if (existing) {
      await db
        .update(schema.progress)
        .set({ code, updatedAt: new Date() })
        .where(eq(schema.progress.id, existing.id));
    } else {
      await db.insert(schema.progress).values({ playerKey: key, code });
    }
    return code;
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = makePlayerCode();
    const clash = await db
      .select()
      .from(schema.progress)
      .where(eq(schema.progress.code, code))
      .limit(1);
    if (clash[0]) continue;
    if (existing) {
      await db
        .update(schema.progress)
        .set({ code, updatedAt: new Date() })
        .where(eq(schema.progress.id, existing.id));
    } else {
      await db.insert(schema.progress).values({ playerKey: key, code });
    }
    return code;
  }
  throw new Error("Não consegui gerar seu código agora. Tenta de novo.");
}

// ---------- Sync code (AMEBA2-…): progress that travels inside the code ----------
// The public share link is a copy of the space with its OWN database, and
// the platform offers no storage shared between the original and the
// copy, so progress cannot sync by itself. This code encodes the full
// progress snapshot (base32 + CRC checksum) plus the fixed access code,
// so one paste merges progress into the same account in the other copy.
// Merging takes the best of both sides (max/union), never deletes the
// source, and pasting the same code twice changes nothing.
const ACCESSORY_IDS = Object.keys(ACCESSORY_PRICES);
const TALENT_IDS = Object.keys(TALENT_DEFS);
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string): Uint8Array | null {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of text) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function checksumText(bytes: Uint8Array): string {
  let n = crc32(bytes) & 0x3fffffff;
  let out = "";
  for (let i = 0; i < 6; i++) {
    out = BASE32_ALPHABET[n & 31] + out;
    n >>>= 5;
  }
  return out;
}

interface ProgressSnapshot {
  cleared: number;
  victories: number;
  bossesTotal: number;
  runs: number;
  coins: number;
  essence: number;
  fragments: number;
  fragmentItems: string[];
  fragmentPassiveCharges: number;
  fragmentRerollCharges: number;
  essenceBoostRuns: number;
  equippedTitle: string | null;
  talents: Record<string, number>;
  owned: string[];
  equipped: string | null;
  displayName: string | null;
  muted: number;
  preferredDifficulty: number;
  preferredSkin: number;
  lastPicks: string[];
  // The player's fixed access code, so syncing into another copy of the
  // game lands on the same account (same code) there.
  accessCode: string | null;
  // Dano acumulado por poder (perfil), pra conquista viajar junto.
  lifetimeDamage: Record<string, number>;
  // Conversão das skins de corpo já paga (ids), pra sincronizar entre
  // cópias sem pagar a mesma skin duas vezes.
  skinConversion: SkinConversion;
  // Best finished runs, so the ranking follows the player too:
  // [mode 0=solo 1=coop, seconds, kills, level, bosses, difficulty, victory, wave]
  records: number[][];
}

function snapshotFromRow(
  row: ProgressRow | undefined,
  records: number[][],
): ProgressSnapshot {
  return {
    cleared: row?.cleared ?? 0,
    victories: row?.victories ?? 0,
    bossesTotal: row?.bossesTotal ?? 0,
    runs: row?.runs ?? 0,
    coins: row?.coins ?? 0,
    essence: row?.essence ?? 0,
    fragments: row?.fragments ?? 0,
    fragmentItems: parseOwned(row?.fragmentItems),
    fragmentPassiveCharges: row?.fragmentPassiveCharges ?? 0,
    fragmentRerollCharges: row?.fragmentRerollCharges ?? 0,
    essenceBoostRuns: row?.essenceBoostRuns ?? 0,
    equippedTitle: row?.equippedTitle ?? null,
    talents: parseTalents(row?.talents),
    owned: parseOwned(row?.ownedAccessories).filter((id) => ACCESSORY_IDS.includes(id)),
    equipped: row?.equippedAccessory ?? null,
    displayName: row?.displayName ?? null,
    muted: row?.muted ?? 0,
    preferredDifficulty: row?.preferredDifficulty ?? 0,
    preferredSkin: row?.preferredSkin ?? 0,
    lastPicks: parseLastPicks(row?.lastPicks),
    accessCode: row?.code ?? null,
    lifetimeDamage: parseLifetimeDamage(row?.lifetimeDamage),
    skinConversion: parseSkinConversion(row?.skinConversion),
    records,
  };
}

function buildSaveCode(snap: ProgressSnapshot): string {
  const payload = {
    v: 2,
    cl: snap.cleared,
    vi: snap.victories,
    b: snap.bossesTotal,
    r: snap.runs,
    c: snap.coins,
    e: snap.essence,
    fr: snap.fragments,
    fi: snap.fragmentItems,
    fp: snap.fragmentPassiveCharges,
    frr: snap.fragmentRerollCharges,
    eb: snap.essenceBoostRuns,
    ti: snap.equippedTitle ?? "",
    t: Object.entries(snap.talents)
      .map(([id, rank]) => [TALENT_IDS.indexOf(id), rank])
      .filter(([idx]) => (idx ?? -1) >= 0),
    o: snap.owned.map((id) => ACCESSORY_IDS.indexOf(id)).filter((i) => i >= 0),
    eq: (() => { const first = Object.values(parseEquippedSlots(snap.equipped)).find(Boolean); return first ? ACCESSORY_IDS.indexOf(first) : -1; })(),
    eqs: Object.values(parseEquippedSlots(snap.equipped)).map((id) => (id ? ACCESSORY_IDS.indexOf(id) : -1)),
    n: snap.displayName ?? "",
    m: snap.muted,
    d: snap.preferredDifficulty,
    s: snap.preferredSkin,
    p: snap.lastPicks.map((id) => ALL_POWERS.indexOf(id)).filter((i) => i >= 0),
    ac: snap.accessCode ?? "",
    ld: Object.entries(snap.lifetimeDamage)
      .map(([id, dmg]) => [DAMAGE_SOURCE_IDS.indexOf(id), Math.round(dmg)])
      .filter(([idx]) => (idx ?? -1) >= 0),
    rec: snap.records,
    sc: [snap.skinConversion.coins, snap.skinConversion.fragments, snap.skinConversion.skins],
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const body = base32Encode(bytes) + checksumText(bytes);
  const grouped = body.replace(/(.{4})/g, "$1-").replace(/-$/, "");
  return `AMEBA2-${grouped}`;
}

function clampInt(value: unknown, min: number, max: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : 0;
  return Math.min(max, Math.max(min, n));
}

function parseSaveCode(compact: string): ProgressSnapshot | null {
  const body = compact.slice("AMEBA2".length);
  if (body.length < 12) return null;
  const bytes = base32Decode(body.slice(0, -6));
  if (!bytes || checksumText(bytes) !== body.slice(-6)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  if (p.v !== 2) return null;
  const talents: Record<string, number> = {};
  if (Array.isArray(p.t)) {
    for (const pair of p.t.slice(0, TALENT_IDS.length)) {
      if (!Array.isArray(pair)) continue;
      const id = TALENT_IDS[clampInt(pair[0], 0, TALENT_IDS.length - 1)];
      const def = id ? TALENT_DEFS[id] : undefined;
      if (id && def) talents[id] = clampInt(pair[1], 0, def.maxRank);
    }
  }
  const owned = Array.isArray(p.o)
    ? Array.from(
        new Set(
          p.o
            .slice(0, ACCESSORY_IDS.length)
            .map((i) => ACCESSORY_IDS[clampInt(i, 0, ACCESSORY_IDS.length - 1)])
            .filter((id): id is string => typeof id === "string"),
        ),
      )
    : [];
  const eqIdx = clampInt(p.eq, -1, ACCESSORY_IDS.length - 1);
  let equipped: string | null = eqIdx >= 0 ? (ACCESSORY_IDS[eqIdx] ?? null) : null;
  if (Array.isArray(p.eqs)) {
    const slots: EquippedSlots = { cabeca: null, rosto: null, costas: null };
    for (const rawIdx of p.eqs.slice(0, 3)) {
      const id = ACCESSORY_IDS[clampInt(rawIdx, -1, ACCESSORY_IDS.length - 1)];
      const slot = id ? ACCESSORY_SLOTS[id] : undefined;
      if (id && slot) slots[slot] = id;
    }
    equipped = encodeEquippedSlots(slots) ?? equipped;
  }
  const records: number[][] = [];
  if (Array.isArray(p.rec)) {
    for (const rec of p.rec.slice(0, 5)) {
      if (!Array.isArray(rec) || rec.length < 8) continue;
      records.push([
        clampInt(rec[0], 0, 1),
        clampInt(rec[1], 0, 86400),
        clampInt(rec[2], 0, 1000000),
        clampInt(rec[3], 0, 1000),
        clampInt(rec[4], 0, 1000),
        clampInt(rec[5], 0, 6),
        clampInt(rec[6], 0, 1),
        clampInt(rec[7], 0, 10000),
      ]);
    }
  }
  return {
    cleared: clampInt(p.cl, 0, 7),
    victories: clampInt(p.vi, 0, 100000),
    bossesTotal: clampInt(p.b, 0, 1000000),
    runs: clampInt(p.r, 0, 100000),
    coins: clampInt(p.c, 0, 10000000),
    essence: clampInt(p.e, 0, 1000000),
    fragments: clampInt(p.fr, 0, 1000000),
    fragmentItems: Array.isArray(p.fi)
      ? p.fi.filter((x): x is string => typeof x === "string").slice(0, 40)
      : [],
    fragmentPassiveCharges: clampInt(p.fp, 0, 10000),
    fragmentRerollCharges: clampInt(p.frr, 0, 10000),
    essenceBoostRuns: clampInt(p.eb, 0, 10000),
    equippedTitle: typeof p.ti === "string" && p.ti ? p.ti.slice(0, 40) : null,
    talents,
    owned,
    equipped: (() => { const eq = parseEquippedSlots(equipped); for (const k of ["cabeca", "rosto", "costas"] as const) { if (eq[k] && !owned.includes(eq[k]!)) eq[k] = null; } return encodeEquippedSlots(eq); })(),
    displayName:
      typeof p.n === "string" && p.n.trim() ? p.n.trim().slice(0, 24) : null,
    muted: clampInt(p.m, 0, 1),
    preferredDifficulty: clampInt(p.d, 0, 6),
    preferredSkin: clampInt(p.s, 0, 40),
    lastPicks: Array.isArray(p.p)
      ? p.p
          .slice(0, 16)
          .map((i) => ALL_POWERS[clampInt(i, 0, ALL_POWERS.length - 1)])
          .filter((id): id is string => typeof id === "string")
      : [],
    accessCode:
      typeof p.ac === "string" ? normalizeAccessCode(p.ac) : null,
    lifetimeDamage: (() => {
      const out: Record<string, number> = {};
      if (Array.isArray(p.ld)) {
        for (const pair of p.ld.slice(0, DAMAGE_SOURCE_IDS.length)) {
          if (!Array.isArray(pair)) continue;
          const id = DAMAGE_SOURCE_IDS[clampInt(pair[0], 0, DAMAGE_SOURCE_IDS.length - 1)];
          if (id) out[id] = clampInt(pair[1], 0, 1000000000);
        }
      }
      return out;
    })(),
    records,
    skinConversion: (() => {
      const raw = Array.isArray(p.sc) ? p.sc : [];
      return {
        coins: clampInt(raw[0], 0, 10000000),
        fragments: clampInt(raw[1], 0, 1000000),
        skins: Array.isArray(raw[2])
          ? raw[2].filter((x): x is string => typeof x === "string").slice(0, 40)
          : [],
      };
    })(),
  };
}

// Merges a snapshot into the current player's row keeping the best of
// both sides. The source of the code is never touched, so the original
// progress survives wherever the code is pasted.
async function applySnapshot(
  ctx: Ctx,
  key: string,
  snap: ProgressSnapshot,
  opts: { adoptCode?: boolean } = {},
): Promise<{ coins: number; cleared: number }> {
  const db = ctx.db<typeof schema>();
  const current = await getProgressRow(ctx, key);
  const owned = Array.from(
    new Set([...parseOwned(current?.ownedAccessories), ...snap.owned]),
  );
  const mergedTalents = parseTalents(current?.talents);
  for (const [id, rank] of Object.entries(snap.talents)) {
    mergedTalents[id] = Math.max(mergedTalents[id] ?? 0, rank);
  }
  const equipped = current?.equippedAccessory ?? snap.equipped;
  const merged = {
    cleared: Math.max(current?.cleared ?? 0, snap.cleared),
    victories: Math.max(current?.victories ?? 0, snap.victories),
    bossesTotal: Math.max(current?.bossesTotal ?? 0, snap.bossesTotal),
    runs: Math.max(current?.runs ?? 0, snap.runs),
    coins: Math.max(current?.coins ?? 0, snap.coins),
    essence: Math.max(current?.essence ?? 0, snap.essence),
    fragments: Math.max(current?.fragments ?? 0, snap.fragments),
    fragmentItems: JSON.stringify(
      Array.from(new Set([...parseOwned(current?.fragmentItems), ...snap.fragmentItems])),
    ),
    fragmentPassiveCharges: Math.max(current?.fragmentPassiveCharges ?? 0, snap.fragmentPassiveCharges),
    fragmentRerollCharges: Math.max(current?.fragmentRerollCharges ?? 0, snap.fragmentRerollCharges),
    essenceBoostRuns: Math.max(current?.essenceBoostRuns ?? 0, snap.essenceBoostRuns),
    equippedTitle: current?.equippedTitle ?? snap.equippedTitle,
    talents: JSON.stringify(mergedTalents),
    ownedAccessories: JSON.stringify(owned),
    equippedAccessory: (() => { const eq = parseEquippedSlots(equipped); for (const k of ["cabeca", "rosto", "costas"] as const) { if (eq[k] && !owned.includes(eq[k]!)) eq[k] = null; } return encodeEquippedSlots(eq); })(),
    displayName: current?.displayName || snap.displayName,
    muted: snap.muted,
    preferredDifficulty: snap.preferredDifficulty,
    preferredSkin: snap.preferredSkin,
    lifetimeDamage: JSON.stringify(
      (() => {
        const mergedDmg = parseLifetimeDamage(current?.lifetimeDamage);
        for (const [id, dmg] of Object.entries(snap.lifetimeDamage)) {
          mergedDmg[id] = Math.max(mergedDmg[id] ?? 0, dmg);
        }
        return mergedDmg;
      })(),
    ),
    skinConversion: JSON.stringify((() => {
      const cur = parseSkinConversion(current?.skinConversion);
      return {
        coins: Math.max(cur.coins, snap.skinConversion.coins),
        fragments: Math.max(cur.fragments, snap.skinConversion.fragments),
        skins: Array.from(new Set([...cur.skins, ...snap.skinConversion.skins])),
      };
    })()),
    lastPicks: JSON.stringify(
      Array.from(
        new Set([...snap.lastPicks, ...parseLastPicks(current?.lastPicks)]),
      ).slice(0, 16),
    ),
    updatedAt: new Date(),
  };
  if (current) {
    await db
      .update(schema.progress)
      .set(merged)
      .where(eq(schema.progress.id, current.id));
  } else {
    await db.insert(schema.progress).values({ playerKey: key, ...merged });
  }
  // Adopt the snapshot's fixed access code when asked (syncing into a
  // copy where this account doesn't exist yet): the code stays the same
  // everywhere instead of a new random one being issued here.
  if (opts.adoptCode && snap.accessCode) {
    const holder = await db
      .select()
      .from(schema.progress)
      .where(eq(schema.progress.code, snap.accessCode))
      .limit(1);
    if (!holder[0] || holder[0].playerKey === key) {
      await db
        .update(schema.progress)
        .set({ code: snap.accessCode, updatedAt: new Date() })
        .where(eq(schema.progress.playerKey, key));
    }
  }
  await ensurePlayerCode(ctx, key);
  // Best runs travel too, unless an identical run is already ranked here
  // (pasting your own code where you already play must not duplicate it).
  const recordName = merged.displayName || "Ameba";
  for (const rec of snap.records) {
    const [mode = 0, seconds = 0, kills = 0, level = 0, bosses = 0, difficulty = 0, victory = 0, wave = 0] = rec;
    const existing = await db
      .select()
      .from(schema.records)
      .where(eq(schema.records.name, recordName))
      .limit(50);
    const duplicate = existing.some(
      (row) =>
        row.mode === (mode === 1 ? "coop" : "solo") &&
        row.seconds === seconds &&
        row.kills === kills &&
        row.level === level &&
        row.wave === wave,
    );
    if (!duplicate) {
      await db.insert(schema.records).values({
        playerKey: key,
        name: recordName,
        mode: mode === 1 ? "coop" : "solo",
        seconds,
        kills,
        level,
        bosses,
        difficulty,
        victory,
        wave,
      });
    }
  }
  ctx.invalidateQueries();
  return { coins: merged.coins, cleared: merged.cleared };
}

async function bumpProgress(
  ctx: Ctx,
  key: string,
  patch: { clearedAtLeast?: number; victory?: boolean; bosses?: number; run?: boolean },
) {
  const db = ctx.db<typeof schema>();
  const existing = await getProgressRow(ctx, key);
  const next = {
    cleared: Math.max(existing?.cleared ?? 0, patch.clearedAtLeast ?? 0),
    victories: (existing?.victories ?? 0) + (patch.victory ? 1 : 0),
    bossesTotal: (existing?.bossesTotal ?? 0) + (patch.bosses ?? 0),
    runs: (existing?.runs ?? 0) + (patch.run ? 1 : 0),
    updatedAt: new Date(),
  };
  if (existing) {
    await db.update(schema.progress).set(next).where(eq(schema.progress.id, existing.id));
  } else {
    await db.insert(schema.progress).values({ playerKey: key, ...next });
  }
  return next;
}


// ---------- Perfil do jogador (conquistas + medalhas) ----------
// Estatísticas derivadas dos recordes já gravados (retroativo: quem já
// jogou vê horda máxima, dificuldades, chefões etc. sem migração de
// dados) + dano acumulado por poder, que passa a somar a cada run.
// O perfil público usa um id opaco próprio; a chave interna do jogador
// (que autoriza progresso/moedas) nunca sai do servidor.
const profileView = z.object({
  name: z.string(),
  // Legado (skin de corpo removida); o visual é o personagem abaixo.
  skin: z.number(),
  strain: z.number(),
  accessory: z.string().nullable(),
  title: z.string().nullable(),
  cleared: z.number(),
  victories: z.number(),
  runs: z.number(),
  soloRuns: z.number(),
  coopRuns: z.number(),
  dailyRuns: z.number(),
  weeklyRuns: z.number(),
  bossesTotal: z.number(),
  totalKills: z.number(),
  totalSeconds: z.number(),
  bestWave: z.number(),
  bestLevel: z.number(),
  bestByDifficulty: z.array(
    z.object({
      difficulty: z.number(),
      bestWave: z.number(),
      victories: z.number(),
      runs: z.number(),
    }),
  ),
  damageByPower: z.array(z.object({ powerId: z.string(), damage: z.number() })),
});

async function ensurePublicId(ctx: Ctx, key: string): Promise<string> {
  const db = ctx.db<typeof schema>();
  const existing = await getProgressRow(ctx, key);
  if (existing?.publicId) return existing.publicId;
  for (let attempt = 0; attempt < 8; attempt++) {
    const id = Array.from({ length: 10 }, () =>
      CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)],
    ).join("");
    const clash = await db
      .select()
      .from(schema.progress)
      .where(eq(schema.progress.publicId, id))
      .limit(1);
    if (clash[0]) continue;
    if (existing) {
      await db
        .update(schema.progress)
        .set({ publicId: id, updatedAt: new Date() })
        .where(eq(schema.progress.id, existing.id));
    } else {
      await db.insert(schema.progress).values({ playerKey: key, publicId: id });
    }
    return id;
  }
  throw new Error("Não consegui gerar o perfil agora. Tenta de novo.");
}

async function buildProfile(
  ctx: Ctx,
  key: string,
): Promise<z.infer<typeof profileView>> {
  const db = ctx.db<typeof schema>();
  const row = await getProgressRow(ctx, key);
  const recs = await db
    .select()
    .from(schema.records)
    .where(eq(schema.records.playerKey, key))
    .orderBy(desc(schema.records.createdAt))
    .limit(5000);
  const byDiff = Array.from({ length: 7 }, (_, difficulty) => ({
    difficulty,
    bestWave: 0,
    victories: 0,
    runs: 0,
  }));
  let totalKills = 0;
  let totalSeconds = 0;
  let bestWave = 0;
  let bestLevel = 0;
  let soloRuns = 0;
  let coopRuns = 0;
  let dailyRuns = 0;
  let weeklyRuns = 0;
  let recordBosses = 0;
  let recordVictories = 0;
  for (const rec of recs) {
    totalKills += rec.kills;
    totalSeconds += rec.seconds;
    recordBosses += rec.bosses;
    bestWave = Math.max(bestWave, rec.wave);
    bestLevel = Math.max(bestLevel, rec.level);
    if (rec.mode === "coop") coopRuns += 1;
    else soloRuns += 1;
    if (rec.daily) dailyRuns += 1;
    if (rec.weekly) weeklyRuns += 1;
    if (rec.victory === 1) recordVictories += 1;
    const slot = byDiff[Math.min(6, Math.max(0, rec.difficulty))];
    if (slot) {
      slot.runs += 1;
      slot.bestWave = Math.max(slot.bestWave, rec.wave);
      if (rec.victory === 1) slot.victories += 1;
    }
  }
  // Registro antigo sem horda gravada (wave=0): vitória/fechamento
  // prova pelo menos a horda final da campanha (20), sem inventar
  // horda infinita além disso.
  for (const slot of byDiff) {
    if (slot.victories > 0 || (row?.cleared ?? 0) > slot.difficulty) {
      slot.bestWave = Math.max(slot.bestWave, 20);
      bestWave = Math.max(bestWave, 20);
    }
  }
  const damageByPower = Object.entries(parseLifetimeDamage(row?.lifetimeDamage))
    .map(([powerId, damage]) => ({ powerId, damage }))
    .sort((a, b) => b.damage - a.damage)
    .slice(0, 8);
  return {
    name: row?.displayName || recs[0]?.name || "Ameba",
    skin: 0,
    strain: Math.min(5, Math.max(0, row?.preferredStrain ?? 0)),
    accessory: row?.equippedAccessory ?? null,
    title: row?.equippedTitle ?? null,
    cleared: row?.cleared ?? 0,
    victories: Math.max(row?.victories ?? 0, recordVictories),
    runs: Math.max(row?.runs ?? 0, recs.length),
    soloRuns,
    coopRuns,
    dailyRuns,
    weeklyRuns,
    bossesTotal: Math.max(row?.bossesTotal ?? 0, recordBosses),
    totalKills,
    totalSeconds,
    bestWave,
    bestLevel,
    bestByDifficulty: byDiff,
    damageByPower,
  };
}

// Signing in (or syncing) must never lose progress earned in the current
// session: merge it into the account row, keeping the best of both. The
// account's own preferences (name, skin, difficulty, sound) win.
async function mergeSessionInto(ctx: Ctx, fromKey: string, toKey: string) {
  if (fromKey === toKey) return;
  const from = await getProgressRow(ctx, fromKey);
  if (!from) return;
  const hasProgress =
    from.coins > 0 || from.essence > 0 || from.fragments > 0 || from.cleared > 0 || from.runs > 0 ||
    from.bossesTotal > 0 || parseOwned(from.ownedAccessories).length > 0 ||
    Object.keys(parseTalents(from.talents)).length > 0;
  if (!hasProgress) return;
  const target = await getProgressRow(ctx, toKey);
  const snap = snapshotFromRow(from, []);
  snap.displayName = target?.displayName ?? snap.displayName;
  snap.muted = target?.muted ?? snap.muted;
  snap.preferredDifficulty = target?.preferredDifficulty ?? snap.preferredDifficulty;
  snap.preferredSkin = target?.preferredSkin ?? snap.preferredSkin;
  await applySnapshot(ctx, toKey, snap);
}

const roomPlayerView = z.object({
  name: z.string(),
  skin: z.number(),
  accessory: z.string().nullable(),
  unlocks: z.array(z.string()),
  avoid: z.array(z.string()),
  talents: talentsView,
});

const roomView = z.object({
  code: z.string(),
  status: z.enum(["waiting", "playing", "finished"]),
  isPublic: z.boolean(),
  serverName: z.string().nullable(),
  hostName: z.string(),
  guestName: z.string().nullable(),
  difficulty: z.number(),
  guestSkin: z.number(),
  guestAccessory: z.string().nullable(),
  guestUnlocks: z.array(z.string()),
  guestAvoid: z.array(z.string()),
  // Full roster, host first, guests in slot order (always compact:
  // leaving the lobby shifts everyone down).
  players: z.array(roomPlayerView),
  snapshot: z.string().nullable(),
  guestInput: z.string().nullable(),
  updatedAt: z.number(),
});

type RoomRow = typeof schema.rooms.$inferSelect;

interface GuestSlot {
  key: string | null;
  name: string | null;
  skin: number;
  accessory: string | null;
  unlocks: string | null;
  avoid: string | null;
  talents: string | null;
  input: string | null;
}

function guestSlots(row: RoomRow): GuestSlot[] {
  return [
    {
      key: row.guestKey, name: row.guestName, skin: row.guestSkin,
      accessory: row.guestAccessory, unlocks: row.guestUnlocks,
      avoid: row.guestAvoid, talents: row.guestTalents, input: row.guestInput,
    },
    {
      key: row.guest2Key, name: row.guest2Name, skin: row.guest2Skin,
      accessory: row.guest2Accessory, unlocks: row.guest2Unlocks,
      avoid: row.guest2Avoid, talents: row.guest2Talents, input: row.guest2Input,
    },
    {
      key: row.guest3Key, name: row.guest3Name, skin: row.guest3Skin,
      accessory: row.guest3Accessory, unlocks: row.guest3Unlocks,
      avoid: row.guest3Avoid, talents: row.guest3Talents, input: row.guest3Input,
    },
  ];
}

// Writes the three guest slots back as a partial row update.
function slotColumns(slots: GuestSlot[]) {
  const empty: GuestSlot = {
    key: null, name: null, skin: 1, accessory: null,
    unlocks: null, avoid: null, talents: null, input: null,
  };
  const [a = empty, b = empty, c = empty] = slots;
  return {
    guestKey: a.key, guestName: a.name, guestSkin: a.skin,
    guestAccessory: a.accessory, guestUnlocks: a.unlocks,
    guestAvoid: a.avoid, guestTalents: a.talents, guestInput: a.input,
    guest2Key: b.key, guest2Name: b.name, guest2Skin: b.skin,
    guest2Accessory: b.accessory, guest2Unlocks: b.unlocks,
    guest2Avoid: b.avoid, guest2Talents: b.talents, guest2Input: b.input,
    guest3Key: c.key, guest3Name: c.name, guest3Skin: c.skin,
    guest3Accessory: c.accessory, guest3Unlocks: c.unlocks,
    guest3Avoid: c.avoid, guest3Talents: c.talents, guest3Input: c.input,
  };
}

function toRoomView(row: RoomRow): z.infer<typeof roomView> {
  const guests = guestSlots(row).filter((g) => g.key !== null && g.name !== null);
  return {
    code: row.code,
    status: row.status,
    isPublic: row.isPublic === 1,
    serverName: row.serverName,
    hostName: row.hostName,
    guestName: row.guestName,
    difficulty: row.difficulty,
    guestSkin: row.guestSkin,
    guestAccessory: row.guestAccessory,
    guestUnlocks: row.guestUnlocks ? (JSON.parse(row.guestUnlocks) as string[]) : unlockedIds(0),
    guestAvoid: row.guestAvoid ? (JSON.parse(row.guestAvoid) as string[]) : [],
    players: [
      {
        name: row.hostName,
        skin: row.hostSkin,
        accessory: row.hostAccessory,
        unlocks: unlockedIds(0),
        avoid: [],
        talents: parseTalents(row.hostTalents),
      },
      ...guests.map((g) => ({
        name: g.name ?? "Ameba",
        skin: g.skin,
        accessory: g.accessory,
        unlocks: g.unlocks ? (JSON.parse(g.unlocks) as string[]) : unlockedIds(0),
        avoid: g.avoid ? (JSON.parse(g.avoid) as string[]) : [],
        talents: parseTalents(g.talents),
      })),
    ],
    snapshot: row.snapshot,
    guestInput: row.guestInput,
    updatedAt: row.updatedAt.getTime(),
  };
}

async function findRoom(ctx: Ctx, code: string): Promise<RoomRow | undefined> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.rooms)
    .where(eq(schema.rooms.code, code.toUpperCase()))
    .limit(1);
  return rows[0];
}


// ---- Modo Aberto (public plate, up to 30 real players) ----
// The first active player hosts and simulates; guests send input and
// render the host snapshot. Stale players (closed tab, lost signal) are
// swept after 12s and the oldest remaining player takes over as host,
// continuing from the last snapshot.
const ARENA_MAX = 30;
const ARENA_STALE_MS = 12000;

function makePublicId(): string {
  let id = "p-";
  for (let i = 0; i < 12; i++) {
    id += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return id;
}

const arenaPlayerView = z.object({
  id: z.string(),
  name: z.string(),
  skin: z.number(),
  accessory: z.string().nullable(),
  talents: talentsView,
});

async function arenaState(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const now = Date.now();
  const rows = await db.select().from(schema.arenaPlayers);
  const active = rows
    .filter((r) => now - r.lastSeen.getTime() < ARENA_STALE_MS)
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
  for (const stale of rows) {
    if (now - stale.lastSeen.getTime() >= ARENA_STALE_MS) {
      await db
        .delete(schema.arenaPlayers)
        .where(eq(schema.arenaPlayers.playerKey, stale.playerKey));
    }
  }
  for (const row of active) {
    if (!row.publicId) {
      row.publicId = makePublicId();
      await db
        .update(schema.arenaPlayers)
        .set({ publicId: row.publicId })
        .where(eq(schema.arenaPlayers.playerKey, row.playerKey));
    }
  }
  const worldRows = await db
    .select()
    .from(schema.arenaWorld)
    .where(eq(schema.arenaWorld.id, 1))
    .limit(1);
  let world = worldRows[0];
  if (!world) {
    await db.insert(schema.arenaWorld).values({ id: 1, hostKey: null, snapshot: null });
    world = { id: 1, hostKey: null, snapshot: null, updatedAt: new Date() };
  }
  let hostKey = world.hostKey;
  if (!hostKey || !active.some((r) => r.playerKey === hostKey)) {
    hostKey = active[0]?.playerKey ?? null;
    if (hostKey !== world.hostKey) {
      await db
        .update(schema.arenaWorld)
        .set({ hostKey, updatedAt: new Date() })
        .where(eq(schema.arenaWorld.id, 1));
    }
  }
  return { db, active, world, hostKey };
}

function arenaRoster(
  active: { publicId: string | null; name: string; skin: number; accessory: string | null; talents?: string | null }[],
) {
  return active.map((r) => ({
    id: r.publicId ?? "p-anon",
    name: r.name,
    skin: r.skin,
    accessory: r.accessory,
    talents: parseTalents(r.talents),
  }));
}

export const Actions = {
  createRoom: defineAction({
    description:
      "Creates a co-op room and returns its join code; the creator is the host. Public rooms appear in the multiplayer server list while waiting.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      name: z.string().trim().min(1).max(24),
      difficulty: z.number().int().min(0).max(6).default(0),
      skin: z.number().int().min(0).max(30).default(0),
      accessory: z.string().max(120).nullable().default(null),
      isPublic: z.boolean().default(false),
      serverName: z.string().trim().max(32).default(""),
      // Code already created on the fast relay: the room here (roster,
      // public listing, slow fallback) must carry the same code friends
      // type to join the relay.
      preferredCode: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/)
        .optional(),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      code: z.string(),
      isPublic: z.boolean(),
      serverName: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const prog = await getProgressRow(ctx, key);
      const serverName =
        args.serverName || (args.isPublic ? `Sala do ${args.name}` : null);
      // One waiting room per host: hosting again retires the old lobby
      // so the server list never shows a ghost of the same player.
      await db
        .update(schema.rooms)
        .set({ status: "finished", updatedAt: new Date() })
        .where(
          and(eq(schema.rooms.hostKey, key), eq(schema.rooms.status, "waiting")),
        );
      const hostFields = {
        hostKey: key,
        hostName: args.name,
        difficulty: args.difficulty,
        hostSkin: args.skin,
        hostAccessory:
          sanitizeEquipped(args.accessory),
        hostTalents: JSON.stringify(parseTalents(prog?.talents)),
        isPublic: args.isPublic ? 1 : 0,
        serverName,
        status: "waiting" as const,
        snapshot: null,
        ...slotColumns([null, null, null].map((_, i) => ({
          key: null, name: null, skin: i + 1, accessory: null,
          unlocks: null, avoid: null, talents: null, input: null,
        }))),
        updatedAt: new Date(),
      };
      const attempts = args.preferredCode ? 1 : 8;
      for (let attempt = 0; attempt < attempts; attempt++) {
        const code = args.preferredCode ?? makeCode();
        const existing = await findRoom(ctx, code);
        if (existing && existing.status !== "finished" && existing.hostKey !== key) {
          if (args.preferredCode) {
            return {
              ok: false,
              error: "code_in_use",
              code,
              isPublic: args.isPublic,
              serverName,
            };
          }
          continue;
        }
        if (existing) {
          // Recycle a finished room row (relay codes can repeat over
          // time; the code column is unique) or re-host our own room.
          await db
            .update(schema.rooms)
            .set(hostFields)
            .where(eq(schema.rooms.id, existing.id));
        } else {
          await db.insert(schema.rooms).values({ code, ...hostFields });
        }
        ctx.invalidateQueries();
        return { ok: true, error: null, code, isPublic: args.isPublic, serverName };
      }
      throw new Error("Não consegui criar a sala agora. Tenta de novo.");
    },
  }),

  listServers: defineAction({
    description:
      "Lists public co-op servers whose host is waiting for players, plus how many amebas are on the open plate right now.",
    request: z.object({
      clientId: z.string().min(4).max(64),
    }),
    response: z.object({
      servers: z.array(
        z.object({
          code: z.string(),
          serverName: z.string(),
          hostName: z.string(),
          difficulty: z.number(),
          playerCount: z.number(),
          maxPlayers: z.number(),
          players: z.array(
            z.object({
              name: z.string(),
              skin: z.number(),
              accessory: z.string().nullable(),
            }),
          ),
          waitingSeconds: z.number(),
          isMine: z.boolean(),
          alreadyIn: z.boolean(),
        }),
      ),
      arenaCount: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const now = Date.now();
      // The host's lobby polls getRoom, which heartbeats updatedAt.
      // A public room with no heartbeat for a minute is a host who
      // closed the tab: it drops off the list instead of trapping
      // joiners in a dead lobby.
      const rows = await db
        .select()
        .from(schema.rooms)
        .where(
          and(eq(schema.rooms.status, "waiting"), eq(schema.rooms.isPublic, 1)),
        )
        .orderBy(desc(schema.rooms.updatedAt))
        .limit(60);
      const servers = rows
        .filter((row) => now - row.updatedAt.getTime() < 60_000)
        .map((row) => {
          const guests = guestSlots(row).filter(
            (g) => g.key !== null && g.name !== null,
          );
          return {
            code: row.code,
            serverName: row.serverName ?? `Sala do ${row.hostName}`,
            hostName: row.hostName,
            difficulty: row.difficulty,
            playerCount: 1 + guests.length,
            maxPlayers: 4,
            players: [
              { name: row.hostName, skin: row.hostSkin, accessory: row.hostAccessory },
              ...guests.map((g) => ({
                name: g.name ?? "Ameba",
                skin: g.skin,
                accessory: g.accessory,
              })),
            ],
            waitingSeconds: Math.max(
              0,
              Math.floor((now - row.createdAt.getTime()) / 1000),
            ),
            isMine: row.hostKey === key,
            alreadyIn: guests.some((g) => g.key === key),
          };
        })
        .filter((s) => s.playerCount < s.maxPlayers || s.isMine || s.alreadyIn)
        .sort(
          (a, b) =>
            b.playerCount - a.playerCount ||
            a.waitingSeconds - b.waitingSeconds,
        )
        .slice(0, 30);
      const arenaRows = await db.select().from(schema.arenaPlayers);
      const arenaCount = arenaRows.filter(
        (r) => now - r.lastSeen.getTime() < ARENA_STALE_MS,
      ).length;
      return { servers, arenaCount };
    },
  }),

  joinRoom: defineAction({
    description: "Joins an existing co-op room by code (up to 4 players total).",
    request: z.object({
      code: z.string().trim().min(4).max(8),
      clientId: z.string().min(4).max(64),
      name: z.string().trim().min(1).max(24),
      skin: z.number().int().min(0).max(30).default(1),
      accessory: z.string().max(120).nullable().default(null),
      avoid: z.array(z.string().max(40)).max(24).default([]),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      slot: z.number(),
      room: roomView.nullable(),
    }),
    async handler(ctx, args) {
      const room = await findRoom(ctx, args.code);
      if (!room) {
        return { ok: false, error: "Sala não encontrada. Confere o código.", slot: -1, room: null };
      }
      const key = await resolvePlayerKey(ctx, args.clientId);
      if (room.hostKey === key) {
        return { ok: false, error: "Essa sala é sua — espera seus amigos entrarem nela.", slot: 0, room: null };
      }
      if (room.status === "finished") {
        return { ok: false, error: "Essa partida já terminou. Peça um código novo.", slot: -1, room: null };
      }
      const slots = guestSlots(room);
      const existingIdx = slots.findIndex((g) => g.key === key);
      if (existingIdx < 0 && room.status === "playing") {
        return { ok: false, error: "Essa partida já começou. Espera a próxima sala!", slot: -1, room: null };
      }
      const freeIdx = slots.findIndex((g) => g.key === null);
      if (existingIdx < 0 && freeIdx < 0) {
        return { ok: false, error: "Essa sala já está cheia: 4 amebas é o limite da placa!", slot: -1, room: null };
      }
      const idx = existingIdx >= 0 ? existingIdx : freeIdx;
      const db = ctx.db<typeof schema>();
      const prog = await getProgressRow(ctx, key);
      slots[idx] = {
        key,
        name: args.name,
        skin: args.skin,
        accessory:
          sanitizeEquipped(args.accessory),
        // Marcadores de carga de Fragmento viajam junto dos poderes:
        // o anfitrião aplica o bônus ao montar a partida.
        unlocks: JSON.stringify([
          ...unlockedIds(prog?.cleared ?? 0),
          ...((prog?.fragmentPassiveCharges ?? 0) > 0 ? ["frag:passiva"] : []),
          ...((prog?.fragmentRerollCharges ?? 0) > 0 ? ["frag:reroll"] : []),
        ]),
        avoid: JSON.stringify(
          args.avoid.length > 0
            ? args.avoid.filter((id) => ALL_POWERS.includes(id))
            : parseLastPicks(prog?.lastPicks),
        ),
        talents: JSON.stringify(parseTalents(prog?.talents)),
        input: slots[idx]?.input ?? null,
      };
      await db
        .update(schema.rooms)
        .set({ ...slotColumns(slots), updatedAt: new Date() })
        .where(eq(schema.rooms.id, room.id));
      ctx.invalidateQueries();
      const updated = await findRoom(ctx, args.code);
      return {
        ok: true,
        error: null,
        slot: idx + 1,
        room: updated ? toRoomView(updated) : null,
      };
    },
  }),

  getRoom: defineAction({
    description: "Reads a room's roster, status, latest host snapshot and your slot.",
    request: z.object({
      code: z.string().trim().min(4).max(8),
      clientId: z.string().min(4).max(64).optional(),
    }),
    response: z.object({ room: roomView.nullable(), yourSlot: z.number() }),
    async handler(ctx, args) {
      const room = await findRoom(ctx, args.code);
      if (!room) return { room: null, yourSlot: -1 };
      let yourSlot = -1;
      if (args.clientId) {
        const key = await resolvePlayerKey(ctx, args.clientId);
        if (room.hostKey === key) {
          yourSlot = 0;
          // Host heartbeat: the lobby poll keeps a waiting public
          // server listed; closing the tab lets it go stale and
          // disappear from the server list on its own.
          if (room.status === "waiting") {
            const db = ctx.db<typeof schema>();
            await db
              .update(schema.rooms)
              .set({ updatedAt: new Date() })
              .where(eq(schema.rooms.id, room.id));
          }
        } else {
          const idx = guestSlots(room).findIndex((g) => g.key === key);
          yourSlot = idx >= 0 ? idx + 1 : -1;
        }
      }
      return { room: toRoomView(room), yourSlot };
    },
  }),

  publishSnapshot: defineAction({
    description: "Host publishes the current game snapshot for the guest to render.",
    request: z.object({
      code: z.string().trim().min(4).max(8),
      clientId: z.string().min(4).max(64),
      snapshot: z.string().max(120000),
      status: z.enum(["playing", "finished"]),
    }),
    response: z.object({
      ok: z.boolean(),
      guestInput: z.string().nullable(),
      guestInputs: z.array(z.string().nullable()),
    }),
    async handler(ctx, args) {
      // Hot path (~15x/s during a run): read only the columns needed
      // (not the previous snapshot blob) and don't invalidate queries —
      // nothing renders snapshots through react-query, and invalidating
      // made every client refetch its progress mid-game, competing with
      // the sync traffic itself. That was part of the guest lag.
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({
          id: schema.rooms.id,
          hostKey: schema.rooms.hostKey,
          guestInput: schema.rooms.guestInput,
          guest2Input: schema.rooms.guest2Input,
          guest3Input: schema.rooms.guest3Input,
        })
        .from(schema.rooms)
        .where(eq(schema.rooms.code, args.code.toUpperCase()))
        .limit(1);
      const room = rows[0];
      const key = await resolvePlayerKey(ctx, args.clientId);
      if (!room || room.hostKey !== key) {
        return { ok: false, guestInput: null, guestInputs: [] };
      }
      await db
        .update(schema.rooms)
        .set({ snapshot: args.snapshot, status: args.status, updatedAt: new Date() })
        .where(eq(schema.rooms.id, room.id));
      return {
        ok: true,
        guestInput: room.guestInput,
        guestInputs: [room.guestInput, room.guest2Input, room.guest3Input],
      };
    },
  }),

  sendInput: defineAction({
    description: "Guest sends its joystick input (and mutation choice) to the host.",
    request: z.object({
      code: z.string().trim().min(4).max(8),
      clientId: z.string().min(4).max(64),
      input: z.string().max(2000),
    }),
    response: z.object({ ok: z.boolean(), snapshot: z.string().nullable() }),
    async handler(ctx, args) {
      // Hot path: light column read, write only this guest's own input
      // column (writing all slots from a stale read could clobber
      // another guest's fresh input), no query invalidation.
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({
          id: schema.rooms.id,
          guestKey: schema.rooms.guestKey,
          guest2Key: schema.rooms.guest2Key,
          guest3Key: schema.rooms.guest3Key,
          snapshot: schema.rooms.snapshot,
        })
        .from(schema.rooms)
        .where(eq(schema.rooms.code, args.code.toUpperCase()))
        .limit(1);
      const room = rows[0];
      if (!room) return { ok: false, snapshot: null };
      const key = await resolvePlayerKey(ctx, args.clientId);
      const idx = [room.guestKey, room.guest2Key, room.guest3Key].indexOf(key);
      if (idx < 0) return { ok: false, snapshot: null };
      const patch =
        idx === 0
          ? { guestInput: args.input }
          : idx === 1
            ? { guest2Input: args.input }
            : { guest3Input: args.input };
      await db
        .update(schema.rooms)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(schema.rooms.id, room.id));
      return { ok: true, snapshot: room.snapshot };
    },
  }),

  leaveRoom: defineAction({
    description: "Leaves or closes a co-op room.",
    request: z.object({
      code: z.string().trim().min(4).max(8),
      clientId: z.string().min(4).max(64),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const room = await findRoom(ctx, args.code);
      if (!room) return { ok: true };
      const key = await resolvePlayerKey(ctx, args.clientId);
      const db = ctx.db<typeof schema>();
      if (room.hostKey === key) {
        await db
          .update(schema.rooms)
          .set({ status: "finished", updatedAt: new Date() })
          .where(eq(schema.rooms.id, room.id));
      } else if (room.status === "waiting") {
        // Compact the roster so slot indexes always match player order.
        const slots = guestSlots(room).filter((g) => g.key !== key);
        while (slots.length < 3) {
          slots.push({
            key: null, name: null, skin: slots.length + 1, accessory: null,
            unlocks: null, avoid: null, talents: null, input: null,
          });
        }
        await db
          .update(schema.rooms)
          .set({ ...slotColumns(slots), updatedAt: new Date() })
          .where(eq(schema.rooms.id, room.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveRecord: defineAction({
    description: "Saves a finished run to the best-runs list.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      name: z.string().trim().min(1).max(24),
      mode: z.enum(["solo", "coop"]),
      seconds: z.number().int().min(0).max(86400),
      kills: z.number().int().min(0).max(1000000),
      level: z.number().int().min(1).max(1000),
      bosses: z.number().int().min(0).max(1000),
      difficulty: z.number().int().min(0).max(6).default(0),
      victory: z.boolean().default(false),
      wave: z.number().int().min(0).max(10000).default(0),
      daily: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      weekly: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      // Dano da run por poder: soma no dano da vida inteira (perfil).
      damageByPower: z
        .record(z.string().max(40), z.number().min(0).max(1000000000))
        .optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const prog = await getProgressRow(ctx, key);
      await db.insert(schema.records).values({
        title: prog?.equippedTitle ?? null,
        playerKey: key,
        name: args.name,
        mode: args.mode,
        seconds: args.seconds,
        kills: args.kills,
        level: args.level,
        bosses: args.bosses,
        difficulty: args.difficulty,
        victory: args.victory ? 1 : 0,
        wave: args.wave,
        daily: args.daily ?? null,
        weekly: args.weekly ?? null,
      });
      await bumpProgress(ctx, key, { bosses: args.bosses, run: true });
      if (args.damageByPower) {
        const fresh = await getProgressRow(ctx, key);
        const mergedDmg = parseLifetimeDamage(fresh?.lifetimeDamage);
        for (const [id, dmg] of Object.entries(args.damageByPower)) {
          if (DAMAGE_SOURCE_IDS.includes(id) && dmg > 0) {
            mergedDmg[id] = Math.min(1e12, (mergedDmg[id] ?? 0) + Math.round(dmg));
          }
        }
        if (fresh) {
          await db
            .update(schema.progress)
            .set({ lifetimeDamage: JSON.stringify(mergedDmg), updatedAt: new Date() })
            .where(eq(schema.progress.id, fresh.id));
        }
      }
      await ensurePublicId(ctx, key);
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  listRecords: defineAction({
    description: "Lists the best finished runs for the menu ranking, separated by difficulty (each difficulty has its own list), sortable by wave reached, survival time, kills, level or bosses, optionally filtered by solo/co-op, by daily challenge day or by weekly challenge week.",
    request: z.object({
      limit: z.number().int().positive().max(20).default(10),
      sort: z.enum(["wave", "seconds", "kills", "level", "bosses"]).default("wave"),
      mode: z.enum(["all", "solo", "coop"]).default("all"),
      // Ranking separado por dificuldade: índice em DIFFICULTIES (0=Normal
      // ... 6=Fim da Evolução). Omitido = todas (só o desafio diário usa).
      difficulty: z.number().int().min(0).max(6).optional(),
      daily: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      weekly: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      clientId: z.string().min(4).max(64).optional(),
    }),
    response: z.object({
      records: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          mode: z.enum(["solo", "coop"]),
          seconds: z.number(),
          kills: z.number(),
          level: z.number(),
          bosses: z.number(),
          difficulty: z.number(),
          victory: z.boolean(),
          wave: z.number(),
          title: z.string().nullable(),
          // Id opaco pra abrir o perfil público pelo ranking.
          profileId: z.string(),
          isMine: z.boolean(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const myKey = args.clientId ? await resolvePlayerKey(ctx, args.clientId) : null;
      const primary = {
        wave: schema.records.wave,
        seconds: schema.records.seconds,
        kills: schema.records.kills,
        level: schema.records.level,
        bosses: schema.records.bosses,
      }[args.sort];
      // Cada dificuldade tem sua própria lista: run longa no Normal não
      // domina o topo do Pesadelo. O desafio diário ignora a dificuldade
      // (mesma placa pra todo mundo naquele dia). Recordes antigos, de
      // antes das dificuldades existirem, têm difficulty=0 e ficam na
      // lista do Normal — nada é apagado.
      const conditions = [];
      if (args.daily) {
        conditions.push(eq(schema.records.daily, args.daily));
      } else if (args.weekly) {
        // Desafio semanal: lista única da semana, igual ao diário.
        conditions.push(eq(schema.records.weekly, args.weekly));
      } else {
        if (args.difficulty !== undefined) {
          conditions.push(eq(schema.records.difficulty, args.difficulty));
        }
        if (args.mode !== "all") {
          conditions.push(eq(schema.records.mode, args.mode));
        }
      }
      const base = db.select().from(schema.records);
      const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
      const rows = await filtered
        .orderBy(desc(primary), desc(schema.records.wave), desc(schema.records.seconds), desc(schema.records.kills))
        .limit(args.limit);
      const profileIds = new Map<string, string>();
      for (const row of rows) {
        if (!profileIds.has(row.playerKey)) {
          profileIds.set(row.playerKey, await ensurePublicId(ctx, row.playerKey));
        }
      }
      return {
        records: rows.map((row) => ({
          id: row.id,
          name: row.name,
          mode: row.mode,
          seconds: row.seconds,
          kills: row.kills,
          level: row.level,
          bosses: row.bosses,
          difficulty: row.difficulty,
          victory: row.victory === 1,
          wave: row.wave,
          title: row.title ?? null,
          profileId: profileIds.get(row.playerKey) ?? "",
          isMine: myKey !== null && row.playerKey === myKey,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    },
  }),

  getMyProfile: defineAction({
    description: "Reads the player's own profile: lifetime achievements (best wave overall and per difficulty, top damage power, runs, bosses, kills, play time) for the profile/medals screen.",
    request: z.object({ clientId: z.string().min(4).max(64) }),
    response: z.object({ profile: profileView }),
    async handler(ctx, args) {
      const key = await resolvePlayerKey(ctx, args.clientId);
      await ensurePublicId(ctx, key);
      return { profile: await buildProfile(ctx, key) };
    },
  }),

  getPublicProfile: defineAction({
    description: "Reads another player's public game profile by its opaque profile id (from the ranking): equipped skin/accessory/title, achievements, medals inputs, best wave per difficulty and top damage power. Game info only, nothing personal.",
    request: z.object({ profileId: z.string().min(4).max(32) }),
    response: z.object({ profile: profileView.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.progress)
        .where(eq(schema.progress.publicId, args.profileId))
        .limit(1);
      const owner = rows[0];
      if (!owner) return { profile: null };
      return { profile: await buildProfile(ctx, owner.playerKey) };
    },
  }),

  getProgress: defineAction({
    description: "Reads the player's meta-progression and saved preferences: difficulties cleared, victories, bosses absorbed, coin balance, accessories, name, sound, difficulty, recent power picks, the fixed access code and the sync code.",
    request: z.object({ clientId: z.string().min(4).max(64) }),
    response: z.object({
      cleared: z.number(),
      victories: z.number(),
      bossesTotal: z.number(),
      runs: z.number(),
      unlocked: z.array(z.string()),
      coins: z.number(),
      essence: z.number(),
      talents: talentsView,
      owned: z.array(z.string()),
      equipped: z.string().nullable(),
      // The player's fixed access code: issued once, never changes.
      code: z.string(),
      // True when this session is on an account (usuário/senha ou
      // código fixo), false for a temporary guest session.
      signedIn: z.boolean(),
      // Nome de usuário da conta logada (null sem login por senha).
      accountUsername: z.string().nullable(),
      // Self-contained sync code (AMEBA2-…): merges this progress into
      // another copy of the game, including the public browser link.
      saveCode: z.string(),
      preferences: preferencesView,
      missionsDay: z.string().nullable(),
      missionsDone: z.number(),
      weeklyKey: z.string().nullable(),
      weeklyClaimed: z.number(),
      hasSavedRun: z.boolean(),
      fragment: fragmentView,
      // Resumo da conversão das skins de corpo removidas (moedas e
      // Fragmentos recebidos, quantas skins), pra tela explicar.
      skinConversion: z.object({
        coins: z.number(),
        fragments: z.number(),
        skins: z.number(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const code = await ensurePlayerCode(ctx, key);
      const row = await ensureSkinConversion(ctx, key);
      const cleared = row?.cleared ?? 0;
      const bestRuns = await db
        .select()
        .from(schema.records)
        .where(eq(schema.records.playerKey, key))
        .orderBy(desc(schema.records.wave), desc(schema.records.seconds))
        .limit(5);
      const saveCode = buildSaveCode(
        snapshotFromRow(
          row,
          bestRuns.map((rec) => [
            rec.mode === "coop" ? 1 : 0,
            rec.seconds,
            rec.kills,
            rec.level,
            rec.bosses,
            rec.difficulty,
            rec.victory,
            rec.wave,
          ]),
        ),
      );
      return {
        cleared,
        victories: row?.victories ?? 0,
        bossesTotal: row?.bossesTotal ?? 0,
        runs: row?.runs ?? 0,
        unlocked: unlockedIds(cleared),
        coins: row?.coins ?? 0,
        essence: row?.essence ?? 0,
        talents: parseTalents(row?.talents),
        owned: parseOwned(row?.ownedAccessories),
        equipped: row?.equippedAccessory ?? null,
        code,
        signedIn: !key.startsWith("guest:"),
        accountUsername: ctx.accountUsername ?? null,
        saveCode,
        preferences: toPreferences(row),
        missionsDay: row?.missionsDay ?? null,
        missionsDone: row?.missionsDone ?? 0,
        weeklyKey: row?.weeklyKey ?? null,
        weeklyClaimed: row?.weeklyClaimed ?? 0,
        hasSavedRun: Boolean(row?.runSnapshot),
        fragment: toFragmentView(row),
        skinConversion: (() => {
          const conv = parseSkinConversion(row?.skinConversion);
          return { coins: conv.coins, fragments: conv.fragments, skins: conv.skins.length };
        })(),
      };
    },
  }),

  savePreferences: defineAction({
    description: "Saves the player's preferences (name, sound, difficulty) and/or records a power picked in a run, all in the space's own database.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      name: z.string().trim().max(24).optional(),
      muted: z.boolean().optional(),
      difficulty: z.number().int().min(0).max(6).optional(),
      skin: z.number().int().min(0).max(40).optional(),
      pickedPowerId: z.string().min(1).max(40).optional(),
      fxOpacity: z.number().int().min(25).max(100).optional(),
      damageNumbers: z.boolean().optional(),
      damageSize: z.number().int().min(70).max(160).optional(),
      reduceFlash: z.boolean().optional(),
      qualityMode: z.number().int().min(0).max(3).optional(),
      strain: z.number().int().min(0).max(5).optional(),
      discoveredCombo: z.string().min(1).max(40).optional(),
      language: z.enum(["pt", "en"]).optional(),
    }),
    response: z.object({ preferences: preferencesView }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const patch: Partial<ProgressRow> = { updatedAt: new Date() };
      if (args.name !== undefined) patch.displayName = args.name || null;
      if (args.muted !== undefined) patch.muted = args.muted ? 1 : 0;
      if (args.difficulty !== undefined) patch.preferredDifficulty = args.difficulty;
      if (args.skin !== undefined) patch.preferredSkin = args.skin;
      if (args.fxOpacity !== undefined) patch.fxOpacity = args.fxOpacity;
      if (args.damageNumbers !== undefined) patch.damageNumbers = args.damageNumbers ? 1 : 0;
      if (args.damageSize !== undefined) patch.damageSize = args.damageSize;
      if (args.reduceFlash !== undefined) patch.reduceFlash = args.reduceFlash ? 1 : 0;
      if (args.qualityMode !== undefined) patch.qualityMode = args.qualityMode;
      if (args.strain !== undefined) patch.preferredStrain = args.strain;
      if (args.language !== undefined) patch.language = args.language;
      if (args.discoveredCombo !== undefined) {
        const found = parseOwned(existing?.discovered);
        if (!found.includes(args.discoveredCombo)) {
          patch.discovered = JSON.stringify([...found, args.discoveredCombo].slice(0, 80));
        }
      }
      if (args.pickedPowerId !== undefined && ALL_POWERS.includes(args.pickedPowerId)) {
        const picks = [
          args.pickedPowerId,
          ...parseLastPicks(existing?.lastPicks).filter((id) => id !== args.pickedPowerId),
        ].slice(0, 16);
        patch.lastPicks = JSON.stringify(picks);
      }
      if (existing) {
        await db
          .update(schema.progress)
          .set(patch)
          .where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({ playerKey: key, ...patch });
      }
      ctx.invalidateQueries();
      const row = await getProgressRow(ctx, key);
      return { preferences: toPreferences(row) };
    },
  }),

  // Run solo salva na lojinha: fechar/recarregar não perde a partida.
  saveRunSnapshot: defineAction({
    description: "Saves the current solo run (at the between-wave shop) so it can be resumed later, or clears it with an empty snapshot.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      snapshot: z.string().max(120000),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const patch = {
        runSnapshot: args.snapshot ? args.snapshot : null,
        updatedAt: new Date(),
      };
      if (existing) {
        await db.update(schema.progress).set(patch).where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({ playerKey: key, ...patch });
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  loadRunSnapshot: defineAction({
    description: "Loads the saved solo run snapshot, if any, so the player can resume it.",
    request: z.object({ clientId: z.string().min(4).max(64) }),
    response: z.object({ snapshot: z.string().nullable() }),
    async handler(ctx, args) {
      const key = await resolvePlayerKey(ctx, args.clientId);
      const row = await getProgressRow(ctx, key);
      return { snapshot: row?.runSnapshot ?? null };
    },
  }),

  // Missões do dia: 3 objetivos curtos, essência uma vez por missão/dia.
  claimMissions: defineAction({
    description: "Claims today's completed daily missions (bitmask of up to 3), granting essence and Fragmentos Primordiais once per mission per day, plus a fragment bonus for completing all three.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      doneMask: z.number().int().min(0).max(7),
    }),
    response: z.object({
      ok: z.boolean(),
      granted: z.number(),
      grantedFragments: z.number(),
      missionsDay: z.string(),
      missionsDone: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const already = existing?.missionsDay === args.day ? (existing.missionsDone ?? 0) : 0;
      const fresh = args.doneMask & ~already & 0b111;
      const count = [1, 2, 4].filter((bit) => (fresh & bit) !== 0).length;
      const granted = count * 18;
      const completedAll = (already | args.doneMask) === 0b111 && already !== 0b111;
      const grantedFragments =
        count * FRAGMENT_PER_MISSION + (completedAll ? FRAGMENT_ALL_MISSIONS_BONUS : 0);
      const patch = {
        missionsDay: args.day,
        missionsDone: already | args.doneMask,
        essence: (existing?.essence ?? 0) + granted,
        fragments: (existing?.fragments ?? 0) + grantedFragments,
        updatedAt: new Date(),
      };
      if (existing) {
        await db.update(schema.progress).set(patch).where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({ playerKey: key, ...patch });
      }
      ctx.invalidateQueries();
      return {
        ok: true,
        granted,
        grantedFragments,
        missionsDay: args.day,
        missionsDone: patch.missionsDone,
      };
    },
  }),

  // Desafio semanal: metas de horda pagam Fragmento uma vez por semana.
  // O servidor confere os recordes da semana do próprio jogador (não
  // confia em número vindo do cliente) e paga só as metas novas.
  claimWeekly: defineAction({
    description: "Claims this week's weekly-challenge fragment rewards (wave 10, wave 15 and victory tiers, once each per week), checked against the player's own weekly records.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({
      ok: z.boolean(),
      grantedFragments: z.number(),
      weeklyKey: z.string(),
      weeklyClaimed: z.number(),
      bestWave: z.number(),
      victory: z.boolean(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const rows = await db
        .select()
        .from(schema.records)
        .where(
          and(
            eq(schema.records.playerKey, key),
            eq(schema.records.weekly, args.week),
          ),
        );
      const bestWave = rows.reduce((acc, r) => Math.max(acc, r.wave), 0);
      const victory = rows.some((r) => r.victory === 1);
      let earned = 0;
      if (bestWave >= 10) earned |= 1;
      if (bestWave >= 15) earned |= 2;
      if (victory) earned |= 4;
      const already =
        existing?.weeklyKey === args.week ? (existing.weeklyClaimed ?? 0) : 0;
      const fresh = earned & ~already & 0b111;
      const grantedFragments = WEEKLY_TIER_FRAGMENTS.reduce(
        (acc, amount, i) => acc + ((fresh & (1 << i)) !== 0 ? amount : 0),
        0,
      );
      const patch = {
        weeklyKey: args.week,
        weeklyClaimed: already | earned,
        fragments: (existing?.fragments ?? 0) + grantedFragments,
        updatedAt: new Date(),
      };
      if (existing) {
        await db.update(schema.progress).set(patch).where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({ playerKey: key, ...patch });
      }
      ctx.invalidateQueries();
      return {
        ok: true,
        grantedFragments,
        weeklyKey: args.week,
        weeklyClaimed: patch.weeklyClaimed,
        bestWave,
        victory,
      };
    },
  }),

  loginWithCode: defineAction({
    description: "Signs in with the player's fixed access code (AMEBA-XXXX-XXXX): loads the progress saved under that code in this copy of the game, creating the account under exactly that code the first time it appears here, and merging any progress from the current session into it.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      code: z.string().trim().min(6).max(40),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      accountCode: z.string().nullable(),
      created: z.boolean(),
      coins: z.number(),
      cleared: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const current = await getProgressRow(ctx, key);
      const fail = (error: string) => ({
        ok: false,
        error,
        accountCode: null,
        created: false,
        coins: current?.coins ?? 0,
        cleared: current?.cleared ?? 0,
      });
      const code = normalizeAccessCode(args.code);
      if (!code) {
        return fail(
          "Esse código não parece certo. Ele é curtinho, tipo AMEBA-XXXX-XXXX — confere as letras e tenta de novo.",
        );
      }
      const rows = await db
        .select()
        .from(schema.progress)
        .where(eq(schema.progress.code, code))
        .limit(1);
      const existing = rows[0];
      if (existing && existing.playerKey === key) {
        return {
          ok: true, error: null, accountCode: code, created: false,
          coins: existing.coins, cleared: existing.cleared,
        };
      }
      // Logado com usuário/senha: o código vira migração — o progresso
      // dele é juntado NA conta (nunca o contrário) e a sessão continua
      // sendo a da conta.
      if (ctx.accountKey) {
        if (!existing) {
          return fail(
            "Esse código ainda não tem progresso aqui, então não há o que trazer pra sua conta.",
          );
        }
        await mergeSessionInto(ctx, existing.playerKey, ctx.accountKey);
        const account = await getProgressRow(ctx, ctx.accountKey);
        const accountCode = await ensurePlayerCode(ctx, ctx.accountKey);
        ctx.invalidateQueries();
        return {
          ok: true, error: null, accountCode, created: false,
          coins: account?.coins ?? 0, cleared: account?.cleared ?? 0,
        };
      }
      // First time this code appears in this copy of the game: create the
      // account under exactly that code (it never changes), ready to
      // receive the progress via one sync from the other place.
      const accountKey = existing?.playerKey ?? `code:${code}`;
      if (!existing) {
        await db.insert(schema.progress).values({ playerKey: accountKey, code });
      }
      await mergeSessionInto(ctx, key, accountKey);
      const account = await getProgressRow(ctx, accountKey);
      ctx.invalidateQueries();
      return {
        ok: true,
        error: null,
        accountCode: code,
        created: !existing,
        coins: account?.coins ?? 0,
        cleared: account?.cleared ?? 0,
      };
    },
  }),

  claimProgress: defineAction({
    description: "Syncs progress from the long sync code (AMEBA2-…, self-contained, works in any copy of the game including the public browser link) into the account named by the code's fixed access code, merging the best of both sides without deleting the source progress; a short access code signs into that account instead.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      code: z.string().trim().min(6).max(4000),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      accountCode: z.string().nullable(),
      coins: z.number(),
      cleared: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const current = await getProgressRow(ctx, key);
      const fail = (error: string) => ({
        ok: false,
        error,
        accountCode: null,
        coins: current?.coins ?? 0,
        cleared: current?.cleared ?? 0,
      });
      // Tolerate however the code was copied: lowercase, spaces, line
      // breaks, missing dashes.
      const compact = args.code.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (compact.startsWith("AMEBA2")) {
        const snap = parseSaveCode(compact);
        if (!snap) {
          return fail(
            "Esse código parece incompleto ou com algum caractere trocado. Copia ele de novo, inteiro, e cola aqui.",
          );
        }
        // Logado com usuário/senha: a sincronização cai direto na
        // conta, juntando o melhor dos dois lados.
        if (ctx.accountKey) {
          const merged = await applySnapshot(ctx, ctx.accountKey, snap);
          const accountCode = await ensurePlayerCode(ctx, ctx.accountKey);
          return { ok: true, error: null, accountCode, ...merged };
        }
        // The sync lands on the account of the fixed access code carried
        // inside it, so the player ends up signed into the same account
        // (same code) here. Older sync codes carry no access code and
        // merge into the current session as before.
        if (snap.accessCode) {
          const rows = await db
            .select()
            .from(schema.progress)
            .where(eq(schema.progress.code, snap.accessCode))
            .limit(1);
          const account = rows[0];
          if (account && account.playerKey !== key) {
            await mergeSessionInto(ctx, key, account.playerKey);
            const merged = await applySnapshot(ctx, account.playerKey, snap);
            return { ok: true, error: null, accountCode: snap.accessCode, ...merged };
          }
          const merged = await applySnapshot(ctx, key, snap, { adoptCode: true });
          return { ok: true, error: null, accountCode: snap.accessCode, ...merged };
        }
        const merged = await applySnapshot(ctx, key, snap);
        return { ok: true, error: null, accountCode: current?.code ?? null, ...merged };
      }
      // Short access code pasted here: sign into that account.
      const code = normalizeAccessCode(args.code);
      if (!code) {
        return fail(
          "Código não reconhecido. Pra entrar, usa seu código fixo curtinho (AMEBA-XXXX-XXXX) na caixa de cima; pra sincronizar de outro lugar, cola o código comprido (AMEBA2-…).",
        );
      }
      const rows = await db
        .select()
        .from(schema.progress)
        .where(eq(schema.progress.code, code))
        .limit(1);
      const source = rows[0];
      if (!source) {
        return fail(
          "Esse código ainda não existe aqui. Entra com ele na caixa de cima pra criar sua conta aqui (o código continua o mesmo) e depois sincroniza uma vez com o código comprido de onde seu progresso está.",
        );
      }
      // Logado com usuário/senha: junta o progresso do código na conta.
      if (ctx.accountKey) {
        await mergeSessionInto(ctx, source.playerKey, ctx.accountKey);
        const account = await getProgressRow(ctx, ctx.accountKey);
        const accountCode = await ensurePlayerCode(ctx, ctx.accountKey);
        ctx.invalidateQueries();
        return {
          ok: true,
          error: null,
          accountCode,
          coins: account?.coins ?? 0,
          cleared: account?.cleared ?? 0,
        };
      }
      await mergeSessionInto(ctx, key, source.playerKey);
      const account = await getProgressRow(ctx, source.playerKey);
      ctx.invalidateQueries();
      return {
        ok: true,
        error: null,
        accountCode: code,
        coins: account?.coins ?? 0,
        cleared: account?.cleared ?? 0,
      };
    },
  }),

  addCoins: defineAction({
    description: "Credits shop coins (moedas da loja) earned per wave cleared in a finished run to the player's permanent wallet. Run coins never convert.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      amount: z.number().int().min(0).max(4000),
    }),
    response: walletView,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const coins = (existing?.coins ?? 0) + args.amount;
      if (existing) {
        await db
          .update(schema.progress)
          .set({ coins, updatedAt: new Date() })
          .where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({ playerKey: key, coins });
      }
      ctx.invalidateQueries();
      return {
        coins,
        owned: parseOwned(existing?.ownedAccessories),
        equipped: existing?.equippedAccessory ?? null,
      };
    },
  }),

  addEssence: defineAction({
    description: "Credits Essência Primordial (permanent talent XP) earned in a finished run.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      amount: z.number().int().min(0).max(6000),
    }),
    response: z.object({ essence: z.number(), talents: talentsView }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const essence = (existing?.essence ?? 0) + args.amount;
      if (existing) {
        await db
          .update(schema.progress)
          .set({ essence, updatedAt: new Date() })
          .where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({ playerKey: key, essence });
      }
      ctx.invalidateQueries();
      return { essence, talents: parseTalents(existing?.talents) };
    },
  }),

  buyTalent: defineAction({
    description: "Buys the next rank of a permanent talent with Essência Primordial, respecting branch prerequisites.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      talentId: z.string().min(1).max(40),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      essence: z.number(),
      talents: talentsView,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const talents = parseTalents(existing?.talents);
      const essence = existing?.essence ?? 0;
      const fail = (error: string) => ({ ok: false, error, essence, talents });
      const def = TALENT_DEFS[args.talentId];
      if (!def) return fail("Esse talento não existe na árvore.");
      const rank = talents[args.talentId] ?? 0;
      if (rank >= def.maxRank) return fail("Esse talento já está no nível máximo.");
      const needed = TALENT_TIER_POINTS[def.tier - 1] ?? 0;
      if (branchPoints(talents, def.branch) < needed) {
        return fail(`Invista ${needed} pontos nesse ramo para liberar esse andar da árvore.`);
      }
      const cost = talentCost(def, rank);
      if (essence < cost) {
        return fail(`Faltam ${cost - essence} de essência. Joga mais uma partida!`);
      }
      const nextTalents = { ...talents, [args.talentId]: rank + 1 };
      const nextEssence = essence - cost;
      if (existing) {
        await db
          .update(schema.progress)
          .set({
            essence: nextEssence,
            talents: JSON.stringify(nextTalents),
            updatedAt: new Date(),
          })
          .where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({
          playerKey: key,
          essence: nextEssence,
          talents: JSON.stringify(nextTalents),
        });
      }
      ctx.invalidateQueries();
      return { ok: true, error: null, essence: nextEssence, talents: nextTalents };
    },
  }),

  resetTalents: defineAction({
    description: "Resets the whole talent tree, refunding all Essência Primordial spent.",
    request: z.object({ clientId: z.string().min(4).max(64) }),
    response: z.object({
      ok: z.boolean(),
      refunded: z.number(),
      essence: z.number(),
      talents: talentsView,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const talents = parseTalents(existing?.talents);
      const refunded = talentSpent(talents);
      const essence = (existing?.essence ?? 0) + refunded;
      if (existing) {
        await db
          .update(schema.progress)
          .set({ essence, talents: "{}", updatedAt: new Date() })
          .where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({ playerKey: key, essence, talents: "{}" });
      }
      ctx.invalidateQueries();
      return { ok: true, refunded, essence, talents: {} };
    },
  }),

  buyFragmentItem: defineAction({
    description: "Buys an item from the exclusive Fragmento Primordial shop (daily-mission currency): rotating weekly accessory, rare character, ranking title, double-essence boost or start-of-run charges.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      itemId: z.string().min(1).max(40),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      fragment: fragmentView,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await ensureSkinConversion(ctx, key);
      const view = toFragmentView(existing);
      const fail = (error: string) => ({ ok: false, error, fragment: view });
      const price = FRAGMENT_PRICES[args.itemId];
      if (price === undefined) return fail("Esse item não existe na lojinha de Fragmentos.");
      if (ACCESSORIES_RETIRED && args.itemId === "acessorio-semana") {
        return fail(ACCESSORIES_RETIRED_MSG);
      }
      if (view.fragments < price) {
        return fail(`Faltam ${price - view.fragments} 🔮 Fragmentos. Faz as missões do dia!`);
      }
      const patch: Partial<ProgressRow> = {
        fragments: view.fragments - price,
        updatedAt: new Date(),
      };
      if (args.itemId === "acessorio-semana") {
        const accessoryId = fragmentAccessoryIdForDate(new Date());
        const owned = parseOwned(existing?.ownedAccessories);
        if (owned.includes(accessoryId)) return fail("Você já tem o acessório em destaque desta semana.");
        patch.ownedAccessories = JSON.stringify([...owned, accessoryId]);
      } else if (args.itemId === "cepa-primordial") {
        if (view.items.includes("cepa-primordial")) return fail("Você já desbloqueou a Astra, a Primordial.");
        patch.fragmentItems = JSON.stringify([...view.items, "cepa-primordial"]);
      } else if (args.itemId === "titulo-lenda") {
        if (view.items.includes("titulo-lenda")) return fail("Você já tem o título Lenda da Placa.");
        patch.fragmentItems = JSON.stringify([...view.items, "titulo-lenda"]);
        patch.equippedTitle = "titulo-lenda";
      } else if (args.itemId === "essencia-dobrada") {
        patch.essenceBoostRuns = view.essenceBoostRuns + 3;
      } else if (args.itemId === "passiva-inicial") {
        patch.fragmentPassiveCharges = view.passiveCharges + 1;
      } else if (args.itemId === "reroll-ban-extra") {
        patch.fragmentRerollCharges = view.rerollCharges + 1;
      }
      if (existing) {
        await db.update(schema.progress).set(patch).where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({ playerKey: key, ...patch });
      }
      ctx.invalidateQueries();
      return { ok: true, error: null, fragment: toFragmentView(await getProgressRow(ctx, key)) };
    },
  }),

  consumeFragmentCharges: defineAction({
    description: "Consumes start-of-run fragment charges (random starting passive and/or extra rerolls/ban) when a run begins, returning what was consumed.",
    request: z.object({ clientId: z.string().min(4).max(64) }),
    response: z.object({
      passive: z.boolean(),
      rerollBan: z.boolean(),
      fragment: fragmentView,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const view = toFragmentView(existing);
      const passive = view.passiveCharges > 0;
      const rerollBan = view.rerollCharges > 0;
      if (existing && (passive || rerollBan)) {
        await db
          .update(schema.progress)
          .set({
            fragmentPassiveCharges: view.passiveCharges - (passive ? 1 : 0),
            fragmentRerollCharges: view.rerollCharges - (rerollBan ? 1 : 0),
            updatedAt: new Date(),
          })
          .where(eq(schema.progress.id, existing.id));
        ctx.invalidateQueries();
      }
      return { passive, rerollBan, fragment: toFragmentView(await getProgressRow(ctx, key)) };
    },
  }),

  consumeEssenceBoost: defineAction({
    description: "Consumes one double-essence boost run at the end of a run, if any is active.",
    request: z.object({ clientId: z.string().min(4).max(64) }),
    response: z.object({ boosted: z.boolean(), essenceBoostRuns: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const left = existing?.essenceBoostRuns ?? 0;
      if (existing && left > 0) {
        await db
          .update(schema.progress)
          .set({ essenceBoostRuns: left - 1, updatedAt: new Date() })
          .where(eq(schema.progress.id, existing.id));
        ctx.invalidateQueries();
        return { boosted: true, essenceBoostRuns: left - 1 };
      }
      return { boosted: false, essenceBoostRuns: 0 };
    },
  }),

  buyAccessory: defineAction({
    description: "Buys a cosmetic accessory with coins and equips it right away.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      accessoryId: z.string().min(1).max(40),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      wallet: walletView,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const wallet = {
        coins: existing?.coins ?? 0,
        owned: parseOwned(existing?.ownedAccessories),
        equipped: existing?.equippedAccessory ?? null,
      };
      if (ACCESSORIES_RETIRED) {
        return { ok: false, error: ACCESSORIES_RETIRED_MSG, wallet };
      }
      const price = ACCESSORY_PRICES[args.accessoryId];
      if (price === undefined) {
        return { ok: false, error: "Esse acessório não existe na lojinha.", wallet };
      }
      if (wallet.owned.includes(args.accessoryId)) {
        return { ok: false, error: "Você já tem esse acessório.", wallet };
      }
      if (wallet.coins < price) {
        return {
          ok: false,
          error: `Faltam ${price - wallet.coins} moedas. Joga mais uma partida!`,
          wallet,
        };
      }
      const next = {
        coins: wallet.coins - price,
        owned: [...wallet.owned, args.accessoryId],
        equipped: withEquippedSlot(wallet.equipped, ACCESSORY_SLOTS[args.accessoryId] ?? "cabeca", args.accessoryId),
      };
      if (existing) {
        await db
          .update(schema.progress)
          .set({
            coins: next.coins,
            ownedAccessories: JSON.stringify(next.owned),
            equippedAccessory: next.equipped,
            updatedAt: new Date(),
          })
          .where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({
          playerKey: key,
          coins: next.coins,
          ownedAccessories: JSON.stringify(next.owned),
          equippedAccessory: next.equipped,
        });
      }
      ctx.invalidateQueries();
      return { ok: true, error: null, wallet: next };
    },
  }),

  equipAccessory: defineAction({
    description: "Equips an owned accessory into its slot (head, face or back, all at once), or removes one slot with null plus slot.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      accessoryId: z.string().min(1).max(40).nullable(),
      slot: z.enum(["cabeca", "rosto", "costas"]).optional(),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      wallet: walletView,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const key = await resolvePlayerKey(ctx, args.clientId);
      const existing = await getProgressRow(ctx, key);
      const wallet = {
        coins: existing?.coins ?? 0,
        owned: parseOwned(existing?.ownedAccessories),
        equipped: existing?.equippedAccessory ?? null,
      };
      if (ACCESSORIES_RETIRED) {
        return { ok: false, error: ACCESSORIES_RETIRED_MSG, wallet };
      }
      if (args.accessoryId !== null && !wallet.owned.includes(args.accessoryId)) {
        return { ok: false, error: "Você ainda não comprou esse acessório.", wallet };
      }
      const next = {
        ...wallet,
        equipped:
          args.accessoryId !== null
            ? withEquippedSlot(wallet.equipped, ACCESSORY_SLOTS[args.accessoryId] ?? "cabeca", args.accessoryId)
            : args.slot
              ? withEquippedSlot(wallet.equipped, args.slot, null)
              : null,
      };
      if (existing) {
        await db
          .update(schema.progress)
          .set({ equippedAccessory: next.equipped, updatedAt: new Date() })
          .where(eq(schema.progress.id, existing.id));
      } else {
        await db.insert(schema.progress).values({
          playerKey: key,
          equippedAccessory: next.equipped,
        });
      }
      ctx.invalidateQueries();
      return { ok: true, error: null, wallet: next };
    },
  }),

  saveVictory: defineAction({
    description: "Records clearing a difficulty, unlocking the next one plus skins and powers.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      difficulty: z.number().int().min(0).max(6),
    }),
    response: z.object({
      cleared: z.number(),
      victories: z.number(),
      unlocked: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const next = await bumpProgress(ctx, await resolvePlayerKey(ctx, args.clientId), {
        clearedAtLeast: args.difficulty + 1,
        victory: true,
      });
      ctx.invalidateQueries();
      return {
        cleared: next.cleared,
        victories: next.victories,
        unlocked: unlockedIds(next.cleared),
      };
    },
  }),

  joinArena: defineAction({
    description: "Enters the public open plate (Modo Aberto, up to 30 players); first active player hosts.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      name: z.string().trim().min(1).max(24),
      skin: z.number().int().min(0).max(30).default(0),
      accessory: z.string().max(120).nullable().default(null),
    }),
    response: z.object({
      ok: z.boolean(),
      error: z.string().nullable(),
      isHost: z.boolean(),
      myId: z.string(),
      players: z.array(arenaPlayerView),
      snapshot: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const key = await resolvePlayerKey(ctx, args.clientId);
      const before = await arenaState(ctx);
      const alreadyIn = before.active.some((r) => r.playerKey === key);
      if (!alreadyIn && before.active.length >= ARENA_MAX) {
        return {
          ok: false,
          error: "A placa pública está lotada (30 amebas)! Tenta de novo em instantes.",
          isHost: false,
          myId: "",
          players: arenaRoster(before.active),
          snapshot: null,
        };
      }
      const accessory = sanitizeEquipped(args.accessory);
      const prog = await getProgressRow(ctx, key);
      const talents = JSON.stringify(parseTalents(prog?.talents));
      if (alreadyIn) {
        await before.db
          .update(schema.arenaPlayers)
          .set({ name: args.name, skin: args.skin, accessory, talents, lastSeen: new Date() })
          .where(eq(schema.arenaPlayers.playerKey, key));
      } else {
        await before.db.insert(schema.arenaPlayers).values({
          playerKey: key,
          publicId: makePublicId(),
          name: args.name,
          skin: args.skin,
          accessory,
          talents,
          joinedAt: new Date(),
          lastSeen: new Date(),
        });
      }
      // Fresh plate (nobody was active): drop any stale snapshot so a
      // new host starts clean instead of resurrecting an old world.
      if (before.active.length === 0 && before.world.snapshot) {
        await before.db
          .update(schema.arenaWorld)
          .set({ snapshot: null, updatedAt: new Date() })
          .where(eq(schema.arenaWorld.id, 1));
      }
      const after = await arenaState(ctx);
      ctx.invalidateQueries();
      return {
        ok: true,
        error: null,
        isHost: after.hostKey === key,
        myId: after.active.find((r) => r.playerKey === key)?.publicId ?? "",
        players: arenaRoster(after.active),
        snapshot: after.hostKey === key ? null : after.world.snapshot,
      };
    },
  }),

  syncArena: defineAction({
    description: "Syncs the open plate: host publishes the snapshot and reads inputs; guests send input and read the snapshot.",
    request: z.object({
      clientId: z.string().min(4).max(64),
      input: z.string().max(2000).nullable().default(null),
      snapshot: z.string().max(120000).nullable().default(null),
    }),
    response: z.object({
      isHost: z.boolean(),
      myId: z.string(),
      players: z.array(arenaPlayerView),
      snapshot: z.string().nullable(),
      inputs: z.array(z.object({ id: z.string(), input: z.string() })),
    }),
    async handler(ctx, args) {
      const key = await resolvePlayerKey(ctx, args.clientId);
      const state = await arenaState(ctx);
      const me = state.active.find((r) => r.playerKey === key);
      if (!me) {
        return { isHost: false, myId: "", players: arenaRoster(state.active), snapshot: state.world.snapshot, inputs: [] };
      }
      await state.db
        .update(schema.arenaPlayers)
        .set({
          lastSeen: new Date(),
          ...(args.input !== null ? { input: args.input } : {}),
        })
        .where(eq(schema.arenaPlayers.playerKey, key));
      const isHost = state.hostKey === key;
      if (isHost && args.snapshot !== null) {
        await state.db
          .update(schema.arenaWorld)
          .set({ snapshot: args.snapshot, hostKey: key, updatedAt: new Date() })
          .where(eq(schema.arenaWorld.id, 1));
      }
      // Hot path: reuse the state already read instead of re-reading
      // every player + the world snapshot a second time per sync, and
      // skip query invalidation (nothing renders this via react-query;
      // it only made clients refetch progress mid-game).
      return {
        isHost,
        myId: me.publicId ?? "",
        players: arenaRoster(state.active),
        snapshot: isHost ? null : state.world.snapshot,
        inputs: isHost
          ? state.active
              .filter((r) => r.playerKey !== key && r.input)
              .map((r) => ({ id: r.publicId ?? "p-anon", input: r.input ?? "" }))
          : [],
      };
    },
  }),

  leaveArena: defineAction({
    description: "Leaves the public open plate; if the host leaves, the next player takes over.",
    request: z.object({ clientId: z.string().min(4).max(64) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const key = await resolvePlayerKey(ctx, args.clientId);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.arenaPlayers)
        .where(eq(schema.arenaPlayers.playerKey, key));
      const worldRows = await db
        .select()
        .from(schema.arenaWorld)
        .where(eq(schema.arenaWorld.id, 1))
        .limit(1);
      if (worldRows[0]?.hostKey === key) {
        await db
          .update(schema.arenaWorld)
          .set({ hostKey: null, updatedAt: new Date() })
          .where(eq(schema.arenaWorld.id, 1));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;

// ---------- ajudantes pro módulo de contas (auth.ts) ----------
// O login com usuário/senha mora fora das actions (cookie httpOnly no
// servidor HTTP), mas reaproveita exatamente estas regras de
// identidade e mesclagem — nada de lógica duplicada divergindo.

export { normalizeAccessCode };

export async function resolveClientPlayerKey(
  ctx: Ctx,
  clientId: string,
): Promise<string> {
  // Sem a conta da sessão: aqui queremos a identidade que o cliente
  // tinha ANTES de logar (convidado ou código fixo), pra juntar o
  // progresso dela na conta nova.
  return resolvePlayerKey({ ...ctx, accountKey: null }, clientId);
}

export async function mergeProgressInto(
  ctx: Ctx,
  fromKey: string,
  toKey: string,
): Promise<void> {
  await mergeSessionInto(ctx, fromKey, toKey);
}

export async function ensureAccountCode(
  ctx: Ctx,
  key: string,
): Promise<string> {
  return ensurePlayerCode(ctx, key);
}

export async function progressSummary(
  ctx: Ctx,
  key: string,
): Promise<{ coins: number; cleared: number; code: string }> {
  const code = await ensurePlayerCode(ctx, key);
  const row = await getProgressRow(ctx, key);
  return { coins: row?.coins ?? 0, cleared: row?.cleared ?? 0, code };
}

export async function findProgressByCode(
  ctx: Ctx,
  code: string,
): Promise<{ playerKey: string } | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.progress)
    .where(eq(schema.progress.code, code))
    .limit(1);
  return rows[0] ? { playerKey: rows[0].playerKey } : null;
}
