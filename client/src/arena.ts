// Modo Aberto — a placa pública infinita (inspirado nos .io de minhoquinha):
// até 30 amebas na mesma placa, comida farta spawnando no chão, mobs pra
// farmar XP, PvP de verdade e ranking ao vivo de quem está mais "fidado".
// O anfitrião (primeiro jogador real da sala) simula tudo e publica
// snapshots; os outros mandam o joystick e desenham o que recebem.
// Bots completam a placa até 30 para ela nunca estar vazia — quando um
// jogador real entra, um bot sai de fininho.

import { MAPS, MUTATIONS, type Enemy, type EnemyKind, type Input } from "./game";
import { drawAmeba, drawEnemy, drawMinimap } from "./render";
import { tr } from "./i18n";

export const OPEN_R = 2600;
export const OPEN_MAX_PLAYERS = 30;
const PELLET_TARGET = 1500;
const ENEMY_TARGET = 66;
const HEAL_TARGET = 7;

const BOT_NAMES = [
  "Bolinha", "GosmaBraba", "NúcleoNinja", "AmebaLoka", "Plâncton", "ZéBolha",
  "Membrana", "Fagocito", "Mitocôndria", "Ribossomo", "Vacúolo", "Cílios",
  "Pseudópode", "Lisossomo", "Golgi", "Cloroplasto", "Flagelo", "Esporo",
  "BactériaBoa", "VírusManso", "Paramécio", "Hidra", "Rotífero", "FungoFun",
  "AmebaReal", "BolhaAzul", "Gosminha", "NúcleoRei", "SopaPrimordial",
  "Petri", "AgarAgar", "Microscópico", "Unicelular", "Protozoário",
  "AmebaTurbo", "Bolinha2", "Devorador", "Faminto", "Comilão", "Predador",
];

const PELLET_COLORS = ["#ffc24d", "#2ee6a8", "#38c8ff", "#ff8ad8", "#c792ff", "#ffe14d", "#ff8a5c"];

export interface ArenaPlayer {
  id: string;
  name: string;
  skin: number;
  accessory: string | null;
  bot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  hp: number;
  maxHp: number;
  score: number;
  level: number;
  xp: number;
  xpNext: number;
  kills: number;
  deaths: number;
  eaten: number;
  muts: Record<string, number>;
  // Talentos permanentes do jogador real (bots não têm): vida, dano,
  // velocidade e DNA valem também na placa pública.
  talents: Record<string, number>;
  dashCd: number;
  hurtT: number;
  respawnT: number;
  // Proteção de novato: ao entrar/renascer, quem é muito maior quase
  // não te machuca por alguns segundos (anti-farm na placa pública).
  protectT: number;
  boostDropT: number;
  // bot brain
  aiT: number;
  aiX: number;
  aiY: number;
  aggression: number;
}

export interface ArenaPellet { x: number; y: number; v: number; c: number }
export interface ArenaHeal { x: number; y: number; life: number }
export interface ArenaFeed { text: string; color: string; t: number }

export interface ArenaState {
  t: number;
  map: number;
  players: ArenaPlayer[];
  enemies: Enemy[];
  pellets: ArenaPellet[];
  heals: ArenaHeal[];
  feed: ArenaFeed[];
  parts: { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number }[];
  texts: { x: number; y: number; vy: number; life: number; text: string; color: string; big: boolean }[];
  bloomT: number;
  bossT: number;
}

export interface ArenaRealPlayer {
  id: string;
  name: string;
  skin: number;
  accessory: string | null;
  talents?: Record<string, number>;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const dist2 = (ax: number, ay: number, bx: number, by: number) =>
  (ax - bx) ** 2 + (ay - by) ** 2;

export function arenaRadius(p: ArenaPlayer): number {
  return Math.min(88, 24 + Math.sqrt(Math.max(0, p.score)) * 1.08);
}

function arenaMaxHp(p: ArenaPlayer): number {
  return Math.round(
    Math.min(
      640,
      110 + p.score * 0.55 + (p.muts["carapaca"] ?? 0) * 18 + (p.muts["membrana"] ?? 0) * 22,
    ) + (p.talents["membrana-viva"] ?? 0) * 12,
  );
}

function biteDps(p: ArenaPlayer): number {
  return (
    13 +
    Math.sqrt(Math.max(0, p.score)) * 1.7 +
    (p.muts["garra"] ?? 0) * 7 +
    (p.muts["braco"] ?? 0) * 8 +
    (p.muts["orbita"] ?? 0) * 6 +
    (p.muts["boca"] ?? 0) * 6 +
    (p.muts["laser"] ?? 0) * 9 +
    (p.muts["eletrico"] ?? 0) * 5
  ) * (1 + (p.talents["garras-afiadas"] ?? 0) * 0.03);
}

function spawnPos(minD = 0): { x: number; y: number } {
  const a = Math.random() * Math.PI * 2;
  const d = minD + Math.sqrt(Math.random()) * (OPEN_R - 180 - minD);
  return { x: Math.cos(a) * d, y: Math.sin(a) * d };
}

let botSeq = 0;
const usedBotNames = new Set<string>();
function makeBot(score?: number): ArenaPlayer {
  botSeq += 1;
  if (usedBotNames.size >= BOT_NAMES.length) usedBotNames.clear();
  let botName = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)] ?? "Ameba";
  let guard = 0;
  while (usedBotNames.has(botName) && guard++ < 24) {
    botName = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)] ?? "Ameba";
  }
  usedBotNames.add(botName);
  const pos = spawnPos();
  const s = score ?? Math.round(14 + Math.pow(Math.random(), 2.2) * 420);
  const p: ArenaPlayer = {
    id: `bot:${botSeq}`,
    name: botName,
    skin: Math.floor(Math.random() * 17),
    accessory: null,
    bot: true,
    x: pos.x, y: pos.y, vx: 0, vy: 0,
    facing: Math.random() * Math.PI * 2,
    hp: 110, maxHp: 110,
    score: s,
    level: 1 + Math.floor(Math.sqrt(s) / 3),
    xp: 0, xpNext: 14,
    kills: Math.floor(Math.random() * 4),
    deaths: Math.floor(Math.random() * 3),
    eaten: Math.round(s * rand(0.7, 1.3)),
    muts: {},
    talents: {},
    dashCd: 0, hurtT: 0, respawnT: 0, protectT: 0, boostDropT: 0,
    aiT: 0, aiX: pos.x, aiY: pos.y,
    aggression: rand(0.25, 1),
  };
  // Fed bots already evolved a bit, so the ranking looks alive on entry.
  const mutCount = Math.min(7, Math.floor(p.level / 2));
  for (let i = 0; i < mutCount; i++) grantMutation(p, true);
  p.maxHp = arenaMaxHp(p);
  p.hp = p.maxHp;
  return p;
}

function makeReal(r: ArenaRealPlayer): ArenaPlayer {
  const pos = spawnPos(300);
  const p: ArenaPlayer = {
    id: r.id, name: r.name, skin: r.skin, accessory: r.accessory, bot: false,
    x: pos.x, y: pos.y, vx: 0, vy: 0, facing: 0,
    hp: 110, maxHp: 110, score: 14, level: 1, xp: 0, xpNext: 14,
    kills: 0, deaths: 0, eaten: 0, muts: {},
    talents: r.talents ?? {},
    dashCd: 0, hurtT: 0, respawnT: 0, protectT: 6, boostDropT: 0,
    aiT: 0, aiX: 0, aiY: 0, aggression: 0.5,
  };
  p.maxHp = arenaMaxHp(p);
  p.hp = p.maxHp;
  return p;
}

