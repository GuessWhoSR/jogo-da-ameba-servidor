// Cliente do servidor autoritativo do coop — versão standalone (Render).
//
// Aqui o jogo e o servidor moram no mesmo endereço, então a conexão
// WebSocket é na mesma origem (/ws). A partida é simulada NO SERVIDOR
// (server/src/match.ts): nenhum celular hospeda nada, o criador da sala
// é só o jogador 1 e todo mundo joga com o mesmo ping. Este cliente só
// manda input (joystick, impulso, habilidades, escolhas, compras,
// pronto) e recebe os snapshots que o servidor manda pra todos ao
// mesmo tempo, a 20/s. Quem chama (App.tsx) cuida de reconectar na
// mesma sala se a conexão cair — o servidor guarda a vaga e a ameba.
//
// Protocolo:
//   cliente -> servidor: create / join / leave / input / cmd / ping
//   servidor -> cliente: hello / room_created / joined / room_state /
//                        player_joined / player_left / start /
//                        snapshot / rewards / pong / error

export interface RelayPlayer {
  slot: number;
  name: string;
  skin: number;
  accessory: string | null;
  connected: boolean;
  leader: boolean;
}

export interface RelayRoomInfo {
  code: string;
  phase: "lobby" | "playing" | "over";
  difficulty: number;
  isPublic: boolean;
  serverName: string | null;
  leaderSlot: number;
  youSlot: number;
  leader: boolean;
  players: RelayPlayer[];
}

export interface StartRosterEntry {
  name: string;
  skin: number;
  accessory: string | null;
  unlocks: string[];
  avoid: string[];
  talents: Record<string, number>;
}

export interface StartInfo {
  code: string;
  runId: number;
  difficulty: number;
  yourIdx: number;
  leader: boolean;
  roster: StartRosterEntry[];
}

export interface RelayHandlers {
  onSnapshot?: (data: string, seq: number, runId: number) => void;
  onStart?: (info: StartInfo) => void;
  onRoomState?: (room: RelayRoomInfo) => void;
  onPlayerJoined?: (player: { slot: number; name: string }) => void;
  onPlayerLeft?: (player: { slot: number; name: string }) => void;
  onRewards?: (coins: number, essence: number) => void;
  onPing?: (ms: number) => void;
  onClose?: (intentional: boolean) => void;
}

export class RelayError extends Error {
  readonly code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.name = "RelayError";
    this.code = code;
  }
}

export function relayErrorText(code: string): string {
  switch (code) {
    case "room_full":
      return "Essa sala já está cheia: 4 amebas é o limite da placa!";
    case "room_not_found":
      return "Sala não encontrada. Confere o código ou pede pra criarem outra.";
    case "code_in_use":
      return "Esse código já está em uso em outra sala. Tenta criar de novo.";
    default:
      return "Não consegui falar com o servidor da sala agora.";
  }
}

export interface CreateRoomOpts {
  clientId: string;
  name: string;
  skin: number;
  accessory: string | null;
  difficulty: number;
  isPublic: boolean;
  serverName: string;
  strain?: number;
  modifiers?: string[];
  totalWaves?: number;
}

export interface JoinRoomOpts {
  clientId: string;
  name: string;
  skin: number;
  accessory: string | null;
  strain?: number;
}

interface Pending {
  resolve: (info: RelayRoomInfo) => void;
  reject: (err: Error) => void;
  timer: number;
}

interface RoomViewWire {
  code: string;
  phase: "lobby" | "playing" | "over";
  difficulty: number;
  isPublic: boolean;
  serverName: string | null;
  leaderSlot: number;
  players: RelayPlayer[];
}

export class RelayClient {
  id = 0;
  code = "";
  private ws: WebSocket;
  private handlers: RelayHandlers;
  private pending: Pending | null = null;
  private intentionalClose = false;
  private opened = false;

  private constructor(ws: WebSocket, handlers: RelayHandlers) {
    this.ws = ws;
    this.handlers = handlers;
    ws.addEventListener("message", (ev) => this.onMessage(ev));
    ws.addEventListener("close", () => {
      this.opened = false;
      this.failPending(new RelayError("closed"));
      this.handlers.onClose?.(this.intentionalClose);
    });
    ws.addEventListener("error", () => {
      this.failPending(new RelayError("connect_failed"));
    });
  }

  static connect(
    handlers: RelayHandlers,
    timeoutMs = 30_000,
  ): Promise<RelayClient> {
    return new Promise((resolve, reject) => {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      const client = new RelayClient(ws, handlers);
      const timer = window.setTimeout(() => {
        client.intentionalClose = true;
        try {
          ws.close();
        } catch {
          /* já fechou */
        }
        reject(new RelayError("connect_timeout"));
      }, timeoutMs);
      ws.addEventListener(
        "open",
        () => {
          window.clearTimeout(timer);
          client.opened = true;
          resolve(client);
        },
        { once: true },
      );
      ws.addEventListener(
        "error",
        () => {
          window.clearTimeout(timer);
          reject(new RelayError("connect_failed"));
        },
        { once: true },
      );
    });
  }

