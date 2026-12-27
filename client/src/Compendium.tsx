import { useMemo, useState } from "react";
import { tr, tf, useLang, numLocale } from "./i18n";
import {
  ACTIVES,
  ELITE_AFFIXES,
  BOSSES,
  DIFFICULTIES,
  ENEMY_BASE,
  ENEMY_INFO,
  ENEMY_KINDS,
  ENEMY_MIN_DIFFICULTY,
  ENEMY_NAMES,
  ENEMY_UNLOCK_WAVE,
  HUNT_POWER,
  LOCKED_BY,
  MODIFIERS,
  MUTATIONS,
  PASSIVES,
  PETRI_EVENTS,
  POWER_RARITIES,
  STRAINS,
  SYNERGIES,
  FAMILIES,
  FUSIONS,
  isUnlocked,
  powerRarity,
  powerRarityDef,
  type EnemyKind,
  type PowerRarity,
} from "./game";
import { AmebaPreview, EnemyPreview } from "./previews";
import { RarityBadge, rarityCardProps } from "./rarity";
import { PowerIcon, PowerSprite } from "./sprite-dom";

type Tab = "poderes" | "combos" | "bestiario" | "chefoes" | "guia";
type PowerFilter = "todos" | "mutacoes" | "ativas" | "passivas" | "liberados" | "bloqueados";

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function unlockText(id: string): string | null {
  const req = LOCKED_BY[id];
  if (req === undefined) return null;
  return tf("Feche no {0} para liberar", tr(DIFFICULTIES[req]?.name ?? "Normal"));
}

interface PowerEntry {
  id: string;
  kind: "mutacao" | "ativa" | "passiva";
  name: string;
  tagline: string;
  color: string;
  rarity: PowerRarity;
  max: number;
  descAt: (lvl: number) => string;
  icon?: string;
  cooldownAt?: (lvl: number) => number;
  basePrice?: number;
}

const POWERS: PowerEntry[] = [
  ...MUTATIONS.map((m) => ({
    id: m.id,
    kind: "mutacao" as const,
    name: m.name,
    tagline: m.tagline,
    color: m.color,
    rarity: m.rarity,
    max: m.max,
    descAt: m.desc,
    icon: m.icon,
  })),
  ...ACTIVES.map((a) => ({
    id: a.id,
    kind: "ativa" as const,
    name: a.name,
    tagline: a.tagline,
    color: a.color,
    rarity: a.rarity,
    max: a.max,
    descAt: a.desc,
    icon: a.icon,
    cooldownAt: a.cooldown,
  })),
  ...PASSIVES.map((p) => ({
    id: p.id,
    kind: "passiva" as const,
    name: p.name,
    tagline: "Passiva da lojinha entre hordas",
    color: p.color,
    rarity: p.rarity,
    max: p.max,
    descAt: () => p.desc,
    icon: p.icon,
    basePrice: p.basePrice,
  })),
];

const POWER_BY_ID = new Map(POWERS.map((p) => [p.id, p]));
const CREATURES = ENEMY_KINDS.filter(
  (k): k is Exclude<EnemyKind, "boss"> => k !== "boss",
);
const MAX_STAT = {
  hp: Math.max(...CREATURES.map((k) => ENEMY_BASE[k].hp)),
  speed: Math.max(...CREATURES.map((k) => ENEMY_BASE[k].speed)),
  dmg: Math.max(...CREATURES.map((k) => ENEMY_BASE[k].dmg)),
};

function StatBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <div className="flex items-center gap-2 text-[11px] font-bold text-white/70">
      <span className="w-20 shrink-0">{label}</span>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/12">
        <span
          className="block h-full rounded-full"
          style={{ width: `${Math.max(6, Math.min(100, (value / max) * 100))}%`, background: color }}
        />
      </span>
      <span className="w-8 shrink-0 text-right tabular-nums text-white/90">{value}</span>
    </div>
  );
}