const MUT_POOL = MUTATIONS.map((m) => m.id);
function grantMutation(p: ArenaPlayer, silent = false): string {
  const pool = MUT_POOL.filter((id) => {
    const def = MUTATIONS.find((m) => m.id === id);
    return def && (p.muts[id] ?? 0) < def.max;
  });
  const id = pool[Math.floor(Math.random() * pool.length)] ?? "garra";
  p.muts[id] = (p.muts[id] ?? 0) + 1;
  if (!silent) {
    // caller adds the floating text (needs state)
  }
  return id;
}

function makePellet(x?: number, y?: number, v?: number): ArenaPellet {
  const pos = x === undefined || y === undefined ? spawnPos() : { x, y };
  return {
    x: pos.x, y: pos.y,
    v: v ?? (Math.random() < 0.06 ? 4 : Math.random() < 0.24 ? 2 : 1),
    c: Math.floor(Math.random() * PELLET_COLORS.length),
  };
}

// Repetição = peso no sorteio. A NK atiradora já entra no começo, mas
// rara (1 em 9) e fraquinha nos primeiros 90s — igual ao modo hordas.
const ENEMY_KINDS_EARLY: EnemyKind[] = ["bacteria", "bacteria", "bacteria", "virus", "virus", "esporo", "paramecio", "sanguessuga", "nk"];
const ENEMY_KINDS_MID: EnemyKind[] = ["fantasma", "aguaviva", "nk", "caracol", "fungo", "ourico", "lampreia", "medusa", "pavio", "fujao"];
const ENEMY_KINDS_LATE: EnemyKind[] = ["protetor", "hidra", "artilheiro", "rotifero", "bacteriofago", "escaravelho", "salamandra", "espectro", "kraken", "serafim", "incubadora"];
const ENEMY_BASE: Partial<Record<EnemyKind, { hp: number; speed: number; dmg: number; r: number; xp: number }>> = {
  bacteria: { hp: 22, speed: 110, dmg: 9, r: 20, xp: 3 },
  virus: { hp: 13, speed: 158, dmg: 7, r: 15, xp: 3 },
  paramecio: { hp: 30, speed: 118, dmg: 12, r: 24, xp: 6 },
  fungo: { hp: 130, speed: 50, dmg: 16, r: 38, xp: 14 },
  nk: { hp: 46, speed: 84, dmg: 9, r: 24, xp: 9 },
  esporo: { hp: 9, speed: 178, dmg: 6, r: 11, xp: 2 },
  caracol: { hp: 128, speed: 42, dmg: 13, r: 34, xp: 15 },
  aguaviva: { hp: 55, speed: 60, dmg: 11, r: 27, xp: 11 },
  sanguessuga: { hp: 34, speed: 144, dmg: 8, r: 17, xp: 8 },
  hidra: { hp: 82, speed: 72, dmg: 12, r: 31, xp: 16 },
  artilheiro: { hp: 60, speed: 52, dmg: 13, r: 26, xp: 14 },
  protetor: { hp: 115, speed: 58, dmg: 10, r: 30, xp: 16 },
  fantasma: { hp: 42, speed: 110, dmg: 12, r: 21, xp: 12 },
  rotifero: { hp: 215, speed: 46, dmg: 12, r: 36, xp: 20 },
  bacteriofago: { hp: 40, speed: 100, dmg: 13, r: 19, xp: 14 },
  ourico: { hp: 82, speed: 50, dmg: 14, r: 32, xp: 14 },
  lampreia: { hp: 38, speed: 162, dmg: 11, r: 17, xp: 12 },
  medusa: { hp: 68, speed: 64, dmg: 13, r: 30, xp: 17 },
  escaravelho: { hp: 165, speed: 58, dmg: 16, r: 36, xp: 21 },
  salamandra: { hp: 85, speed: 98, dmg: 15, r: 26, xp: 19 },
  espectro: { hp: 55, speed: 126, dmg: 15, r: 22, xp: 19 },
  kraken: { hp: 330, speed: 46, dmg: 18, r: 46, xp: 30 },
  serafim: { hp: 95, speed: 98, dmg: 14, r: 28, xp: 24 },
  boss: { hp: 2600, speed: 62, dmg: 24, r: 92, xp: 160 },
  incubadora: { hp: 240, speed: 0, dmg: 10, r: 40, xp: 22 },
  fujao: { hp: 58, speed: 166, dmg: 12, r: 22, xp: 16 },
  pavio: { hp: 46, speed: 174, dmg: 14, r: 20, xp: 13 },
};

let nextArenaEnemyId = 1;

function spawnEnemy(state: ArenaState, kind?: EnemyKind, near?: ArenaPlayer): Enemy {
  const elapsed = state.t;
  let k = kind;
  if (!k) {
    const pool = [
      ...ENEMY_KINDS_EARLY,
      ...(elapsed > 90 ? ENEMY_KINDS_MID : []),
      ...(elapsed > 240 ? ENEMY_KINDS_LATE : []),
    ];
    k = pool[Math.floor(Math.random() * pool.length)] ?? "bacteria";
  }
  const base = ENEMY_BASE[k] ?? ENEMY_BASE.bacteria!;
  const scale = 1 + elapsed / 720; // horde infinita: devagar, mas sem parar
  const elite = k !== "boss" && elapsed > 180 && Math.random() < 0.05;
  let x: number;
  let y: number;
  if (near) {
    const a = Math.random() * Math.PI * 2;
    const d = rand(680, 1150);
    x = near.x + Math.cos(a) * d;
    y = near.y + Math.sin(a) * d;
    const dc = Math.hypot(x, y);
    if (dc > OPEN_R - 80) {
      x *= (OPEN_R - 80) / dc;
      y *= (OPEN_R - 80) / dc;
    }
  } else {
    const pos = spawnPos();
    x = pos.x;
    y = pos.y;
  }
  const hp = base.hp * scale * (elite ? 4 : 1);
  const e: Enemy = {
    id: nextArenaEnemyId++,
    kind: k, x, y, vx: 0, vy: 0,
    hp, maxHp: hp,
    r: base.r * (elite ? 1.45 : 1),
    speed: base.speed * rand(0.9, 1.12),
    dmg: base.dmg * (1 + elapsed / 1500) * (elite ? 1.35 : 1),
    xp: base.xp * (elite ? 5 : 1),
    touchCd: 0, poisonT: 0, poisonDps: 0, burnT: 0, burnDps: 0,
    shieldT: 0, gen: k === "boss" ? Math.floor(Math.random() * 4) : 0,
    elite, affix: elite ? (["veloz", "blindado", "explosivo", "regenerador", "divisor", "atirador"][Math.floor(Math.random() * 6)] ?? null) : null, phase: 0, slowT: 0, slowMul: 0.45, stunT: 0,
    shootT: rand(1, 3), chargeT: rand(2, 4), abilityT: k === "pavio" ? 4.2 : k === "incubadora" ? 2.6 : rand(2.5, 5),
    telegraphT: 0, wob: Math.random() * Math.PI * 2, flashT: 0,
  };
  state.enemies.push(e);
  return e;
}

