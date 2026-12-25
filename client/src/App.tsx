import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  ACCESSORIES,
  ACTIVES,
  ACTIVE_BY_ID,
  BOSSES,
  DIFFICULTIES,
  LOCKED_BY,
  MAPS,
  MAP_POOLS,
  MUTATIONS,
  MUTATION_BY_ID,
  PASSIVES,
  PASSIVE_BY_ID,
  POWER_RARITIES,
  RARITIES,
  SKINS,
  SYNERGIES,
  TOTAL_WAVES,
  isBossWave, passivePrice, passiveSellValue, rerollPrice, rerollShop,
  potionPrice, powerRarityDef,
  skinUnlocked,
  unlockedPowerIds,
  activeSynergies,
  applyChoice,
  buyPassive,
  sellPassive,
  continueEndless,
  createGame,
  deserialize,
  essenceForArena,
  essenceForRun,
  formatTime,
  predictGuestPlayer,
  remainingInWave,
  serialize,
  setReady,
  startNextWave,
  statsFor,
  step,
  totalTalentPoints,
  type GameEvent,
  type GameState,
  type GuestPrediction,
  type Input,
  type PowerRarity,
  type Rarity
} from "./game";
import { drawScene } from "./render";
import {
  RelayClient,
  RelayError,
  relayErrorText,
  type RelayHandlers,
} from "./relay";
import { AmebaPreview } from "./previews";
import { Compendium } from "./Compendium";
import { Talents } from "./Talents";
import { RarityBadge, rarityCardProps } from "./rarity";
import {
  arenaRanking,
  blendArena,
  createArena,
  deserializeArena,
  drawArena,
  predictArenaPlayer,
  serializeArena,
  stepArena,
  syncRoster,
  type ArenaState,
} from "./arena";

// Versão standalone (Render): limites dos campos iguais aos esquemas do
// servidor, e a faixa de safe-area vira só um respiro no topo (aqui quem
// manda no viewport é o próprio jogo).
const FIELDS = {
  createRoom: { name: { maxLength: 24 }, serverName: { maxLength: 32 } },
  joinRoom: { code: { maxLength: 8 } },
  loginWithCode: { code: { maxLength: 40 } },
  claimProgress: { code: { maxLength: 4000 } },
};
function SafeAreaTopScrim({ backgroundColor }: { backgroundColor?: string }) {
  return (
    <div
      aria-hidden="true"
      style={{
        height: "env(safe-area-inset-top, 0px)",
        background: backgroundColor ?? "transparent",
      }}
    />
  );
}

type Screen = "menu" | "lobby" | "game" | "arena";
type MenuTab =
  | "jogar" | "multi" | "talentos" | "skins" | "loja"
  | "compendio" | "ranking" | "progresso" | "ajuda";

const MENU_TABS: { id: MenuTab; icon: string; label: string; color: string }[] = [
  { id: "jogar", icon: "🎮", label: "Jogar", color: "#2ee6a8" },
  { id: "multi", icon: "👥", label: "Multijogador", color: "#38c8ff" },
  { id: "talentos", icon: "🌳", label: "Talentos", color: "#c792ff" },
  { id: "skins", icon: "🎨", label: "Skins", color: "#ff8ad8" },
  { id: "loja", icon: "🛍️", label: "Loja", color: "#ffc24d" },
  { id: "compendio", icon: "📖", label: "Compêndio", color: "#ffe9a8" },
  { id: "ranking", icon: "🏆", label: "Ranking", color: "#38c8ff" },
  { id: "progresso", icon: "📱", label: "Progresso", color: "#2ee6a8" },
  { id: "ajuda", icon: "❓", label: "Ajuda", color: "#e6fff5" },
];
type Mode = "solo" | "host" | "guest" | "arena";

// Transporte do coop: "slow" é o polling pelo banco do Space, o
// caminho que funciona no link público. "relay"/"waking"/
// "reconnecting" são resquícios da conexão rápida externa, desligada
// porque ela bloqueava a sincronização do link (ver relay.ts).
type NetTransport = "idle" | "waking" | "relay" | "slow" | "reconnecting";

interface GuestWireInput {
  x: number;
  y: number;
  dash: boolean;
  slot?: number;
  seq?: number;
  transport?: string;
  choice?: string;
  choiceSeq?: number;
  activeId?: string;
  activeSeq?: number;
  buyId?: string;
  buySeq?: number;
  sellId?: string;
  sellSeq?: number;
  rerollSeq?: number;
  ready?: boolean;
  readySeq?: number;
}

// Session identity only: nothing is stored in the browser, so the public
// link can be published. The server recognizes the owner and Muse
// connections by their verified viewer. Anyone else signs in with their
// fixed access code (clientId becomes "acct:<code>") and the progress
// saved under that code in this copy of the game loads automatically.
// Versão standalone (Render): fora da plataforma pode salvar no
// navegador, então a identidade da sessão e a conta (código fixo) ficam
// guardadas aqui — fechar e reabrir a página volta pra mesma conta, e o
// progresso também tem uma cópia local (ver api.ts) caso o servidor
// reinicie e perca o arquivo de dados.
const ACCOUNT_KEY = "ameba-conta";
const SESSION_KEY = "ameba-sessao";
function getClientId(): string {
  try {
    const account = window.localStorage.getItem(ACCOUNT_KEY);
    if (account) return `acct:${account}`;
    let session = window.localStorage.getItem(SESSION_KEY);
    if (!session) {
      session =
        globalThis.crypto?.randomUUID?.() ??
        Math.random().toString(36).slice(2) + Date.now().toString(36);
      window.localStorage.setItem(SESSION_KEY, session);
    }
    return session;
  } catch {
    return (
      globalThis.crypto?.randomUUID?.() ??
      Math.random().toString(36).slice(2) + Date.now().toString(36)
    );
  }
}

// ---------- tiny procedural sound ----------
class SoundKit {
  ctx: AudioContext | null = null;
  muted = false;
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }
  tone(freq: number, dur: number, type: OscillatorType, gain: number, slide = 0) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  }
  play(ev: GameEvent, mine: number) {
    this.ensure();
    switch (ev.type) {
      case "pickup": if (ev.player === mine) this.tone(880 + Math.random() * 320, 0.09, "sine", 0.05, 260); break;
      case "kill": this.tone(220, 0.12, "triangle", 0.05, -130); break;
      case "hurt": if (ev.player === mine) this.tone(140, 0.18, "sawtooth", 0.07, -70); break;
      case "levelup": if (ev.player === mine) { this.tone(523, 0.16, "sine", 0.09); setTimeout(() => this.tone(784, 0.22, "sine", 0.09), 110); } break;
      case "choice": if (ev.player === mine) this.tone(659, 0.2, "triangle", 0.1, 220); break;
      case "combo": this.tone(440, 0.3, "triangle", 0.1, 440); break;
      case "boss": this.tone(82, 0.8, "sawtooth", 0.12, -30); break;
      case "bosskill": this.tone(392, 0.5, "triangle", 0.12, 392); break;
      case "dash": if (ev.player === mine) this.tone(500, 0.14, "sine", 0.05, 500); break;
      case "zap": this.tone(1400, 0.06, "square", 0.02, -900); break;
      case "spit": this.tone(700, 0.08, "sine", 0.025, -380); break;
      case "down": this.tone(330, 0.5, "triangle", 0.1, -220); break;
      case "revive": this.tone(587, 0.35, "sine", 0.1, 293); break;
      case "over": this.tone(196, 1.1, "triangle", 0.12, -110); break;
      case "heal": if (ev.player === mine) { this.tone(659, 0.18, "sine", 0.09, 220); setTimeout(() => this.tone(988, 0.24, "sine", 0.09), 100); } break;
      case "slime": if (ev.player === mine) this.tone(320, 0.22, "sine", 0.08, -180); break;
      case "wave": this.tone(180, 0.35, "sawtooth", 0.1, 320); break;
      case "shield": if (ev.player === mine) this.tone(880, 0.25, "triangle", 0.08, 330); break;
      case "sting": this.tone(1100, 0.07, "square", 0.03, -600); break;
      case "dodge": if (ev.player === mine) this.tone(990, 0.1, "sine", 0.05, 440); break;
      case "unlock": if (ev.player === mine) { this.tone(523, 0.16, "triangle", 0.1); setTimeout(() => this.tone(784, 0.2, "triangle", 0.1), 120); setTimeout(() => this.tone(1046, 0.3, "triangle", 0.1), 240); } break;
      case "victory": { this.tone(523, 0.25, "triangle", 0.12); setTimeout(() => this.tone(659, 0.25, "triangle", 0.12), 180); setTimeout(() => this.tone(784, 0.3, "triangle", 0.12), 360); setTimeout(() => this.tone(1046, 0.55, "triangle", 0.13), 540); } break;
      case "boom": this.tone(90, 0.4, "sawtooth", 0.11, -45); break;
      case "fuse": this.tone(1320, 0.09, "square", 0.05); setTimeout(() => this.tone(1560, 0.09, "square", 0.05), 110); break;
      case "freeze": this.tone(1560, 0.3, "sine", 0.06, -700); break;
      case "teleport": if (ev.player === mine) this.tone(400, 0.22, "sine", 0.08, 900); break;
      case "vortex": this.tone(300, 0.45, "sine", 0.09, -180); break;
      case "summon": if (ev.player === mine) { this.tone(659, 0.14, "triangle", 0.08); setTimeout(() => this.tone(880, 0.18, "triangle", 0.08), 90); } break;
      case "punch": this.tone(160, 0.1, "triangle", 0.06, -70); break;
      case "gust": this.tone(500, 0.3, "sine", 0.05, -260); break;
      case "horde": this.tone(196, 0.5, "sawtooth", 0.1, 98); break;
      case "wavestart": { this.tone(262, 0.22, "triangle", 0.1); setTimeout(() => this.tone(392, 0.28, "triangle", 0.1), 140); } break;
      case "waveclear": { this.tone(587, 0.18, "triangle", 0.1); setTimeout(() => this.tone(880, 0.3, "triangle", 0.1), 130); } break;
      case "maxed": if (ev.player === mine) { this.tone(784, 0.18, "triangle", 0.1); setTimeout(() => this.tone(1046, 0.22, "triangle", 0.1), 110); setTimeout(() => this.tone(1318, 0.34, "triangle", 0.11), 220); } break;
    }
  }
}

interface HudStats {
  dmgMul: number;
  speed: number;
  armor: number;
  crit: number;
  critMul: number;
  regen: number;
  lifesteal: number;
  magnet: number;
  xpMul: number;
  rangeMul: number;
  dodge: number;
  dashCdMax: number;
}

interface HudPartner {
  name: string;
  hp: number;
  maxHp: number;
  level: number;
  down: boolean;
  ready: boolean;
}

interface Hud {
  hp: number;
  maxHp: number;
  xp: number;
  xpNext: number;
  level: number;
  t: number;
  kills: number;
  bosses: number;
  bossHp: number | null;
  bossMax: number;
  bossName: string;
  wave: number;
  wavePhase: "fighting" | "shop" | "choice";
  waveLeft: number;
  waveBudget: number;
  awaitingChoice: boolean;
  dashReady: number;
  down: boolean;
  muts: Record<string, number>;
  actives: Record<string, number>;
  activeCds: Record<string, number>;
  passives: Record<string, number>;
  shopOffers: string[];
  shopRerolls: number;
  readyMine: boolean;
  difficulty: number;
  map: number;
  coins: number;
  victory: boolean;
  skin: number;
  partners: HudPartner[];
  pendingMine: string[] | null;
  pendingPartner: boolean;
  over: boolean;
  stats: HudStats;
}

const EMPTY_HUD: Hud = {
  hp: 110, maxHp: 110, xp: 0, xpNext: 5, level: 1, t: 0, kills: 0, bosses: 0,
  bossHp: null, bossMax: 1, bossName: "", wave: 1, wavePhase: "fighting",
  waveLeft: 0, waveBudget: 0, awaitingChoice: false, dashReady: 1,
  down: false, muts: {}, actives: {}, activeCds: {}, passives: {},
  shopOffers: [], shopRerolls: 0,
  readyMine: false, difficulty: 0, map: 0, coins: 0, victory: false, skin: 0,
  partners: [], pendingMine: null, pendingPartner: false, over: false,
  stats: {
    dmgMul: 1, speed: 218, armor: 0, crit: 0.04, critMul: 2, regen: 0, lifesteal: 0,
    magnet: 118, xpMul: 1, rangeMul: 1, dodge: 0, dashCdMax: 2.3,
  },
};

interface RosterPlayer {
  name: string;
  skin: number;
  accessory: string | null;
  unlocks: string[];
  avoid: string[];
  talents: Record<string, number>;
}

interface Toast { id: number; title: string; body?: string; color: string }

interface ArenaHudRow { id: string; name: string; score: number; bot: boolean; level: number }
interface ArenaHud {
  hp: number; maxHp: number; score: number; level: number;
  rank: number; total: number; realCount: number;
  kills: number; deaths: number; eaten: number;
  respawnT: number; muts: Record<string, number>;
  ranking: ArenaHudRow[];
  feed: { text: string; color: string }[];
}
const EMPTY_ARENA_HUD: ArenaHud = {
  hp: 110, maxHp: 110, score: 14, level: 1, rank: 30, total: 30, realCount: 1,
  kills: 0, deaths: 0, eaten: 0, respawnT: 0, muts: {}, ranking: [], feed: [],
};

