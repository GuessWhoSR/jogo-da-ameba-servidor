import { useState, type CSSProperties } from "react";
import { tr, tf, useLang, numLocale } from "./i18n";
import {
  DIFFICULTIES,
  TALENTS,
  TALENT_BRANCHES,
  TALENT_TIER_POINTS,
  branchPoints,
  essenceForRun,
  talentCost,
  talentSpent,
  totalTalentPoints,
  type TalentDef,
} from "./game";

// Árvore de talentos: upgrades permanentes comprados com Essência
// Primordial ✨, o XP que fica no personagem pra sempre. 4 ramos, cada
// um fechando com um talento lendário; pontos no ramo liberam os
// andares de cima. Reset devolve toda a essência, sem custo.

interface TalentsProps {
  essence: number;
  talents: Record<string, number>;
  msg: string;
  buying: boolean;
  onBuy: (talentId: string) => void;
  onReset: () => void;
  onClose: () => void;
}

export function Talents({ essence, talents, msg, buying, onBuy, onReset, onClose }: TalentsProps) {
  const lang = useLang();
  const [confirmReset, setConfirmReset] = useState(false);
  const points = totalTalentPoints(talents);
  const maxPoints = TALENTS.reduce((sum, t) => sum + t.maxRank, 0);
  const spent = talentSpent(talents);
  const treeTotal = TALENTS.reduce(
    (sum, t) => sum + Array.from({ length: t.maxRank }, (_, r) => talentCost(t, r)).reduce((a, b) => a + b, 0),
    0,
  );

  return (
    <div
      className="lab fixed inset-0 z-50 overflow-y-auto overscroll-contain text-[#e6fff5]"
      role="dialog"
      aria-label={tr("Árvore de talentos permanentes")}
    >
      <div className="mx-auto w-full max-w-md px-3.5 pt-4 pb-12 sm:px-5 sm:pt-6">
        <div className="sticky top-0 z-10 -mx-1 flex items-start justify-between gap-3 bg-[#070b0e]/95 px-1 pt-2 pb-3 backdrop-blur">
          <div className="min-w-0">
            <h2 className="text-2xl font-black tracking-tight break-words sm:text-3xl">
              {lang === "en" ? "🌳 Talent" : "🌳 Árvore de"}{" "}<span className="text-[#c792ff]">{lang === "en" ? "Tree" : "Talentos"}</span>
            </h2>
            <p className="mt-1 text-sm font-bold text-white/70">
              {tr("Upgrades permanentes: valem em toda partida, pra sempre.")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Fechar a árvore de talentos")}
            className="min-h-11 shrink-0 rounded-full border border-white/30 bg-black/35 px-4 py-2.5 font-black active:scale-95"
          >
            {tr("✕ Fechar")}</button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#c792ff]/60 bg-[#c792ff]/15 px-4 py-1.5 font-black text-[#e3ccff]">
            ✨ {essence} {" "}{tr("de essência")}</span>
          <span className="rounded-full border border-white/20 bg-black/30 px-3.5 py-1.5 text-sm font-black text-white/85">
            🌳 {points}/{maxPoints} {" "}{tr("pontos investidos")}</span>
          <span className="rounded-full border border-[#ffc24d]/50 bg-[#ffc24d]/10 px-3.5 py-1.5 text-sm font-black text-[#ffe9a8]">
            {tr("🏆 Árvore inteira: ✨")}{" "}{treeTotal.toLocaleString(numLocale())}
          </span>
        </div>

        <div className="mt-4 rounded-3xl border border-[#c792ff]/40 bg-black/30 p-4 text-[14px] leading-snug text-[#d8c8f5]">
          <p>
            <strong className="text-[#e3ccff]">{tr("Como ganha essência ✨:")}</strong> {" "}{tr("no fim de cada partida — hordas vencidas, inimigos absorvidos, chefões e vitória contam, e")}{" "}<strong>{tr("dificuldade maior multiplica")}</strong> {" "}{tr("(o Fim da Evolução rende mais de 6× o Normal — farmar no Normal rende pouco de propósito). O Modo Aberto também rende um pouquinho.")}</p>
          <p className="mt-2">
            {tr("As dificuldades acima do Normal foram feitas contando com esses talentos: sem investir, as hordas finais pesam. Invista nos ramos que combinam com seu jeito de jogar — pontos num ramo liberam os andares de cima dele, e cada ramo fecha com um")}{" "}<strong className="text-[#ffc24d]">{tr("talento lendário ★")}</strong>.
          </p>
        </div>

        <div className="mt-3 rounded-3xl border border-[#ffc24d]/45 bg-[#ffc24d]/8 p-4 text-[14px] leading-snug text-[#f5e3b8]">
          <p>
            <strong className="text-[#ffe9a8]">{tr("📈 Árvore revalorizada:")}</strong> {" "}{tr("a base de cada ramo continua barata (✨ 12), mas os andares de cima ficaram bem mais caros — andar 2 a partir de ✨ 34, andar 3 a partir de ✨ 90 e o")}{" "}
            <strong className="text-[#ffc24d]">{tr("lendário ★ por ✨ 648")}</strong> {" "}{tr("(antes era ✨ 180). Fechar a árvore inteira custa ✨")}{" "}{treeTotal.toLocaleString(numLocale())}{tr(". Talento já comprado continua seu, e o reset devolve pelo custo novo.")}</p>
          <p className="mt-2 font-black text-[#ffe9a8]">
            {tr("✨ Essência de uma run cheia com vitória, por dificuldade:")}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {DIFFICULTIES.map((d, i) => (
              <span
                key={d.name}
                className="rounded-full border px-2.5 py-1 text-xs font-black"
                style={{ borderColor: `${d.color}88`, color: d.color, background: "rgba(0,0,0,0.35)" }}
              >
                {tr(d.name)}: ~✨{" "}
                {essenceForRun({
                  wave: 20,
                  kills: 850,
                  bosses: 4,
                  victory: true,
                  difficulty: i,
                  talents: {},
                })}
              </span>
            ))}
          </div>
          <p className="mt-1.5 text-xs font-bold text-white/60">
            {tr("Valor de referência (20 hordas, 4 chefões, vitória) — absorver mais e usar desafios que pagam essência aumenta o total.")}</p>
        </div>

        {msg && (
          <p role="status" className="mt-3 rounded-2xl bg-black/40 px-4 py-2.5 text-center font-bold text-[#ffe9a8]">
            {tr(msg)}
          </p>
        )}

        {TALENT_BRANCHES.map((branch) => {
          const invested = branchPoints(talents, branch.id);
          const branchMax = TALENTS.filter((t) => t.branch === branch.id).reduce(
            (sum, t) => sum + t.maxRank,
            0,
          );
          return (
            <section key={branch.id} className="mt-7" aria-label={tf("Ramo {0}", tr(branch.name))}>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <h3 className="text-xl font-black" style={{ color: branch.color }}>
                  {branch.icon} {tr(branch.name)}
                </h3>
                <span
                  className="rounded-full border px-3 py-1 text-xs font-black"
                  style={{ borderColor: `${branch.color}88`, color: branch.color, background: `${branch.color}14` }}
                >
                  {invested}/{branchMax} {" "}{tr("pontos no ramo")}</span>
              </div>
              <p className="mt-0.5 text-sm font-bold text-white/60">{tr(branch.tagline)}</p>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-black/45"
                role="progressbar"
                aria-label={tf("Progresso do ramo {0}", tr(branch.name))}
                aria-valuenow={invested}
                aria-valuemin={0}
                aria-valuemax={branchMax}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${(invested / branchMax) * 100}%`, background: branch.color }}
                />
              </div>

              {[1, 2, 3, 4].map((tier) => {
                const tierTalents = TALENTS.filter((t) => t.branch === branch.id && t.tier === tier);
                const needed = TALENT_TIER_POINTS[tier - 1] ?? 0;
                const locked = invested < needed;
                return (
                  <div key={tier} className="mt-3">
                    <p className="text-[11px] font-black tracking-widest text-white/50 uppercase">
                      {tier === 4
                        ? tr("★ Talento lendário")
                        : tf("Andar {0}", tier)}
                      {locked ? tf(" · 🔒 invista {0} pontos no ramo pra liberar", needed) : ""}
                    </p>
                    <div className={`mt-1.5 grid gap-2 ${tier === 4 ? "grid-cols-1" : "grid-cols-2"}`}>
                      {tierTalents.map((def) => (
                        <TalentCard
                          key={def.id}
                          def={def}
                          color={branch.color}
                          rank={Math.min(def.maxRank, talents[def.id] ?? 0)}
                          locked={locked}
                          needed={needed}
                          essence={essence}
                          buying={buying}
                          onBuy={onBuy}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          );
        })}

        <section className="mt-9 rounded-3xl border border-white/15 bg-black/30 p-4" aria-label={tr("Resetar talentos")}>
          <h3 className="font-black">{tr("↩️ Mudar de ideia?")}</h3>
          <p className="mt-1 text-sm font-bold text-white/65">
            {spent > 0
              ? tf("Resetar devolve as ✨ {0} de essência investidas e zera a árvore, de graça. Testa outra build!", spent)
              : tr("Você ainda não investiu nada. Quando quiser testar outra build, o reset devolve toda a essência, de graça.")}
          </p>
          {confirmReset ? (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={buying}
                onClick={() => {
                  setConfirmReset(false);
                  onReset();
                }}
                className="flex-1 rounded-full bg-[#ff8a5c] px-4 py-3 font-black text-[#3a1503] active:scale-95 disabled:opacity-50"
              >
                {tr("Resetar e recuperar ✨")}{" "}{spent}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-full border border-white/30 px-5 py-3 font-black active:scale-95"
              >
                {tr("Cancelar")}</button>
            </div>
          ) : (
            <button
              type="button"
              disabled={spent === 0 || buying}
              onClick={() => setConfirmReset(true)}
              className="mt-3 w-full rounded-full border-2 border-[#ff8a5c]/70 px-4 py-3 font-black text-[#ffb38a] active:scale-95 disabled:opacity-40"
            >
              {tr("Resetar a árvore (reembolso total)")}</button>
          )}
        </section>
      </div>
    </div>
  );
}

function TalentCard({
  def,
  color,
  rank,
  locked,
  needed,
  essence,
  buying,
  onBuy,
}: {
  def: TalentDef;
  color: string;
  rank: number;
  locked: boolean;
  needed: number;
  essence: number;
  buying: boolean;
  onBuy: (talentId: string) => void;
}) {
  const maxed = rank >= def.maxRank;
  const cost = maxed ? 0 : talentCost(def, rank);
  const afford = essence >= cost;
  const legendary = def.tier === 4;
  return (
    <div
      className={`flex min-w-0 flex-col rounded-[1.4rem] border-2 px-2.5 py-3 sm:px-3 ${legendary ? "rarity-glow rarity-shine" : ""} ${
        locked ? "opacity-55 saturate-50" : ""
      }`}
      style={
        {
          borderColor: rank > 0 || legendary ? color : "rgba(255,255,255,0.16)",
          background:
            rank > 0
              ? `linear-gradient(165deg, ${color}2e, rgba(4,20,28,0.95) 62%)`
              : "rgba(0,0,0,0.3)",
          "--rarity": color,
        } as CSSProperties
      }
    >
      <div className="flex items-center gap-2">
        <span className="text-2xl" aria-hidden="true">{def.icon}</span>
        <span className="min-w-0 leading-tight font-black break-words text-white/95">
          {legendary ? "★ " : ""}{tr(def.name)}
        </span>
      </div>
      <p className="mt-1.5 flex-1 text-[12.5px] leading-snug font-bold break-words text-white/70">
        {def.maxRank > 1 ? tr("Por nível: ") : ""}{tr(def.desc)}
        {rank > 1 && def.maxRank > 1 ? (
          <span style={{ color }}> {" "}{tr("(agora: nível")}{" "}{rank})</span>
        ) : null}
      </p>
      <div className="mt-2 flex items-center gap-1" aria-label={tf("Nível {0} de {1}", rank, def.maxRank)}>
        {Array.from({ length: def.maxRank }, (_, i) => (
          <span
            key={i}
            className="h-2 flex-1 rounded-full"
            style={{ background: i < rank ? color : "rgba(255,255,255,0.16)" }}
          />
        ))}
      </div>
      {maxed ? (
        <p className="mt-2.5 rounded-full bg-black/40 px-3 py-2 text-center text-sm font-black" style={{ color }}>
          {tr("✓ Nível máximo")}</p>
      ) : locked ? (
        <p className="mt-2.5 rounded-full bg-black/40 px-3 py-2 text-center text-sm font-black text-white/55">
          🔒 ✨ {cost} {" "}{tr("· libera com")}{" "}{needed} {" "}{tr("pts no ramo")}</p>
      ) : (
        <button
          type="button"
          disabled={buying}
          aria-label={tf("Comprar {0} nível {1} por {2} de essência{3}", tr(def.name), rank + 1, cost, afford ? "" : tf(", faltam {0}", cost - essence))}
          onClick={() => onBuy(def.id)}
          className={`mt-2.5 min-h-11 w-full rounded-full px-2 py-2 text-[13px] leading-tight font-black break-words transition active:scale-95 disabled:opacity-50 sm:px-3 sm:text-sm ${
            afford ? "text-[#1c0b33]" : "bg-white/12 text-white/55"
          }`}
          style={afford ? { background: color } : undefined}
        >
          {afford ? tf("✨ {0} · subir pro nível {1}", cost, rank + 1) : tf("✨ {0} · faltam {1}", cost, cost - essence)}
        </button>
      )}
    </div>
  );
}