export function createArena(me: ArenaRealPlayer): ArenaState {
  const state: ArenaState = {
    t: 0,
    map: Math.floor(Math.random() * MAPS.length),
    players: [makeReal(me)],
    enemies: [],
    pellets: [],
    heals: [],
    feed: [{ text: "🌐 Você entrou na placa pública! Come, evolui e domina o ranking.", color: "#2ee6a8", t: 6 }],
    parts: [],
    texts: [],
    bloomT: 40,
    bossT: 150,
  };
  while (state.players.length < OPEN_MAX_PLAYERS) state.players.push(makeBot());
  for (let i = 0; i < PELLET_TARGET; i++) state.pellets.push(makePellet());
  for (let i = 0; i < ENEMY_TARGET; i++) spawnEnemy(state);
  for (let i = 0; i < HEAL_TARGET; i++) {
    const pos = spawnPos();
    state.heals.push({ x: pos.x, y: pos.y, life: 90 });
  }
  return state;
}

/** Host-side: keep real players present, bots fill the rest up to 30. */
export function syncRoster(state: ArenaState, reals: ArenaRealPlayer[]) {
  const realIds = new Set(reals.map((r) => r.id));
  // Remove real players who left; a bot takes the slot.
  for (let i = state.players.length - 1; i >= 0; i--) {
    const p = state.players[i]!;
    if (!p.bot && !realIds.has(p.id)) {
      state.players.splice(i, 1);
      pushFeed(state, `${p.name} saiu da placa.`, "#8fc7b8");
    }
  }
  for (const r of reals) {
    const existing = state.players.find((p) => p.id === r.id);
    if (existing) {
      existing.name = r.name;
      existing.skin = r.skin;
      existing.accessory = r.accessory;
      if (r.talents) existing.talents = r.talents;
      continue;
    }
    // A bot leaves to make room (the smallest one, quietly).
    if (state.players.length >= OPEN_MAX_PLAYERS) {
      let smallest: ArenaPlayer | undefined;
      for (const p of state.players) {
        if (p.bot && (!smallest || p.score < smallest.score)) smallest = p;
      }
      if (smallest) state.players.splice(state.players.indexOf(smallest), 1);
    }
    state.players.push(makeReal(r));
    pushFeed(state, `🟢 ${r.name} entrou na placa!`, "#38c8ff");
  }
  while (state.players.length < OPEN_MAX_PLAYERS) state.players.push(makeBot(14));
  if (state.players.length > OPEN_MAX_PLAYERS) {
    state.players = state.players.slice(0, OPEN_MAX_PLAYERS);
  }
}

function pushFeed(state: ArenaState, text: string, color: string) {
  state.feed.unshift({ text, color, t: 7 });
  state.feed = state.feed.slice(0, 8);
}

function burst(state: ArenaState, x: number, y: number, color: string, n: number, speed = 150) {
  for (let i = 0; i < n && state.parts.length < 320; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * rand(0.3, 1.2);
    state.parts.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: rand(0.4, 0.9), color, size: rand(2, 6),
    });
  }
}

function floatText(state: ArenaState, x: number, y: number, text: string, color: string, big = false) {
  if (state.texts.length > 36) state.texts.shift();
  state.texts.push({ x, y, vy: -46, life: big ? 1.7 : 0.95, text, color, big });
}

// Score growth has diminishing returns so leaders stay catchable and
// numbers stay readable: a giant still grows, just slower per bite.
function addScore(p: ArenaPlayer, amount: number) {
  p.score += amount / (1 + Math.max(0, p.score) / 850);
}

function gainXp(state: ArenaState, p: ArenaPlayer, amount: number) {
  p.xp += amount * (1 + (p.talents["dna-esperto"] ?? 0) * 0.04);
  while (p.xp >= p.xpNext) {
    p.xp -= p.xpNext;
    p.level += 1;
    p.xpNext = Math.round(12 + p.level * 7 + Math.pow(p.level, 1.5) * 1.6);
    const id = grantMutation(p);
    const def = MUTATIONS.find((m) => m.id === id);
    if (!p.bot) {
      floatText(state, p.x, p.y - arenaRadius(p) - 26, `Nv ${p.level}! ${def?.name ?? ""}`, def?.color ?? "#ffc24d", true);
    }
    burst(state, p.x, p.y, def?.color ?? "#ffc24d", 22, 170);
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.08);
  }
}

function killPlayer(state: ArenaState, victim: ArenaPlayer, killer: ArenaPlayer | null, cause: string) {
  if (victim.respawnT > 0) return;
  victim.deaths += 1;
  victim.respawnT = 3.5;
  victim.hp = 0;
  // The body bursts into food: ~45% of the score rains on the agar.
  let remaining = Math.round(victim.score * 0.45);
  while (remaining > 0) {
    const v = Math.min(remaining, [1, 2, 4, 8][Math.floor(Math.random() * 4)] ?? 1);
    remaining -= v;
    const a = Math.random() * Math.PI * 2;
    const d = rand(10, arenaRadius(victim) + 90);
    state.pellets.push(makePellet(victim.x + Math.cos(a) * d, victim.y + Math.sin(a) * d, v));
  }
  burst(state, victim.x, victim.y, "#ff5c5c", 42, 240);
  if (killer && killer !== victim) {
    killer.kills += 1;
    const loot = Math.round(victim.score * 0.3 + 18);
    addScore(killer, loot);
    gainXp(state, killer, 14 + victim.level * 3);
    killer.hp = Math.min(killer.maxHp, killer.hp + killer.maxHp * 0.12);
    floatText(state, killer.x, killer.y - arenaRadius(killer) - 24, `+${loot} 💀`, "#ffc24d", true);
    pushFeed(state, `💀 ${killer.name} absorveu ${victim.name} (+${loot})!`, "#ffc24d");
  } else {
    pushFeed(state, `☠️ ${victim.name} caiu para ${cause}.`, "#ff8a8a");
  }
  victim.score = 14;
  victim.level = 1;
  victim.xp = 0;
  victim.xpNext = 14;
  victim.muts = {};
}

function botInput(state: ArenaState, p: ArenaPlayer, dt: number): Input {
  p.aiT -= dt;
  if (p.aiT <= 0) {
    p.aiT = rand(0.35, 0.7);
    const hurt = p.hp < p.maxHp * 0.45;
    // Flee a much bigger rival nearby.
    let threat: ArenaPlayer | undefined;
    let prey: ArenaPlayer | undefined;
    for (const q of state.players) {
      if (q === p || q.respawnT > 0) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < 520 && q.score > p.score * 1.7) threat = q;
      if (d < 620 && p.score > q.score * 1.45 && Math.random() < p.aggression) prey = q;
    }
    if (threat) {
      p.aiX = p.x + (p.x - threat.x) * 2;
      p.aiY = p.y + (p.y - threat.y) * 2;
    } else if (hurt && state.heals.length) {
      let best = state.heals[0]!;
      let bd = Infinity;
      for (const hd of state.heals) {
        const d = dist2(p.x, p.y, hd.x, hd.y);
        if (d < bd) { bd = d; best = hd; }
      }
      p.aiX = best.x;
      p.aiY = best.y;
    } else if (prey) {
      p.aiX = prey.x;
      p.aiY = prey.y;
    } else {
      // Graze: densest nearby pellet / weak mob.
      let bestD = Infinity;
      let tx = p.x + rand(-500, 500);
      let ty = p.y + rand(-500, 500);
      for (const pel of state.pellets) {
        const d = dist2(p.x, p.y, pel.x, pel.y) / (pel.v * pel.v);
        if (d < bestD) { bestD = d; tx = pel.x; ty = pel.y; }
      }
      for (const e of state.enemies) {
        if (e.hp <= 0 || e.kind === "boss") continue;
        const d = dist2(p.x, p.y, e.x, e.y);
        if (d < 420 * 420 && e.hp < biteDps(p) * 2.2 && d / 4 < bestD) {
          bestD = d / 4; tx = e.x; ty = e.y;
        }
      }
      p.aiX = tx + rand(-40, 40);
      p.aiY = ty + rand(-40, 40);
    }
  }
  const dx = p.aiX - p.x;
  const dy = p.aiY - p.y;
  const d = Math.hypot(dx, dy) || 1;
  // Boost to chase prey or escape when fed enough.
  const dash = p.score > 90 && d > 260 && Math.random() < 0.4;
  return { x: dx / d, y: dy / d, dash };
}

