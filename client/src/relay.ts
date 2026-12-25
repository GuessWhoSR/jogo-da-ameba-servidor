// Transporte rápido do coop — versão standalone (Render).
//
// Aqui o jogo e o servidor relay moram no mesmo endereço, então a
// conexão WebSocket é na mesma origem (/ws): sem endereço externo, sem
// trava. Protocolo igual ao do servidor relay original:
//   cliente -> servidor: create / join / leave / relay / ping
//   servidor -> cliente: hello / room_created / joined / player_joined /
//                        player_left / room_closed / relay / pong / error
// O anfitrião simula a partida; o servidor só repassa: snapshots do
// anfitrião pros convidados (~20/s) e inputs dos convidados pro
// anfitrião (~30/s). Quem chama (App.tsx) cuida de reconectar e de
// cair pro transporte de reserva (polling nas ações) se algo falhar.

export interface RelayPlayer {
  id: number;
  name: string;
  host: boolean;
}

export interface RelayRoomInfo {
  code: string;
  you: RelayPlayer;
  players: RelayPlayer[];
}

export interface RelayHandlers {
  onRelay?: (from: number, data: unknown) => void;
  onPlayerJoined?: (player: RelayPlayer, players: RelayPlayer[]) => void;
  onPlayerLeft?: (player: RelayPlayer, players: RelayPlayer[]) => void;
  onRoomClosed?: (code: string, reason: string) => void;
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
      return "Sala não encontrada. Confere o código ou pede pro anfitrião criar outra.";
    case "code_in_use":
      return "Esse código já está em uso em outra sala. Tenta criar de novo.";
    default:
      return "Não consegui falar com o servidor da sala agora.";
  }
}

interface Pending {
  resolve: (info: RelayRoomInfo) => void;
  reject: (err: Error) => void;
  timer: number;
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

  createRoom(name: string, code?: string): Promise<RelayRoomInfo> {
    return this.requestRoom({ t: "create", name, ...(code ? { code } : {}) });
  }

  joinRoom(code: string, name: string): Promise<RelayRoomInfo> {
    return this.requestRoom({ t: "join", code, name });
  }

  sendRelay(data: unknown): boolean {
    return this.send({ t: "relay", data });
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

  private onMessage(ev: MessageEvent) {
    let msg: {
      t?: string;
      id?: number;
      code?: string;
      you?: RelayPlayer;
      players?: RelayPlayer[];
      player?: RelayPlayer;
      from?: number;
      data?: unknown;
      ts?: number;
      error?: string;
      reason?: string;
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
        this.code = msg.code ?? "";
        if (msg.you) this.id = msg.you.id;
        if (this.pending && msg.you && msg.players) {
          window.clearTimeout(this.pending.timer);
          const pending = this.pending;
          this.pending = null;
          pending.resolve({
            code: this.code,
            you: msg.you,
            players: msg.players,
          });
        }
        break;
      }
      case "player_joined":
        if (msg.player && msg.players) {
          this.handlers.onPlayerJoined?.(msg.player, msg.players);
        }
        break;
      case "player_left":
        if (msg.player && msg.players) {
          this.handlers.onPlayerLeft?.(msg.player, msg.players);
        }
        break;
      case "room_closed":
        this.code = "";
        this.handlers.onRoomClosed?.(msg.code ?? "", msg.reason ?? "host_left");
        break;
      case "relay":
        if (typeof msg.from === "number") {
          this.handlers.onRelay?.(msg.from, msg.data);
        }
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
