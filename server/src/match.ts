// Servidor autoritativo do coop (versão standalone / Render).
//
// Antes o Render era só um relay: quem criava a sala simulava a partida
// no próprio celular e o servidor repassava snapshots e inputs. Quem
// entrava pagava a viagem Brasil -> Virgínia -> Brasil duas vezes e
// jogava lagado, enquanto o criador jogava liso.
//
// Agora a partida mora aqui: o mesmo motor do jogo (client/src/game.ts,
// puro, sem DOM) roda no servidor, uma sala por partida, em tick fixo.
// Nenhum celular hospeda nada: todos os clientes só mandam input
// (joystick, impulso, habilidades, escolhas de level-up, compras da
// lojinha, pronto) e renderizam os snapshots que o servidor manda pra
// todo mundo ao mesmo tempo — criador da sala é só o jogador 1 (líder
// do lobby), com o mesmo ping de quem entrou depois. Se ele sair ou
// cair, a partida continua pros outros.
//
// Recompensas (moedas, essência, recorde, vitória/desbloqueios) são
// creditadas aqui no servidor, chamando as mesmas ações de progresso
// que o cliente chamava — uma vez por jogador por partida, no fim da
// partida, na saída ou quando a reconexão expira. O cliente coop não
// credita mais nada localmente (senão dobraria).
//
// A linha da sala no banco (actions.ts) continua existindo pra lista
// pública e pro elenco do lobby; este módulo espelha o estado dela
// (syncRoomRow) pra lista continuar certa mesmo se o criador sair.

import { eq } from "drizzle-orm";
import { isOffensiveName } from "../../client/src/nameFilter";
import * as schema from "./schema";
import {
  encodeEquipped,
  parseEquipped,
  DIFFICULTIES,
  MODIFIERS,
  STRAINS,
  TOTAL_WAVES,
  applyChoice,
  applyHuntAction,
  banPower,
  buyPassive,
  chooseEvent,
  continueEndless,
  materializeChoices,
  createGame,
  essenceForRun,
  rerollChoice,
  rerollShop,
  rollPassiveOffers,
  sellPassive,
  skipEvent,
  serialize,
  setReady,
  startNextWave,
  step,
  syncPlayerToGroupLevel,
  seedForDay,
  SIGNAL_DEFS,
  shopCoinCapForRun,
  unlockedPowerIds,
  type GameState,
  type Input,
  type SignalKind,
} from "../../client/src/game";

// ---------- constantes de rede/simulação ----------
const SIM_HZ = 30; // tick fixo da simulação
const STEP_MS = 1000 / SIM_HZ;
const SNAPSHOT_MS = 50; // 20 snapshots/s pra todo mundo, ao mesmo tempo
const MAX_PLAYERS = 4;
const MAX_ROOMS = 500;
const RECONNECT_GRACE_MS = 90_000; // caiu: vaga e ameba guardadas
const EMPTY_ROOM_MS = 120_000; // sala vazia (todos caíram) é encerrada
const AUTO_CHOICE_MS = 8_000; // desconectado com level-up pendente
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

// ---------- tipos ----------
export interface MatchConn {
  id: number;
  send: (obj: unknown) => void;
  bufferedAmount: () => number;
  room?: MatchRoom | null;
  player?: MatchPlayer | null;
  // Conta com usuário/senha resolvida do cookie da conexão: logado,
  // recompensas e recordes vão pra conta, em qualquer aparelho.
  accountKey?: string | null;
  accountUsername?: string | null;
}

interface Seqs {
  input: number;
  choice: number;
  active: number;
  buy: number;
  sell: number;
  reroll: number;
  ready: number;
  choiceReroll: number;
  ban: number;
  event: number;
  signal: number;
  hunt: number;
}

interface MatchPlayer {
  slot: number; // vaga no lobby (0..3), estável enquanto estiver na sala
  idx: number; // índice em state.players na partida atual (-1 fora dela)
  clientId: string;
  playerKey: string;
  accountKey: string | null;
  name: string;
  skin: number;
  accessory: string | null;
  conn: MatchConn | null;
  connected: boolean;
  // Saiu de vez (botão sair ou reconexão expirada): recompensas já
  // creditadas e a vaga não é mais recuperável nesta partida.
  gone: boolean;
  input: Input;
  dashQueued: boolean;
  activesQueued: string[];
  signalQueued: { kind: SignalKind; seq: number } | null;
  seqs: Seqs;
  disconnectedAt: number;
  hpAtDisconnect: number;
  creditedCoins: number;
  walletCreditedCoins: number;
  rewardsSettled: boolean;
  victoryCredited: boolean;
  unlocks: string[];
  avoid: string[];
  talents: Record<string, number>;
  strain: number;
  // Cargas/boost da lojinha de Fragmentos lidos do progresso.
  fragmentPassiveCharges: number;
  fragmentRerollCharges: number;
  essenceBoostRuns: number;
}

type RoomPhase = "lobby" | "playing" | "over";

interface MatchRoom {
  code: string;
  difficulty: number;
  modifiers: string[];
  totalWaves: number;
  isPublic: boolean;
  serverName: string | null;
  phase: RoomPhase;
  players: MatchPlayer[]; // elenco da sala (lobby + partida)
  matchPlayers: MatchPlayer[]; // ordenado por idx na partida atual
  leaderKey: string;
  state: GameState | null;
  runId: number;
  snapshotSeq: number;
  lastSnapshotAt: number;
  snapshotAccMs: number;
  lastSnapshotData: string | null;
  tickTimer: ReturnType<typeof setInterval> | null;
  lastTickAt: number;
  accumulatorMs: number;
  emptySince: number;
  overCreditedRunId: number;
  createdAt: number;
}

interface JoinOpts {
  clientId: string;
  name: string;
  skin: number;
  accessory: string | null;
  strain?: number;
}

type AnyDb = {
  select: (...args: unknown[]) => {
    from: (table: unknown) => {
      where: (cond: unknown) => { limit: (n: number) => Promise<Record<string, unknown>[]> };
    };
  };
  update: (table: unknown) => {
    set: (patch: Record<string, unknown>) => {
      where: (cond: unknown) => Promise<number>;
    };
  };
};