export function stepArena(
  state: ArenaState,
  inputs: Record<string, Input>,
  rawDt: number,
) {
  const dt = Math.max(0, Math.min(rawDt, 0.05));
  state.t += dt;
  for (const f of state.feed) f.t -= dt;
  state.feed = state.feed.filter((f) => f.t > 0);

  // Food bloom + wandering boss keep the plate exciting.
  state.bloomT -= dt;
  if (state.bloomT <= 0) {
    state.bloomT = rand(38, 55);
    const pos = spawnPos(200);
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * 330;
      state.pellets.push(makePellet(pos.x + Math.cos(a) * d, pos.y + Math.sin(a) * d, Math.random() < 0.3 ? 3 : 2));
    }
    pushFeed(state, "🌸 Floração de nutrientes! Comida brotou em algum lugar da placa (olha o minimapa).", "#3ce88a");
  }
  state.bossT -= dt;
  if (state.bossT <= 0) {
    state.bossT = rand(150, 210);
    const anchor = state.players[Math.floor(Math.random() * state.players.length)];
    const boss = spawnEnemy(state, "boss", anchor);
    boss.hp = boss.maxHp = 2600 * (1 + state.t / 900);
    pushFeed(state, "👹 Um chefão errante entrou na placa! Quem absorver leva uma fortuna de comida.", "#ff4d8d");
  }
  // Keep the horde + food topped up (more players = more food on the floor).
  const aliveEnemies = state.enemies.filter((e) => e.hp > 0).length;
  if (aliveEnemies < ENEMY_TARGET && Math.random() < dt * 16) {
    const anchor = state.players[Math.floor(Math.random() * state.players.length)];
    spawnEnemy(state, undefined, anchor);
    if (aliveEnemies < ENEMY_TARGET - 12) spawnEnemy(state, undefined, anchor);
  }
  // Food respawns fast, mostly near the action, so the floor always
  // looks generous even with 30 mouths grazing.
  let refillGuard = 0;
  while (state.pellets.length < PELLET_TARGET && refillGuard++ < 60) {
    if (Math.random() < 0.65 && state.players.length > 0) {
      const anchor = state.players[Math.floor(Math.random() * state.players.length)]!;
      const a = Math.random() * Math.PI * 2;
      const d = rand(280, 950);
      let gx = anchor.x + Math.cos(a) * d;
      let gy = anchor.y + Math.sin(a) * d;
      const dc = Math.hypot(gx, gy);
      if (dc > OPEN_R - 60) { gx *= (OPEN_R - 60) / dc; gy *= (OPEN_R - 60) / dc; }
      state.pellets.push(makePellet(gx, gy));
    } else {
      state.pellets.push(makePellet());
    }
  }
  if (state.pellets.length > PELLET_TARGET + 320) {
    state.pellets.splice(0, state.pellets.length - (PELLET_TARGET + 320));
  }
  while (state.heals.length < HEAL_TARGET) {
    const pos = spawnPos();
    state.heals.push({ x: pos.x, y: pos.y, life: 90 });
  }

  // ---- players ----
  for (const p of state.players) {
    p.hurtT = Math.max(0, p.hurtT - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.protectT = Math.max(0, (p.protectT ?? 0) - dt);
    if (p.respawnT > 0) {
      p.respawnT -= dt;
      if (p.respawnT <= 0) {
        const pos = spawnPos(500);
        p.x = pos.x; p.y = pos.y; p.vx = 0; p.vy = 0;
        p.maxHp = arenaMaxHp(p);
        p.hp = p.maxHp;
        p.protectT = 4;
        burst(state, p.x, p.y, "#2ee6a8", 24, 170);
        if (!p.bot) floatText(state, p.x, p.y - 50, "Você renasceu! 🌱", "#2ee6a8", true);
      }
      continue;
    }
    const input = p.bot ? botInput(state, p, dt) : (inputs[p.id] ?? { x: 0, y: 0, dash: false });
    const mag = Math.hypot(input.x, input.y);
    const nx = mag > 0.12 ? input.x / Math.max(1, mag) : 0;
    const ny = mag > 0.12 ? input.y / Math.max(1, mag) : 0;
    if (mag > 0.12) p.facing = Math.atan2(ny, nx);
    const r = arenaRadius(p);
    let speed = arenaSpeed(p);
    const boosting = input.dash && mag > 0.12 && p.score > 26;
    if (boosting) {
      speed *= 1.78;
      p.score = Math.max(22, p.score - 15 * dt);
      p.boostDropT -= dt;
      if (p.boostDropT <= 0) {
        p.boostDropT = 0.14;
        state.pellets.push(makePellet(p.x - Math.cos(p.facing) * r, p.y - Math.sin(p.facing) * r, 2));
      }
      if (Math.random() < dt * 18) burst(state, p.x, p.y, "#a8e2ff", 1, 70);
    }
    p.vx += (nx * speed - p.vx) * Math.min(1, 8.5 * dt);
    p.vy += (ny * speed - p.vy) * Math.min(1, 8.5 * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const dc = Math.hypot(p.x, p.y);
    if (dc > OPEN_R - r) {
      p.x *= (OPEN_R - r) / dc;
      p.y *= (OPEN_R - r) / dc;
    }
    // maxHp follows score; regen keeps grazers alive between fights
    const newMax = arenaMaxHp(p);
    if (newMax !== p.maxHp) {
      p.hp += Math.max(0, newMax - p.maxHp);
      p.maxHp = newMax;
    }
    const regen = 0.45 + (p.muts["foto"] ?? 0) * 0.4 + (p.muts["flor"] ?? 0) * 0.3;
    p.hp = Math.min(p.maxHp, p.hp + regen * dt);

    // Eat pellets (food spawns often and everywhere in this mode)
    const magnet = r + 26 + (p.muts["nucleo"] ?? 0) * 22;
    for (let i = state.pellets.length - 1; i >= 0; i--) {
      const pel = state.pellets[i]!;
      const d2 = dist2(p.x, p.y, pel.x, pel.y);
      if (d2 > magnet * magnet) continue;
      state.pellets.splice(i, 1);
      addScore(p, pel.v * 1.15);
      p.eaten += pel.v;
      p.hp = Math.min(p.maxHp, p.hp + pel.v * 0.18);
      gainXp(state, p, pel.v);
    }
    // Heals
    for (let i = state.heals.length - 1; i >= 0; i--) {
      const hd = state.heals[i]!;
      if (p.hp >= p.maxHp - 1) continue;
      if (dist2(p.x, p.y, hd.x, hd.y) < (r + 20) ** 2) {
        state.heals.splice(i, 1);
        const heal = p.maxHp * 0.1;
        p.hp = Math.min(p.maxHp, p.hp + heal);
        if (!p.bot) floatText(state, p.x, p.y - r - 18, `+${Math.round(heal)} 💚`, "#3ce88a", true);
        burst(state, p.x, p.y, "#3ce88a", 18, 130);
      }
    }
    // Bite mobs in range (farm XP); nearest takes full, pack takes splash
    let nearest: Enemy | undefined;
    let nearestD = Infinity;
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      const d = dist2(p.x, p.y, e.x, e.y);
      if (d < nearestD) { nearestD = d; nearest = e; }
    }
    const biteRange = r + 72;
    if (nearest && nearestD < (biteRange + nearest.r) ** 2) {
      const dps = biteDps(p) * (boosting ? 1.35 : 1);
      damageMob(state, nearest, dps * dt, p);
      for (const e of state.enemies) {
        if (e === nearest || e.hp <= 0) continue;
        if (dist2(p.x, p.y, e.x, e.y) < (biteRange + e.r) ** 2) {
          damageMob(state, e, dps * 0.45 * dt, p);
        }
      }
    }
  }

  // ---- PvP: amebas bite each other on contact; bigger bites harder ----
  for (let i = 0; i < state.players.length; i++) {
    const a = state.players[i]!;
    if (a.respawnT > 0) continue;
    for (let j = i + 1; j < state.players.length; j++) {
      const b = state.players[j]!;
      if (b.respawnT > 0) continue;
      const ra = arenaRadius(a);
      const rb = arenaRadius(b);
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > (ra + rb) * 0.92 || d < 0.01) continue;
      const ratio = Math.max(0.55, Math.min(1.9, Math.sqrt((a.score + 20) / (b.score + 20))));
      const armorA = (a.muts["carapaca"] ?? 0) * 2 + (a.talents["pele-grossa"] ?? 0);
      const armorB = (b.muts["carapaca"] ?? 0) * 2 + (b.talents["pele-grossa"] ?? 0);
      let dmgToB = Math.max(1, biteDps(a) * ratio * 0.62 - armorB * 2.2) * dt;
      let dmgToA = Math.max(1, biteDps(b) / ratio * 0.62 - armorA * 2.2) * dt;
      // Proteção de novato: gigante farmando recém-chegado quase não rende.
      if ((b.protectT ?? 0) > 0 && a.score > b.score * 1.6) dmgToB *= 0.15;
      if ((a.protectT ?? 0) > 0 && b.score > a.score * 1.6) dmgToA *= 0.15;
      b.hp -= dmgToB;
      a.hp -= dmgToA;
      a.hurtT = 0.25;
      b.hurtT = 0.25;
      // shove apart so fights don't stick together
      const push = ((ra + rb) * 0.92 - d) * 2.4 * dt;
      const ux = (b.x - a.x) / d;
      const uy = (b.y - a.y) / d;
      a.x -= ux * push;
      a.y -= uy * push;
      b.x += ux * push;
      b.y += uy * push;
      if (Math.random() < dt * 10) {
        burst(state, (a.x + b.x) / 2, (a.y + b.y) / 2, "#ff8a5c", 3, 110);
      }
      if (b.hp <= 0) killPlayer(state, b, a, a.name);
      if (a.hp <= 0) killPlayer(state, a, b, b.name);
    }
  }

  // ---- mobs ----
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    e.flashT = Math.max(0, e.flashT - dt);
    e.touchCd = Math.max(0, e.touchCd - dt);
    let target: ArenaPlayer | undefined;
    let bestD = Infinity;
    for (const p of state.players) {
      if (p.respawnT > 0) continue;
      const d = dist2(e.x, e.y, p.x, p.y);
      if (d < bestD) { bestD = d; target = p; }
    }
    const aggro = e.kind === "boss" ? 1500 : 760;
    if (target && bestD < aggro * aggro) {
      const d = Math.sqrt(bestD) || 1;
      // Mira preditiva + fôlego de caça, igual ao modo hordas: correr
      // em linha reta não deixa ninguém pra trás pra sempre.
      const kiting = e.kind === "nk" || e.kind === "medusa" || e.kind === "serafim" || e.kind === "fujao";
      const leadT = kiting ? 0 : Math.min(0.5, d / Math.max(60, e.speed * 2.4)) * 0.7;
      const aimX = target.x + target.vx * leadT;
      const aimY = target.y + target.vy * leadT;
      const aimD = Math.hypot(aimX - e.x, aimY - e.y) || 1;
      let dirX = (aimX - e.x) / aimD;
      let dirY = (aimY - e.y) / aimD;
      const catchUp = d > 420 && e.kind !== "boss"
        ? 1 + Math.min(0.75, (d - 420) / 650) * (kiting && d < 560 ? 0.5 : 1)
        : 1;
      if (e.kind === "virus" || e.kind === "sanguessuga") {
        const zig = Math.sin(state.t * 5 + e.wob) * 0.5;
        dirX += -dirY * zig;
        dirY += dirX * zig;
        const m = Math.hypot(dirX, dirY) || 1;
        dirX /= m;
        dirY /= m;
      }
      if ((e.kind === "nk" || e.kind === "medusa" || e.kind === "serafim") && d < 260) { dirX *= -1; dirY *= -1; }
      // Anti-círculo também na placa pública:
      // incubadora parada chocando, fujão correndo pra borda, pavio aceso.
      let speedMul = 1;
      if (e.kind === "incubadora") {
        speedMul = 0;
        e.abilityT -= dt;
        e.telegraphT = e.abilityT < 0.55 ? 0.12 : Math.max(0, e.telegraphT - dt);
        if (e.abilityT <= 0) {
          const filhotes = state.enemies.filter((o) => o.gen === 9 && o.hp > 0).length;
          if (filhotes < 14 && state.enemies.length < 110) {
            for (let i = 0; i < (e.elite ? 3 : 2); i++) {
              const a = Math.random() * Math.PI * 2;
              const child = spawnEnemy(state, Math.random() < 0.6 ? "bacteria" : "virus");
              child.x = e.x + Math.cos(a) * (e.r + 16);
              child.y = e.y + Math.sin(a) * (e.r + 16);
              child.gen = 9;
              child.hp *= 0.75;
              child.maxHp *= 0.75;
            }
            burst(state, e.x, e.y - e.r * 0.5, "#e8a8ff", 12, 110);
            e.abilityT = e.elite ? 3.1 : 3.8;
          } else e.abilityT = 0.8;
        }
      }
      if (e.kind === "fujao" && d < 460) {
        const dcE = Math.hypot(e.x, e.y) || 1;
        const awayX = (e.x - target.x) / d;
        const awayY = (e.y - target.y) / d;
        if (dcE > OPEN_R - 220) {
          const side = awayX * (-e.y / dcE) + awayY * (e.x / dcE) >= 0 ? 1 : -1;
          dirX = (-e.y / dcE) * side + awayX * 0.35;
          dirY = (e.x / dcE) * side + awayY * 0.35;
        } else {
          dirX = awayX * 0.72 + (e.x / dcE) * 0.55;
          dirY = awayY * 0.72 + (e.y / dcE) * 0.55;
        }
        const m = Math.hypot(dirX, dirY) || 1;
        dirX /= m;
        dirY /= m;
        speedMul = 0.92;
      }
      if (e.kind === "pavio") {
        e.abilityT -= dt;
        if (d < 78 && e.abilityT > 0.55) e.abilityT = 0.55;
        e.telegraphT = e.abilityT < 1.15 ? 0.12 : Math.max(0, e.telegraphT - dt);
        if (e.abilityT <= 0) {
          const radius = e.elite ? 165 : 140;
          burst(state, e.x, e.y, "#ff9a3c", 30, 240);
          for (const pl of state.players) {
            if (pl.respawnT > 0) continue;
            if (dist2(e.x, e.y, pl.x, pl.y) < radius * radius) {
              pl.hp -= Math.max(1, e.dmg * 2.2 - (pl.muts["carapaca"] ?? 0) * 2);
              pl.hurtT = 0.35;
              if (pl.hp <= 0) killPlayer(state, pl, null, "um pavio vivo");
            }
          }
          e.hp = -99999; // explodiu sozinho: sem recompensa
          continue;
        }
      }
      e.vx += (dirX * e.speed * catchUp * speedMul - e.vx) * Math.min(1, 4.2 * dt);
      e.vy += (dirY * e.speed * catchUp * speedMul - e.vy) * Math.min(1, 4.2 * dt);
      // NK shoots, artilheiro lobs: keep it simple, direct spit
      if ((e.kind === "nk" || e.kind === "artilheiro" || e.kind === "medusa" || e.kind === "serafim" || e.kind === "fujao" || e.kind === "boss") && d < 520) {
        e.shootT -= dt;
        if (e.shootT <= 0) {
          // NK dos primeiros 90s atira devagar e acerta menos.
          const earlyNk = e.kind === "nk" && state.t < 90;
          e.shootT = e.kind === "boss" ? 2.6 : earlyNk ? 4.2 : 3.1;
          const shots = e.kind === "boss" ? 8 : 1;
          for (let sIdx = 0; sIdx < shots; sIdx++) {
            const a = shots === 1
              ? Math.atan2(target.y - e.y, target.x - e.x)
              : (sIdx / shots) * Math.PI * 2 + state.t;
            state.parts.push({
              x: e.x + Math.cos(a) * e.r, y: e.y + Math.sin(a) * e.r,
              vx: Math.cos(a) * 300, vy: Math.sin(a) * 300,
              life: 1.4, color: "#ff5c5c", size: 7,
            });
          }
          if (shots === 1 && Math.random() < (earlyNk ? 0.45 : 0.75)) {
            target.hp -= Math.max(1, e.dmg * (earlyNk ? 0.62 : 0.8) - (target.muts["carapaca"] ?? 0) * 2);
            target.hurtT = 0.3;
            if (target.hp <= 0) killPlayer(state, target, null, "uma célula NK");
          }
        }
      }
      // contact damage
      const rr = arenaRadius(target) + e.r;
      if (bestD < rr * rr && e.touchCd <= 0) {
        e.touchCd = 0.75;
        target.hp -= Math.max(1, e.dmg - (target.muts["carapaca"] ?? 0) * 2);
        target.hurtT = 0.35;
        const ka = Math.atan2(target.y - e.y, target.x - e.x);
        target.vx += Math.cos(ka) * 170;
        target.vy += Math.sin(ka) * 170;
        if (target.hp <= 0) killPlayer(state, target, null, "os mobs da placa");
      }
    } else {
      // wander
      e.vx += (Math.cos(e.wob + state.t * 0.3) * e.speed * 0.35 - e.vx) * Math.min(1, 1.6 * dt);
      e.vy += (Math.sin(e.wob + state.t * 0.3) * e.speed * 0.35 - e.vy) * Math.min(1, 1.6 * dt);
    }
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    const dc = Math.hypot(e.x, e.y);
    if (dc > OPEN_R - e.r) {
      e.x *= (OPEN_R - e.r) / dc;
      e.y *= (OPEN_R - e.r) / dc;
    }
  }
  state.enemies = state.enemies.filter((e) => e.hp > -9000);

  for (const pt of state.parts) {
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= 0.94;
    pt.vy *= 0.94;
  }
  state.parts = state.parts.filter((pt) => pt.life > 0);
  for (const tx of state.texts) {
    tx.life -= dt;
    tx.y += tx.vy * dt;
  }
  state.texts = state.texts.filter((tx) => tx.life > 0);
  for (const hd of state.heals) hd.life -= dt;
  state.heals = state.heals.filter((hd) => hd.life > 0);
}