export function Compendium({
  cleared,
  onClose,
  discovered = [],
}: {
  cleared: number;
  onClose: () => void;
  discovered?: string[];
}) {
  const [tab, setTab] = useState<Tab>("poderes");
  const [query, setQuery] = useState("");
  const [powerFilter, setPowerFilter] = useState<PowerFilter>("todos");
  const [rarityFilter, setRarityFilter] = useState<PowerRarity | "todas">("todas");
  const [selectedPower, setSelectedPower] = useState<string | null>(null);
  const [selectedCreature, setSelectedCreature] = useState<Exclude<EnemyKind, "boss"> | null>(null);
  const [diffFilter, setDiffFilter] = useState(-1);
  const lang = useLang();

  const q = norm(query.trim());
  // Busca nos dois idiomas: nome/descrição em português e na tradução.
  const matches = (...parts: string[]) =>
    !q || parts.some((p) => norm(p).includes(q) || norm(tr(p)).includes(q));

  const powers = useMemo(
    () =>
      POWERS.filter((p) => {
        if (powerFilter === "mutacoes" && p.kind !== "mutacao") return false;
        if (powerFilter === "ativas" && p.kind !== "ativa") return false;
        if (powerFilter === "passivas" && p.kind !== "passiva") return false;
        if (powerFilter === "liberados" && !isUnlocked(p.id, cleared)) return false;
        if (powerFilter === "bloqueados" && isUnlocked(p.id, cleared)) return false;
        if (rarityFilter !== "todas" && p.rarity !== rarityFilter) return false;
        return matches(p.name, p.tagline, p.descAt(1), powerRarityDef(p.rarity).name);
      }).sort(
        (a, b) =>
          powerRarityDef(b.rarity).stars - powerRarityDef(a.rarity).stars ||
          tr(a.name).localeCompare(tr(b.name), numLocale()),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [powerFilter, rarityFilter, cleared, q, lang],
  );

  const combos = SYNERGIES.filter((s) => {
    const a = POWER_BY_ID.get(s.a);
    const b = POWER_BY_ID.get(s.b);
    return matches(s.name, s.desc, a?.name ?? "", b?.name ?? "");
  });

  const creatures = CREATURES.filter((k) => {
    if (diffFilter >= 0 && ENEMY_MIN_DIFFICULTY[k] !== diffFilter) return false;
    const info = ENEMY_INFO[k];
    return matches(ENEMY_NAMES[k], info.role, info.behavior, info.tip);
  }).sort(
    (a, b) =>
      ENEMY_MIN_DIFFICULTY[a] - ENEMY_MIN_DIFFICULTY[b] ||
      ENEMY_UNLOCK_WAVE[a] - ENEMY_UNLOCK_WAVE[b],
  );

  const selPower = selectedPower ? POWER_BY_ID.get(selectedPower) : undefined;
  const selCreature = selectedCreature;
  const unlockedCount = POWERS.filter((p) => isUnlocked(p.id, cleared)).length;

  const openPower = (id: string) => {
    setTab("poderes");
    setSelectedPower(id);
    setQuery("");
    setPowerFilter("todos");
    setRarityFilter("todas");
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "poderes", label: `🧬 Poderes (${POWERS.length})` },
    { id: "combos", label: `★ Combos (${SYNERGIES.length})` },
    { id: "bestiario", label: `🦠 Bestiário (${CREATURES.length})` },
    { id: "chefoes", label: `👹 Chefões (${BOSSES.length})` },
    { id: "guia", label: "🧫 Guia da placa" },
  ];

  return (
    <div
      className="lab fixed inset-0 z-50 overflow-y-auto text-[#e6fff5]"
      role="dialog"
      aria-modal="true"
      aria-label={tr("Compêndio da placa: poderes, combos, bestiário e chefões")}
    >
      <div className="mx-auto w-full max-w-2xl px-4 pt-safe pb-safe">
        <div className="sticky top-0 z-10 -mx-4 bg-[#070b0e]/95 px-4 pt-4 pb-3 backdrop-blur">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-black">
                {tr("📖 Compêndio")}{" "}<span className="text-[#2ee6a8]">{tr("da Placa")}</span>
              </h2>
              <p className="text-sm font-bold text-[#8fc7b8]">
                {unlockedCount}/{POWERS.length} {" "}{tr("poderes liberados ·")}{" "}{SYNERGIES.length} {" "}{tr("combos ·")}{" "}
                {CREATURES.length} {" "}{tr("bichos +")}{" "}{BOSSES.length} {" "}{tr("chefões")}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr("Fechar o compêndio e voltar ao menu")}
              className="shrink-0 rounded-full border-2 border-white/30 bg-black/35 px-4 py-2.5 font-black active:scale-95"
            >
              {tr("✕ Voltar")}</button>
          </div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("Buscar poder, combo ou bicho…")}
            aria-label={tr("Buscar no compêndio")}
            autoComplete="off"
            className="mt-3 w-full rounded-full border border-[#2ee6a8]/40 bg-black/40 px-4 py-2.5 font-bold text-white placeholder:text-white/35 focus:border-[#2ee6a8] focus:outline-none"
          />
          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label={tr("Seções do compêndio")}>
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-full border-2 px-3.5 py-1.5 text-sm font-black transition active:scale-95 ${
                  tab === t.id
                    ? "border-[#2ee6a8] bg-[#2ee6a8]/18 text-[#a8ffd8]"
                    : "border-white/16 bg-black/28 text-white/75"
                }`}
              >
                {tr(t.label)}
              </button>
            ))}
          </div>
        </div>

        <div className="pb-10">
          {tab === "poderes" && (
            <>
              <p className="mt-3 text-sm leading-snug text-[#a8d8c8]">
                {tr("Cada poder tem uma")}{" "}<strong>{tr("raridade")}</strong>{tr(": quanto mais estrelas, mais forte — e mais raro de aparecer nas escolhas de DNA. Toque num card para ver o detalhe, o nível máximo e os combos que ele forma.")}</p>
              <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Filtrar poderes por tipo")}>
                {(
                  [
                    { id: "todos", label: "Todos" },
                    { id: "mutacoes", label: "🧬 Mutações" },
                    { id: "ativas", label: "⚡ Ativas" },
                    { id: "passivas", label: "🛍️ Passivas" },
                    { id: "liberados", label: "🔓 Liberados" },
                    { id: "bloqueados", label: "🔒 Bloqueados" },
                  ] as { id: PowerFilter; label: string }[]
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={powerFilter === f.id}
                    onClick={() => setPowerFilter(f.id)}
                    className={`rounded-full border-2 px-3 py-1.5 text-[13px] font-black transition active:scale-95 ${
                      powerFilter === f.id
                        ? "border-[#38c8ff] bg-[#38c8ff]/18 text-[#a8e2ff]"
                        : "border-white/16 bg-black/28 text-white/75"
                    }`}
                  >
                    {tr(f.label)}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Filtrar poderes por raridade")}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={rarityFilter === "todas"}
                  onClick={() => setRarityFilter("todas")}
                  className={`rounded-full border-2 px-3 py-1.5 text-[13px] font-black transition active:scale-95 ${
                    rarityFilter === "todas"
                      ? "border-white bg-white/18 text-white"
                      : "border-white/16 bg-black/28 text-white/75"
                  }`}
                >
                  {tr("Todas as raridades")}</button>
                {POWER_RARITIES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    role="radio"
                    aria-checked={rarityFilter === r.id}
                    aria-label={tf("Só poderes {0}s: {1}", r.name.toLowerCase(), r.blurb)}
                    onClick={() => setRarityFilter(r.id)}
                    className="rounded-full border-2 px-3 py-1.5 text-[13px] font-black transition active:scale-95"
                    style={{
                      borderColor: rarityFilter === r.id ? r.color : "rgba(255,255,255,0.16)",
                      color: r.color,
                      background: rarityFilter === r.id ? `${r.color}26` : "rgba(0,0,0,0.28)",
                    }}
                  >
                    {"★".repeat(r.stars)} {tr(r.name)}
                  </button>
                ))}
              </div>

              {selPower && (
                <section
                  aria-label={tf("Detalhe de {0}", tr(selPower.name))}
                  className={`rise-in mt-4 rounded-[1.75rem] border bg-black/35 p-4 ${rarityCardProps(selPower.rarity).className}`}
                  style={rarityCardProps(selPower.rarity).style}
                >
                  <div className="flex items-start gap-3">
                    {selPower.kind === "passiva" ? (
                      <div className="flex h-[104px] w-[104px] shrink-0 items-center justify-center">
                        <PowerIcon powerId={selPower.id} icon={selPower.icon ?? ""} color={selPower.color} size={88} />
                      </div>
                    ) : (
                      <div className="relative shrink-0">
                        <AmebaPreview
                          muts={{ [selPower.id]: selPower.max }}
                          colorIdx={0}
                          size={104}
                        />
                        <span className="absolute -right-2 -bottom-1 inline-flex">
                          <PowerIcon powerId={selPower.id} icon={selPower.icon ?? ""} color={selPower.color} size={46} />
                        </span>
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <RarityBadge rarity={selPower.rarity} />
                        <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-black tracking-widest text-white/85 uppercase">
                          {selPower.kind === "mutacao" ? tr("🧬 Mutação") : selPower.kind === "ativa" ? tr("⚡ Habilidade ativa") : tr("🛍️ Passiva da lojinha")}
                        </span>
                        {!isUnlocked(selPower.id, cleared) && (
                          <span className="rounded-full bg-[#5c1220]/80 px-2 py-0.5 text-[10px] font-black tracking-widest text-[#ffb3b3] uppercase">
                            🔒 {tr(unlockText(selPower.id))}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-xl leading-tight font-black" style={{ color: selPower.color }}>
                        {tr(selPower.name)}
                      </h3>
                      <p className="text-sm font-bold text-white/65">{tr(selPower.tagline)}</p>
                      <p className="mt-2 text-[15px] leading-snug text-[#e6fff5]">
                        <strong className="text-[#8fc7b8]">{tr("Nível 1:")}</strong> {tr(selPower.descAt(1))}
                      </p>
                      {selPower.max > 1 && selPower.kind !== "passiva" && (
                        <p className="mt-1 text-[15px] leading-snug text-[#e6fff5]">
                          <strong className="text-[#ffc24d]">{tr("Nível máximo (")}{selPower.max}):</strong>{" "}
                          {tr(selPower.descAt(selPower.max))}
                        </p>
                      )}
                      <p className="mt-2 text-[13px] font-bold text-white/60">
                        {tr(powerRarityDef(selPower.rarity).blurb)}
                        {selPower.cooldownAt
                          ? tf(" Recarga: {0}s → {1}s no máximo.", Math.round(selPower.cooldownAt(1)), Math.round(selPower.cooldownAt(selPower.max)))
                          : ""}
                        {selPower.basePrice
                          ? tf(" Preço base na lojinha: 🪙 {0} (dobra a cada nível).", selPower.basePrice)
                          : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedPower(null)}
                      aria-label={tr("Fechar detalhe do poder")}
                      className="shrink-0 rounded-full bg-black/40 px-2.5 py-1 font-black active:scale-95"
                    >
                      ✕
                    </button>
                  </div>
                  {SYNERGIES.filter((s) => s.a === selPower.id || s.b === selPower.id).length > 0 && (
                    <div className="mt-3">
                      <div className="text-[11px] font-black tracking-widest text-[#ffc24d] uppercase">
                        {tr("★ Combina com")}</div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {SYNERGIES.filter((s) => s.a === selPower.id || s.b === selPower.id).map((s) => {
                          const otherId = s.a === selPower.id ? s.b : s.a;
                          const other = POWER_BY_ID.get(otherId);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => openPower(otherId)}
                              aria-label={tf("Combo {0} com {1}: {2}", tr(s.name), other?.name ?? otherId, tr(s.desc))}
                              className="rounded-full border border-[#ffc24d]/60 bg-[#ffc24d]/12 px-3 py-1.5 text-left text-[13px] font-black text-[#ffe9a8] active:scale-95"
                            >
                              ★ {tr(s.name)} <span className="font-bold text-white/70">+ {tr(other?.name)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {powers.length === 0 ? (
                <p className="mt-6 rounded-3xl bg-black/28 px-4 py-6 text-center font-bold text-[#8fc7b8]">
                  {tr("Nenhum poder bate com essa busca/filtro. Limpa a busca pra ver tudo de novo.")}</p>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {powers.map((p) => {
                    const locked = !isUnlocked(p.id, cleared);
                    const frame = rarityCardProps(p.rarity);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedPower(selectedPower === p.id ? null : p.id)}
                        aria-label={tf("{0}, {1}{2}. {3}", tr(p.name), tr(powerRarityDef(p.rarity).name), locked ? tf(", bloqueado: {0}", tr(unlockText(p.id))) : "", tr(p.tagline))}
                        aria-pressed={selectedPower === p.id}
                        className={`flex flex-col items-center rounded-3xl border bg-black/28 px-2 py-3 text-center transition active:scale-95 ${frame.className} ${locked ? "opacity-75" : ""}`}
                        style={frame.style}
                      >
                        <RarityBadge rarity={p.rarity} small />
                        {p.kind === "passiva" ? (
                          <span className="flex h-[76px] items-center">
                            <PowerIcon powerId={p.id} icon={p.icon ?? ""} color={p.color} size={64} animated={p.rarity === "mitico" || p.rarity === "lendario"} />
                          </span>
                        ) : (
                          <span className="relative inline-flex">
                            <AmebaPreview
                              muts={{ [p.id]: Math.min(3, p.max) }}
                              colorIdx={0}
                              size={76}
                              animate={p.rarity === "mitico" || p.rarity === "lendario"}
                            />
                            <span className="absolute -right-2 -bottom-1 inline-flex">
                              <PowerIcon powerId={p.id} icon={p.icon ?? ""} color={p.color} size={38} animated={false} />
                            </span>
                          </span>
                        )}
                        <span className="mt-0.5 text-[13px] leading-tight font-black" style={{ color: p.color }}>
                          {locked ? "🔒 " : ""}
                          {tr(p.name)}
                        </span>
                        <span className="mt-0.5 text-[11px] leading-tight font-bold text-white/60">
                          {locked
                            ? tr(unlockText(p.id))
                            : p.kind === "ativa"
                              ? tf("⚡ Ativa · até o nível {0}", p.max)
                              : p.kind === "passiva"
                                ? tf("🛍️ Passiva · 🪙 {0}+", p.basePrice)
                                : tf("Até o nível {0}", p.max)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === "combos" && (
            <>
              <h3 className="mt-3 text-lg font-black text-[#ffc24d]">{tr("🧬 Famílias de DNA")}</h3>
              <div className="mt-2 space-y-1.5">
                {FAMILIES.map((fam) => (
                  <p key={fam.id} className="rounded-2xl bg-black/28 px-3 py-2 text-sm font-bold">
                    <span style={{ color: fam.color }}>{fam.icon} {tr(fam.name)}</span>
                    <span className="text-white/75"> — {tr(fam.desc)}</span>
                  </p>
                ))}
              </div>
              <h3 className="mt-4 text-lg font-black text-[#ff4dd8]">
                {tr("✨ Fusões de poderes")} ({FUSIONS.filter((f) => discovered.includes(`fusao:${f.id}`)).length}/{FUSIONS.length})
              </h3>
              <p className="mt-1 text-sm text-[#a8d8c8]">{tr("Dois poderes no nível máximo abrem a carta de fusão na evolução: +30% nos dois e um espaço liberado.")}</p>
              <div className="mt-2 space-y-2">
                {FUSIONS.map((f) => (
                  <article key={f.id} className="rounded-3xl border bg-black/28 p-3.5" style={{ borderColor: f.color }}>
                    <h4 className="font-black" style={{ color: f.color }}>
                      {f.icon} {tr(f.name)} {discovered.includes(`fusao:${f.id}`) ? "✅" : "❓"}
                    </h4>
                    <p className="mt-0.5 text-[13px] font-bold text-white/70">
                      {tr(POWER_BY_ID.get(f.a)?.name ?? f.a)} + {tr(POWER_BY_ID.get(f.b)?.name ?? f.b)} ({tr("nível máximo")})
                    </p>
                    <p className="mt-1 text-sm">{tr(f.desc)}</p>
                  </article>
                ))}
              </div>
              <h3 className="mt-4 text-lg font-black text-[#ffc24d]">{tr("★ Combos")}</h3>
              <p className="mt-3 text-sm leading-snug text-[#a8d8c8]">
                {tr("Pegou os dois poderes de um combo na mesma partida? Ele ativa na hora, com efeito extra — e entra pra sua coleção de formas:")}{" "}
                <strong className="text-[#ffc24d]">
                  {SYNERGIES.filter((x) => discovered.includes(x.id)).length}/{SYNERGIES.length} {" "}{tr("descobertos")}</strong>
                {tr(". Toque num ingrediente para abrir o poder no compêndio.")}</p>
              {combos.length === 0 ? (
                <p className="mt-6 rounded-3xl bg-black/28 px-4 py-6 text-center font-bold text-[#8fc7b8]">
                  {tr("Nenhum combo bate com essa busca.")}</p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {combos.map((s) => {
                    const a = POWER_BY_ID.get(s.a);
                    const b = POWER_BY_ID.get(s.b);
                    const locked = !isUnlocked(s.a, cleared) || !isUnlocked(s.b, cleared);
                    const rarity: PowerRarity =
                      powerRarityDef(powerRarity(s.a)).stars >= powerRarityDef(powerRarity(s.b)).stars
                        ? powerRarity(s.a)
                        : powerRarity(s.b);
                    const frame = rarityCardProps(rarity);
                    return (
                      <article
                        key={s.id}
                        className={`rounded-3xl border bg-black/28 p-3.5 ${frame.className} ${locked ? "opacity-80" : ""}`}
                        style={frame.style}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <RarityBadge rarity={rarity} small />
                          {locked && (
                            <span className="rounded-full bg-[#5c1220]/80 px-2 py-0.5 text-[10px] font-black tracking-widest text-[#ffb3b3] uppercase">
                              {tr("🔒 Tem poder bloqueado aqui")}</span>
                          )}
                          {discovered.includes(s.id) ? (
                            <span className="rounded-full bg-[#2ee6a8]/20 px-2 py-0.5 text-[10px] font-black tracking-widest text-[#a8ffd9] uppercase">
                              {tr("✅ Já descoberto")}</span>
                          ) : (
                            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-black tracking-widest text-white/60 uppercase">
                              {tr("❓ Ainda não descoberto")}</span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-lg font-black text-[#ffc24d]">★ {tr(s.name)}</h3>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {[a, b].map((ing, i) =>
                            ing ? (
                              <span key={ing.id} className="flex items-center gap-1.5">
                                {i === 1 && <span className="font-black text-white/50">+</span>}
                                <button
                                  type="button"
                                  onClick={() => openPower(ing.id)}
                                  aria-label={tf("Abrir {0} no compêndio", tr(ing.name))}
                                  className="rounded-full border-2 px-3 py-1.5 text-[13px] font-black active:scale-95"
                                  style={{
                                    borderColor: powerRarityDef(ing.rarity).color,
                                    color: ing.color,
                                    background: "rgba(0,0,0,0.35)",
                                  }}
                                >
                                  {isUnlocked(ing.id, cleared) ? "" : "🔒 "}
                                  {tr(ing.name)}
                                </button>
                              </span>
                            ) : null,
                          )}
                        </div>
                        <p className="mt-2 text-[15px] leading-snug text-[#e6fff5]">{tr(s.desc)}</p>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === "bestiario" && (
            <>
              <p className="mt-3 text-sm leading-snug text-[#a8d8c8]">
                {tr("Cada dificuldade acima do Normal (até o Apocalipse) estreia")}{" "}<strong>{tr("2 bichos novos")}</strong>{tr(", que continuam aparecendo nas seguintes — na Extinção e no Fim da Evolução a placa corrompe os que já existem, com elites bem mais frequentes. Toque num bicho para ver o comportamento, a dica de sobrevivência e os atributos.")}</p>
              <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Filtrar bichos pela dificuldade de estreia")}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={diffFilter === -1}
                  onClick={() => setDiffFilter(-1)}
                  className={`rounded-full border-2 px-3 py-1.5 text-[13px] font-black transition active:scale-95 ${
                    diffFilter === -1
                      ? "border-white bg-white/18 text-white"
                      : "border-white/16 bg-black/28 text-white/75"
                  }`}
                >
                  {tr("Todos")}</button>
                {DIFFICULTIES.map((d, i) => ({ d, i }))
                  .filter(({ i }) => ENEMY_KINDS.some((k) => k !== "boss" && ENEMY_MIN_DIFFICULTY[k] === i))
                  .map(({ d, i }) => (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={diffFilter === i}
                    aria-label={tf("Bichos que estreiam no {0}", tr(d.name))}
                    onClick={() => setDiffFilter(i)}
                    className="rounded-full border-2 px-3 py-1.5 text-[13px] font-black transition active:scale-95"
                    style={{
                      borderColor: diffFilter === i ? d.color : "rgba(255,255,255,0.16)",
                      color: d.color,
                      background: diffFilter === i ? `${d.color}26` : "rgba(0,0,0,0.28)",
                    }}
                  >
                    {i === 0 ? tr(d.name) : tf("Estreia no {0}", tr(d.name))}
                  </button>
                ))}
              </div>

              {selCreature && (
                <section
                  aria-label={tf("Detalhe de {0}", tr(ENEMY_NAMES[selCreature]))}
                  className="lab-hero rise-in mt-4 rounded-[1.75rem] border-2 p-4 pt-6"
                  style={{ borderColor: ENEMY_INFO[selCreature].color }}
                >
                  <div className="flex items-start gap-3">
                    <div className="shrink-0">
                      <EnemyPreview kind={selCreature} size={140} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap gap-1.5">
                        <span
                          className="rounded-full px-2.5 py-1 text-[10px] font-black tracking-widest uppercase"
                          style={{
                            background: `${(DIFFICULTIES[ENEMY_MIN_DIFFICULTY[selCreature]] ?? DIFFICULTIES[0]!).color}26`,
                            color: (DIFFICULTIES[ENEMY_MIN_DIFFICULTY[selCreature]] ?? DIFFICULTIES[0]!).color,
                            border: `1.5px solid ${(DIFFICULTIES[ENEMY_MIN_DIFFICULTY[selCreature]] ?? DIFFICULTIES[0]!).color}`,
                          }}
                        >
                          {tr((DIFFICULTIES[ENEMY_MIN_DIFFICULTY[selCreature]] ?? DIFFICULTIES[0]!).name)}
                          {ENEMY_MIN_DIFFICULTY[selCreature] > 0 ? "+" : ""}
                        </span>
                        <span className="rounded-full bg-white/12 px-2.5 py-1 text-[10px] font-black tracking-widest text-white/85 uppercase">
                          {tr("🌊 Desde a horda")}{" "}{ENEMY_UNLOCK_WAVE[selCreature]}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-lg leading-tight font-black break-words" style={{ color: ENEMY_INFO[selCreature].color }}>
                        {tr(ENEMY_NAMES[selCreature])}
                      </h3>
                      <p className="text-sm font-bold text-white/65">{tr(ENEMY_INFO[selCreature].role)}</p>
                      <p className="mt-1 inline-block rounded-lg border-2 border-black bg-black/45 px-2 py-0.5 text-[13px] font-black text-[#ffe9a8]">🎩 {tf("Acessório: {0}", tr(ENEMY_INFO[selCreature].accessory))}</p>
                      <p className="mt-2 text-[15px] leading-snug text-[#e6fff5]">
                        {tr(ENEMY_INFO[selCreature].behavior)}
                      </p>
                      <p className="mt-1.5 text-[15px] leading-snug text-[#ffe9a8]">
                        💡 {tr(ENEMY_INFO[selCreature].tip)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedCreature(null)}
                      aria-label={tr("Fechar detalhe do bicho")}
                      className="shrink-0 rounded-full bg-black/40 px-2.5 py-1 font-black active:scale-95"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <StatBar label={tr("❤️ Vida base")} value={ENEMY_BASE[selCreature].hp} max={MAX_STAT.hp} color="#ff5c7a" />
                    <StatBar label={tr("💨 Velocidade")} value={ENEMY_BASE[selCreature].speed} max={MAX_STAT.speed} color="#38c8ff" />
                    <StatBar label={tr("💥 Dano base")} value={ENEMY_BASE[selCreature].dmg} max={MAX_STAT.dmg} color="#ff8a5c" />
                    <p className="pt-1 text-[12px] font-bold text-white/55">
                      {tr("Valores base: em jogo eles crescem com a horda e a dificuldade. Absorver rende")}{" "}
                      {ENEMY_BASE[selCreature].xp} {" "}{tr("de DNA base, mais moedas.")}</p>
                  </div>
                </section>
              )}

              {creatures.length === 0 ? (
                <p className="mt-6 rounded-3xl bg-black/28 px-4 py-6 text-center font-bold text-[#8fc7b8]">
                  {tr("Nenhum bicho bate com essa busca/filtro.")}</p>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {creatures.map((k) => {
                    const info = ENEMY_INFO[k];
                    const diff = DIFFICULTIES[ENEMY_MIN_DIFFICULTY[k]] ?? DIFFICULTIES[0]!;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setSelectedCreature(selectedCreature === k ? null : k)}
                        aria-label={tf("{0}, {1}, desde a horda {2} no {3}", tr(ENEMY_NAMES[k]), tr(info.role), ENEMY_UNLOCK_WAVE[k], tr(diff.name))}
                        aria-pressed={selectedCreature === k}
                        className="flex flex-col items-center rounded-3xl border-2 bg-black/28 px-2 py-3 text-center transition active:scale-95"
                        style={{
                          borderColor: info.color,
                          background: `linear-gradient(165deg, ${info.color}1f, rgba(4,20,28,0.96) 58%)`,
                        }}
                      >
                        <span
                          className="rounded-full px-2 py-0.5 text-[9px] font-black tracking-widest uppercase"
                          style={{ background: `${diff.color}26`, color: diff.color, border: `1.5px solid ${diff.color}` }}
                        >
                          {tr(diff.name)}
                          {ENEMY_MIN_DIFFICULTY[k] > 0 ? "+" : ""} {" "}{tr("· horda")}{" "}{ENEMY_UNLOCK_WAVE[k]}
                        </span>
                        <EnemyPreview kind={k} size={92} animate={selectedCreature === k} />
                        <span className="text-[13px] leading-tight font-black" style={{ color: info.color }}>
                          {tr(ENEMY_NAMES[k])}
                        </span>
                        <span className="mt-0.5 text-[11px] leading-tight font-bold text-white/60">
                          {tr(info.role)}
                        </span>
                      </button>
                    );
                  })}
                  {(diffFilter === -1 || diffFilter === 0) && matches("elite", "coroado", "dourado", "crowned", "golden") && (
                    <div className="flex flex-col items-center rounded-3xl border-2 border-[#ffc24d] bg-black/28 px-2 py-3 text-center">
                      <span className="rounded-full border border-[#ffc24d] bg-[#ffc24d]/18 px-2 py-0.5 text-[9px] font-black tracking-widest text-[#ffc24d] uppercase">
                        {tr("⭐ Variante · horda 11+")}</span>
                      <EnemyPreview kind="bacteria" elite size={92} animate />
                      <span className="text-[13px] leading-tight font-black text-[#ffc24d]">
                        {tr("Elite coroado")}</span>
                      <span className="mt-0.5 text-[11px] leading-tight font-bold text-white/60">
                        {tr("Qualquer bicho pode virar elite: 4× vida, coroa dourada e uma fortuna em DNA e moedas.")}</span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === "guia" && (
            <>
              <p className="mt-3 text-sm leading-snug text-[#a8d8c8]">
                {tr("Tudo que muda o rumo de uma run: elites com afixo, eventos da placa, escolhas de rumo, personagens, desafios e a caça por espécie.")}</p>

              <h3 className="mt-5 text-lg font-black text-[#ffc24d]">{tr("👑 Elites com afixo")}</h3>
              <p className="mt-1 text-sm leading-snug text-[#a8d8c8]">
                {tr("Da horda 8 em diante, elites coroados nascem com um afixo visível (anel colorido e ícone sobre o bicho). Pagam mais moedas e quase sempre largam cura.")}</p>
              <div className="mt-3 space-y-2">
                {ELITE_AFFIXES.map((a) => (
                  <article key={a.id} className="rounded-3xl border bg-black/28 p-3.5" style={{ borderColor: a.color }}>
                    <h4 className="font-black" style={{ color: a.color }}>{a.icon} {tr(a.name)}</h4>
                    <p className="mt-0.5 text-[15px] leading-snug">{tr(a.desc)}</p>
                    <p className="mt-0.5 text-[15px] leading-snug text-[#ffe9a8]">💡 {tr(a.tip)}</p>
                  </article>
                ))}
              </div>

              <h3 className="mt-6 text-lg font-black text-[#38c8ff]">{tr("🧫 Eventos da placa e escolhas de rumo")}</h3>
              <p className="mt-1 text-sm leading-snug text-[#a8d8c8]">
                {tr("Entre hordas, a placa oferece decisões rápidas de risco/recompensa — cada jogador escolhe a sua, sem travar o grupo, e dá pra pular. Nas hordas 12 e 16 vem a escolha de rumo, que muda o estilo da build.")}</p>
              <div className="mt-3 space-y-2">
                {PETRI_EVENTS.map((e) => (
                  <article key={e.id} className="rounded-3xl border bg-black/28 p-3.5" style={{ borderColor: e.color }}>
                    <h4 className="font-black" style={{ color: e.color }}>
                      {e.icon} {tr(e.name)}
                      {e.kind === "rumo" ? <span className="ml-2 rounded-full bg-white/12 px-2 py-0.5 text-[10px] tracking-widest text-white/80 uppercase">{tr("rumo")}</span> : null}
                    </h4>
                    <p className="mt-0.5 text-[15px] leading-snug">{tr(e.desc)}</p>
                  </article>
                ))}
              </div>

              <h3 className="mt-6 text-lg font-black text-[#2ee6a8]">{tr("👹 Personagens jogáveis")}</h3>
              <p className="mt-1 text-sm leading-snug text-[#a8d8c8]">
                {tr("Cada personagem tem nome, cara, corpo e passiva própria. Escolha o seu na aba Jogar e vista cabeça, rosto e costas na Loja.")}</p>
              <div className="mt-3 space-y-2">
                {STRAINS.map((st, i) => (
                  <article key={st.id} className="flex items-center gap-3 rounded-3xl border bg-black/28 p-3.5" style={{ borderColor: st.color }}>
                    <AmebaPreview muts={{}} colorIdx={0} size={84} character={i} />
                    <div className="min-w-0">
                      <h4 className="font-black" style={{ color: st.color }}>{st.icon} {tr(st.name)} · {tr(st.title)}</h4>
                      <p className="mt-0.5 text-[15px] leading-snug">{tr(st.personality)}</p>
                      <p className="mt-0.5 text-[15px] leading-snug text-[#a8ffd9]">{tr(st.desc)}</p>
                    </div>
                  </article>
                ))}
              </div>

              <h3 className="mt-6 text-lg font-black text-[#c792ff]">{tr("🎛️ Desafios opt-in")}</h3>
              <p className="mt-1 text-sm leading-snug text-[#a8d8c8]">
                {tr("Dificuldade extra que você liga quando quer — paga essência a mais e empilha.")}</p>
              <div className="mt-3 space-y-2">
                {MODIFIERS.map((m) => (
                  <article key={m.id} className="rounded-3xl border bg-black/28 p-3.5" style={{ borderColor: m.color }}>
                    <h4 className="font-black" style={{ color: m.color }}>
                      {m.icon} {tr(m.name)} <span className="text-[#e3ccff]">· ✨ +{Math.round(m.essenceBonus * 100)}%</span>
                    </h4>
                    <p className="mt-0.5 text-[15px] leading-snug">{tr(m.desc)}</p>
                  </article>
                ))}
              </div>

              <h3 className="mt-6 text-lg font-black text-[#ff8ad8]">{tr("🎯 Caça por espécie")}</h3>
              <p className="mt-1 text-sm leading-snug text-[#a8d8c8]">
                {tr("Absorver muito o mesmo bicho atrai a mutação dele nas escolhas de evolução. Quem dá o quê:")}</p>
              <div className="mt-3 space-y-1.5">
                {Object.entries(HUNT_POWER).map(([kind, powerId]) => {
                  const power = POWER_BY_ID.get(powerId);
                  if (!power) return null;
                  return (
                    <p key={kind} className="rounded-2xl bg-black/28 px-3.5 py-2.5 text-[15px] font-bold">
                      {tr(ENEMY_NAMES[kind as EnemyKind]) ?? kind} →{" "}
                      <button
                        type="button"
                        onClick={() => openPower(power.id)}
                        className="font-black underline decoration-dotted underline-offset-4"
                        style={{ color: power.color }}
                        aria-label={tf("Abrir {0} no compêndio", tr(power.name))}
                      >
                        <span className="mr-1 inline-flex align-[-6px]"><PowerSprite powerId={power.id} icon={power.icon ?? ""} size={24} /></span>{tr(power.name)}
                      </button>
                    </p>
                  );
                })}
              </div>

              <h3 className="mt-6 text-lg font-black text-[#ffc24d]">{tr("🎲 Anti-frustração")}</h3>
              <p className="mt-1 text-[15px] leading-snug text-[#e6fff5]">
                {tr("Nas evoluções: 2 roletas grátis por run (depois custam moedas), até 3 banimentos pra tirar poder indesejado da run e épico+ garantido após 5 escolhas sem raridade alta. Na lojinha, épico+ garantido após 4 vitrines sem. Poder que você já pegou aparece mais pra upar a build — sem sumir com a variedade.")}</p>
            </>
          )}

          {tab === "chefoes" && (
            <>
              <p className="mt-3 text-sm leading-snug text-[#a8d8c8]">
                {tr("Um chefão guarda cada 5ª horda. No modo infinito eles voltam, cada vez mais fortes. Todo chefão muda de fase aos 50% de vida e entra em última fúria aos 25%: padrão mais rápido e pancadas telegrafadas com marcas vermelhas no chão — saia de cima da marca!")}</p>
              <div className="mt-4 space-y-3">
                {BOSSES.map((boss, i) => (
                  <article
                    key={boss.name}
                    className="rounded-[1.75rem] border-2 bg-black/32 p-4"
                    style={{
                      borderColor: boss.color,
                      background: `linear-gradient(165deg, ${boss.color}22, rgba(4,20,28,0.96) 58%)`,
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <div className="shrink-0">
                        <EnemyPreview kind="boss" gen={i} size={132} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span
                          className="rounded-full px-2.5 py-1 text-[10px] font-black tracking-widest uppercase"
                          style={{ background: `${boss.color}26`, color: boss.color, border: `1.5px solid ${boss.color}` }}
                        >
                          {tr("👹 Horda")}{" "}{(i + 1) * 5}
                        </span>
                        <h3 className="mt-1.5 text-xl leading-tight font-black" style={{ color: boss.color }}>
                          {tr(boss.name)}
                        </h3>
                        <p className="text-sm font-bold text-white/65">{tr(boss.tagline)}</p>
                        <p className="mt-1 inline-block rounded-lg border-2 border-black bg-black/45 px-2 py-0.5 text-[13px] font-black text-[#ffe9a8]">🎩 {tf("Acessório: {0}", tr(boss.accessory))}</p>
                        <p className="mt-2 text-[15px] leading-snug text-[#e6fff5]">{tr(boss.behavior)}</p>
                        <p className="mt-1.5 text-[15px] leading-snug text-[#ffe9a8]">💡 {tr(boss.tip)}</p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
