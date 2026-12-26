// Perfil do jogador: conquistas pessoais, medalhas/troféus e o perfil
// público que abre ao tocar numa pessoa do ranking. Os números vêm do
// servidor (recordes já gravados + dano acumulado por poder); as
// medalhas são calculadas aqui a partir deles, então quem já jogava
// recebe retroativamente tudo que os dados provam.
import { tr, tf, numLocale } from "./i18n";
import {
  ACTIVE_BY_ID,
  DIFFICULTIES,
  MUTATION_BY_ID,
  PASSIVE_BY_ID,
  STRAINS,
  TALENT_BY_ID,
  TOTAL_WAVES,
  formatTime,
} from "./game";
import { AmebaPreview } from "./previews";

export interface PlayerProfile {
  name: string;
  skin: number;
  strain: number;
  accessory: string | null;
  title: string | null;
  cleared: number;
  victories: number;
  runs: number;
  soloRuns: number;
  coopRuns: number;
  dailyRuns: number;
  weeklyRuns: number;
  bossesTotal: number;
  totalKills: number;
  totalSeconds: number;
  bestWave: number;
  bestLevel: number;
  bestByDifficulty: {
    difficulty: number;
    bestWave: number;
    victories: number;
    runs: number;
  }[];
  damageByPower: { powerId: string; damage: number }[];
}

interface Medal {
  id: string;
  icon: string;
  name: string;
  requirement: string;
  current: number;
  target: number;
  color: string;
}

function medalsFor(p: PlayerProfile): Medal[] {
  const totalDamage = p.damageByPower.reduce((acc, d) => acc + d.damage, 0);
  const clearedName = (i: number) =>
    tf("Feche no {0}", tr((DIFFICULTIES[i] ?? DIFFICULTIES[0]!).name));
  return [
    { id: "primeira", icon: "🧫", name: "Primeira absorção", requirement: "Jogue 1 partida", current: p.runs, target: 1, color: "#2ee6a8" },
    { id: "horda10", icon: "🌊", name: "Maré subindo", requirement: "Chegue à horda 10", current: p.bestWave, target: 10, color: "#38c8ff" },
    { id: "horda15", icon: "🌊", name: "Maré alta", requirement: "Chegue à horda 15", current: p.bestWave, target: 15, color: "#38c8ff" },
    { id: "horda20", icon: "🏆", name: "Fim da campanha", requirement: "Chegue à horda 20", current: p.bestWave, target: 20, color: "#ffc24d" },
    { id: "infinito", icon: "♾️", name: "Além do fim", requirement: "Entre no modo infinito (horda 21)", current: p.bestWave, target: 21, color: "#c792ff" },
    { id: "horda30", icon: "🌌", name: "Lenda do infinito", requirement: "Chegue à horda 30", current: p.bestWave, target: 30, color: "#c792ff" },
    { id: "chefao1", icon: "👹", name: "Caçador de chefões", requirement: "Absorva 1 chefão", current: p.bossesTotal, target: 1, color: "#ff8a5c" },
    { id: "chefao10", icon: "👹", name: "Terror dos chefões", requirement: "Absorva 10 chefões no total", current: p.bossesTotal, target: 10, color: "#ff8a5c" },
    { id: "chefao50", icon: "💀", name: "Extinção dos chefões", requirement: "Absorva 50 chefões no total", current: p.bossesTotal, target: 50, color: "#ff4d6d" },
    { id: "dif0", icon: "🥉", name: "Formado no Normal", requirement: clearedName(0), current: p.cleared, target: 1, color: "#2ee6a8" },
    { id: "dif1", icon: "🥈", name: "Formado no Difícil", requirement: clearedName(1), current: p.cleared, target: 2, color: "#ffc24d" },
    { id: "dif2", icon: "🥇", name: "Sobreviveu ao Pesadelo", requirement: clearedName(2), current: p.cleared, target: 3, color: "#ff8a5c" },
    { id: "dif3", icon: "🔥", name: "Atravessou o Inferno", requirement: clearedName(3), current: p.cleared, target: 4, color: "#ff4d6d" },
    { id: "dif4", icon: "☄️", name: "Fim do Apocalipse", requirement: clearedName(4), current: p.cleared, target: 5, color: "#c792ff" },
    { id: "dif5", icon: "🦖", name: "Contra a Extinção", requirement: clearedName(5), current: p.cleared, target: 6, color: "#ff2e88" },
    { id: "dif6", icon: "👑", name: "Fim da Evolução", requirement: clearedName(6), current: p.cleared, target: 7, color: "#e8f4ff" },
    { id: "coop1", icon: "👥", name: "Ninguém evolui sozinho", requirement: "Jogue 1 partida com amigos", current: p.coopRuns, target: 1, color: "#38c8ff" },
    { id: "coop10", icon: "🤝", name: "Dupla inseparável", requirement: "Jogue 10 partidas com amigos", current: p.coopRuns, target: 10, color: "#38c8ff" },
    { id: "diario", icon: "📅", name: "Desafio do dia", requirement: "Jogue 1 desafio diário", current: p.dailyRuns, target: 1, color: "#7ae0ff" },
    { id: "semanal", icon: "📆", name: "Desafio da semana", requirement: "Jogue 1 desafio semanal", current: p.weeklyRuns, target: 1, color: "#7ae0ff" },
    { id: "kills1k", icon: "🦠", name: "Devorador", requirement: "Absorva 1.000 bichos no total", current: p.totalKills, target: 1000, color: "#a8e83c" },
    { id: "kills10k", icon: "🦠", name: "Devorador primordial", requirement: "Absorva 10.000 bichos no total", current: p.totalKills, target: 10000, color: "#a8e83c" },
    { id: "nivel20", icon: "🧬", name: "Evolução completa", requirement: "Chegue ao nível 20 numa partida", current: p.bestLevel, target: 20, color: "#2ee6a8" },
    { id: "dano100k", icon: "⚔️", name: "Arma de destruição", requirement: "Cause 100.000 de dano no total", current: totalDamage, target: 100000, color: "#ffb84d" },
    { id: "dano1m", icon: "💥", name: "Destruição em massa", requirement: "Cause 1.000.000 de dano no total", current: totalDamage, target: 1000000, color: "#ff4d6d" },
    { id: "runs25", icon: "🎮", name: "Veterano da placa", requirement: "Jogue 25 partidas", current: p.runs, target: 25, color: "#ffe9a8" },
    { id: "runs100", icon: "🏅", name: "Lenda da placa", requirement: "Jogue 100 partidas", current: p.runs, target: 100, color: "#ffc24d" },
    { id: "tempo5h", icon: "⏱️", name: "Morador da placa", requirement: "Jogue 5 horas no total", current: Math.floor(p.totalSeconds / 3600), target: 5, color: "#8fc7b8" },
  ];
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString(numLocale());
}

