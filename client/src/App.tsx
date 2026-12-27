import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { tr, tf, useLang, setLang, getLang, numLocale, type Lang } from "./i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  getAuthState,
  linkAccountCode,
  loginAccount,
  logoutAccount,
  registerAccount,
  type AuthState,
} from "./api";
import {
  ACCESSORIES,
  ACCESSORIES_RETIRED,
  equippedIds,
  withAccessorySlot, ACTIVES,
  ACTIVE_BY_ID,
  BOSSES,
  DIFFICULTIES,
  LOCKED_BY,
  MAPS,
  MAP_POOLS,
  MODIFIERS,
  MUTATIONS,
  MUTATION_BY_ID,
  PASSIVES,
  PASSIVE_BY_ID,
  PETRI_EVENT_BY_ID,
  POWER_RARITIES, STRAINS,
  SIGNAL_DEFS,
  SYNERGIES,
  TALENT_BY_ID,
  TOTAL_WAVES,
  FREE_CHOICE_REROLLS, MAX_BANS, PITY_LIMIT, SHOP_PITY_LIMIT,
  banPower, choiceRerollPrice, chooseEvent, deserialize as deserializeGame,
  isBossWave, passivePrice, passiveSellValue, rerollChoice, rerollPrice, rerollShop,
  seedForDay, skipEvent,
  potionPrice, powerRarityDef,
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
  ESSENCE_DIFFICULTY_MUL,
  FRAGMENT_ITEMS,
  ACCESSORY_BY_ID,
  fragmentAccessoryIdForDate,
  shopCoinsCredited,
  shopCoinsForCampaign,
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
  type PowerRarity, type SignalKind
} from "./game";
import { drawScene, setRenderOptions } from "./render";
import {
  RelayClient,
  RelayError,
  relayErrorText,
  type RelayHandlers,
} from "./relay";
import { AmebaPreview } from "./previews";
import { bodyPartLabel } from "./modelo";
import { PowerIcon, PowerSprite, SpriteImg } from "./sprite-dom";
import "./fonts";
import menuBgTall from "./assets/menu-bg-tall.webp";
import menuBgWide from "./assets/menu-bg-wide.webp";
import { Compendium } from "./Compendium";
import { ProfileView } from "./profile";
import { Talents } from "./Talents";
import {
  NEWS,
  WEEKLY_TIERS,
  WEEKLY_TOTAL_FRAGMENTS,
  shareBuildCard,
  weekKeyOf,
  weeklyModifiers,
} from "./community";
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
  | "compendio" | "ranking" | "perfil" | "progresso" | "novidades" | "ajuda";

const MENU_TABS: { id: MenuTab; icon: string; label: string; color: string }[] = [
  { id: "jogar", icon: "🎮", label: "Jogar", color: "#2ee6a8" },
  { id: "multi", icon: "👥", label: "Multijogador", color: "#38c8ff" },
  { id: "talentos", icon: "🌳", label: "Talentos", color: "#c792ff" },
  { id: "skins", icon: "🎩", label: "Acessórios", color: "#ff8ad8" },
  { id: "loja", icon: "🛍️", label: "Loja", color: "#ffc24d" },
  { id: "compendio", icon: "📖", label: "Compêndio", color: "#ffe9a8" },
  { id: "ranking", icon: "🏆", label: "Ranking", color: "#38c8ff" },
  { id: "perfil", icon: "🏅", label: "Perfil", color: "#ffc24d" },
  { id: "progresso", icon: "📱", label: "Progresso", color: "#2ee6a8" },
  { id: "novidades", icon: "📰", label: "Novidades", color: "#7ae0ff" },
  { id: "ajuda", icon: "❓", label: "Ajuda", color: "#e6fff5" },
];