function damageMob(state: ArenaState, e: Enemy, dmg: number, owner: ArenaPlayer) {
  if (e.hp <= -9000) return;
  let dealt = dmg;
  if (e.kind === "caracol") dealt *= 0.55;
  if (e.kind === "ourico") dealt *= 0.62;
  if (e.kind === "escaravelho") dealt *= 0.56;
  if (e.kind === "kraken") dealt *= 0.82;
  e.hp -= dealt;
  e.flashT = 0.09;
  if (e.hp > 0) return;
  e.hp = -99999;
  burst(state, e.x, e.y, e.kind === "boss" ? "#ff4d8d" : "#ffb84d", e.kind === "boss" ? 70 : 14, 190);
  // Filhote de incubadora (gen 9): sem farm infinito na placa pública.
  if (e.gen === 9) return;
  const loot = Math.round(e.xp * 1.6);
  addScore(owner, loot);
  owner.eaten += Math.round(e.xp / 2);
  gainXp(state, owner, e.xp);
  owner.hp = Math.min(owner.maxHp, owner.hp + (e.kind === "boss" ? owner.maxHp * 0.25 : 2));
  // body rains food for whoever is around
  let remaining = Math.round(e.xp * (e.kind === "boss" ? 2.2 : 0.9));
  while (remaining > 0) {
    const v = Math.min(remaining, [1, 2, 4][Math.floor(Math.random() * 3)] ?? 1);
    remaining -= v;
    const a = Math.random() * Math.PI * 2;
    const d = rand(8, e.r + 70);
    state.pellets.push(makePellet(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, v));
  }
  if (e.kind === "boss") {
    pushFeed(state, `👹 ${owner.name} absorveu o chefão errante (+${loot})!`, "#ff4d8d");
    floatText(state, owner.x, owner.y - arenaRadius(owner) - 30, "CHEFÃO ABSORVIDO!", "#ffc24d", true);
  } else if (e.elite) {
    pushFeed(state, `⭐ ${owner.name} derrubou um mob elite (+${loot}).`, "#ffc24d");
  }
  if (Math.random() < 0.08 || e.kind === "boss") {
    state.heals.push({ x: e.x, y: e.y, life: 45 });
  }
}