function powerDef(id: string) {
  return (
    MUTATION_BY_ID.get(id) ??
    ACTIVE_BY_ID.get(id) ??
    PASSIVE_BY_ID.get(id) ??
    TALENT_BY_ID.get(id)
  );
}

export function ProfileView({
  profile,
  isMine,
}: {
  profile: PlayerProfile;
  isMine: boolean;
}) {
  const medals = medalsFor(profile);
  const earned = medals.filter((m) => m.current >= m.target);
  const top = profile.damageByPower[0];
  const topDef = top ? powerDef(top.powerId) : undefined;
  const totalDamage = profile.damageByPower.reduce((acc, d) => acc + d.damage, 0);
  const character = STRAINS[profile.strain] ?? STRAINS[0]!;
  const hours = Math.floor(profile.totalSeconds / 3600);
  const minutes = Math.floor((profile.totalSeconds % 3600) / 60);
  const playTime =
    hours > 0 ? tf("{0}h {1}min", hours, minutes) : formatTime(profile.totalSeconds);

  const stats: { icon: string; label: string; value: string }[] = [
    {
      icon: "🌊",
      label: tr("Horda máxima"),
      value:
        profile.bestWave > 0
          ? `${profile.bestWave}${profile.bestWave > TOTAL_WAVES ? " ∞" : ""}`
          : "—",
    },
    { icon: "🎮", label: tr("Partidas jogadas"), value: fmt(profile.runs) },
    { icon: "🏆", label: tr("Vitórias"), value: fmt(profile.victories) },
    { icon: "👹", label: tr("Chefões absorvidos"), value: fmt(profile.bossesTotal) },
    { icon: "🦠", label: tr("Bichos absorvidos"), value: fmt(profile.totalKills) },
    { icon: "🧬", label: tr("Maior nível"), value: profile.bestLevel > 0 ? fmt(profile.bestLevel) : "—" },
    { icon: "👥", label: tr("Partidas com amigos"), value: fmt(profile.coopRuns) },
    { icon: "⏱️", label: tr("Tempo jogado"), value: playTime },
  ];

  return (
    <div>
      {/* Câmara do perfil: ameba equipada + nome + medalhas */}
      <section
        className="lab-hero rounded-3xl border border-white/15 px-4 pb-4 pt-6 text-center"
        aria-label={tf("Perfil de {0}", profile.name)}
      >
        <div className="relative z-[1] flex flex-col items-center">
          <AmebaPreview
            muts={top && MUTATION_BY_ID.has(top.powerId) ? { [top.powerId]: 3 } : {}}
            colorIdx={0}
            size={132}
            accessory={profile.accessory}
            character={profile.strain}
          />
          <p className="mt-1 max-w-full truncate text-2xl font-black text-white">
            {profile.title === "titulo-lenda" ? "👑 " : ""}
            {profile.name}
            {isMine ? <span className="text-[#2ee6a8]"> {tr("(você)")}</span> : null}
          </p>
          <p className="text-sm font-bold text-white/60">
            {profile.title === "titulo-lenda" ? `${tr("Lenda da Placa")} · ` : ""}
            {tr(character.name)} · {tr(character.title)}
          </p>
          <div className="mt-2.5 flex flex-wrap justify-center gap-1.5">
            <span className="rounded-full border border-[#ffc24d]/60 bg-[#ffc24d]/15 px-3 py-1 text-sm font-black text-[#ffc24d]">
              🏅 {earned.length}/{medals.length} {tr("medalhas")}
            </span>
            <span className="rounded-full border border-[#38c8ff]/50 bg-[#38c8ff]/12 px-3 py-1 text-sm font-black text-[#a8e2ff]">
              🌊 {tr("Horda máxima")}: {profile.bestWave > 0 ? profile.bestWave : "—"}
              {profile.bestWave > TOTAL_WAVES ? " ∞" : ""}
            </span>
            {profile.cleared > 0 && (
              <span className="rounded-full border border-[#2ee6a8]/50 bg-[#2ee6a8]/12 px-3 py-1 text-sm font-black text-[#2ee6a8]">
                ☣ {tf("Fechou até o {0}", tr((DIFFICULTIES[Math.min(6, profile.cleared - 1)] ?? DIFFICULTIES[0]!).name))}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Números da vida inteira */}
      <section className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4" aria-label={tr("Conquistas pessoais")}>
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl bg-black/32 px-3 py-2.5 text-center">
            <p className="text-lg font-black tabular-nums text-white">
              {s.icon} {s.value}
            </p>
            <p className="text-[11px] font-bold uppercase tracking-wide text-white/50">{s.label}</p>
          </div>
        ))}
      </section>

      {/* Poder que mais deu dano na vida */}
      <section className="mt-3 rounded-3xl bg-black/32 px-4 py-3.5" aria-label={tr("Poder que mais deu dano")}>
        <h3 className="font-black text-[#ffc24d]">{tr("⚔️ Poder que mais deu dano na vida")}</h3>
        {top ? (
          <>
            <p className="mt-1.5 text-lg font-black" style={{ color: topDef && "color" in topDef ? topDef.color : "#ffc24d" }}>
              {topDef?.icon ?? "🧬"} {tr(topDef?.name) ?? top.powerId}
              <span className="text-white/75"> · {fmt(top.damage)} {tr("de dano")}</span>
            </p>
            <ul className="mt-2 space-y-1.5">
              {profile.damageByPower.slice(0, 5).map((d) => {
                const def = powerDef(d.powerId);
                const share = totalDamage > 0 ? Math.round((d.damage / totalDamage) * 100) : 0;
                const color = def && "color" in def ? def.color : "#c792ff";
                return (
                  <li key={d.powerId}>
                    <span className="flex items-baseline justify-between gap-2 text-sm font-black">
                      <span className="min-w-0 truncate" style={{ color }}>
                        {def?.icon ?? "🧬"} {tr(def?.name) ?? d.powerId}
                      </span>
                      <span className="shrink-0 text-white/75">
                        {fmt(d.damage)} · {share}%
                      </span>
                    </span>
                    <span className="mt-0.5 block h-2 overflow-hidden rounded-full bg-white/12">
                      <span className="block h-full rounded-full" style={{ width: `${share}%`, background: color }} />
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="mt-1.5 text-sm font-bold text-white/60">
            {isMine
              ? tr("Ainda sem dano registrado: termina uma partida que o estrago começa a contar aqui.")
              : tr("Ainda sem dano registrado nas partidas dele.")}
          </p>
        )}
      </section>

      {/* Horda máxima por dificuldade */}
      <section className="mt-3 rounded-3xl bg-black/32 px-4 py-3.5" aria-label={tr("Horda máxima por dificuldade")}>
        <h3 className="font-black text-[#38c8ff]">{tr("☣ Dificuldades")}</h3>
        <ul className="mt-2 space-y-1.5">
          {profile.bestByDifficulty.map((row) => {
            const def = DIFFICULTIES[row.difficulty] ?? DIFFICULTIES[0]!;
            const closed = profile.cleared > row.difficulty;
            return (
              <li key={row.difficulty} className="flex items-center gap-2.5 text-sm">
                <span className="min-w-0 flex-1 font-black leading-tight" style={{ color: def.color }}>
                  ☣ {tr(def.name)}
                  {closed ? <span className="text-[#2ee6a8]"> ✓ {tr("fechada")}</span> : null}
                </span>
                <span className="shrink-0 font-bold text-white/70">
                  {row.runs > 0
                    ? tf("horda {0} · {1} partida(s)", `${row.bestWave}${row.bestWave > TOTAL_WAVES ? " ∞" : ""}`, row.runs)
                    : tr("nunca jogou")}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Medalhas e troféus */}
      <section className="mt-3" aria-label={tr("Medalhas e troféus")}>
        <h3 className="font-black text-[#ffc24d]">
          {tr("🏅 Medalhas e troféus")} · {earned.length}/{medals.length}
        </h3>
        <ul className="mt-2 grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2 lg:grid-cols-3">
          {medals.map((m) => {
            const got = m.current >= m.target;
            const pct = Math.min(100, Math.round((m.current / m.target) * 100));
            return (
              <li
                key={m.id}
                className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${
                  got ? "border bg-black/40" : "bg-black/22 opacity-70"
                }`}
                style={got ? { borderColor: `${m.color}88`, boxShadow: `0 0 16px -6px ${m.color}` } : undefined}
              >
                <span
                  aria-hidden="true"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[22px]"
                  style={{
                    background: got
                      ? `radial-gradient(circle at 35% 30%, #fff8, transparent 45%), linear-gradient(160deg, ${m.color}, ${m.color}55)`
                      : "linear-gradient(160deg, #ffffff22, #ffffff0d)",
                    filter: got ? undefined : "grayscale(1)",
                    boxShadow: got ? `0 4px 14px -4px ${m.color}` : undefined,
                  }}
                >
                  {got ? m.icon : "🔒"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm font-black ${got ? "text-white" : "text-white/65"}`}>
                    {tr(m.name)}
                  </span>
                  <span className="block text-xs font-bold leading-snug text-white/55">
                    {tr(m.requirement)}
                  </span>
                  {!got && m.target > 1 && (
                    <span className="mt-1 block">
                      <span className="block h-1.5 overflow-hidden rounded-full bg-white/12">
                        <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: m.color }} />
                      </span>
                      <span className="mt-0.5 block text-[11px] font-black tabular-nums text-white/50">
                        {fmt(Math.min(m.current, m.target))}/{fmt(m.target)}
                      </span>
                    </span>
                  )}
                  {got && (
                    <span className="block text-[11px] font-black uppercase tracking-wide" style={{ color: m.color }}>
                      ✓ {tr("conquistada")}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
