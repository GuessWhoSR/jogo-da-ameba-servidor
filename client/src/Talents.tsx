import { useState, type CSSProperties } from "react";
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
      aria-label="Árvore de talentos permanentes"
    >
      <div className="mx-auto w-full max-w-md px-3.5 pt-4 pb-12 sm:px-5 sm:pt-6">
        <div className="sticky top-0 z-10 -mx-1 flex items-start justify-between gap-3 bg-[#070b0e]/95 px-1 pt-2 pb-3 backdrop-blur">
          <div className="min-w-0">
            <h2 className="text-2xl font-black tracking-tight break-words sm:text-3xl">
              🌳 Árvore de <span className="text-[#c792ff]">Talentos</span>
            </h2>
            <p className="mt-1 text-sm font-bold text-white/70">
              Upgrades permanentes: valem em toda partida, pra sempre.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar a árvore de talentos"
            className="min-h-11 shrink-0 rounded-full border border-white/30 bg-black/35 px-4 py-2.5 font-black active:scale-95"
          >
            ✕ Fechar
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#c792ff]/60 bg-[#c792ff]/15 px-4 py-1.5 font-black text-[#e3ccff]">
            ✨ {essence} de essência
          </span>
          <span className="rounded-full border border-white/20 bg-black/30 px-3.5 py-1.5 text-sm font-black text-white/85">
            🌳 {points}/{maxPoints} pontos investidos
          </span>
          <span className="rounded-full border border-[#ffc24d]/50 bg-[#ffc24d]/10 px-3.5 py-1.5 text-sm font-black text-[#ffe9a8]">
            🏆 Árvore inteira: ✨ {treeTotal.toLocaleString("pt-BR")}
          </span>
        </div>

        <div className="mt-4 rounded-3xl border border-[#c792ff]/40 bg-black/30 p-4 text-[14px] leading-snug text-[#d8c8f5]">
          <p>
            <strong className="text-[#e3ccff]">Como ganha essência ✨:</strong> no fim de
            cada partida — hordas vencidas, inimigos absorvidos, chefões e vitória
            contam, e <strong>dificuldade maior multiplica</strong> (o Fim da Evolução rende
            mais de 6× o Normal — farmar no Normal rende pouco de propósito). O Modo Aberto também rende um pouquinho.
          </p>
          <p className="mt-2">
            As dificuldades acima do Normal foram feitas contando com esses talentos:
            sem investir, as hordas finais pesam. Invista nos ramos que combinam com
            seu jeito de jogar — pontos num ramo liberam os andares de cima dele, e
            cada ramo fecha com um <strong className="text-[#ffc24d]">talento lendário ★</strong>.
          </p>
        </div>

        <div className="mt-3 rounded-3xl border border-[#ffc24d]/45 bg-[#ffc24d]/8 p-4 text-[14px] leading-snug text-[#f5e3b8]">
          <p>
            <strong className="text-[#ffe9a8]">📈 Árvore revalorizada:</strong> a base de
            cada ramo continua barata (✨ 12), mas os andares de cima ficaram bem mais
            caros — andar 2 a partir de ✨ 34, andar 3 a partir de ✨ 90 e o{" "}
            <strong className="text-[#ffc24d]">lendário ★ por ✨ 648</strong> (antes era
            ✨ 180). Fechar a árvore inteira custa ✨ {treeTotal.toLocaleString("pt-BR")}.
            Talento já comprado continua seu, e o reset devolve pelo custo novo.
          </p>
          <p className="mt-2 font-black text-[#ffe9a8]">
            ✨ Essência de uma run cheia com vitória, por dificuldade:
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {DIFFICULTIES.map((d, i) => (
              <span
                key={d.name}
                className="rounded-full border px-2.5 py-1 text-xs font-black"
                style={{ borderColor: `${d.color}88`, color: d.color, background: "rgba(0,0,0,0.35)" }}
              >
                {d.name}: ~✨{" "}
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
            Valor de referência (20 hordas, 4 chefões, vitória) — absorver mais e usar
            desafios que pagam essência aumenta o total.
          </p>
        </div>

        {msg && (
          <p role="status" className="mt-3 rounded-2xl bg-black/40 px-4 py-2.5 text-center font-bold text-[#ffe9a8]">
            {msg}
          </p>
        )}

        {TALENT_BRANCHES.map((branch) => {
          const invested = branchPoints(talents, branch.id);
          const branchMax = TALENTS.filter((t) => t.branch === branch.id).reduce(
            (sum, t) => sum + t.maxRank,
            0,
          );
          return (
            <section key={branch.id} className="mt-7" aria-label={`Ramo ${branch.name}`}>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <h3 className="text-xl font-black" style={{ color: branch.color }}>
                  {branch.icon} {branch.name}
                </h3>
                <span
                  className="rounded-full border px-3 py-1 text-xs font-black"
                  style={{ borderColor: `${branch.color}88`, color: branch.color, background: `${branch.color}14` }}
                >
                  {invested}/{branchMax} pontos no ramo
                </span>
              </div>
              <p className="mt-0.5 text-sm font-bold text-white/60">{branch.tagline}</p>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-black/45"
                role="progressbar"
                aria-label={`Progresso do ramo ${branch.name}`}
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
                        ? "★ Talento lendário"
                        : `Andar ${tier}`}
                      {locked ? ` · 🔒 invista ${needed} pontos no ramo pra liberar` : ""}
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

        <section className="mt-9 rounded-3xl border border-white/15 bg-black/30 p-4" aria-label="Resetar talentos">
          <h3 className="font-black">↩️ Mudar de ideia?</h3>
          <p className="mt-1 text-sm font-bold text-white/65">
            {spent > 0
              ? `Resetar devolve as ✨ ${spent} de essência investidas e zera a árvore, de graça. Testa outra build!`
              : "Você ainda não investiu nada. Quando quiser testar outra build, o reset devolve toda a essência, de graça."}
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
                Resetar e recuperar ✨ {spent}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-full border border-white/30 px-5 py-3 font-black active:scale-95"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={spent === 0 || buying}
              onClick={() => setConfirmReset(true)}
              className="mt-3 w-full rounded-full border-2 border-[#ff8a5c]/70 px-4 py-3 font-black text-[#ffb38a] active:scale-95 disabled:opacity-40"
            >
              Resetar a árvore (reembolso total)
            </button>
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
          {legendary ? "★ " : ""}{def.name}
        </span>
      </div>
      <p className="mt-1.5 flex-1 text-[12.5px] leading-snug font-bold break-words text-white/70">
        {def.maxRank > 1 ? "Por nível: " : ""}{def.desc}
        {rank > 1 && def.maxRank > 1 ? (
          <span style={{ color }}> (agora: nível {rank})</span>
        ) : null}
      </p>
      <div className="mt-2 flex items-center gap-1" aria-label={`Nível ${rank} de ${def.maxRank}`}>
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
          ✓ Nível máximo
        </p>
      ) : locked ? (
        <p className="mt-2.5 rounded-full bg-black/40 px-3 py-2 text-center text-sm font-black text-white/55">
          🔒 ✨ {cost} · libera com {needed} pts no ramo
        </p>
      ) : (
        <button
          type="button"
          disabled={buying}
          aria-label={`Comprar ${def.name} nível ${rank + 1} por ${cost} de essência${afford ? "" : `, faltam ${cost - essence}`}`}
          onClick={() => onBuy(def.id)}
          className={`mt-2.5 min-h-11 w-full rounded-full px-2 py-2 text-[13px] leading-tight font-black break-words transition active:scale-95 disabled:opacity-50 sm:px-3 sm:text-sm ${
            afford ? "text-[#1c0b33]" : "bg-white/12 text-white/55"
          }`}
          style={afford ? { background: color } : undefined}
        >
          {afford ? `✨ ${cost} · subir pro nível ${rank + 1}` : `✨ ${cost} · faltam ${cost - essence}`}
        </button>
      )}
    </div>
  );
}