export function arenaRanking(state: ArenaState): ArenaPlayer[] {
  return [...state.players].sort((a, b) => b.score - a.score);
}

export function arenaSpeed(p: ArenaPlayer): number {
  const sizePenalty = 1 / (1 + Math.sqrt(Math.max(0, p.score)) / 260);
  return (
    238 * sizePenalty *
    (1 + (p.muts["flagelo"] ?? 0) * 0.07 + (p.muts["asas"] ?? 0) * 0.04 + (p.muts["patas"] ?? 0) * 0.04 +
      (p.talents["nado-veloz"] ?? 0) * 0.025)
  );
}

/**
 * Guest-side prediction for the open plate: move your own ameba locally
 * with the same model the host uses, so the joystick answers instantly
 * instead of after the full input->host->snapshot round trip. The caller
 * reconciles gently toward the host's authoritative position.
 */
export function predictArenaPlayer(p: ArenaPlayer, input: Input, rawDt: number): void {
  if (p.respawnT > 0) return;
  const dt = Math.min(rawDt, 0.05);
  const mag = Math.hypot(input.x, input.y);
  const nx = mag > 0.12 ? input.x / Math.max(1, mag) : 0;
  const ny = mag > 0.12 ? input.y / Math.max(1, mag) : 0;
  if (mag > 0.12) p.facing = Math.atan2(ny, nx);
  let speed = arenaSpeed(p);
  if (input.dash && mag > 0.12 && p.score > 26) speed *= 1.78;
  p.vx += (nx * speed - p.vx) * Math.min(1, 8.5 * dt);
  p.vy += (ny * speed - p.vy) * Math.min(1, 8.5 * dt);
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  const r = arenaRadius(p);
  const dc = Math.hypot(p.x, p.y);
  if (dc > OPEN_R - r) {
    p.x *= (OPEN_R - r) / dc;
    p.y *= (OPEN_R - r) / dc;
  }
}