  get isOpen(): boolean {
    return this.opened && this.ws.readyState === WebSocket.OPEN;
  }

  get bufferedAmount(): number {
    return this.ws.bufferedAmount;
  }

  private send(obj: unknown): boolean {
    if (!this.isOpen) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  private failPending(err: Error) {
    if (!this.pending) return;
    window.clearTimeout(this.pending.timer);
    const pending = this.pending;
    this.pending = null;
    pending.reject(err);
  }

  private requestRoom(obj: unknown): Promise<RelayRoomInfo> {
    if (!this.isOpen) return Promise.reject(new RelayError("closed"));
    if (this.pending) return Promise.reject(new RelayError("busy"));
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending = null;
        reject(new RelayError("timeout"));
      }, 15_000);
      this.pending = { resolve, reject, timer };
      if (!this.send(obj)) this.failPending(new RelayError("closed"));
    });
  }

  createRoom(opts: CreateRoomOpts): Promise<RelayRoomInfo> {
    return this.requestRoom({ t: "create", ...opts });
  }

  joinRoom(code: string, opts: JoinRoomOpts): Promise<RelayRoomInfo> {
    return this.requestRoom({ t: "join", code, ...opts });
  }

  sendInput(input: unknown): boolean {
    return this.send({ t: "input", input });
  }

  sendCmd(cmd: "start" | "restart" | "endless"): boolean {
    return this.send({ t: "cmd", cmd });
  }

  ping() {
    this.send({ t: "ping", ts: Date.now() });
  }

  leaveAndClose() {
    this.intentionalClose = true;
    this.code = "";
    this.failPending(new RelayError("closed"));
    if (this.isOpen) this.send({ t: "leave" });
    try {
      this.ws.close();
    } catch {
      /* já fechou */
    }
    this.opened = false;
  }

  private toRoomInfo(
    room: RoomViewWire,
    youSlot: number,
    leader: boolean,
  ): RelayRoomInfo {
    return { ...room, youSlot, leader };
  }

  private onMessage(ev: MessageEvent) {
    let msg: {
      t?: string;
      id?: number;
      code?: string;
      you?: { slot: number; leader: boolean };
      room?: RoomViewWire;
      player?: { slot: number; name: string };
      runId?: number;
      difficulty?: number;
      yourIdx?: number;
      leader?: boolean;
      roster?: StartRosterEntry[];
      seq?: number;
      data?: string;
      coins?: number;
      essence?: number;
      ts?: number;
      error?: string;
    };
    try {
      msg = JSON.parse(String(ev.data)) as typeof msg;
    } catch {
      return;
    }
    switch (msg.t) {
      case "hello":
        if (typeof msg.id === "number") this.id = msg.id;
        break;
      case "room_created":
      case "joined": {
        this.code = msg.code ?? msg.room?.code ?? "";
        if (this.pending && msg.room && msg.you) {
          window.clearTimeout(this.pending.timer);
          const pending = this.pending;
          this.pending = null;
          pending.resolve(
            this.toRoomInfo(msg.room, msg.you.slot, msg.you.leader),
          );
        }
        break;
      }
      case "room_state":
        if (msg.room) {
          // youSlot/leader são resolvidos por quem chama a partir do
          // elenco (leaderSlot) e da própria vaga conhecida.
          this.handlers.onRoomState?.(this.toRoomInfo(msg.room, -1, false));
        }
        break;
      case "player_joined":
        if (msg.player) this.handlers.onPlayerJoined?.(msg.player);
        break;
      case "player_left":
        if (msg.player) this.handlers.onPlayerLeft?.(msg.player);
        break;
      case "start":
        if (
          typeof msg.runId === "number" &&
          typeof msg.yourIdx === "number" &&
          Array.isArray(msg.roster)
        ) {
          this.handlers.onStart?.({
            code: msg.code ?? this.code,
            runId: msg.runId,
            difficulty: msg.difficulty ?? 0,
            yourIdx: msg.yourIdx,
            leader: msg.leader === true,
            roster: msg.roster,
          });
        }
        break;
      case "snapshot":
        if (typeof msg.data === "string" && typeof msg.seq === "number") {
          this.handlers.onSnapshot?.(msg.data, msg.seq, msg.runId ?? 0);
        }
        break;
      case "rewards":
        this.handlers.onRewards?.(msg.coins ?? 0, msg.essence ?? 0);
        break;
      case "pong":
        if (typeof msg.ts === "number") {
          this.handlers.onPing?.(Math.max(0, Date.now() - msg.ts));
        }
        break;
      case "error":
        this.failPending(new RelayError(msg.error ?? "server_error"));
        break;
      default:
        break;
    }
  }
}