// ---------- pause: status + build ----------
// The in-game screen stays clean: powers/passives live here, one icon
// each, tap an icon to inspect it. Guests open the same panel (their
// game keeps running on the host, so it says so).
interface BuildEntry {
  key: string;
  id: string;
  kind: "poder" | "ativa" | "passiva";
  kindLabel: string;
  icon: string;
  name: string;
  tagline: string;
  desc: string;
  color: string;
  rarity: PowerRarity;
  lvl: number;
  max: number;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const bonusPct = (mul: number) => `${mul >= 1 ? "+" : ""}${Math.round((mul - 1) * 100)}%`;
const num1 = (v: number) => v.toFixed(1).replace(".", ",");

function BuildPanel({
  hud,
  synergies,
  guest,
  onClose,
  onLeave,
  onSellPassive,
}: {
  hud: Hud;
  synergies: ReturnType<typeof activeSynergies>;
  guest: boolean;
  onClose: () => void;
  onLeave: () => void;
  onSellPassive: (id: string) => void;
}) {
  const powers: BuildEntry[] = [
    ...MUTATIONS.filter((d) => (hud.muts[d.id] ?? 0) > 0).map((d) => {
      const lvl = hud.muts[d.id] ?? 0;
      return {
        key: `mut-${d.id}`, id: d.id, kind: "poder" as const, kindLabel: "🧬 Poder", icon: d.icon, name: d.name,
        tagline: d.tagline, desc: d.desc(lvl), color: d.color,
        rarity: d.rarity, lvl, max: d.max,
      };
    }),
    ...ACTIVES.filter((d) => (hud.actives[d.id] ?? 0) > 0).map((d) => {
      const lvl = hud.actives[d.id] ?? 0;
      return {
        key: `act-${d.id}`, id: d.id, kind: "ativa" as const, kindLabel: "⚡ Habilidade ativa", icon: d.icon,
        name: d.name, tagline: d.tagline,
        desc: `${d.desc(lvl)} Recarrega em ${num1(d.cooldown(lvl))}s.`,
        color: d.color, rarity: d.rarity, lvl, max: d.max,
      };
    }),
  ];
  const passives: BuildEntry[] = PASSIVES.filter(
    (d) => (hud.passives[d.id] ?? 0) > 0,
  ).map((d) => {
    const lvl = hud.passives[d.id] ?? 0;
    return {
      key: `pas-${d.id}`, id: d.id, kind: "passiva" as const, kindLabel: "🛍️ Passiva", icon: d.icon, name: d.name,
      tagline: "Passiva da lojinha entre hordas",
      desc: lvl > 1 ? `${d.desc} (×${lvl} acumulado)` : d.desc,
      color: d.color, rarity: d.rarity, lvl, max: d.max,
    };
  });
  const [selectedKey, setSelectedKey] = useState<string | null>(
    () => powers[0]?.key ?? passives[0]?.key ?? null,
  );
  const selected =
    [...powers, ...passives].find((e) => e.key === selectedKey) ?? null;
  const [sellConfirmKey, setSellConfirmKey] = useState<string | null>(null);
  const st = hud.stats;
  const tiles: { icon: string; label: string; value: string }[] = [
    { icon: "❤️", label: "Vida", value: `${hud.hp}/${hud.maxHp}` },
    { icon: "⚔️", label: "Dano", value: bonusPct(st.dmgMul) },
    { icon: "🏃", label: "Velocidade", value: bonusPct(st.speed / 218) },
    { icon: "🛡️", label: "Armadura", value: `${st.armor}` },
    { icon: "🎯", label: "Crítico", value: `${pct(st.crit)} · ×${num1(st.critMul)}` },
    { icon: "🍃", label: "Esquiva", value: pct(st.dodge) },
    { icon: "🌿", label: "Regen", value: `${num1(st.regen)}/s` },
    { icon: "🩸", label: "Roubo de vida", value: `${(st.lifesteal * 100).toFixed(2).replace(".", ",")}%` },
    { icon: "🧲", label: "Ímã de DNA", value: bonusPct(st.magnet / 118) },
    { icon: "🧬", label: "DNA ganho", value: bonusPct(st.xpMul) },
    { icon: "🔭", label: "Alcance", value: bonusPct(st.rangeMul) },
    { icon: "💨", label: "Impulso", value: `${num1(st.dashCdMax)}s` },
    { icon: "🪙", label: "Moedas", value: `${hud.coins}` },
  ];

  const iconGrid = (entries: BuildEntry[], empty: string) =>
    entries.length === 0 ? (
      <p className="mt-2 rounded-2xl bg-black/30 px-4 py-3 text-sm font-bold text-white/60">
        {empty}
      </p>
    ) : (
      <div className="mt-2 grid grid-cols-5 gap-2 sm:grid-cols-6">
        {entries.map((e) => {
          const isSel = e.key === selectedKey;
          return (
            <button
              key={e.key}
              type="button"
              onClick={() => { setSelectedKey(e.key); setSellConfirmKey(null); }}
              aria-label={`${e.name}, ${e.kindLabel}, nível ${e.lvl} de ${e.max}: ${e.desc}`}
              aria-pressed={isSel}
              className={`flex flex-col items-center rounded-2xl border-2 bg-black/35 px-1 py-2 transition active:scale-95 ${
                isSel ? "ring-2 ring-white" : ""
              }`}
              style={{
                borderColor: e.color,
                background: isSel ? `${e.color}30` : undefined,
              }}
            >
              <span className="text-[26px] leading-none" aria-hidden="true">{e.icon}</span>
              <span className="mt-1.5 flex gap-0.5" aria-hidden="true">
                {Array.from({ length: e.max }, (_, i) => (
                  <span
                    key={i}
                    className="h-1.5 w-2 rounded-full"
                    style={{ background: i < e.lvl ? e.color : "rgba(255,255,255,0.18)" }}
                  />
                ))}
              </span>
              <span className="mt-1 text-[10px] leading-none font-black" style={{ color: e.color }}>
                {e.lvl >= e.max ? "MAX" : `Nv ${e.lvl}`}
              </span>
            </button>
          );
        })}
      </div>
    );

  return (
    <div
      className="absolute inset-0 z-40 overflow-y-auto bg-[#02090e]/90 backdrop-blur-sm"
      role="dialog"
      aria-label={guest ? "Sua build" : "Jogo pausado: status e build"}
    >
      <div className="mx-auto w-full max-w-lg px-4 pt-safe pb-safe">
        <div className="flex items-center gap-3 pt-4">
          <AmebaPreview muts={hud.muts} colorIdx={hud.skin} size={62} />
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-black">{guest ? "Sua build" : "Pausado"}</h2>
            <p className="text-sm font-bold text-white/70">
              Nv {hud.level} · 🌊 Horda {hud.wave}
              {hud.wave > TOTAL_WAVES ? " ∞" : `/${TOTAL_WAVES}`} ·{" "}
              {formatTime(hud.t)} · {hud.kills} absorvidos
            </p>
            <p className="text-[13px] font-bold text-[#8fc7b8]">
              {guest
                ? "⚠ O jogo continua rodando pros outros enquanto você olha."
                : "Respira. Sua build inteira tá aqui embaixo."}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-3 w-full rounded-full bg-[#2ee6a8] px-8 py-2.5 text-base font-black text-[#03251b] transition active:scale-95"
        >
          {guest ? "Voltar pro jogo" : "Continuar nadando"}
        </button>

        <h3 className="mt-4 text-base font-black text-[#2ee6a8]">📊 Seus status</h3>
        <ul className="mt-1.5 grid grid-cols-2 gap-x-4 rounded-2xl bg-black/35 px-3 py-1.5" aria-label="Seus status">
          {tiles.map((t) => (
            <li key={t.label} className="flex items-center gap-1.5 border-b border-white/5 py-1 text-[13px] last:border-b-0">
              <span className="text-[13px] leading-none" aria-hidden="true">{t.icon}</span>
              <span className="min-w-0 flex-1 truncate font-bold text-white/60">{t.label}</span>
              <span className="font-black tabular-nums">{t.value}</span>
            </li>
          ))}
        </ul>

        <h3 className="mt-4 text-base font-black text-[#ffc24d]">
          🧬 Poderes ({powers.length})
        </h3>
        {iconGrid(powers, "Nenhum poder ainda — absorve DNA dourado e sobe de nível!")}

        <h3 className="mt-4 text-base font-black text-[#38c8ff]">
          🛍️ Passivas ({passives.length})
        </h3>
        {iconGrid(passives, "Nenhuma passiva ainda — termina uma horda e passa na lojinha!")}

        {selected ? (
          <section
            aria-label={`Detalhe de ${selected.name}`}
            className="rise-in mt-4 rounded-[1.6rem] border-2 bg-black/40 p-4"
            style={{ borderColor: selected.color }}
          >
            <div className="flex items-start gap-3">
              <span className="text-5xl leading-none" aria-hidden="true">{selected.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <RarityBadge rarity={selected.rarity} small />
                  <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-black tracking-widest text-white/85 uppercase">
                    {selected.kindLabel}
                  </span>
                  <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-black tracking-widest text-white/85 uppercase">
                    Nv {selected.lvl}/{selected.max}
                    {selected.lvl >= selected.max ? " · MAX 👑" : ""}
                  </span>
                </div>
                <h4 className="mt-1.5 text-xl leading-tight font-black" style={{ color: selected.color }}>
                  {selected.name}
                </h4>
                <p className="text-sm font-bold text-white/60">{selected.tagline}</p>
                <p className="mt-1.5 text-[15px] leading-snug">{selected.desc}</p>
                {selected.kind === "passiva" && (() => {
                  const def = PASSIVE_BY_ID.get(selected.id);
                  const refund = def ? passiveSellValue(def, selected.lvl, hud.wave) : 0;
                  const confirming = sellConfirmKey === selected.key;
                  return (
                    <div className="mt-3">
                      <button
                        type="button"
                        aria-label={
                          confirming
                            ? `Confirmar venda de 1 nível de ${selected.name} por ${refund} moedas`
                            : `Vender 1 nível de ${selected.name} por ${refund} moedas`
                        }
                        onClick={() => {
                          if (!confirming) {
                            setSellConfirmKey(selected.key);
                            return;
                          }
                          setSellConfirmKey(null);
                          onSellPassive(selected.id);
                        }}
                        className={`w-full rounded-full px-4 py-2.5 font-black transition active:scale-95 ${
                          confirming
                            ? "bg-[#ff5c5c] text-white"
                            : "border-2 border-[#ffc24d] bg-[#ffc24d]/15 text-[#ffc24d]"
                        }`}
                      >
                        {confirming
                          ? `Confirmar? Vender 1 nível por 🪙 ${refund}`
                          : `Vender 1 nível · +🪙 ${refund}`}
                      </button>
                      <p className="mt-1.5 text-[12px] font-bold text-white/55">
                        Mexeu na build: vendeu, as moedas voltam pra lojinha da próxima horda (ou pra carteira no fim da partida).
                      </p>
                    </div>
                  );
                })()}
              </div>
            </div>
          </section>
        ) : (
          <p className="mt-4 text-center text-sm font-bold text-white/55">
            Toque num ícone pra ver o que ele faz.
          </p>
        )}

        <h3 className="mt-6 text-lg font-black text-[#ffc24d]">
          ★ Combos ativos ({synergies.length})
        </h3>
        {synergies.length === 0 ? (
          <p className="mt-2 rounded-2xl bg-black/30 px-4 py-3 text-sm font-bold text-white/60">
            Nenhum combo ainda — combina poderes que se conversam (espinhos + toxina, flagelo + garra…) pra acender um ★.
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {synergies.map((syn) => (
              <li key={syn.id} className="rounded-2xl border border-[#ffc24d]/50 bg-[#ffc24d]/10 px-4 py-2.5">
                <span className="font-black text-[#ffc24d]">★ {syn.name}</span>
                <span className="block text-sm font-bold text-white/80">{syn.desc}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-7 flex flex-col gap-2.5 pb-6">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-full bg-[#2ee6a8] px-8 py-3.5 text-lg font-black text-[#03251b] transition active:scale-95"
          >
            {guest ? "Voltar pro jogo" : "Continuar nadando"}
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="w-full rounded-full border border-white/30 px-8 py-3 font-bold transition active:scale-95"
          >
            Sair para o menu
          </button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [clientId, setClientId] = useState(getClientId);
  const [name, setName] = useState("");
  const [screen, setScreen] = useState<Screen>("menu");
  const [mode, setMode] = useState<Mode>("solo");
  const [roomCode, setRoomCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [hostName, setHostName] = useState("");
  const [lobbyError, setLobbyError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showOver, setShowOver] = useState(false);
  const [joyVis, setJoyVis] = useState<{ ox: number; oy: number; dx: number; dy: number } | null>(null);
  const [menuStage, setMenuStage] = useState(0);
  const [menuTab, setMenuTab] = useState<MenuTab>("jogar");
  const [difficulty, setDifficulty] = useState(0);
  const [skin, setSkin] = useState(0);
  const [roomDifficulty, setRoomDifficulty] = useState(0);
  const [roster, setRoster] = useState<RosterPlayer[]>([]);
  const [mySlot, setMySlot] = useState(0);
  const [shopMinimized, setShopMinimized] = useState(false);
  const [roomCodeCopied, setRoomCodeCopied] = useState(false);
  // Multijogador: hosting a public server (listed for anyone) vs a
  // private room (join code only), plus the server's display name.
  const [hostPublic, setHostPublic] = useState(true);
  const [serverName, setServerName] = useState("");
  const [roomIsPublic, setRoomIsPublic] = useState(false);
  const [roomServerName, setRoomServerName] = useState<string | null>(null);
  const [netTransport, setNetTransport] = useState<NetTransport>("idle");
  const [netPing, setNetPing] = useState<number | null>(null);
  const [netMessage, setNetMessage] = useState("");
  const [copiedServerCode, setCopiedServerCode] = useState("");
  const [claimCode, setClaimCode] = useState("");
  const [claimMsg, setClaimMsg] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [loginMsg, setLoginMsg] = useState("");
  const [codeCopied, setCodeCopied] = useState(false);
  const [accessCopied, setAccessCopied] = useState(false);
  const saveCodeRef = useRef<HTMLDivElement>(null);
  const [showVictory, setShowVictory] = useState(false);
  const [shopFilter, setShopFilter] = useState<Rarity | "todos">("todos");
  const [shopMsg, setShopMsg] = useState("");
  const [rankSort, setRankSort] = useState<"wave" | "seconds" | "kills" | "level" | "bosses">("wave");
  const [rankMode, setRankMode] = useState<"all" | "solo" | "coop">("all");
  const [arenaHud, setArenaHud] = useState<ArenaHud>(EMPTY_ARENA_HUD);
  const [showCompendium, setShowCompendium] = useState(false);
  const [showTalents, setShowTalents] = useState(false);
  const [talentMsg, setTalentMsg] = useState("");

  const soundRef = useRef(new SoundKit());
  const stateRef = useRef<GameState | null>(null);
  const targetRef = useRef<GameState | null>(null);
  const inputRef = useRef<Input>({ x: 0, y: 0, dash: false });
  const guestInputsRef = useRef<Input[]>([
    { x: 0, y: 0, dash: false },
    { x: 0, y: 0, dash: false },
    { x: 0, y: 0, dash: false },
  ]);
  const choiceRef = useRef<{ id: string; seq: number }>({ id: "", seq: 0 });
  const appliedChoiceSeq = useRef([0, 0, 0]);
  const activeQueueRef = useRef<string[]>([]);
  const activeSeqRef = useRef<{ id: string; seq: number }>({ id: "", seq: 0 });
  const appliedActiveSeq = useRef([0, 0, 0]);
  const buySeqRef = useRef<{ id: string; seq: number }>({ id: "", seq: 0 });
  const sellSeqRef = useRef<{ id: string; seq: number }>({ id: "", seq: 0 });
  const appliedBuySeq = useRef([0, 0, 0]);
  const appliedSellSeq = useRef([0, 0, 0]);
  const rerollSeqRef = useRef(0);
  const appliedRerollSeq = useRef([0, 0, 0]);
  const readySeqRef = useRef<{ ready: boolean; seq: number }>({ ready: false, seq: 0 });
  const appliedReadySeq = useRef([0, 0, 0]);
  const victorySavedRef = useRef(false);
  const coinsCreditedRef = useRef(false);
  const keysRef = useRef<Set<string>>(new Set());
  const joyRef = useRef<{ id: number; ox: number; oy: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const eventsSeenRef = useRef(0);
  const overSavedRef = useRef(false);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const roomRef = useRef(roomCode);
  roomRef.current = roomCode;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const rosterRef = useRef(roster);
  rosterRef.current = roster;
  const mySlotRef = useRef(mySlot);
  mySlotRef.current = mySlot;
  const roomDifficultyRef = useRef(roomDifficulty);
  roomDifficultyRef.current = roomDifficulty;
  const netTransportRef = useRef(netTransport);
  netTransportRef.current = netTransport;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const myIdxRef = useRef(0);
  const arenaRef = useRef<ArenaState | null>(null);
  const arenaTargetRef = useRef<ArenaState | null>(null);
  const arenaHostRef = useRef(false);
  const arenaMyIdRef = useRef("");
  const arenaInputsRef = useRef<Record<string, Input>>({});
  // Guest netcode: measured round-trip (EMA, ms), when the last fresh
  // snapshot landed and how old it already was, plus the local
  // prediction state for our own ameba. Together they let the guest
  // render "now" instead of chasing the host's past.
  const netRttRef = useRef(160);
  const snapshotAtRef = useRef(0);
  const snapshotAgeRef = useRef(0.15);
  const lastSnapshotRef = useRef<string | null>(null);
  const predRef = useRef<GuestPrediction>({ dashT: 0, dashCd: 0, dashLatched: false });
  const arenaSnapshotAtRef = useRef(0);
  const arenaAgeRef = useRef(0.15);
  const lastArenaSnapshotRef = useRef<string | null>(null);
  // Guest copies of fast-moving snapshot lists (projectiles, allies,
  // meteors) that keep moving locally between snapshots.
  const guestFxRef = useRef<{
    projsSrc: GameState["projs"] | null;
    alliesSrc: GameState["allies"] | null;
    meteorsSrc: GameState["meteors"] | null;
  }>({ projsSrc: null, alliesSrc: null, meteorsSrc: null });
  const arenaJoinedAtRef = useRef(0);
  const arenaCoinsCreditedRef = useRef(false);
  // Conexão rápida (desligada, ver relay.ts): sequências pra descartar
  // pacote velho e buffer de snapshot grande fatiado em pedaços.
  const relayRef = useRef<RelayClient | null>(null);
  const relayEventRef = useRef<RelayHandlers>({});
  const leavingRef = useRef(false);
  const reconnectingRef = useRef(false);
  const hostRunRef = useRef(0);
  const guestRunRef = useRef(0);
  const snapshotSeqRef = useRef(0);
  const appliedSnapshotSeqRef = useRef(0);
  const snapshotChunksRef = useRef(
    new Map<number, { parts: number; chunks: Map<number, string> }>(),
  );
  const lastRelaySnapshotAtRef = useRef(0);
  const guestInputSeqRef = useRef(0);
  const appliedGuestInputSeqRef = useRef([0, 0, 0]);
  const slowGuestAtRef = useRef(0);
  // Powers picked in recent runs rest in the next ones, so builds stop
  // repeating (gosma + chifre every run was getting old). Saved with the
  // progress on the server, like every other preference.
  const lastPicksRef = useRef<string[]>([]);
  const prefsHydratedRef = useRef(false);
  const prefsDirtyRef = useRef<Set<string>>(new Set());

  const myIdx = mode === "guest" ? mySlot : 0;
  myIdxRef.current = myIdx;
  const myName = name.trim() || "Ameba";

  const records = useQuery({
    queryKey: ["records", rankSort, rankMode, clientId],
    queryFn: () => api.listRecords({ limit: 10, sort: rankSort, mode: rankMode, clientId }),
    enabled: screen === "menu",
  });

  const progress = useQuery({
    queryKey: ["progress", clientId],
    queryFn: () => api.getProgress({ clientId }),
  });

  // Public server list: refreshed while the Multijogador tab is open so
  // new hosts pop in (and stale ones drop out) without a manual reload.
  const servers = useQuery({
    queryKey: ["servers", clientId],
    queryFn: () => api.listServers({ clientId }),
    enabled: screen === "menu" && menuTab === "multi",
    refetchInterval: 4000,
  });
  const cleared = progress.data?.cleared ?? 0;
  const bossesTotal = progress.data?.bossesTotal ?? 0;
  const myUnlocked = progress.data?.unlocked ?? unlockedPowerIds(0);
  const coins = progress.data?.coins ?? 0;
  const essence = progress.data?.essence ?? 0;
  const myTalents = progress.data?.talents ?? {};
  const myTalentPoints = totalTalentPoints(myTalents);
  const ownedAccessories = progress.data?.owned ?? [];
  const equippedAccessory = progress.data?.equipped ?? null;
  const maxDifficulty = Math.min(DIFFICULTIES.length - 1, cleared);
  const selDifficulty = Math.min(difficulty, maxDifficulty);
  const selSkinDef = SKINS[skin] ?? SKINS[0]!;
  const selSkin = skinUnlocked(selSkinDef, cleared, bossesTotal) ? skin : 0;

  const saveVictory = useMutation({
    mutationFn: (args: Parameters<typeof api.saveVictory>[0]) => api.saveVictory(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      queryClient.invalidateQueries({ queryKey: ["records"] });
    },
    onError: () => {},
  });

  const saveRecord = useMutation({
    mutationFn: (args: Parameters<typeof api.saveRecord>[0]) => api.saveRecord(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["records"] }),
    onError: () => {},
  });

  const addCoins = useMutation({
    mutationFn: (args: Parameters<typeof api.addCoins>[0]) => api.addCoins(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["progress"] }),
    onError: () => {},
  });

  const addEssence = useMutation({
    mutationFn: (args: Parameters<typeof api.addEssence>[0]) => api.addEssence(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["progress"] }),
    onError: () => {},
  });

  const buyTalent = useMutation({
    mutationFn: (args: Parameters<typeof api.buyTalent>[0]) => api.buyTalent(args),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      setTalentMsg(res.ok ? "Talento comprado! Vale pra sempre, em toda partida. 🌳" : (res.error ?? ""));
    },
    onError: () => setTalentMsg("Não consegui comprar agora. Tenta de novo."),
  });

  const resetTalents = useMutation({
    mutationFn: (args: Parameters<typeof api.resetTalents>[0]) => api.resetTalents(args),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      setTalentMsg(`Árvore resetada: ✨ ${res.refunded} de essência de volta pra você montar outra build.`);
    },
    onError: () => setTalentMsg("Não consegui resetar agora. Tenta de novo."),
  });

  const buyAccessory = useMutation({
    mutationFn: (args: Parameters<typeof api.buyAccessory>[0]) => api.buyAccessory(args),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      setShopMsg(res.ok ? "Comprado e equipado! 🎉" : (res.error ?? ""));
    },
    onError: () => setShopMsg("Não consegui comprar agora. Tenta de novo."),
  });

  const equipAccessory = useMutation({
    mutationFn: (args: Parameters<typeof api.equipAccessory>[0]) => api.equipAccessory(args),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      if (!res.ok) setShopMsg(res.error ?? "");
    },
    onError: () => setShopMsg("Não consegui equipar agora. Tenta de novo."),
  });

  // Switching accounts (sign-in or sync): the session now points at the
  // account's fixed code, and its saved preferences hydrate the menu.
  const switchAccount = useCallback((accountCode: string) => {
    try {
      window.localStorage.setItem(ACCOUNT_KEY, accountCode);
    } catch {
      /* navegador sem armazenamento: segue só nesta sessão */
    }
    prefsHydratedRef.current = false;
    prefsDirtyRef.current.clear();
    setClientId(`acct:${accountCode}`);
    queryClient.invalidateQueries({ queryKey: ["progress"] });
    queryClient.invalidateQueries({ queryKey: ["records"] });
  }, [queryClient]);

  const loginWithCode = useMutation({
    mutationFn: (args: Parameters<typeof api.loginWithCode>[0]) => api.loginWithCode(args),
    onSuccess: (res) => {
      if (res.ok && res.accountCode) {
        switchAccount(res.accountCode);
        setLoginCode("");
        setLoginMsg(
          res.created
            ? `Conta criada aqui com seu código ${res.accountCode} ✅ Ele continua o mesmo. Se seu progresso está em outro lugar (no Muse ou em outro endereço do jogo), sincroniza com o código comprido aqui embaixo pra trazer ele pra cá. Depois, entrar com o código curtinho carrega o progresso salvo aqui — e se você avançar no outro lugar, é só sincronizar de novo pra trazer o que ganhou lá.`
            : `Você entrou! 🎉 Progresso carregado: ${res.coins} moedas e ${res.cleared} dificuldade(s) fechada(s). Daqui pra frente tudo que você ganhar fica salvo nessa conta automaticamente.`,
        );
      } else {
        setLoginMsg(res.error ?? "");
      }
    },
    onError: () => setLoginMsg("Não consegui entrar agora. Tenta de novo."),
  });

  const claimProgress = useMutation({
    mutationFn: (args: Parameters<typeof api.claimProgress>[0]) => api.claimProgress(args),
    onSuccess: (res) => {
      if (res.ok && res.accountCode) switchAccount(res.accountCode);
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      queryClient.invalidateQueries({ queryKey: ["records"] });
      setClaimMsg(
        res.ok
          ? `Sincronizado! 🎉 Sua conta aqui agora tem ${res.coins} moedas e ${res.cleared} dificuldade(s) fechada(s) — juntou o melhor dos dois lados e nada foi apagado. Seu código fixo continua o mesmo pra entrar aqui; se avançar no outro lugar depois, sincroniza de novo pra trazer o que ganhou lá.`
          : (res.error ?? ""),
      );
      if (res.ok) setClaimCode("");
    },
    onError: () => setClaimMsg("Não consegui sincronizar agora. Tenta de novo."),
  });

  const savePreferences = useMutation({
    mutationFn: (args: Parameters<typeof api.savePreferences>[0]) =>
      api.savePreferences(args),
  });

  const persistPreferences = useCallback(
    (patch: Omit<Parameters<typeof api.savePreferences>[0], "clientId">) => {
      savePreferences.mutate({ clientId, ...patch });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clientId],
  );

  const rememberPick = useCallback(
    (id: string) => {
      const picks = [id, ...lastPicksRef.current.filter((x) => x !== id)].slice(0, 16);
      lastPicksRef.current = picks;
      prefsDirtyRef.current.add("lastPicks");
      persistPreferences({ pickedPowerId: id });
    },
    [persistPreferences],
  );

  // Preferences saved with the progress hydrate the menu once they load
  // (and again after claiming progress by code), without overwriting
  // anything the player already changed on this screen.
  useEffect(() => {
    const prefs = progress.data?.preferences;
    if (!prefs || prefsHydratedRef.current) return;
    prefsHydratedRef.current = true;
    const dirty = prefsDirtyRef.current;
    if (!dirty.has("name") && prefs.name) setName(prefs.name);
    if (!dirty.has("muted")) {
      setMuted(prefs.muted);
      soundRef.current.muted = prefs.muted;
    }
    if (!dirty.has("difficulty")) {
      setDifficulty(Math.min(DIFFICULTIES.length - 1, Math.max(0, prefs.difficulty)));
    }
    if (!dirty.has("skin")) {
      setSkin(Math.min(SKINS.length - 1, Math.max(0, prefs.skin)));
    }
    if (!dirty.has("lastPicks")) {
      lastPicksRef.current = prefs.lastPicks;
    }
  }, [progress.data]);

  // Coins and essence earned in the current run land in the wallet
  // exactly once, however the run ends: death, quitting to the menu or
  // restarting. Essence is the permanent talent XP.
  const creditRunCoins = useCallback(() => {
    if (coinsCreditedRef.current) return;
    const state = stateRef.current;
    const me = state?.players[myIdxRef.current];
    if (!state || !me) return;
    coinsCreditedRef.current = true;
    if (me.coinsRun > 0) addCoins.mutate({ clientId, amount: me.coinsRun });
    if (state.t >= 15) {
      const gained = essenceForRun({
        wave: state.wave,
        kills: state.kills,
        bosses: state.bosses,
        victory: state.victory,
        difficulty: state.difficulty,
        talents: me.talents,
      });
      if (gained > 0) addEssence.mutate({ clientId, amount: gained });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  // The run's record is saved once, when it truly ends (death, leaving
  // or restarting) — so an endless run records the final wave reached,
  // not just wave 20.
  const saveFinalRecord = useCallback(() => {
    if (overSavedRef.current) return;
    const state = stateRef.current;
    if (!state || state.t <= 8) return;
    const me = state.players[myIdxRef.current];
    if (!me) return;
    overSavedRef.current = true;
    saveRecord.mutate({
      clientId,
      name: myName,
      mode: modeRef.current === "solo" ? "solo" : "coop",
      seconds: Math.floor(state.t),
      kills: state.kills,
      level: me.level,
      bosses: state.bosses,
      difficulty: state.difficulty,
      victory: state.victory,
      wave: state.wave,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, myName]);

  // Menu hero evolves through stages.
  useEffect(() => {
    if (screen !== "menu") return;
    const id = setInterval(() => setMenuStage((s) => (s + 1) % 5), 2600);
    return () => clearInterval(id);
  }, [screen]);

  const pushToast = useCallback((title: string, body: string | undefined, color: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, title, body, color }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  const handleEvents = useCallback(
    (events: GameEvent[]) => {
      for (const ev of events) {
        soundRef.current.play(ev, myIdx);
        if (ev.type === "combo" && ev.text) {
          const [title, ...rest] = ev.text.split(" — ");
          pushToast(`COMBO: ${title}`, rest.join(" — "), "#ffc24d");
        } else if (ev.type === "boss" && ev.text) {
          pushToast("⚠ CHEFÃO", ev.text, "#ff4d8d");
        } else if (ev.type === "bosskill" && ev.text) {
          pushToast("Chefão absorvido!", "Vocês recuperaram vida.", "#ffc24d");
        } else if (ev.type === "down" && ev.text) {
          pushToast(ev.text, modeRef.current === "solo" ? undefined : "Fique perto para reviver!", "#ff5c5c");
        } else if (ev.type === "unlock" && ev.text) {
          pushToast("⚡ Nova habilidade ativa!", ev.text, "#ffc24d");
        } else if (ev.type === "map" && ev.text) {
          pushToast("🗺️ Mapa da partida", ev.text, "#38c8ff");
        } else if (ev.type === "victory" && ev.text) {
          pushToast("🏆 VITÓRIA!", ev.text, "#ffc24d");
        } else if (ev.type === "revive" && ev.text) {
          pushToast(ev.text, undefined, "#2ee6a8");
        } else if (ev.type === "horde" && ev.text) {
          pushToast("🌊 HORDA!", ev.text, "#ff8a5c");
        } else if (ev.type === "wavestart" && ev.text) {
          const [title, ...rest] = ev.text.split(" — ");
          pushToast(`🌊 ${title?.toUpperCase()}`, rest.join(" — "), "#38c8ff");
        } else if (ev.type === "waveclear" && ev.text) {
          pushToast("✅ HORDA VENCIDA!", ev.text, "#2ee6a8");
        } else if (ev.type === "maxed" && ev.text && ev.player === myIdx) {
          pushToast("✨ NÍVEL MÁXIMO!", ev.text, "#ffc24d");
        }
        if (ev.type === "choice" && ev.player === myIdx && ev.powerId) {
          rememberPick(ev.powerId);
        }
      }
    },
    [myIdx, pushToast, rememberPick],
  );

  const startGame = useCallback(
    (
      names: string[],
      opts: {
        difficulty?: number;
        skins?: number[];
        unlocks?: string[][];
        accessories?: (string | null)[];
        avoids?: string[][];
        talents?: Record<string, number>[];
      } = {},
    ) => {
      stateRef.current = createGame(names, opts);
      targetRef.current = createGame(names, { ...opts, map: stateRef.current.map });
      eventsSeenRef.current = 0;
      overSavedRef.current = false;
      victorySavedRef.current = false;
      coinsCreditedRef.current = false;
      appliedChoiceSeq.current = [0, 0, 0];
      appliedActiveSeq.current = [0, 0, 0];
      appliedBuySeq.current = [0, 0, 0];
      appliedRerollSeq.current = [0, 0, 0];
      appliedReadySeq.current = [0, 0, 0];
      activeQueueRef.current = [];
      activeSeqRef.current = { id: "", seq: 0 };
      choiceRef.current = { id: "", seq: 0 };
      buySeqRef.current = { id: "", seq: 0 };
      rerollSeqRef.current = 0;
      readySeqRef.current = { ready: false, seq: 0 };
      predRef.current = { dashT: 0, dashCd: 0, dashLatched: false };
      snapshotAtRef.current = 0;
      lastSnapshotRef.current = null;
      guestFxRef.current = { projsSrc: null, alliesSrc: null, meteorsSrc: null };
      inputRef.current = { x: 0, y: 0, dash: false };
      guestInputsRef.current = [
        { x: 0, y: 0, dash: false },
        { x: 0, y: 0, dash: false },
        { x: 0, y: 0, dash: false },
      ];
      setHud(EMPTY_HUD);
      setShowOver(false);
      setShowVictory(false);
      setShopMinimized(false);
      setPaused(false);
      setScreen("game");
    },
    [],
  );

  // ---------- transporte do coop ----------
  // Inputs dos convidados e snapshots do anfitrião viajam pelo banco
  // do Space (polling a ~15/s), com predição/extrapolação no
  // convidado. A conexão rápida externa está desligada: ela bloqueava
  // a sincronização do link público (ver relay.ts).
  const effectiveRoster = useCallback((): RosterPlayer[] => {
    const rosterNow = rosterRef.current;
    if (rosterNow.length >= 2) {
      return rosterNow.map((pl, i) =>
        i === 0
          ? {
              ...pl,
              name: myName,
              skin: selSkin,
              accessory: equippedAccessory,
              unlocks: myUnlocked,
              avoid: lastPicksRef.current,
              talents: myTalents,
            }
          : pl,
      );
    }
    const state = stateRef.current;
    if (state && state.players.length >= 2) {
      return state.players.map((pl) => ({
        name: pl.name,
        skin: pl.skin,
        accessory: pl.accessory,
        unlocks: [],
        avoid: [],
        talents: pl.talents,
      }));
    }
    return rosterNow;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myName, selSkin, equippedAccessory, myUnlocked, myTalents]);

  const broadcastStart = useCallback(() => {
    const client = relayRef.current;
    if (!client?.isOpen || modeRef.current !== "host") return;
    if (hostRunRef.current < 1) hostRunRef.current = 1;
    client.sendRelay({
      kind: "start",
      runId: hostRunRef.current,
      difficulty: stateRef.current?.difficulty ?? roomDifficultyRef.current,
      roster: effectiveRoster(),
    });
  }, [effectiveRoster]);

  const sendRelaySnapshot = useCallback((): boolean => {
    const client = relayRef.current;
    const state = stateRef.current;
    if (!client?.isOpen || !state || modeRef.current !== "host") return false;
    // Cano entupido: pula este snapshot sem drenar os eventos; o
    // próximo sai fresquinho com tudo junto.
    if (client.bufferedAmount > 512_000) return false;
    const snapshot = serialize(state);
    eventsSeenRef.current = 0;
    snapshotSeqRef.current = Math.max(snapshotSeqRef.current + 1, Date.now());
    const seq = snapshotSeqRef.current;
    const CHUNK = 24_000;
    const parts = Math.max(1, Math.ceil(snapshot.length / CHUNK));
    for (let part = 0; part < parts; part++) {
      const ok = client.sendRelay({
        kind: "snapshot",
        seq,
        part,
        parts,
        data: snapshot.slice(part * CHUNK, (part + 1) * CHUNK),
      });
      if (!ok) return false;
    }
    return true;
  }, []);

  const applyGuestWireInput = useCallback((slot: number, gi: GuestWireInput) => {
    const state = stateRef.current;
    if (!state || slot < 0 || slot > 2) return;
    if (typeof gi.seq === "number") {
      if (gi.seq <= (appliedGuestInputSeqRef.current[slot] ?? 0)) return;
      appliedGuestInputSeqRef.current[slot] = gi.seq;
    }
    if (gi.transport === "slow") slowGuestAtRef.current = Date.now();
    const playerIdx = slot + 1;
    guestInputsRef.current[slot] = {
      x: gi.x || 0,
      y: gi.y || 0,
      dash: Boolean(gi.dash),
      actives: [],
    };
    if (gi.activeId && gi.activeSeq && gi.activeSeq > (appliedActiveSeq.current[slot] ?? 0)) {
      appliedActiveSeq.current[slot] = gi.activeSeq;
      const giRef = guestInputsRef.current[slot];
      if (giRef) giRef.actives = [gi.activeId];
    }
    if (gi.choice && gi.choiceSeq && gi.choiceSeq > (appliedChoiceSeq.current[slot] ?? 0)) {
      appliedChoiceSeq.current[slot] = gi.choiceSeq;
      applyChoice(state, playerIdx, gi.choice);
    }
    if (gi.buyId && gi.buySeq && gi.buySeq > (appliedBuySeq.current[slot] ?? 0)) {
      appliedBuySeq.current[slot] = gi.buySeq;
      buyPassive(state, playerIdx, gi.buyId);
    }
    if (gi.sellId && gi.sellSeq && gi.sellSeq > (appliedSellSeq.current[slot] ?? 0)) {
      appliedSellSeq.current[slot] = gi.sellSeq;
      sellPassive(state, playerIdx, gi.sellId);
    }
    if (gi.rerollSeq && gi.rerollSeq > (appliedRerollSeq.current[slot] ?? 0)) {
      appliedRerollSeq.current[slot] = gi.rerollSeq;
      rerollShop(state, playerIdx);
    }
    if (gi.readySeq && gi.readySeq > (appliedReadySeq.current[slot] ?? 0)) {
      appliedReadySeq.current[slot] = gi.readySeq;
      setReady(state, playerIdx, Boolean(gi.ready));
    }
  }, []);

  const applyGuestSnapshot = useCallback(
    (snapshot: string) => {
      if (modeRef.current !== "guest") return;
      if (screenRef.current === "lobby") {
        const rosterNow = rosterRef.current;
        if (rosterNow.length < 2) return;
        startGame(
          rosterNow.map((pl) => pl.name),
          {
            difficulty: roomDifficultyRef.current,
            skins: rosterNow.map((pl) => pl.skin),
            unlocks: rosterNow.map((pl) => pl.unlocks),
            accessories: rosterNow.map((pl) => pl.accessory),
            avoids: rosterNow.map((pl) => pl.avoid),
            talents: rosterNow.map((pl) => pl.talents),
          },
        );
      }
      if (!targetRef.current || snapshot === lastSnapshotRef.current) return;
      lastSnapshotRef.current = snapshot;
      snapshotAtRef.current = performance.now();
      snapshotAgeRef.current = Math.min(
        0.45,
        Math.max(0.03, netRttRef.current / 2000 + 0.03),
      );
      const wasOver = stateRef.current?.over ?? false;
      const events = deserialize(snapshot, targetRef.current);
      if (events.length > 0) handleEvents(events);
      // Anfitrião recomeçou: reseta a tela pra nova partida.
      if (wasOver && !targetRef.current.over) {
        saveFinalRecord();
        creditRunCoins();
        const names = targetRef.current.players.map((p) => p.name);
        stateRef.current = createGame(names, {
          difficulty: targetRef.current.difficulty,
          skins: targetRef.current.players.map((p) => p.skin),
          accessories: targetRef.current.players.map((p) => p.accessory),
          talents: targetRef.current.players.map((p) => p.talents),
          map: targetRef.current.map,
        });
        overSavedRef.current = false;
        victorySavedRef.current = false;
        coinsCreditedRef.current = false;
        predRef.current = { dashT: 0, dashCd: 0, dashLatched: false };
        guestFxRef.current = { projsSrc: null, alliesSrc: null, meteorsSrc: null };
        setShowOver(false);
        setShowVictory(false);
        setShopMinimized(false);
      }
    },
    [startGame, handleEvents, saveFinalRecord, creditRunCoins],
  );

  const buildGuestWireInput = useCallback(
    (captureDash: boolean, transport: string): GuestWireInput => {
      const dash = captureDash ? inputRef.current.dash : false;
      if (captureDash) inputRef.current.dash = false;
      if (captureDash) {
        guestInputSeqRef.current = Math.max(
          guestInputSeqRef.current + 1,
          Date.now(),
        );
      }
      return {
        x: inputRef.current.x,
        y: inputRef.current.y,
        dash,
        slot: mySlotRef.current,
        seq: guestInputSeqRef.current || undefined,
        transport,
        choice: choiceRef.current.id || undefined,
        choiceSeq: choiceRef.current.seq || undefined,
        activeId: activeSeqRef.current.id || undefined,
        activeSeq: activeSeqRef.current.seq || undefined,
        buyId: buySeqRef.current.id || undefined,
        buySeq: buySeqRef.current.seq || undefined,
        sellId: sellSeqRef.current.id || undefined,
        sellSeq: sellSeqRef.current.seq || undefined,
        rerollSeq: rerollSeqRef.current || undefined,
        ready: readySeqRef.current.ready,
        readySeq: readySeqRef.current.seq || undefined,
      };
    },
    [],
  );

  const makeRelayHandlers = useCallback(
    (holder: { client: RelayClient | null }): RelayHandlers => ({
      onPing: (ms) => {
        netRttRef.current = netRttRef.current * 0.6 + ms * 0.4;
        setNetPing((prev) => Math.round(prev === null ? ms : prev * 0.6 + ms * 0.4));
      },
      onRelay: (from, data) => relayEventRef.current.onRelay?.(from, data),
      onPlayerJoined: (player, players) =>
        relayEventRef.current.onPlayerJoined?.(player, players),
      onPlayerLeft: (player, players) =>
        relayEventRef.current.onPlayerLeft?.(player, players),
      onRoomClosed: (code, reason) =>
        relayEventRef.current.onRoomClosed?.(code, reason),
      onClose: (intentional) => {
        if (intentional || leavingRef.current) return;
        if (relayRef.current !== holder.client) return;
        relayEventRef.current.onClose?.(false);
      },
    }),
    [],
  );

  const connectRelayClient = useCallback(
    async (opts: { wakeMs: number; wsMs: number; quiet?: boolean }) => {
      // Sem conexão rápida nesta versão (ver relay.ts): a tentativa
      // falha na hora e o chamador segue pelo banco do Space.
      const holder: { client: RelayClient | null } = { client: null };
      const client = await RelayClient.connect(
        makeRelayHandlers(holder),
        opts.wsMs,
      );
      holder.client = client;
      client.ping();
      return client;
    },
    [makeRelayHandlers],
  );

  const attemptRelayReconnect = useCallback(async () => {
    if (reconnectingRef.current || leavingRef.current) return;
    const code = roomRef.current;
    const modeNow = modeRef.current;
    if (!code || (modeNow !== "host" && modeNow !== "guest")) return;
    if (screenRef.current !== "lobby" && screenRef.current !== "game") return;
    reconnectingRef.current = true;
    setNetTransport("reconnecting");
    setNetMessage(
      "🔄 A conexão da sala caiu — tentando voltar pra mesma sala.",
    );
    const delays = [400, 1000, 2000, 3500, 5000, 7000, 9000, 12000];
    try {
      for (const delay of delays) {
        await new Promise((resolve) => window.setTimeout(resolve, delay));
        if (leavingRef.current || roomRef.current !== code) return;
        try {
          let client = relayRef.current;
          if (!client?.isOpen) {
            client = await connectRelayClient({
              wakeMs: 8_000,
              wsMs: 8_000,
              quiet: true,
            });
          }
          if (modeNow === "host") {
            await client.createRoom(myName, code);
          } else {
            await client.joinRoom(code, myName);
          }
          relayRef.current = client;
          setNetTransport("relay");
          setNetMessage("⚡ Reconectado na sala!");
          client.ping();
          if (modeNow === "guest") {
            client.sendRelay({
              kind: "hello",
              slot: mySlotRef.current,
              name: myName,
            });
          } else if (screenRef.current === "game") {
            broadcastStart();
            sendRelaySnapshot();
          }
          pushToast("⚡ Conexão de volta", "Reconectado na mesma sala.", "#2ee6a8");
          return;
        } catch {
          // Sala ainda não recriada pelo anfitrião, código ainda em
          // limpeza, rede piscando: espera e tenta de novo.
        }
      }
      if (!leavingRef.current && roomRef.current === code) {
        relayRef.current = null;
        setNetTransport("slow");
        setNetPing(null);
        setNetMessage(
          "👥 Seguindo na sala pelo caminho normal. O jogo continua.",
        );
        pushToast(
          "👥 Coop online",
          "A partida segue pelo caminho normal.",
          "#ffc24d",
        );
      }
    } finally {
      reconnectingRef.current = false;
    }
  }, [connectRelayClient, myName, broadcastStart, sendRelaySnapshot, pushToast]);

  // Handlers do relay com as closures mais recentes (a conexão vive
  // entre renders; quem trata cada mensagem é sempre a versão atual).
  relayEventRef.current = {
    onRelay: (_from, data) => {
      const msg = data as {
        kind?: string;
        slot?: number;
        input?: GuestWireInput;
        runId?: number;
        difficulty?: number;
        roster?: RosterPlayer[];
        seq?: number;
        part?: number;
        parts?: number;
        data?: string;
      } | null;
      if (!msg || typeof msg.kind !== "string") return;
      if (modeRef.current === "host") {
        if (msg.kind === "input" && msg.input) {
          const slot =
            typeof msg.input.slot === "number" ? msg.input.slot - 1 : -1;
          applyGuestWireInput(slot, msg.input);
        } else if (msg.kind === "hello" && screenRef.current === "game") {
          broadcastStart();
          sendRelaySnapshot();
        }
        return;
      }
      if (modeRef.current !== "guest") return;
      if (msg.kind === "start" && Array.isArray(msg.roster) && msg.roster.length >= 2) {
        const runId = typeof msg.runId === "number" ? msg.runId : 0;
        if (runId > 0 && runId === guestRunRef.current && screenRef.current === "game") {
          return;
        }
        if (stateRef.current?.over) {
          saveFinalRecord();
          creditRunCoins();
        }
        guestRunRef.current = runId;
        setRoster(msg.roster);
        if (typeof msg.difficulty === "number") setRoomDifficulty(msg.difficulty);
        startGame(
          msg.roster.map((pl) => pl.name),
          {
            difficulty: msg.difficulty ?? roomDifficultyRef.current,
            skins: msg.roster.map((pl) => pl.skin),
            unlocks: msg.roster.map((pl) => pl.unlocks),
            accessories: msg.roster.map((pl) => pl.accessory),
            avoids: msg.roster.map((pl) => pl.avoid),
            talents: msg.roster.map((pl) => pl.talents),
          },
        );
      } else if (
        msg.kind === "snapshot" &&
        typeof msg.seq === "number" &&
        typeof msg.part === "number" &&
        typeof msg.parts === "number" &&
        typeof msg.data === "string"
      ) {
        if (msg.seq <= appliedSnapshotSeqRef.current) return;
        let entry = snapshotChunksRef.current.get(msg.seq);
        if (!entry) {
          entry = { parts: msg.parts, chunks: new Map() };
          snapshotChunksRef.current.set(msg.seq, entry);
          // Só interessa o snapshot mais novo; descarta os velhos.
          for (const key of snapshotChunksRef.current.keys()) {
            if (key < msg.seq) snapshotChunksRef.current.delete(key);
          }
        }
        entry.chunks.set(msg.part, msg.data);
        if (entry.chunks.size >= entry.parts) {
          let snapshot = "";
          for (let i = 0; i < entry.parts; i++) {
            snapshot += entry.chunks.get(i) ?? "";
          }
          snapshotChunksRef.current.delete(msg.seq);
          appliedSnapshotSeqRef.current = msg.seq;
          lastRelaySnapshotAtRef.current = Date.now();
          applyGuestSnapshot(snapshot);
        }
      }
    },
    onPlayerJoined: (player) => {
      setNetMessage(`👋 ${player.name} entrou na sala.`);
      if (modeRef.current === "host" && screenRef.current === "game") {
        broadcastStart();
        sendRelaySnapshot();
      }
    },
    onPlayerLeft: (player) => {
      setNetMessage(`👋 ${player.name} saiu da sala.`);
    },
    onRoomClosed: (_code, reason) => {
      if (leavingRef.current || modeRef.current !== "guest") return;
      if (reason === "host_left") {
        relayRef.current = null;
        setNetTransport("slow");
        setNetPing(null);
        setNetMessage("🚪 O anfitrião saiu e fechou a sala.");
        pushToast("🚪 Sala fechada", "O anfitrião saiu da sala.", "#ff8a5c");
        return;
      }
      void attemptRelayReconnect();
    },
    onClose: () => {
      void attemptRelayReconnect();
    },
  };

  // Ping visível na sala de espera e no HUD do coop.
  useEffect(() => {
    if (netTransport !== "relay") return;
    if (screen !== "lobby" && screen !== "game") return;
    relayRef.current?.ping();
    const id = window.setInterval(() => relayRef.current?.ping(), 2000);
    return () => window.clearInterval(id);
  }, [netTransport, screen]);

  const netStatusBadge = (extraClass = "", compact = false) => {
    if (netTransport === "idle" && !netMessage) return null;
    const styles: Record<NetTransport, { color: string; border: string; bg: string }> = {
      idle: { color: "#a8e2ff", border: "rgba(56,200,255,0.5)", bg: "rgba(56,200,255,0.1)" },
      waking: { color: "#ffe9a8", border: "rgba(255,194,77,0.6)", bg: "rgba(255,194,77,0.12)" },
      relay: { color: "#2ee6a8", border: "rgba(46,230,168,0.55)", bg: "rgba(46,230,168,0.1)" },
      slow: { color: "#2ee6a8", border: "rgba(46,230,168,0.55)", bg: "rgba(46,230,168,0.1)" },
      reconnecting: { color: "#ffb3b3", border: "rgba(255,92,92,0.55)", bg: "rgba(255,92,92,0.12)" },
    };
    const st = styles[netTransport];
    const label =
      netTransport === "relay"
        ? `⚡ Conexão rápida${netPing !== null ? ` · ping ${netPing} ms` : ""}`
        : netTransport === "slow"
          ? "👥 Coop online · modo compatível"
          : netMessage;
    if (!label) return null;
    return (
      <p
        role="status"
        aria-live="polite"
        className={`rounded-full border font-black ${
          compact ? "px-2.5 py-0.5 text-[11px]" : "px-4 py-1.5 text-sm"
        } ${extraClass}`}
        style={{ color: st.color, borderColor: st.border, background: st.bg }}
      >
        {label}
      </p>
    );
  };

  // ---------- menu actions ----------
  const playSolo = () => {
    soundRef.current.ensure();
    prefsDirtyRef.current.add("name");
    persistPreferences({ name: name.trim() });
    leavingRef.current = true;
    relayRef.current?.leaveAndClose();
    relayRef.current = null;
    setNetTransport("idle");
    setNetPing(null);
    setMode("solo");
    setRoomCode("");
    startGame([myName], {
      difficulty: selDifficulty,
      skins: [selSkin],
      unlocks: [myUnlocked],
      accessories: [equippedAccessory],
      avoids: [lastPicksRef.current],
      talents: [myTalents],
    });
  };

  const createRoom = async () => {
    soundRef.current.ensure();
    prefsDirtyRef.current.add("name");
    persistPreferences({ name: name.trim() });
    setBusy(true);
    setLobbyError("");
    leavingRef.current = false;
    let relayClient: RelayClient | null = null;
    let relayCode = "";
    try {
      // A sala nasce no Space (lista pública, elenco e transporte do
      // coop pelo banco). A tentativa de conexão rápida falha na hora
      // nesta versão (ver relay.ts).
      try {
        relayClient = await connectRelayClient({ wakeMs: 60_000, wsMs: 15_000 });
        const createdRelay = await relayClient.createRoom(myName);
        relayCode = createdRelay.code;
      } catch {
        relayClient?.leaveAndClose();
        relayClient = null;
        relayCode = "";
      }

      let created: Awaited<ReturnType<typeof api.createRoom>> | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        created = await api.createRoom({
          clientId,
          name: myName,
          difficulty: selDifficulty,
          skin: selSkin,
          accessory: equippedAccessory,
          isPublic: hostPublic,
          serverName: serverName.trim(),
          ...(relayCode ? { preferredCode: relayCode } : {}),
        });
        if (created.ok) break;
        // Código colidiu com uma sala ativa: sorteia outro código.
        if (!relayClient || created.error !== "code_in_use" || attempt === 2) break;
        relayClient.leaveAndClose();
        relayClient = await connectRelayClient({ wakeMs: 8_000, wsMs: 8_000, quiet: true });
        relayCode = (await relayClient.createRoom(myName)).code;
      }
      if (!created?.ok) {
        relayClient?.leaveAndClose();
        setLobbyError("Não consegui criar a sala agora. Tenta de novo.");
        setNetTransport("idle");
        return;
      }

      relayRef.current = relayClient;
      if (relayClient) {
        setNetTransport("relay");
        setNetMessage("⚡ Sala criada! Passa o código pros amigos.");
        relayClient.ping();
      } else {
        setNetTransport("slow");
        setNetPing(null);
        setNetMessage(
          "👥 Sala criada! Passa o código pros amigos. Modo compatível: pode ter um atrasinho pra quem entra.",
        );
      }
      setMode("host");
      setMySlot(0);
      setRoomCode(created.code);
      setRoomIsPublic(created.isPublic);
      setRoomServerName(created.serverName);
      setRoomCodeCopied(false);
      setHostName(myName);
      setRoster([
        {
          name: myName,
          skin: selSkin,
          accessory: equippedAccessory,
          unlocks: myUnlocked,
          avoid: lastPicksRef.current,
          talents: myTalents,
        },
      ]);
      setRoomDifficulty(selDifficulty);
      setScreen("lobby");
    } catch (e) {
      relayClient?.leaveAndClose();
      setNetTransport("idle");
      setLobbyError(e instanceof Error ? e.message : "Não consegui criar a sala.");
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async (rawCode?: string) => {
    soundRef.current.ensure();
    prefsDirtyRef.current.add("name");
    persistPreferences({ name: name.trim() });
    const code = (rawCode ?? joinCode).trim().toUpperCase();
    if (code.length < 4) {
      setLobbyError("Digite o código da sala que seu amigo te passou.");
      return;
    }
    setBusy(true);
    setLobbyError("");
    leavingRef.current = false;
    let relayClient: RelayClient | null = null;
    let relayErrorCode = "";
    // Entra pelo Space e joga no transporte pelo banco. A tentativa
    // de conexão rápida falha na hora nesta versão (ver relay.ts).
    if (/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/.test(code)) {
      try {
        relayClient = await connectRelayClient({ wakeMs: 60_000, wsMs: 15_000 });
        await relayClient.joinRoom(code, myName);
      } catch (e) {
        relayErrorCode = e instanceof RelayError ? e.code : "connect_failed";
        relayClient?.leaveAndClose();
        relayClient = null;
      }
    }
    try {
      const res = await api.joinRoom({
        code,
        clientId,
        name: myName,
        skin: selSkin,
        accessory: equippedAccessory,
        avoid: lastPicksRef.current,
      });
      if (!res.ok || !res.room) {
        relayClient?.leaveAndClose();
        setNetTransport("idle");
        setLobbyError(
          relayErrorCode === "room_full"
            ? relayErrorText("room_full")
            : (res.error ?? "Não consegui entrar na sala."),
        );
        return;
      }
      relayRef.current = relayClient;
      if (relayClient) {
        setNetTransport("relay");
        setNetMessage("⚡ Você entrou na sala!");
        relayClient.ping();
        relayClient.sendRelay({
          kind: "hello",
          slot: Math.max(1, res.slot),
          name: myName,
        });
      } else {
        setNetTransport("slow");
        setNetPing(null);
        setNetMessage(
          "👥 Você entrou na sala! Espera o anfitrião começar. Modo compatível: pode ter um atrasinho."
        );
      }
      setMode("guest");
      setMySlot(Math.max(1, res.slot));
      setRoomCode(code);
      setRoomIsPublic(res.room.isPublic);
      setRoomServerName(res.room.serverName);
      setRoomCodeCopied(false);
      setHostName(res.room.hostName);
      setRoster(res.room.players);
      setRoomDifficulty(res.room.difficulty);
      setScreen("lobby");
    } catch (e) {
      relayClient?.leaveAndClose();
      setNetTransport("idle");
      setLobbyError(e instanceof Error ? e.message : "Não consegui entrar na sala.");
    } finally {
      setBusy(false);
    }
  };

  // Each screen starts at the top: entering the lobby from a scrolled
  // menu used to land mid-page, hiding the server name and code.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);

  // Lobby polling: everyone watches the roster fill up (up to 4 amebas);
  // guests jump into the game when the host's first snapshot arrives.
  useEffect(() => {
    if (screen !== "lobby" || !roomCode) return;
    let alive = true;
    const poll = async () => {
      try {
        const { room, yourSlot } = await api.getRoom({ code: roomCode, clientId });
        if (!alive || !room) return;
        setHostName(room.hostName);
        setRoomIsPublic(room.isPublic);
        setRoomServerName(room.serverName);
        setRoomDifficulty(room.difficulty);
        setRoster(room.players);
        if (mode === "guest" && yourSlot >= 1) setMySlot(yourSlot);
        if (
          mode === "guest" &&
          room.snapshot &&
          room.snapshot !== lastSnapshotRef.current
        ) {
          const names = room.players.map((pl) => pl.name);
          startGame(names.length >= 2 ? names : [room.hostName, myName], {
            difficulty: room.difficulty,
            skins: room.players.map((pl) => pl.skin),
            unlocks: room.players.map((pl) => pl.unlocks),
            accessories: room.players.map((pl) => pl.accessory),
            talents: room.players.map((pl) => pl.talents),
          });
          const target = targetRef.current;
          if (target) deserialize(room.snapshot, target);
          lastSnapshotRef.current = room.snapshot;
          snapshotAtRef.current = performance.now();
        }
      } catch {
        /* transient */
      }
    };
    void poll();
    const id = setInterval(poll, 900);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [screen, roomCode, mode, myName, startGame, clientId]);


  // ---------- Modo Aberto (placa pública, até 30) ----------
  const joinOpenArena = async () => {
    soundRef.current.ensure();
    leavingRef.current = true;
    relayRef.current?.leaveAndClose();
    relayRef.current = null;
    setNetTransport("idle");
    setNetPing(null);
    prefsDirtyRef.current.add("name");
    persistPreferences({ name: name.trim() });
    setBusy(true);
    setLobbyError("");
    try {
      const res = await api.joinArena({
        clientId,
        name: myName,
        skin: selSkin,
        accessory: equippedAccessory,
      });
      if (!res.ok) {
        setLobbyError(res.error ?? "Não consegui entrar na placa pública.");
        return;
      }
      arenaMyIdRef.current = res.myId;
      arenaHostRef.current = res.isHost;
      arenaInputsRef.current = {};
      arenaJoinedAtRef.current = Date.now();
      arenaCoinsCreditedRef.current = false;
      const me = {
        id: res.myId,
        name: myName,
        skin: selSkin,
        accessory: equippedAccessory,
        talents: myTalents,
      };
      let state = !res.isHost && res.snapshot ? deserializeArena(res.snapshot) : null;
      if (!state) {
        state = createArena(me);
        syncRoster(state, res.players);
      }
      arenaRef.current = state;
      arenaTargetRef.current = state;
      arenaSnapshotAtRef.current = 0;
      lastArenaSnapshotRef.current = res.snapshot;
      inputRef.current = { x: 0, y: 0, dash: false };
      setArenaHud(EMPTY_ARENA_HUD);
      setMode("arena");
      setScreen("arena");
    } catch (e) {
      setLobbyError(e instanceof Error ? e.message : "Não consegui entrar na placa pública.");
    } finally {
      setBusy(false);
    }
  };

  const leaveOpenArena = useCallback(async () => {
    const state = arenaRef.current;
    const me = state?.players.find((pl) => pl.id === arenaMyIdRef.current);
    if (me && !arenaCoinsCreditedRef.current && Date.now() - arenaJoinedAtRef.current > 15000) {
      arenaCoinsCreditedRef.current = true;
      const coinsEarned = Math.min(
        1200,
        Math.floor(me.eaten / 6 + me.kills * 18 + me.score / 10),
      );
      if (coinsEarned > 0) addCoins.mutate({ clientId, amount: coinsEarned });
      const essenceEarned = essenceForArena({
        eaten: me.eaten,
        kills: me.kills,
        score: me.score,
        talents: me.talents,
      });
      if (essenceEarned > 0) addEssence.mutate({ clientId, amount: essenceEarned });
    }
    try {
      await api.leaveArena({ clientId });
    } catch {
      /* ignore */
    }
    arenaRef.current = null;
    arenaTargetRef.current = null;
    setScreen("menu");
    setMode("solo");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  const hostStart = () => {
    if (roster.length < 2) return;
    hostRunRef.current += 1;
    const effective = effectiveRoster();
    startGame(
      effective.map((pl) => pl.name),
      {
        difficulty: roomDifficulty,
        skins: effective.map((pl) => pl.skin),
        unlocks: effective.map((pl) => pl.unlocks),
        accessories: effective.map((pl) => pl.accessory),
        avoids: effective.map((pl) => pl.avoid),
        talents: effective.map((pl) => pl.talents),
      },
    );
    // Convidados entram pelo polling da sala; quem estiver atrasado
    // entra pelo snapshot publicado no Space (reserva).
    broadcastStart();
  };

  const leaveToMenu = useCallback(async () => {
    saveFinalRecord();
    creditRunCoins();
    leavingRef.current = true;
    relayRef.current?.leaveAndClose();
    relayRef.current = null;
    setNetTransport("idle");
    setNetPing(null);
    setNetMessage("");
    const code = roomRef.current;
    if (code && modeRef.current !== "solo") {
      try {
        await api.leaveRoom({ code, clientId });
      } catch {
        /* ignore */
      }
    }
    setScreen("menu");
    setRoomCode("");
    setRoster([]);
    setShowOver(false);
    setShowVictory(false);
    setPaused(false);
    stateRef.current = null;
  }, [clientId, creditRunCoins, saveFinalRecord]);


  const triggerActive = useCallback((id: string) => {
    soundRef.current.ensure();
    if (modeRef.current === "guest") {
      activeSeqRef.current = { id, seq: activeSeqRef.current.seq + 1 };
    } else {
      activeQueueRef.current.push(id);
    }
  }, []);

  // ---------- game loop ----------
  useEffect(() => {
    if (screen !== "game") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let hudT = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      const state = stateRef.current;
      if (!state) return;
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Keyboard input merges with joystick.
      const keys = keysRef.current;
      let kx = 0;
      let ky = 0;
      if (keys.has("a") || keys.has("arrowleft")) kx -= 1;
      if (keys.has("d") || keys.has("arrowright")) kx += 1;
      if (keys.has("w") || keys.has("arrowup")) ky -= 1;
      if (keys.has("s") || keys.has("arrowdown")) ky += 1;
      if (kx !== 0 || ky !== 0) {
        inputRef.current.x = kx;
        inputRef.current.y = ky;
      } else if (!joyRef.current) {
        inputRef.current.x = 0;
        inputRef.current.y = 0;
      }

      if (modeRef.current === "guest") {
        // Render "now", not the host's past: extrapolate the latest
        // snapshot by its estimated age, predict our own ameba from the
        // local joystick, and damp everything frame-rate independently.
        // (Before, the guest chased stale positions with a fixed
        // per-frame factor and its own movement waited for the full
        // round trip — that was the reported lag.)
        const target = targetRef.current;
        if (target && target !== state) {
          const age = snapshotAtRef.current > 0
            ? Math.min(0.5, snapshotAgeRef.current + (now - snapshotAtRef.current) / 1000)
            : 0;
          const kFast = 1 - Math.exp(-dt * 12);
          state.t = target.t;
          state.kills = target.kills;
          state.bosses = target.bosses;
          state.over = target.over;
          state.wave = target.wave;
          state.wavePhase = target.wavePhase;
          state.waveBudget = target.waveBudget;
          state.waveSpawned = target.waveSpawned;
          state.awaitingChoice = target.awaitingChoice;
          state.bossActive = target.bossActive;
          state.pending = target.pending;
          state.gems = target.gems;
          state.heals = target.heals;
          state.puddles = target.puddles;
          state.mines = target.mines;
          state.beams = target.beams;
          state.difficulty = target.difficulty;
          state.map = target.map;
          state.victory = target.victory;
          // Fast lists keep moving locally between snapshots instead of
          // teleporting at sync rate. Fresh snapshot = fresh copies
          // (already extrapolated by the snapshot's age).
          const fx = guestFxRef.current;
          if (fx.projsSrc !== target.projs) {
            fx.projsSrc = target.projs;
            state.projs = target.projs.map((pr) => ({
              ...pr, x: pr.x + pr.vx * age, y: pr.y + pr.vy * age,
            }));
          } else {
            for (const pr of state.projs) { pr.x += pr.vx * dt; pr.y += pr.vy * dt; }
          }
          if (fx.alliesSrc !== target.allies) {
            fx.alliesSrc = target.allies;
            state.allies = target.allies.map((ally) => ({
              ...ally, x: ally.x + ally.vx * age, y: ally.y + ally.vy * age,
            }));
          } else {
            for (const ally of state.allies) { ally.x += ally.vx * dt; ally.y += ally.vy * dt; }
          }
          if (fx.meteorsSrc !== target.meteors) {
            fx.meteorsSrc = target.meteors;
            state.meteors = target.meteors.map((met) => ({ ...met, t: Math.max(0, met.t - age) }));
          } else {
            for (const met of state.meteors) met.t = Math.max(0, met.t - dt);
          }
          for (let i = 0; i < target.players.length; i++) {
            const tp = target.players[i];
            const sp = state.players[i];
            if (!tp) continue;
            if (!sp) {
              state.players[i] = tp;
              continue;
            }
            if (i !== myIdxRef.current) {
              const tx = tp.x + tp.vx * age;
              const ty = tp.y + tp.vy * age;
              if (Math.hypot(tx - sp.x, ty - sp.y) > 420) {
                sp.x = tx;
                sp.y = ty;
              } else {
                sp.x += (tx - sp.x) * kFast;
                sp.y += (ty - sp.y) * kFast;
              }
              sp.vx = tp.vx;
              sp.vy = tp.vy;
              sp.facing = tp.facing;
            }
            sp.hp = tp.hp;
            sp.maxHp = tp.maxHp;
            sp.level = tp.level;
            sp.xp = tp.xp;
            sp.xpNext = tp.xpNext;
            sp.down = tp.down;
            sp.reviveP = tp.reviveP;
            sp.muts = tp.muts;
            sp.actives = tp.actives;
            sp.activeCds = tp.activeCds;
            sp.skin = tp.skin;
            sp.shieldT = tp.shieldT;
            sp.invisT = tp.invisT;
            sp.name = tp.name;
            sp.dashCd = tp.dashCd;
            sp.coinsRun = tp.coinsRun;
            sp.accessory = tp.accessory;
            sp.passives = tp.passives;
            sp.shopOffers = tp.shopOffers;
            sp.shopRerolls = tp.shopRerolls;
            sp.ready = tp.ready;
            sp.buffT = tp.buffT;
          }
          state.players.length = target.players.length;
          // Our own ameba: predict from the local joystick right now,
          // then reconcile gently toward the host's extrapolated
          // position. Big errors (respawn, new run, teleport) snap.
          const meIdx = myIdxRef.current;
          const meDisplay = state.players[meIdx];
          const meTarget = target.players[meIdx];
          if (meDisplay && meTarget) {
            if (!target.over && target.wavePhase !== "choice") {
              predictGuestPlayer(
                meDisplay,
                inputRef.current,
                dt,
                predRef.current,
                target.pending.length > 0,
              );
            }
            const tx = meTarget.x + meTarget.vx * age;
            const ty = meTarget.y + meTarget.vy * age;
            const err = Math.hypot(tx - meDisplay.x, ty - meDisplay.y);
            if (err > 300 || meDisplay.down) {
              meDisplay.x = tx;
              meDisplay.y = ty;
              meDisplay.vx = meTarget.vx;
              meDisplay.vy = meTarget.vy;
            } else {
              const kPull = 1 - Math.exp(-dt * 3);
              meDisplay.x += (tx - meDisplay.x) * kPull;
              meDisplay.y += (ty - meDisplay.y) * kPull;
            }
            if (Math.hypot(inputRef.current.x, inputRef.current.y) <= 0.12) {
              meDisplay.facing = meTarget.facing;
            }
            meDisplay.dashCd = Math.max(meTarget.dashCd, predRef.current.dashCd);
          }
          // Enemies matched by stable id: a death or spawn no longer
          // shifts the whole list and makes every mob teleport.
          const enemyById = new Map(
            state.enemies.filter((e) => e.id !== undefined).map((e) => [e.id, e]),
          );
          const prevEnemies = state.enemies;
          state.enemies = target.enemies.map((te, i) => {
            const se = te.id !== undefined ? enemyById.get(te.id) : prevEnemies[i];
            if (!se || se.kind !== te.kind) {
              return { ...te, x: te.x + te.vx * age, y: te.y + te.vy * age };
            }
            const tx = te.x + te.vx * age;
            const ty = te.y + te.vy * age;
            if (Math.hypot(tx - se.x, ty - se.y) > 420) {
              se.x = tx;
              se.y = ty;
            } else {
              se.x += (tx - se.x) * kFast;
              se.y += (ty - se.y) * kFast;
            }
            se.id = te.id;
            se.vx = te.vx;
            se.vy = te.vy;
            se.hp = te.hp;
            se.maxHp = te.maxHp;
            se.r = te.r;
            se.poisonT = te.poisonT;
            se.burnT = te.burnT;
            se.stunT = te.stunT;
            se.shieldT = te.shieldT;
            se.gen = te.gen;
            se.elite = te.elite;
            se.flashT = te.flashT;
            se.telegraphT = te.telegraphT;
            return se;
          });
        }
      } else if (!pausedRef.current) {
        const inputs: Input[] = [
          { ...inputRef.current, actives: activeQueueRef.current },
          ...guestInputsRef.current,
        ];
        step(state, inputs, dt);
        activeQueueRef.current = [];
        for (const gi of guestInputsRef.current) {
          gi.actives = [];
          gi.dash = false;
        }
        inputRef.current.dash = false;
        // Local event handling; host keeps events for the snapshot drain.
        const fresh = state.events.slice(eventsSeenRef.current);
        if (fresh.length > 0) {
          handleEvents(fresh);
          eventsSeenRef.current = state.events.length;
          if (modeRef.current === "solo") {
            state.events = [];
            eventsSeenRef.current = 0;
          }
        }
      }

      drawScene(ctx, w, h, state, myIdx, now / 1000);

      hudT += dt;
      if (hudT > 0.1) {
        hudT = 0;
        const me = state.players[myIdx];
        const partners = state.players.filter((p) => p.idx !== myIdx);
        const boss = state.enemies.find((e) => e.kind === "boss" && e.hp > 0);
        if (me) {
          const stats = statsFor(me);
          setHud({
            hp: Math.max(0, Math.ceil(me.hp)),
            maxHp: me.maxHp,
            xp: me.xp,
            xpNext: me.xpNext,
            level: me.level,
            t: state.t,
            kills: state.kills,
            bosses: state.bosses,
            bossHp: boss ? Math.max(0, boss.hp) : null,
            bossMax: boss ? boss.maxHp : 1,
            bossName: boss ? (BOSSES[boss.gen] ?? BOSSES[0]!).name : "",
            wave: state.wave,
            wavePhase: state.wavePhase,
            waveLeft: remainingInWave(state),
            waveBudget: state.waveBudget,
            awaitingChoice: state.awaitingChoice,
            dashReady: 1 - Math.min(1, me.dashCd / stats.dashCdMax),
            down: me.down,
            muts: { ...me.muts },
            actives: { ...me.actives },
            activeCds: { ...me.activeCds },
            passives: { ...me.passives },
            shopOffers: [...me.shopOffers],
            shopRerolls: me.shopRerolls,
            readyMine: me.ready,
            difficulty: state.difficulty,
            map: state.map,
            coins: me.coinsRun,
            victory: state.victory,
            skin: me.skin,
            partners: partners.map((partner) => ({
              name: partner.name,
              hp: Math.max(0, Math.ceil(partner.hp)),
              maxHp: partner.maxHp,
              level: partner.level,
              down: partner.down,
              ready: partner.ready,
            })),
            pendingMine: state.pending.find((c) => c.player === myIdx)?.options ?? null,
            pendingPartner: state.pending.some((c) => c.player !== myIdx),
            over: state.over,
            stats: {
              dmgMul: stats.dmgMul, speed: stats.speed, armor: stats.armor,
              crit: stats.crit, critMul: stats.critMul, regen: stats.regen,
              lifesteal: stats.lifesteal,
              magnet: stats.magnet, xpMul: stats.xpMul,
              rangeMul: stats.rangeMul, dodge: stats.dodge,
              dashCdMax: stats.dashCdMax,
            },
          });
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [screen, myIdx, handleEvents]);

  // ---------- network sync ----------
  // Transporte do coop pelo banco do Space: anfitrião publica
  // snapshot e convidado manda input a ~15/s, com a predição local do
  // convidado por cima disso. A conexão rápida externa está desligada
  // (bloqueava a sincronização do link público; ver relay.ts), então
  // este caminho é o principal, no ritmo cheio.
  useEffect(() => {
    if (screen !== "game" || mode === "solo" || !roomCode) return;
    let alive = true;
    let relayTimer = 0;
    let slowTimer = 0;

    const relayTick = () => {
      if (!alive) return;
      const client = relayRef.current;
      if (client?.isOpen && netTransportRef.current === "relay") {
        if (mode === "host") {
          sendRelaySnapshot();
        } else {
          const wire = buildGuestWireInput(true, "relay");
          const ok = client.sendRelay({ kind: "input", input: wire });
          if (!ok && wire.dash) inputRef.current.dash = true;
        }
      }
      relayTimer = window.setTimeout(relayTick, mode === "host" ? 50 : 33);
    };

    const slowTick = async () => {
      if (!alive) return;
      const startedAt = performance.now();
      let failed = false;
      let dashSent = false;
      const relayUp =
        netTransportRef.current === "relay" && Boolean(relayRef.current?.isOpen);
      try {
        if (mode === "host") {
          const state = stateRef.current;
          if (!state) return;
          const snapshot = serialize(state);
          eventsSeenRef.current = 0;
          const res = await api.publishSnapshot({
            code: roomCode,
            clientId,
            snapshot,
            status: state.over ? "finished" : "playing",
          });
          (res.guestInputs ?? []).forEach((raw, slot) => {
            if (!raw) return;
            try {
              applyGuestWireInput(slot, JSON.parse(raw) as GuestWireInput);
            } catch {
              /* ignore malformed */
            }
          });
        } else {
          // Sem conexão rápida, este caminho carrega tudo: impulso,
          // sequência e escolhas do convidado.
          const wire = buildGuestWireInput(!relayUp, "slow");
          dashSent = wire.dash;
          const res = await api.sendInput({
            code: roomCode,
            clientId,
            input: JSON.stringify(wire),
          });
          // Snapshot publicado pelo anfitrião entra direto.
          const relayStale = Date.now() - lastRelaySnapshotAtRef.current > 1200;
          if (res.snapshot && (!relayUp || relayStale)) {
            applyGuestSnapshot(res.snapshot);
          }
        }
      } catch {
        failed = true;
        if (dashSent) inputRef.current.dash = true;
      } finally {
        const elapsed = performance.now() - startedAt;
        if (!failed && netTransportRef.current !== "relay") {
          netRttRef.current = netRttRef.current * 0.7 + elapsed * 0.3;
        }
        if (alive) {
          const slowGuestRecent = Date.now() - slowGuestAtRef.current < 4000;
          const target = failed
            ? 250
            : relayUp
              ? mode === "host" && slowGuestRecent
                ? 100
                : 2000
              : netTransportRef.current === "reconnecting"
                ? 150
                : 66;
          slowTimer = window.setTimeout(
            () => void slowTick(),
            Math.max(0, target - elapsed),
          );
        }
      }
    };

    relayTick();
    void slowTick();
    return () => {
      alive = false;
      window.clearTimeout(relayTimer);
      window.clearTimeout(slowTimer);
    };
  }, [
    screen,
    mode,
    roomCode,
    clientId,
    netTransport,
    sendRelaySnapshot,
    buildGuestWireInput,
    applyGuestWireInput,
    applyGuestSnapshot,
  ]);

  // ---------- Modo Aberto loop ----------
  useEffect(() => {
    if (screen !== "arena") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let hudT = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      const state = arenaRef.current;
      if (!state) return;
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const keys = keysRef.current;
      let kx = 0;
      let ky = 0;
      if (keys.has("a") || keys.has("arrowleft")) kx -= 1;
      if (keys.has("d") || keys.has("arrowright")) kx += 1;
      if (keys.has("w") || keys.has("arrowup")) ky -= 1;
      if (keys.has("s") || keys.has("arrowdown")) ky += 1;
      if (kx !== 0 || ky !== 0) {
        inputRef.current.x = kx;
        inputRef.current.y = ky;
      } else if (!joyRef.current) {
        inputRef.current.x = 0;
        inputRef.current.y = 0;
      }
      if (arenaHostRef.current) {
        stepArena(
          state,
          { [arenaMyIdRef.current]: { ...inputRef.current }, ...arenaInputsRef.current },
          dt,
        );
      } else {
        const target = arenaTargetRef.current;
        if (target && target !== state) {
          const age = arenaSnapshotAtRef.current > 0
            ? Math.min(0.5, arenaAgeRef.current + (now - arenaSnapshotAtRef.current) / 1000)
            : 0;
          blendArena(state, target, dt, age, arenaMyIdRef.current);
          // Own ameba: predict locally, reconcile gently (same model
          // as co-op) so the joystick answers without the round trip.
          const meDisplay = state.players.find((pl) => pl.id === arenaMyIdRef.current);
          const meTarget = target.players.find((pl) => pl.id === arenaMyIdRef.current);
          if (meDisplay && meTarget) {
            predictArenaPlayer(meDisplay, inputRef.current, dt);
            const tx = meTarget.x + meTarget.vx * age;
            const ty = meTarget.y + meTarget.vy * age;
            const err = Math.hypot(tx - meDisplay.x, ty - meDisplay.y);
            if (err > 320 || meDisplay.respawnT > 0) {
              meDisplay.x = tx;
              meDisplay.y = ty;
              meDisplay.vx = meTarget.vx;
              meDisplay.vy = meTarget.vy;
            } else {
              const kPull = 1 - Math.exp(-dt * 3);
              meDisplay.x += (tx - meDisplay.x) * kPull;
              meDisplay.y += (ty - meDisplay.y) * kPull;
            }
            if (Math.hypot(inputRef.current.x, inputRef.current.y) <= 0.12) {
              meDisplay.facing = meTarget.facing;
            }
          }
        }
        // decay local fx so guest view still sparkles between snapshots
        for (const pt of state.parts) { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; }
        state.parts = state.parts.filter((pt) => pt.life > 0);
        for (const tx of state.texts) { tx.life -= dt; tx.y += tx.vy * dt; }
        state.texts = state.texts.filter((tx) => tx.life > 0);
      }
      drawArena(ctx, w, h, state, arenaMyIdRef.current, now / 1000);
      hudT += dt;
      if (hudT > 0.12) {
        hudT = 0;
        const ranking = arenaRanking(state);
        const meIdx = ranking.findIndex((pl) => pl.id === arenaMyIdRef.current);
        const me = ranking[meIdx];
        if (me) {
          setArenaHud({
            hp: Math.max(0, Math.ceil(me.hp)),
            maxHp: me.maxHp,
            score: Math.round(me.score),
            level: me.level,
            rank: meIdx + 1,
            total: ranking.length,
            realCount: state.players.filter((pl) => !pl.bot).length,
            kills: me.kills,
            deaths: me.deaths,
            eaten: me.eaten,
            respawnT: me.respawnT,
            muts: { ...me.muts },
            ranking: ranking.slice(0, 8).map((pl) => ({
              id: pl.id, name: pl.name, score: Math.round(pl.score),
              bot: pl.bot, level: pl.level,
            })),
            feed: state.feed.slice(0, 4).map((f) => ({ text: f.text, color: f.color })),
          });
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [screen]);

  // ---------- Modo Aberto network sync ----------
  // Self-scheduling like co-op (target 90ms): a fixed interval skipped
  // ticks whenever a request ran long, doubling the effective period.
  useEffect(() => {
    if (screen !== "arena") return;
    let alive = true;
    let timer = 0;
    const tick = async () => {
      if (!alive) return;
      const startedAt = performance.now();
      let failed = false;
      try {
        const state = arenaRef.current;
        if (!state) return;
        const res = arenaHostRef.current
          ? await api.syncArena({
              clientId,
              input: null,
              snapshot: serializeArena(state),
            })
          : await api.syncArena({
              clientId,
              input: JSON.stringify(inputRef.current),
              snapshot: null,
            });
        if (!alive) return;
        // Swept out (signal lost >12s): rejoin quietly.
        if (!res.players.some((pl) => pl.id === arenaMyIdRef.current)) {
          const rejoin = await api.joinArena({
            clientId,
            name: myName,
            skin: selSkin,
            accessory: equippedAccessory,
          });
          if (rejoin.ok) {
            arenaMyIdRef.current = rejoin.myId;
            arenaHostRef.current = rejoin.isHost;
            if (rejoin.isHost && arenaRef.current) {
              syncRoster(arenaRef.current, rejoin.players);
            }
          }
          return;
        }
        if (res.isHost && !arenaHostRef.current) {
          // Promoted: take over simulation from the freshest state we have.
          arenaHostRef.current = true;
          const takeover = arenaTargetRef.current ?? arenaRef.current;
          if (takeover) {
            arenaRef.current = takeover;
            syncRoster(takeover, res.players);
          }
        } else if (!res.isHost && arenaHostRef.current) {
          arenaHostRef.current = false;
        }
        if (arenaHostRef.current) {
          const inputs: Record<string, Input> = {};
          for (const entry of res.inputs) {
            try {
              const parsed = JSON.parse(entry.input) as Input;
              inputs[entry.id] = {
                x: Number(parsed.x) || 0,
                y: Number(parsed.y) || 0,
                dash: Boolean(parsed.dash),
              };
            } catch {
              /* ignore malformed */
            }
          }
          arenaInputsRef.current = inputs;
          if (arenaRef.current) syncRoster(arenaRef.current, res.players);
        } else if (res.snapshot && res.snapshot !== lastArenaSnapshotRef.current) {
          lastArenaSnapshotRef.current = res.snapshot;
          arenaSnapshotAtRef.current = performance.now();
          arenaAgeRef.current = Math.min(
            0.45,
            Math.max(0.03, (netRttRef.current / 1000) * 0.75 + 0.045),
          );
          const target = deserializeArena(res.snapshot);
          if (target) arenaTargetRef.current = target;
        }
      } catch {
        failed = true;
      } finally {
        const elapsed = performance.now() - startedAt;
        if (!failed) {
          netRttRef.current = netRttRef.current * 0.7 + elapsed * 0.3;
        }
        if (alive) {
          const delay = failed ? 250 : Math.max(0, 90 - elapsed);
          timer = window.setTimeout(() => void tick(), delay);
        }
      }
    };
    void tick();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, clientId]);

  // Victory (wave 20 cleared): save progression once, reveal the choice
  // overlay. The record is saved when the run truly ends.
  useEffect(() => {
    if (!hud.victory || screen !== "game" || victorySavedRef.current) return;
    victorySavedRef.current = true;
    const difficultyIdx = stateRef.current?.difficulty ?? hud.difficulty;
    saveVictory.mutate({ clientId, difficulty: difficultyIdx });
    const id = setTimeout(() => setShowVictory(true), 900);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud.victory, screen]);

  // Game over: save the final record once, reveal overlay.
  useEffect(() => {
    if (!hud.over || screen !== "game") return;
    saveFinalRecord();
    creditRunCoins();
    const id = setTimeout(() => setShowOver(true), 1100);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud.over, screen]);

  // A fresh shop opens un-minimized every wave.
  const lastShopWaveRef = useRef(0);
  useEffect(() => {
    if (hud.wavePhase === "shop" && lastShopWaveRef.current !== hud.wave) {
      lastShopWaveRef.current = hud.wave;
      setShopMinimized(false);
      readySeqRef.current = { ready: false, seq: readySeqRef.current.seq };
    }
    if (hud.wavePhase === "fighting") lastShopWaveRef.current = 0;
  }, [hud.wavePhase, hud.wave]);

  // Keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      keysRef.current.add(k);
      if ((k === " " || k === "shift") && screen === "game") {
        e.preventDefault();
        inputRef.current.dash = true;
      }
      if (screen === "game" && !e.repeat && (k === "escape" || k === "p")) {
        setPaused((pausedNow) => !pausedNow);
      }
      if (screen === "game" && !e.repeat) {
        const keyIdx = ["q", "e", "r", "f", "1", "2", "3", "4"].indexOf(k);
        if (keyIdx >= 0) {
          const owned = ACTIVES.filter(
            (a) => (stateRef.current?.players[myIdxRef.current]?.actives[a.id] ?? 0) > 0,
          );
          const def = owned[keyIdx % 4];
          if (def) triggerActive(def.id);
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      keysRef.current.delete(k);
      if ((k === " " || k === "shift") && screen === "arena") {
        inputRef.current.dash = false;
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [screen, triggerActive]);

  const chooseMutation = (id: string) => {
    soundRef.current.ensure();
    if (mode === "guest") {
      choiceRef.current = { id, seq: choiceRef.current.seq + 1 };
      // Optimistic: hide the sheet; host confirms via next snapshot.
      setHud((h) => ({ ...h, pendingMine: null }));
    } else if (stateRef.current) {
      applyChoice(stateRef.current, 0, id);
      setHud((h) => ({ ...h, pendingMine: null }));
    }
  };

  const restart = () => {
    saveFinalRecord();
    creditRunCoins();
    if (mode === "solo") {
      startGame([myName], {
        difficulty: selDifficulty,
        skins: [selSkin],
        unlocks: [myUnlocked],
        accessories: [equippedAccessory],
        avoids: [lastPicksRef.current],
        talents: [myTalents],
      });
    } else if (mode === "host" && roster.length >= 2) {
      hostRunRef.current += 1;
      const effective = effectiveRoster();
      startGame(
        effective.map((pl) => pl.name),
        {
          difficulty: roomDifficulty,
          skins: effective.map((pl) => pl.skin),
          unlocks: effective.map((pl) => pl.unlocks),
          accessories: effective.map((pl) => pl.accessory),
          avoids: effective.map((pl) => pl.avoid),
          talents: effective.map((pl) => pl.talents),
        },
      );
      broadcastStart();
    }
  };

  // ---- between-wave shop actions ----
  const buyPassiveUi = (id: string) => {
    soundRef.current.ensure();
    if (mode === "guest") {
      buySeqRef.current = { id, seq: buySeqRef.current.seq + 1 };
    } else if (stateRef.current) {
      buyPassive(stateRef.current, 0, id);
    }
  };

  const sellPassiveUi = (id: string) => {
    soundRef.current.ensure();
    if (mode === "guest") {
      sellSeqRef.current = { id, seq: sellSeqRef.current.seq + 1 };
    } else if (stateRef.current) {
      sellPassive(stateRef.current, 0, id);
    }
  };

  const rerollUi = () => {
    soundRef.current.ensure();
    if (mode === "guest") {
      rerollSeqRef.current += 1;
    } else if (stateRef.current) {
      rerollShop(stateRef.current, 0);
    }
  };

  const nextWaveUi = () => {
    soundRef.current.ensure();
    if (mode === "guest") {
      const next = !readySeqRef.current.ready;
      readySeqRef.current = { ready: next, seq: readySeqRef.current.seq + 1 };
    } else if (stateRef.current) {
      startNextWave(stateRef.current);
      setShopMinimized(false);
    }
  };

  const continueEndlessUi = () => {
    soundRef.current.ensure();
    if (mode !== "guest" && stateRef.current) {
      continueEndless(stateRef.current);
      setShowVictory(false);
      setShopMinimized(false);
    }
  };


  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundRef.current.muted = next;
    prefsDirtyRef.current.add("muted");
    persistPreferences({ muted: next });
  };

  // Joystick pointer handling
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    soundRef.current.ensure();
    if (joyRef.current) return;
    joyRef.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
    setJoyVis({ ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const joy = joyRef.current;
    if (!joy || joy.id !== e.pointerId) return;
    let dx = e.clientX - joy.ox;
    let dy = e.clientY - joy.oy;
    const mag = Math.hypot(dx, dy);
    const max = 62;
    if (mag > max) {
      dx = (dx / mag) * max;
      dy = (dy / mag) * max;
    }
    inputRef.current.x = dx / max;
    inputRef.current.y = dy / max;
    setJoyVis({ ox: joy.ox, oy: joy.oy, dx, dy });
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyRef.current?.id !== e.pointerId) return;
    joyRef.current = null;
    inputRef.current.x = 0;
    inputRef.current.y = 0;
    setJoyVis(null);
  };

  const menuMuts: Record<string, number>[] = [
    {},
    { flagelo: 2, patas: 2, braco: 1 },
    { braco: 2, garra: 2, olho: 1, orbita: 2 },
    { fogo: 3, gelo: 2, flor: 3, vento: 2, espinhos: 2 },
    { braco: 5, garra: 5, nuvem: 3, orbita: 3, laser: 3, asas: 3, tentaculos: 3, presas: 2 },
  ];
  const menuLabels = [
    "Você começa assim: uma bolinha indefesa.",
    "Um bracinho musculoso… já dá pra socar.",
    "Dois braços, garra e amebinhas orbitando. Agora sim.",
    "Fogo, gelo, vento e flor com borboletas: 38 mutações pra combinar.",
    "20 hordas, 4 chefões, lojinha de passivas e modo infinito. Chama os amigos e evolui junto!",
  ];


  if (screen === "arena") {
    const myRankRow = arenaHud.ranking.find((r) => r.id === arenaMyIdRef.current);
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#04141c] text-[#e6fff5]">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="Placa pública do Modo Aberto" />
        <div
          className="absolute inset-0 touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          role="application"
          aria-label="Área de movimento: arraste para nadar"
        />
        {joyVis && (
          <>
            <div
              className="pointer-events-none absolute h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/25 bg-white/5"
              style={{ left: joyVis.ox, top: joyVis.oy }}
            />
            <div
              className="pointer-events-none absolute h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#c792ff]/70 shadow-[0_0_24px_rgba(199,146,255,0.7)]"
              style={{ left: joyVis.ox + joyVis.dx, top: joyVis.oy + joyVis.dy }}
            />
          </>
        )}

        {/* Top-left: me */}
        <div className="pointer-events-none absolute top-0 left-0 pt-safe">
          <div className="px-3 pt-2.5">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-[#c792ff] px-2 py-0.5 text-xs font-black text-[#2b0f5c]">
                Nv {arenaHud.level}
              </span>
              <span className="text-sm font-bold drop-shadow">{myName}</span>
              <span className="rounded-full bg-black/55 px-2 py-0.5 text-xs font-black text-[#ffc24d]">
                #{arenaHud.rank} de {arenaHud.total}
              </span>
            </div>
            <div className="mt-1.5 h-4 w-40 overflow-hidden rounded-full border border-white/25 bg-black/55">
              <div
                className={`h-full rounded-full transition-[width] duration-200 ${arenaHud.hp / Math.max(1, arenaHud.maxHp) < 0.28 ? "bg-[#ff5c5c]" : "bg-gradient-to-r from-[#1db87f] to-[#2ee6a8]"}`}
                style={{ width: `${Math.max(0, (arenaHud.hp / Math.max(1, arenaHud.maxHp)) * 100)}%` }}
              />
            </div>
            <div className="mt-0.5 text-xs font-bold text-white/90 drop-shadow">
              {arenaHud.hp} / {arenaHud.maxHp} de vida
            </div>
            <div className="mt-1 text-[26px] leading-7 font-black tabular-nums drop-shadow-[0_2px_8px_rgba(0,0,0,0.7)]">
              🍽️ {arenaHud.score}
            </div>
            <div className="text-[11px] font-bold text-white/80 drop-shadow">
              💀 {arenaHud.kills} absorvidos · comeu {arenaHud.eaten}
            </div>
            <div className="text-[11px] font-bold text-white/75 drop-shadow">
              🌐 {arenaHud.realCount} de verdade
              {arenaHud.realCount < arenaHud.total ? ` + ${arenaHud.total - arenaHud.realCount} bots` : ""}
            </div>
            <div className="pointer-events-auto mt-2 flex gap-2">
              <button
                type="button"
                aria-label={muted ? "Ativar som" : "Silenciar"}
                onClick={toggleMute}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/45 text-lg backdrop-blur"
              >
                {muted ? "🔇" : "🔊"}
              </button>
              <button
                type="button"
                onClick={() => void leaveOpenArena()}
                className="rounded-full border border-white/30 bg-black/45 px-4 py-2 text-sm font-black backdrop-blur active:scale-95"
              >
                Sair da placa
              </button>
            </div>
          </div>
        </div>

        {/* Top-right: live ranking */}
        <div className="pointer-events-none absolute top-0 right-0 pt-safe">
          <div className="mt-2.5 mr-2.5 w-44 rounded-3xl border border-[#ffc24d]/40 bg-[#04141c]/78 p-2.5 shadow-xl backdrop-blur sm:w-52">
            <div className="text-center text-xs font-black tracking-widest text-[#ffc24d]">
              🏆 RANKING AO VIVO
            </div>
            <ol className="mt-1.5 space-y-0.5">
              {arenaHud.ranking.map((row, i) => {
                const mine = row.id === arenaMyIdRef.current;
                return (
                  <li
                    key={row.id}
                    className={`flex items-center gap-1 rounded-xl px-1.5 py-1 text-[11px] ${mine ? "bg-[#2ee6a8]/25 font-black text-[#a8ffd9]" : "text-white/88"}`}
                  >
                    <span className="w-5 shrink-0 text-center font-black text-[#ffc24d]">
                      {["🥇", "🥈", "🥉"][i] ?? `${i + 1}º`}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-bold">
                      {row.name}
                      {row.bot ? <span className="text-white/45"> 🤖</span> : ""}
                      {mine ? " (você)" : ""}
                    </span>
                    <span className="shrink-0 font-black tabular-nums">{row.score}</span>
                  </li>
                );
              })}
            </ol>
            {!myRankRow && (
              <div className="mt-1 flex items-center gap-1.5 rounded-xl bg-[#2ee6a8]/25 px-2 py-1 text-xs font-black text-[#a8ffd9]">
                <span className="w-6 shrink-0 text-center text-[#ffc24d]">{arenaHud.rank}º</span>
                <span className="min-w-0 flex-1 truncate">{myName} (você)</span>
                <span className="shrink-0 tabular-nums">{arenaHud.score}</span>
              </div>
            )}
          </div>
        </div>

        {/* Kill feed */}
        <div className="pointer-events-none absolute bottom-36 left-3 flex max-w-[64vw] flex-col gap-1 pb-safe">
          {arenaHud.feed.map((f, i) => (
            <div
              key={`${f.text}-${i}`}
              className="rounded-2xl bg-black/55 px-3 py-1.5 text-xs font-bold backdrop-blur"
              style={{ color: f.color, opacity: 1 - i * 0.18 }}
              role="status"
            >
              {f.text}
            </div>
          ))}
        </div>

        {/* Mutation chips */}
        <div className="pointer-events-none absolute bottom-24 left-3 flex max-w-[56vw] flex-wrap gap-1.5 pb-safe">
          {Object.entries(arenaHud.muts).map(([id, lvl]) => {
            const def = MUTATION_BY_ID.get(id);
            if (!def) return null;
            return (
              <span
                key={id}
                className="rounded-full border bg-black/55 px-2 py-1 text-[11px] font-bold backdrop-blur"
                style={{ borderColor: def.color, color: def.color }}
              >
                {def.name.split(" ")[0]} {"●".repeat(lvl)}
              </span>
            );
          })}
        </div>

        {/* Boost (hold): faster, but sheds size as food */}
        <button
          type="button"
          aria-label="Turbo: segure para acelerar gastando tamanho"
          className="absolute right-5 bottom-10 flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#c792ff] bg-[#c792ff]/25 text-3xl backdrop-blur transition-transform active:scale-90 pb-safe"
          onPointerDown={(e) => {
            e.stopPropagation();
            soundRef.current.ensure();
            inputRef.current.dash = true;
          }}
          onPointerUp={() => { inputRef.current.dash = false; }}
          onPointerLeave={() => { inputRef.current.dash = false; }}
          onPointerCancel={() => { inputRef.current.dash = false; }}
        >
          🚀
        </button>
        <div className="pointer-events-none absolute right-5 bottom-4 w-20 text-center text-[11px] font-bold text-white/80 pb-safe">
          TURBO (segura)
        </div>

        {arenaHud.respawnT > 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#02090e]/55 px-4">
            <div className="rise-in w-full max-w-sm rounded-[2rem] border border-[#ff5c5c]/50 bg-[#0a2a33]/95 p-6 text-center shadow-2xl">
              <div className="text-5xl" aria-hidden="true">💀</div>
              <h2 className="mt-2 text-2xl font-black">Você foi absorvido!</h2>
              <p className="mt-1.5 text-[#c8ece0]">
                Seu corpo virou comida pra placa inteira. Renasce como bolinha em{" "}
                <strong className="text-[#2ee6a8]">{Math.ceil(arenaHud.respawnT)}s</strong> —
                come bastante, foge dos grandões e volta pra briga.
              </p>
              <p className="mt-2 text-sm font-bold text-white/70">
                💀 {arenaHud.kills} absorvidos por você · caiu {arenaHud.deaths}x
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (screen === "game") {
    const build = { ...hud.muts, ...hud.actives };
    const synergies = activeSynergies(build);
    const diffDef = DIFFICULTIES[hud.difficulty] ?? DIFFICULTIES[0]!;
    const ownedActives = ACTIVES.filter((a) => (hud.actives[a.id] ?? 0) > 0);
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#04141c] text-[#e6fff5]">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="Placa de Petri do jogo" />
        {/* touch layer */}
        <div
          className="absolute inset-0 touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          role="application"
          aria-label="Área de movimento: arraste para nadar"
        />
        {joyVis && (
          <>
            <div
              className="pointer-events-none absolute h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/25 bg-white/5"
              style={{ left: joyVis.ox, top: joyVis.oy }}
            />
            <div
              className="pointer-events-none absolute h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#2ee6a8]/70 shadow-[0_0_24px_rgba(46,230,168,0.7)]"
              style={{ left: joyVis.ox + joyVis.dx, top: joyVis.oy + joyVis.dy }}
            />
          </>
        )}

        {/* HUD */}
        <div className="pointer-events-none absolute inset-x-0 top-0 pt-safe">
          <div className="h-2.5 w-full bg-black/50">
            <div
              className="h-full bg-gradient-to-r from-[#ffc24d] to-[#ffdf8a] shadow-[0_0_12px_rgba(255,194,77,0.8)] transition-[width] duration-200"
              style={{ width: `${Math.min(100, (hud.xp / hud.xpNext) * 100)}%` }}
            />
          </div>
          <div className="flex items-start justify-between gap-2 px-3 pt-2">
            <div className="min-w-36">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#2ee6a8] px-2 py-0.5 text-xs font-black text-[#03251b]">
                  Nv {hud.level}
                </span>
                <span className="text-sm font-bold drop-shadow">{myName}</span>
              </div>
              <div className="mt-1.5 h-4 w-40 overflow-hidden rounded-full border border-white/25 bg-black/55">
                <div
                  className={`h-full rounded-full transition-[width] duration-200 ${hud.hp / hud.maxHp < 0.28 ? "bg-[#ff5c5c]" : "bg-gradient-to-r from-[#1db87f] to-[#2ee6a8]"}`}
                  style={{ width: `${Math.max(0, (hud.hp / hud.maxHp) * 100)}%` }}
                />
              </div>
              <div className="mt-0.5 text-xs font-bold text-white/90 drop-shadow">
                {hud.hp} / {hud.maxHp} de vida
              </div>
              <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-0.5 text-sm font-black text-[#ffc24d] backdrop-blur">
                🪙 {hud.coins}
              </div>
              {mode !== "solo" && netStatusBadge("mt-1.5 backdrop-blur", true)}
              {hud.partners.map((partner) => (
                <div key={partner.name} className="mt-1.5">
                  <div className="text-xs font-bold text-[#a8e2ff] drop-shadow">
                    {partner.name} · Nv {partner.level}
                    {partner.down ? " · CAÍDO!" : ""}
                    {hud.wavePhase === "shop" && partner.ready ? " · pronto ✓" : ""}
                  </div>
                  <div className="mt-0.5 h-2.5 w-32 overflow-hidden rounded-full border border-white/25 bg-black/55">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#1e8fd6] to-[#38c8ff] transition-[width] duration-200"
                      style={{ width: `${Math.max(0, (partner.hp / partner.maxHp) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="text-center">
              <div className="text-[11px] font-black tracking-[0.2em] text-[#38c8ff] drop-shadow">
                {hud.wave > TOTAL_WAVES ? "MODO INFINITO" : diffDef.name.toUpperCase()}
              </div>
              <div className="text-[26px] leading-7 font-black tabular-nums drop-shadow-[0_2px_8px_rgba(0,0,0,0.7)]">
                🌊 Horda {hud.wave}
                <span className="text-base text-white/70">
                  {hud.wave > TOTAL_WAVES ? " ∞" : `/${TOTAL_WAVES}`}
                </span>
              </div>
              {hud.wavePhase === "fighting" && !isBossWave(hud.wave) && (
                <>
                  <div className="mx-auto mt-1 h-2 w-36 overflow-hidden rounded-full border border-white/25 bg-black/55">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#1e8fd6] to-[#38c8ff] transition-[width] duration-300"
                      style={{
                        width: `${hud.waveBudget > 0 ? Math.min(100, Math.max(0, (1 - hud.waveLeft / Math.max(1, hud.waveBudget)) * 100)) : 0}%`,
                      }}
                    />
                  </div>
                  <div className="mt-0.5 text-[11px] font-black text-white/85 drop-shadow">
                    faltam {hud.waveLeft} bicho{hud.waveLeft === 1 ? "" : "s"}
                  </div>
                </>
              )}
              {hud.wavePhase === "shop" && (
                <div className="mt-0.5 text-[11px] font-black text-[#2ee6a8] drop-shadow">
                  🛍️ lojinha aberta
                  {isBossWave(hud.wave + 1) ? ` · ⚠ chefão na horda ${hud.wave + 1}!` : ""}
                </div>
              )}
              <div className="mt-0.5 text-[11px] font-bold text-white/75 drop-shadow">
                {formatTime(hud.t)} · {hud.kills} absorvidos
                {hud.bosses > 0 ? ` · ${hud.bosses} ${hud.bosses > 1 ? "chefões" : "chefão"}` : ""}
                {" · "}{(MAPS[hud.map] ?? MAPS[0]!).name}
              </div>
            </div>
            <div className="pointer-events-auto flex gap-2">
              <button
                type="button"
                aria-label={muted ? "Ativar som" : "Silenciar"}
                onClick={toggleMute}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/45 text-lg backdrop-blur"
              >
                {muted ? "🔇" : "🔊"}
              </button>
              <button
                type="button"
                aria-label={
                  paused
                    ? "Continuar"
                    : mode === "guest"
                      ? "Ver minha build e status"
                      : "Pausar e ver minha build e status"
                }
                onClick={() => setPaused((p) => !p)}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/45 text-lg backdrop-blur"
              >
                {paused ? "▶" : "⏸"}
              </button>
            </div>
          </div>
          {hud.bossHp !== null && (
            <div className="mx-auto mt-1 w-[min(520px,86vw)]">
              <div className="text-center text-xs font-black tracking-widest text-[#ff8ab5] drop-shadow">
                👹 {hud.bossName.toUpperCase()} · HORDA {hud.wave}
              </div>
              <div className="mt-1 h-4 overflow-hidden rounded-full border border-[#ff4d8d]/60 bg-black/60">
                <div
                  className="h-full bg-gradient-to-r from-[#a8134f] to-[#ff4d8d] transition-[width] duration-200"
                  style={{ width: `${(hud.bossHp / hud.bossMax) * 100}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Toasts */}
        <div className="pointer-events-none absolute inset-x-0 top-32 flex flex-col items-center gap-2 px-4">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="toast-in max-w-md rounded-2xl border bg-[#04141c]/85 px-4 py-2.5 text-center shadow-xl backdrop-blur"
              style={{ borderColor: toast.color }}
              role="status"
            >
              <div className="font-black" style={{ color: toast.color }}>{toast.title}</div>
              {toast.body && <div className="text-sm text-white/90">{toast.body}</div>}
            </div>
          ))}
          {hud.pendingPartner && !hud.pendingMine && (
            <div className="rounded-full bg-black/55 px-4 py-1.5 text-sm font-bold text-[#a8e2ff] backdrop-blur">
              Um parceiro está evoluindo…
            </div>
          )}
          {hud.down && !hud.over && (
            <div className="rounded-full bg-[#5c1220]/85 px-4 py-1.5 text-sm font-black text-[#ffb3b3] backdrop-blur">
              Você caiu! Um parceiro precisa ficar perto para te reviver.
            </div>
          )}
        </div>

        {/* Powers/passives live in the pause build panel — screen stays clean */}

        {/* Active ability buttons (unlocked through DNA choices) */}
        {ownedActives.length > 0 && (
          <div className="absolute right-6 bottom-36 flex flex-col items-center gap-2.5 pb-safe">
            {ownedActives.map((def, i) => {
              const lvl = hud.actives[def.id] ?? 1;
              const cd = hud.activeCds[def.id] ?? 0;
              const ready = cd <= 0.05;
              const frac = ready ? 1 : 1 - Math.min(1, cd / def.cooldown(lvl));
              return (
                <button
                  key={def.id}
                  type="button"
                  aria-label={`${def.name}${ready ? "" : `, recarregando ${Math.ceil(cd)} segundos`}`}
                  className="relative flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 backdrop-blur transition-transform active:scale-90"
                  style={{
                    borderColor: ready ? def.color : "rgba(255,255,255,0.25)",
                    background: `conic-gradient(${def.color}55 ${frac * 360}deg, rgba(0,0,0,0.5) 0deg)`,
                    boxShadow: ready ? `0 0 18px ${def.color}88` : undefined,
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    triggerActive(def.id);
                  }}
                >
                  <span className="text-2xl leading-none">{def.icon}</span>
                  <span className="mt-0.5 text-[9px] font-black tracking-wide text-white/90">
                    {ready ? def.name.split(" ")[0]?.toUpperCase() : `${Math.ceil(cd)}s`}
                  </span>
                  <span className="absolute -top-1 -left-1 hidden rounded-full bg-black/70 px-1.5 text-[10px] font-black text-white/80 sm:block">
                    {["Q", "E", "R", "F"][i]}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Dash button */}
        <button
          type="button"
          aria-label="Impulso"
          className="absolute right-5 bottom-10 flex h-20 w-20 items-center justify-center rounded-full border-2 text-3xl backdrop-blur transition-transform active:scale-90 pb-safe"
          style={{
            borderColor: hud.dashReady >= 1 ? "#2ee6a8" : "rgba(255,255,255,0.25)",
            background: `conic-gradient(rgba(46,230,168,0.4) ${hud.dashReady * 360}deg, rgba(0,0,0,0.45) 0deg)`,
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            soundRef.current.ensure();
            inputRef.current.dash = true;
          }}
        >
          💨
        </button>
        <div className="pointer-events-none absolute right-5 bottom-4 w-20 text-center text-[11px] font-bold text-white/80 pb-safe">
          IMPULSO
        </div>

        {/* Pause: status + build icons (guest: build only, game runs on) */}
        {paused && !hud.over && (
          <BuildPanel
            hud={hud}
            synergies={synergies}
            guest={mode === "guest"}
            onClose={() => setPaused(false)}
            onLeave={() => void leaveToMenu()}
            onSellPassive={sellPassiveUi}
          />
        )}

        {/* Between-wave shop: coins buy passives; powers come from DNA */}
        {hud.wavePhase === "shop" && !hud.over && !shopMinimized && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#02090e] via-[#02090e]/95 to-transparent px-3 pt-12 pb-safe">
            <div className="rise-in mx-auto max-w-2xl">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="text-sm font-black tracking-widest text-[#2ee6a8]">
                    ✅ HORDA {hud.wave} VENCIDA!
                  </div>
                  <h2 className="text-2xl font-black">🛍️ Lojinha de passivas</h2>
                  <p className="text-xs font-bold text-white/65">
                    3 passivas sorteadas de {PASSIVES.length} — não curtiu? Roleta!
                    {isBossWave(hud.wave + 1)
                      ? ` ⚠ A horda ${hud.wave + 1} tem chefão!`
                      : ` Próxima: horda ${hud.wave + 1}${hud.wave + 1 > TOTAL_WAVES ? " ∞" : ""}.`}
                  </p>
                </div>
                <div className="shrink-0 rounded-full bg-[#ffc24d]/18 px-3.5 py-1.5 text-lg font-black text-[#ffc24d]">
                  🪙 {hud.coins}
                </div>
              </div>
              {hud.shopOffers.length === 0 ? (
                <p className="mt-4 rounded-3xl bg-[#0a2a33]/95 px-4 py-5 text-center font-black text-[#ffc24d]">
                  👑 Você já maximizou todas as {PASSIVES.length} passivas!
                </p>
              ) : (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {hud.shopOffers.map((offerId) => {
                    const def = PASSIVE_BY_ID.get(offerId);
                    if (!def) return null;
                    const lvl = hud.passives[def.id] ?? 0;
                    const price = passivePrice(def, lvl, hud.wave);
                    const afford = hud.coins >= price;
                    const frame = rarityCardProps(def.rarity);
                    return (
                      <button
                        key={def.id}
                        type="button"
                        disabled={!afford}
                        onClick={() => buyPassiveUi(def.id)}
                        aria-label={`Comprar ${def.name} (${powerRarityDef(def.rarity).name}) nível ${lvl + 1} por ${price} moedas: ${def.desc}`}
                        className={`flex flex-col items-center rounded-[1.6rem] border bg-[#0a2a33]/95 px-2 py-3 text-center shadow-xl transition-transform active:scale-95 disabled:opacity-45 ${frame.className}`}
                        style={frame.style}
                      >
                        <RarityBadge rarity={def.rarity} small />
                        <span className="mt-1.5 text-[34px] leading-none" aria-hidden="true">{def.icon}</span>
                        <span className="mt-1.5 text-sm leading-tight font-black" style={{ color: def.color }}>
                          {def.name}
                        </span>
                        <span className="mt-1 flex gap-1" aria-hidden="true">
                          {Array.from({ length: def.max }, (_, i) => (
                            <span
                              key={i}
                              className="h-1.5 w-3.5 rounded-full"
                              style={{ background: i < lvl ? def.color : "rgba(255,255,255,0.18)" }}
                            />
                          ))}
                        </span>
                        <span className="mt-1 text-[11px] leading-tight font-bold text-white/85">{def.desc}</span>
                        {!afford && (
                          <span className="mt-0.5 text-[10px] font-black text-[#ffb3b3]">
                            faltam 🪙 {price - hud.coins}
                          </span>
                        )}
                        <span
                          className={`mt-2 rounded-full px-3 py-1 text-sm font-black ${
                            afford ? "bg-[#ffc24d] text-[#3a2703]" : "bg-white/10 text-white/50"
                          }`}
                        >
                          🪙 {price}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="mt-2.5 flex gap-2.5">
                <button
                  type="button"
                  disabled={hud.coins < rerollPrice(hud.shopRerolls, hud.wave) || hud.shopOffers.length === 0}
                  onClick={rerollUi}
                  aria-label={
                    rerollPrice(hud.shopRerolls, hud.wave) === 0
                      ? "Roletar as 3 passivas de graça"
                      : `Roletar as 3 passivas por ${rerollPrice(hud.shopRerolls, hud.wave)} moedas`
                  }
                  className="flex-1 rounded-full border-2 border-[#ffc24d] bg-[#ffc24d]/15 px-4 py-3 font-black text-[#ffc24d] transition-transform active:scale-95 disabled:opacity-45"
                >
                  🎲 Roletar{" "}
                  {rerollPrice(hud.shopRerolls, hud.wave) === 0
                    ? "· GRÁTIS"
                    : `· 🪙 ${rerollPrice(hud.shopRerolls, hud.wave)}`}
                  <span className="block text-[10px] font-bold text-white/60">
                    {hud.shopRerolls === 0
                      ? `1ª roleta grátis · a próxima custa 🪙 ${rerollPrice(1, hud.wave)}`
                      : `próxima roleta: 🪙 ${rerollPrice(hud.shopRerolls + 1, hud.wave)}`}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={hud.coins < potionPrice(hud.wave) || hud.hp >= hud.maxHp}
                  onClick={() => buyPassiveUi("pocao")}
                  aria-label={`Comprar poção de cura por ${potionPrice(hud.wave)} moedas: recupera 32% da vida`}
                  className="rounded-full border border-[#3ce88a]/60 bg-[#3ce88a]/12 px-4 py-3 font-black text-[#3ce88a] transition-transform active:scale-95 disabled:opacity-45"
                >
                  🧪 Poção · 🪙 {potionPrice(hud.wave)}
                  <span className="block text-[10px] font-bold text-white/60">recupera 32% da vida</span>
                </button>
              </div>
              <p className="mt-2 text-center text-[11px] font-bold text-white/55">
                Moedas que sobrarem vão pra sua carteira de acessórios no fim da partida.
              </p>
              <div className="mt-2.5 flex gap-2.5 pb-2">
                <button
                  type="button"
                  onClick={() => setShopMinimized(true)}
                  className="rounded-full border border-white/30 px-5 py-3.5 font-bold active:scale-95"
                >
                  Coletar DNA primeiro
                </button>
                <button
                  type="button"
                  onClick={nextWaveUi}
                  className="pulse-glow flex-1 rounded-full bg-[#2ee6a8] px-6 py-3.5 text-lg font-black text-[#03251b] active:scale-95"
                >
                  {mode === "guest"
                    ? hud.readyMine
                      ? "✓ Pronto! Esperando o anfitrião…"
                      : `Estou pronto pra horda ${hud.wave + 1} ▶`
                    : `▶ Começar a horda ${hud.wave + 1}${isBossWave(hud.wave + 1) ? " 👹" : ""}`}
                </button>
              </div>
              {mode !== "solo" && hud.partners.length > 0 && (
                <p className="pb-1 text-center text-xs font-bold text-[#a8e2ff]">
                  {hud.partners.map((partner) => `${partner.name}: ${partner.ready ? "pronto ✓" : "comprando…"}`).join(" · ")}
                </p>
              )}
            </div>
          </div>
        )}
        {hud.wavePhase === "shop" && !hud.over && shopMinimized && (
          <div className="absolute inset-x-0 bottom-0 flex justify-center gap-2.5 px-3 pb-safe">
            <div className="flex gap-2.5 pb-4">
              <button
                type="button"
                onClick={() => setShopMinimized(false)}
                className="rounded-full border-2 border-[#ffc24d] bg-black/70 px-6 py-3.5 font-black text-[#ffc24d] backdrop-blur active:scale-95"
              >
                🛍️ Lojinha · 🪙 {hud.coins}
              </button>
              <button
                type="button"
                onClick={nextWaveUi}
                className="pulse-glow rounded-full bg-[#2ee6a8] px-6 py-3.5 font-black text-[#03251b] active:scale-95"
              >
                {mode === "guest"
                  ? hud.readyMine
                    ? "✓ Pronto!"
                    : `Pronto pra horda ${hud.wave + 1} ▶`
                  : `▶ Horda ${hud.wave + 1}`}
              </button>
            </div>
          </div>
        )}

        {/* Mutation choice */}
        {hud.pendingMine && !hud.over && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#02090e] via-[#02090e]/92 to-transparent px-3 pt-14 pb-safe">
            <div className="rise-in mx-auto max-w-2xl">
              <div className="text-center">
                <div className="text-sm font-black tracking-widest text-[#ffc24d]">DNA ABSORVIDO!</div>
                <h2 className="text-2xl font-black">Escolha sua evolução</h2>
                <p className="mt-0.5 text-xs font-bold text-white/60">
                  ★ comum · ★★ raro · ★★★ épico · ★★★★ lendário ·{" "}
                  <span className="font-black text-[#ff4dd8]">★★★★★ mítico</span> — mais
                  estrelas, mais forte (e mais raro de aparecer)
                </p>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-3">
                {hud.pendingMine.map((id) => {
                  const activeDef = ACTIVE_BY_ID.get(id);
                  const def = activeDef ?? MUTATION_BY_ID.get(id);
                  if (!def) return null;
                  const lvl = (build[id] ?? 0) + 1;
                  const previewMuts = { ...build, [id]: lvl };
                  const combo = SYNERGIES.find(
                    (s) =>
                      ((s.a === id && (build[s.b] ?? 0) > 0) || (s.b === id && (build[s.a] ?? 0) > 0)) &&
                      !synergies.some((x) => x.id === s.id),
                  );
                  const frame = rarityCardProps(def.rarity);
                  const rarityDef = powerRarityDef(def.rarity);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => chooseMutation(id)}
                      aria-label={`Evoluir: ${def.name}, poder ${rarityDef.name} de ${rarityDef.stars} estrela${rarityDef.stars > 1 ? "s" : ""}, nível ${lvl}${activeDef ? ", habilidade ativa" : ""}${combo ? `, completa o combo ${combo.name}` : ""}`}
                      className={`group flex flex-col items-center rounded-[1.6rem] border bg-[#0a2a33]/95 px-2 py-3 text-center shadow-xl transition-transform active:scale-95 ${frame.className}`}
                      style={frame.style}
                    >
                      <RarityBadge rarity={def.rarity} small />
                      <span className="mt-1.5 flex flex-wrap justify-center gap-1">
                        {activeDef && (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-black tracking-widest text-[#03251b]" style={{ background: def.color }}>
                            ⚡ ATIVA
                          </span>
                        )}
                        {lvl === 1 && (
                          <span className="rounded-full bg-[#2ee6a8] px-2 py-0.5 text-[10px] font-black tracking-widest text-[#03251b]">
                            ✨ NOVO!
                          </span>
                        )}
                        {lvl >= def.max && (
                          <span className="rounded-full bg-[#ffc24d] px-2 py-0.5 text-[10px] font-black tracking-widest text-[#3a2703]">
                            👑 MÁXIMO!
                          </span>
                        )}
                      </span>
                      <AmebaPreview muts={previewMuts} colorIdx={hud.skin} size={92} />
                      <div className="mt-1 text-sm leading-tight font-black sm:text-base" style={{ color: def.color }}>
                        {activeDef ? `${activeDef.icon} ` : ""}{def.name}
                      </div>
                      {activeDef && (
                        <div className="text-[11px] font-bold text-white/60">
                          botão próprio · recarga {Math.round(activeDef.cooldown(lvl))}s
                        </div>
                      )}
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-black text-white/70">
                        Nível {lvl}
                        <span className="flex gap-1" aria-hidden="true">
                          {Array.from({ length: def.max }, (_, i) => (
                            <span
                              key={i}
                              className="h-1.5 w-3 rounded-full"
                              style={{
                                background:
                                  i < lvl ? rarityDef.color : "rgba(255,255,255,0.18)",
                              }}
                            />
                          ))}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] leading-snug font-bold text-white/88 sm:text-xs">
                        {def.desc(lvl)}
                      </div>
                      {combo && (
                        <div className="mt-2 rounded-full bg-[#ffc24d] px-2 py-0.5 text-[11px] font-black text-[#3a2703]">
                          ★ Combo: {combo.name}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-center text-xs text-white/60">
                O tempo desacelera enquanto você escolhe.
              </p>
            </div>
          </div>
        )}

        {/* Victory overlay: progression unlocks, run may continue endless */}
        {showVictory && hud.awaitingChoice && !hud.over && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#02090e]/72 px-4 backdrop-blur-sm">
            <div className="rise-in w-full max-w-md rounded-[2rem] border-2 border-[#ffc24d] bg-[#0a2a33]/95 p-6 text-center shadow-2xl">
              <div className="text-5xl" aria-hidden="true">🏆</div>
              <h2 className="mt-2 text-3xl font-black text-[#ffc24d]">
                Você venceu as {TOTAL_WAVES} hordas no {diffDef.name}!
              </h2>
              <p className="mt-2 text-[#c8ece0]">
                {formatTime(hud.t)} de batalha, {hud.kills} inimigos absorvidos e{" "}
                {hud.bosses} chefões derrotados. O Devorador Primordial caiu!
              </p>
              <p className="mt-2 font-black text-[#ffc24d]">
                🪙 {hud.coins} moedas na bolsa (bônus de vitória incluso)
              </p>
              <p className="mt-1.5 font-black text-[#e3ccff]">
                ✨ +
                {essenceForRun({
                  wave: hud.wave,
                  kills: hud.kills,
                  bosses: hud.bosses,
                  victory: true,
                  difficulty: hud.difficulty,
                  talents: myTalents,
                })}{" "}
                de essência pra árvore de talentos
                {mode !== "guest" ? " (e sobe se continuar no infinito)" : ""}
              </p>
              <p className="mt-2 text-sm font-bold text-white/80">
                E agora? Continue nas hordas infinitas — 21, 22, 23… cada vez
                mais fortes — pra ver até onde sua evolução aguenta, ou volte
                ao menu com a glória.
              </p>
              <div className="mt-4 space-y-1.5 text-left text-sm font-bold">
                {DIFFICULTIES[hud.difficulty + 1] && (
                  <p className="rounded-2xl bg-black/30 px-4 py-2.5">
                    🔓 Dificuldade <span style={{ color: DIFFICULTIES[hud.difficulty + 1]!.color }}>{DIFFICULTIES[hud.difficulty + 1]!.name}</span> liberada
                    {" "}(DNA ×{DIFFICULTIES[hud.difficulty + 1]!.xpMul})
                  </p>
                )}
                {SKINS.filter((sk) => sk.clearedReq === hud.difficulty + 1).map((sk) => (
                  <p key={sk.id} className="rounded-2xl bg-black/30 px-4 py-2.5">
                    🔓 Skin <span style={{ color: sk.body }}>{sk.name}</span> liberada
                  </p>
                ))}
                {Object.entries(LOCKED_BY)
                  .filter(([, req]) => req === hud.difficulty)
                  .map(([id]) => {
                    const def = MUTATION_BY_ID.get(id) ?? ACTIVE_BY_ID.get(id);
                    return def ? (
                      <p key={id} className="rounded-2xl bg-black/30 px-4 py-2.5">
                        🔓 Poder <span style={{ color: def.color }}>{def.name}</span> entra nas escolhas
                      </p>
                    ) : null;
                  })}
              </div>
              <div className="mt-6 flex flex-col gap-2.5">
                {mode === "guest" ? (
                  <p className="rounded-full bg-black/30 px-6 py-4 font-bold text-[#a8e2ff]">
                    Esperando {hostName || "o anfitrião"} decidir: hordas infinitas ou menu…
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={continueEndlessUi}
                    className="pulse-glow rounded-full bg-[#ffc24d] px-8 py-4 text-lg font-black text-[#3a2703] active:scale-95"
                  >
                    ♾️ Continuar: horda {TOTAL_WAVES + 1} e além!
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void leaveToMenu()}
                  className="rounded-full border border-white/30 px-8 py-3.5 font-bold active:scale-95"
                >
                  Voltar ao menu e testar os desbloqueios
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Game over */}
        {showOver && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#02090e]/78 px-4 backdrop-blur-sm">
            <div className="rise-in w-full max-w-md rounded-[2rem] border border-[#2ee6a8]/40 bg-[#0a2a33]/95 p-6 text-center shadow-2xl">
              <AmebaPreview muts={build} colorIdx={hud.skin} size={130} accessory={equippedAccessory} />
              <h2 className="mt-1 text-3xl font-black">
                {hud.victory ? "🏆 Fechou e foi longe!" : mode === "solo" ? "Você foi absorvido" : "Vocês foram absorvidos"}
              </h2>
              <p className="mt-1 font-black" style={{ color: diffDef.color }}>
                Dificuldade {diffDef.name} · {(MAPS[hud.map] ?? MAPS[0]!).name}
              </p>
              <p className="mt-1 text-[#8fc7b8]">
                {hud.victory
                  ? `Fechou as ${TOTAL_WAVES} hordas e caiu na horda ${hud.wave} do infinito. Lenda!`
                  : `Caiu na horda ${hud.wave} de ${TOTAL_WAVES}. Mas olha a criatura que você montou!`}
              </p>
              <div className="mt-5 grid grid-cols-5 gap-2 text-center">
                {[
                  [`🌊 ${hud.wave}`, "horda"],
                  [formatTime(hud.t), "tempo"],
                  [String(hud.kills), "absorvidos"],
                  [`Nv ${hud.level}`, "evolução"],
                  [String(hud.bosses), "chefões"],
                ].map(([value, label]) => (
                  <div key={label} className="rounded-2xl bg-black/30 px-1 py-3">
                    <div className="text-lg font-black text-[#2ee6a8]">{value}</div>
                    <div className="text-[11px] font-bold text-white/60">{label}</div>
                  </div>
                ))}
              </div>
              <p className="mt-4 rounded-2xl bg-[#ffc24d]/15 px-4 py-2.5 font-black text-[#ffc24d]">
                🪙 +{hud.coins} moedas pra lojinha!
              </p>
              <p className="mt-2 rounded-2xl bg-[#c792ff]/15 px-4 py-2.5 font-black text-[#e3ccff]">
                ✨ +
                {essenceForRun({
                  wave: hud.wave,
                  kills: hud.kills,
                  bosses: hud.bosses,
                  victory: hud.victory,
                  difficulty: hud.difficulty,
                  talents: myTalents,
                })}{" "}
                de essência — gasta na 🌳 árvore de talentos do menu!
              </p>
              {synergies.length > 0 && (
                <p className="mt-4 text-sm font-bold text-[#ffc24d]">
                  Combos ativados: {synergies.map((s) => s.name).join(" · ")}
                </p>
              )}
              <div className="mt-6 flex flex-col gap-2.5">
                {mode !== "guest" ? (
                  <button
                    type="button"
                    onClick={restart}
                    className="pulse-glow rounded-full bg-[#2ee6a8] px-8 py-4 text-lg font-black text-[#03251b] active:scale-95"
                  >
                    Nascer de novo como bolinha
                  </button>
                ) : (
                  <p className="rounded-full bg-black/30 px-6 py-4 font-bold text-[#a8e2ff]">
                    Esperando {hostName || "seu amigo"} começar outra partida…
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void leaveToMenu()}
                  className="rounded-full border border-white/30 px-8 py-3.5 font-bold active:scale-95"
                >
                  Voltar ao menu
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (screen === "lobby") {
    const slotColors = ["#2ee6a8", "#38c8ff", "#ff8ad8", "#ffc24d"];
    const lobbyMuts: Record<string, number>[] = [
      { garra: 2, flagelo: 2 },
      { espinhos: 2, olho: 2, cauda: 2 },
      { braco: 2, orbita: 2 },
      { fogo: 2, flor: 2, asas: 2 },
    ];
    return (
      <div className="min-h-dvh bg-[radial-gradient(ellipse_at_top,#14505c_0%,#04141c_65%)] text-[#e6fff5]">
        <SafeAreaTopScrim backgroundColor="#14505c" />
        <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-5 py-10 text-center">
          <div className="flex items-end justify-center gap-1">
            {[0, 1, 2, 3].map((slot) => {
              const player = roster[slot];
              return (
                <div key={slot} className={player ? "" : "opacity-25 saturate-0"}>
                  <AmebaPreview
                    muts={lobbyMuts[slot] ?? {}}
                    colorIdx={player ? player.skin : slot}
                    size={roster.length > 2 ? 92 : 112}
                    accessory={player?.accessory ?? null}
                    animate={Boolean(player)}
                  />
                </div>
              );
            })}
          </div>
          <p
            className="mt-2 rounded-full border px-4 py-1.5 text-sm font-black"
            style={{
              color: (DIFFICULTIES[roomDifficulty] ?? DIFFICULTIES[0]!).color,
              borderColor: (DIFFICULTIES[roomDifficulty] ?? DIFFICULTIES[0]!).color,
            }}
          >
            {(DIFFICULTIES[roomDifficulty] ?? DIFFICULTIES[0]!).name} · {TOTAL_WAVES} hordas ·
            chefão a cada 5 · até 4 jogadores
          </p>
          <p
            className="mt-2 rounded-full border px-4 py-1.5 text-sm font-black"
            style={
              roomIsPublic
                ? { color: "#a8e2ff", borderColor: "rgba(56,200,255,0.6)", background: "rgba(56,200,255,0.12)" }
                : { color: "#ffc24d", borderColor: "rgba(255,194,77,0.6)", background: "rgba(255,194,77,0.1)" }
            }
          >
            {roomIsPublic
              ? "🌐 Servidor público — está na lista da aba Multijogador"
              : "🔒 Sala privada — só entra quem tiver o código"}
          </p>
          {netStatusBadge("mt-2")}
          {mode === "host" ? (
            <>
              <h1 className="mt-4 text-3xl font-black">
                {roomServerName ? `“${roomServerName}” está no ar` : "Sua sala está pronta"}
              </h1>
              <p className="mt-2 text-[#8fc7b8]">
                {roomIsPublic
                  ? "Qualquer jogador pode entrar pela lista de servidores da aba Multijogador. Quer chamar alguém direto? Manda esse código — a pessoa abre o Jogo da Ameba, vai na aba Multijogador, toca em entrar com código e digita:"
                  : "Manda esse código pros seus amigos — celular ou computador, de qualquer lugar. Cada um abre o Jogo da Ameba, vai na aba Multijogador, toca em entrar com código e digita:"}
              </p>
              <div
                className="mt-5 rounded-3xl border-2 border-dashed border-[#2ee6a8] bg-black/35 px-10 py-4 text-5xl font-black tracking-[0.3em] text-[#2ee6a8]"
                aria-label={`Código da sala: ${roomCode.split("").join(" ")}`}
              >
                {roomCode}
              </div>
              <button
                type="button"
                className="mt-3 rounded-full border border-[#2ee6a8]/60 px-5 py-2 text-sm font-black text-[#2ee6a8] active:scale-95"
                aria-label="Copiar código da sala"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(roomCode)
                    .then(() => setRoomCodeCopied(true))
                    .catch(() => setRoomCodeCopied(false));
                }}
              >
                {roomCodeCopied ? "Código copiado! ✓ Manda pros amigos" : "📋 Copiar código"}
              </button>
            </>
          ) : (
            <>
              <h1 className="mt-4 text-3xl font-black">
                {roomServerName ? `Você entrou em “${roomServerName}”!` : "Você entrou na sala!"}
              </h1>
              <p className="mt-2 text-[#8fc7b8]">
                {hostName} vai começar a partida. Vocês nascem como bolinhas
                indefesas na mesma placa de Petri — e evoluem juntos pelas{" "}
                {TOTAL_WAVES} hordas.
              </p>
              <button
                type="button"
                className="mt-3 rounded-full border border-[#38c8ff]/60 px-5 py-2 text-sm font-black text-[#a8e2ff] active:scale-95"
                aria-label={`Copiar código da sala: ${roomCode.split("").join(" ")}`}
                onClick={() => {
                  void navigator.clipboard
                    .writeText(roomCode)
                    .then(() => setRoomCodeCopied(true))
                    .catch(() => setRoomCodeCopied(false));
                }}
              >
                {roomCodeCopied
                  ? "Código copiado! ✓ Chama mais um"
                  : `📋 Código da sala: ${roomCode} — copiar`}
              </button>
            </>
          )}
          <div className="mt-6 w-full space-y-2 text-left">
            {[0, 1, 2, 3].map((slot) => {
              const player = roster[slot];
              const isMe = slot === myIdx;
              return (
                <div
                  key={slot}
                  className="flex items-center gap-3 rounded-2xl bg-black/30 px-4 py-3"
                >
                  <span
                    className={`h-3.5 w-3.5 shrink-0 rounded-full ${player ? "" : "animate-pulse bg-white/30"}`}
                    style={
                      player
                        ? {
                            background: slotColors[slot],
                            boxShadow: `0 0 10px ${slotColors[slot]}`,
                          }
                        : undefined
                    }
                  />
                  <span className="font-bold">
                    {player
                      ? `${player.name}${isMe ? " (você)" : ""}${slot === 0 ? " · anfitrião" : ""}`
                      : slot === 1
                        ? "Esperando um amigo entrar…"
                        : "Vaga livre — chama mais um!"}
                  </span>
                </div>
              );
            })}
          </div>
          {mode === "host" ? (
            <button
              type="button"
              disabled={roster.length < 2}
              onClick={hostStart}
              className="mt-7 w-full rounded-full bg-[#2ee6a8] px-8 py-4 text-lg font-black text-[#03251b] transition active:scale-95 disabled:opacity-40"
            >
              {roster.length < 2
                ? "Aguardando pelo menos 1 amigo…"
                : `▶ Começar com ${roster.length} jogadores!`}
            </button>
          ) : (
            <p className="mt-7 animate-pulse font-black text-[#38c8ff]">
              Aguardando {hostName || "o anfitrião"} começar…
            </p>
          )}
          <button
            type="button"
            onClick={() => void leaveToMenu()}
            className="mt-6 rounded-full border border-white/30 px-8 py-3 font-bold active:scale-95"
          >
            Voltar
          </button>
        </main>
      </div>
    );
  }

  // ---------- menu ----------
  return (
    <div className="min-h-dvh bg-[radial-gradient(ellipse_at_top,#14505c_0%,#082631_45%,#04141c_100%)] text-[#e6fff5]">
      <SafeAreaTopScrim backgroundColor="#14505c" />
      <main className="mx-auto w-full max-w-md px-5 pt-6 pb-10">
        <div className="flex flex-col items-center text-center">
          <AmebaPreview
            muts={menuMuts[menuStage] ?? {}}
            colorIdx={selSkin}
            size={190}
            accessory={equippedAccessory}
          />
          <h1 className="text-4xl font-black tracking-tight">
            Jogo da <span className="text-[#2ee6a8]">Ameba</span>
          </h1>
          <p className="mt-2 min-h-12 max-w-xs text-[#a8d8c8]" aria-live="polite">
            {menuLabels[menuStage]}
          </p>
          <div className="flex gap-1.5" aria-hidden="true">
            {menuMuts.map((_, i) => (
              <span
                key={i}
                className={`h-2 rounded-full transition-all ${i === menuStage ? "w-7 bg-[#2ee6a8]" : "w-2 bg-white/25"}`}
              />
            ))}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ffc24d]/50 bg-[#ffc24d]/12 px-4 py-1.5 font-black text-[#ffc24d]">
            🪙 {coins} moedas
          </span>
          <button
            type="button"
            onClick={() => setShowTalents(true)}
            aria-label={`Abrir a árvore de talentos: você tem ${essence} de essência e ${myTalentPoints} pontos investidos`}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#c792ff]/60 bg-[#c792ff]/15 px-4 py-1.5 font-black text-[#e3ccff] transition active:scale-95"
          >
            ✨ {essence} essência · 🌳 {myTalentPoints} talentos
          </button>
          {equippedAccessory && (
            <span className="rounded-full border border-white/20 bg-black/30 px-3 py-1.5 text-sm font-bold text-white/85">
              Vestindo: {ACCESSORIES.find((a) => a.id === equippedAccessory)?.name}
            </span>
          )}
        </div>


        {/* Menu tabs: each category on its own screen */}
        <nav className="mt-6 grid grid-cols-3 gap-1.5" role="tablist" aria-label="Categorias do menu">
          {MENU_TABS.map((tab) => {
            const selected = menuTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-label={`Aba ${tab.label}`}
                onClick={() => setMenuTab(tab.id)}
                className="flex flex-col items-center gap-0.5 rounded-2xl border-2 px-1 py-2 transition active:scale-95"
                style={{
                  borderColor: selected ? tab.color : "rgba(255,255,255,0.14)",
                  background: selected ? `${tab.color}26` : "rgba(0,0,0,0.28)",
                }}
              >
                <span className="text-xl leading-none" aria-hidden="true">{tab.icon}</span>
                <span
                  className="text-[11px] leading-tight font-black"
                  style={{ color: selected ? tab.color : "rgba(255,255,255,0.75)" }}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>

        {menuTab === "jogar" && (
          <>
        <label className="mt-6 block text-sm font-bold text-[#8fc7b8]" htmlFor="player-name">
          Seu nome no jogo
        </label>
        <input
          {...FIELDS.createRoom.name}
          id="player-name"
          value={name}
          onChange={(e) => {
            prefsDirtyRef.current.add("name");
            setName(e.target.value);
          }}
          onBlur={() => persistPreferences({ name: name.trim() })}
          placeholder="Ex.: Julio"
          autoComplete="off"
          className="mt-1.5 w-full rounded-2xl border border-[#2ee6a8]/40 bg-black/35 px-4 py-3.5 text-lg font-bold text-white placeholder:text-white/35 focus:border-[#2ee6a8] focus:outline-none"
        />

        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#2ee6a8" }}>🎮 Jogar</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">Escolha a dificuldade e bora pra placa — solo aqui, e com a galera na aba 👥 Multijogador.</p>
        {/* Difficulty selector: clear one to unlock the next, right
            above the play buttons so choosing flows into playing */}
        <h3 className="mt-4 text-sm font-black tracking-wide text-[#8fc7b8]">
          1 · ESCOLHA A DIFICULDADE {cleared > 0 ? `· ${Math.min(cleared, DIFFICULTIES.length)}/${DIFFICULTIES.length} fechadas` : ""}
        </h3>
        <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Dificuldade">
          {DIFFICULTIES.map((d, i) => {
            const locked = i > maxDifficulty;
            const selected = selDifficulty === i;
            return (
              <button
                key={d.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={locked}
                aria-label={
                  locked
                    ? `${d.name}, bloqueada: feche no ${DIFFICULTIES[i - 1]?.name} para liberar`
                    : `${d.name}, ${TOTAL_WAVES} hordas com chefão a cada 5, DNA vezes ${d.xpMul}`
                }
                onClick={() => {
                  setDifficulty(i);
                  prefsDirtyRef.current.add("difficulty");
                  persistPreferences({ difficulty: i });
                }}
                className={`rounded-3xl border-2 px-3.5 py-3 text-left transition active:scale-95 ${i === DIFFICULTIES.length - 1 ? "col-span-2" : ""} ${locked ? "opacity-45" : ""}`}
                style={{
                  borderColor: selected ? d.color : "rgba(255,255,255,0.16)",
                  background: selected ? `${d.color}22` : "rgba(0,0,0,0.28)",
                }}
              >
                <span className="flex items-center gap-1.5 font-black" style={{ color: d.color }}>
                  {locked ? "🔒 " : cleared > i ? "🏆 " : ""}{d.name}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-white/75">
                  {locked
                    ? `Feche no ${DIFFICULTIES[i - 1]?.name} para liberar`
                    : `${d.tagline} · ${TOTAL_WAVES} hordas · chefão a cada 5 · DNA ×${d.xpMul}`}
                </span>
                {!locked && (
                  <span className="mt-1 block text-[11px] leading-snug font-black text-[#e3ccff]">
                    {d.recommendedTalents > 0
                      ? `🌳 ~${d.recommendedTalents} pontos de talento recomendados · ✨ essência ×${String(1 + i * 0.5).replace(".", ",")}${d.sustainMul < 1 ? ` · 🩸 cura rende ${Math.round(d.sustainMul * 100)}%` : ""}`
                      : "🌳 Fecha sem talentos · ✨ essência base"}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <p className="mt-2.5 text-center text-sm font-bold text-white/70">
          🗺️ Mapas do {(DIFFICULTIES[selDifficulty] ?? DIFFICULTIES[0]!).name}:{" "}
          {(MAP_POOLS[selDifficulty] ?? MAP_POOLS[0]!)
            .map((i) => (MAPS[i] ?? MAPS[0]!).name)
            .join(" · ")}{" "}
          — um é sorteado a cada partida.
        </p>

        <h3 className="mt-5 text-sm font-black tracking-wide text-[#8fc7b8]">
          2 · BORA JOGAR
        </h3>
        <button
          type="button"
          onClick={playSolo}
          className="pulse-glow mt-2 w-full rounded-full bg-[#2ee6a8] px-8 py-4.5 text-xl font-black text-[#03251b] transition active:scale-95"
        >
          ▶ Jogar sozinho
        </button>
        <button
          type="button"
          onClick={() => setMenuTab("multi")}
          aria-label="Abrir a aba Multijogador: hospedar servidor, entrar com código ou escolher um servidor da lista"
          className="mt-3 w-full rounded-full border-2 border-[#38c8ff] bg-[#38c8ff]/15 px-8 py-4 text-lg font-black text-[#a8e2ff] transition active:scale-95"
        >
          👥 Multijogador — servidores e salas
        </button>
        <p className="mt-2 text-center text-sm font-bold text-white/70">
          Hospede um servidor pra galera entrar, entre com o código de um amigo
          ou escolha um servidor aberto na lista. E tem a placa pública do
          Modo Aberto, pra até 30 amebas!
        </p>

          </>
        )}

        {menuTab === "multi" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#38c8ff" }}>👥 Multijogador</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">
          Hospede um servidor pra galera entrar, entre com o código de um amigo
          ou escolha um servidor aberto na lista — até 4 amebas por partida.
        </p>

        {netStatusBadge("mt-3 text-center")}

        <label className="mt-5 block text-sm font-bold text-[#8fc7b8]" htmlFor="player-name-multi">
          Seu nome no jogo
        </label>
        <input
          {...FIELDS.createRoom.name}
          id="player-name-multi"
          value={name}
          onChange={(e) => {
            prefsDirtyRef.current.add("name");
            setName(e.target.value);
          }}
          onBlur={() => persistPreferences({ name: name.trim() })}
          placeholder="Ex.: Julio"
          autoComplete="off"
          className="mt-1.5 w-full rounded-2xl border border-[#38c8ff]/40 bg-black/35 px-4 py-3.5 text-lg font-bold text-white placeholder:text-white/35 focus:border-[#38c8ff] focus:outline-none"
        />

        {lobbyError && (
          <p role="alert" className="mt-3 rounded-2xl bg-[#5c1220]/70 px-4 py-3 text-center font-bold text-[#ffb3b3]">
            {lobbyError}
          </p>
        )}

        <h3 className="mt-6 text-sm font-black tracking-wide text-[#8fc7b8]">
          🖥️ HOSPEDAR UM SERVIDOR
        </h3>
        <section className="mt-2 rounded-3xl bg-black/28 p-4" aria-label="Hospedar um servidor">
          <label className="block text-sm font-bold text-[#8fc7b8]" htmlFor="server-name">
            Nome do servidor <span className="font-bold text-white/45">(opcional)</span>
          </label>
          <input
            {...FIELDS.createRoom.serverName}
            id="server-name"
            value={serverName}
            onChange={(e) => setServerName(e.target.value)}
            placeholder={`Sala do ${myName}`}
            autoComplete="off"
            className="mt-1.5 w-full rounded-2xl border border-white/25 bg-black/35 px-4 py-3 text-base font-bold text-white placeholder:text-white/35 focus:border-[#38c8ff] focus:outline-none"
          />

          <p className="mt-4 text-sm font-bold text-[#8fc7b8]">Dificuldade da partida</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Dificuldade do servidor">
            {DIFFICULTIES.map((d, i) => {
              const locked = i > maxDifficulty;
              const selected = selDifficulty === i;
              return (
                <button
                  key={d.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  aria-label={
                    locked
                      ? `${d.name}, bloqueada: feche no ${DIFFICULTIES[i - 1]?.name} para liberar`
                      : `Dificuldade ${d.name}`
                  }
                  onClick={() => {
                    setDifficulty(i);
                    prefsDirtyRef.current.add("difficulty");
                    persistPreferences({ difficulty: i });
                  }}
                  className={`rounded-full border-2 px-3.5 py-2 text-sm font-black transition active:scale-95 ${locked ? "opacity-45" : ""}`}
                  style={{
                    borderColor: selected ? d.color : "rgba(255,255,255,0.16)",
                    background: selected ? `${d.color}22` : "rgba(0,0,0,0.28)",
                    color: selected ? d.color : "rgba(255,255,255,0.8)",
                  }}
                >
                  {locked ? "🔒 " : cleared > i ? "🏆 " : ""}{d.name}
                </button>
              );
            })}
          </div>

          <p className="mt-4 text-sm font-bold text-[#8fc7b8]">Quem pode entrar?</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Visibilidade do servidor">
            <button
              type="button"
              role="radio"
              aria-checked={hostPublic}
              aria-label="Servidor público: aparece na lista de servidores para qualquer jogador entrar"
              onClick={() => setHostPublic(true)}
              className="rounded-2xl border-2 px-3 py-2.5 font-black transition active:scale-95"
              style={{
                borderColor: hostPublic ? "#38c8ff" : "rgba(255,255,255,0.16)",
                background: hostPublic ? "rgba(56,200,255,0.16)" : "rgba(0,0,0,0.28)",
                color: hostPublic ? "#a8e2ff" : "rgba(255,255,255,0.75)",
              }}
            >
              🌐 Público
              <span className="block text-xs font-bold opacity-80">aparece na lista abaixo</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!hostPublic}
              aria-label="Sala privada: só entra quem tiver o código"
              onClick={() => setHostPublic(false)}
              className="rounded-2xl border-2 px-3 py-2.5 font-black transition active:scale-95"
              style={{
                borderColor: !hostPublic ? "#ffc24d" : "rgba(255,255,255,0.16)",
                background: !hostPublic ? "rgba(255,194,77,0.14)" : "rgba(0,0,0,0.28)",
                color: !hostPublic ? "#ffc24d" : "rgba(255,255,255,0.75)",
              }}
            >
              🔒 Privado
              <span className="block text-xs font-bold opacity-80">só com o código</span>
            </button>
          </div>
          <p className="mt-2 text-sm font-bold text-white/65">
            {hostPublic
              ? "Seu servidor fica visível na lista enquanto você espera na sala — qualquer jogador pode entrar, sem precisar do código."
              : "Sua sala não aparece na lista. Você copia o código na sala e manda só pra quem você quer chamar."}
          </p>

          <button
            type="button"
            disabled={busy}
            onClick={() => void createRoom()}
            className="mt-3 w-full rounded-full bg-[#38c8ff] px-8 py-4 text-lg font-black text-[#04263b] transition active:scale-95 disabled:opacity-50"
          >
            {hostPublic ? "🖥️ Hospedar servidor público" : "🔒 Criar sala privada"}
          </button>
        </section>

        <h3 className="mt-6 text-sm font-black tracking-wide text-[#8fc7b8]">
          🔑 ENTRAR COM CÓDIGO
        </h3>
        <section className="mt-2 rounded-3xl bg-black/28 p-4" aria-label="Entrar com código">
          <div className="flex gap-2">
            <input
              {...FIELDS.joinRoom.code}
              aria-label="Código da sala"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="CÓDIGO"
              autoComplete="off"
              autoCapitalize="characters"
              className="min-w-0 flex-1 rounded-2xl border border-white/25 bg-black/35 px-4 py-3.5 text-center text-lg font-black tracking-[0.25em] text-white uppercase placeholder:text-white/30 focus:border-[#38c8ff] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void joinRoom()}
              className="rounded-2xl bg-[#38c8ff] px-6 py-3.5 text-lg font-black text-[#04263b] transition active:scale-95 disabled:opacity-50"
            >
              Entrar
            </button>
          </div>
          <p className="mt-2 text-sm font-bold text-white/65">
            Quem hospeda copia o código na sala dele e te manda — cola aqui e
            entra direto, sem procurar na lista.
          </p>
        </section>

        <div className="mt-6 flex items-center gap-3">
          <h3 className="text-sm font-black tracking-wide text-[#8fc7b8]">
            🌐 SERVIDORES ABERTOS
            {servers.data && servers.data.servers.length > 0
              ? ` · ${servers.data.servers.length} esperando jogador`
              : ""}
          </h3>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
          <button
            type="button"
            onClick={() => void servers.refetch()}
            disabled={servers.isFetching}
            aria-label="Atualizar lista de servidores"
            className="shrink-0 rounded-full border border-[#38c8ff]/60 px-3.5 py-1.5 text-sm font-black text-[#a8e2ff] transition active:scale-95 disabled:opacity-50"
          >
            {servers.isFetching ? "⏳ Atualizando…" : "🔄 Atualizar"}
          </button>
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">
          Gente hospedando agora, esperando companhia pra começar. A lista se
          atualiza sozinha a cada poucos segundos.
        </p>

        {servers.isPending ? (
          <p className="mt-3 rounded-3xl bg-black/28 px-4 py-6 text-center font-bold text-white/70" aria-live="polite">
            🔎 Procurando servidores abertos…
          </p>
        ) : servers.isError ? (
          <div className="mt-3 rounded-3xl bg-black/28 px-4 py-6 text-center">
            <p className="font-bold text-[#ffb3b3]">
              Não consegui carregar a lista de servidores agora.
            </p>
            <button
              type="button"
              onClick={() => void servers.refetch()}
              className="mt-3 rounded-full bg-[#38c8ff] px-6 py-2.5 font-black text-[#04263b] transition active:scale-95"
            >
              Tentar de novo
            </button>
          </div>
        ) : servers.data.servers.length === 0 ? (
          <div className="mt-3 rounded-3xl bg-black/28 px-4 py-6 text-center">
            <p className="text-3xl" aria-hidden="true">🫧</p>
            <p className="mt-1 font-black text-white/85">
              Nenhum servidor aberto agora
            </p>
            <p className="mt-1 text-sm font-bold text-white/65">
              A placa tá quietinha… Hospeda um servidor público aí em cima e
              seja o primeiro da lista — ou chama um amigo pelo código!
            </p>
          </div>
        ) : (
          <ul className="mt-3 space-y-2.5" aria-label="Lista de servidores abertos">
            {servers.data.servers.map((s) => {
              const diff = DIFFICULTIES[s.difficulty] ?? DIFFICULTIES[0]!;
              const copied = copiedServerCode === s.code;
              return (
                <li key={s.code} className="rounded-3xl bg-black/28 p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex shrink-0 -space-x-4" aria-hidden="true">
                      {s.players.map((pl, i) => (
                        <AmebaPreview
                          key={`${pl.name}-${i}`}
                          muts={{}}
                          colorIdx={pl.skin}
                          size={48}
                          accessory={pl.accessory}
                        />
                      ))}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-lg leading-tight font-black">
                        {s.serverName}
                        {s.isMine && <span className="text-[#38c8ff]"> (seu)</span>}
                      </p>
                      <p className="truncate text-sm font-bold text-white/65">
                        Anfitrião: {s.hostName}
                        {s.playerCount > 1
                          ? ` · na sala: ${s.players.map((pl) => pl.name).join(", ")}`
                          : " · esperando companhia"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs font-black">
                    <span
                      className="rounded-full border px-2.5 py-1"
                      style={{ color: diff.color, borderColor: diff.color }}
                    >
                      {diff.name}
                    </span>
                    <span className="rounded-full border border-white/25 px-2.5 py-1 text-white/85">
                      👥 {s.playerCount}/{s.maxPlayers} jogadores
                    </span>
                    <span className="rounded-full border border-white/25 px-2.5 py-1 text-white/85">
                      ⏳ esperando há{" "}
                      {s.waitingSeconds < 60
                        ? `${s.waitingSeconds}s`
                        : `${Math.floor(s.waitingSeconds / 60)}min`}
                    </span>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      aria-label={`Copiar código do servidor ${s.serverName}: ${s.code.split("").join(" ")}`}
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(s.code)
                          .then(() => setCopiedServerCode(s.code))
                          .catch(() => setCopiedServerCode(""));
                      }}
                      className="shrink-0 rounded-2xl border border-[#38c8ff]/60 px-4 py-3 font-black tracking-[0.18em] text-[#a8e2ff] transition active:scale-95"
                    >
                      {copied ? "✓ Copiado" : `📋 ${s.code}`}
                    </button>
                    <button
                      type="button"
                      disabled={busy || s.isMine}
                      onClick={() => void joinRoom(s.code)}
                      aria-label={
                        s.isMine
                          ? `Servidor ${s.serverName} é seu`
                          : `Entrar no servidor ${s.serverName}, do anfitrião ${s.hostName}, ${s.playerCount} de ${s.maxPlayers} jogadores, dificuldade ${diff.name}`
                      }
                      className="flex-1 rounded-2xl bg-[#38c8ff] px-6 py-3 text-lg font-black text-[#04263b] transition active:scale-95 disabled:opacity-50"
                    >
                      {s.isMine
                        ? "Seu servidor"
                        : s.alreadyIn
                          ? "Voltar pra sala"
                          : "Entrar ▶"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <h3 className="mt-6 text-sm font-black tracking-wide text-[#8fc7b8]">
          🌐 PLACA PÚBLICA
        </h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => void joinOpenArena()}
          className="mt-2 w-full rounded-full border-2 border-[#c792ff] bg-[#c792ff]/18 px-8 py-4 text-lg font-black text-[#e3ccff] transition active:scale-95 disabled:opacity-50"
        >
          🌐 Modo Aberto — placa pública (até 30)
          {servers.data && servers.data.arenaCount > 0
            ? ` · ${servers.data.arenaCount} ${servers.data.arenaCount === 1 ? "ameba" : "amebas"} lá agora`
            : ""}
        </button>
        <p className="mt-2 text-center text-sm font-bold text-white/70">
          Sem hordas e sem fim: comida farta brotando no chão, mobs pra farmar XP,
          PvP pra absorver os rivais e ranking ao vivo de quem está mais fidado.
          Bots completam a placa até 30 — chama a galera pelo link do jogo!
        </p>

          </>
        )}

        {menuTab === "talentos" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#c792ff" }}>🌳 Evolução permanente</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">Essência ✨ vira talento, e talento fica pra sempre.</p>

        <button
          type="button"
          onClick={() => setShowTalents(true)}
          aria-label="Abrir a árvore de talentos permanentes"
          className="rarity-glow mt-3 w-full rounded-full border-2 border-[#c792ff] bg-[#c792ff]/18 px-8 py-4 text-lg font-black text-[#e3ccff] transition active:scale-95"
          style={{ ["--rarity" as string]: "#c792ff" } as CSSProperties}
        >
          🌳 Árvore de Talentos — upgrades permanentes
        </button>
        <p className="mt-2 text-center text-sm font-bold text-white/70">
          ✨ {essence} de essência pra gastar · {myTalentPoints} pontos já investidos.
          Segunda Chance, Matador de Chefões, Mente Primordial e mais 21 talentos
          que ficam no seu personagem pra sempre.
        </p>
        {(DIFFICULTIES[selDifficulty] ?? DIFFICULTIES[0]!).recommendedTalents > myTalentPoints && (
          <p className="mt-2 rounded-2xl bg-[#c792ff]/14 px-4 py-2.5 text-center text-sm font-black text-[#e3ccff]">
            ⚠ Pro {(DIFFICULTIES[selDifficulty] ?? DIFFICULTIES[0]!).name}, o recomendado é
            ~{(DIFFICULTIES[selDifficulty] ?? DIFFICULTIES[0]!).recommendedTalents} pontos de
            talento — você tem {myTalentPoints}. Farmar essência nas dificuldades
            anteriores deixa as hordas finais bem mais saudáveis!
          </p>
        )}

          </>
        )}

        {menuTab === "skins" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#ff8ad8" }}>🎨 Sua ameba</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">Escolha a skin que vai pra placa com você.</p>
        {/* Skin selector */}
        <p className="mt-2 text-[13px] font-bold text-white/60">
          👹 {bossesTotal} chefões absorvidos no total — absorva mais pra liberar skins novas.
        </p>
        <p className="mt-1 text-[13px] font-bold text-white/60">
          As <span className="font-black text-[#ff4dd8]">míticas ★★★★★</span> têm efeito vivo:
          chamas, raios, anéis neon e luz se mexendo. Absorva chefões pra liberar!
        </p>
        <div className="mt-2 grid grid-cols-4 gap-2" role="radiogroup" aria-label="Skin da ameba">
          {SKINS.map((sk, i) => {
            const locked = !skinUnlocked(sk, cleared, bossesTotal);
            const selected = selSkin === i;
            const mythic = Boolean(sk.mythic);
            return (
              <button
                key={sk.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={locked}
                aria-label={
                  locked
                    ? `${sk.name}${mythic ? ", skin mítica com efeito animado" : ""}, bloqueada: ${sk.unlockText}`
                    : `${sk.name}${mythic ? ", skin mítica com efeito animado" : ""}`
                }
                title={locked ? sk.unlockText : sk.name}
                onClick={() => {
                  setSkin(i);
                  prefsDirtyRef.current.add("skin");
                  persistPreferences({ skin: i });
                }}
                className={`flex flex-col items-center rounded-3xl border-2 px-1 py-2 transition active:scale-95 ${
                  locked && !mythic ? "opacity-50 saturate-0" : locked ? "opacity-80" : ""
                } ${mythic ? "rarity-glow rarity-shine" : ""}`}
                style={
                  {
                    borderColor: selected || mythic ? sk.body : "rgba(255,255,255,0.14)",
                    background: selected
                      ? `${sk.body}30`
                      : mythic
                        ? `linear-gradient(165deg, ${sk.body}30, rgba(0,0,0,0.42) 60%)`
                        : "rgba(0,0,0,0.28)",
                    "--rarity": sk.body,
                  } as CSSProperties
                }
              >
                {mythic && (
                  <span className="mythic-hue rounded-full border border-[#ff4dd8] bg-[#ff4dd8]/20 px-1.5 py-px text-[8px] font-black tracking-widest text-[#ffb3ec] uppercase">
                    ★★★★★ Mítica
                  </span>
                )}
                <AmebaPreview
                  muts={{ garra: 1, olho: 1 }}
                  colorIdx={i}
                  size={mythic ? 64 : 56}
                  animate={!locked || mythic}
                />
                <span className="mt-0.5 text-center text-[10px] leading-tight font-black text-white/90">
                  {locked ? "🔒 " : ""}{sk.name}
                </span>
                {locked && (
                  <span className="text-center text-[9px] leading-tight text-white/55">{sk.unlockText}</span>
                )}
              </button>
            );
          })}
        </div>


          </>
        )}

        {menuTab === "loja" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#ffc24d" }}>🛍️ Loja</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">Moedas das partidas viram estilo: do básico ao mítico ★★★★★.</p>
        {/* Accessory shop: coins from runs buy silly cosmetics */}
        <section className="mt-3" aria-label="Lojinha de acessórios">
          <div className="flex flex-wrap items-end justify-end gap-2">
            <span className="rounded-full border border-[#ffc24d]/50 bg-[#ffc24d]/12 px-3 py-1 font-black text-[#ffc24d]">
              🪙 {coins} moedas
            </span>
          </div>
          <p className="mt-1 text-sm text-[#8fc7b8]">
            Absorva inimigos pra ganhar moedas e vista sua ameba: do básico ao{" "}
            <strong className="text-[#ff4dd8]">mítico ★★★★★</strong>, com asas de fênix
            flamejantes, anel neon futurista e cristais orbitando. É só estilo, sem mudar a força.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Filtrar por raridade">
            {[{ id: "todos" as const, name: "Todos", color: "#e6fff5" }, ...RARITIES].map((r) => {
              const selected = shopFilter === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setShopFilter(r.id)}
                  className="rounded-full border-2 px-3.5 py-1.5 text-sm font-black transition active:scale-95"
                  style={{
                    borderColor: selected ? r.color : "rgba(255,255,255,0.16)",
                    color: r.color,
                    background: selected ? `${r.color}22` : "rgba(0,0,0,0.28)",
                  }}
                >
                  {r.name}
                  {r.id !== "todos" && (
                    <span className="opacity-70">
                      {" "}({ACCESSORIES.filter((a) => a.rarity === r.id).length})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {shopMsg && (
            <p role="status" className="mt-3 rounded-2xl bg-black/35 px-4 py-2.5 text-center font-bold text-[#ffe9a8]">
              {shopMsg}
            </p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {ACCESSORIES.filter((a) => shopFilter === "todos" || a.rarity === shopFilter).map((a) => {
              const rarity = RARITIES.find((r) => r.id === a.rarity) ?? RARITIES[0]!;
              const owned = ownedAccessories.includes(a.id);
              const equipped = equippedAccessory === a.id;
              const afford = coins >= a.price;
              const stars = RARITIES.findIndex((r) => r.id === a.rarity) + 1;
              const fancy = a.rarity === "lendario" || a.rarity === "mitico";
              return (
                <div
                  key={a.id}
                  className={`flex flex-col items-center rounded-[1.6rem] border bg-black/28 px-2.5 py-3 text-center ${
                    fancy ? "rarity-glow rarity-shine" : ""
                  } ${equipped ? "ring-2 ring-white/70" : ""}`}
                  style={
                    {
                      borderColor: rarity.color,
                      borderWidth: stars >= 3 ? 3 : 2,
                      background: `linear-gradient(165deg, ${rarity.color}26, rgba(4,20,28,0.96) 58%)`,
                      "--rarity": rarity.color,
                    } as CSSProperties
                  }
                >
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[9px] font-black tracking-widest uppercase ${
                      a.rarity === "mitico" ? "mythic-hue" : ""
                    }`}
                    style={{
                      borderColor: rarity.color,
                      color: rarity.color,
                      background: `${rarity.color}22`,
                    }}
                  >
                    {"★".repeat(stars)} {rarity.name}
                  </span>
                  <AmebaPreview
                    muts={{}}
                    colorIdx={selSkin}
                    size={88}
                    animate={fancy}
                    accessory={a.id}
                  />
                  <div className="mt-0.5 text-sm leading-tight font-black text-white/95">{a.name}</div>
                  <div className="mt-0.5 text-[11px] leading-tight font-bold text-white/55">
                    {a.tagline}
                  </div>
                  {!owned && !afford && (
                    <div className="mt-1 text-[11px] font-black text-[#ffb3b3]">
                      faltam 🪙 {a.price - coins}
                    </div>
                  )}
                  {equipped ? (
                    <button
                      type="button"
                      aria-label={`Tirar ${a.name}`}
                      disabled={equipAccessory.isPending}
                      onClick={() => equipAccessory.mutate({ clientId, accessoryId: null })}
                      className="mt-2.5 w-full rounded-full px-2 py-2 text-[13px] font-black text-[#03251b] transition active:scale-95 disabled:opacity-50"
                      style={{ background: rarity.color }}
                    >
                      ✓ Vestindo · tirar
                    </button>
                  ) : owned ? (
                    <button
                      type="button"
                      aria-label={`Vestir ${a.name}`}
                      disabled={equipAccessory.isPending}
                      onClick={() => equipAccessory.mutate({ clientId, accessoryId: a.id })}
                      className="mt-2.5 w-full rounded-full border-2 px-2 py-2 text-[13px] font-black transition active:scale-95 disabled:opacity-50"
                      style={{ borderColor: rarity.color, color: rarity.color }}
                    >
                      Vestir
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Comprar ${a.name} por ${a.price} moedas${afford ? "" : `, faltam ${a.price - coins}`}`}
                      disabled={buyAccessory.isPending}
                      onClick={() => {
                        if (!afford) {
                          setShopMsg(
                            `Faltam ${a.price - coins} moedas pra ${a.name}. Absorve mais uns bichos! 🪙`,
                          );
                          return;
                        }
                        buyAccessory.mutate({ clientId, accessoryId: a.id });
                      }}
                      className={`mt-2.5 w-full rounded-full px-2 py-2 text-[13px] font-black transition active:scale-95 disabled:opacity-50 ${
                        afford
                          ? "bg-[#ffc24d] text-[#3a2703]"
                          : "bg-white/12 text-white/55"
                      }`}
                    >
                      🪙 {a.price}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>


          </>
        )}

        {menuTab === "compendio" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#ffe9a8" }}>📖 Compêndio</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">Tudo que existe no jogo, sem segredo.</p>
        <section className="mt-3 rounded-3xl border-2 border-[#ffc24d]/60 bg-black/28 p-5 text-center" aria-label="Compêndio da placa">
          <p className="text-[15px] leading-snug text-[#c8ece0]">
            {MUTATIONS.length} mutações + {ACTIVES.length} habilidades ativas + {PASSIVES.length}{" "}
            passivas, {SYNERGIES.length} combos e o bestiário completo — com raridade
            (comum ★ até mítico ★★★★★), o que está bloqueado e como liberar.
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5" aria-hidden="true">
            {POWER_RARITIES.map((r) => (
              <span
                key={r.id}
                className="rounded-full border px-2.5 py-1 text-[11px] font-black tracking-widest uppercase"
                style={{ borderColor: r.color, color: r.color, background: `${r.color}1f` }}
              >
                {"★".repeat(r.stars)} {r.name}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowCompendium(true)}
            aria-label="Abrir o compêndio da placa"
            className="mt-4 w-full rounded-full bg-[#ffc24d] px-8 py-3.5 text-lg font-black text-[#3a2703] transition active:scale-95"
          >
            Abrir o compêndio 📖
          </button>
        </section>


          </>
        )}

        {menuTab === "ranking" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#38c8ff" }}>🏆 Ranking</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">Quem chegou mais longe na placa?</p>
        {/* Ranking: everyone's best runs, right on the home screen */}
        <section className="mt-3" aria-label="Ranking das melhores partidas">
          <p className="text-sm text-[#8fc7b8]">
            A comunidade inteira disputando: quem chega na horda mais alta?
            Passou da 20, é modo infinito. Bate aí, se conseguir.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Filtrar ranking por modo">
            {(
              [
                { id: "all", name: "🌎 Todo mundo" },
                { id: "solo", name: "🧫 Solo" },
                { id: "coop", name: "👥 Com amigos" },
              ] as const
            ).map((m) => {
              const selected = rankMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setRankMode(m.id)}
                  className={`rounded-full border-2 px-3.5 py-1.5 text-sm font-black transition active:scale-95 ${
                    selected
                      ? "border-[#38c8ff] bg-[#38c8ff]/18 text-[#a8e2ff]"
                      : "border-white/16 bg-black/28 text-white/75"
                  }`}
                >
                  {m.name}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Ordenar ranking por">
            {(
              [
                { id: "wave", name: "🌊 Horda" },
                { id: "seconds", name: "⏱ Tempo" },
                { id: "kills", name: "🦠 Absorvidos" },
                { id: "level", name: "🧬 Nível" },
                { id: "bosses", name: "👹 Chefões" },
              ] as const
            ).map((s) => {
              const selected = rankSort === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setRankSort(s.id)}
                  className={`rounded-full border-2 px-3.5 py-1.5 text-sm font-black transition active:scale-95 ${
                    selected
                      ? "border-[#ffc24d] bg-[#ffc24d]/18 text-[#ffc24d]"
                      : "border-white/16 bg-black/28 text-white/75"
                  }`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
          {records.data && records.data.records.length > 0 ? (
            <ol className="mt-3 space-y-1.5">
              {records.data.records.map((r, i) => {
                const medal = ["🥇", "🥈", "🥉"][i] ?? `${i + 1}º`;
                const headline =
                  rankSort === "wave"
                    ? r.wave > 0 ? `🌊 ${r.wave}${r.wave > TOTAL_WAVES ? " ∞" : ""}` : "🌊 —"
                    : rankSort === "seconds"
                      ? formatTime(r.seconds)
                      : rankSort === "kills"
                        ? `${r.kills}`
                        : rankSort === "level"
                          ? `Nv ${r.level}`
                          : `${r.bosses}`;
                return (
                  <li
                    key={r.id}
                    className={`flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-sm ${
                      r.isMine
                        ? "border border-[#2ee6a8]/60 bg-[#2ee6a8]/12"
                        : "bg-black/28"
                    }`}
                  >
                    <span className="w-8 shrink-0 text-center font-black text-[#ffc24d]">{medal}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">
                        {r.name}
                        {r.isMine ? <span className="text-[#2ee6a8]"> (você)</span> : null}
                        {r.victory ? " 🏆" : ""}
                      </span>
                      <span className="block text-xs text-[#8fc7b8]">
                        {(DIFFICULTIES[r.difficulty] ?? DIFFICULTIES[0]!).name}
                        {r.mode === "coop" ? " · com amigos" : " · solo"}
                        {r.wave > 0 ? ` · horda ${r.wave}${r.wave > TOTAL_WAVES ? " ∞" : ""}` : ""}
                        {" · "}{formatTime(r.seconds)} · {r.kills} absorvidos · Nv {r.level} ·{" "}
                        {r.bosses} {r.bosses === 1 ? "chefão" : "chefões"}
                      </span>
                    </span>
                    <span className="shrink-0 text-base font-black tabular-nums text-[#ffc24d]">
                      {headline}
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-3 rounded-2xl bg-black/28 px-4 py-3.5 text-center font-bold text-[#8fc7b8]">
              Nenhum recorde ainda. Joga uma partida e inaugura o ranking! 🏆
            </p>
          )}
        </section>


          </>
        )}

        {menuTab === "progresso" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#2ee6a8" }}>📱 Seu progresso</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">Um código fixo seu, progresso salvo automaticamente.</p>
        <section className="mt-3 rounded-3xl border border-[#2ee6a8]/35 bg-black/28 p-5" aria-label="Sua conta e seu progresso">
          {progress.data?.signedIn ? (
            <>
              <p className="text-[15px] leading-snug text-[#c8ece0]">
                ✅ <strong>Você está na sua conta.</strong> Moedas, essência,
                talentos, acessórios, skins e dificuldades liberadas ficam
                salvos automaticamente enquanto você joga — não precisa
                fazer nada.
              </p>
              <p className="mt-3 text-sm font-bold text-white/60">
                Seu código fixo de acesso (ele nunca muda):
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span
                  className="select-text rounded-2xl bg-black/45 px-4 py-3 font-mono text-lg font-black tracking-widest text-[#2ee6a8]"
                  aria-label={`Seu código fixo de acesso: ${(progress.data?.code ?? "").split("").join(" ")}`}
                >
                  {progress.data?.code ?? "Gerando…"}
                </span>
                <button
                  type="button"
                  className="rounded-full bg-[#2ee6a8] px-4 py-2.5 text-sm font-black text-[#03251b] active:scale-95 disabled:opacity-40"
                  aria-label="Copiar meu código fixo de acesso"
                  disabled={!progress.data?.code}
                  onClick={() => {
                    const code = progress.data?.code;
                    if (!code) return;
                    const done = () => {
                      setAccessCopied(true);
                      setTimeout(() => setAccessCopied(false), 2200);
                    };
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(code).then(done).catch(() =>
                        setLoginMsg("Não consegui copiar sozinho — segura o dedo em cima do código e copia na mão, ele é curtinho."),
                      );
                    } else {
                      setLoginMsg("Segura o dedo em cima do código e copia na mão, ele é curtinho.");
                    }
                  }}
                >
                  {accessCopied ? "Copiado! ✓" : "📋 Copiar"}
                </button>
                {clientId.startsWith("acct:") && (
                  <button
                    type="button"
                    className="rounded-full border border-white/30 px-4 py-2.5 text-sm font-black text-white/80 active:scale-95"
                    aria-label="Sair da conta neste aparelho"
                    onClick={() => {
                      prefsHydratedRef.current = false;
                      prefsDirtyRef.current.clear();
                      try {
                        window.localStorage.removeItem(ACCOUNT_KEY);
                      } catch {
                        /* sem armazenamento: nada a esquecer */
                      }
                      setClientId(getClientId());
                      setLoginMsg("Você saiu da conta neste aparelho. Seu progresso continua salvo — é só entrar com seu código de novo.");
                      queryClient.invalidateQueries({ queryKey: ["progress"] });
                      queryClient.invalidateQueries({ queryKey: ["records"] });
                    }}
                  >
                    Sair
                  </button>
                )}
              </div>
              <p className="mt-2.5 text-[15px] leading-snug text-[#c8ece0]">
                No <strong>navegador</strong> ou em outro aparelho, abre a aba{" "}
                <strong>Progresso</strong> e <strong>entra com esse mesmo
                código</strong>: você cai na sua conta e o progresso que
                já estava salvo lá volta na hora. Guarda ele só pra você, tá? Quem tem o
                código entra na sua conta.
              </p>
            </>
          ) : (
            <p className="text-[15px] leading-snug text-[#c8ece0]">
              Você está jogando <strong>sem conta</strong> neste aparelho.
              Já tem seu código fixo? Entra com ele aqui embaixo e seu
              progresso salvo volta na hora. Ainda não tem? O código desta
              sessão é{" "}
              <strong className="select-text font-mono tracking-widest text-[#2ee6a8]">
                {progress.data?.code ?? "…"}
              </strong>{" "}
              — anota ele: é com ele que você entra da próxima vez.
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input
              {...FIELDS.loginWithCode.code}
              value={loginCode}
              onChange={(e) => setLoginCode(e.target.value.toUpperCase())}
              placeholder="Seu código fixo (AMEBA-XXXX-XXXX)"
              aria-label="Seu código fixo de acesso"
              autoCapitalize="characters"
              autoCorrect="off"
              className="min-w-0 basis-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold tracking-widest text-white placeholder:text-white/35 sm:basis-auto sm:flex-1"
            />
            <button
              type="button"
              disabled={loginWithCode.isPending || loginCode.trim().length < 6}
              className="rounded-full bg-[#2ee6a8] px-5 py-2.5 text-sm font-black text-[#03251b] active:scale-95 disabled:opacity-40"
              aria-label="Entrar com meu código fixo"
              onClick={() => {
                setLoginMsg("");
                loginWithCode.mutate({ clientId, code: loginCode.trim() });
              }}
            >
              {loginWithCode.isPending ? "Entrando…" : "🔑 Entrar"}
            </button>
          </div>
          {loginMsg && <p className="mt-2.5 text-sm font-bold text-[#ffe9b3]">{loginMsg}</p>}

          <div className="mt-5 border-t border-white/10 pt-4">
            <h3 className="text-base font-black text-[#ffc24d]">🔄 Trocou de lugar? Sincroniza</h3>
            <p className="mt-1.5 text-[15px] leading-snug text-[#c8ece0]">
              Sendo bem direto: esta versão do jogo guarda seu progresso
              no <strong>servidor</strong> e também deixa uma{" "}
              <strong>cópia neste navegador</strong> — se o servidor
              reiniciar e perder os dados, o jogo restaura seu progresso
              sozinho a partir dessa cópia. Já o jogo no{" "}
              <strong>Muse</strong> guarda o progresso em outro lugar,
              então entre lá e aqui ele não se sincroniza sozinho. O que dá pra fazer (e é o que
              o jogo faz): seu <strong>código fixo</strong> te coloca na
              sua conta em cada lugar, com o progresso salvo
              automaticamente onde você estiver jogando. Só quando você{" "}
              <strong>trocar de lugar</strong> e quiser trazer o que ganhou
              lá, usa o <strong>código de sincronização</strong> comprido:
              copia aqui, cola lá embaixo no outro lugar (ou o
              contrário). Ele junta o melhor dos dois lados, nunca apaga
              nada, e seu código fixo continua o mesmo.
            </p>
            <div className="mt-3">
              <div
                ref={saveCodeRef}
                role="textbox"
                aria-readonly="true"
                aria-label="Seu código de sincronização"
                tabIndex={0}
                onClick={() => {
                  const el = saveCodeRef.current;
                  const sel = window.getSelection();
                  if (el && sel) {
                    const range = document.createRange();
                    range.selectNodeContents(el);
                    sel.removeAllRanges();
                    sel.addRange(range);
                  }
                }}
                className="max-h-28 w-full select-text overflow-y-auto break-all rounded-2xl bg-black/45 px-4 py-3 font-mono text-xs font-bold leading-relaxed tracking-wider text-[#ffc24d]"
              >
                {progress.data?.saveCode ?? "Gerando seu código…"}
              </div>
              <button
                type="button"
                className="mt-2 rounded-full border-2 border-[#ffc24d] px-4 py-2.5 text-sm font-black text-[#ffc24d] active:scale-95 disabled:opacity-40"
                aria-label="Copiar meu código de sincronização"
                disabled={!progress.data?.saveCode}
                onClick={() => {
                  const code = progress.data?.saveCode;
                  if (!code) return;
                  const done = () => {
                    setCodeCopied(true);
                    setTimeout(() => setCodeCopied(false), 2200);
                  };
                  const fallback = () => {
                    const el = saveCodeRef.current;
                    if (el) {
                      const sel = window.getSelection();
                      if (sel) {
                        const range = document.createRange();
                        range.selectNodeContents(el);
                        sel.removeAllRanges();
                        sel.addRange(range);
                      }
                      try {
                        if (document.execCommand("copy")) {
                          done();
                          return;
                        }
                      } catch {
                        // cai pra mensagem abaixo
                      }
                    }
                    setClaimMsg("Não consegui copiar sozinho — segura o dedo em cima do código, seleciona tudo e copia na mão.");
                  };
                  if (navigator.clipboard?.writeText) {
                    void navigator.clipboard.writeText(code).then(done).catch(fallback);
                  } else {
                    fallback();
                  }
                }}
              >
                {codeCopied ? "Copiado! ✓" : "📋 Copiar código de sincronização"}
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <input
                {...FIELDS.claimProgress.code}
                value={claimCode}
                onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
                placeholder="Cola o código de sincronização aqui (AMEBA2-…)"
                aria-label="Código de sincronização do outro lugar"
                autoCapitalize="characters"
                autoCorrect="off"
                className="min-w-0 basis-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold tracking-widest text-white placeholder:text-white/35 sm:basis-auto sm:flex-1"
              />
              <button
                type="button"
                disabled={claimProgress.isPending || claimCode.trim().length < 6}
                className="rounded-full border-2 border-[#ffc24d] px-4 py-2.5 text-sm font-black text-[#ffc24d] active:scale-95 disabled:opacity-40"
                aria-label="Sincronizar meu progresso deste código"
                onClick={() => {
                  setClaimMsg("");
                  claimProgress.mutate({ clientId, code: claimCode.trim() });
                }}
              >
                {claimProgress.isPending ? "Sincronizando…" : "Sincronizar"}
              </button>
            </div>
            {claimMsg && <p className="mt-2.5 text-sm font-bold text-[#ffe9b3]">{claimMsg}</p>}
          </div>
        </section>


          </>
        )}

        {menuTab === "ajuda" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#e6fff5" }}>❓ Como jogar</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">O manual da placa, rapidinho.</p>
        <section className="mt-3 rounded-3xl bg-black/28 p-5" aria-label="Como jogar">
          <ul className="space-y-2 text-[15px] leading-snug text-[#c8ece0]">
            <li>🕹️ <strong>Arraste o dedo</strong> para nadar. No computador: WASD ou setas.</li>
            <li>💨 O botão de <strong>impulso</strong> te tira de encrenca (espaço no teclado).</li>
            <li>⏸️ A tela de jogo fica limpa: seus <strong>poderes e passivas</strong> moram no <strong>pause</strong> (botão ⏸️, ou Esc/P no teclado). Lá você vê seus <strong>status</strong> — vida, dano, velocidade, crítico… — e o <strong>ícone de cada poder e passiva</strong> da build; toca num ícone pra ver o que ele faz e em que nível está — e dá até pra <strong>vender nível de passiva</strong> ali, recuperando metade das moedas pra remontar a build.</li>
            <li>🧬 Absorva o <strong className="text-[#ffc24d]">DNA dourado</strong> e escolha evoluções: são <strong>{MUTATIONS.length} mutações</strong> — amebinhas orbitando, braço musculoso (um braço, depois dois, depois fortão com raios!), aura de fogo, gelo que congela, vento que empurra, olho laser, bumerangue, ovos explosivos, chuva de meteoros, nuvem de tempestade, flor com borboletas… tudo aparece no seu corpo e <strong>cresce a cada nível</strong>. No <strong className="text-[#ffc24d]">nível máximo</strong> o poder ganha animação especial: raios, chamas, vento, pétalas, neve. E os poderes das últimas partidas descansam, pra cada partida ser diferente.</li>
            <li>🌊 São <strong>20 hordas</strong> por dificuldade, cada uma mais forte, com bichos novos entrando conforme você avança: vírus, sanguessuga que drena, fantasma quase invisível, água-viva elétrica, caracol blindado (veneno e fogo derretem a casca), protetor que escuda os amigos, hidra que se divide, artilheiro que joga bombas, rotífero que te puxa e bacteriófago que teleporta. E cada dificuldade acima do Normal estreia <strong>2 bichos próprios</strong>: ouriço de sílica e lampreia relâmpago no Difícil, medusa do abismo e escaravelho blindado no Pesadelo, salamandra de lava e espectro faminto no Inferno, kraken microscópico e serafim corrompido no Apocalipse — e acima dele ainda tem <strong>Extinção</strong> e <strong>Fim da Evolução</strong>, onde a placa corrompe todo mundo: elites coroados bem mais frequentes e sua cura rende bem menos. Da horda 11 em diante aparecem <strong className="text-[#ffc24d]">elites coroados</strong>: valem uma fortuna. Tudo no <strong>📖 Compêndio</strong> do menu!</li>
            <li>🎯 <strong>Nada de ficar rodando no centro:</strong> três bichos foram feitos pra quebrar esse ciclo — a <strong className="text-[#e8a8ff]">incubadora viva</strong> fica parada chocando filhotes (vá até ela matar a mãe, senão a placa enche), o <strong className="text-[#7ae0ff]">atirador fujão</strong> atira de longe e corre pros cantos da placa (persiga e encurrale: ele cansa) e o <strong className="text-[#ff9a3c]">pavio vivo</strong> corre atrás de você aceso e explode (mate antes ou saia do raio). No minimapa eles têm cor própria: roxo, ciano e laranja.</li>
            <li>🩸 <strong>Roubo de vida e regeneração têm teto:</strong> presas vampíricas, vampirismo e regen ajudam a segurar a barra, mas não enchem ela sozinhos — e nas dificuldades altas a cura rende menos ainda. Sustento é apoio, não imortalidade: desviar continua sendo a melhor defesa.</li>
            <li>👹 A cada 5 hordas, um <strong>chefão diferente</strong>: o Macrófago Gigante (5), o Leviatã Microscópico (10), a Matriarca dos Esporos (15) e o Devorador Primordial (20) — que enfurece quando está quase caindo. Venceu a 20? Você pode continuar nas <strong>hordas infinitas</strong> 21, 22, 23… até onde sua evolução aguentar.</li>
            <li>🛍️ <strong>Poder e passiva são coisas separadas:</strong> subiu de nível com DNA, escolhe <strong>poder</strong> (o que cresce no corpo e bate). Terminou a horda, abre a <strong>lojinha</strong>: ela sorteia <strong>3 passivas</strong> de um catálogo de <strong>30</strong> (comum, raro, épico, lendário e até mítico) pra você comprar com as moedas coletadas — vida, dano, velocidade, armadura, ímã, crítico, vampirismo… Não curtiu as 3? <strong>🎲 Roleta!</strong> A primeira roleta de cada horda é <strong>grátis</strong>; as seguintes custam moedas e o preço sobe a cada roleta. Comprar uma passiva repõe o espaço com outra sorteada. O que sobrar de moeda vai pra carteira de acessórios.</li>
            <li>💚 Machucou? Pegue as <strong className="text-[#3ce88a]">gotas verdes de cura</strong> que nascem no chão e caem dos bichos absorvidos — elas recuperam sua vida na hora.</li>
            <li>🪙 Cada inimigo absorvido dá <strong className="text-[#ffc24d]">moedas</strong> (chefão e vitória dão bônus!). Gaste na <strong>lojinha</strong> em acessórios: óculos escuros, auréola, asinhas, coroa de diamante… e a categoria <strong className="text-[#ff4dd8]">mítica ★★★★★</strong>: asas de fênix flamejantes, anel neon futurista, coroa da tempestade com raios, auréola do eclipse, manto da galáxia e cristais eternos orbitando — tudo animado!</li>
            <li>⭐ <strong>Raridade dos poderes:</strong> cada carta de evolução e passiva da lojinha mostra a raridade — <strong>comum ★, raro ★★, épico ★★★, lendário ★★★★ e mítico ★★★★★</strong>. Mais estrelas = poder mais forte e mais raro de aparecer. Se vier um mítico, pega sem pensar!</li>
            <li>✨ <strong>Skins míticas</strong> têm efeito vivo: Fênix Primordial em chamas, Neon Futurista com anéis de luz, Tempestade Viva com raios, Cosmos Infinito, Aurora Celestial e Gelo &amp; Fogo Eterno. Liberam absorvendo chefões ao longo das partidas.</li>
            <li>🗺️ Cada dificuldade tem <strong>4 mapas</strong> que alternam a cada partida — da Lagoa Azul ao Abismo Violeta.</li>
            <li>🧭 O <strong>minimapa</strong> no canto mostra a placa inteira: 🔴 bichos (chefão piscando em rosa, elite com anel dourado, incubadora roxa, fujão ciano, pavio laranja pulsante), 🟡 comida/DNA, ✚ verde é vida, 🔵 parceiros e rivais — e você é o ponto verde com setinha.</li>
            <li>🌐 <strong>Modo Aberto:</strong> uma placa pública gigante pra até <strong>30 amebas</strong>, sem hordas e sem fim. Comida spawna no chão o tempo todo (e de vez em quando tem floração de nutrientes!), mobs infinitos pra matar e coletar XP, e <strong>PvP</strong>: encostou, mordeu — quem está maior morde mais forte. Morreu, seu corpo vira comida e você renasce como bolinha. O <strong>ranking ao vivo</strong> mostra quem está mais fidado, e segurar o <strong>turbo</strong> acelera gastando seu tamanho. Bots completam a placa quando falta gente de verdade.</li>
            <li>⚡ Algumas escolhas são <strong>habilidades ativas</strong> com botão próprio (até 4 por partida): cura, gosma, rugido, bolha, explosão celular, salto quântico que teleporta, fúria, vórtice que suga todo mundo, zero absoluto que congela tudo e chamada do enxame. No teclado: Q, E, R, F.</li>
            <li>★ Combine poderes para ativar <strong className="text-[#ffc24d]">combos</strong>: espinhos + toxina, flagelo + garra, cauda + veneno, tentáculos + elétrico…</li>
            <li>🏆 <strong>Feche a dificuldade</strong> vencendo as 20 hordas e o chefão final: libera a próxima dificuldade, skins novas e poderes bloqueados — com recompensa de DNA maior. Skins também destravam absorvendo chefões ao longo das partidas.</li>
            <li>⚠ Cuidado: os bichos também têm habilidades. Se um <strong className="text-[#ff8a8a]">tremer com um !</strong>, ele vai investir ou explodir — desvie!</li>
            <li>🌳 <strong>Árvore de talentos (permanente!):</strong> no fim de cada partida você ganha <strong className="text-[#e3ccff]">✨ Essência Primordial</strong> — hordas, absorvidos, chefões e vitória contam, e dificuldade maior multiplica. Gaste na árvore do menu: <strong>24 talentos em 4 ramos</strong> (Corpo, Predação, Mobilidade e Evolução), cada um fechando com um talento lendário tipo <strong>Segunda Chance</strong>, <strong>Matador de Chefões</strong> e <strong>Mente Primordial</strong>. Eles valem pra sempre, em toda partida — e as dificuldades acima do Normal foram feitas contando com eles, então invista antes de encarar as hordas finais do Pesadelo pra cima. Mudou de ideia? O reset devolve toda a essência.</li>
            <li>👥 <strong>Com amigos é melhor:</strong> na aba <strong>Multijogador</strong> você hospeda um <strong>servidor público</strong> (aparece na lista pra qualquer jogador entrar) ou uma <strong>sala privada</strong> (só com o código, que você copia na sala e manda pros amigos) — até <strong>4 jogadores</strong>, cada um no seu celular ou computador, de qualquer lugar. Também dá pra entrar direto num servidor da <strong>lista de servidores abertos</strong> ou colar o código de um amigo. Se um cair, um parceiro revive ficando perto. Quantidade de bichos, DNA e moedas se ajustam ao tamanho do grupo, e o <strong>ranking da placa</strong> mostra quem chegou mais longe, solo ou em equipe.</li>
          </ul>
        </section>
          </>
        )}
      </main>
      {showTalents && (
        <Talents
          essence={essence}
          talents={myTalents}
          msg={talentMsg}
          buying={buyTalent.isPending || resetTalents.isPending}
          onBuy={(talentId) => {
            setTalentMsg("");
            buyTalent.mutate({ clientId, talentId });
          }}
          onReset={() => {
            setTalentMsg("");
            resetTalents.mutate({ clientId });
          }}
          onClose={() => setShowTalents(false)}
        />
      )}
      {showCompendium && (
        <Compendium
          cleared={cleared}
          skinIdx={selSkin}
          onClose={() => setShowCompendium(false)}
        />
      )}
    </div>
  );
}