// ---- snapshot sync (host -> guests), compact arrays ----
const r1 = (n: number) => Math.round(n * 10) / 10;
const r0 = (n: number) => Math.round(n);

export function serializeArena(state: ArenaState): string {
  // Pellets are the heaviest part of the snapshot (~1500 crumbs spread
  // over the whole plate). A guest only ever sees the ones near a real
  // player's camera, so ship only those: same view, a fraction of the
  // bytes on every sync.
  const anchors = state.players.filter((p) => !p.bot);
  const nearPellets = anchors.length === 0
    ? state.pellets
    : state.pellets.filter((pel) =>
        anchors.some((p) => dist2(pel.x, pel.y, p.x, p.y) < 1050 * 1050),
      );
  return JSON.stringify({
    t: r1(state.t),
    map: state.map,
    players: state.players.map((p) => [
      p.id, p.name, p.skin, p.accessory, p.bot ? 1 : 0,
      r0(p.x), r0(p.y), r1(p.facing), r0(p.hp), p.maxHp,
      r0(p.score), p.level, p.kills, p.deaths, p.eaten,
      p.muts, r1(p.respawnT), r1(p.hurtT), r1(p.protectT ?? 0),
      // Velocity: guests extrapolate between snapshots instead of
      // chasing stale positions in visible steps.
      r0(p.vx), r0(p.vy),
    ]),
    enemies: state.enemies
      .filter((e) => e.hp > 0)
      .map((e) => [e.kind, r0(e.x), r0(e.y), r0(e.hp), r0(e.maxHp), r0(e.r), e.elite ? 1 : 0, e.gen, r1(e.wob), r1(e.flashT), r0(e.vx), r0(e.vy), e.id ?? 0]),
    pellets: nearPellets.map((pel) => [r0(pel.x), r0(pel.y), pel.v, pel.c]),
    heals: state.heals.map((hd) => [r0(hd.x), r0(hd.y)]),
    feed: state.feed.slice(0, 6).map((f) => [f.text, f.color]),
  });
}

export function deserializeArena(json: string): ArenaState | null {
  try {
    const raw = JSON.parse(json) as {
      t: number; map: number;
      players: unknown[][];
      enemies: unknown[][];
      pellets: number[][];
      heals: number[][];
      feed: [string, string][];
    };
    const state: ArenaState = {
      t: raw.t, map: raw.map,
      players: raw.players.map((a) => ({
        id: String(a[0]), name: String(a[1]), skin: Number(a[2]),
        accessory: (a[3] as string | null) ?? null, bot: a[4] === 1,
        x: Number(a[5]), y: Number(a[6]), vx: Number(a[18] ?? 0), vy: Number(a[19] ?? 0),
        facing: Number(a[7]), hp: Number(a[8]), maxHp: Number(a[9]),
        score: Number(a[10]), level: Number(a[11]), xp: 0, xpNext: 14,
        kills: Number(a[12]), deaths: Number(a[13]), eaten: Number(a[14]),
        muts: (a[15] as Record<string, number>) ?? {},
        talents: {},
        dashCd: 0, hurtT: Number(a[17] ?? 0), respawnT: Number(a[16] ?? 0), protectT: Number(a[18] ?? 0),
        boostDropT: 0, aiT: 0, aiX: 0, aiY: 0, aggression: 0.5,
      })),
      enemies: raw.enemies.map((a) => ({
        id: Number(a[12] ?? 0) || undefined,
        kind: a[0] as EnemyKind, x: Number(a[1]), y: Number(a[2]),
        vx: Number(a[10] ?? 0), vy: Number(a[11] ?? 0), hp: Number(a[3]), maxHp: Number(a[4]), r: Number(a[5]),
        speed: 60, dmg: 10, xp: 5, touchCd: 0, poisonT: 0, poisonDps: 0,
        burnT: 0, burnDps: 0, shieldT: 0, gen: Number(a[7] ?? 0),
        elite: a[6] === 1, affix: null, phase: 0, slowT: 0, slowMul: 0.45, stunT: 0,
        shootT: 2, chargeT: 2, abilityT: 3, telegraphT: 0,
        wob: Number(a[8] ?? 0), flashT: Number(a[9] ?? 0),
      })),
      pellets: raw.pellets.map((a) => ({ x: a[0] ?? 0, y: a[1] ?? 0, v: a[2] ?? 1, c: a[3] ?? 0 })),
      heals: raw.heals.map((a) => ({ x: a[0] ?? 0, y: a[1] ?? 0, life: 60 })),
      feed: (raw.feed ?? []).map(([text, color]) => ({ text, color, t: 6 })),
      parts: [], texts: [], bloomT: 45, bossT: 180,
    };
    return state;
  } catch {
    return null;
  }
}

/**
 * Guest-side smoothing: glide display positions toward where the host's
 * snapshot says things are NOW (position + velocity * snapshot age),
 * with frame-rate-independent damping. The guest's own ameba is skipped
 * here — the caller predicts it locally and reconciles separately.
 */
export function blendArena(
  display: ArenaState,
  target: ArenaState,
  dt: number,
  age: number,
  myId: string,
) {
  display.t = target.t;
  display.map = target.map;
  display.feed = target.feed;
  display.pellets = target.pellets;
  display.heals = target.heals;
  const k = 1 - Math.exp(-dt * 12);
  const enemyById = new Map(
    display.enemies.filter((e) => e.id !== undefined).map((e) => [e.id, e]),
  );
  display.enemies = target.enemies.map((te, i) => {
    const de = te.id !== undefined ? enemyById.get(te.id) : display.enemies[i];
    if (!de || de.kind !== te.kind) return te;
    const tx = te.x + te.vx * age;
    const ty = te.y + te.vy * age;
    if (Math.hypot(tx - de.x, ty - de.y) > 420) {
      de.x = tx;
      de.y = ty;
    } else {
      de.x += (tx - de.x) * k;
      de.y += (ty - de.y) * k;
    }
    de.id = te.id;
    de.vx = te.vx;
    de.vy = te.vy;
    de.hp = te.hp;
    de.maxHp = te.maxHp;
    de.r = te.r;
    de.elite = te.elite;
    de.gen = te.gen;
    de.wob = te.wob;
    de.flashT = te.flashT;
    return de;
  });
  const byId = new Map(display.players.map((p) => [p.id, p]));
  display.players = target.players.map((tp) => {
    const dp = byId.get(tp.id);
    if (!dp) return tp;
    if (tp.id !== myId) {
      const tx = tp.x + tp.vx * age;
      const ty = tp.y + tp.vy * age;
      const jump = Math.hypot(tx - dp.x, ty - dp.y);
      if (jump > 420) {
        dp.x = tx;
        dp.y = ty;
      } else {
        dp.x += (tx - dp.x) * k;
        dp.y += (ty - dp.y) * k;
      }
      dp.vx = tp.vx;
      dp.vy = tp.vy;
      dp.facing = tp.facing;
    }
    dp.name = tp.name;
    dp.skin = tp.skin;
    dp.accessory = tp.accessory;
    dp.bot = tp.bot;
    dp.hp = tp.hp;
    dp.maxHp = tp.maxHp;
    dp.score = tp.score;
    dp.level = tp.level;
    dp.kills = tp.kills;
    dp.deaths = tp.deaths;
    dp.eaten = tp.eaten;
    dp.muts = tp.muts;
    dp.respawnT = tp.respawnT;
    dp.hurtT = tp.hurtT;
    return dp;
  });
}