type ActionHandler = (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
export interface MatchActions {
  addCoins: { handler: ActionHandler };
  addEssence: { handler: ActionHandler };
  saveRecord: { handler: ActionHandler };
  saveVictory: { handler: ActionHandler };
  claimMissions: { handler: ActionHandler };
  consumeFragmentCharges: { handler: ActionHandler };
  consumeEssenceBoost: { handler: ActionHandler };
}

// Missões do dia (espelho de MISSION_POOL/missionsForDay no cliente):
// no coop autoritativo quem confere e reivindica é o servidor.
const MISSION_CHECKS: ((r: { wave: number; kills: number; bosses: number; level: number; victory: boolean }) => boolean)[] = [
  (r) => r.wave >= 8,
  (r) => r.wave >= 12,
  (r) => r.bosses >= 1,
  (r) => r.bosses >= 2,
  (r) => r.kills >= 300,
  (r) => r.kills >= 600,
  (r) => r.level >= 10,
  (r) => r.level >= 16,
  (r) => r.victory,
];
function missionMaskForRun(day: string, result: { wave: number; kills: number; bosses: number; level: number; victory: boolean }): number {
  let state = seedForDay(`missoes-${day}`);
  const bag = MISSION_CHECKS.map((_, i) => i);
  let mask = 0;
  for (let slot = 0; slot < 3 && bag.length > 0; slot++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    const idx = state % bag.length;
    const [pick] = bag.splice(idx, 1);
    if (pick !== undefined && MISSION_CHECKS[pick]?.(result)) mask |= 1 << slot;
  }
  return mask;
}
function todayKey(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${mm}-${dd}`;
}

// ---------- utilidades ----------
function sanitizeName(name: unknown): string {
  if (typeof name !== "string") return "Ameba";
  const clean = name.trim().slice(0, 24);
  return clean || "Ameba";
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? Math.round(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeAccessory(value: unknown): string | null {
  // Três encaixes ("cabeca|rosto|costas") ou id único antigo.
  return typeof value === "string" ? encodeEquipped(parseEquipped(value)) : null;
}

function validClientId(value: unknown): value is string {
  return typeof value === "string" && value.length >= 4 && value.length <= 64;
}

// Mesma normalização do código fixo que actions.ts usa.
function normalizeAccessCode(raw: string): string | null {
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const rest = compact.startsWith("AMEBA") ? compact.slice(5) : compact;
  if (rest.length !== 8 || ![...rest].every((ch) => CODE_ALPHABET.includes(ch))) {
    return null;
  }
  return `AMEBA-${rest.slice(0, 4)}-${rest.slice(4)}`;
}

function parseTalents(json: unknown): Record<string, number> {
  if (typeof json !== "string" || !json) return {};
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [id, lvl] of Object.entries(parsed)) {
      if (typeof lvl === "number" && lvl > 0) out[id] = Math.floor(lvl);
    }
    return out;
  } catch {
    return {};
  }
}

function parseStringList(json: unknown): string[] {
  if (typeof json !== "string" || !json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string").slice(0, 24)
      : [];
  } catch {
    return [];
  }
}

function freshSeqs(keepInput = 0): Seqs {
  return {
    input: keepInput, choice: 0, active: 0, buy: 0, sell: 0, reroll: 0,
    ready: 0, choiceReroll: 0, ban: 0, event: 0, signal: 0, hunt: 0,
  };
}

// ---------- servidor de partidas ----------
export class MatchServer {
  private rooms = new Map<string, MatchRoom>();
  private ctx: { db: () => AnyDb; accountKey?: string | null; accountUsername?: string | null };
  private actions: MatchActions;
  private sweepTimer: ReturnType<typeof setInterval>;

  constructor(
    ctx: { db: () => AnyDb; accountKey?: string | null; accountUsername?: string | null },
    actions: MatchActions,
  ) {
    this.ctx = ctx;
    this.actions = actions;
    this.sweepTimer = setInterval(() => this.sweep(), 5_000);
    this.sweepTimer.unref?.();
  }

  roomCount(): number {
    return this.rooms.size;
  }

  shutdown(): void {
    clearInterval(this.sweepTimer);
    for (const room of this.rooms.values()) {
      if (room.tickTimer) clearInterval(room.tickTimer);
    }
  }

  // ----- identidade e progresso (mesmas regras de actions.ts) -----
  private db(): AnyDb {
    return this.ctx.db();
  }

  private async resolvePlayerKey(clientId: string): Promise<string> {
    if (clientId.startsWith("acct:")) {
      const code = normalizeAccessCode(clientId.slice(5));
      if (code) {
        const rows = await this.db()
          .select()
          .from(schema.progress)
          .where(eq(schema.progress.code, code))
          .limit(1);
        const row = rows[0];
        if (row && typeof row.playerKey === "string") return row.playerKey;
        return `code:${code}`;
      }
    }
    return `guest:${clientId}`;
  }

  private async refreshProgress(player: MatchPlayer): Promise<void> {
    try {
      const rows = await this.db()
        .select()
        .from(schema.progress)
        .where(eq(schema.progress.playerKey, player.playerKey))
        .limit(1);
      const row = rows[0];
      const cleared = typeof row?.cleared === "number" ? row.cleared : 0;
      player.unlocks = unlockedPowerIds(cleared);
      player.talents = parseTalents(row?.talents);
      player.avoid = parseStringList(row?.lastPicks);
      player.fragmentPassiveCharges = typeof row?.fragmentPassiveCharges === "number" ? row.fragmentPassiveCharges : 0;
      player.fragmentRerollCharges = typeof row?.fragmentRerollCharges === "number" ? row.fragmentRerollCharges : 0;
      player.essenceBoostRuns = typeof row?.essenceBoostRuns === "number" ? row.essenceBoostRuns : 0;
      // Cepa Primordial só com o desbloqueio dos Fragmentos.
      if (STRAINS[player.strain]?.id === "primordial" && !parseStringList(row?.fragmentItems).includes("cepa-primordial")) {
        player.strain = 0;
      }
    } catch (err) {
      console.error("match: não consegui ler o progresso", err);
      if (player.unlocks.length === 0) player.unlocks = unlockedPowerIds(0);
    }
  }

  // ----- visões pro cliente -----
  private roomView(room: MatchRoom) {
    const leader = room.players.find((p) => p.playerKey === room.leaderKey);
    return {
      code: room.code,
      phase: room.phase,
      difficulty: room.difficulty,
      isPublic: room.isPublic,
      serverName: room.serverName,
      leaderSlot: leader?.slot ?? 0,
      players: [...room.players]
        .sort((a, b) => a.slot - b.slot)
        .map((p) => ({
          slot: p.slot,
          name: p.name,
          skin: p.skin,
          accessory: p.accessory,
          connected: p.connected,
          leader: p.playerKey === room.leaderKey,
        })),
    };
  }

  private broadcast(room: MatchRoom, obj: unknown, except?: MatchPlayer): void {
    for (const p of room.players) {
      if (p !== except && p.conn) p.conn.send(obj);
    }
  }

  private broadcastRoomState(room: MatchRoom): void {
    this.broadcast(room, { t: "room_state", room: this.roomView(room) });
  }

  private sendError(conn: MatchConn, error: string): void {
    conn.send({ t: "error", error });
  }

  private generateCode(): string | null {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = "";
      for (let i = 0; i < CODE_LENGTH; i++) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }

  private makePlayer(
    slot: number,
    opts: JoinOpts,
    playerKey: string,
    accountKey: string | null = null,
  ): MatchPlayer {
    return {
      slot,
      idx: -1,
      clientId: opts.clientId,
      playerKey,
      accountKey,
      name: sanitizeName(opts.name),
      skin: clampInt(opts.skin, 0, 30, slot),
      accessory: sanitizeAccessory(opts.accessory),
      conn: null,
      connected: false,
      gone: false,
      input: { x: 0, y: 0, dash: false },
      dashQueued: false,
      activesQueued: [],
      signalQueued: null,
      seqs: freshSeqs(),
      disconnectedAt: 0,
      hpAtDisconnect: 0,
      creditedCoins: 0,
      walletCreditedCoins: 0,
      rewardsSettled: false,
      victoryCredited: false,
      unlocks: unlockedPowerIds(0),
      avoid: [],
      talents: {},
      strain: clampInt(opts.strain, 0, STRAINS.length - 1, 0),
      fragmentPassiveCharges: 0,
      fragmentRerollCharges: 0,
      essenceBoostRuns: 0,
    };
  }

  private attach(conn: MatchConn, room: MatchRoom, player: MatchPlayer): void {
    // Uma conexão, uma sala: se já estava em outra, sai dela antes.
    if (conn.room && conn.room !== room) this.leave(conn, true);
    if (player.conn && player.conn !== conn) {
      // Mesma conta em outra aba/aparelho: a conexão nova assume a vaga.
      player.conn.room = null;
      player.conn.player = null;
    }
    conn.room = room;
    conn.player = player;
    player.conn = conn;
    player.connected = true;
    player.disconnectedAt = 0;
    room.emptySince = 0;
  }

  // ----- criar / entrar -----
  async createRoom(conn: MatchConn, msg: Record<string, unknown>): Promise<void> {
    if (!validClientId(msg.clientId)) return this.sendError(conn, "invalid_identity");
    // Regra do dono: "Julio" + ofensa no mesmo nome não entra (nome do
    // jogador e nome da sala). O resto é liberado.
    if (isOffensiveName(msg.name) || isOffensiveName(msg.serverName)) {
      return this.sendError(conn, "offensive_name");
    }
    if (this.rooms.size >= MAX_ROOMS) return this.sendError(conn, "server_full");
    if (conn.room) this.leave(conn, true);
    const code = this.generateCode();
    if (!code) return this.sendError(conn, "server_full");
    const playerKey = conn.accountKey ?? (await this.resolvePlayerKey(msg.clientId));
    const isPublic = msg.isPublic === true;
    const name = sanitizeName(msg.name);
    const serverName =
      typeof msg.serverName === "string" && msg.serverName.trim()
        ? msg.serverName.trim().slice(0, 32)
        : isPublic
          ? `Sala do ${name}`
          : null;
    const room: MatchRoom = {
      code,
      difficulty: clampInt(msg.difficulty, 0, DIFFICULTIES.length - 1, 0),
      modifiers: Array.isArray(msg.modifiers)
        ? msg.modifiers.filter(
            (id): id is string =>
              typeof id === "string" && MODIFIERS.some((m) => m.id === id),
          )
        : [],
      totalWaves: msg.totalWaves === 10 ? 10 : TOTAL_WAVES,
      isPublic,
      serverName,
      phase: "lobby",
      players: [],
      matchPlayers: [],
      leaderKey: playerKey,
      state: null,
      runId: 0,
      snapshotSeq: 0,
      lastSnapshotAt: 0,
      snapshotAccMs: 0,
      lastSnapshotData: null,
      tickTimer: null,
      lastTickAt: 0,
      accumulatorMs: 0,
      emptySince: 0,
      overCreditedRunId: 0,
      createdAt: Date.now(),
    };
    const player = this.makePlayer(
      0,
      {
        clientId: msg.clientId,
        name,
        skin: clampInt(msg.skin, 0, 30, 0),
        accessory: sanitizeAccessory(msg.accessory),
        strain: clampInt(msg.strain, 0, STRAINS.length - 1, 0),
      },
      playerKey,
      conn.accountKey ?? null,
    );
    room.players.push(player);
    this.rooms.set(code, room);
    this.attach(conn, room, player);
    await this.refreshProgress(player);
    conn.send({
      t: "room_created",
      code,
      you: { slot: player.slot, leader: true },
      room: this.roomView(room),
    });
    void this.syncRoomRow(room);
  }

  async joinRoom(conn: MatchConn, msg: Record<string, unknown>): Promise<void> {
    if (!validClientId(msg.clientId)) return this.sendError(conn, "invalid_identity");
    if (isOffensiveName(msg.name)) return this.sendError(conn, "offensive_name");
    const code = typeof msg.code === "string" ? msg.code.trim().toUpperCase() : "";
    if (!CODE_RE.test(code)) return this.sendError(conn, "invalid_code");
    const room = this.rooms.get(code);
    if (!room) return this.sendError(conn, "room_not_found");
    if (conn.room && conn.room !== room) this.leave(conn, true);
    const playerKey = conn.accountKey ?? (await this.resolvePlayerKey(msg.clientId));
    const opts: JoinOpts = {
      clientId: msg.clientId,
      name: sanitizeName(msg.name),
      skin: clampInt(msg.skin, 0, 30, 1),
      accessory: sanitizeAccessory(msg.accessory),
      strain: clampInt(msg.strain, 0, STRAINS.length - 1, 0),
    };

    let player = room.players.find((p) => p.playerKey === playerKey);
    const inCurrentMatch = player ? room.matchPlayers.includes(player) : false;

    if (player && player.gone) {
      // Já saiu de vez desta partida: entra como jogador novo, se couber.
      room.players = room.players.filter((p) => p !== player);
      room.matchPlayers = room.matchPlayers.filter((p) => p !== player);
      player = undefined;
    }

    if (!player) {
      // Jogador novo. No lobby ocupa vaga livre; no meio da partida
      // nasce uma ameba nova (se a partida começou com menos de 4).
      const activeCount =
        room.phase === "playing" && room.state
          ? room.state.players.length
          : room.players.filter((p) => !p.gone).length;
      if (activeCount >= MAX_PLAYERS) return this.sendError(conn, "room_full");
      const usedSlots = new Set(room.players.map((p) => p.slot));
      let slot = 0;
      while (usedSlots.has(slot)) slot++;
      player = this.makePlayer(slot, opts, playerKey, conn.accountKey ?? null);
      room.players.push(player);
      await this.refreshProgress(player);
      this.attach(conn, room, player);
      if (room.phase === "playing" && room.state) {
        this.addPlayerToMatch(room, player);
      }
      conn.send({
        t: "joined",
        code,
        you: { slot: player.slot, leader: playerKey === room.leaderKey },
        room: this.roomView(room),
      });
      this.broadcast(
        room,
        {
          t: "player_joined",
          player: { slot: player.slot, name: player.name },
          players: this.roomView(room).players,
        },
        player,
      );
      this.broadcastRoomState(room);
      if (room.phase === "playing" && room.state) {
        this.sendStart(conn, room, player);
        this.sendSnapshotTo(room, player, true);
      }
      void this.syncRoomRow(room);
      return;
    }

    // Reconexão: mesma conta voltando pra mesma vaga.
    player.clientId = opts.clientId;
    if (conn.accountKey) player.accountKey = conn.accountKey;
    if (room.phase === "lobby") {
      player.name = opts.name;
      player.skin = opts.skin;
      player.accessory = opts.accessory;
    }
    this.attach(conn, room, player);
    if (room.phase === "playing" && room.state && !inCurrentMatch) {
      // Estava fora quando a partida (re)começou: entra como ameba nova.
      if (room.state.players.length >= MAX_PLAYERS) {
        player.connected = false;
        player.conn = null;
        conn.room = null;
        conn.player = null;
        return this.sendError(conn, "room_full");
      }
      await this.refreshProgress(player);
      this.addPlayerToMatch(room, player);
    } else if (room.phase === "playing" && room.state && inCurrentMatch) {
      // De volta pra própria ameba: restaura a vida de quando caiu
      // (enquanto desconectado ela fica caída e intocável).
      const me = room.state.players[player.idx];
      if (me) {
        me.away = false;
        // Escolhas acumuladas enquanto estava fora abrem agora.
        materializeChoices(room.state);
      }
      if (me && me.down && player.hpAtDisconnect > 0 && !room.state.over) {
        me.hp = Math.min(me.maxHp, player.hpAtDisconnect);
        me.down = false;
        me.reviveP = 0;
      }
    }
    conn.send({
      t: "joined",
      code,
      you: { slot: player.slot, leader: playerKey === room.leaderKey },
      room: this.roomView(room),
    });
    this.broadcastRoomState(room);
    if (room.phase === "playing" && room.state) {
      this.sendStart(conn, room, player);
      this.sendSnapshotTo(room, player, true);
    }
    void this.syncRoomRow(room);
  }

  // Nasce uma ameba nova no meio da partida (entrada no meio / retorno
  // depois de um restart sem a pessoa).
  private addPlayerToMatch(room: MatchRoom, player: MatchPlayer): void {
    const state = room.state;
    if (!state) return;
    const fresh = createGame([player.name], {
      difficulty: room.difficulty,
      skins: [player.skin],
      unlocks: [player.unlocks],
      accessories: [player.accessory],
      avoids: [player.avoid],
      talents: [player.talents],
      strains: [player.strain],
      modifiers: room.modifiers,
      totalWaves: room.totalWaves,
    });
    const ameba = fresh.players[0];
    if (!ameba) return;
    ameba.idx = state.players.length;
    const alive = state.players.filter((p) => !p.down);
    if (alive.length > 0) {
      ameba.x = alive.reduce((sum, p) => sum + p.x, 0) / alive.length;
      ameba.y = alive.reduce((sum, p) => sum + p.y, 0) / alive.length;
    }
    if (state.wavePhase === "shop") {
      ameba.shopOffers = rollPassiveOffers(ameba.passives, 3);
    }
    state.players.push(ameba);
    state.coop = true;
    // XP/level são do grupo: quem entra no meio nasce no level de todo
    // mundo e recebe as escolhas de evolução pendentes pra alcançar.
    syncPlayerToGroupLevel(state, ameba);
    player.idx = ameba.idx;
    player.creditedCoins = 0;
    player.walletCreditedCoins = 0;
    player.rewardsSettled = false;
    player.victoryCredited = state.victory;
    player.seqs = freshSeqs(player.seqs.input);
    player.input = { x: 0, y: 0, dash: false };
    if (!room.matchPlayers.includes(player)) room.matchPlayers.push(player);
    room.matchPlayers.sort((a, b) => a.idx - b.idx);
  }

  private sendStart(conn: MatchConn, room: MatchRoom, player: MatchPlayer): void {
    conn.send({
      t: "start",
      code: room.code,
      runId: room.runId,
      difficulty: room.difficulty,
      yourIdx: player.idx,
      leader: player.playerKey === room.leaderKey,
      roster: room.matchPlayers.map((p) => ({
        name: p.name,
        skin: p.skin,
        accessory: p.accessory,
        unlocks: p.unlocks,
        avoid: p.avoid,
        talents: p.talents,
      })),
    });
  }

  // ----- sair / desconectar -----
  leave(conn: MatchConn, explicit: boolean): void {
    const room = conn.room;
    const player = conn.player;
    conn.room = null;
    conn.player = null;
    if (!room || !player) return;
    if (player.conn === conn) player.conn = null;
    player.connected = false;
    player.input = { x: 0, y: 0, dash: false };
    player.dashQueued = false;
    player.activesQueued = [];

    if (room.phase === "lobby") {
      if (explicit) {
        room.players = room.players.filter((p) => p !== player);
      } else {
        player.disconnectedAt = Date.now();
      }
    } else {
      // Partida rolando (ou encerrada): a ameba fica na placa, caída e
      // intocável. Desconexão guarda a vaga pra reconexão; saída
      // explícita credita as recompensas e encerra a participação.
      const me = room.state?.players[player.idx];
      player.hpAtDisconnect = me && !me.down ? me.hp : 0;
      if (explicit) {
        player.gone = true;
        void this.creditPlayer(room, player, true);
      } else {
        player.disconnectedAt = Date.now();
      }
      this.maybeStartNextWave(room);
    }

    // Liderança passa pra quem ficou — a sala nunca fecha porque o
    // criador saiu.
    if (room.leaderKey === player.playerKey) {
      const next = room.players
        .filter((p) => p.connected && !p.gone)
        .sort((a, b) => a.slot - b.slot)[0];
      if (next) room.leaderKey = next.playerKey;
    }
    if (!room.players.some((p) => p.connected)) {
      room.emptySince = Date.now();
    }
    this.broadcast(room, {
      t: "player_left",
      player: { slot: player.slot, name: player.name },
      players: this.roomView(room).players,
    });
    this.broadcastRoomState(room);
    void this.syncRoomRow(room);
  }

  disconnect(conn: MatchConn): void {
    this.leave(conn, false);
  }

  // ----- input e comandos -----
  handleInput(conn: MatchConn, msg: Record<string, unknown>): void {
    const room = conn.room;
    const player = conn.player;
    if (!room || !player || room.phase !== "playing" || !room.state) return;
    const raw = msg.input as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== "object") return;
    const seq = typeof raw.seq === "number" ? raw.seq : 0;
    if (seq > 0) {
      if (seq <= player.seqs.input) return;
      player.seqs.input = seq;
    }
    const clampAxis = (v: unknown) =>
      typeof v === "number" && Number.isFinite(v)
        ? Math.min(1, Math.max(-1, v))
        : 0;
    player.input = { x: clampAxis(raw.x), y: clampAxis(raw.y), dash: false };
    if (raw.dash === true) player.dashQueued = true;

    const state = room.state;
    const idx = player.idx;
    if (idx < 0) return;
    if (
      typeof raw.activeId === "string" &&
      raw.activeId.length <= 40 &&
      typeof raw.activeSeq === "number" &&
      raw.activeSeq > player.seqs.active
    ) {
      player.seqs.active = raw.activeSeq;
      player.activesQueued.push(raw.activeId);
    }
    if (
      typeof raw.choice === "string" &&
      raw.choice.length <= 40 &&
      typeof raw.choiceSeq === "number" &&
      raw.choiceSeq > player.seqs.choice
    ) {
      player.seqs.choice = raw.choiceSeq;
      applyChoice(state, idx, raw.choice);
    }
    if (
      typeof raw.buyId === "string" &&
      raw.buyId.length <= 40 &&
      typeof raw.buySeq === "number" &&
      raw.buySeq > player.seqs.buy
    ) {
      player.seqs.buy = raw.buySeq;
      buyPassive(state, idx, raw.buyId);
    }
    if (
      typeof raw.sellId === "string" &&
      raw.sellId.length <= 40 &&
      typeof raw.sellSeq === "number" &&
      raw.sellSeq > player.seqs.sell
    ) {
      player.seqs.sell = raw.sellSeq;
      sellPassive(state, idx, raw.sellId);
    }
    if (typeof raw.rerollSeq === "number" && raw.rerollSeq > player.seqs.reroll) {
      player.seqs.reroll = raw.rerollSeq;
      rerollShop(state, idx);
    }
    if (
      typeof raw.choiceRerollSeq === "number" &&
      raw.choiceRerollSeq > player.seqs.choiceReroll
    ) {
      player.seqs.choiceReroll = raw.choiceRerollSeq;
      rerollChoice(state, idx);
    }
    if (
      typeof raw.banId === "string" &&
      raw.banId.length <= 40 &&
      typeof raw.banSeq === "number" &&
      raw.banSeq > player.seqs.ban
    ) {
      player.seqs.ban = raw.banSeq;
      banPower(state, idx, raw.banId);
    }
    if (
      typeof raw.eventId === "string" &&
      raw.eventId.length <= 40 &&
      typeof raw.eventSeq === "number" &&
      raw.eventSeq > player.seqs.event
    ) {
      player.seqs.event = raw.eventSeq;
      if (raw.eventId === "__skip") skipEvent(state, idx);
      else chooseEvent(state, idx, raw.eventId);
    }
    if (
      typeof raw.signalId === "string" &&
      SIGNAL_DEFS.some((d) => d.id === raw.signalId) &&
      typeof raw.signalSeq === "number" &&
      raw.signalSeq > player.seqs.signal
    ) {
      player.seqs.signal = raw.signalSeq;
      // Primeiro sinal pendente vence: dois sinais antes do próximo
      // tick não se sobrescrevem (o anti-spam do núcleo decide o resto).
      if (!player.signalQueued) {
        player.signalQueued = {
          kind: raw.signalId as SignalKind,
          seq: raw.signalSeq,
        };
      }
    }
    if (
      typeof raw.huntKind === "string" &&
      raw.huntKind.length <= 40 &&
      (raw.huntMode === "marcar" || raw.huntMode === "fome" || raw.huntMode === "banir") &&
      typeof raw.huntSeq === "number" &&
      raw.huntSeq > player.seqs.hunt
    ) {
      player.seqs.hunt = raw.huntSeq;
      applyHuntAction(state, idx, raw.huntKind, raw.huntMode);
    }
    if (typeof raw.readySeq === "number" && raw.readySeq > player.seqs.ready) {
      player.seqs.ready = raw.readySeq;
      setReady(state, idx, raw.ready === true);
      this.maybeStartNextWave(room);
    }
  }

  async handleCommand(conn: MatchConn, msg: Record<string, unknown>): Promise<void> {
    const room = conn.room;
    const player = conn.player;
    if (!room || !player) return;
    const cmd = typeof msg.cmd === "string" ? msg.cmd : "";
    if (cmd === "start") {
      // Só o líder começa do lobby; depois do fim, qualquer um pode
      // recomeçar na mesma sala (start vale como restart).
      if (room.phase === "lobby") {
        if (player.playerKey !== room.leaderKey) return;
        const participants = room.players
          .filter((p) => p.connected && !p.gone)
          .sort((a, b) => a.slot - b.slot);
        if (participants.length < 2) return;
        await this.startRun(room, participants);
      } else if (room.phase === "over") {
        await this.restart(room);
      }
    } else if (cmd === "restart") {
      if (room.phase === "over") await this.restart(room);
    } else if (cmd === "endless") {
      if (room.phase === "playing" && room.state?.awaitingChoice) {
        continueEndless(room.state);
        this.broadcastSnapshot(room, true);
      }
    }
  }

  private maybeStartNextWave(room: MatchRoom): void {
    const state = room.state;
    if (!state || room.phase !== "playing" || state.wavePhase !== "shop") return;
    const connected = room.matchPlayers.filter((p) => p.connected && !p.gone);
    if (connected.length === 0) return;
    const allReady = connected.every((p) => state.players[p.idx]?.ready);
    if (allReady) {
      startNextWave(state);
      this.broadcastSnapshot(room, true);
    }
  }

  // ----- partida -----
  private async startRun(room: MatchRoom, participants: MatchPlayer[]): Promise<void> {
    await Promise.all(participants.map((p) => this.refreshProgress(p)));
    room.matchPlayers = participants;
    participants.forEach((p, i) => {
      p.idx = i;
      p.creditedCoins = 0;
      p.walletCreditedCoins = 0;
      p.rewardsSettled = false;
      p.victoryCredited = false;
      p.gone = false;
      p.seqs = freshSeqs(p.seqs.input);
      p.input = { x: 0, y: 0, dash: false };
      p.dashQueued = false;
      p.activesQueued = [];
      p.signalQueued = null;
    });
    room.state = createGame(
      participants.map((p) => p.name),
      {
        difficulty: room.difficulty,
        skins: participants.map((p) => p.skin),
        unlocks: participants.map((p) => p.unlocks),
        accessories: participants.map((p) => p.accessory),
        avoids: participants.map((p) => p.avoid),
        talents: participants.map((p) => p.talents),
        strains: participants.map((p) => p.strain),
        startBonuses: participants.map((p) => ({
          passive: p.fragmentPassiveCharges > 0,
          rerollBan: p.fragmentRerollCharges > 0,
        })),
        modifiers: room.modifiers,
        totalWaves: room.totalWaves,
      },
    );
    for (const p of participants) {
      if (p.fragmentPassiveCharges > 0 || p.fragmentRerollCharges > 0) {
        p.fragmentPassiveCharges = Math.max(0, p.fragmentPassiveCharges - 1);
        p.fragmentRerollCharges = Math.max(0, p.fragmentRerollCharges - 1);
        void this.callAction("consumeFragmentCharges", { clientId: p.clientId }, p);
      }
    }
    room.phase = "playing";
    room.runId += 1;
    for (const p of participants) {
      if (p.conn) this.sendStart(p.conn, room, p);
    }
    this.broadcastRoomState(room);
    this.startTicking(room);
    this.broadcastSnapshot(room, true);
    void this.syncRoomRow(room);
  }

  private async restart(room: MatchRoom): Promise<void> {
    // Credita o que faltava da partida anterior antes de zerar.
    await Promise.all(
      room.matchPlayers.map((p) => this.creditPlayer(room, p, true)),
    );
    // Quem saiu de vez não volta pra nova partida; quem só caiu e
    // ainda está na graça pode voltar no meio dela.
    room.players = room.players.filter((p) => !p.gone || p.connected);
    const participants = room.players
      .filter((p) => p.connected && !p.gone)
      .sort((a, b) => a.slot - b.slot);
    if (participants.length === 0) return;
    if (!participants.some((p) => p.playerKey === room.leaderKey)) {
      room.leaderKey = participants[0]!.playerKey;
    }
    await this.startRun(room, participants);
  }

  private startTicking(room: MatchRoom): void {
    if (room.tickTimer) return;
    room.lastTickAt = Date.now();
    room.accumulatorMs = 0;
    room.tickTimer = setInterval(() => this.tick(room), 1000 / 60);
    room.tickTimer.unref?.();
  }

  private stopTicking(room: MatchRoom): void {
    if (room.tickTimer) clearInterval(room.tickTimer);
    room.tickTimer = null;
  }

  private tick(room: MatchRoom): void {
    const state = room.state;
    if (!state) return;
    const now = Date.now();
    const elapsed = Math.min(250, now - room.lastTickAt);
    room.lastTickAt = now;

    if (room.phase === "over") {
      // Snapshot final de tempos em tempos pra ninguém ficar preso na
      // tela da partida se perdeu o último pacote.
      if (now - room.lastSnapshotAt >= 500) this.broadcastSnapshot(room, true);
      return;
    }
    if (room.phase !== "playing") return;
    // Ninguém conectado: a placa congela até alguém voltar (ou a sala
    // expirar na varredura). Simular sala vazia só mataria todo mundo.
    if (!room.matchPlayers.some((p) => p.connected)) return;

    room.accumulatorMs += elapsed;
    let steps = 0;
    while (room.accumulatorMs >= STEP_MS && steps < 8) {
      room.accumulatorMs -= STEP_MS;
      steps++;
      const inputs: Input[] = state.players.map((_, i) => {
        const p = room.matchPlayers.find((mp) => mp.idx === i);
        if (!p || !p.connected || p.gone) return { x: 0, y: 0, dash: false };
        const input: Input = {
          x: p.input.x,
          y: p.input.y,
          dash: p.dashQueued,
          actives: p.activesQueued,
          ...(p.signalQueued ? { signal: p.signalQueued } : {}),
        };
        p.dashQueued = false;
        p.activesQueued = [];
        p.signalQueued = null;
        return input;
      });
      step(state, inputs, 1 / SIM_HZ);
      this.afterStep(room);
      if (room.phase !== "playing") break;
    }
    if (steps === 8) room.accumulatorMs = 0; // servidor atrasado: não acumula dívida

    // Acumulador (não relógio de parede) pra taxa cravar em 20/s sem
    // deriva do setInterval.
    room.snapshotAccMs += elapsed;
    if (room.snapshotAccMs >= SNAPSHOT_MS) {
      room.snapshotAccMs -= SNAPSHOT_MS;
      if (room.snapshotAccMs > SNAPSHOT_MS) room.snapshotAccMs = 0;
      this.broadcastSnapshot(room);
    }
  }

  private afterStep(room: MatchRoom): void {
    const state = room.state;
    if (!state) return;
    const now = Date.now();
    for (const p of room.matchPlayers) {
      if (p.connected && !p.gone) continue;
      // Ameba de quem caiu/saiu: caída e intocável até voltar.
      const me = state.players[p.idx];
      if (me && !state.over) {
        // Fora da divisão de XP enquanto estiver fora (o level continua
        // acompanhando o grupo pra quando voltar).
        me.away = true;
        me.down = true;
        me.hp = 0;
        me.reviveP = 0;
        me.vx = 0;
        me.vy = 0;
      }
      // Level-up pendente de desconectado (ou de quem saiu de vez) não
      // pode travar a partida em câmera lenta pra sempre: escolhe a
      // primeira opção. Com o level compartilhado todo mundo ganha
      // escolha junto, então isso importa em todo level-up.
      if (
        p.gone ||
        (!p.connected &&
          p.disconnectedAt > 0 &&
          now - p.disconnectedAt > AUTO_CHOICE_MS)
      ) {
        const pending = state.pending.find((c) => c.player === p.idx);
        if (pending?.options[0]) applyChoice(state, p.idx, pending.options[0]);
      }
    }
    if (!state.over && state.players.length > 0 && state.players.every((p) => p.down)) {
      state.over = true;
      state.events.push({ type: "over" });
    }
    if (state.victory && state.totalWaves >= TOTAL_WAVES) {
      for (const p of room.matchPlayers) {
        if (!p.victoryCredited) {
          p.victoryCredited = true;
          void this.callAction(
            "saveVictory",
            { clientId: p.clientId, difficulty: state.difficulty },
            p,
          );
        }
      }
    }
    if (state.over && room.phase === "playing") {
      room.phase = "over";
      this.broadcastSnapshot(room, true);
      this.broadcastRoomState(room);
      if (room.overCreditedRunId !== room.runId) {
        room.overCreditedRunId = room.runId;
        for (const p of room.matchPlayers) {
          void this.creditPlayer(room, p, true);
        }
      }
      void this.syncRoomRow(room);
    }
  }

  private broadcastSnapshot(room: MatchRoom, force = false): void {
    const state = room.state;
    if (!state) return;
    room.lastSnapshotAt = Date.now();
    room.snapshotSeq += 1;
    // Um snapshot só, igualzinho pra todo mundo: ninguém recebe o mundo
    // antes por ser o criador da sala.
    const data = serialize(state);
    room.lastSnapshotData = data;
    const msg = { t: "snapshot", seq: room.snapshotSeq, runId: room.runId, data };
    for (const p of room.players) {
      if (!p.conn) continue;
      // Cano entupido num cliente: pula este snapshot pra ele (o
      // próximo chega fresquinho) sem atrasar os outros.
      if (!force && p.conn.bufferedAmount() > 512_000) continue;
      p.conn.send(msg);
    }
  }

  private sendSnapshotTo(room: MatchRoom, player: MatchPlayer, force = false): void {
    const state = room.state;
    if (!state || !player.conn) return;
    if (!force && player.conn.bufferedAmount() > 512_000) return;
    // Reaproveita o último snapshot transmitido: serializar de novo só
    // pra quem entrou drenaria os eventos que os outros ainda vão ver.
    if (room.lastSnapshotData) {
      player.conn.send({
        t: "snapshot",
        seq: room.snapshotSeq,
        runId: room.runId,
        data: room.lastSnapshotData,
      });
      return;
    }
    room.snapshotSeq += 1;
    const data = serialize(state);
    room.lastSnapshotData = data;
    player.conn.send({
      t: "snapshot",
      seq: room.snapshotSeq,
      runId: room.runId,
      data,
    });
  }

  // ----- recompensas (creditadas no servidor, uma vez por partida) -----
  private async callAction(
    name: keyof MatchActions,
    args: Record<string, unknown>,
    player?: MatchPlayer,
  ): Promise<void> {
    try {
      // Logado: a ação age na conta (ctx.accountKey), não no
      // clientId passageiro do aparelho.
      const ctx = player?.accountKey
        ? { ...this.ctx, accountKey: player.accountKey }
        : this.ctx;
      await this.actions[name].handler(ctx, args);
    } catch (err) {
      console.error(`match: ação ${name} falhou`, err);
    }
  }

  private async creditPlayer(
    room: MatchRoom,
    player: MatchPlayer,
    final: boolean,
  ): Promise<void> {
    const state = room.state;
    if (!state || player.idx < 0) return;
    const me = state.players[player.idx];
    if (!me) return;
    let coins = 0;
    let essence = 0;
    // 💰 Só moedas da loja (por horda vencida) vão pra carteira; as
    // 🪙 da run morrem com a partida.
    const delta = Math.max(0, me.shopCoinsRun - player.creditedCoins);
    if (delta > 0) {
      const cap = shopCoinCapForRun(state.difficulty, state.totalWaves);
      coins = Math.max(0, Math.min(delta, cap - player.walletCreditedCoins));
      player.creditedCoins += delta;
      player.walletCreditedCoins += coins;
      if (coins > 0) {
        await this.callAction(
          "addCoins",
          { clientId: player.clientId, amount: coins },
          player,
        );
      }
    }
    if (final && !player.rewardsSettled) {
      player.rewardsSettled = true;
      if (state.t >= 15) {
        essence = essenceForRun({
          wave: state.wave,
          kills: state.kills,
          bosses: state.bosses,
          victory: state.victory,
          difficulty: state.difficulty,
          talents: me.talents,
          modifiers: state.modifiers,
          totalWaves: state.totalWaves,
        });
        if (STRAINS[me.strain]?.id === "primordial") essence = Math.round(essence * 1.1);
        if (essence > 0 && player.essenceBoostRuns > 0) {
          essence *= 2;
          player.essenceBoostRuns -= 1;
          await this.callAction("consumeEssenceBoost", { clientId: player.clientId }, player);
        }
        const mask = missionMaskForRun(todayKey(), {
          wave: state.wave,
          kills: state.kills,
          bosses: state.bosses,
          level: me.level,
          victory: state.victory,
        });
        if (mask > 0) {
          await this.callAction(
            "claimMissions",
            { clientId: player.clientId, day: todayKey(), doneMask: mask },
            player,
          );
        }
        if (essence > 0) {
          await this.callAction(
            "addEssence",
            {
              clientId: player.clientId,
              amount: Math.min(6_000, essence),
            },
            player,
          );
        }
      }
      if (state.t > 8) {
        await this.callAction(
          "saveRecord",
          {
            clientId: player.clientId,
            name: player.name,
            mode: "coop",
            seconds: Math.floor(state.t),
            kills: state.kills,
            level: me.level,
            bosses: state.bosses,
            difficulty: state.difficulty,
            victory: state.victory,
            wave: state.wave,
            damageByPower: { ...me.dmgByPower },
          },
          player,
        );
      }
    }
    if ((coins > 0 || essence > 0) && player.conn) {
      player.conn.send({ t: "rewards", coins, essence });
    }
  }

  // ----- espelho no banco (lista pública / elenco do lobby) -----
  private async syncRoomRow(room: MatchRoom): Promise<void> {
    try {
      const sorted = [...room.players]
        .filter((p) => !p.gone)
        .sort((a, b) => a.slot - b.slot);
      const leader =
        sorted.find((p) => p.playerKey === room.leaderKey) ?? sorted[0];
      if (!leader) return;
      const guests = sorted.filter((p) => p !== leader).slice(0, 3);
      const guestPatch = (g: MatchPlayer | undefined, fallbackSkin: number) => ({
        key: g?.playerKey ?? null,
        name: g?.name ?? null,
        skin: g?.skin ?? fallbackSkin,
        accessory: g?.accessory ?? null,
        unlocks: g ? JSON.stringify(g.unlocks) : null,
        avoid: g ? JSON.stringify(g.avoid) : null,
        talents: g ? JSON.stringify(g.talents) : null,
        input: null,
      });
      const [a, b, c] = [
        guestPatch(guests[0], 1),
        guestPatch(guests[1], 2),
        guestPatch(guests[2], 3),
      ];
      await this.db()
        .update(schema.rooms)
        .set({
          hostKey: leader.playerKey,
          hostName: leader.name,
          hostSkin: leader.skin,
          hostAccessory: leader.accessory,
          hostTalents: JSON.stringify(leader.talents),
          difficulty: room.difficulty,
          isPublic: room.isPublic ? 1 : 0,
          serverName: room.serverName,
          status:
            room.phase === "lobby"
              ? "waiting"
              : room.phase === "playing"
                ? "playing"
                : "finished",
          snapshot: null,
          guestKey: a.key, guestName: a.name, guestSkin: a.skin,
          guestAccessory: a.accessory, guestUnlocks: a.unlocks,
          guestAvoid: a.avoid, guestTalents: a.talents, guestInput: a.input,
          guest2Key: b.key, guest2Name: b.name, guest2Skin: b.skin,
          guest2Accessory: b.accessory, guest2Unlocks: b.unlocks,
          guest2Avoid: b.avoid, guest2Talents: b.talents, guest2Input: b.input,
          guest3Key: c.key, guest3Name: c.name, guest3Skin: c.skin,
          guest3Accessory: c.accessory, guest3Unlocks: c.unlocks,
          guest3Avoid: c.avoid, guest3Talents: c.talents, guest3Input: c.input,
          updatedAt: new Date(),
        })
        .where(eq(schema.rooms.code, room.code));
    } catch (err) {
      console.error("match: não consegui espelhar a sala no banco", err);
    }
  }

  // ----- varredura: reconexão expirada, sala vazia, heartbeat da lista -----
  private sweep(): void {
    const now = Date.now();
    for (const room of [...this.rooms.values()]) {
      // Reconexão expirada no meio da partida: credita e encerra a
      // participação (a ameba continua caída na placa).
      if (room.phase !== "lobby") {
        for (const p of room.matchPlayers) {
          if (
            !p.connected &&
            !p.gone &&
            p.disconnectedAt > 0 &&
            now - p.disconnectedAt > RECONNECT_GRACE_MS
          ) {
            p.gone = true;
            void this.creditPlayer(room, p, true);
            this.maybeStartNextWave(room);
          }
        }
      } else {
        // Lobby: quem caiu e não voltou sai do elenco.
        const before = room.players.length;
        room.players = room.players.filter(
          (p) =>
            p.connected ||
            p.disconnectedAt === 0 ||
            now - p.disconnectedAt <= RECONNECT_GRACE_MS,
        );
        if (room.players.length !== before) {
          if (!room.players.some((p) => p.playerKey === room.leaderKey)) {
            const next = room.players
              .filter((p) => p.connected)
              .sort((a, b) => a.slot - b.slot)[0];
            if (next) room.leaderKey = next.playerKey;
          }
          this.broadcastRoomState(room);
          void this.syncRoomRow(room);
        }
      }

      const anyConnected = room.players.some((p) => p.connected);
      if (anyConnected) {
        room.emptySince = 0;
        // Heartbeat pra sala pública continuar na lista enquanto espera.
        if (room.phase === "lobby") void this.syncRoomRow(room);
        continue;
      }
      if (room.emptySince === 0) room.emptySince = now;
      if (now - room.emptySince > EMPTY_ROOM_MS) {
        // Todo mundo sumiu: credita quem faltava e fecha a sala.
        for (const p of room.matchPlayers) {
          void this.creditPlayer(room, p, true);
        }
        this.stopTicking(room);
        this.rooms.delete(room.code);
        void this.db()
          .update(schema.rooms)
          .set({ status: "finished", updatedAt: new Date() })
          .where(eq(schema.rooms.code, room.code))
          .catch(() => {});
      }
    }
  }
}

export function createMatchServer(
  ctx: { db: () => AnyDb; accountKey?: string | null; accountUsername?: string | null },
  actions: MatchActions,
): MatchServer {
  return new MatchServer(ctx, actions);
}