// ---- desafio diário + missões do dia ----
// Mesma seed pra todo mundo no dia (placa, eventos e ofertas iguais),
// mutador rotativo e 3 missões curtas que pagam essência uma vez/dia.
function todayKey(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${mm}-${dd}`;
}
function dailyModifier(day: string): string {
  const ids = MODIFIERS.map((m) => m.id);
  return ids[seedForDay(day) % ids.length] ?? "vidro";
}
interface DailyMission {
  id: string;
  icon: string;
  text: string;
  check: (r: { wave: number; kills: number; bosses: number; level: number; victory: boolean }) => boolean;
}
const MISSION_POOL: DailyMission[] = [
  { id: "horda8", icon: "🌊", text: "Chegue à horda 8 numa partida", check: (r) => r.wave >= 8 },
  { id: "horda12", icon: "🌊", text: "Chegue à horda 12 numa partida", check: (r) => r.wave >= 12 },
  { id: "chefao", icon: "👹", text: "Absorva 1 chefão", check: (r) => r.bosses >= 1 },
  { id: "chefao2", icon: "👹", text: "Absorva 2 chefões numa partida", check: (r) => r.bosses >= 2 },
  { id: "kills300", icon: "🦠", text: "Absorva 300 bichos numa partida", check: (r) => r.kills >= 300 },
  { id: "kills600", icon: "🦠", text: "Absorva 600 bichos numa partida", check: (r) => r.kills >= 600 },
  { id: "nivel10", icon: "🧬", text: "Chegue ao nível 10 numa partida", check: (r) => r.level >= 10 },
  { id: "nivel16", icon: "🧬", text: "Chegue ao nível 16 numa partida", check: (r) => r.level >= 16 },
  { id: "vitoria", icon: "🏆", text: "Feche uma partida (vitória)", check: (r) => r.victory },
];
function missionsForDay(day: string): DailyMission[] {
  const seed = seedForDay(`missoes-${day}`);
  const bag = [...MISSION_POOL];
  const picks: DailyMission[] = [];
  let state = seed;
  while (picks.length < 3 && bag.length > 0) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    const idx = state % bag.length;
    const [pick] = bag.splice(idx, 1);
    if (pick) picks.push(pick);
  }
  return picks;
}

export interface GameOptions {
  fxOpacity: number;
  damageNumbers: boolean;
  damageSize: number;
  reduceFlash: boolean;
  qualityMode: number; // 0 automática, 1 alta, 2 média, 3 baixa
}
const DEFAULT_OPTIONS: GameOptions = {
  fxOpacity: 85,
  damageNumbers: true,
  damageSize: 100,
  reduceFlash: false,
  qualityMode: 0,
};

// Seletor de idioma: português / inglês, troca na hora e a escolha
// fica salva no progresso do jogador. Os nomes dos idiomas aparecem
// sempre nos dois, pra qualquer pessoa achar o seu.
function LanguageSelector({
  onChange,
  wide = false,
}: {
  onChange: (next: Lang) => void;
  wide?: boolean;
}) {
  const lang = useLang();
  const options: { id: Lang; flag: string; short: string; name: string }[] = [
    { id: "pt", flag: "🇧🇷", short: "PT", name: "Português" },
    { id: "en", flag: "🇺🇸", short: "EN", name: "English" },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={tr("Idioma / Language")}
      className={`inline-flex items-center gap-1 rounded-full border border-white/25 bg-black/45 p-1 backdrop-blur-sm ${wide ? "w-full" : ""}`}
    >
      {options.map((opt) => {
        const active = lang === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={opt.name}
            onClick={() => onChange(opt.id)}
            className={`${wide ? "flex-1" : ""} inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-black transition active:scale-95 ${
              active
                ? "bg-[#2ee6a8] text-[#03251b] shadow-[0_4px_16px_rgba(46,230,168,0.45)]"
                : "text-white/75 hover:text-white"
            }`}
          >
            <span aria-hidden="true">{opt.flag}</span>
            {wide ? opt.name : opt.short}
          </button>
        );
      })}
    </div>
  );
}

function OptionsPanel({
  options,
  onChange,
  onLanguage,
}: {
  options: GameOptions;
  onChange: (patch: Partial<GameOptions>) => void;
  onLanguage: (next: Lang) => void;
}) {
  const toggle = (
    label: string,
    desc: string,
    value: boolean,
    apply: (v: boolean) => void,
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={`${label}: ${desc}`}
      onClick={() => apply(!value)}
      className="flex w-full items-center gap-3 rounded-2xl bg-black/30 px-4 py-3 text-left active:scale-[0.99]"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-black">{label}</span>
        <span className="block text-xs font-bold text-white/60">{desc}</span>
      </span>
      <span
        className={`shrink-0 rounded-full px-3 py-1 text-sm font-black ${
          value ? "bg-[#2ee6a8] text-[#03251b]" : "bg-white/12 text-white/60"
        }`}
      >
        {value ? tr("Ligado") : tr("Desligado")}
      </span>
    </button>
  );
  return (
    <div className="space-y-2">
      <div className="rounded-2xl bg-black/30 px-4 py-3">
        <span className="mb-2 block font-black">{tr("🌐 Idioma / Language")}</span>
        <LanguageSelector onChange={onLanguage} wide />
      </div>
      <label className="block rounded-2xl bg-black/30 px-4 py-3">
        <span className="flex items-center justify-between font-black">
          <span>{tr("✨ Opacidade dos efeitos")}</span>
          <span className="text-[#2ee6a8]">{options.fxOpacity}%</span>
        </span>
        <span className="block text-xs font-bold text-white/60">
          {tr("Efeito mais transparente = perigo mais visível no meio do caos.")}</span>
        <input
          type="range"
          min={25}
          max={100}
          step={5}
          value={options.fxOpacity}
          aria-label={tr("Opacidade dos efeitos")}
          onChange={(e) => onChange({ fxOpacity: Number(e.target.value) })}
          className="mt-2 w-full accent-[#2ee6a8]"
        />
      </label>
      {toggle(tr("🔢 Números de dano"), tr("Mostra o dano dos seus golpes flutuando."), options.damageNumbers, (v) =>
        onChange({ damageNumbers: v }),
      )}
      <label className="block rounded-2xl bg-black/30 px-4 py-3">
        <span className="flex items-center justify-between font-black">
          <span>{tr("🔠 Tamanho dos números")}</span>
          <span className="text-[#2ee6a8]">{options.damageSize}%</span>
        </span>
        <input
          type="range"
          min={70}
          max={160}
          step={10}
          value={options.damageSize}
          aria-label={tr("Tamanho dos números de dano")}
          onChange={(e) => onChange({ damageSize: Number(e.target.value) })}
          className="mt-2 w-full accent-[#2ee6a8]"
        />
      </label>
      {toggle(tr("🌙 Reduzir flash"), tr("Menos tremida, menos brilho e menos piscada na tela."), options.reduceFlash, (v) =>
        onChange({ reduceFlash: v }),
      )}
      <div className="rounded-2xl bg-black/30 px-4 py-3">
        <p className="font-black">{tr("📱 Qualidade gráfica")}</p>
        <p className="text-xs font-bold text-white/60">
          {tr("Automática mede o FPS e alivia partículas/entidades se o aparelho sofrer — sem mudar a dificuldade.")}</p>
        <div className="mt-2 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={tr("Qualidade gráfica")}>
          {[tr("Automática"), tr("Alta"), tr("Média"), tr("Baixa")].map((label, i) => (
            <button
              key={label}
              type="button"
              role="radio"
              aria-checked={options.qualityMode === i}
              onClick={() => onChange({ qualityMode: i })}
              className={`rounded-full border-2 px-2 py-2 text-sm font-black active:scale-95 ${
                options.qualityMode === i
                  ? "border-[#2ee6a8] bg-[#2ee6a8]/18 text-[#a8ffd9]"
                  : "border-white/16 bg-black/28 text-white/75"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Fundo da tela inicial: arte "fundo do mar microscópico" (retrato no
// celular, paisagem no PC) com raios de luz balançando e bolhinhas
// subindo por cima, pra cena parecer viva sem pesar.
const MENU_BUBBLES: { left: string; size: number; time: string; delay: string; drift: string; opacity: number }[] = [
  { left: "6%", size: 10, time: "13s", delay: "-2s", drift: "1.5rem", opacity: 0.55 },
  { left: "14%", size: 6, time: "17s", delay: "-9s", drift: "-1rem", opacity: 0.45 },
  { left: "26%", size: 14, time: "15s", delay: "-5s", drift: "2rem", opacity: 0.5 },
  { left: "41%", size: 7, time: "12s", delay: "-11s", drift: "1rem", opacity: 0.6 },
  { left: "55%", size: 11, time: "18s", delay: "-3s", drift: "-1.6rem", opacity: 0.45 },
  { left: "68%", size: 6, time: "14s", delay: "-8s", drift: "1.2rem", opacity: 0.55 },
  { left: "79%", size: 15, time: "16s", delay: "-13s", drift: "-2rem", opacity: 0.5 },
  { left: "90%", size: 8, time: "12.5s", delay: "-6s", drift: "1rem", opacity: 0.6 },
  { left: "96%", size: 12, time: "19s", delay: "-15s", drift: "-1.4rem", opacity: 0.4 },
];

function MenuBackdrop({ dim }: { dim: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <img
        src={menuBgTall}
        alt=""
        className="absolute inset-0 h-full w-full object-cover min-[900px]:hidden"
      />
      <img
        src={menuBgWide}
        alt=""
        className="absolute inset-0 hidden h-full w-full object-cover min-[900px]:block"
      />
      {/* Véu pra leitura: escurece o lado do menu (PC) e o rodapé (celular) */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(2,16,38,0.25)_0%,transparent_30%,transparent_55%,rgba(2,10,28,0.55)_100%)] min-[900px]:bg-[linear-gradient(90deg,rgba(2,12,34,0.72)_0%,rgba(2,12,34,0.35)_38%,transparent_62%)]" />
      {dim && <div className="absolute inset-0 bg-[#02101f]/60" />}
      {/* Raios de luz */}
      <div className="menu-ray absolute -top-[12%] left-[16%] h-[75%] w-24 bg-[linear-gradient(180deg,rgba(140,240,255,0.35),transparent_80%)] blur-xl" />
      <div
        className="menu-ray absolute -top-[12%] left-[46%] h-[80%] w-32 bg-[linear-gradient(180deg,rgba(140,240,255,0.28),transparent_80%)] blur-xl"
        style={{ animationDelay: "-3s" }}
      />
      <div
        className="menu-ray absolute -top-[12%] left-[74%] h-[70%] w-20 bg-[linear-gradient(180deg,rgba(190,160,255,0.25),transparent_80%)] blur-xl"
        style={{ animationDelay: "-6s" }}
      />
      {/* Bolhinhas subindo */}
      {MENU_BUBBLES.slice(0, 4).map((b, i) => (
        <span
          key={i}
          className="menu-bubble absolute bottom-0 rounded-full border border-white/50 bg-[radial-gradient(circle_at_32%_30%,rgba(255,255,255,0.85),rgba(160,230,255,0.12)_55%,transparent_75%)]"
          style={
            {
              left: b.left,
              width: b.size,
              height: b.size,
              "--bubble-time": b.time,
              "--bubble-delay": b.delay,
              "--bubble-drift": b.drift,
              "--bubble-opacity": b.opacity,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

// Amebinha herói da tela inicial (a de capa do exemplo escolhido):
// flutua, respira, ondula os pseudópodes, pisca, acena o bracinho e
// olha pro toque/cursor. Tocar nela dá um apertãozinho de gelatina.
function HeroAmeba({
  character = 0,
  accessory = null,
}: {
  character?: number;
  accessory?: string | null;
}) {
  const squashRef = useRef<HTMLDivElement>(null);
  const poke = () => {
    squashRef.current?.animate(
      [
        { transform: "scale(1, 1)" },
        { transform: "scale(1.1, 0.86)", offset: 0.35 },
        { transform: "scale(0.96, 1.08)", offset: 0.65 },
        { transform: "scale(1, 1)" },
      ],
      { duration: 520, easing: "ease-out" },
    );
  };
  return (
    <div className="relative aspect-square w-full select-none" aria-hidden="true">
      <div className="hero-float absolute inset-0">
        <div
          ref={squashRef}
          onPointerDown={poke}
          className="absolute inset-0 cursor-pointer"
          style={{ transformOrigin: "50% 88%" }}
        >
          {/* O personagem do jogador, desenhado igualzinho ao jogo:
              cara própria dele e os três acessórios equipados. */}
          <AmebaPreview
            muts={{}}
            colorIdx={0}
            size={440}
            accessory={accessory}
            character={character}
            zoom={0.3}
            march
            className="h-full w-full drop-shadow-[0_24px_36px_rgba(0,10,30,0.55)]"
          />
        </div>
      </div>
      <div className="hero-shadow absolute -bottom-[4%] left-1/2 h-[7%] w-[62%] -translate-x-1/2 rounded-full bg-[#010a1e] blur-md" />
    </div>
  );
}
// Sua ameba atual na tela inicial: o personagem do jogador com os
// acessórios equipados, desenhado igualzinho ao jogo, flutuando numa
// bolha de vidro ao lado do menu, com plaquinha de nome/personagem.
// Tocar nela abre a aba de Acessórios. Atualiza na hora ao trocar de
// personagem ou acessório, porque lê o mesmo estado do progresso.
function PlayerAmebaBubble({
  characterName,
  glow,
  accessory,
  character = 0,
  accessoryName,
  playerName,
  onOpen,
}: {
  characterName: string;
  glow: string;
  accessory: string | null;
  character?: number;
  accessoryName: string | null;
  playerName: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={tf("Seu personagem atual: {0}, {1}{2}. Abrir acessórios", playerName, tr(characterName), accessoryName ? tf(", vestindo {0}", tr(accessoryName)) : "")}
      className="group block w-full text-center transition active:scale-95"
    >
      <span className="hero-float relative block aspect-square w-full">
        {/* Bolha de vidro / placa de Petri flutuante */}
        <span
          className="absolute inset-0 block overflow-hidden rounded-full border-2 border-white/40 bg-[radial-gradient(circle_at_32%_24%,rgba(255,255,255,0.34),rgba(120,220,255,0.14)_42%,rgba(4,40,80,0.34)_100%)] backdrop-blur-[2px] transition group-hover:border-white/70"
          style={{ boxShadow: `0 18px 44px rgba(0,10,36,0.55), 0 0 34px ${glow}, inset 0 0 0 6px rgba(255,255,255,0.08), inset -14px -18px 34px rgba(0,30,70,0.35)` }}
        >
          {/* Bolhinhas subindo dentro da bolha */}
          <span className="menu-bubble absolute bottom-[6%] left-[24%] block h-2 w-2 rounded-full border border-white/60 bg-white/20" style={{ "--bubble-time": "7s", "--bubble-delay": "-2s", "--bubble-drift": "0.4rem", "--bubble-opacity": 0.8 } as CSSProperties} />
          <span className="menu-bubble absolute bottom-[4%] left-[68%] block h-1.5 w-1.5 rounded-full border border-white/60 bg-white/20" style={{ "--bubble-time": "9s", "--bubble-delay": "-5s", "--bubble-drift": "-0.4rem", "--bubble-opacity": 0.7 } as CSSProperties} />
          <span className="menu-bubble absolute bottom-[8%] left-[48%] block h-1 w-1 rounded-full border border-white/60 bg-white/20" style={{ "--bubble-time": "6s", "--bubble-delay": "-1s", "--bubble-drift": "0.3rem", "--bubble-opacity": 0.9 } as CSSProperties} />
          {/* A ameba do jogador, viva, igual à do jogo */}
          <span className="absolute inset-[4%] block">
            <AmebaPreview muts={{}} colorIdx={0} size={260} accessory={accessory} character={character} zoom={0.31} march className="h-full w-full" />
          </span>
          {/* Brilho do vidro */}
          <span className="pointer-events-none absolute top-[7%] left-[14%] block h-[22%] w-[38%] -rotate-[24deg] rounded-full bg-white/45 blur-[6px]" />
        </span>
        {/* Sombra suave embaixo da bolha */}
        <span className="hero-shadow absolute -bottom-[7%] left-1/2 block h-[7%] w-[64%] -translate-x-1/2 rounded-full bg-[#010a1e] blur-md" />
      </span>
      {/* Plaquinha: nome, personagem e acessórios atuais */}
      <span className="relative left-1/2 z-10 -mt-3 block w-max max-w-[52vw] -translate-x-1/2 rounded-2xl border border-white/25 bg-[#03182e]/70 px-3 py-1.5 shadow-[0_10px_26px_rgba(0,8,26,0.5)] backdrop-blur-sm min-[900px]:-mt-5 min-[900px]:max-w-[320px] min-[900px]:px-4 min-[900px]:py-2">
        <span className="block text-[13px] leading-tight font-black tracking-wide text-white uppercase italic min-[900px]:text-base">
          {playerName}
        </span>
        <span className="block text-[11px] leading-tight font-bold text-[#9fe8ff] min-[900px]:text-sm">
          {tr(characterName)}
          {accessoryName ? <span className="block">{tr(accessoryName)}</span> : null}
        </span>
      </span>
    </button>
  );
}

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
  choiceRerollSeq?: number;
  banId?: string;
  banSeq?: number;
  eventId?: string;
  eventSeq?: number;
  signalId?: string;
  signalSeq?: number;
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
  shopCoins: number;
  bonusBans: number;
  bonusChoiceRerolls: number;
  strain: number;
  victory: boolean;
  skin: number;
  partners: HudPartner[];
  pendingMine: string[] | null;
  pendingPartner: boolean;
  over: boolean;
  stats: HudStats;
  totalWaves: number;
  modifiers: string[];
  pendingEvent: { kind: "petri" | "rumo"; options: string[] } | null;
  choiceRerollsUsed: number;
  bansUsed: number;
  pity: number;
  shopPity: number;
  dmgByPower: Record<string, number>;
}

const EMPTY_HUD: Hud = {
  hp: 110, maxHp: 110, xp: 0, xpNext: 5, level: 1, t: 0, kills: 0, bosses: 0,
  bossHp: null, bossMax: 1, bossName: "", wave: 1, wavePhase: "fighting",
  waveLeft: 0, waveBudget: 0, awaitingChoice: false, dashReady: 1,
  down: false, muts: {}, actives: {}, activeCds: {}, passives: {},
  shopOffers: [], shopRerolls: 0,
  readyMine: false, difficulty: 0, map: 0, coins: 0, shopCoins: 0, bonusBans: 0, bonusChoiceRerolls: 0, strain: 0, victory: false, skin: 0,
  partners: [], pendingMine: null, pendingPartner: false, over: false,
  totalWaves: TOTAL_WAVES, modifiers: [], pendingEvent: null,
  choiceRerollsUsed: 0, bansUsed: 0, pity: 0, shopPity: 0, dmgByPower: {},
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
const num1 = (v: number) =>
  getLang() === "en" ? v.toFixed(1) : v.toFixed(1).replace(".", ",");
const dec = (s: string) => (getLang() === "en" ? s : s.replace(".", ","));

function BuildPanel({
  hud,
  synergies,
  guest,
  onClose,
  onLeave,
  onSellPassive,
  options,
  onOptions,
  onLanguage,
}: {
  hud: Hud;
  synergies: ReturnType<typeof activeSynergies>;
  guest: boolean;
  onClose: () => void;
  onLeave: () => void;
  onSellPassive: (id: string) => void;
  options: GameOptions;
  onOptions: (patch: Partial<GameOptions>) => void;
  onLanguage: (next: Lang) => void;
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
    { icon: "🩸", label: "Roubo de vida", value: `${dec((st.lifesteal * 100).toFixed(2))}%` },
    { icon: "🧲", label: "Ímã de DNA", value: bonusPct(st.magnet / 118) },
    { icon: "🧬", label: "DNA ganho", value: bonusPct(st.xpMul) },
    { icon: "🔭", label: "Alcance", value: bonusPct(st.rangeMul) },
    { icon: "💨", label: "Impulso", value: `${num1(st.dashCdMax)}s` },
    { icon: "🪙", label: "Moedas da run", value: `${hud.coins}` },
    { icon: "💰", label: "Moedas da loja (hordas vencidas)", value: `${hud.shopCoins}` },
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
              aria-label={tf("{0}, {1}, nível {2} de {3}: {4}", tr(e.name), tr(e.kindLabel), e.lvl, e.max, tr(e.desc))}
              aria-pressed={isSel}
              className={`flex flex-col items-center rounded-2xl border-2 bg-black/35 px-1 py-2 transition active:scale-95 ${
                isSel ? "ring-2 ring-white" : ""
              }`}
              style={{
                borderColor: e.color,
                background: isSel ? `${e.color}30` : undefined,
              }}
            >
              <PowerIcon powerId={e.id} icon={e.icon} color={e.color} size={42} animated={false} />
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
                {e.lvl >= e.max ? tr("MAX") : tf("Nv {0}", e.lvl)}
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
      aria-label={guest ? tr("Sua build") : tr("Jogo pausado: status e build")}
    >
      <div className="mx-auto w-full max-w-lg px-4 pt-safe pb-safe">
        <div className="flex items-center gap-3 pt-4">
          <AmebaPreview muts={{ ...hud.muts, ...hud.actives }} passives={hud.passives} colorIdx={hud.skin} size={62} character={hud.strain} />
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-black">{guest ? tr("Sua build") : tr("Pausado")}</h2>
            <p className="text-sm font-bold text-white/70">
              {tr("Nv")}{" "}{hud.level} {" "}{tr("· 🌊 Horda")}{" "}{hud.wave}
              {hud.wave > hud.totalWaves ? " ∞" : `/${hud.totalWaves}`} ·{" "}
              {formatTime(hud.t)} · {hud.kills} {" "}{tr("absorvidos")}</p>
            <p className="text-[13px] font-bold text-[#8fc7b8]">
              {guest
                ? tr("⚠ O jogo continua rodando pros outros enquanto você olha.")
                : tr("Respira. Sua build inteira tá aqui embaixo.")}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-3 w-full rounded-full bg-[#2ee6a8] px-8 py-2.5 text-base font-black text-[#03251b] transition active:scale-95"
        >
          {guest ? tr("Voltar pro jogo") : tr("Continuar nadando")}
        </button>

        <h3 className="mt-4 text-base font-black text-[#2ee6a8]">{tr("📊 Seus status")}</h3>
        <ul className="mt-1.5 grid grid-cols-2 gap-x-4 rounded-2xl bg-black/35 px-3 py-1.5" aria-label={tr("Seus status")}>
          {tiles.map((t) => (
            <li key={t.label} className="flex items-center gap-1.5 border-b border-white/5 py-1 text-[13px] last:border-b-0">
              <span className="text-[13px] leading-none" aria-hidden="true">{t.icon}</span>
              <span className="min-w-0 flex-1 truncate font-bold text-white/60">{tr(t.label)}</span>
              <span className="font-black tabular-nums">{t.value}</span>
            </li>
          ))}
        </ul>

        <h3 className="mt-4 text-base font-black text-[#ffc24d]">
          {tr("🧬 Poderes (")}{powers.length})
        </h3>
        {iconGrid(powers, tr("Nenhum poder ainda — absorve DNA dourado e sobe de nível!"))}

        <h3 className="mt-4 text-base font-black text-[#38c8ff]">
          {tr("🛍️ Passivas (")}{passives.length})
        </h3>
        {iconGrid(passives, tr("Nenhuma passiva ainda — termina uma horda e passa na lojinha!"))}

        {selected ? (
          <section
            aria-label={tf("Detalhe de {0}", tr(selected.name))}
            className="rise-in mt-4 rounded-[1.6rem] border-2 bg-black/40 p-4"
            style={{ borderColor: selected.color }}
          >
            <div className="flex items-start gap-3">
              <PowerIcon powerId={selected.id} icon={selected.icon} color={selected.color} size={58} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <RarityBadge rarity={selected.rarity} small />
                  <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-black tracking-widest text-white/85 uppercase">
                    {tr(selected.kindLabel)}
                  </span>
                  <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-black tracking-widest text-white/85 uppercase">
                    {tr("Nv")}{" "}{selected.lvl}/{selected.max}
                    {selected.lvl >= selected.max ? tr(" · MAX 👑") : ""}
                  </span>
                </div>
                <h4 className="mt-1.5 text-xl leading-tight font-black" style={{ color: selected.color }}>
                  {tr(selected.name)}
                </h4>
                <p className="text-sm font-bold text-white/60">{tr(selected.tagline)}</p>
                {bodyPartLabel(selected.id) ? (
                  <p className="mt-1 inline-block rounded-full bg-white/12 px-2 py-0.5 text-[11px] font-black text-white/85">
                    🧩 {tr(bodyPartLabel(selected.id)!)}
                  </p>
                ) : null}
                <p className="mt-1.5 text-[15px] leading-snug">{tr(selected.desc)}</p>
                {selected.kind === "passiva" && (() => {
                  const def = PASSIVE_BY_ID.get(selected.id);
                  const refund = def ? passiveSellValue(def, selected.lvl, hud.wave, hud.difficulty) : 0;
                  const confirming = sellConfirmKey === selected.key;
                  return (
                    <div className="mt-3">
                      <button
                        type="button"
                        aria-label={
                          confirming
                            ? tf("Confirmar venda de 1 nível de {0} por {1} moedas", tr(selected.name), refund)
                            : tf("Vender 1 nível de {0} por {1} moedas", tr(selected.name), refund)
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
                          ? tf("Confirmar? Vender 1 nível por 🪙 {0}", refund)
                          : tf("Vender 1 nível · +🪙 {0}", refund)}
                      </button>
                      <p className="mt-1.5 text-[12px] font-bold text-white/55">
                        {tr("Mexeu na build: vendeu, as moedas voltam pra lojinha da próxima horda (ou pra carteira no fim da partida).")}</p>
                    </div>
                  );
                })()}
              </div>
            </div>
          </section>
        ) : (
          <p className="mt-4 text-center text-sm font-bold text-white/55">
            {tr("Toque num ícone pra ver o que ele faz.")}</p>
        )}

        <h3 className="mt-6 text-lg font-black text-[#ffc24d]">
          {tr("★ Combos ativos (")}{synergies.length})
        </h3>
        {synergies.length === 0 ? (
          <p className="mt-2 rounded-2xl bg-black/30 px-4 py-3 text-sm font-bold text-white/60">
            {tr("Nenhum combo ainda — combina poderes que se conversam (espinhos + toxina, flagelo + garra…) pra acender um ★.")}</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {synergies.map((syn) => (
              <li key={syn.id} className="rounded-2xl border border-[#ffc24d]/50 bg-[#ffc24d]/10 px-4 py-2.5">
                <span className="font-black text-[#ffc24d]">★ {tr(syn.name)}</span>
                <span className="block text-sm font-bold text-white/80">{tr(syn.desc)}</span>
              </li>
            ))}
          </ul>
        )}

        <h3 className="mt-6 text-lg font-black text-[#38c8ff]">
          {tr("⚙️ Clareza e performance")}</h3>
        <div className="mt-2">
          <OptionsPanel options={options} onChange={onOptions} onLanguage={onLanguage} />
        </div>

        <div className="mt-7 flex flex-col gap-2.5 pb-6">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-full bg-[#2ee6a8] px-8 py-3.5 text-lg font-black text-[#03251b] transition active:scale-95"
          >
            {guest ? tr("Voltar pro jogo") : tr("Continuar nadando")}
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="w-full rounded-full border border-white/30 px-8 py-3 font-bold transition active:scale-95"
          >
            {tr("Sair para o menu")}</button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const lang = useLang();
  useEffect(() => {
    document.title = lang === "en" ? "Amoeba Game" : "Jogo da Ameba";
  }, [lang]);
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
  // null = tela inicial (menu em lista); uma aba abre a seção dela.
  const [menuTab, setMenuTab] = useState<MenuTab | null>(null);
  const [difficulty, setDifficulty] = useState(0);
  const [roomDifficulty, setRoomDifficulty] = useState(0);
  const [roster, setRoster] = useState<RosterPlayer[]>([]);
  const [mySlot, setMySlot] = useState(0);
  const [shopMinimized, setShopMinimized] = useState(false);
  const [shopFeedback, setShopFeedback] = useState("");
  // Evolução ao subir de nível: as opções ficam lado a lado, só com
  // imagem e nome curto. Tocar (celular) ou passar o mouse (desktop)
  // destaca uma opção e a descrição dela aparece numa área única
  // abaixo da fileira; confirmar é um botão separado, pra ninguém
  // evoluir sem querer só olhando a descrição. A lojinha de passivas
  // continua com a descrição sempre visível nos cards.
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const pendingChoiceKey = hud.pendingMine?.join(",") ?? "";
  useEffect(() => {
    setSelectedChoice(null);
  }, [pendingChoiceKey]);
  const [roomCodeCopied, setRoomCodeCopied] = useState(false);
  // Compartilhar build + desafio semanal + sinais do coop (anti-spam).
  const [shareMsg, setShareMsg] = useState("");
  const [weeklyMsg, setWeeklyMsg] = useState("");
  const [signalWait, setSignalWait] = useState(false);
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
  // Conta com usuário/senha (só standalone): a sessão mora num cookie
  // httpOnly do servidor (api.ts /auth/*); aqui fica só o estado pra
  // tela — quem está logado e se o banco na nuvem está ligado. Logado,
  // o servidor resolve o progresso pela conta, em qualquer aparelho.
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authMode, setAuthMode] = useState<"entrar" | "criar">("entrar");
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authPassword2, setAuthPassword2] = useState("");
  const [authLinkCode, setAuthLinkCode] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  useEffect(() => {
    let alive = true;
    void getAuthState().then((state) => {
      if (alive) setAuth(state);
    });
    return () => {
      alive = false;
    };
  }, []);
  // Abrir a aba Progresso tenta de novo (o banco na nuvem pode ter
  // acordado, ou a sessão mudado em outra aba).
  useEffect(() => {
    if (menuTab !== "progresso") return;
    let alive = true;
    void getAuthState(true).then((state) => {
      if (alive) setAuth(state);
    });
    return () => {
      alive = false;
    };
  }, [menuTab]);
  const [codeCopied, setCodeCopied] = useState(false);
  const [accessCopied, setAccessCopied] = useState(false);
  const saveCodeRef = useRef<HTMLDivElement>(null);
  const [showVictory, setShowVictory] = useState(false);
  // Vitrine de acessórios em reforma (ACCESSORIES_RETIRED): sem estado
  // de provador/filtro por enquanto; a posse segue guardada no banco.
  const [shopMsg, setShopMsg] = useState("");
  const [rankSort, setRankSort] = useState<"wave" | "seconds" | "kills" | "level" | "bosses">("wave");
  const [rankMode, setRankMode] = useState<"all" | "solo" | "coop" | "daily" | "weekly">("all");
  // Ranking separado por dificuldade: cada uma tem sua lista. Abre na
  // dificuldade que o jogador está jogando; tocou numa aba, ela manda.
  const [rankDifficulty, setRankDifficulty] = useState(0);
  // Perfil público aberto pelo ranking (toque numa pessoa da lista).
  const [profileTarget, setProfileTarget] = useState<{
    profileId: string;
    name: string;
    isMine: boolean;
  } | null>(null);
  const rankDiffTouchedRef = useRef(false);
  const [arenaHud, setArenaHud] = useState<ArenaHud>(EMPTY_ARENA_HUD);
  const [showCompendium, setShowCompendium] = useState(false);
  // Mega atualização: opções de clareza, cepa, run curta, desafios,
  // velocidade solo e qualidade automática.
  const [options, setOptions] = useState<GameOptions>(DEFAULT_OPTIONS);
  const [strain, setStrain] = useState(0);
  const [shortRun, setShortRun] = useState(false);
  const [selModifiers, setSelModifiers] = useState<string[]>([]);
  const [gameSpeed, setGameSpeed] = useState(1);
  const [autoQuality, setAutoQuality] = useState(0);
  const [showOptions, setShowOptions] = useState(false);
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
  const choiceRerollSeqRef = useRef(0);
  const appliedChoiceRerollSeq = useRef([0, 0, 0]);
  const banSeqRef = useRef<{ id: string; seq: number }>({ id: "", seq: 0 });
  const appliedBanSeq = useRef([0, 0, 0]);
  const eventSeqRef = useRef<{ id: string; seq: number }>({ id: "", seq: 0 });
  const signalSeqRef = useRef<{ id: string; seq: number }>({ id: "", seq: 0 });
  const signalQueueRef = useRef<{ kind: SignalKind; seq: number } | null>(null);
  const signalWaitRef = useRef(false);
  const appliedEventSeq = useRef([0, 0, 0]);
  const appliedSignalSeq = useRef([0, 0, 0]);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const gameSpeedRef = useRef(1);
  const runConfigRef = useRef<{
    totalWaves: number;
    modifiers: string[];
    seed: number | null;
    daily: string | null;
    weekly: string | null;
    strain: number;
  }>({ totalWaves: TOTAL_WAVES, modifiers: [], seed: null, daily: null, weekly: null, strain: 0 });
  const fpsRef = useRef({ ema: 60, t: 0, quality: 0 });
  const savedRunWaveRef = useRef(0);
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

  useEffect(() => {
    const quality =
      options.qualityMode === 0 ? autoQuality : options.qualityMode - 1;
    setRenderOptions({
      fxOpacity: options.fxOpacity / 100,
      damageNumbers: options.damageNumbers,
      damageSize: options.damageSize / 100,
      reduceFlash: options.reduceFlash,
      quality,
    });
    const state = stateRef.current;
    if (state) {
      state.fxQuality = quality;
      state.entityCapMul = quality >= 2 ? 0.68 : quality === 1 ? 0.85 : 1;
    }
  }, [options, autoQuality]);

  const changeOptions = useCallback(
    (patch: Partial<GameOptions>) => {
      setOptions((prev) => {
        const next = { ...prev, ...patch };
        prefsDirtyRef.current.add("options");
        persistPreferences({
          fxOpacity: next.fxOpacity,
          damageNumbers: next.damageNumbers,
          damageSize: next.damageSize,
          reduceFlash: next.reduceFlash,
          qualityMode: next.qualityMode,
        });
        return next;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clientId],
  );

  const myIdx = mode === "guest" ? mySlot : 0;
  myIdxRef.current = myIdx;
  const myName = name.trim() || tr("Ameba");

  const records = useQuery({
    queryKey: ["records", rankSort, rankMode, rankDifficulty, clientId],
    queryFn: () =>
      api.listRecords({
        limit: 10,
        sort: rankSort,
        mode: rankMode === "daily" || rankMode === "weekly" ? "all" : rankMode,
        // Desafio diário/semanal é lista única do dia/da semana; fora
        // deles, só a dificuldade escolhida na aba entra na lista.
        ...(rankMode === "daily"
          ? { daily: todayKey() }
          : rankMode === "weekly"
            ? { weekly: weekKeyOf() }
            : { difficulty: rankDifficulty }),
        clientId,
      }),
    enabled: screen === "menu",
  });

  const progress = useQuery({
    queryKey: ["progress", clientId],
    queryFn: () => api.getProgress({ clientId }),
  });

  // Perfil/conquistas: o meu na aba Perfil e o público pelo ranking.
  const myProfile = useQuery({
    queryKey: ["profile", "mine", clientId],
    queryFn: () => api.getMyProfile({ clientId }),
    enabled: screen === "menu" && menuTab === "perfil",
  });
  const publicProfile = useQuery({
    queryKey: ["profile", "public", profileTarget?.profileId ?? ""],
    queryFn: () => api.getPublicProfile({ profileId: profileTarget?.profileId ?? "" }),
    enabled: profileTarget !== null,
  });

  // Public server list: refreshed while the Multijogador tab is open so
  // new hosts pop in (and stale ones drop out) without a manual reload.
  const servers = useQuery({
    queryKey: ["servers", clientId],
    queryFn: () => api.listServers({ clientId }),
    enabled: screen === "menu" && menuTab === "multi",
    refetchInterval: 4000,
  });
  // Quem está logado por usuário/senha: o /auth/me manda; o progresso
  // confirma o nome se aquela leitura falhar.
  const authUser =
    auth?.user ??
    (progress.data?.accountUsername
      ? { username: progress.data.accountUsername, linkedCode: null }
      : null);
  const cleared = progress.data?.cleared ?? 0;
  const bossesTotal = progress.data?.bossesTotal ?? 0;
  const myUnlocked = progress.data?.unlocked ?? unlockedPowerIds(0);
  const coins = progress.data?.coins ?? 0;
  const fragment = progress.data?.fragment;
  const fragments = fragment?.fragments ?? 0;
  const fragmentItems = fragment?.items ?? [];
  const essenceBoostRuns = fragment?.essenceBoostRuns ?? 0;
  const weeklyFragmentAccessory = ACCESSORY_BY_ID.get(fragmentAccessoryIdForDate(new Date()));
  const skinConversion = progress.data?.skinConversion ?? { coins: 0, fragments: 0, skins: 0 };
  const essence = progress.data?.essence ?? 0;
  const myTalents = progress.data?.talents ?? {};
  const myTalentPoints = totalTalentPoints(myTalents);
  const ownedAccessories = progress.data?.owned ?? [];
  const equippedAccessory = progress.data?.equipped ?? null;
  const equippedNames = (ACCESSORIES_RETIRED ? [] : equippedIds(equippedAccessory))
    .map((id) => ACCESSORIES.find((a) => a.id === id)?.name)
    .filter((n): n is string => Boolean(n));
  const maxDifficulty = Math.min(DIFFICULTIES.length - 1, cleared);
  const selDifficulty = Math.min(difficulty, maxDifficulty);
  useEffect(() => {
    if (!rankDiffTouchedRef.current) setRankDifficulty(selDifficulty);
  }, [selDifficulty]);
  // Skin de corpo não existe mais: o campo antigo do protocolo viaja
  // sempre 0 e o personagem mostra a cara própria dele.
  const selSkin = 0;
  const strainUnlocked = (i: number) => (STRAINS[i]?.id !== "primordial" || fragmentItems.includes("cepa-primordial"));
  const selStrain = strainUnlocked(strain) ? strain : 0;

  const saveVictory = useMutation({
    mutationFn: (args: Parameters<typeof api.saveVictory>[0]) => api.saveVictory(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      queryClient.invalidateQueries({ queryKey: ["records"] });
    },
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


  const buyFragmentItem = useMutation({
    mutationFn: (args: Parameters<typeof api.buyFragmentItem>[0]) => api.buyFragmentItem(args),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      setShopMsg(res.ok ? "Comprado na lojinha de Fragmentos! 🔮" : (res.error ?? ""));
    },
    onError: () => setShopMsg("Não consegui comprar agora. Tenta de novo."),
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
            : `Você entrou! 🎉 Progresso carregado: 💰 ${res.coins} moedas da loja e ${res.cleared} dificuldade(s) fechada(s). Daqui pra frente tudo que você ganhar fica salvo nessa conta automaticamente.`,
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
          ? `Sincronizado! 🎉 Sua conta aqui agora tem 💰 ${res.coins} moedas da loja e ${res.cleared} dificuldade(s) fechada(s) — juntou o melhor dos dois lados e nada foi apagado. Seu código fixo continua o mesmo pra entrar aqui; se avançar no outro lugar depois, sincroniza de novo pra trazer o que ganhou lá.`
          : (res.error ?? ""),
      );
      if (res.ok) setClaimCode("");
    },
    onError: () => setClaimMsg("Não consegui sincronizar agora. Tenta de novo."),
  });

  // Entrar/criar/sair/vincular: depois de qualquer mudança de conta, o
  // progresso e as preferências são relidos da conta certa (nada de
  // misturar com a sessão anterior neste aparelho).
  const afterAuthChange = useCallback(
    (state: AuthState) => {
      setAuth(state);
      setAuthPassword("");
      setAuthPassword2("");
      prefsHydratedRef.current = false;
      prefsDirtyRef.current.clear();
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      queryClient.invalidateQueries({ queryKey: ["records"] });
      queryClient.invalidateQueries({ queryKey: ["profile"] });
    },
    [queryClient],
  );

  const registerAuth = useMutation({
    mutationFn: () =>
      registerAccount({
        username: authUsername.trim(),
        password: authPassword,
        // O progresso deste aparelho (convidado ou código fixo) entra
        // na conta nova; o código opcional vincula outro progresso.
        currentClientId: clientId,
        ...(authLinkCode.trim() ? { linkCode: authLinkCode.trim() } : {}),
      }),
    onSuccess: (res) => {
      afterAuthChange(res);
      setAuthLinkCode("");
      setAuthMsg(
        tf(
          "Conta criada, {0}! 🎉 Seu progresso ({1} moedas, {2} dificuldade(s) fechada(s)) agora mora na sua conta: entra com usuário e senha em qualquer aparelho que ele vem junto, sem código nenhum.",
          res.user?.username ?? authUsername.trim(),
          res.coins,
          res.cleared,
        ),
      );
    },
    onError: (e) =>
      setAuthMsg(
        e instanceof Error ? e.message : "Não consegui agora. Tenta de novo.",
      ),
  });

  const loginAuth = useMutation({
    mutationFn: () =>
      loginAccount({
        username: authUsername.trim(),
        password: authPassword,
      }),
    onSuccess: (res) => {
      afterAuthChange(res);
      setAuthMsg(
        tf(
          "Você entrou, {0}! 🎉 Progresso carregado: {1} moedas e {2} dificuldade(s) fechada(s). Tudo que você ganhar fica salvo na conta automaticamente.",
          res.user?.username ?? authUsername.trim(),
          res.coins,
          res.cleared,
        ),
      );
    },
    onError: (e) =>
      setAuthMsg(
        e instanceof Error
          ? e.message
          : "Não consegui entrar agora. Tenta de novo.",
      ),
  });

  const logoutAuth = useMutation({
    mutationFn: () => logoutAccount(),
    onSuccess: (res) => {
      // Sai também da conta do código fixo neste aparelho: a sessão
      // seguinte é de convidado, sem ressuscitar o progresso da conta.
      try {
        window.localStorage.removeItem(ACCOUNT_KEY);
      } catch {
        /* sem armazenamento: nada a esquecer */
      }
      setClientId(getClientId());
      afterAuthChange(res);
      setAuthMsg(
        "Você saiu da conta neste aparelho. Seu progresso continua salvo nela — é só entrar com usuário e senha de novo, aqui ou em outro aparelho.",
      );
    },
    onError: (e) =>
      setAuthMsg(
        e instanceof Error
          ? e.message
          : "Não consegui sair agora. Tenta de novo.",
      ),
  });

  const linkAuth = useMutation({
    mutationFn: () => linkAccountCode(authLinkCode.trim()),
    onSuccess: (res) => {
      afterAuthChange(res);
      setAuthLinkCode("");
      setAuthMsg(
        tf(
          "Código vinculado! 🎉 O progresso dele foi juntado na sua conta: agora são {0} moedas e {1} dificuldade(s) fechada(s), e nada foi apagado.",
          res.coins,
          res.cleared,
        ),
      );
    },
    onError: (e) =>
      setAuthMsg(
        e instanceof Error
          ? e.message
          : "Não consegui vincular agora. Tenta de novo.",
      ),
  });

  const authBusy =
    registerAuth.isPending ||
    loginAuth.isPending ||
    logoutAuth.isPending ||
    linkAuth.isPending;

  const submitAuth = () => {
    setAuthMsg("");
    if (authUsername.trim().length < 3) {
      setAuthMsg("O nome de usuário precisa ter pelo menos 3 caracteres.");
      return;
    }
    if (authPassword.length < 6) {
      setAuthMsg("A senha precisa ter pelo menos 6 caracteres.");
      return;
    }
    if (authMode === "criar") {
      if (authPassword !== authPassword2) {
        setAuthMsg("As senhas não batem. Confere aí e tenta de novo.");
        return;
      }
      registerAuth.mutate();
    } else {
      loginAuth.mutate();
    }
  };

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
    }
    if (!dirty.has("lastPicks")) {
      lastPicksRef.current = prefs.lastPicks;
    }
    if (!dirty.has("options")) {
      setOptions({
        fxOpacity: prefs.fxOpacity,
        damageNumbers: prefs.damageNumbers,
        damageSize: prefs.damageSize,
        reduceFlash: prefs.reduceFlash,
        qualityMode: prefs.qualityMode,
      });
    }
    if (!dirty.has("language") && prefs.language) {
      setLang(prefs.language);
    }
    if (!dirty.has("strain")) {
      setStrain(Math.min(STRAINS.length - 1, Math.max(0, prefs.strain)));
    }
  }, [progress.data]);

  // Cargas da lojinha de Fragmentos: aplicadas ao começar a run e
  // gastas no servidor na mesma hora (solo, anfitrião e convidado).
  const myStartBonus = useCallback(() => {
    const bonus = {
      passive: (fragment?.passiveCharges ?? 0) > 0,
      rerollBan: (fragment?.rerollCharges ?? 0) > 0,
    };
    if (bonus.passive || bonus.rerollBan) {
      void api.consumeFragmentCharges({ clientId }).then(() => {
        queryClient.invalidateQueries({ queryKey: ["progress"] });
      }).catch(() => {});
    }
    return bonus;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, fragment?.passiveCharges, fragment?.rerollCharges]);

  // Coins and essence earned in the current run land in the wallet
  // exactly once, however the run ends: death, quitting to the menu or
  // restarting. Essence is the permanent talent XP.
  const creditRunCoins = useCallback(() => {
    if (coinsCreditedRef.current) return;
    const state = stateRef.current;
    const me = state?.players[myIdxRef.current];
    if (!state || !me) return;
    coinsCreditedRef.current = true;
    // 💰 Só as moedas da loja (por horda vencida) vão pra carteira;
    // as 🪙 da run morrem com a partida, como o Julio pediu.
    const walletCoins = shopCoinsCredited(me.shopCoinsRun, state.difficulty, state.totalWaves);
    if (walletCoins > 0) addCoins.mutate({ clientId, amount: walletCoins });
    if (state.t >= 15) {
      let gained = essenceForRun({
        wave: state.wave,
        kills: state.kills,
        bosses: state.bosses,
        victory: state.victory,
        difficulty: state.difficulty,
        talents: me.talents,
        modifiers: state.modifiers,
        totalWaves: state.totalWaves,
      });
      if (STRAINS[me.strain]?.id === "primordial") gained = Math.round(gained * 1.1);
      if (gained > 0 && essenceBoostRuns > 0) {
        gained *= 2;
        void api.consumeEssenceBoost({ clientId }).catch(() => {});
      }
      if (gained > 0) addEssence.mutate({ clientId, amount: gained });
      // Missões do dia: confere e reivindica (essência 1x por missão/dia).
      const day = todayKey();
      const result = {
        wave: state.wave,
        kills: state.kills,
        bosses: state.bosses,
        level: me.level,
        victory: state.victory,
      };
      let mask = 0;
      missionsForDay(day).forEach((mission, i) => {
        if (mission.check(result)) mask |= 1 << i;
      });
      if (mask > 0) {
        void api
          .claimMissions({ clientId, day, doneMask: mask })
          .then((res) => {
            if (res.granted > 0 || res.grantedFragments > 0) {
              pushToast("🎯 Missão do dia!", `+${res.granted} ✨ de essência · +${res.grantedFragments} 🔮 Fragmentos`, "#c792ff");
              queryClient.invalidateQueries({ queryKey: ["progress"] });
            }
          })
          .catch(() => {});
      }
    }
    if (modeRef.current === "solo") {
      void api.saveRunSnapshot({ clientId, snapshot: "" }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, essenceBoostRuns]);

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
    const weekly = runConfigRef.current.weekly;
    void api
      .saveRecord({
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
        damageByPower: { ...me.dmgByPower },
        ...(runConfigRef.current.daily ? { daily: runConfigRef.current.daily } : {}),
        ...(weekly ? { weekly } : {}),
      })
      .then(async () => {
        queryClient.invalidateQueries({ queryKey: ["records"] });
        queryClient.invalidateQueries({ queryKey: ["profile"] });
        // Desafio semanal: grava o recorde e já resgata as metas de
        // Fragmento que essa run destravou (o servidor confere).
        if (weekly) {
          const res = await api.claimWeekly({ clientId, week: weekly });
          if (res.grantedFragments > 0) {
            pushToast(
              tr("📆 Desafio da semana!"),
              tf("+{0} 🔮 Fragmentos Primordiais", res.grantedFragments),
              "#7ae0ff",
            );
          }
          queryClient.invalidateQueries({ queryKey: ["progress"] });
        }
      })
      .catch(() => {});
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
        if (ev.type === "combo" && ev.text && ev.player === myIdx) {
          const comboName = ev.text.split(" — ")[0];
          const combo = SYNERGIES.find((x) => x.name === comboName);
          if (combo) persistPreferences({ discoveredCombo: combo.id });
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
        totalWaves?: number;
        modifiers?: string[];
        seed?: number | null;
        strains?: number[];
        startBonuses?: { passive?: boolean; rerollBan?: boolean }[];
        daily?: string | null;
        weekly?: string | null;
      } = {},
    ) => {
      stateRef.current = createGame(names, opts);
      targetRef.current = createGame(names, { ...opts, map: stateRef.current.map });
      runConfigRef.current = {
        totalWaves: stateRef.current.totalWaves,
        modifiers: [...stateRef.current.modifiers],
        seed: opts.seed ?? null,
        daily: opts.daily ?? null,
        weekly: opts.weekly ?? null,
        strain: opts.strains?.[0] ?? 0,
      };
      savedRunWaveRef.current = 0;
      setGameSpeed(1);
      gameSpeedRef.current = 1;
      eventsSeenRef.current = 0;
      overSavedRef.current = false;
      victorySavedRef.current = false;
      coinsCreditedRef.current = false;
      appliedChoiceSeq.current = [0, 0, 0];
      appliedActiveSeq.current = [0, 0, 0];
      appliedBuySeq.current = [0, 0, 0];
      appliedRerollSeq.current = [0, 0, 0];
      appliedChoiceRerollSeq.current = [0, 0, 0];
      appliedBanSeq.current = [0, 0, 0];
      appliedEventSeq.current = [0, 0, 0];
      appliedSignalSeq.current = [0, 0, 0];
      signalSeqRef.current = { id: "", seq: 0 };
      signalQueueRef.current = null;
      choiceRerollSeqRef.current = 0;
      banSeqRef.current = { id: "", seq: 0 };
      eventSeqRef.current = { id: "", seq: 0 };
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
      setShareMsg("");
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
    if (gi.choiceRerollSeq && gi.choiceRerollSeq > (appliedChoiceRerollSeq.current[slot] ?? 0)) {
      appliedChoiceRerollSeq.current[slot] = gi.choiceRerollSeq;
      rerollChoice(state, playerIdx);
    }
    if (gi.banId && gi.banSeq && gi.banSeq > (appliedBanSeq.current[slot] ?? 0)) {
      appliedBanSeq.current[slot] = gi.banSeq;
      banPower(state, playerIdx, gi.banId);
    }
    if (gi.eventId && gi.eventSeq && gi.eventSeq > (appliedEventSeq.current[slot] ?? 0)) {
      appliedEventSeq.current[slot] = gi.eventSeq;
      if (gi.eventId === "__skip") skipEvent(state, playerIdx);
      else chooseEvent(state, playerIdx, gi.eventId);
    }
    if (
      gi.signalId &&
      gi.signalSeq &&
      gi.signalSeq > (appliedSignalSeq.current[slot] ?? 0) &&
      SIGNAL_DEFS.some((d) => d.id === gi.signalId)
    ) {
      appliedSignalSeq.current[slot] = gi.signalSeq;
      const giRef = guestInputsRef.current[slot];
      // Primeiro sinal pendente vence (anti-spam do núcleo decide).
      if (giRef && !giRef.signal) {
        giRef.signal = { kind: gi.signalId as SignalKind, seq: gi.signalSeq };
      }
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
        choiceRerollSeq: choiceRerollSeqRef.current || undefined,
        banId: banSeqRef.current.id || undefined,
        banSeq: banSeqRef.current.seq || undefined,
        eventId: eventSeqRef.current.id || undefined,
        eventSeq: eventSeqRef.current.seq || undefined,
        signalId: signalSeqRef.current.id || undefined,
        signalSeq: signalSeqRef.current.seq || undefined,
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
        ? tf("⚡ Conexão rápida{0}", netPing !== null ? ` · ping ${netPing} ms` : "")
        : netTransport === "slow"
          ? tr("👥 Coop online · modo compatível")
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
        {tr(label)}
      </p>
    );
  };

  // ---------- menu actions ----------
  const playSolo = (daily: string | null = null, weekly: string | null = null) => {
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
      difficulty: daily || weekly ? Math.min(1, maxDifficulty) : selDifficulty,
      skins: [selSkin],
      unlocks: [myUnlocked],
      accessories: [equippedAccessory],
      avoids: [lastPicksRef.current],
      talents: [myTalents],
      totalWaves: daily || weekly ? TOTAL_WAVES : shortRun ? 10 : TOTAL_WAVES,
      modifiers: weekly ? weeklyModifiers(weekly) : daily ? [dailyModifier(daily)] : selModifiers,
      seed: weekly ? seedForDay(`semana-${weekly}`) : daily ? seedForDay(daily) : null,
      strains: [selStrain],
      startBonuses: [myStartBonus()],
      daily,
      weekly,
    });
    // Run nova substitui a salva.
    void api.saveRunSnapshot({ clientId, snapshot: "" }).catch(() => {});
  };

  const resumeSolo = async () => {
    soundRef.current.ensure();
    try {
      const res = await api.loadRunSnapshot({ clientId });
      if (!res.snapshot) return;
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
        strains: [strain],
      });
      const state = stateRef.current;
      if (state) {
        deserializeGame(res.snapshot, state);
        const me = state.players[0];
        if (me) {
          me.name = myName;
          me.unlocked = myUnlocked;
          me.talents = myTalents;
          me.skin = selSkin;
          me.accessory = equippedAccessory;
        }
        runConfigRef.current = {
          totalWaves: state.totalWaves,
          modifiers: [...state.modifiers],
          seed: null,
          daily: null,
          weekly: null,
          strain: me?.strain ?? strain,
        };
        savedRunWaveRef.current = state.wave;
      }
    } catch {
      /* sem run salva ou servidor fora: fica no menu */
    }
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
          myStartBonus();
          startGame(names.length >= 2 ? names : [room.hostName, myName], {
            difficulty: room.difficulty,
            skins: room.players.map((pl) => pl.skin),
            unlocks: room.players.map((pl) => pl.unlocks.filter((id) => !id.startsWith("frag:"))),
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
        // Campo antigo "skin" agora carrega o personagem escolhido.
        skin: selStrain,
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
        skin: selStrain,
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
      // Modo Aberto paga 💰 moedas da loja devagar (farm tranquilo).
      const coinsEarned = Math.min(
        300,
        Math.floor(me.eaten / 12 + me.kills * 6 + me.score / 25),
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
        unlocks: effective.map((pl) => pl.unlocks.filter((id) => !id.startsWith("frag:"))),
        accessories: effective.map((pl) => pl.accessory),
        avoids: effective.map((pl) => pl.avoid),
        talents: effective.map((pl) => pl.talents),
        strains: effective.map((_, i) => (i === 0 ? selStrain : 0)),
        startBonuses: effective.map((pl, i) =>
          i === 0
            ? myStartBonus()
            : {
                passive: pl.unlocks.includes("frag:passiva"),
                rerollBan: pl.unlocks.includes("frag:reroll"),
              },
        ),
        modifiers: selModifiers,
        totalWaves: shortRun ? 10 : TOTAL_WAVES,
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
    setMenuTab(null);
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

  // Sinal do coop (emote/ping): vai pelo mesmo canal dos comandos —
  // convidado manda no input com seq, anfitrião/solo aplica direto no
  // próximo passo. Anti-spam de 1,2s aqui e de novo no núcleo.
  const sendSignal = useCallback((kind: SignalKind) => {
    if (signalWaitRef.current) return;
    signalWaitRef.current = true;
    setSignalWait(true);
    setTimeout(() => {
      signalWaitRef.current = false;
      setSignalWait(false);
    }, 1200);
    soundRef.current.ensure();
    signalSeqRef.current = { id: kind, seq: signalSeqRef.current.seq + 1 };
    if (modeRef.current !== "guest") {
      signalQueueRef.current = { kind, seq: signalSeqRef.current.seq };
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
          state.pendingEvents = target.pendingEvents;
          state.totalWaves = target.totalWaves;
          state.modifiers = target.modifiers;
          state.gems = target.gems;
          state.heals = target.heals;
          state.puddles = target.puddles;
          state.mines = target.mines;
          state.beams = target.beams;
          state.signals = target.signals;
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
            sp.banned = tp.banned;
            sp.choiceRerollsUsed = tp.choiceRerollsUsed;
            sp.bansUsed = tp.bansUsed;
            sp.pity = tp.pity;
            sp.shopPity = tp.shopPity;
            sp.mods = tp.mods;
            sp.strain = tp.strain;
            sp.dmgByPower = tp.dmgByPower;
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
            se.affix = te.affix;
            se.flashT = te.flashT;
            se.telegraphT = te.telegraphT;
            return se;
          });
        }
      } else if (!pausedRef.current) {
        const inputs: Input[] = [
          {
            ...inputRef.current,
            actives: activeQueueRef.current,
            ...(signalQueueRef.current ? { signal: signalQueueRef.current } : {}),
          },
          ...guestInputsRef.current,
        ];
        // Velocidade de jogo só no solo (1x/1,5x/2x): coop anda junto.
        const speedMul = modeRef.current === "solo" ? gameSpeedRef.current : 1;
        const steps = speedMul >= 2 ? 2 : 1;
        for (let i = 0; i < steps; i++) {
          step(state, inputs, dt * (speedMul / steps));
        }
        // Qualidade automática: FPS baixo sustentado alivia o visual.
        if (dt > 0) {
          const fps = fpsRef.current;
          fps.ema = fps.ema * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05;
          fps.t += dt;
          if (fps.t > 2.5) {
            fps.t = 0;
            const next =
              fps.ema < 34 ? 2 : fps.ema < 48 ? 1 : fps.ema > 57 ? 0 : fps.quality;
            if (next !== fps.quality) {
              fps.quality = next;
              setAutoQuality(next);
            }
          }
        }
        // Retomar run solo: salva ao abrir cada lojinha.
        if (
          modeRef.current === "solo" &&
          state.wavePhase === "shop" &&
          savedRunWaveRef.current !== state.wave &&
          !state.over
        ) {
          savedRunWaveRef.current = state.wave;
          void api
            .saveRunSnapshot({ clientId, snapshot: serialize(state) })
            .catch(() => {});
        }
        activeQueueRef.current = [];
        signalQueueRef.current = null;
        for (const gi of guestInputsRef.current) {
          gi.actives = [];
          gi.dash = false;
          gi.signal = undefined;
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
            coins: Math.floor(me.coinsRun),
            shopCoins: Math.floor(me.shopCoinsRun),
            bonusBans: me.bonusBans,
            bonusChoiceRerolls: me.bonusChoiceRerolls,
            strain: me.strain,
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
            totalWaves: state.totalWaves,
            modifiers: [...state.modifiers],
            pendingEvent: (() => {
              const ev = state.pendingEvents.find((e) => e.player === myIdx);
              return ev ? { kind: ev.kind, options: [...ev.options] } : null;
            })(),
            choiceRerollsUsed: me.choiceRerollsUsed,
            bansUsed: me.bansUsed,
            pity: me.pity,
            shopPity: me.shopPity,
            dmgByPower: { ...me.dmgByPower },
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
            skin: selStrain,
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
    // Run curta comemora igual, mas desbloquear dificuldade é da run cheia.
    if ((stateRef.current?.totalWaves ?? TOTAL_WAVES) >= TOTAL_WAVES) {
      saveVictory.mutate({ clientId, difficulty: difficultyIdx });
    }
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
      setShopFeedback("");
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
      if (screen === "game" && !e.repeat && modeRef.current !== "solo") {
        const signalIdx = ["z", "x", "c", "v"].indexOf(k);
        const signalDef = signalIdx >= 0 ? SIGNAL_DEFS[signalIdx] : undefined;
        if (signalDef) sendSignal(signalDef.id);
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
  }, [screen, triggerActive, sendSignal]);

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
      const cfg = runConfigRef.current;
      startGame([myName], {
        difficulty: stateRef.current?.difficulty ?? selDifficulty,
        skins: [selSkin],
        unlocks: [myUnlocked],
        accessories: [equippedAccessory],
        avoids: [lastPicksRef.current],
        talents: [myTalents],
        totalWaves: cfg.totalWaves,
        modifiers: cfg.modifiers,
        seed: cfg.seed,
        strains: [cfg.strain],
        startBonuses: [myStartBonus()],
        daily: cfg.daily,
      });
    } else if (mode === "host" && roster.length >= 2) {
      hostRunRef.current += 1;
      const effective = effectiveRoster();
      startGame(
        effective.map((pl) => pl.name),
        {
          difficulty: roomDifficulty,
          skins: effective.map((pl) => pl.skin),
          unlocks: effective.map((pl) => pl.unlocks.filter((id) => !id.startsWith("frag:"))),
          accessories: effective.map((pl) => pl.accessory),
          avoids: effective.map((pl) => pl.avoid),
          talents: effective.map((pl) => pl.talents),
          startBonuses: effective.map((pl, i) =>
            i === 0
              ? myStartBonus()
              : {
                  passive: pl.unlocks.includes("frag:passiva"),
                  rerollBan: pl.unlocks.includes("frag:reroll"),
                },
          ),
        },
      );
      broadcastStart();
    }
  };

  // ---- between-wave shop actions ----
  const buyPassiveUi = (id: string) => {
    soundRef.current.ensure();
    // Preço exibido = preço cobrado: a mesma fórmula da compra no núcleo,
    // COM a dificuldade (sem ela o card mostrava menos do que a compra
    // cobrava nas dificuldades acima do Normal e parecia faltar moeda).
    // Se faltar de verdade, avisa quanto falta e nem manda a compra.
    const def = id === "pocao" ? null : PASSIVE_BY_ID.get(id);
    const price =
      id === "pocao"
        ? potionPrice(hud.wave)
        : def
          ? passivePrice(def, hud.passives[id] ?? 0, hud.wave, hud.difficulty)
          : 0;
    if (hud.coins < price) {
      setShopFeedback(
        `🪙 Faltam ${price - hud.coins} moedas da run pra essa compra (preço 🪙 ${price}, você tem 🪙 ${hud.coins}).`,
      );
      return;
    }
    if (mode === "guest") {
      setShopFeedback("");
      buySeqRef.current = { id, seq: buySeqRef.current.seq + 1 };
    } else if (stateRef.current) {
      const ok = buyPassive(stateRef.current, 0, id);
      setShopFeedback(
        ok
          ? ""
          : id === "pocao"
            ? "🧪 Sua vida já está cheia — a poção não ia curar nada."
            : "🛍️ A vitrine mudou antes da compra fechar. Tenta de novo na passiva que está aparecendo agora.",
      );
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
    const price = rerollPrice(hud.shopRerolls, hud.wave);
    if (hud.coins < price) {
      setShopFeedback(
        `🪙 Faltam ${price - hud.coins} moedas da run pra roletar (preço 🪙 ${price}, você tem 🪙 ${hud.coins}).`,
      );
      return;
    }
    if (mode === "guest") {
      setShopFeedback("");
      rerollSeqRef.current += 1;
    } else if (stateRef.current) {
      const ok = rerollShop(stateRef.current, 0);
      setShopFeedback(ok ? "" : "🎲 Não deu pra roletar agora — a vitrine mudou. Tenta de novo.");
    }
  };

  const rerollChoiceUi = () => {
    soundRef.current.ensure();
    if (mode === "guest") {
      choiceRerollSeqRef.current += 1;
    } else if (stateRef.current) {
      rerollChoice(stateRef.current, 0);
    }
  };

  const banUi = (id: string) => {
    soundRef.current.ensure();
    if (mode === "guest") {
      banSeqRef.current = { id, seq: banSeqRef.current.seq + 1 };
    } else if (stateRef.current) {
      banPower(stateRef.current, 0, id);
    }
  };

  const chooseEventUi = (id: string) => {
    soundRef.current.ensure();
    if (mode === "guest") {
      eventSeqRef.current = { id, seq: eventSeqRef.current.seq + 1 };
      setHud((h) => ({ ...h, pendingEvent: null }));
    } else if (stateRef.current) {
      if (id === "__skip") skipEvent(stateRef.current, 0);
      else chooseEvent(stateRef.current, 0, id);
      setHud((h) => ({ ...h, pendingEvent: null }));
    }
  };

  const cycleSpeed = () => {
    const next = gameSpeed >= 2 ? 1 : gameSpeed >= 1.5 ? 2 : 1.5;
    setGameSpeed(next);
    gameSpeedRef.current = next;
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


  const changeLanguage = (next: Lang) => {
    setLang(next);
    prefsDirtyRef.current.add("language");
    persistPreferences({ language: next });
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

  const menuLabels = [
    tr("Você começa assim: uma bolinha indefesa."),
    tr("Um bracinho musculoso… já dá pra socar."),
    tr("Dois braços, garra e amebinhas orbitando. Agora sim."),
    tr("Fogo, gelo, vento e flor com borboletas: 38 mutações pra combinar."),
    tr("20 hordas, 4 chefões, lojinha de passivas e modo infinito. Chama os amigos e evolui junto!"),
  ];


  if (screen === "arena") {
    const myRankRow = arenaHud.ranking.find((r) => r.id === arenaMyIdRef.current);
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#04141c] text-[#e6fff5]">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label={tr("Placa pública do Modo Aberto")} />
        <div
          className="absolute inset-0 touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          role="application"
          aria-label={tr("Área de movimento: arraste para nadar")}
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
                {tr("Nv")}{" "}{arenaHud.level}
              </span>
              <span className="text-sm font-bold drop-shadow">{myName}</span>
              <span className="rounded-full bg-black/55 px-2 py-0.5 text-xs font-black text-[#ffc24d]">
                #{arenaHud.rank} {" "}{tr("de")}{" "}{arenaHud.total}
              </span>
            </div>
            <div className="mt-1.5 h-4 w-40 overflow-hidden rounded-full border border-white/25 bg-black/55">
              <div
                className={`h-full rounded-full transition-[width] duration-200 ${arenaHud.hp / Math.max(1, arenaHud.maxHp) < 0.28 ? "bg-[#ff5c5c]" : "bg-gradient-to-r from-[#1db87f] to-[#2ee6a8]"}`}
                style={{ width: `${Math.max(0, (arenaHud.hp / Math.max(1, arenaHud.maxHp)) * 100)}%` }}
              />
            </div>
            <div className="mt-0.5 text-xs font-bold text-white/90 drop-shadow">
              {arenaHud.hp} / {arenaHud.maxHp} {" "}{tr("de vida")}</div>
            <div className="mt-1 text-[26px] leading-7 font-black tabular-nums drop-shadow-[0_2px_8px_rgba(0,0,0,0.7)]">
              🍽️ {arenaHud.score}
            </div>
            <div className="text-[11px] font-bold text-white/80 drop-shadow">
              💀 {arenaHud.kills} {" "}{tr("absorvidos · comeu")}{" "}{arenaHud.eaten}
            </div>
            <div className="text-[11px] font-bold text-white/75 drop-shadow">
              🌐 {arenaHud.realCount} {" "}{tr("de verdade")}{arenaHud.realCount < arenaHud.total ? tf(" + {0} bots", arenaHud.total - arenaHud.realCount) : ""}
            </div>
            <div className="pointer-events-auto mt-2 flex gap-2">
              <button
                type="button"
                aria-label={muted ? tr("Ativar som") : tr("Silenciar")}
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
                {tr("Sair da placa")}</button>
            </div>
          </div>
        </div>

        {/* Top-right: live ranking */}
        <div className="pointer-events-none absolute top-0 right-0 pt-safe">
          <div className="mt-2.5 mr-2.5 w-44 rounded-3xl border border-[#ffc24d]/40 bg-[#04141c]/78 p-2.5 shadow-xl backdrop-blur sm:w-52">
            <div className="text-center text-xs font-black tracking-widest text-[#ffc24d]">
              {tr("🏆 RANKING AO VIVO")}</div>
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
                      {mine ? tr(" (você)") : ""}
                    </span>
                    <span className="shrink-0 font-black tabular-nums">{row.score}</span>
                  </li>
                );
              })}
            </ol>
            {!myRankRow && (
              <div className="mt-1 flex items-center gap-1.5 rounded-xl bg-[#2ee6a8]/25 px-2 py-1 text-xs font-black text-[#a8ffd9]">
                <span className="w-6 shrink-0 text-center text-[#ffc24d]">{arenaHud.rank}º</span>
                <span className="min-w-0 flex-1 truncate">{myName} {" "}{tr("(você)")}</span>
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
              {tr(f.text)}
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
          aria-label={tr("Turbo: segure para acelerar gastando tamanho")}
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
          {tr("TURBO (segura)")}</div>

        {arenaHud.respawnT > 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#02090e]/55 px-4">
            <div className="rise-in w-full max-w-sm rounded-[2rem] border border-[#ff5c5c]/50 bg-[#0a2a33]/95 p-6 text-center shadow-2xl">
              <div className="text-5xl" aria-hidden="true">💀</div>
              <h2 className="mt-2 text-2xl font-black">{tr("Você foi absorvido!")}</h2>
              <p className="mt-1.5 text-[#c8ece0]">
                {tr("Seu corpo virou comida pra placa inteira. Renasce como bolinha em")}{" "}
                <strong className="text-[#2ee6a8]">{Math.ceil(arenaHud.respawnT)}{tr("s")}</strong> {" "}{tr("— come bastante, foge dos grandões e volta pra briga.")}</p>
              <p className="mt-2 text-sm font-bold text-white/70">
                💀 {arenaHud.kills} {" "}{tr("absorvidos por você · caiu")}{" "}{arenaHud.deaths}{tr("x")}</p>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (screen === "game") {
    const build = { ...hud.muts, ...hud.actives };
    const synergies = activeSynergies(build);
    // Opção destacada na tela de evolução (a primeira vem destacada,
    // pra descrição já aparecer sem precisar tocar em nada).
    const choiceOptions = hud.pendingMine ?? [];
    const selectedChoiceId =
      selectedChoice && choiceOptions.includes(selectedChoice)
        ? selectedChoice
        : (choiceOptions[0] ?? null);
    const selectedActiveDef = selectedChoiceId
      ? ACTIVE_BY_ID.get(selectedChoiceId)
      : undefined;
    const selectedDef = selectedChoiceId
      ? (selectedActiveDef ?? MUTATION_BY_ID.get(selectedChoiceId))
      : undefined;
    const selectedLvl = selectedChoiceId ? (build[selectedChoiceId] ?? 0) + 1 : 1;
    const selectedCombo = selectedChoiceId
      ? SYNERGIES.find(
          (s) =>
            ((s.a === selectedChoiceId && (build[s.b] ?? 0) > 0) ||
              (s.b === selectedChoiceId && (build[s.a] ?? 0) > 0)) &&
            !synergies.some((x) => x.id === s.id),
        )
      : undefined;
    const diffDef = DIFFICULTIES[hud.difficulty] ?? DIFFICULTIES[0]!;
    const ownedActives = ACTIVES.filter((a) => (hud.actives[a.id] ?? 0) > 0);
    // Compartilhar build: gera a imagem da ameba evoluída (personagem,
    // acessório e mutações reais) e abre o menu nativo do celular ou
    // baixa o PNG. Tudo no cliente, sem sair do jogo.
    const shareBuild = async () => {
      const strainDef = STRAINS[hud.strain] ?? STRAINS[0]!;
      const powers = [...MUTATIONS, ...ACTIVES]
        .filter((d) => (build[d.id] ?? 0) > 0)
        .sort(
          (a, b) =>
            (hud.dmgByPower[b.id] ?? 0) - (hud.dmgByPower[a.id] ?? 0) ||
            (build[b.id] ?? 0) - (build[a.id] ?? 0),
        )
        .slice(0, 6)
        .map((d) => ({
          icon: d.icon,
          name: tr(d.name),
          level: build[d.id] ?? 1,
          color: d.color,
        }));
      try {
        const result = await shareBuildCard(
          {
            gameTitle: lang === "en" ? "Amoeba Game" : "Jogo da Ameba",
            playerName: myName,
            headline:
              hud.wave > hud.totalWaves
                ? tf("Horda {0} no infinito! ♾️", hud.wave)
                : hud.victory
                  ? tf("Fechou as {0} hordas! 🏆", hud.totalWaves)
                  : tf("Caiu na horda {0} de {1}", hud.wave, hud.totalWaves),
            difficultyName: tr(diffDef.name),
            difficultyColor: diffDef.color,
            strainLabel: tf("{0} {1} · {2}", strainDef.icon, tr(strainDef.name), tr(strainDef.title)),
            muts: build,
            skin: hud.skin,
            accessory: equippedAccessory,
            stats: [
              { label: tr("horda"), value: `🌊 ${hud.wave}` },
              { label: tr("tempo"), value: formatTime(hud.t) },
              { label: tr("absorvidos"), value: String(hud.kills) },
              { label: tr("evolução"), value: tf("Nv {0}", hud.level) },
              { label: tr("chefões"), value: String(hud.bosses) },
            ],
            powers,
            powersTitle: tr("🧬 Poderes principais"),
            levelShort: tr("Nv"),
            footer: tr("Absorva, evolua e feche as 20 hordas com os amigos!"),
          },
          tr("Minha ameba evoluída"),
          tf("Olha a build que eu montei no {0}! 🧫", lang === "en" ? "Amoeba Game" : "Jogo da Ameba"),
        );
        setShareMsg(
          result === "shared"
            ? tr("Imagem compartilhada! 📸")
            : result === "downloaded"
              ? tr("Imagem baixada! 📸 Posta onde quiser.")
              : "",
        );
      } catch {
        setShareMsg(tr("Não consegui gerar a imagem agora. Tenta de novo."));
      }
    };
    const shareButton = (
      <div>
        <button
          type="button"
          onClick={() => void shareBuild()}
          className="w-full rounded-full border-2 border-[#ff8ad8] bg-[#ff8ad8]/15 px-8 py-3.5 font-black text-[#ffc7ec] active:scale-95"
        >
          {tr("📸 Compartilhar minha build")}
        </button>
        {shareMsg && (
          <p role="status" className="mt-1.5 text-center text-sm font-black text-[#a8ffd9]">
            {shareMsg}
          </p>
        )}
      </div>
    );
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#04141c] text-[#e6fff5]">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label={tr("Placa de Petri do jogo")} />
        {/* touch layer */}
        <div
          className="absolute inset-0 touch-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          role="application"
          aria-label={tr("Área de movimento: arraste para nadar")}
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

        {/* HUD: vida grande em cima, XP + level logo embaixo dela */}
        <div className="pointer-events-none absolute inset-x-0 top-0 pt-safe">
          <div className="flex items-start justify-between gap-2 px-3 pt-2">
            <div className="w-[8.75rem] shrink-0 sm:w-60">
              <div className="rounded-2xl border border-white/20 bg-black/55 px-2.5 py-2 shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-[13px] font-black drop-shadow">{myName}</span>
                  <span className="shrink-0 text-xs font-black text-[#ffc24d]">🪙 {hud.coins}</span>
                </div>
                <div
                  className="relative mt-1.5 h-6 overflow-hidden rounded-lg border border-white/35 bg-black/75 shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)]"
                  role="progressbar"
                  aria-label={tf("Vida: {0} de {1}", Math.ceil(hud.hp), hud.maxHp)}
                  aria-valuenow={Math.ceil(hud.hp)}
                  aria-valuemin={0}
                  aria-valuemax={hud.maxHp}
                >
                  <div
                    className={`h-full transition-[width] duration-200 ${hud.hp / hud.maxHp < 0.28 ? "animate-pulse bg-gradient-to-r from-[#c81e3a] to-[#ff5c5c]" : "bg-gradient-to-r from-[#0f9d63] via-[#2ee6a8] to-[#8dffc7]"}`}
                    style={{ width: `${Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100))}%` }}
                  />
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-white/20" aria-hidden="true" />
                  <span className="absolute inset-0 flex items-center justify-between px-1.5 text-[11px] font-black text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
                    <span>{tr("❤️ VIDA")}</span>
                    <span className="tabular-nums">{Math.ceil(hud.hp)}/{hud.maxHp}</span>
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="shrink-0 rounded-md bg-[#ffc24d] px-1.5 py-0.5 text-[11px] leading-none font-black text-[#3a2703] shadow-[0_0_10px_rgba(255,194,77,0.55)]">
                    {tr("Nv")}{" "}{hud.level}
                  </span>
                  <div
                    className="relative h-4 min-w-0 flex-1 overflow-hidden rounded-md border border-[#ffc24d]/60 bg-black/75 shadow-[inset_0_2px_5px_rgba(0,0,0,0.8)]"
                    role="progressbar"
                    aria-label={tf("XP do nível {0}: {1} de {2}", hud.level, Math.floor(hud.xp), hud.xpNext)}
                    aria-valuenow={Math.floor(hud.xp)}
                    aria-valuemin={0}
                    aria-valuemax={hud.xpNext}
                  >
                    <div
                      className="h-full bg-gradient-to-r from-[#f59e0b] via-[#ffc24d] to-[#ffdf8a] shadow-[0_0_10px_rgba(255,194,77,0.8)] transition-[width] duration-200"
                      style={{ width: `${Math.min(100, (hud.xp / Math.max(1, hud.xpNext)) * 100)}%` }}
                    />
                    <span className="absolute inset-0 flex items-center justify-center text-[10px] leading-none font-black text-white tabular-nums [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]">
                      {tr("XP")}{" "}{Math.floor(hud.xp)}/{hud.xpNext}
                    </span>
                  </div>
                </div>
              </div>
              {mode !== "solo" && netStatusBadge("mt-1.5 backdrop-blur", true)}
              {hud.partners.map((partner) => (
                <div key={partner.name} className="mt-1.5">
                  <div className="text-xs font-bold text-[#a8e2ff] drop-shadow">
                    {partner.name} {" "}{tr("· Nv")}{" "}{partner.level}
                    {partner.down ? tr(" · CAÍDO!") : ""}
                    {hud.wavePhase === "shop" && partner.ready ? tr(" · pronto ✓") : ""}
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
            <div className="min-w-0 flex-1 px-1 text-center">
              <div className="text-[11px] font-black tracking-[0.2em] text-[#38c8ff] drop-shadow">
                {hud.wave > hud.totalWaves ? tr("MODO INFINITO") : tr(diffDef.name).toUpperCase()}
              </div>
              <div className="text-[19px] leading-6 font-black whitespace-nowrap tabular-nums drop-shadow-[0_2px_8px_rgba(0,0,0,0.7)] sm:text-[26px] sm:leading-7">
                <span className="hidden sm:inline">🌊 </span>{tr("Horda")}{" "}{hud.wave}
                <span className="text-base text-white/70">
                  {hud.wave > hud.totalWaves ? " ∞" : `/${hud.totalWaves}`}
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
                    {hud.waveLeft === 1 ? tf("falta {0} bicho", hud.waveLeft) : tf("faltam {0} bichos", hud.waveLeft)}
                  </div>
                </>
              )}
              {hud.wavePhase === "shop" && (
                <div className="mt-0.5 text-[11px] font-black text-[#2ee6a8] drop-shadow">
                  {tr("🛍️ lojinha aberta")}{isBossWave(hud.wave + 1) ? tf(" · ⚠ chefão na horda {0}!", hud.wave + 1) : ""}
                </div>
              )}
              <div className="mt-0.5 text-[11px] font-bold text-white/75 drop-shadow">
                {formatTime(hud.t)} · {hud.kills} {" "}{tr("absorvidos")}{hud.bosses > 0 ? ` · ${hud.bosses} ${hud.bosses > 1 ? tr("chefões") : tr("chefão")}` : ""}
                {" · "}{tr((MAPS[hud.map] ?? MAPS[0]!).name)}
              </div>
            </div>
            <div className="pointer-events-auto flex shrink-0 gap-2">
              <button
                type="button"
                aria-label={muted ? tr("Ativar som") : tr("Silenciar")}
                onClick={toggleMute}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/45 text-lg backdrop-blur"
              >
                {muted ? "🔇" : "🔊"}
              </button>
              <button
                type="button"
                aria-label={
                  paused
                    ? tr("Continuar")
                    : mode === "guest"
                      ? tr("Ver minha build e status")
                      : tr("Pausar e ver minha build e status")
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
                👹 {tr(hud.bossName).toUpperCase()} {" "}{tr("· HORDA")}{" "}{hud.wave}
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
              <div className="font-black" style={{ color: toast.color }}>{tr(toast.title)}</div>
              {toast.body && <div className="text-sm text-white/90">{tr(toast.body)}</div>}
            </div>
          ))}
          {hud.pendingPartner && !hud.pendingMine && (
            <div className="rounded-full bg-black/55 px-4 py-1.5 text-sm font-bold text-[#a8e2ff] backdrop-blur">
              {tr("Um parceiro está evoluindo…")}</div>
          )}
          {hud.down && !hud.over && (
            <div className="rounded-full bg-[#5c1220]/85 px-4 py-1.5 text-sm font-black text-[#ffb3b3] backdrop-blur">
              {tr("Você caiu! Um parceiro precisa ficar perto para te reviver.")}</div>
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
                  aria-label={tf("{0}{1}", tr(def.name), ready ? "" : tf(", recarregando {0} segundos", Math.ceil(cd)))}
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
                  <PowerSprite powerId={def.id} icon={def.icon} size={36} className="rounded-full" />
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
          aria-label={tr("Impulso")}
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
          <PowerSprite powerId="dash" icon="💨" size={46} className="rounded-full" />
        </button>
        <div className="pointer-events-none absolute right-5 bottom-4 w-20 text-center text-[11px] font-bold text-white/80 pb-safe">
          {tr("IMPULSO")}</div>

        {mode !== "solo" && !hud.over && (
          <div
            className="absolute bottom-10 left-4 z-30 grid grid-cols-2 gap-2 pb-safe"
            role="group"
            aria-label={tr("Emotes e ping pros parceiros")}
          >
            {SIGNAL_DEFS.map((def, i) => (
              <button
                key={def.id}
                type="button"
                disabled={signalWait}
                aria-label={tf("{0} (tecla {1})", tr(def.label), ["Z", "X", "C", "V"][i] ?? "")}
                title={tr(def.label)}
                className="flex h-12 w-12 items-center justify-center rounded-full border-2 bg-black/50 text-[22px] backdrop-blur transition active:scale-90 disabled:opacity-40"
                style={{ borderColor: def.color }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  sendSignal(def.id);
                }}
              >
                <span aria-hidden="true">{def.icon}</span>
              </button>
            ))}
          </div>
        )}

        {mode === "solo" && !hud.over && (
          <button
            type="button"
            onClick={cycleSpeed}
            aria-label={tf("Velocidade do jogo: {0} vezes. Toque pra mudar.", gameSpeed)}
            className="absolute bottom-10 left-4 z-30 rounded-full border border-white/25 bg-black/45 px-3.5 py-2 text-sm font-black text-white backdrop-blur-sm active:scale-95 pb-safe"
          >
            ⏩ {dec(String(gameSpeed))}{tr("x")}</button>
        )}

        {/* Pause: status + build icons (guest: build only, game runs on) */}
        {paused && !hud.over && (
          <BuildPanel
            hud={hud}
            synergies={synergies}
            guest={mode === "guest"}
            onClose={() => setPaused(false)}
            onLeave={() => void leaveToMenu()}
            onSellPassive={sellPassiveUi}
            options={options}
            onOptions={changeOptions}
            onLanguage={changeLanguage}
          />
        )}

        {/* Between-wave shop: coins buy passives; powers come from DNA */}
        {hud.wavePhase === "shop" && !hud.over && !shopMinimized && (
          <div className="absolute inset-0 z-40 overflow-y-auto overscroll-contain bg-gradient-to-t from-[#02090e] via-[#02090e]/96 to-[#02090e]/60 px-3 pb-safe">
            <div className="rise-in mx-auto flex min-h-full w-full max-w-2xl flex-col justify-end pt-4 pb-3">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <div className="text-sm font-black tracking-widest text-[#2ee6a8]">
                    {tr("✅ HORDA")}{" "}{hud.wave} {" "}{tr("VENCIDA!")}</div>
                  <h2 className="text-xl font-black sm:text-2xl">{tr("🛍️ Lojinha de passivas")}</h2>
                  <p className="text-xs font-bold text-white/65">
                    {tr("3 passivas sorteadas de")}{" "}{PASSIVES.length} {" "}{tr("— não curtiu? Roleta!")}{isBossWave(hud.wave + 1)
                      ? tf(" ⚠ A horda {0} tem chefão!", hud.wave + 1)
                      : tf(" Próxima: horda {0}{1}.", hud.wave + 1, hud.wave + 1 > hud.totalWaves ? " ∞" : "")}
                  </p>
                </div>
                <div className="shrink-0 rounded-full bg-[#ffc24d]/18 px-3.5 py-1.5 text-lg font-black text-[#ffc24d]">
                  🪙 {hud.coins}
                </div>
              </div>
              {shopFeedback && (
                <p role="status" className="mt-2.5 rounded-2xl border border-[#ff5c5c]/60 bg-[#5c1220]/90 px-3 py-2 text-center text-sm font-black text-[#ffb3b3]">
                  {tr(shopFeedback)}
                </p>
              )}
              {hud.pendingEvent && (
                <div className="mt-3 rounded-3xl border border-[#38c8ff]/50 bg-[#06222e]/95 px-3 py-2.5 sm:px-3.5 sm:py-3">
                  <p className="text-center font-black text-[#a8e2ff]">
                    {hud.pendingEvent.kind === "rumo"
                      ? tr("🧭 ESCOLHA DE RUMO — muda seu estilo daqui pra frente")
                      : tr("🧫 EVENTO DA PLACA — risco e recompensa, só pra você")}
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {hud.pendingEvent.options.map((id) => {
                      const def = PETRI_EVENT_BY_ID.get(id);
                      if (!def) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => chooseEventUi(id)}
                          aria-label={tf("{0}: {1}", tr(def.name), tr(def.desc))}
                          className="rounded-2xl border-2 bg-black/35 px-2 py-2.5 text-center active:scale-95"
                          style={{ borderColor: def.color }}
                        >
                          <span className="text-2xl leading-none" aria-hidden="true">{def.icon}</span>
                          <span className="mt-1 block text-[13px] leading-tight font-black" style={{ color: def.color }}>
                            {tr(def.name)}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-tight font-bold text-white/80">
                            {tr(def.desc)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => chooseEventUi("__skip")}
                    className="mt-2 w-full rounded-full border border-white/25 py-2 text-sm font-black text-white/75 active:scale-95"
                  >
                    {tr("Pular (sem risco, sem recompensa)")}</button>
                </div>
              )}
              {hud.modifiers.includes("sem-loja") ? (
                <p className="mt-4 rounded-3xl bg-[#0a2a33]/95 px-4 py-5 text-center font-black text-[#ffc24d]">
                  {tr("🚫 Desafio Sem Lojinha: nada de passivas — raridade alta vem mais fácil nas evoluções e cada horda paga 🪙 bônus.")}</p>
              ) : hud.shopOffers.length === 0 ? (
                <p className="mt-4 rounded-3xl bg-[#0a2a33]/95 px-4 py-5 text-center font-black text-[#ffc24d]">
                  {tr("👑 Você já maximizou todas as")}{" "}{PASSIVES.length} {" "}{tr("passivas!")}</p>
              ) : (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {hud.shopOffers.map((offerId) => {
                    const def = PASSIVE_BY_ID.get(offerId);
                    if (!def) return null;
                    const lvl = hud.passives[def.id] ?? 0;
                    const price = passivePrice(def, lvl, hud.wave, hud.difficulty);
                    const afford = hud.coins >= price;
                    const frame = rarityCardProps(def.rarity);
                    return (
                      <div
                        key={def.id}
                        className={`flex min-w-0 flex-col rounded-[1.6rem] border bg-[#0a2a33]/95 shadow-xl ${frame.className}`}
                        style={frame.style}
                      >
                        <button
                          type="button"
                          disabled={!afford}
                          onClick={() => buyPassiveUi(def.id)}
                          aria-label={tf("Comprar {0} ({1}) nível {2} por {3} moedas: {4}", tr(def.name), tr(powerRarityDef(def.rarity).name), lvl + 1, price, tr(def.desc))}
                          className="flex flex-1 flex-col items-center px-1.5 pt-2.5 pb-2.5 text-center transition-transform active:scale-95 disabled:opacity-45 sm:px-2 sm:pt-3"
                        >
                          <RarityBadge rarity={def.rarity} small />
                          <span className="mt-1.5 inline-flex"><PowerIcon powerId={def.id} icon={def.icon} color={def.color} size={56} /></span>
                          <span className="mt-1.5 text-[13px] leading-tight font-black break-words sm:text-sm" style={{ color: def.color }}>
                            {tr(def.name)}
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
                          {bodyPartLabel(def.id) ? (
                            <span className="mt-1 rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-black text-white/85">
                              🧩 {tr(bodyPartLabel(def.id)!)}
                            </span>
                          ) : null}
                          <span className="mt-1.5 mb-2 text-[11px] leading-snug font-bold text-white/85 sm:text-xs">
                            {tr(def.desc)}
                          </span>
                          {!afford && (
                            <span className="mt-0.5 text-[10px] font-black text-[#ffb3b3]">
                              {tr("faltam 🪙")}{" "}{price - hud.coins}
                            </span>
                          )}
                          <span
                            className={`mt-auto rounded-full px-3 py-1 text-sm font-black ${
                              afford ? "bg-[#ffc24d] text-[#3a2703]" : "bg-white/10 text-white/50"
                            }`}
                          >
                            🪙 {price}
                          </span>
                        </button>
                      </div>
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
                      ? tr("Roletar as 3 passivas de graça")
                      : tf("Roletar as 3 passivas por {0} moedas", rerollPrice(hud.shopRerolls, hud.wave))
                  }
                  className="flex-1 rounded-full border-2 border-[#ffc24d] bg-[#ffc24d]/15 px-4 py-3 font-black text-[#ffc24d] transition-transform active:scale-95 disabled:opacity-45"
                >
                  {tr("🎲 Roletar")}{" "}
                  {rerollPrice(hud.shopRerolls, hud.wave) === 0
                    ? tr("· GRÁTIS")
                    : `· 🪙 ${rerollPrice(hud.shopRerolls, hud.wave)}`}
                  <span className="block text-[10px] font-bold text-white/60">
                    {hud.shopRerolls === 0
                      ? tf("1ª roleta grátis · a próxima custa 🪙 {0}", rerollPrice(1, hud.wave))
                      : tf("próxima roleta: 🪙 {0}", rerollPrice(hud.shopRerolls + 1, hud.wave))}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={hud.coins < potionPrice(hud.wave) || hud.hp >= hud.maxHp}
                  onClick={() => buyPassiveUi("pocao")}
                  aria-label={tf("Comprar poção de cura por {0} moedas: recupera 32% da vida", potionPrice(hud.wave))}
                  className="rounded-full border border-[#3ce88a]/60 bg-[#3ce88a]/12 px-4 py-3 font-black text-[#3ce88a] transition-transform active:scale-95 disabled:opacity-45"
                >
                  {tr("🧪 Poção · 🪙")}{" "}{potionPrice(hud.wave)}
                  <span className="block text-[10px] font-bold text-white/60">{tr("recupera 32% da vida")}</span>
                </button>
              </div>
              {hud.shopOffers.length > 0 && hud.bansUsed < MAX_BANS + hud.bonusBans && !hud.modifiers.includes("sem-loja") && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {hud.shopOffers.map((id) => {
                    const def = PASSIVE_BY_ID.get(id);
                    const owned = (hud.passives[id] ?? 0) > 0;
                    return (
                      <button
                        key={`ban-shop-${id}`}
                        type="button"
                        disabled={owned}
                        onClick={() => banUi(id)}
                        aria-label={
                          owned
                            ? tf("{0} já é sua, não dá pra banir", def?.name ?? id)
                            : tf("Banir {0} pelo resto desta run", def?.name ?? id)
                        }
                        className="min-h-10 rounded-full border border-[#ff5c5c]/55 bg-[#ff5c5c]/10 px-2 py-2 text-xs font-black text-[#ffb3b3] active:scale-95 disabled:opacity-35"
                      >
                        {tr("🚫 Banir")}{owned ? tr(" (já é sua)") : ""}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="mt-2 text-center text-[11px] font-bold text-white/55">
                {tr("🪙 Moedas da run só valem dentro da partida (passiva, roleta e poção) — o que sobrar não vira carteira. 💰 Moedas da loja de acessórios caem a cada horda vencida.")}{!hud.modifiers.includes("sem-loja") && (
                  <>
                    {" "}★★★ {hud.shopPity >= SHOP_PITY_LIMIT
                      ? tr("épico+ garantido na próxima vitrine!")
                      : tf("épico+ garantido em {0} vitrine{1}.", Math.max(1, SHOP_PITY_LIMIT - hud.shopPity), SHOP_PITY_LIMIT - hud.shopPity === 1 ? "" : tr("s"))}
                  </>
                )}
              </p>
              <div className="sticky bottom-0 z-10 mt-2.5 flex gap-2.5 bg-[#02090e]/95 py-2 backdrop-blur">
                <button
                  type="button"
                  onClick={() => setShopMinimized(true)}
                  className="rounded-full border border-white/30 px-5 py-3.5 font-bold active:scale-95"
                >
                  {tr("Coletar DNA primeiro")}</button>
                <button
                  type="button"
                  onClick={nextWaveUi}
                  className="pulse-glow flex-1 rounded-full bg-[#2ee6a8] px-6 py-3.5 text-lg font-black text-[#03251b] active:scale-95"
                >
                  {mode === "guest"
                    ? hud.readyMine
                      ? tr("✓ Pronto! Esperando o anfitrião…")
                      : tf("Estou pronto pra horda {0} ▶", hud.wave + 1)
                    : tf("▶ Começar a horda {0}{1}", hud.wave + 1, isBossWave(hud.wave + 1) ? " 👹" : "")}
                </button>
              </div>
              {mode !== "solo" && hud.partners.length > 0 && (
                <p className="pb-1 text-center text-xs font-bold text-[#a8e2ff]">
                  {hud.partners.map((partner) => `${partner.name}: ${partner.ready ? tr("pronto ✓") : tr("comprando…")}`).join(" · ")}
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
                {tr("🛍️ Lojinha · 🪙")}{" "}{hud.coins}
              </button>
              <button
                type="button"
                onClick={nextWaveUi}
                className="pulse-glow rounded-full bg-[#2ee6a8] px-6 py-3.5 font-black text-[#03251b] active:scale-95"
              >
                {mode === "guest"
                  ? hud.readyMine
                    ? tr("✓ Pronto!")
                    : tf("Pronto pra horda {0} ▶", hud.wave + 1)
                  : tf("▶ Horda {0}", hud.wave + 1)}
              </button>
            </div>
          </div>
        )}

        {/* Mutation choice: opções lado a lado, só imagem e nome curto.
            Tocar/passar o mouse destaca uma e a descrição dela aparece
            na área única abaixo; evoluir de verdade é o botão verde. */}
        {hud.pendingMine && !hud.over && (
          <div className="absolute inset-0 z-40 overflow-y-auto overscroll-contain bg-gradient-to-t from-[#02090e] via-[#02090e]/92 to-[#02090e]/45 px-3 pb-safe">
            <div className="rise-in mx-auto flex min-h-full w-full max-w-2xl flex-col justify-end pt-3 pb-3">
              <div className="text-center">
                <div className="text-xs font-black tracking-widest text-[#ffc24d]">
                  {tr("🧬 DNA ABSORVIDO! · NÍVEL")}{" "}{hud.level}
                </div>
                <h2 className="text-xl font-black sm:text-2xl">{tr("Escolha sua evolução")}</h2>
                <p className="mt-0.5 text-[11px] font-bold text-white/60">
                  {tr("Toque pra ver a descrição · confirme no botão verde")}</p>
              </div>
              <div
                className="mt-2.5 grid gap-2 sm:gap-3"
                style={{
                  gridTemplateColumns: `repeat(${hud.pendingMine.length}, minmax(0, 1fr))`,
                }}
              >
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
                  const selected = id === selectedChoiceId;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedChoice(id)}
                      onMouseEnter={() => setSelectedChoice(id)}
                      onFocus={() => setSelectedChoice(id)}
                      aria-label={tf("Ver descrição de {0}, poder {1} de {2} estrela{3}, nível {4}{5}{6}: {7}", tr(def.name), tr(rarityDef.name), rarityDef.stars, rarityDef.stars > 1 ? tr("s") : "", lvl, activeDef ? tr(", habilidade ativa") : "", combo ? tf(", completa o combo {0}", tr(combo.name)) : "", tr(def.desc(lvl)))}
                      className={`relative flex min-w-0 flex-col items-center rounded-[1.4rem] border px-1 pt-2 pb-2 text-center shadow-xl transition-all duration-150 active:scale-95 sm:px-2 sm:pt-2.5 ${
                        selected ? "z-10 scale-[1.04]" : "opacity-75"
                      } ${frame.className}`}
                      style={{
                        ...frame.style,
                        boxShadow: selected
                          ? `0 0 0 2px #ffffff, 0 12px 30px rgba(0,0,0,0.6), 0 0 24px -2px ${def.color}`
                          : undefined,
                      }}
                    >
                      {selected && (
                        <span
                          aria-hidden="true"
                          className="absolute -top-2 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#2ee6a8] text-sm font-black text-[#03251b] shadow-lg"
                        >
                          ✓
                        </span>
                      )}
                      {combo && (
                        <span
                          aria-hidden="true"
                          className="absolute -top-2 -left-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#ffc24d] text-xs font-black text-[#3a2703] shadow-lg"
                        >
                          ★
                        </span>
                      )}
                      <RarityBadge rarity={def.rarity} small />
                      <span className="mt-1 flex h-5 items-center" aria-hidden="true">
                        {activeDef ? (
                          <span className="rounded-full px-2 py-0.5 text-[9px] font-black tracking-widest text-[#03251b]" style={{ background: def.color }}>
                            {tr("⚡ ATIVA")}</span>
                        ) : lvl >= def.max ? (
                          <span className="rounded-full bg-[#ffc24d] px-2 py-0.5 text-[9px] font-black tracking-widest text-[#3a2703]">
                            {tr("👑 MÁXIMO!")}</span>
                        ) : lvl === 1 ? (
                          <span className="rounded-full bg-[#2ee6a8] px-2 py-0.5 text-[9px] font-black tracking-widest text-[#03251b]">
                            {tr("✨ NOVO!")}</span>
                        ) : null}
                      </span>
                      <span className="relative inline-flex">
                        <AmebaPreview muts={previewMuts} passives={hud.passives} colorIdx={hud.skin} size={64} accessory={equippedAccessory} character={hud.strain} />
                        <span className="absolute -right-2 -bottom-1 inline-flex"><PowerIcon powerId={def.id} icon={def.icon} color={def.color} size={38} /></span>
                      </span>
                      <span
                        className="mt-0.5 flex min-h-8 items-center text-[13px] leading-tight font-black break-words sm:text-base"
                        style={{ color: def.color }}
                      >
                        {activeDef ? `${activeDef.icon} ` : ""}{tr(def.name)}
                      </span>
                      {bodyPartLabel(def.id) ? (
                        <span className="mt-0.5 rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-black text-white/85">
                          🧩 {tr(bodyPartLabel(def.id)!)}
                        </span>
                      ) : null}
                      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] font-black text-white/70">
                        {tr("Nv")}{" "}{lvl}
                        <span className="flex gap-1" aria-hidden="true">
                          {Array.from({ length: def.max }, (_, i) => (
                            <span
                              key={i}
                              className="h-1.5 w-2.5 rounded-full"
                              style={{
                                background:
                                  i < lvl ? rarityDef.color : "rgba(255,255,255,0.18)",
                              }}
                            />
                          ))}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {/* Descrição da opção destacada: uma área só, altura fixa
                  pra tela não pular ao trocar de opção. */}
              <div
                aria-live="polite"
                className="mt-2.5 flex min-h-[88px] flex-col justify-center rounded-[1.4rem] border bg-black/55 px-3.5 py-2.5 sm:min-h-[80px]"
                style={{ borderColor: selectedDef?.color ?? "rgba(255,255,255,0.25)" }}
              >
                {selectedDef && selectedChoiceId ? (
                  <>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-black" style={{ color: selectedDef.color }}>
                        {selectedActiveDef ? `${selectedActiveDef.icon} ` : ""}{tr(selectedDef.name)}
                      </span>
                      <span
                        className="text-[11px] font-black tracking-wider uppercase"
                        style={{ color: powerRarityDef(selectedDef.rarity).color }}
                      >
                        {"★".repeat(powerRarityDef(selectedDef.rarity).stars)}{" "}
                        {tr(powerRarityDef(selectedDef.rarity).name)} {" "}{tr("· Nv")}{" "}{selectedLvl}
                      </span>
                      {selectedActiveDef && (
                        <span className="text-[11px] font-bold text-white/60">
                          {tr("botão próprio · recarga")}{" "}{Math.round(selectedActiveDef.cooldown(selectedLvl))}{tr("s")}</span>
                      )}
                      {selectedCombo && (
                        <span className="rounded-full bg-[#ffc24d] px-2 py-0.5 text-[11px] font-black text-[#3a2703]">
                          {tr("★ Combo:")}{" "}{tr(selectedCombo.name)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[13px] leading-snug font-bold text-white/90 sm:text-sm">
                      {tr(selectedDef.desc(selectedLvl))}
                    </p>
                  </>
                ) : (
                  <p className="text-center text-sm font-bold text-white/70">
                    {tr("Toque numa opção acima pra ver o que ela faz.")}</p>
                )}
              </div>
              <button
                type="button"
                disabled={!selectedChoiceId}
                onClick={() => {
                  if (selectedChoiceId) chooseMutation(selectedChoiceId);
                }}
                aria-label={
                  selectedDef
                    ? tf("Confirmar evolução: {0}, nível {1}", tr(selectedDef.name), selectedLvl)
                    : tr("Confirmar evolução")
                }
                className="pulse-glow mt-2.5 w-full rounded-full bg-[#2ee6a8] px-6 py-3.5 text-lg font-black text-[#03251b] transition-transform active:scale-[0.98] disabled:opacity-45"
              >
                {tr("✅ Evoluir")}{selectedDef ? tf(": {0}", tr(selectedDef.name)) : ""}
              </button>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={rerollChoiceUi}
                  disabled={hud.coins < choiceRerollPrice(hud.choiceRerollsUsed, hud.bonusChoiceRerolls)}
                  aria-label={
                    hud.choiceRerollsUsed < FREE_CHOICE_REROLLS + hud.bonusChoiceRerolls
                      ? tf("Roletar as opções de evolução de graça ({0} grátis restantes)", FREE_CHOICE_REROLLS + hud.bonusChoiceRerolls - hud.choiceRerollsUsed)
                      : tf("Roletar as opções de evolução por {0} moedas da run", choiceRerollPrice(hud.choiceRerollsUsed, hud.bonusChoiceRerolls))
                  }
                  className="flex-1 rounded-full border-2 border-[#ffc24d] bg-[#ffc24d]/15 px-4 py-2.5 font-black text-[#ffc24d] active:scale-95 disabled:opacity-45"
                >
                  {tr("🎲 Roletar")}{" "}
                  {hud.choiceRerollsUsed < FREE_CHOICE_REROLLS + hud.bonusChoiceRerolls
                    ? tf("· GRÁTIS ({0})", FREE_CHOICE_REROLLS + hud.bonusChoiceRerolls - hud.choiceRerollsUsed)
                    : `· 🪙 ${choiceRerollPrice(hud.choiceRerollsUsed, hud.bonusChoiceRerolls)}`}
                </button>
                <button
                  type="button"
                  disabled={
                    !selectedChoiceId ||
                    hud.bansUsed >= MAX_BANS + hud.bonusBans ||
                    (build[selectedChoiceId] ?? 0) > 0
                  }
                  onClick={() => {
                    if (selectedChoiceId) banUi(selectedChoiceId);
                  }}
                  aria-label={
                    selectedDef && selectedChoiceId && (build[selectedChoiceId] ?? 0) > 0
                      ? tf("{0} já é seu, não dá pra banir", tr(selectedDef.name))
                      : tf("Banir {0} pelo resto desta run", selectedDef?.name ?? tr("a opção destacada"))
                  }
                  className="flex-1 rounded-full border border-[#ff5c5c]/55 bg-[#ff5c5c]/10 px-4 py-2.5 text-sm font-black text-[#ffb3b3] active:scale-95 disabled:opacity-35"
                >
                  {tr("🚫 Banir esta")}{selectedChoiceId && (build[selectedChoiceId] ?? 0) > 0 ? tr(" (já é sua)") : ""}
                </button>
              </div>
              <p className="mt-1.5 text-center text-[11px] font-bold text-white/55">
                {hud.pity >= PITY_LIMIT
                  ? tr("★★★ Épico+ garantido nesta escolha!")
                  : tf("★★★ Épico+ garantido em {0} escolha{1}", Math.max(1, PITY_LIMIT - hud.pity), PITY_LIMIT - hud.pity === 1 ? "" : tr("s"))}
                {" · "}{tr("🚫 Banimentos restantes:")}{" "}{MAX_BANS + hud.bonusBans - hud.bansUsed}
              </p>
              <p className="mt-1 hidden text-center text-xs text-white/60 sm:block">
                {tr("O tempo desacelera enquanto você escolhe. Poder que você já tem aparece mais pra upar — e absorver muito um bicho atrai a mutação dele.")}</p>
            </div>
          </div>
        )}

        {/* Victory overlay: progression unlocks, run may continue endless */}
        {showVictory && hud.awaitingChoice && !hud.over && (
          <div className="absolute inset-0 flex overflow-y-auto bg-[#02090e]/72 px-4 py-4 backdrop-blur-sm">
            <div className="rise-in m-auto w-full max-w-md rounded-[2rem] border-2 border-[#ffc24d] bg-[#0a2a33]/95 p-6 text-center shadow-2xl">
              <div className="text-5xl" aria-hidden="true">🏆</div>
              <h2 className="mt-2 text-3xl font-black text-[#ffc24d]">
                {tr("Você venceu as")}{" "}{hud.totalWaves} {" "}{tr("hordas no")}{" "}{tr(diffDef.name)}!
              </h2>
              <p className="mt-2 text-[#c8ece0]">
                {formatTime(hud.t)} {" "}{tr("de batalha,")}{" "}{hud.kills} {" "}{tr("inimigos absorvidos e")}{" "}
                {hud.bosses} {" "}{tr("chefões derrotados. O Devorador Primordial caiu!")}</p>
              <p className="mt-2 font-black text-[#ffc24d]">
                💰 +{hud.shopCoins} {" "}{tr("moedas da loja pelas hordas vencidas (as 🪙")}{" "}{hud.coins} {" "}{tr("da run são só pra passiva)")}</p>
              <p className="mt-1.5 font-black text-[#e3ccff]">
                ✨ +
                {Math.round(essenceForRun({
                  wave: hud.wave,
                  kills: hud.kills,
                  bosses: hud.bosses,
                  victory: true,
                  difficulty: hud.difficulty,
                  talents: myTalents,
                  modifiers: hud.modifiers,
                  totalWaves: hud.totalWaves,
                }) * (STRAINS[hud.strain]?.id === "primordial" ? 1.1 : 1) * (essenceBoostRuns > 0 ? 2 : 1))}{" "}
                {tr("de essência pra árvore de talentos")}{mode !== "guest" ? tr(" (e sobe se continuar no infinito)") : ""}
              </p>
              <p className="mt-2 text-sm font-bold text-white/80">
                {tr("E agora? Continue nas hordas infinitas — 21, 22, 23… cada vez mais fortes — pra ver até onde sua evolução aguenta, ou volte ao menu com a glória.")}</p>
              <div className="mt-4 space-y-1.5 text-left text-sm font-bold">
                {DIFFICULTIES[hud.difficulty + 1] && (
                  <p className="rounded-2xl bg-black/30 px-4 py-2.5">
                    {tr("🔓 Dificuldade")}{" "}<span style={{ color: DIFFICULTIES[hud.difficulty + 1]!.color }}>{tr(DIFFICULTIES[hud.difficulty + 1]!.name)}</span> {" "}{tr("liberada")}{" "}{tr("(DNA ×")}{DIFFICULTIES[hud.difficulty + 1]!.xpMul})
                  </p>
                )}
                {Object.entries(LOCKED_BY)
                  .filter(([, req]) => req === hud.difficulty)
                  .map(([id]) => {
                    const def = MUTATION_BY_ID.get(id) ?? ACTIVE_BY_ID.get(id);
                    return def ? (
                      <p key={id} className="rounded-2xl bg-black/30 px-4 py-2.5">
                        {tr("🔓 Poder")}{" "}<span style={{ color: def.color }}>{tr(def.name)}</span> {" "}{tr("entra nas escolhas")}</p>
                    ) : null;
                  })}
              </div>
              <div className="mt-6 flex flex-col gap-2.5">
                {mode === "guest" ? (
                  <p className="rounded-full bg-black/30 px-6 py-4 font-bold text-[#a8e2ff]">
                    {tr("Esperando")}{" "}{hostName || tr("o anfitrião")} {" "}{tr("decidir: hordas infinitas ou menu…")}</p>
                ) : (
                  <button
                    type="button"
                    onClick={continueEndlessUi}
                    className="pulse-glow rounded-full bg-[#ffc24d] px-8 py-4 text-lg font-black text-[#3a2703] active:scale-95"
                  >
                    {tr("♾️ Continuar: horda")}{" "}{hud.totalWaves + 1} {" "}{tr("e além!")}</button>
                )}
                {shareButton}
                <button
                  type="button"
                  onClick={() => void leaveToMenu()}
                  className="rounded-full border border-white/30 px-8 py-3.5 font-bold active:scale-95"
                >
                  {tr("Voltar ao menu e testar os desbloqueios")}</button>
              </div>
            </div>
          </div>
        )}

        {/* Game over */}
        {showOver && (
          <div className="absolute inset-0 flex overflow-y-auto bg-[#02090e]/78 px-4 py-4 backdrop-blur-sm">
            <div className="rise-in m-auto w-full max-w-md rounded-[2rem] border border-[#2ee6a8]/40 bg-[#0a2a33]/95 p-6 text-center shadow-2xl">
              <AmebaPreview muts={build} colorIdx={hud.skin} size={130} accessory={equippedAccessory} character={hud.strain} />
              <h2 className="mt-1 text-3xl font-black">
                {hud.victory ? tr("🏆 Fechou e foi longe!") : mode === "solo" ? tr("Você foi absorvido") : tr("Vocês foram absorvidos")}
              </h2>
              <p className="mt-1 font-black" style={{ color: diffDef.color }}>
                {tr("Dificuldade")}{" "}{tr(diffDef.name)} · {tr((MAPS[hud.map] ?? MAPS[0]!).name)}
              </p>
              <p className="mt-1 text-[#8fc7b8]">
                {hud.victory
                  ? tf("Fechou as {0} hordas e caiu na horda {1} do infinito. Lenda!", hud.totalWaves, hud.wave)
                  : tf("Caiu na horda {0} de {1}. Mas olha a criatura que você montou!", hud.wave, hud.totalWaves)}
              </p>
              <div className="mt-5 grid grid-cols-5 gap-2 text-center">
                {[
                  [`🌊 ${hud.wave}`, tr("horda")],
                  [formatTime(hud.t), tr("tempo")],
                  [String(hud.kills), tr("absorvidos")],
                  [tf("Nv {0}", hud.level), tr("evolução")],
                  [String(hud.bosses), tr("chefões")],
                ].map(([value, label]) => (
                  <div key={label} className="rounded-2xl bg-black/30 px-1 py-3">
                    <div className="text-lg font-black text-[#2ee6a8]">{value}</div>
                    <div className="text-[11px] font-bold text-white/60">{label}</div>
                  </div>
                ))}
              </div>
              <p className="mt-4 rounded-2xl bg-[#ffc24d]/15 px-4 py-2.5 font-black text-[#ffc24d]">
                💰 +{hud.shopCoins} {" "}{tr("moedas da loja pelas hordas vencidas!")}</p>
              <p className="mt-2 rounded-2xl bg-[#c792ff]/15 px-4 py-2.5 font-black text-[#e3ccff]">
                ✨ +
                {Math.round(essenceForRun({
                  wave: hud.wave,
                  kills: hud.kills,
                  bosses: hud.bosses,
                  victory: hud.victory,
                  difficulty: hud.difficulty,
                  talents: myTalents,
                  modifiers: hud.modifiers,
                  totalWaves: hud.totalWaves,
                }) * (STRAINS[hud.strain]?.id === "primordial" ? 1.1 : 1) * (essenceBoostRuns > 0 ? 2 : 1))}{" "}
                {tr("de essência — gasta na 🌳 árvore de talentos do menu!")}</p>
              {synergies.length > 0 && (
                <p className="mt-4 text-sm font-bold text-[#ffc24d]">
                  {tr("Combos ativados:")}{" "}{synergies.map((s) => tr(s.name)).join(" · ")}
                </p>
              )}
              {(() => {
                const allRows = Object.entries(hud.dmgByPower)
                  .filter(([, v]) => v > 0)
                  .sort((a, b) => b[1] - a[1]);
                const rows = allRows.slice(0, 6);
                if (rows.length === 0) return null;
                const total = allRows.reduce((acc, [, v]) => acc + v, 0) || 1;
                return (
                  <div className="mt-4 rounded-3xl bg-black/35 px-4 py-3.5 text-left">
                    <h3 className="font-black text-[#ffc24d]">{tr("⚔️ Quem fez o estrago")}</h3>
                    <ul className="mt-2 space-y-1.5">
                      {rows.map(([id, v]) => {
                        const def =
                          MUTATION_BY_ID.get(id) ?? ACTIVE_BY_ID.get(id) ?? PASSIVE_BY_ID.get(id) ?? TALENT_BY_ID.get(id);
                        const share = Math.round((v / total) * 100);
                        const defColor = def && "color" in def ? def.color : "#c792ff";
                        return (
                          <li key={id}>
                            <span className="flex items-baseline justify-between text-sm font-black">
                              <span style={{ color: defColor }}>
                                {def?.icon ?? "🧬"} {tr(def?.name) ?? id}
                              </span>
                              <span className="text-white/75">
                                {Math.round(v).toLocaleString(numLocale())} · {share}%
                              </span>
                            </span>
                            <span className="mt-0.5 block h-2 overflow-hidden rounded-full bg-white/12">
                              <span
                                className="block h-full rounded-full"
                                style={{ width: `${share}%`, background: defColor }}
                              />
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })()}
              <div className="mt-6 flex flex-col gap-2.5">
                {mode !== "guest" ? (
                  <button
                    type="button"
                    onClick={restart}
                    className="pulse-glow rounded-full bg-[#2ee6a8] px-8 py-4 text-lg font-black text-[#03251b] active:scale-95"
                  >
                    {tr("Nascer de novo como bolinha")}</button>
                ) : (
                  <p className="rounded-full bg-black/30 px-6 py-4 font-bold text-[#a8e2ff]">
                    {tr("Esperando")}{" "}{hostName || tr("seu amigo")} {" "}{tr("começar outra partida…")}</p>
                )}
                {shareButton}
                <button
                  type="button"
                  onClick={() => void leaveToMenu()}
                  className="rounded-full border border-white/30 px-8 py-3.5 font-bold active:scale-95"
                >
                  {tr("Voltar ao menu")}</button>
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
      <div className="lab min-h-dvh text-[#e6fff5]">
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
                    character={player ? player.skin : slot}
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
            {tr((DIFFICULTIES[roomDifficulty] ?? DIFFICULTIES[0]!).name)} · {TOTAL_WAVES} {" "}{tr("hordas · chefão a cada 5 · até 4 jogadores")}</p>
          <p
            className="mt-2 rounded-full border px-4 py-1.5 text-sm font-black"
            style={
              roomIsPublic
                ? { color: "#a8e2ff", borderColor: "rgba(56,200,255,0.6)", background: "rgba(56,200,255,0.12)" }
                : { color: "#ffc24d", borderColor: "rgba(255,194,77,0.6)", background: "rgba(255,194,77,0.1)" }
            }
          >
            {roomIsPublic
              ? tr("🌐 Servidor público — está na lista da aba Multijogador")
              : tr("🔒 Sala privada — só entra quem tiver o código")}
          </p>
          {netStatusBadge("mt-2")}
          {mode === "host" ? (
            <>
              <h1 className="mt-4 text-3xl font-black">
                {roomServerName ? tf("“{0}” está no ar", roomServerName) : tr("Sua sala está pronta")}
              </h1>
              <p className="mt-2 text-[#8fc7b8]">
                {roomIsPublic
                  ? tr("Qualquer jogador pode entrar pela lista de servidores da aba Multijogador. Quer chamar alguém direto? Manda esse código — a pessoa abre o Jogo da Ameba, vai na aba Multijogador, toca em entrar com código e digita:")
                  : tr("Manda esse código pros seus amigos — celular ou computador, de qualquer lugar. Cada um abre o Jogo da Ameba, vai na aba Multijogador, toca em entrar com código e digita:")}
              </p>
              <div
                className="mt-5 rounded-3xl border-2 border-dashed border-[#2ee6a8] bg-black/35 px-10 py-4 text-5xl font-black tracking-[0.3em] text-[#2ee6a8]"
                aria-label={tf("Código da sala: {0}", roomCode.split("").join(" "))}
              >
                {roomCode}
              </div>
              <button
                type="button"
                className="mt-3 rounded-full border border-[#2ee6a8]/60 px-5 py-2 text-sm font-black text-[#2ee6a8] active:scale-95"
                aria-label={tr("Copiar código da sala")}
                onClick={() => {
                  void navigator.clipboard
                    .writeText(roomCode)
                    .then(() => setRoomCodeCopied(true))
                    .catch(() => setRoomCodeCopied(false));
                }}
              >
                {roomCodeCopied ? tr("Código copiado! ✓ Manda pros amigos") : tr("📋 Copiar código")}
              </button>
            </>
          ) : (
            <>
              <h1 className="mt-4 text-3xl font-black">
                {roomServerName ? tf("Você entrou em “{0}”!", roomServerName) : tr("Você entrou na sala!")}
              </h1>
              <p className="mt-2 text-[#8fc7b8]">
                {hostName} {" "}{tr("vai começar a partida. Vocês nascem como bolinhas indefesas na mesma placa de Petri — e evoluem juntos pelas")}{" "}
                {TOTAL_WAVES} {" "}{tr("hordas.")}</p>
              <button
                type="button"
                className="mt-3 rounded-full border border-[#38c8ff]/60 px-5 py-2 text-sm font-black text-[#a8e2ff] active:scale-95"
                aria-label={tf("Copiar código da sala: {0}", roomCode.split("").join(" "))}
                onClick={() => {
                  void navigator.clipboard
                    .writeText(roomCode)
                    .then(() => setRoomCodeCopied(true))
                    .catch(() => setRoomCodeCopied(false));
                }}
              >
                {roomCodeCopied
                  ? tr("Código copiado! ✓ Chama mais um")
                  : tf("📋 Código da sala: {0} — copiar", roomCode)}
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
                      ? `${player.name}${isMe ? tr(" (você)") : ""}${slot === 0 ? tr(" · anfitrião") : ""}`
                      : slot === 1
                        ? tr("Esperando um amigo entrar…")
                        : tr("Vaga livre — chama mais um!")}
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
                ? tr("Aguardando pelo menos 1 amigo…")
                : tf("▶ Começar com {0} jogadores!", roster.length)}
            </button>
          ) : (
            <p className="mt-7 animate-pulse font-black text-[#38c8ff]">
              {tr("Aguardando")}{" "}{hostName || tr("o anfitrião")} {" "}{tr("começar…")}</p>
          )}
          <button
            type="button"
            onClick={() => void leaveToMenu()}
            className="mt-6 rounded-full border border-white/30 px-8 py-3 font-bold active:scale-95"
          >
            {tr("Voltar")}</button>
        </main>
      </div>
    );
  }

  // ---------- menu ----------
  // Tela inicial: arte de fundo do mar microscópico, amebinha herói
  // viva flutuando e menu em lista estilo jogo de PC (no celular a
  // lista fica embaixo do título, confortável pro dedo). Tocar num
  // item abre a seção; "← Menu" volta pra cá.
  const menuChips = (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ffc24d]/50 bg-black/45 px-3 py-1.5 text-sm font-black text-[#ffc24d] backdrop-blur-sm min-[900px]:px-4 min-[900px]:text-base" title={tr("Moedas da loja: ganhas por horda vencida, compram acessórios")}>
        💰 {coins}<span className="hidden sm:inline">{" "}{tr("da loja")}</span></span>
      <button
        type="button"
        onClick={() => setMenuTab("loja")}
        aria-label={tf("Abrir a lojinha de Fragmentos: você tem {0} Fragmentos Primordiais", fragments)}
        className="inline-flex items-center gap-1.5 rounded-full border border-[#c792ff]/60 bg-black/45 px-3 py-1.5 text-sm font-black text-[#e3ccff] backdrop-blur-sm transition active:scale-95 min-[900px]:px-4 min-[900px]:text-base"
      >
        🔮 {fragments}<span className="hidden sm:inline">{" "}{tr("fragmentos")}</span></button>
      <button
        type="button"
        onClick={() => setShowTalents(true)}
        aria-label={tf("Abrir a árvore de talentos: você tem {0} de essência e {1} pontos investidos", essence, myTalentPoints)}
        className="inline-flex items-center gap-1.5 rounded-full border border-[#c792ff]/60 bg-black/45 px-3 py-1.5 text-sm font-black text-[#e3ccff] backdrop-blur-sm transition active:scale-95 min-[900px]:px-4 min-[900px]:text-base"
      >
        ✨ {essence}<span className="hidden sm:inline">{" "}{tr("essência")} · 🌳 {myTalentPoints}{" "}{tr("talentos")}</span></button>
      {menuTab !== null && !ACCESSORIES_RETIRED && equippedAccessory && (
        <span className="rounded-full border border-white/20 bg-black/45 px-3 py-1.5 text-sm font-bold text-white/85 backdrop-blur-sm">
          {tr("Vestindo:")}{" "}{equippedNames.map((n) => tr(n)).join(" · ")}
        </span>
      )}
      <button
        type="button"
        onClick={() => setMenuTab("progresso")}
        aria-label={
          authUser
            ? tf("Conta de {0}: abrir progresso e conta", authUser.username)
            : tr("Entrar ou criar conta: abrir progresso e conta")
        }
        className="inline-flex items-center gap-1.5 rounded-full border border-[#2ee6a8]/60 bg-black/45 px-3 py-1.5 text-sm font-black text-[#a8f5dc] backdrop-blur-sm transition active:scale-95 min-[900px]:px-4 min-[900px]:text-base"
      >
        👤 {authUser ? authUser.username : tr("Entrar ou criar conta")}
      </button>
      <LanguageSelector onChange={changeLanguage} />
    </div>
  );

  return (
    <div className={`relative min-h-dvh overflow-x-clip bg-[#041e3d] text-[#e6fff5] ${menuTab !== null ? "lab" : ""}`}>
      <MenuBackdrop dim={menuTab !== null} />
      <SafeAreaTopScrim backgroundColor="transparent" />
      {menuTab === null && (
        <div className="absolute top-[8.5%] right-0 z-[5] hidden w-32 sm:w-44 min-[900px]:block lg:top-[13%] lg:right-[4%] lg:w-[430px]">
          <HeroAmeba character={selStrain} accessory={equippedAccessory} />
        </div>
      )}
      {menuTab === null && (
        <div className="absolute top-[242px] left-1/2 z-[6] w-[120px] -translate-x-1/2 min-[900px]:top-auto min-[900px]:right-[6.5%] min-[900px]:bottom-[5%] min-[900px]:left-auto min-[900px]:w-[216px] min-[900px]:translate-x-0">
          <PlayerAmebaBubble
            characterName={`${(STRAINS[selStrain] ?? STRAINS[0]!).name} · ${(STRAINS[selStrain] ?? STRAINS[0]!).title}`}
            glow={`${(STRAINS[selStrain] ?? STRAINS[0]!).color}88`}
            accessory={equippedAccessory}
            character={selStrain}
            accessoryName={equippedNames.length ? equippedNames.join(" · ") : null}
            playerName={myName}
            onOpen={() => setMenuTab("skins")}
          />
        </div>
      )}
      <main
        className={
          menuTab === null
            ? "relative z-10 mx-auto flex min-h-dvh w-full max-w-7xl flex-col px-5 pt-3 pb-safe min-[900px]:px-14 min-[900px]:pt-8"
            : "relative z-10 mx-auto w-full max-w-2xl px-4 pt-5 pb-12 min-[900px]:max-w-3xl min-[900px]:px-6"
        }
      >
        {menuTab === null ? (
          <>
            <div className="hud-bar rise-in min-[900px]:self-start">{menuChips}</div>
            <div className="rise-in mt-3 text-center min-[900px]:mt-4 min-[900px]:text-left">
              <h1 className="menu-title font-black tracking-tight uppercase italic">
                <span className="block text-[24px] leading-none text-white min-[900px]:text-4xl">
                  {lang === "en" ? "Amoeba" : "Jogo da"}</span>
                <span className="menu-title-ameba block text-[54px] leading-[0.95] min-[900px]:text-[82px]">
                  {lang === "en" ? "Game" : "Ameba"}</span>
              </h1>
              <p
                className="mx-auto mt-1.5 inline-block min-h-7 max-w-[320px] rounded-lg border-2 border-black bg-black/70 px-3 py-1 text-[13px] leading-snug font-black tracking-wide text-white uppercase shadow-[0_4px_0_rgba(0,0,0,0.8)] min-[900px]:mx-0 min-[900px]:max-w-sm min-[900px]:text-base"
                aria-live="polite"
              >
                {menuLabels[menuStage]}
              </p>
            </div>

            <nav
              className="mt-[224px] grid w-full grid-cols-3 gap-2 min-[900px]:mt-4 min-[900px]:flex min-[900px]:w-full min-[900px]:max-w-[450px] min-[900px]:flex-col min-[900px]:gap-1"
              aria-label={tr("Menu principal")}
            >
              {MENU_TABS.map((tab, i) => {
                const isPlay = tab.id === "jogar";
                const isMulti = tab.id === "multi";
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-label={tf("Abrir {0}", tr(tab.label))}
                    onClick={() => setMenuTab(tab.id)}
                    className={
                      isPlay
                        ? "menu-item pulse-glow col-span-3 flex min-h-[60px] items-center gap-3 rounded-2xl bg-[linear-gradient(92deg,#2fbf1f_0%,#63e62e_55%,#a8f53c_100%)] pr-5 pl-4 text-left min-[900px]:min-h-[60px]"
                        : isMulti
                          ? "menu-item col-span-3 flex min-h-[52px] items-center gap-3 rounded-2xl bg-[linear-gradient(92deg,#241436,#3b1d5e)] pr-4 pl-3.5 text-left min-[900px]:min-h-[44px]"
                          : "menu-item flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-2xl bg-[#101e26]/92 px-1 py-2 text-center min-[900px]:min-h-[38px] min-[900px]:py-1 min-[900px]:flex-row min-[900px]:justify-start min-[900px]:gap-3 min-[900px]:pr-4 min-[900px]:pl-3.5 min-[900px]:text-left"
                    }
                    style={{ animationDelay: `${i * 45}ms` }}
                  >
                    <span
                      className={
                        isPlay
                          ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[2.5px] border-black bg-[#0a2a12] text-xl text-white min-[900px]:h-12 min-[900px]:w-12 min-[900px]:text-2xl"
                          : "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl min-[900px]:h-9 min-[900px]:w-9 min-[900px]:text-lg"
                      }
                      style={isPlay ? undefined : { background: `${tab.color}30` }}
                      aria-hidden="true"
                    >
                      {isPlay ? "▶" : tab.icon}
                    </span>
                    <span
                      className={
                        isPlay
                          ? "flex-1 text-[34px] font-black tracking-wide text-white uppercase italic [text-shadow:0_3px_0_rgba(4,20,10,0.9)] min-[900px]:text-[42px]"
                          : isMulti
                            ? "flex-1 text-[24px] font-black tracking-wide text-white uppercase italic [text-shadow:0_3px_0_rgba(0,0,0,0.9)] min-[900px]:text-2xl"
                            : "text-[13px] leading-tight font-black tracking-wide text-white uppercase italic [text-shadow:0_2px_0_rgba(0,0,0,0.9)] min-[900px]:flex-1 min-[900px]:text-[21px]"
                      }
                    >
                      {tr(tab.label)}
                    </span>
                    <span
                      className={isPlay || isMulti ? "text-xl font-black text-white/90" : "hidden font-black text-white/45 min-[900px]:block"}
                      aria-hidden="true"
                    >
                      »
                    </span>
                  </button>
                );
              })}
            </nav>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setMenuTab(null)}
                aria-label={tr("Voltar ao menu principal")}
                className="menu-item flex min-h-11 items-center gap-2 rounded-full border border-white/25 bg-[#03182e]/65 px-5 font-black tracking-wide uppercase italic backdrop-blur-sm"
              >
                {tr("← Menu")}</button>
              <span className="menu-title text-xl font-black tracking-tight uppercase italic min-[900px]:text-2xl">
                {lang === "en" ? "Amoeba" : "Jogo da"}{" "}<span className="menu-title-ameba">{lang === "en" ? "Game" : "Ameba"}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border-2 border-black bg-[#63e62e] px-2.5 py-1 text-[11px] font-black tracking-[0.14em] text-[#0a2a12] uppercase shadow-[0_3px_0_rgba(0,0,0,0.8)]">
                <span className="lab-alert-dot inline-block h-1.5 w-1.5 rounded-full bg-[#0a2a12]" aria-hidden="true" />
                {tr("🧫 Placa de Petri")}</span>
            </div>
            <div className="hud-bar mt-4">{menuChips}</div>
          </>
        )}

        <div
          className={
            menuTab === null
              ? "hidden"
              : "lab-panel mt-4 rounded-[28px] px-4 pt-3 pb-7 min-[900px]:px-7"
          }
        >
        {menuTab === "jogar" && (
          <>
        <label className="mt-6 block text-sm font-bold text-[#8fc7b8]" htmlFor="player-name">
          {tr("Seu nome no jogo")}</label>
        <input
          {...FIELDS.createRoom.name}
          id="player-name"
          value={name}
          onChange={(e) => {
            prefsDirtyRef.current.add("name");
            setName(e.target.value);
          }}
          onBlur={() => persistPreferences({ name: name.trim() })}
          placeholder={tr("Ex.: Julio")}
          autoComplete="off"
          className="mt-1.5 w-full rounded-2xl border border-[#2ee6a8]/40 bg-black/35 px-4 py-3.5 text-lg font-bold text-white placeholder:text-white/35 focus:border-[#2ee6a8] focus:outline-none"
        />

        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#2ee6a8" }}>{tr("🎮 Jogar")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">{tr("Escolha a dificuldade e bora pra placa — solo aqui, e com a galera no 👥 Multijogador.")}</p>
        {/* Difficulty selector: clear one to unlock the next, right
            above the play buttons so choosing flows into playing */}
        <h3 className="mt-4 text-sm font-black tracking-wide text-[#8fc7b8]">
          {tr("1 · ESCOLHA A DIFICULDADE")}{" "}{cleared > 0 ? tf("· {0}/{1} fechadas", Math.min(cleared, DIFFICULTIES.length), DIFFICULTIES.length) : ""}
        </h3>
        <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label={tr("Dificuldade")}>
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
                    ? tf("{0}, bloqueada: feche no {1} para liberar", tr(d.name), tr(DIFFICULTIES[i - 1]?.name))
                    : tf("{0}, {1} hordas com chefão a cada 5, DNA vezes {2}", tr(d.name), TOTAL_WAVES, d.xpMul)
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
                  {locked ? "🔒 " : cleared > i ? "🏆 " : ""}{tr(d.name)}
                </span>
                <span className="mt-0.5 block text-[10px] font-black tracking-[0.18em] text-[#ffb3b3] uppercase">
                  {tr("☣ Nível de ameaça")}{" "}{i + 1}/{DIFFICULTIES.length}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-white/75">
                  {locked
                    ? tf("Feche no {0} para liberar", tr(DIFFICULTIES[i - 1]?.name))
                    : tf("{0} · {1} hordas · chefão a cada 5 · DNA ×{2}", tr(d.tagline), TOTAL_WAVES, d.xpMul)}
                </span>
                {!locked && (
                  <span className="mt-1 block text-[11px] leading-snug font-black text-[#e3ccff]">
                    {d.recommendedTalents > 0
                      ? tf("🌳 ~{0} pontos de talento recomendados · ✨ essência ×{1} · 💰 {2} da loja na run cheia{3}", d.recommendedTalents, dec(String(ESSENCE_DIFFICULTY_MUL[i] ?? 0.72)), shopCoinsForCampaign(i), d.sustainMul < 1 ? tf(" · 🩸 cura rende {0}%", Math.round(d.sustainMul * 100)) : "")
                      : tf("🌳 Fecha sem talentos · ✨ essência ×0,72 (farmar aqui rende pouco!) · 💰 {0} da loja na run cheia", shopCoinsForCampaign(i))}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <p className="mt-2.5 text-center text-sm font-bold text-white/70">
          {tr("🗺️ Mapas do")}{" "}{tr((DIFFICULTIES[selDifficulty] ?? DIFFICULTIES[0]!).name)}:{" "}
          {(MAP_POOLS[selDifficulty] ?? MAP_POOLS[0]!)
            .map((i) => tr((MAPS[i] ?? MAPS[0]!).name))
            .join(" · ")}{" "}
          {tr("— um é sorteado a cada partida.")}</p>

        <h3 className="mt-5 text-sm font-black tracking-wide text-[#8fc7b8]">
          {tr("2 · ESCOLHA SEU PERSONAGEM")}</h3>
        {(() => {
          const sel = STRAINS[selStrain] ?? STRAINS[0]!;
          return (
            <div className="lab-hero mt-2 rounded-[1.75rem] px-4 pt-7 pb-4 text-center" aria-label={tf("Personagem selecionado: {0}, {1}", tr(sel.name), tr(sel.title))}>
              <p className="relative z-[2] flex items-center justify-center gap-2 text-[11px] font-black tracking-[0.22em] text-[#ffb3b3] uppercase">
                <span className="lab-alert-dot inline-block h-2 w-2 rounded-full bg-[#ff2d2d]" aria-hidden="true" />
                {tr("☣ Câmara de contenção · seu personagem equipado")}</p>
              <div className="relative z-[2] flex justify-center">
                <AmebaPreview muts={{}} colorIdx={selSkin} size={196} accessory={equippedAccessory} character={selStrain} />
              </div>
              <p className="relative z-[2] text-3xl font-black tracking-wide uppercase italic" style={{ color: sel.color }}>
                {sel.icon} {tr(sel.name)}
              </p>
              <p className="relative z-[2] text-sm font-black tracking-wide text-white/85 uppercase">{tr(sel.title)}</p>
              <p className="relative z-[2] mx-auto mt-1 max-w-md text-sm font-bold text-white/70">{tr(sel.personality)}</p>
              <p className="relative z-[2] mx-auto mt-1 max-w-md text-[13px] font-bold text-[#a8ffd9]">{tr(sel.desc)}</p>
              {equippedNames.length > 0 && (
                <p className="relative z-[2] mt-1 text-[12px] font-black text-[#ffe9a8]">
                  {tr("Vestindo:")}{" "}{equippedNames.map((n) => tr(n)).join(" · ")}</p>
              )}
            </div>
          );
        })()}
        <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label={tr("Personagem jogável")}>
          {STRAINS.map((st, i) => {
            const locked = !strainUnlocked(i);
            return (
            <button
              key={st.id}
              type="button"
              role="radio"
              aria-checked={selStrain === i}
              disabled={locked}
              aria-label={locked ? tf("{0}, {1}, bloqueado: desbloqueie na lojinha de Fragmentos por 90 fragmentos", tr(st.name), tr(st.title)) : tf("{0}, {1}: {2}", tr(st.name), tr(st.title), tr(st.desc))}
              onClick={() => {
                setStrain(i);
                prefsDirtyRef.current.add("strain");
                persistPreferences({ strain: i });
              }}
              className={`flex flex-col items-center rounded-3xl border-2 px-2 py-2.5 text-center transition active:scale-95 ${locked ? "opacity-55 saturate-50" : ""}`}
              style={{
                borderColor: selStrain === i ? st.color : "rgba(255,255,255,0.16)",
                background: selStrain === i ? `${st.color}22` : "rgba(0,0,0,0.28)",
              }}
            >
              <AmebaPreview muts={{}} colorIdx={0} size={76} accessory={null} character={i} animate={selStrain === i} />
              <span className="mt-0.5 text-[15px] leading-tight font-black" style={{ color: st.color }}>
                {locked ? "🔒 " : ""}{tr(st.name)}
              </span>
              <span className="text-[11px] leading-tight font-black text-white/70">{tr(st.title)}</span>
              <span className="mt-0.5 text-[11px] leading-snug font-bold text-white/60">
                {locked ? tr("Personagem rara: lojinha de Fragmentos 🔮 (90).") : tr(st.personality)}
              </span>
            </button>
            );
          })}
        </div>

        <h3 className="mt-5 text-sm font-black tracking-wide text-[#8fc7b8]">
          {tr("3 · FORMATO E DESAFIOS (OPCIONAL)")}</h3>
        <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label={tr("Formato da partida")}>
          {[
            { short: false, label: "🌊 Run cheia", desc: "20 hordas, 4 chefões. Desbloqueia dificuldades." },
            { short: true, label: "⏱️ Run curta", desc: "10 hordas, 2 chefões. Sessão rapidinha, essência proporcional." },
          ].map((f) => (
            <button
              key={f.label}
              type="button"
              role="radio"
              aria-checked={shortRun === f.short}
              onClick={() => setShortRun(f.short)}
              className={`rounded-3xl border-2 px-3.5 py-3 text-left transition active:scale-95 ${
                shortRun === f.short
                  ? "border-[#2ee6a8] bg-[#2ee6a8]/15"
                  : "border-white/16 bg-black/28"
              }`}
            >
              <span className="font-black">{tr(f.label)}</span>
              <span className="mt-0.5 block text-xs leading-snug text-white/75">{tr(f.desc)}</span>
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {MODIFIERS.map((m) => {
            const active = selModifiers.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                role="switch"
                aria-checked={active}
                aria-label={tf("Desafio {0}: {1} Essência extra de {2}%.", tr(m.name), tr(m.desc), Math.round(m.essenceBonus * 100))}
                onClick={() =>
                  setSelModifiers((prev) =>
                    active ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                  )
                }
                className="rounded-3xl border-2 px-3.5 py-3 text-left transition active:scale-95"
                style={{
                  borderColor: active ? m.color : "rgba(255,255,255,0.16)",
                  background: active ? `${m.color}22` : "rgba(0,0,0,0.28)",
                }}
              >
                <span className="font-black" style={{ color: m.color }}>
                  {active ? "✓ " : ""}{m.icon} {tr(m.name)}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-white/75">
                  {tr(m.desc)} <strong className="text-[#e3ccff]">✨ +{Math.round(m.essenceBonus * 100)}%</strong>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-3xl border border-[#c792ff]/45 bg-[#c792ff]/10 px-4 py-3.5">
          <p className="font-black text-[#e3ccff]">{tr("📅 Desafio do dia ·")}{" "}{todayKey().split("-").reverse().join("/")}</p>
          <p className="mt-0.5 text-sm font-bold text-white/75">
            {tr("Mesma placa, mesmos eventos e mesmas ofertas pra todo mundo hoje, com o mutador")}{" "}
            <strong>
              {MODIFIERS.find((m) => m.id === dailyModifier(todayKey()))?.icon}{" "}
              {tr(MODIFIERS.find((m) => m.id === dailyModifier(todayKey()))?.name)}
            </strong>
            {tr(". Ranking do dia na aba 🏆.")}</p>
          <button
            type="button"
            onClick={() => playSolo(todayKey())}
            className="mt-2.5 w-full rounded-full bg-[#c792ff] px-6 py-3 font-black text-[#2a0a4a] transition active:scale-95"
          >
            {tr("📅 Jogar o desafio de hoje")}</button>
          <p className="mt-3 text-sm font-black text-[#e3ccff]">{tr("🎯 Missões de hoje · ✨ 18 + 🔮 6 fragmentos cada · fechar as 3 paga +🔮 10 de bônus")}</p>
          <ul className="mt-1 space-y-1 text-sm font-bold text-white/80">
            {missionsForDay(todayKey()).map((mission, i) => {
              const done =
                progress.data?.missionsDay === todayKey() &&
                ((progress.data?.missionsDone ?? 0) & (1 << i)) !== 0;
              return (
                <li key={mission.id} className={done ? "text-[#2ee6a8]" : ""}>
                  {done ? "✅" : mission.icon} {tr(mission.text)}
                  {done ? tr(" · feita!") : ""}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="mt-3 rounded-3xl border border-[#38c8ff]/45 bg-[#38c8ff]/10 px-4 py-3.5">
          <p className="font-black text-[#a8e2ff]">
            {tr("📆 Desafio da semana · a partir de")}{" "}
            {weekKeyOf().split("-").reverse().join("/")}
          </p>
          <p className="mt-0.5 text-sm font-bold text-white/75">
            {tr("Uma run especial por semana, mesma placa pra todo mundo, com dois mutadores combinados:")}{" "}
            <strong>
              {weeklyModifiers(weekKeyOf())
                .map((id) => {
                  const m = MODIFIERS.find((x) => x.id === id);
                  return m ? `${m.icon} ${tr(m.name)}` : id;
                })
                .join(" + ")}
            </strong>
            {tr(". Metas pagam Fragmento Primordial e o ranking da semana fica na aba 🏆. Segunda-feira vira a regra!")}
          </p>
          <ul className="mt-2 space-y-1 text-sm font-bold text-white/80">
            {WEEKLY_TIERS.map((tier, i) => {
              const claimed =
                progress.data?.weeklyKey === weekKeyOf() &&
                ((progress.data?.weeklyClaimed ?? 0) & (1 << i)) !== 0;
              return (
                <li key={tier.wave} className={claimed ? "text-[#2ee6a8]" : ""}>
                  {claimed ? "✅" : "🔮"}{" "}
                  {tier.victory
                    ? tf("Feche a run da semana: +{0} 🔮 Fragmentos", tier.fragments)
                    : tf("Chegue à horda {0}: +{1} 🔮 Fragmentos", tier.wave, tier.fragments)}
                  {claimed ? tr(" · resgatado!") : ""}
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={() => playSolo(null, weekKeyOf())}
            className="mt-2.5 w-full rounded-full bg-[#38c8ff] px-6 py-3 font-black text-[#03263a] transition active:scale-95"
          >
            {tf("📆 Jogar o desafio da semana (vale até {0} 🔮)", WEEKLY_TOTAL_FRAGMENTS)}
          </button>
          <button
            type="button"
            onClick={() => {
              void api
                .claimWeekly({ clientId, week: weekKeyOf() })
                .then((res) => {
                  setWeeklyMsg(
                    res.grantedFragments > 0
                      ? tf("+{0} 🔮 Fragmentos resgatados! Melhor horda da semana: {1}.", res.grantedFragments, res.bestWave)
                      : res.bestWave > 0
                        ? tf("Nada novo pra resgatar. Melhor horda da semana: {0}.", res.bestWave)
                        : tr("Você ainda não jogou o desafio desta semana."),
                  );
                  queryClient.invalidateQueries({ queryKey: ["progress"] });
                })
                .catch(() => setWeeklyMsg(tr("Não consegui resgatar agora. Tenta de novo.")));
            }}
            className="mt-2 w-full rounded-full border border-[#38c8ff]/60 px-6 py-2.5 font-black text-[#a8e2ff] transition active:scale-95"
          >
            {tr("🔮 Resgatar metas da semana")}
          </button>
          {weeklyMsg && (
            <p role="status" className="mt-2 text-center text-sm font-black text-[#a8ffd9]">
              {weeklyMsg}
            </p>
          )}
        </div>

        {progress.data?.hasSavedRun && (
          <button
            type="button"
            onClick={() => void resumeSolo()}
            className="mt-3 w-full rounded-full border-2 border-[#ffc24d] bg-[#ffc24d]/15 px-6 py-3.5 font-black text-[#ffc24d] transition active:scale-95"
          >
            {tr("▶️ Retomar a run salva (da lojinha onde você parou)")}</button>
        )}

        <button
          type="button"
          onClick={() => setShowOptions((v) => !v)}
          aria-expanded={showOptions}
          className="mt-3 w-full rounded-full border border-white/25 px-6 py-3 font-black transition active:scale-95"
        >
          {tr("⚙️ Opções de clareza e performance")}{" "}{showOptions ? "▲" : "▼"}
        </button>
        {showOptions && (
          <div className="mt-2">
            <OptionsPanel options={options} onChange={changeOptions} onLanguage={changeLanguage} />
          </div>
        )}

        <h3 className="mt-5 text-sm font-black tracking-wide text-[#8fc7b8]">
          {tr("4 · BORA JOGAR")}</h3>
        <button
          type="button"
          onClick={() => playSolo()}
          className="pulse-glow mt-2 w-full rounded-full bg-[#2ee6a8] px-8 py-4.5 text-xl font-black text-[#03251b] transition active:scale-95"
        >
          {tr("▶ Jogar sozinho")}</button>
        <button
          type="button"
          onClick={() => setMenuTab("multi")}
          aria-label={tr("Abrir o Multijogador: hospedar servidor, entrar com código ou escolher um servidor da lista")}
          className="mt-3 w-full rounded-full border-2 border-[#38c8ff] bg-[#38c8ff]/15 px-8 py-4 text-lg font-black text-[#a8e2ff] transition active:scale-95"
        >
          {tr("👥 Multijogador — servidores e salas")}</button>
        <p className="mt-2 text-center text-sm font-bold text-white/70">
          {tr("Hospede um servidor pra galera entrar, entre com o código de um amigo ou escolha um servidor aberto na lista. E tem a placa pública do Modo Aberto, pra até 30 amebas!")}</p>

          </>
        )}

        {menuTab === "multi" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#38c8ff" }}>{tr("👥 Multijogador")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">
          {tr("Hospede um servidor pra galera entrar, entre com o código de um amigo ou escolha um servidor aberto na lista — até 4 amebas por partida.")}</p>

        {netStatusBadge("mt-3 text-center")}

        <label className="mt-5 block text-sm font-bold text-[#8fc7b8]" htmlFor="player-name-multi">
          {tr("Seu nome no jogo")}</label>
        <input
          {...FIELDS.createRoom.name}
          id="player-name-multi"
          value={name}
          onChange={(e) => {
            prefsDirtyRef.current.add("name");
            setName(e.target.value);
          }}
          onBlur={() => persistPreferences({ name: name.trim() })}
          placeholder={tr("Ex.: Julio")}
          autoComplete="off"
          className="mt-1.5 w-full rounded-2xl border border-[#38c8ff]/40 bg-black/35 px-4 py-3.5 text-lg font-bold text-white placeholder:text-white/35 focus:border-[#38c8ff] focus:outline-none"
        />

        {lobbyError && (
          <p role="alert" className="mt-3 rounded-2xl bg-[#5c1220]/70 px-4 py-3 text-center font-bold text-[#ffb3b3]">
            {tr(lobbyError)}
          </p>
        )}

        <h3 className="mt-6 text-sm font-black tracking-wide text-[#8fc7b8]">
          {tr("🖥️ HOSPEDAR UM SERVIDOR")}</h3>
        <section className="mt-2 rounded-3xl bg-black/28 p-4" aria-label={tr("Hospedar um servidor")}>
          <label className="block text-sm font-bold text-[#8fc7b8]" htmlFor="server-name">
            {tr("Nome do servidor")}{" "}<span className="font-bold text-white/45">{tr("(opcional)")}</span>
          </label>
          <input
            {...FIELDS.createRoom.serverName}
            id="server-name"
            value={serverName}
            onChange={(e) => setServerName(e.target.value)}
            placeholder={tf("Sala do {0}", myName)}
            autoComplete="off"
            className="mt-1.5 w-full rounded-2xl border border-white/25 bg-black/35 px-4 py-3 text-base font-bold text-white placeholder:text-white/35 focus:border-[#38c8ff] focus:outline-none"
          />

          <p className="mt-4 text-sm font-bold text-[#8fc7b8]">{tr("Dificuldade da partida")}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Dificuldade do servidor")}>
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
                      ? tf("{0}, bloqueada: feche no {1} para liberar", tr(d.name), tr(DIFFICULTIES[i - 1]?.name))
                      : tf("Dificuldade {0}", tr(d.name))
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
                  {locked ? "🔒 " : cleared > i ? "🏆 " : ""}{tr(d.name)}
                </button>
              );
            })}
          </div>

          <p className="mt-4 text-sm font-bold text-[#8fc7b8]">{tr("Quem pode entrar?")}</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={tr("Visibilidade do servidor")}>
            <button
              type="button"
              role="radio"
              aria-checked={hostPublic}
              aria-label={tr("Servidor público: aparece na lista de servidores para qualquer jogador entrar")}
              onClick={() => setHostPublic(true)}
              className="rounded-2xl border-2 px-3 py-2.5 font-black transition active:scale-95"
              style={{
                borderColor: hostPublic ? "#38c8ff" : "rgba(255,255,255,0.16)",
                background: hostPublic ? "rgba(56,200,255,0.16)" : "rgba(0,0,0,0.28)",
                color: hostPublic ? "#a8e2ff" : "rgba(255,255,255,0.75)",
              }}
            >
              {tr("🌐 Público")}<span className="block text-xs font-bold opacity-80">{tr("aparece na lista abaixo")}</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!hostPublic}
              aria-label={tr("Sala privada: só entra quem tiver o código")}
              onClick={() => setHostPublic(false)}
              className="rounded-2xl border-2 px-3 py-2.5 font-black transition active:scale-95"
              style={{
                borderColor: !hostPublic ? "#ffc24d" : "rgba(255,255,255,0.16)",
                background: !hostPublic ? "rgba(255,194,77,0.14)" : "rgba(0,0,0,0.28)",
                color: !hostPublic ? "#ffc24d" : "rgba(255,255,255,0.75)",
              }}
            >
              {tr("🔒 Privado")}<span className="block text-xs font-bold opacity-80">{tr("só com o código")}</span>
            </button>
          </div>
          <p className="mt-2 text-sm font-bold text-white/65">
            {hostPublic
              ? tr("Seu servidor fica visível na lista enquanto você espera na sala — qualquer jogador pode entrar, sem precisar do código.")
              : tr("Sua sala não aparece na lista. Você copia o código na sala e manda só pra quem você quer chamar.")}
          </p>

          <button
            type="button"
            disabled={busy}
            onClick={() => void createRoom()}
            className="mt-3 w-full rounded-full bg-[#38c8ff] px-8 py-4 text-lg font-black text-[#04263b] transition active:scale-95 disabled:opacity-50"
          >
            {hostPublic ? tr("🖥️ Hospedar servidor público") : tr("🔒 Criar sala privada")}
          </button>
        </section>

        <h3 className="mt-6 text-sm font-black tracking-wide text-[#8fc7b8]">
          {tr("🔑 ENTRAR COM CÓDIGO")}</h3>
        <section className="mt-2 rounded-3xl bg-black/28 p-4" aria-label={tr("Entrar com código")}>
          <div className="flex gap-2">
            <input
              {...FIELDS.joinRoom.code}
              aria-label={tr("Código da sala")}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder={tr("CÓDIGO")}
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
              {tr("Entrar")}</button>
          </div>
          <p className="mt-2 text-sm font-bold text-white/65">
            {tr("Quem hospeda copia o código na sala dele e te manda — cola aqui e entra direto, sem procurar na lista.")}</p>
        </section>

        <div className="mt-6 flex items-center gap-3">
          <h3 className="text-sm font-black tracking-wide text-[#8fc7b8]">
            {tr("🌐 SERVIDORES ABERTOS")}{servers.data && servers.data.servers.length > 0
              ? tf(" · {0} esperando jogador", servers.data.servers.length)
              : ""}
          </h3>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
          <button
            type="button"
            onClick={() => void servers.refetch()}
            disabled={servers.isFetching}
            aria-label={tr("Atualizar lista de servidores")}
            className="shrink-0 rounded-full border border-[#38c8ff]/60 px-3.5 py-1.5 text-sm font-black text-[#a8e2ff] transition active:scale-95 disabled:opacity-50"
          >
            {servers.isFetching ? tr("⏳ Atualizando…") : tr("🔄 Atualizar")}
          </button>
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">
          {tr("Gente hospedando agora, esperando companhia pra começar. A lista se atualiza sozinha a cada poucos segundos.")}</p>

        {servers.isPending ? (
          <p className="mt-3 rounded-3xl bg-black/28 px-4 py-6 text-center font-bold text-white/70" aria-live="polite">
            {tr("🔎 Procurando servidores abertos…")}</p>
        ) : servers.isError ? (
          <div className="mt-3 rounded-3xl bg-black/28 px-4 py-6 text-center">
            <p className="font-bold text-[#ffb3b3]">
              {tr("Não consegui carregar a lista de servidores agora.")}</p>
            <button
              type="button"
              onClick={() => void servers.refetch()}
              className="mt-3 rounded-full bg-[#38c8ff] px-6 py-2.5 font-black text-[#04263b] transition active:scale-95"
            >
              {tr("Tentar de novo")}</button>
          </div>
        ) : servers.data.servers.length === 0 ? (
          <div className="mt-3 rounded-3xl bg-black/28 px-4 py-6 text-center">
            <p className="text-3xl" aria-hidden="true">🫧</p>
            <p className="mt-1 font-black text-white/85">
              {tr("Nenhum servidor aberto agora")}</p>
            <p className="mt-1 text-sm font-bold text-white/65">
              {tr("A placa tá quietinha… Hospeda um servidor público aí em cima e seja o primeiro da lista — ou chama um amigo pelo código!")}</p>
          </div>
        ) : (
          <ul className="mt-3 space-y-2.5" aria-label={tr("Lista de servidores abertos")}>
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
                          character={pl.skin}
                        />
                      ))}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-lg leading-tight font-black">
                        {s.serverName}
                        {s.isMine && <span className="text-[#38c8ff]"> {" "}{tr("(seu)")}</span>}
                      </p>
                      <p className="truncate text-sm font-bold text-white/65">
                        {tr("Anfitrião:")}{" "}{s.hostName}
                        {s.playerCount > 1
                          ? tf(" · na sala: {0}", s.players.map((pl) => pl.name).join(", "))
                          : tr(" · esperando companhia")}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs font-black">
                    <span
                      className="rounded-full border px-2.5 py-1"
                      style={{ color: diff.color, borderColor: diff.color }}
                    >
                      {tr(diff.name)}
                    </span>
                    <span className="rounded-full border border-white/25 px-2.5 py-1 text-white/85">
                      👥 {s.playerCount}/{s.maxPlayers} {" "}{tr("jogadores")}</span>
                    <span className="rounded-full border border-white/25 px-2.5 py-1 text-white/85">
                      {tr("⏳ esperando há")}{" "}
                      {s.waitingSeconds < 60
                        ? `${s.waitingSeconds}s`
                        : `${Math.floor(s.waitingSeconds / 60)}min`}
                    </span>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      aria-label={tf("Copiar código do servidor {0}: {1}", s.serverName, s.code.split("").join(" "))}
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(s.code)
                          .then(() => setCopiedServerCode(s.code))
                          .catch(() => setCopiedServerCode(""));
                      }}
                      className="shrink-0 rounded-2xl border border-[#38c8ff]/60 px-4 py-3 font-black tracking-[0.18em] text-[#a8e2ff] transition active:scale-95"
                    >
                      {copied ? tr("✓ Copiado") : `📋 ${s.code}`}
                    </button>
                    <button
                      type="button"
                      disabled={busy || s.isMine}
                      onClick={() => void joinRoom(s.code)}
                      aria-label={
                        s.isMine
                          ? tf("Servidor {0} é seu", s.serverName)
                          : tf("Entrar no servidor {0}, do anfitrião {1}, {2} de {3} jogadores, dificuldade {4}", s.serverName, s.hostName, s.playerCount, s.maxPlayers, tr(diff.name))
                      }
                      className="flex-1 rounded-2xl bg-[#38c8ff] px-6 py-3 text-lg font-black text-[#04263b] transition active:scale-95 disabled:opacity-50"
                    >
                      {s.isMine
                        ? tr("Seu servidor")
                        : s.alreadyIn
                          ? tr("Voltar pra sala")
                          : tr("Entrar ▶")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <h3 className="mt-6 text-sm font-black tracking-wide text-[#8fc7b8]">
          {tr("🌐 PLACA PÚBLICA")}</h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => void joinOpenArena()}
          className="mt-2 w-full rounded-full border-2 border-[#c792ff] bg-[#c792ff]/18 px-8 py-4 text-lg font-black text-[#e3ccff] transition active:scale-95 disabled:opacity-50"
        >
          {tr("🌐 Modo Aberto — placa pública (até 30)")}{servers.data && servers.data.arenaCount > 0
            ? tf(" · {0} {1} lá agora", servers.data.arenaCount, servers.data.arenaCount === 1 ? "ameba" : "amebas")
            : ""}
        </button>
        <p className="mt-2 text-center text-sm font-bold text-white/70">
          {tr("Sem hordas e sem fim: comida farta brotando no chão, mobs pra farmar XP, PvP pra absorver os rivais e ranking ao vivo de quem está mais fidado. Bots completam a placa até 30 — chama a galera pelo link do jogo!")}</p>

          </>
        )}

        {menuTab === "talentos" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#c792ff" }}>{tr("🌳 Evolução permanente")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">{tr("Essência ✨ vira talento, e talento fica pra sempre.")}</p>

        <button
          type="button"
          onClick={() => setShowTalents(true)}
          aria-label={tr("Abrir a árvore de talentos permanentes")}
          className="rarity-glow mt-3 w-full rounded-full border-2 border-[#c792ff] bg-[#c792ff]/18 px-8 py-4 text-lg font-black text-[#e3ccff] transition active:scale-95"
          style={{ ["--rarity" as string]: "#c792ff" } as CSSProperties}
        >
          {tr("🌳 Árvore de Talentos — upgrades permanentes")}</button>
        <p className="mt-2 text-center text-sm font-bold text-white/70">
          ✨ {essence} {" "}{tr("de essência pra gastar ·")}{" "}{myTalentPoints} {" "}{tr("pontos já investidos. Segunda Chance, Matador de Chefões, Mente Primordial e mais 21 talentos que ficam no seu personagem pra sempre.")}</p>
        {(DIFFICULTIES[selDifficulty] ?? DIFFICULTIES[0]!).recommendedTalents > myTalentPoints && (
          <p className="mt-2 rounded-2xl bg-[#c792ff]/14 px-4 py-2.5 text-center text-sm font-black text-[#e3ccff]">
            {tr("⚠ Pro")}{" "}{tr((DIFFICULTIES[selDifficulty] ?? DIFFICULTIES[0]!).name)}{tr(", o recomendado é ~")}{(DIFFICULTIES[selDifficulty] ?? DIFFICULTIES[0]!).recommendedTalents} {" "}{tr("pontos de talento — você tem")}{" "}{myTalentPoints}{tr(". Farmar essência nas dificuldades anteriores deixa as hordas finais bem mais saudáveis!")}</p>
        )}

          </>
        )}

        {menuTab === "skins" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#ff8ad8" }}>{tr("🎩 Acessórios")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">{tr("Os acessórios de cabeça, rosto e costas estão sendo refeitos pra combinar com o visual novo dos poderes. Enquanto isso eles saíram do boneco — mas nada foi apagado: o que você já comprou continua guardado na sua conta.")}</p>
        {skinConversion.skins > 0 && (
          <p className="mt-2 rounded-2xl border-2 border-[#ffc24d]/60 bg-black/30 px-4 py-2.5 text-sm font-bold text-[#ffe9a8]" role="status">
            {tf("Suas skins de corpo antigas viraram {0} 💰 moedas da loja{1} — ninguém perdeu nada, guardadas pra loja e pros acessórios novos.", skinConversion.coins, skinConversion.fragments > 0 ? tf(" e {0} 🔮 Fragmentos de volta", skinConversion.fragments) : "")}
          </p>
        )}
        <div className="lab-hero mt-3 rounded-[1.75rem] px-4 pt-7 pb-4 text-center" aria-label={tf("Seu personagem {0} com os acessórios equipados", tr((STRAINS[selStrain] ?? STRAINS[0]!).name))}>
          <p className="relative z-[2] flex items-center justify-center gap-2 text-[11px] font-black tracking-[0.22em] text-[#ffb3b3] uppercase">
            <span className="lab-alert-dot inline-block h-2 w-2 rounded-full bg-[#ff2d2d]" aria-hidden="true" />
            {tr("☣ Câmara de contenção · seu visual atual")}</p>
          <div className="relative z-[2] flex justify-center">
            <AmebaPreview muts={{ garra: 1, olho: 1 }} colorIdx={0} size={196} accessory={equippedAccessory} character={selStrain} />
          </div>
          <p className="relative z-[2] text-2xl font-black tracking-wide uppercase italic" style={{ color: (STRAINS[selStrain] ?? STRAINS[0]!).color }}>
            {tr((STRAINS[selStrain] ?? STRAINS[0]!).name)} · {tr((STRAINS[selStrain] ?? STRAINS[0]!).title)}
          </p>
          <p className="relative z-[2] mt-0.5 text-sm font-bold text-white/70">
            {ownedAccessories.length > 0
              ? tf("Você tem {0} acessório(s) guardado(s) pra quando os novos chegarem.", ownedAccessories.length)
              : tr("Nenhum acessório guardado — os novos estão a caminho.")}
          </p>
        </div>
        <div className="mt-3 rounded-[1.6rem] border-2 border-[#ff8ad8]/50 bg-black/30 px-4 py-4 text-center" role="status">
          <p className="text-3xl" aria-hidden="true">🧢🕶️🎒</p>
          <p className="mt-1 font-black text-[#ffd7f2]">{tr("Acessórios em reforma")}</p>
          <p className="mt-1 text-sm font-bold text-white/70">
            {tr("Cabeça, rosto e costas vão voltar desenhados pro modelo novo de personagem, encaixando igual aos poderes. Suas moedas, Fragmentos e acessórios comprados estão guardados — ninguém perde nada e ninguém paga de novo.")}
          </p>
        </div>
        <p className="mt-3 text-center text-sm font-bold text-white/60">
          {tf("Você tem {0} de {1} acessórios.", ownedAccessories.length, ACCESSORIES.length)}
          {" · "}👹 {bossesTotal} {tr("chefões absorvidos no total")}
        </p>
        <button
          type="button"
          onClick={() => setMenuTab("loja")}
          className="menu-item mt-2 w-full rounded-2xl bg-[linear-gradient(92deg,#b87a14,#ffc24d)] px-5 py-3.5 text-lg font-black tracking-wide text-[#3a2703] uppercase italic"
        >
          {tr("🛍️ Ir pra loja")}
        </button>
          </>
        )}

        {menuTab === "loja" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#ffc24d" }}>{tr("🛍️ Loja")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">{tr("💰 Moeda da loja (por horda vencida) vira estilo · 🔮 Fragmento de missão diária abre a lojinha exclusiva.")}</p>
        {/* Accessory shop: coins from runs buy silly cosmetics */}
        <section className="mt-3" aria-label={tr("Lojinha de acessórios")}>
          <div className="flex flex-wrap items-end justify-end gap-2">
            <span className="rounded-full border border-[#ffc24d]/50 bg-[#ffc24d]/12 px-3 py-1 font-black text-[#ffc24d]">
              💰 {coins} {" "}{tr("moedas da loja")}</span>
            <span className="rounded-full border border-[#c792ff]/50 bg-[#c792ff]/12 px-3 py-1 font-black text-[#e3ccff]">
              🔮 {fragments} {" "}{tr("fragmentos")}</span>
          </div>
          <div className="lab-hero mt-3 rounded-[1.75rem] px-4 pt-7 pb-5 text-center" role="status">
            <p className="relative z-[2] text-4xl" aria-hidden="true">🧢🕶️🎒</p>
            <p className="relative z-[2] mt-2 text-2xl font-black tracking-wide uppercase italic text-[#ffd7f2]">
              {tr("Acessórios em reforma")}
            </p>
            <p className="relative z-[2] mx-auto mt-1 max-w-md text-sm font-bold text-white/75">
              {tr("Os acessórios antigos de cabeça, rosto e costas saíram da vitrine pra serem refeitos combinando com o modelo novo. A loja continua aberta (lojinha de Fragmentos logo abaixo) e tudo que você já comprou continua guardado na sua conta, com moedas e Fragmentos intactos.")}
            </p>
            <p className="relative z-[2] mt-2 text-sm font-black text-[#ffe9a8]">
              {tf("Você tem {0} acessório(s) guardado(s).", ownedAccessories.length)}
            </p>
          </div>
        </section>


          </>
        )}

        {menuTab === "loja" && (
          <section className="mt-6" aria-label={tr("Lojinha exclusiva de Fragmentos Primordiais")}>
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-black" style={{ color: "#c792ff" }}>{tr("🔮 Lojinha de Fragmentos")}</h2>
              <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
              <span className="rounded-full border border-[#c792ff]/50 bg-[#c792ff]/12 px-3 py-1 font-black text-[#e3ccff]">🔮 {fragments}</span>
            </div>
            <p className="mt-1 text-sm text-[#8fc7b8]">
              {tr("Fragmento Primordial só vem das")}{" "}<strong>{tr("missões do dia")}</strong> {" "}{tr("(🔮 6 por missão, +10 fechando as 3). Aqui só tem o que a moeda normal não compra.")}{(fragment?.passiveCharges ?? 0) > 0 || (fragment?.rerollCharges ?? 0) > 0 || essenceBoostRuns > 0 ? (
                <strong className="text-[#e3ccff]">
                  {" "}{tr("Ativo agora:")}{(fragment?.passiveCharges ?? 0) > 0 ? tf(" 🎁 {0} passiva inicial", fragment?.passiveCharges) : ""}
                  {(fragment?.rerollCharges ?? 0) > 0 ? tf(" 🎲 {0} roleta+banimento", fragment?.rerollCharges) : ""}
                  {essenceBoostRuns > 0 ? tf(" ✨ essência dobrada por {0} run(s)", essenceBoostRuns) : ""} {" "}{tr("— vale na próxima partida.")}</strong>
              ) : null}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {FRAGMENT_ITEMS.filter((item) => !ACCESSORIES_RETIRED || item.id !== "acessorio-semana").map((item) => {
                const ownedPermanent =
                  (item.id === "cepa-primordial" && fragmentItems.includes("cepa-primordial")) ||
                  (item.id === "titulo-lenda" && fragmentItems.includes("titulo-lenda")) ||
                  (item.id === "acessorio-semana" && weeklyFragmentAccessory !== undefined && ownedAccessories.includes(weeklyFragmentAccessory.id));
                const afford = fragments >= item.price;
                const title =
                  item.id === "acessorio-semana" && weeklyFragmentAccessory
                    ? tf("{0} {1} (acessório da semana)", item.icon, tr(weeklyFragmentAccessory.name))
                    : tf("{0} {1}", item.icon, tr(item.name));
                return (
                  <div key={item.id} className="flex flex-col rounded-[1.6rem] border-2 border-[#c792ff]/55 bg-black/28 px-4 py-3.5" style={{ background: "linear-gradient(165deg, rgba(199,146,255,0.16), rgba(4,20,28,0.96) 58%)" }}>
                    <div className="flex items-start gap-3">
                      {item.id === "acessorio-semana" && weeklyFragmentAccessory ? (
                        <AmebaPreview muts={{}} colorIdx={0} size={84} animate accessory={withAccessorySlot(equippedAccessory, weeklyFragmentAccessory.slot, weeklyFragmentAccessory.id)} character={selStrain} />
                      ) : item.id === "cepa-primordial" ? (
                        <SpriteImg spriteKey="personagens/astra" size={72} />
                      ) : item.id === "titulo-lenda" ? (
                        <SpriteImg spriteKey="acessorios/coroa-ouro" size={64} />
                      ) : item.id === "essencia-dobrada" ? (
                        <PowerSprite powerId="essencia" icon={item.icon} size={64} />
                      ) : item.id === "passiva-inicial" ? (
                        <PowerSprite powerId="fragmento" icon={item.icon} size={64} />
                      ) : item.id === "reroll-ban-extra" ? (
                        <PowerSprite powerId="sorte" icon={item.icon} size={64} />
                      ) : (
                        <span className="text-4xl" aria-hidden="true">{item.icon}</span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-black text-white/95">{title}</div>
                        <div className="mt-0.5 text-[12px] leading-snug font-bold text-white/60">{tr(item.desc)}</div>
                        {!ownedPermanent && !afford && (
                          <div className="mt-1 text-[11px] font-black text-[#ffb3b3]">{tr("faltam 🔮")}{" "}{item.price - fragments}</div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={ownedPermanent || buyFragmentItem.isPending}
                      aria-label={ownedPermanent ? tf("{0}: já é seu", tr(item.name)) : tf("Comprar {0} por {1} Fragmentos Primordiais{2}", tr(item.name), item.price, afford ? "" : tf(", faltam {0}", item.price - fragments))}
                      onClick={() => {
                        if (!afford) {
                          setShopMsg(`Faltam ${item.price - fragments} 🔮 Fragmentos pra ${item.name}. Faz as missões do dia!`);
                          return;
                        }
                        buyFragmentItem.mutate({ clientId, itemId: item.id });
                      }}
                      className={`mt-3 w-full rounded-full px-3 py-2.5 text-sm font-black transition active:scale-95 disabled:opacity-60 ${ownedPermanent ? "bg-[#2ee6a8] text-[#03251b]" : afford ? "bg-[#c792ff] text-[#2a0a4a]" : "bg-white/12 text-white/55"}`}
                    >
                      {ownedPermanent ? tr("✓ Já é seu") : tf("🔮 {0} fragmentos", item.price)}
                    </button>
                  </div>
                );
              })}
            </div>
            {shopMsg && (
              <p role="status" className="mt-3 rounded-2xl bg-black/35 px-4 py-2.5 text-center text-sm font-black text-[#e8ccff]">
                {tr(shopMsg)}
              </p>
            )}
          </section>
        )}

        {menuTab === "compendio" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#ffe9a8" }}>{tr("📖 Compêndio")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">{tr("Tudo que existe no jogo, sem segredo.")}</p>
        <section className="mt-3 rounded-3xl border-2 border-[#ffc24d]/60 bg-black/28 p-5 text-center" aria-label={tr("Compêndio da placa")}>
          <p className="text-[15px] leading-snug text-[#c8ece0]">
            {MUTATIONS.length} {" "}{tr("mutações +")}{" "}{ACTIVES.length} {" "}{tr("habilidades ativas +")}{" "}{PASSIVES.length}{" "}
            {tr("passivas,")}{" "}{SYNERGIES.length} {" "}{tr("combos e o bestiário completo — com raridade (comum ★ até mítico ★★★★★), o que está bloqueado e como liberar.")}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5" aria-hidden="true">
            {POWER_RARITIES.map((r) => (
              <span
                key={r.id}
                className="rounded-full border px-2.5 py-1 text-[11px] font-black tracking-widest uppercase"
                style={{ borderColor: r.color, color: r.color, background: `${r.color}1f` }}
              >
                {"★".repeat(r.stars)} {tr(r.name)}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowCompendium(true)}
            aria-label={tr("Abrir o compêndio da placa")}
            className="mt-4 w-full rounded-full bg-[#ffc24d] px-8 py-3.5 text-lg font-black text-[#3a2703] transition active:scale-95"
          >
            {tr("Abrir o compêndio 📖")}</button>
        </section>


          </>
        )}

        {menuTab === "ranking" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#38c8ff" }}>{tr("🏆 Ranking")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">{tr("Quem chegou mais longe na placa?")}</p>
        {/* Ranking: everyone's best runs, right on the home screen */}
        <section className="mt-3" aria-label={tr("Ranking das melhores partidas")}>
          <p className="text-sm text-[#8fc7b8]">
            {rankMode === "daily"
              ? tr("Só as runs do desafio de hoje, todo mundo na mesma placa e com o mesmo mutador. Amanhã zera!")
              : rankMode === "weekly"
                ? tr("Só as runs do desafio desta semana, todo mundo na mesma placa e com os mesmos dois mutadores. Segunda-feira zera e muda a regra!")
              : tf("Cada dificuldade tem seu próprio ranking: aqui só entram runs do {0}. Horda gigante no Normal não rouba o topo do Pesadelo! Passou da 20, é modo infinito.", tr((DIFFICULTIES[rankDifficulty] ?? DIFFICULTIES[0]!).name))}
          </p>
          <p className="mt-1.5 text-sm font-black text-[#ffc24d]">
            {tr("👆 Toque numa pessoa da lista pra ver o perfil, as conquistas e as medalhas dela.")}
          </p>
          {rankMode !== "daily" && rankMode !== "weekly" && (
            <>
              <p className="mt-3 text-xs font-black text-white/50">{tr("Dificuldade")}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Filtrar ranking por dificuldade")}>
                {DIFFICULTIES.map((d, i) => {
                  const selected = rankDifficulty === i;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={tf("Ranking da dificuldade {0}", tr(d.name))}
                      onClick={() => {
                        rankDiffTouchedRef.current = true;
                        setRankDifficulty(i);
                      }}
                      className={`rounded-full border-2 px-3.5 py-1.5 text-sm font-black transition active:scale-95 ${
                        selected ? "text-white" : "border-white/16 bg-black/28 text-white/75"
                      }`}
                      style={
                        selected
                          ? { borderColor: d.color, background: `${d.color}33`, boxShadow: `0 0 14px -2px ${d.color}` }
                          : undefined
                      }
                    >
                      <span style={{ color: d.color }}>☣</span> {tr(d.name)}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <p className="mt-3 text-xs font-black text-white/50">{tr("Modo")}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Filtrar ranking por modo")}>
            {(
              [
                { id: "all", name: "🌎 Todo mundo" },
                { id: "solo", name: "🧫 Solo" },
                { id: "coop", name: "👥 Com amigos" },
                { id: "daily", name: "📅 Desafio de hoje" },
                { id: "weekly", name: "📆 Desafio da semana" },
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
                  {tr(m.name)}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-xs font-black text-white/50">{tr("Ordenar por")}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Ordenar ranking por")}>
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
                  {tr(s.name)}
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
                          ? tf("Nv {0}", r.level)
                          : `${r.bosses}`;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      aria-label={tf("Ver perfil de {0}", r.name)}
                      onClick={() =>
                        setProfileTarget({ profileId: r.profileId, name: r.name, isMine: r.isMine })
                      }
                      className={`flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-sm transition active:scale-[0.99] ${
                      r.title === "titulo-lenda"
                        ? "border-2 border-[#ffc24d]/80 bg-[#ffc24d]/10 shadow-[0_0_18px_-4px_#ffc24d]"
                        : r.isMine
                          ? "border border-[#2ee6a8]/60 bg-[#2ee6a8]/12"
                          : "bg-black/28"
                    }`}
                  >
                    <span className="w-8 shrink-0 text-center font-black text-[#ffc24d]">{medal}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate font-bold ${r.title === "titulo-lenda" ? "text-[#ffe9a8]" : ""}`}>
                        {r.title === "titulo-lenda" ? "👑 " : ""}{r.name}
                        {r.isMine ? <span className="text-[#2ee6a8]"> {" "}{tr("(você)")}</span> : null}
                        {r.victory ? " 🏆" : ""}
                      </span>
                      <span className="block text-xs text-[#8fc7b8]">
                        {r.title === "titulo-lenda" ? tr("Lenda da Placa · ") : ""}{tr((DIFFICULTIES[r.difficulty] ?? DIFFICULTIES[0]!).name)}
                        {r.mode === "coop" ? tr(" · com amigos") : tr(" · solo")}
                        {r.wave > 0 ? tf(" · horda {0}{1}", r.wave, r.wave > TOTAL_WAVES ? " ∞" : "") : ""}
                        {" · "}{formatTime(r.seconds)} · {r.kills} {" "}{tr("absorvidos · Nv")}{" "}{r.level} ·{" "}
                        {r.bosses} {r.bosses === 1 ? tr("chefão") : tr("chefões")}
                      </span>
                    </span>
                    <span className="shrink-0 text-base font-black tabular-nums text-[#ffc24d]">
                      {headline}
                    </span>
                    <span aria-hidden="true" className="shrink-0 text-white/40">›</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-3 rounded-2xl bg-black/28 px-4 py-3.5 text-center font-bold text-[#8fc7b8]">
              {rankMode === "daily"
                ? tr("Ninguém jogou o desafio de hoje ainda. Seja o primeiro! 📅")
                : rankMode === "weekly"
                  ? tr("Ninguém jogou o desafio desta semana ainda. Seja o primeiro! 📆")
                : tf("Nenhum recorde no {0} ainda. Joga uma partida e inaugura esse ranking! 🏆", tr((DIFFICULTIES[rankDifficulty] ?? DIFFICULTIES[0]!).name))}
            </p>
          )}
          {rankMode !== "daily" && rankMode !== "weekly" && rankDifficulty === 0 && (
            <p className="mt-2 text-xs text-white/45">
              {tr("Recordes de antes da separação por dificuldade ficaram nesta lista do Normal.")}</p>
          )}
        </section>


          </>
        )}

        {menuTab === "perfil" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#ffc24d" }}>{tr("🏅 Seu perfil")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">
          {tr("Suas conquistas pessoais, medalhas e troféus. Quem te achar no ranking pode ver esse perfil também!")}
        </p>
        <div className="mt-3">
          {myProfile.data ? (
            <ProfileView profile={myProfile.data.profile} isMine />
          ) : (
            <p className="rounded-2xl bg-black/28 px-4 py-6 text-center font-bold text-[#8fc7b8]">
              {myProfile.isError
                ? tr("Não consegui carregar seu perfil agora. Tenta de novo daqui a pouco.")
                : tr("Carregando seu perfil…")}
            </p>
          )}
        </div>
          </>
        )}

        {menuTab === "progresso" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#2ee6a8" }}>{tr("📱 Seu progresso")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">{tr("Conta com usuário e senha, progresso salvo automaticamente em qualquer aparelho.")}</p>
        <section className="mt-3 rounded-3xl border border-[#2ee6a8]/35 bg-black/28 p-5" aria-label={tr("Sua conta com usuário e senha")}>
          <h3 className="text-base font-black text-[#2ee6a8]">{tr("👤 Sua conta no jogo")}</h3>
          {auth && !auth.dbReady && (
            <p className="mt-2 text-sm font-bold text-[#ffe9b3]">{tr("⏳ Conectando no banco na nuvem… se demorar, ele pode estar acordando; o jogo segue normal.")}</p>
          )}
          {auth && auth.dbReady && auth.storage !== "postgres" && (
            <p className="mt-2 text-sm font-bold text-[#ffe9b3]">{tr("⚠️ O banco na nuvem ainda não está ligado neste servidor (falta a DATABASE_URL no Render): por enquanto conta e progresso ficam no arquivo do servidor e podem resetar num redeploy.")}</p>
          )}
          {authUser ? (
            <>
              <p className="mt-2 text-[15px] leading-snug text-[#c8ece0]">
                {tr("✅ Logado — progresso salvo na sua conta")}{" "}
                <strong className="text-white">👤 {authUser.username}</strong>
              </p>
              {auth?.user?.linkedCode ? (
                <p className="mt-2 text-[15px] leading-snug text-[#c8ece0]">
                  <strong className="select-text font-mono tracking-widest text-[#2ee6a8]">{auth.user.linkedCode}</strong>{" "}
                  {tr("já vinculado a esta conta.")}
                </p>
              ) : auth?.user ? (
                <div className="mt-4 border-t border-white/10 pt-4">
                  <p className="text-[15px] leading-snug text-[#c8ece0]">
                    {tr("Vincula ele aqui uma vez: o progresso do código é juntado na sua conta (o melhor dos dois lados, nada apaga).")}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      maxLength={40}
                      value={authLinkCode}
                      onChange={(e) => setAuthLinkCode(e.target.value.toUpperCase())}
                      placeholder={tr("AMEBA-XXXX-XXXX — traz seu progresso pra conta")}
                      aria-label={tr("Código fixo para vincular à conta")}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      className="min-w-0 basis-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold tracking-widest text-white placeholder:text-white/35 sm:basis-auto sm:flex-1"
                    />
                    <button
                      type="button"
                      disabled={authBusy || authLinkCode.trim().length < 6}
                      className="rounded-full bg-[#2ee6a8] px-5 py-2.5 text-sm font-black text-[#03251b] active:scale-95 disabled:opacity-40"
                      aria-label={tr("Vincular meu código fixo à conta")}
                      onClick={() => {
                        setAuthMsg("");
                        if (!authLinkCode.trim()) {
                          setAuthMsg("Cola seu código fixo (AMEBA-XXXX-XXXX) pra vincular.");
                          return;
                        }
                        linkAuth.mutate();
                      }}
                    >
                      {linkAuth.isPending ? tr("Vinculando…") : tr("Vincular")}
                    </button>
                  </div>
                </div>
              ) : null}
              <button
                type="button"
                disabled={authBusy}
                className="mt-4 rounded-full border border-white/30 px-5 py-2.5 text-sm font-black text-white/80 active:scale-95 disabled:opacity-40"
                aria-label={tr("Sair da conta neste aparelho")}
                onClick={() => {
                  setAuthMsg("");
                  logoutAuth.mutate();
                }}
              >
                {logoutAuth.isPending ? tr("Saindo…") : tr("Sair")}
              </button>
            </>
          ) : (
            <>
              <p className="mt-2 text-[15px] leading-snug text-[#c8ece0]">
                <strong>{tr("usuário e senha")}</strong>
                {tr(", seu progresso fica salvo na conta e te segue em qualquer aparelho — sem ficar sincronizando código. Sem conta você continua jogando como convidado, do mesmo jeito de sempre.")}</p>
              <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={tr("Entrar ou criar conta")}>
                <button
                  type="button"
                  aria-pressed={authMode === "entrar"}
                  className={`rounded-full px-5 py-2.5 text-sm font-black active:scale-95 ${authMode === "entrar" ? "bg-[#2ee6a8] text-[#03251b]" : "border border-white/30 text-white/80"}`}
                  onClick={() => {
                    setAuthMode("entrar");
                    setAuthMsg("");
                  }}
                >
                  {tr("Entrar na minha conta")}
                </button>
                <button
                  type="button"
                  aria-pressed={authMode === "criar"}
                  className={`rounded-full px-5 py-2.5 text-sm font-black active:scale-95 ${authMode === "criar" ? "bg-[#2ee6a8] text-[#03251b]" : "border border-white/30 text-white/80"}`}
                  onClick={() => {
                    setAuthMode("criar");
                    setAuthMsg("");
                  }}
                >
                  {tr("Criar minha conta")}
                </button>
              </div>
              <form
                className="mt-3 space-y-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitAuth();
                }}
              >
                <input
                  maxLength={24}
                  value={authUsername}
                  onChange={(e) => setAuthUsername(e.target.value)}
                  placeholder={tr("Nome de usuário")}
                  aria-label={tr("Nome de usuário")}
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  className="w-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold text-white placeholder:text-white/35"
                />
                <input
                  type="password"
                  maxLength={128}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder={tr("Sua senha (mínimo 6 caracteres)")}
                  aria-label={tr("Senha")}
                  autoComplete={authMode === "criar" ? "new-password" : "current-password"}
                  className="w-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold text-white placeholder:text-white/35"
                />
                {authMode === "criar" && (
                  <>
                    <input
                      type="password"
                      maxLength={128}
                      value={authPassword2}
                      onChange={(e) => setAuthPassword2(e.target.value)}
                      placeholder={tr("A mesma senha de novo")}
                      aria-label={tr("Repete a senha")}
                      autoComplete="new-password"
                      className="w-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold text-white placeholder:text-white/35"
                    />
                    <input
                      maxLength={40}
                      value={authLinkCode}
                      onChange={(e) => setAuthLinkCode(e.target.value.toUpperCase())}
                      placeholder={tr("AMEBA-XXXX-XXXX — traz seu progresso pra conta")}
                      aria-label={tr("Código fixo para trazer o progresso para a conta nova")}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      className="w-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold tracking-widest text-white placeholder:text-white/35"
                    />
                    <p className="text-sm font-bold leading-snug text-[#ffe9b3]">
                      {tr("⚠️ Não pedimos e-mail, então")}{" "}
                      <strong>{tr("não tem como recuperar a senha")}</strong>{" "}
                      {tr("se você esquecer. Guarda ela bem, tá? O progresso que você já tem neste aparelho entra na conta nova automaticamente.")}</p>
                  </>
                )}
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full rounded-full bg-[#2ee6a8] px-5 py-3 text-base font-black text-[#03251b] active:scale-95 disabled:opacity-40 sm:w-auto"
                  aria-label={authMode === "criar" ? tr("Criar conta") : tr("Entrar na minha conta")}
                >
                  {authMode === "criar"
                    ? registerAuth.isPending
                      ? tr("Criando…")
                      : tr("🎉 Criar conta e salvar meu progresso")
                    : loginAuth.isPending
                      ? tr("Entrando…")
                      : tr("🔑 Entrar")}
                </button>
              </form>
            </>
          )}
          {authMsg && (
            <p className="mt-3 text-sm font-bold text-[#ffe9b3]" aria-live="polite">
              {tr(authMsg)}
            </p>
          )}
        </section>
        <section className="mt-3 rounded-3xl border border-[#2ee6a8]/35 bg-black/28 p-5" aria-label={tr("Sua conta e seu progresso")}>
          {progress.data?.signedIn ? (
            <>
              <p className="text-[15px] leading-snug text-[#c8ece0]">
                ✅ <strong>{tr("Você está na sua conta.")}</strong> {" "}{tr("Moedas, essência, talentos, acessórios e dificuldades liberadas ficam salvos automaticamente enquanto você joga — não precisa fazer nada.")}</p>
              <p className="mt-3 text-sm font-bold text-white/60">
                {tr("Seu código fixo de acesso (ele nunca muda):")}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span
                  className="select-text rounded-2xl bg-black/45 px-4 py-3 font-mono text-lg font-black tracking-widest text-[#2ee6a8]"
                  aria-label={tf("Seu código fixo de acesso: {0}", (progress.data?.code ?? "").split("").join(" "))}
                >
                  {progress.data?.code ?? tr("Gerando…")}
                </span>
                <button
                  type="button"
                  className="rounded-full bg-[#2ee6a8] px-4 py-2.5 text-sm font-black text-[#03251b] active:scale-95 disabled:opacity-40"
                  aria-label={tr("Copiar meu código fixo de acesso")}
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
                  {accessCopied ? tr("Copiado! ✓") : tr("📋 Copiar")}
                </button>
                {clientId.startsWith("acct:") && (
                  <button
                    type="button"
                    className="rounded-full border border-white/30 px-4 py-2.5 text-sm font-black text-white/80 active:scale-95"
                    aria-label={tr("Sair da conta neste aparelho")}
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
                    {tr("Sair")}</button>
                )}
              </div>
              <p className="mt-2.5 text-[15px] leading-snug text-[#c8ece0]">
                {tr("No")}{" "}<strong>{tr("navegador")}</strong> {" "}{tr("ou em outro aparelho, abre a aba")}{" "}
                <strong>{tr("Progresso")}</strong> {" "}{tr("e")}{" "}<strong>{tr("entra com esse mesmo código")}</strong>{tr(": você cai na sua conta e o progresso que já estava salvo lá volta na hora. Guarda ele só pra você, tá? Quem tem o código entra na sua conta.")}</p>
            </>
          ) : (
            <p className="text-[15px] leading-snug text-[#c8ece0]">
              {tr("Você está jogando")}{" "}<strong>{tr("sem conta")}</strong> {" "}{tr("neste aparelho. Já tem seu código fixo? Entra com ele aqui embaixo e seu progresso salvo volta na hora. Ainda não tem? O código desta sessão é")}{" "}
              <strong className="select-text font-mono tracking-widest text-[#2ee6a8]">
                {progress.data?.code ?? "…"}
              </strong>{" "}
              {tr("— anota ele: é com ele que você entra da próxima vez.")}</p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input
              {...FIELDS.loginWithCode.code}
              value={loginCode}
              onChange={(e) => setLoginCode(e.target.value.toUpperCase())}
              placeholder={tr("Seu código fixo (AMEBA-XXXX-XXXX)")}
              aria-label={tr("Seu código fixo de acesso")}
              autoCapitalize="characters"
              autoCorrect="off"
              className="min-w-0 basis-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold tracking-widest text-white placeholder:text-white/35 sm:basis-auto sm:flex-1"
            />
            <button
              type="button"
              disabled={loginWithCode.isPending || loginCode.trim().length < 6}
              className="rounded-full bg-[#2ee6a8] px-5 py-2.5 text-sm font-black text-[#03251b] active:scale-95 disabled:opacity-40"
              aria-label={tr("Entrar com meu código fixo")}
              onClick={() => {
                setLoginMsg("");
                loginWithCode.mutate({ clientId, code: loginCode.trim() });
              }}
            >
              {loginWithCode.isPending ? tr("Entrando…") : tr("🔑 Entrar")}
            </button>
          </div>
          {loginMsg && <p className="mt-2.5 text-sm font-bold text-[#ffe9b3]">{tr(loginMsg)}</p>}

          <div className="mt-5 border-t border-white/10 pt-4">
            <h3 className="text-base font-black text-[#ffc24d]">{tr("🔄 Trocou de lugar? Sincroniza")}</h3>
            <p className="mt-1.5 text-[15px] leading-snug text-[#c8ece0]">
              {tr("Sendo bem direto:")}{" "}<strong>{tr("Muse")}</strong> {" "}{tr("guarda o progresso em outro lugar e não conversa com este banco, então entre lá e aqui ele não se sincroniza sozinho. Só quando você")}{" "}
              <strong>{tr("trocar de lugar")}</strong> {" "}{tr("e quiser trazer o que ganhou lá, usa o")}{" "}<strong>{tr("código de sincronização")}</strong> {" "}{tr("comprido: copia lá, cola aqui embaixo (ou o contrário). Ele junta o melhor dos dois lados, nunca apaga nada")}{tr(" — e colando aqui logado, cai direto na sua conta.")}</p>
            <div className="mt-3">
              <div
                ref={saveCodeRef}
                role="textbox"
                aria-readonly="true"
                aria-label={tr("Seu código de sincronização")}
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
                {progress.data?.saveCode ?? tr("Gerando seu código…")}
              </div>
              <button
                type="button"
                className="mt-2 rounded-full border-2 border-[#ffc24d] px-4 py-2.5 text-sm font-black text-[#ffc24d] active:scale-95 disabled:opacity-40"
                aria-label={tr("Copiar meu código de sincronização")}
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
                {codeCopied ? tr("Copiado! ✓") : tr("📋 Copiar código de sincronização")}
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <input
                {...FIELDS.claimProgress.code}
                value={claimCode}
                onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
                placeholder={tr("Cola o código de sincronização aqui (AMEBA2-…)")}
                aria-label={tr("Código de sincronização do outro lugar")}
                autoCapitalize="characters"
                autoCorrect="off"
                className="min-w-0 basis-full rounded-full border border-white/25 bg-black/40 px-4 py-2.5 font-bold tracking-widest text-white placeholder:text-white/35 sm:basis-auto sm:flex-1"
              />
              <button
                type="button"
                disabled={claimProgress.isPending || claimCode.trim().length < 6}
                className="rounded-full border-2 border-[#ffc24d] px-4 py-2.5 text-sm font-black text-[#ffc24d] active:scale-95 disabled:opacity-40"
                aria-label={tr("Sincronizar meu progresso deste código")}
                onClick={() => {
                  setClaimMsg("");
                  claimProgress.mutate({ clientId, code: claimCode.trim() });
                }}
              >
                {claimProgress.isPending ? tr("Sincronizando…") : tr("Sincronizar")}
              </button>
            </div>
            {claimMsg && <p className="mt-2.5 text-sm font-bold text-[#ffe9b3]">{tr(claimMsg)}</p>}
          </div>
        </section>


          </>
        )}

        {menuTab === "novidades" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#7ae0ff" }}>{tr("📰 Novidades")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">
          {tr("O que mudou nas atualizações recentes do jogo. A placa tá viva!")}
        </p>
        <ol className="mt-3 space-y-2.5">
          {NEWS.map((entry) => (
            <li
              key={`${entry.date}-${entry.title}`}
              className="rounded-3xl border border-white/12 bg-black/28 px-4 py-3.5"
            >
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-xl leading-none" aria-hidden="true">{entry.icon}</span>
                <strong className="text-[17px] font-black">{tr(entry.title)}</strong>
                <span className="text-xs font-black text-[#8fc7b8]">
                  {new Date(`${entry.date}T12:00:00`).toLocaleDateString(numLocale(), {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </p>
              <p className="mt-1 text-sm leading-snug font-bold text-white/80">{tr(entry.body)}</p>
            </li>
          ))}
        </ol>
          </>
        )}

        {menuTab === "ajuda" && (
          <>
        <div className="mt-6 flex items-center gap-3">
          <h2 className="text-xl font-black" style={{ color: "#e6fff5" }}>{tr("❓ Como jogar")}</h2>
          <span className="h-px flex-1 bg-white/15" aria-hidden="true" />
        </div>
        <p className="mt-1 text-sm font-bold text-white/60">{tr("O manual da placa, rapidinho.")}</p>
        <section className="mt-3 rounded-3xl bg-black/28 p-5" aria-label={tr("Como jogar")}>
          <ul className="space-y-2 text-[15px] leading-snug text-[#c8ece0]">
            <li>🕹️ <strong>{tr("Arraste o dedo")}</strong> {" "}{tr("para nadar. No computador: WASD ou setas.")}</li>
            <li>{tr("👋 No coop, os botões no canto da tela mandam")}{" "}<strong>{tr("emotes e ping")}</strong>{" "}{tr("pros parceiros: acenar, comemorar, marcar perigo e chamar pra perto (teclas Z, X, C e V). Ping fora da tela vira seta na borda.")}</li>
            <li>{tr("📸 No fim da run,")}{" "}<strong>{tr("compartilhe sua build")}</strong>{" "}{tr("numa imagem com sua ameba evoluída, poderes e horda alcançada. E toda semana tem")}{" "}<strong>{tr("desafio semanal")}</strong>{" "}{tr("valendo 🔮 Fragmentos, com ranking próprio. O que mudou no jogo fica na aba")}{" "}<strong>{tr("📰 Novidades")}</strong>.</li>
            <li>{tr("💨 O botão de")}{" "}<strong>{tr("impulso")}</strong> {" "}{tr("te tira de encrenca (espaço no teclado).")}</li>
            <li>{tr("⏸️ A tela de jogo fica limpa: seus")}{" "}<strong>{tr("poderes e passivas")}</strong> {" "}{tr("moram no")}{" "}<strong>{tr("pause")}</strong> {" "}{tr("(botão ⏸️, ou Esc/P no teclado). Lá você vê seus")}{" "}<strong>{tr("status")}</strong> {" "}{tr("— vida, dano, velocidade, crítico… — e o")}{" "}<strong>{tr("ícone de cada poder e passiva")}</strong> {" "}{tr("da build; toca num ícone pra ver o que ele faz e em que nível está — e dá até pra")}{" "}<strong>{tr("vender nível de passiva")}</strong> {" "}{tr("ali, recuperando metade das moedas pra remontar a build.")}</li>
            <li>{tr("🧬 Absorva o")}{" "}<strong className="text-[#ffc24d]">{tr("DNA dourado")}</strong> {" "}{tr("e escolha evoluções: são")}{" "}<strong>{MUTATIONS.length} {" "}{tr("mutações")}</strong> {" "}{tr("— manopla de garra de cristal, capa de fogo, coroa de gelo, turbina de vento, óculos laser, bumerangue de osso, cinto de ovos-bomba, capacete de meteoro, coroa da tempestade, chapéu flor… cada evolução é um equipamento grande que você veste em camadas (costas, botas, armadura, cinto, armas, cabeça e rosto) e")}{" "}<strong>{tr("cresce a cada nível")}</strong>{tr(". No")}{" "}<strong className="text-[#ffc24d]">{tr("nível máximo")}</strong> {" "}{tr("o poder ganha animação especial: raios, chamas, vento, pétalas, neve. E os poderes das últimas partidas descansam, pra cada partida ser diferente.")}</li>
            <li>{tr("🌊 São")}{" "}<strong>{tr("20 hordas")}</strong> {" "}{tr("por dificuldade, cada uma mais forte, com bichos novos entrando conforme você avança: vírus, sanguessuga que drena, fantasma quase invisível, água-viva elétrica, caracol blindado (veneno e fogo derretem a casca), protetor que escuda os amigos, hidra que se divide, artilheiro que joga bombas, rotífero que te puxa e bacteriófago que teleporta. E cada dificuldade acima do Normal estreia")}{" "}<strong>{tr("2 bichos próprios")}</strong>{tr(": ouriço de sílica e lampreia relâmpago no Difícil, medusa do abismo e escaravelho blindado no Pesadelo, salamandra de lava e espectro faminto no Inferno, kraken microscópico e serafim corrompido no Apocalipse — e acima dele ainda tem")}{" "}<strong>{tr("Extinção")}</strong> {" "}{tr("e")}{" "}<strong>{tr("Fim da Evolução")}</strong>{tr(", onde a placa corrompe todo mundo: elites coroados bem mais frequentes e sua cura rende bem menos. Da horda 8 em diante aparecem")}{" "}<strong className="text-[#ffc24d]">{tr("elites coroados")}</strong>{tr(": valem uma fortuna. Tudo no")}{" "}<strong>{tr("📖 Compêndio")}</strong> {" "}{tr("do menu!")}</li>
            <li>🎯 <strong>{tr("Nada de ficar rodando no centro:")}</strong> {" "}{tr("três bichos foram feitos pra quebrar esse ciclo — a")}{" "}<strong className="text-[#e8a8ff]">{tr("incubadora viva")}</strong> {" "}{tr("fica parada chocando filhotes (vá até ela matar a mãe, senão a placa enche), o")}{" "}<strong className="text-[#7ae0ff]">{tr("atirador fujão")}</strong> {" "}{tr("atira de longe e corre pros cantos da placa (persiga e encurrale: ele cansa) e o")}{" "}<strong className="text-[#ff9a3c]">{tr("pavio vivo")}</strong> {" "}{tr("corre atrás de você aceso e explode (mate antes ou saia do raio). No minimapa eles têm cor própria: roxo, ciano e laranja.")}</li>
            <li>🧫 <strong>{tr("Eventos da placa:")}</strong> {" "}{tr("entre hordas aparecem decisões rápidas de risco/recompensa (nutriente arriscado, antibiótico, divisão celular…) — cada um escolhe a sua, dá pra pular. Nas hordas 12 e 16 vem a")}{" "}<strong>{tr("escolha de rumo")}</strong>{tr(", que muda o estilo da build. E da horda 8 os")}{" "}<strong>{tr("elites coroados ganham afixo")}</strong> {" "}{tr("visível: veloz, blindado, explosivo, regenerador, divisor ou atirador — pagam mais e quase sempre largam cura. Tudo detalhado na aba")}{" "}<strong>{tr("🧫 Guia da placa")}</strong> {" "}{tr("do compêndio.")}</li>
            <li>🎲 <strong>{tr("Sem RNG sem piedade:")}</strong> {" "}{tr("nas evoluções você tem")}{" "}<strong>{tr("2 roletas grátis")}</strong> {" "}{tr("por run, até")}{" "}<strong>{tr("3 banimentos")}</strong> {" "}{tr("pra tirar poder indesejado da partida e")}{" "}<strong>{tr("épico+ garantido")}</strong> {" "}{tr("após 5 escolhas sem raridade alta (na lojinha, após 4 vitrines). Poder que você já pegou aparece mais pra upar — e absorver muito o mesmo bicho atrai a mutação dele.")}</li>
            <li>🧬 <strong>{tr("Personagens, formatos e desafios:")}</strong> {" "}{tr("escolha seu personagem — Gronk, Brutus, Vex, Murk, Noctis ou a rara Astra (🔮 Fragmentos) — cada um com cara, corpo e passiva própria; jogue")}{" "}<strong>{tr("run curta")}</strong> {" "}{tr("de 10 hordas quando o tempo apertar; ligue")}{" "}<strong>{tr("desafios opt-in")}</strong> {" "}{tr("(sem lojinha, chefão duplo, divisão geral, vidro) pra ganhar essência extra. Todo dia tem")}{" "}<strong>{tr("desafio diário")}</strong> {" "}{tr("com a mesma placa pra todo mundo,")}{" "}<strong>{tr("missões do dia")}</strong> {" "}{tr("pagando essência e 🔮 Fragmentos Primordiais (lojinha exclusiva na aba Loja: acessório da semana, personagem rara, título de ranking, essência dobrada e cargas pra próxima run) e ranking do dia. No solo, o botão")}{" "}<strong>⏩</strong> {" "}{tr("acelera pra 1,5x/2x — e se fechar no meio, dá pra")}{" "}<strong>{tr("retomar a run")}</strong> {" "}{tr("da última lojinha.")}</li>
            <li>⚙️ <strong>{tr("Tela clara no clímax:")}</strong> {" "}{tr("nas opções (menu ou pause) ajuste a")}{" "}<strong>{tr("opacidade dos efeitos")}</strong>{tr(", ligue/desligue os")}{" "}<strong>{tr("números de dano")}</strong> {" "}{tr("e o tamanho deles, ative")}{" "}<strong>{tr("reduzir flash")}</strong> {" "}{tr("e deixe a")}{" "}<strong>{tr("qualidade automática")}</strong> {" "}{tr("aliviar o aparelho se o FPS cair — sem mudar a dificuldade. Você e os perigos têm contorno pra não sumir no meio dos efeitos.")}</li>
            <li>🩸 <strong>{tr("Roubo de vida e regeneração têm teto:")}</strong> {" "}{tr("presas vampíricas, vampirismo e regen ajudam a segurar a barra, mas não enchem ela sozinhos — e nas dificuldades altas a cura rende menos ainda. Sustento é apoio, não imortalidade: desviar continua sendo a melhor defesa.")}</li>
            <li>{tr("👹 A cada 5 hordas, um")}{" "}<strong>{tr("chefão diferente")}</strong>{tr(": o Macrófago Mafioso (5), o Leviatã Pirata (10), a Matriarca Rainha dos Esporos (15) e o Devorador Rei do Caos (20). Cada chefão muda de fase na metade da vida e entra em fúria aos 25% — quando ele rugir, sai de perto! Venceu a 20? Você pode continuar nas")}{" "}<strong>{tr("hordas infinitas")}</strong> {" "}{tr("21, 22, 23… até onde sua evolução aguentar.")}</li>
            <li>🛍️ <strong>{tr("Poder e passiva são coisas separadas:")}</strong> {" "}{tr("subiu de nível com DNA, escolhe")}{" "}<strong>{tr("poder")}</strong> {" "}{tr("(o que cresce no corpo e bate). Terminou a horda, abre a")}{" "}<strong>{tr("lojinha")}</strong>{tr(": ela sorteia")}{" "}<strong>{tr("3 passivas")}</strong> {" "}{tr("de um catálogo de")}{" "}<strong>31</strong> {" "}{tr("(comum, raro, épico, lendário e até mítico) pra você comprar com as moedas coletadas — vida, dano, velocidade, armadura, ímã, crítico, vampirismo… Não curtiu as 3?")}{" "}<strong>{tr("🎲 Roleta!")}</strong> {" "}{tr("A primeira roleta de cada horda é")}{" "}<strong>{tr("grátis")}</strong>{tr("; as seguintes custam moedas e o preço sobe a cada roleta. Comprar uma passiva repõe o espaço com outra sorteada. Atenção: as 🪙 moedas da run só valem dentro da partida — o que sobrar não vira carteira.")}</li>
            <li>{tr("💚 Machucou? Pegue as")}{" "}<strong className="text-[#3ce88a]">{tr("gotas verdes de cura")}</strong> {" "}{tr("que nascem no chão e caem dos bichos absorvidos — elas recuperam 10% da sua vida máxima na hora. A passiva")}{" "}<strong>{tr("Nascente Vital")}</strong> {" "}{tr("da lojinha faz gota cair com mais frequência dos bichos que você absorve.")}</li>
            <li>💰 <strong>{tr("Moedas separadas!")}</strong> {" "}{tr("🪙 Moeda da run (dos inimigos) compra passiva, roleta e poção só dentro da partida. 💰 Moeda da loja você ganha")}{" "}<strong>{tr("ao vencer cada horda")}</strong> {" "}{tr("— horda mais alta e dificuldade maior pagam mais (run cheia: 344 no Normal, 1.270 no Fim da Evolução) — e é ela que compra acessório na")}{" "}<strong>{tr("loja")}</strong>{tr(": cabeça, rosto e costas ao mesmo tempo — fedora de mafioso, óculos de corrida, mochila de explorador, máscara oni, auréola, asinhas, coroa de diamante… e a categoria")}{" "}<strong className="text-[#ff4dd8]">{tr("mítica ★★★★★")}</strong>{tr(": asas de fênix flamejantes, anel neon futurista, coroa da tempestade com raios, auréola do eclipse, manto da galáxia e cristais eternos orbitando — tudo animado!")}</li>
            <li>⭐ <strong>{tr("Raridade dos poderes:")}</strong> {" "}{tr("cada carta de evolução e passiva da lojinha mostra a raridade —")}{" "}<strong>{tr("comum ★, raro ★★, épico ★★★, lendário ★★★★ e mítico ★★★★★")}</strong>{tr(". Mais estrelas = poder mais forte e mais raro de aparecer. Se vier um mítico, pega sem pensar!")}</li>
            <li>✨ <strong>{tr("Acessórios míticos")}</strong> {" "}{tr("têm efeito vivo: asas de fênix em chamas, anel neon girando, coroa da tempestade com raios, auréola do eclipse, manto da galáxia e cristais eternos orbitando. São o objetivo longo da loja — e skin agora é só acessório: cabeça, rosto e costas ao mesmo tempo, com seu personagem mantendo a cara própria dele.")}</li>
            <li>{tr("🗺️ Cada dificuldade tem")}{" "}<strong>{tr("4 mapas")}</strong> {" "}{tr("que alternam a cada partida — da Lagoa Azul ao Abismo Violeta.")}</li>
            <li>{tr("🧭 O")}{" "}<strong>{tr("minimapa")}</strong> {" "}{tr("no canto mostra a placa inteira: 🔴 bichos (chefão piscando em rosa, elite com anel dourado, incubadora roxa, fujão ciano, pavio laranja pulsante), 🟡 comida/DNA, ✚ verde é vida, 🔵 parceiros e rivais — e você é o ponto verde com setinha.")}</li>
            <li>🌐 <strong>{tr("Modo Aberto:")}</strong> {" "}{tr("uma placa pública gigante pra até")}{" "}<strong>{tr("30 amebas")}</strong>{tr(", sem hordas e sem fim. Comida spawna no chão o tempo todo (e de vez em quando tem floração de nutrientes!), mobs infinitos pra matar e coletar XP, e")}{" "}<strong>{tr("PvP")}</strong>{tr(": encostou, mordeu — quem está maior morde mais forte. Morreu, seu corpo vira comida e você renasce como bolinha. O")}{" "}<strong>{tr("ranking ao vivo")}</strong> {" "}{tr("mostra quem está mais fidado, e segurar o")}{" "}<strong>{tr("turbo")}</strong> {" "}{tr("acelera gastando seu tamanho. Bots completam a placa quando falta gente de verdade.")}</li>
            <li>{tr("⚡ Algumas escolhas são")}{" "}<strong>{tr("habilidades ativas")}</strong> {" "}{tr("com botão próprio (até 4 por partida): cinto médico, canhão de gosma, máscara megafone, peitoral bolha, cinto de dinamite, botas de mola que teleportam, capacete de fúria, manopla vórtice, coroa do zero absoluto e mochila do enxame. No teclado: Q, E, R, F.")}</li>
            <li>{tr("★ Combine poderes para ativar")}{" "}<strong className="text-[#ffc24d]">{tr("combos")}</strong>{tr(": espinhos + toxina, flagelo + garra, cauda + veneno, tentáculos + elétrico…")}</li>
            <li>🏆 <strong>{tr("Feche a dificuldade")}</strong> {" "}{tr("vencendo as 20 hordas e o chefão final: libera a próxima dificuldade e poderes bloqueados — com recompensa de DNA maior.")}</li>
            <li>{tr("⚠ Cuidado: os bichos também têm habilidades. Se um")}{" "}<strong className="text-[#ff8a8a]">{tr("tremer com um !")}</strong>{tr(", ele vai investir ou explodir — desvie!")}</li>
            <li>🌳 <strong>{tr("Árvore de talentos (permanente!):")}</strong> {" "}{tr("no fim de cada partida você ganha")}{" "}<strong className="text-[#e3ccff]">{tr("✨ Essência Primordial")}</strong> {" "}{tr("— hordas, absorvidos, chefões e vitória contam, e dificuldade maior multiplica. Gaste na árvore do menu:")}{" "}<strong>{tr("24 talentos em 4 ramos")}</strong> {" "}{tr("(Corpo, Predação, Mobilidade e Evolução), cada um fechando com um talento lendário tipo")}{" "}<strong>{tr("Segunda Chance")}</strong>, <strong>{tr("Matador de Chefões")}</strong> {" "}{tr("e")}{" "}<strong>{tr("Mente Primordial")}</strong>{tr(". Eles valem pra sempre, em toda partida — e as dificuldades acima do Normal foram feitas contando com eles, então invista antes de encarar as hordas finais do Pesadelo pra cima. Mudou de ideia? O reset devolve toda a essência.")}</li>
            <li>👥 <strong>{tr("Com amigos é melhor:")}</strong> {" "}{tr("na aba")}{" "}<strong>{tr("Multijogador")}</strong> {" "}{tr("você hospeda um")}{" "}<strong>{tr("servidor público")}</strong> {" "}{tr("(aparece na lista pra qualquer jogador entrar) ou uma")}{" "}<strong>{tr("sala privada")}</strong> {" "}{tr("(só com o código, que você copia na sala e manda pros amigos) — até")}{" "}<strong>{tr("4 jogadores")}</strong>{tr(", cada um no seu celular ou computador, de qualquer lugar. Também dá pra entrar direto num servidor da")}{" "}<strong>{tr("lista de servidores abertos")}</strong> {" "}{tr("ou colar o código de um amigo. Se um cair, um parceiro revive ficando perto. O")}{" "}<strong>{tr("XP e o nível são compartilhados")}</strong>{tr(": todo DNA que qualquer um absorve vai pra barra do grupo, todo mundo sobe de nível junto e escolhe a evolução ao mesmo tempo (cada um monta a própria build). Quantidade de bichos, DNA e moedas se ajustam ao tamanho do grupo, e o")}{" "}<strong>{tr("ranking")}</strong> {" "}{tr("é separado por dificuldade (Normal, Pesadelo, Inferno…), cada uma com sua lista, solo ou em equipe.")}</li>
          </ul>
        </section>
          </>
        )}
        </div>
      </main>
      {profileTarget && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-black/78 p-3 backdrop-blur-sm sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={tf("Perfil de {0}", profileTarget.name)}
          onClick={() => setProfileTarget(null)}
        >
          <div
            className="lab lab-panel mx-auto my-4 w-full max-w-2xl rounded-3xl border border-[#ffc24d]/40 bg-[#07151d] p-4 pt-6 shadow-2xl sm:p-5 sm:pt-7"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="min-w-0 truncate text-lg font-black text-[#ffc24d]">
                🏅 {tf("Perfil de {0}", profileTarget.name)}
              </h2>
              <button
                type="button"
                aria-label={tr("Fechar perfil")}
                onClick={() => setProfileTarget(null)}
                className="shrink-0 rounded-full border border-white/30 px-4 py-2 text-sm font-black text-white/85 active:scale-95"
              >
                ✕ {tr("Fechar")}
              </button>
            </div>
            {publicProfile.data?.profile ? (
              <ProfileView profile={publicProfile.data.profile} isMine={profileTarget.isMine} />
            ) : (
              <p className="rounded-2xl bg-black/28 px-4 py-6 text-center font-bold text-[#8fc7b8]">
                {publicProfile.isError || publicProfile.data
                  ? tr("Não achei esse perfil. Ele pode ter mudado de conta.")
                  : tr("Carregando perfil…")}
              </p>
            )}
          </div>
        </div>
      )}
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
          discovered={progress.data?.preferences.discovered ?? []}
          onClose={() => setShowCompendium(false)}
        />
      )}
    </div>
  );
}