// ---- rendering ----
export function drawArena(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: ArenaState,
  myId: string,
  wallT: number,
) {
  const me = state.players.find((p) => p.id === myId) ?? state.players[0];
  const leader = arenaRanking(state)[0];
  const focus = me && me.respawnT <= 0 ? me : (leader ?? me);
  const camX = focus?.x ?? 0;
  const camY = focus?.y ?? 0;
  const myR = me ? arenaRadius(me) : 30;
  const zoom = Math.max(0.52, Math.min(1.02, (w < 640 ? 0.86 : 1) * (36 / Math.max(30, myR)) ** 0.42));
  const map = MAPS[state.map] ?? MAPS[0]!;

  const bg = ctx.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, Math.max(w, h) * 0.75);
  bg.addColorStop(0, map.bg[0]);
  bg.addColorStop(0.6, map.bg[1]);
  bg.addColorStop(1, map.bg[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-camX, -camY);
  const viewR = Math.max(w, h) / zoom / 2 + 160;
  const inView = (x: number, y: number, pad = 0) =>
    Math.abs(x - camX) < viewR + pad && Math.abs(y - camY) < viewR + pad;

  // Agar
  const agar = ctx.createRadialGradient(-OPEN_R * 0.3, -OPEN_R * 0.35, 200, 0, 0, OPEN_R);
  agar.addColorStop(0, map.agar[0]);
  agar.addColorStop(0.55, map.agar[1]);
  agar.addColorStop(1, map.agar[2]);
  ctx.fillStyle = agar;
  ctx.beginPath();
  ctx.arc(0, 0, OPEN_R, 0, Math.PI * 2);
  ctx.fill();
  // grid rings so movement reads on the huge plate
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  ctx.lineWidth = 2;
  for (let rr = 400; rr < OPEN_R; rr += 400) {
    ctx.beginPath();
    ctx.arc(0, 0, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = map.rim;
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(0, 0, OPEN_R + 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = map.rimGlow;
  ctx.lineWidth = 30;
  ctx.beginPath();
  ctx.arc(0, 0, OPEN_R + 30, 0, Math.PI * 2);
  ctx.stroke();

  // Food pellets: bright crumbs everywhere
  for (const pel of state.pellets) {
    if (!inView(pel.x, pel.y, 30)) continue;
    const color = PELLET_COLORS[pel.c % PELLET_COLORS.length] ?? "#ffc24d";
    const size = pel.v >= 8 ? 12 : pel.v >= 4 ? 9.5 : pel.v >= 2 ? 7.2 : 5.4;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 9;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pel.x, pel.y + Math.sin(wallT * 3 + pel.x * 0.05) * 1.6, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath();
    ctx.arc(pel.x - size * 0.3, pel.y - size * 0.3, size * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Heals
  for (const hd of state.heals) {
    if (!inView(hd.x, hd.y, 40)) continue;
    const pulse = 1 + Math.sin(wallT * 5.2 + hd.y * 0.05) * 0.14;
    ctx.save();
    ctx.translate(hd.x, hd.y + Math.sin(wallT * 3.6 + hd.x * 0.04) * 3);
    ctx.scale(pulse, pulse);
    ctx.shadowColor = "#3ce88a";
    ctx.shadowBlur = 16;
    ctx.fillStyle = "#3ce88a";
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.quadraticCurveTo(13, -2, 12, 5);
    ctx.quadraticCurveTo(11, 16, 0, 16);
    ctx.quadraticCurveTo(-11, 16, -12, 5);
    ctx.quadraticCurveTo(-13, -2, 0, -19);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(-2.4, -4.5, 4.8, 13);
    ctx.fillRect(-6.5, -0.4, 13, 4.8);
    ctx.restore();
  }

  // Mobs
  for (const e of state.enemies) {
    if (e.hp <= 0 || !inView(e.x, e.y, e.r + 60)) continue;
    const angle = focus ? Math.atan2(focus.y - e.y, focus.x - e.x) : 0;
    const d = focus ? Math.hypot(focus.x - e.x, focus.y - e.y) : 999;
    drawEnemy(ctx, e, state.t, angle, d);
    if (e.hp < e.maxHp) {
      const bw = Math.max(44, e.r * 1.7);
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(e.x - bw / 2, e.y - e.r - 16, bw, 6);
      ctx.fillStyle = e.kind === "boss" ? "#ff4d8d" : "#ff8a5c";
      ctx.fillRect(e.x - bw / 2, e.y - e.r - 16, bw * Math.max(0, e.hp / e.maxHp), 6);
    }
  }

  // Players, smallest first so the giants loom on top
  const sorted = [...state.players].sort((a, b) => a.score - b.score);
  for (const p of sorted) {
    if (p.respawnT > 0 || !inView(p.x, p.y, 220)) continue;
    const r = arenaRadius(p);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.9, r * 0.95, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    drawAmeba(ctx, p.x, p.y, r, p.facing, p.muts, p.skin, state.t, {
      hurt: p.hurtT > 0,
      hurtT: p.hurtT,
      accessory: p.accessory,
      character: p.skin % 6,
      moving: Math.min(1, Math.hypot(p.vx, p.vy) / 230),
      speed: Math.hypot(p.vx, p.vy),
      vx: p.vx,
      vy: p.vy,
      entity: p,
    });
    // name + score; crown for the leader, ring for me
    const isMe = p.id === myId;
    const isLeader = leader && p.id === leader.id;
    if (isMe) {
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 7]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 12 + Math.sin(wallT * 4) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.save();
    ctx.font = `800 ${isMe ? 15 : 13}px "Ameba Display", sans-serif`;
    ctx.textAlign = "center";
    const label = `${isLeader ? "👑 " : ""}${p.name} · ${Math.round(p.score)}`;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(2,20,26,0.58)";
    ctx.beginPath();
    ctx.roundRect(p.x - tw / 2 - 8, p.y - r - 38, tw + 16, 21, 10);
    ctx.fill();
    ctx.fillStyle = isMe ? "#a8ffd9" : p.bot ? "#d8f4ff" : "#ffe9a8";
    ctx.fillText(label, p.x, p.y - r - 23);
    ctx.restore();
    if (p.hp < p.maxHp * 0.98) {
      const bw = Math.max(52, r * 1.8);
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(p.x - bw / 2, p.y + r + 8, bw, 7);
      ctx.fillStyle = p.hp / p.maxHp < 0.28 ? "#ff5c5c" : "#2ee6a8";
      ctx.fillRect(p.x - bw / 2, p.y + r + 8, bw * Math.max(0, p.hp / p.maxHp), 7);
    }
  }

  for (const pt of state.parts) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.life * 1.8));
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const tx of state.texts) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, tx.life * 1.6);
    ctx.font = tx.big
      ? '900 26px "Ameba Display", sans-serif'
      : '800 16px "Ameba Display", sans-serif';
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

  // vignette
  const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.72);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.42)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  drawMinimap(ctx, w, h, {
    arenaR: OPEN_R,
    self: me && me.respawnT <= 0 ? { x: me.x, y: me.y, facing: me.facing } : null,
    players: state.players
      .filter((p) => p.id !== myId && p.respawnT <= 0)
      .map((p) => ({ x: p.x, y: p.y, score: p.score })),
    enemies: state.enemies
      .filter((e) => e.hp > 0)
      .map((e) => ({ x: e.x, y: e.y, kind: e.kind, elite: e.elite })),
    foods: state.pellets.filter((_, i) => i % 12 === 0).map((pel) => ({ x: pel.x, y: pel.y, v: pel.v })),
    heals: state.heals,
    wallT,
    top: 302,
  });
}
