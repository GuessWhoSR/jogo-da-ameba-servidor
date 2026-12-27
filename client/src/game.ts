// Jogo da Ameba — simulation core. Pure state + step function so the host
// phone can simulate both players and ship snapshots to the guest.
//
// ===== COMO ADICIONAR CONTEÚDO NOVO (sistema fácil de expandir) =====
// Poder novo: 1 registro em MUTATIONS (ou ACTIVES) abaixo + o efeito em
//   applyMutation/useActive + ícone em artes/poderes/<id>.webp e rodar
//   artes/montar-atlas.py. Nome/descrição EN em client/src/i18n.ts.
// Passiva da lojinha: 1 registro em SHOP_PASSIVES + efeito onde ela age
//   + ícone igual ao poder. A lojinha e o compêndio leem o catálogo.
// Acessório novo: 1 registro em ACCESSORIES (slot cabeca/rosto/costas,
//   sempre NO FIM da lista pra não quebrar código de sincronização) +
//   preço/encaixe espelhados em server/src/actions.ts + arte em
//   artes/acessorios/<id>.webp + montar-atlas.py. Encaixe fino opcional
//   em ACCESSORY_FIT (render.ts). Loja/prévia leem o catálogo.
// Personagem novo: 1 registro em STRAINS + sprites base/ataque/dano em
//   artes/personagens/ + registro em CHARACTER_SPRITES (sprites.ts).
// Bicho novo: EnemyKind + registro em ENEMY_KINDS (nome biológico +
//   apelido) + comportamento no step + sprite em artes/bichos/ +
//   ENEMY_SPRITES (sprites.ts). Chefão novo: registro em BOSSES +
//   sprite em artes/chefoes/ + BOSS_SPRITES; fases 50%/25% e fúria já
//   animam sozinhas. Arte de tudo mora em artes/ (ver artes/README.md).

export const ARENA_R = 1280;

// Aleatoriedade da simulação. Normalmente é a do sistema; no desafio
// diário a partida nasce com uma seed derivada da data, então todo
// mundo enfrenta a mesma placa, os mesmos eventos e as mesmas ofertas
// (o que muda é como cada um joga). Só a simulação usa rand(): efeitos
// visuais continuam livres.
let rngState: number | null = null;
export function rand(): number {
  if (rngState === null) return Math.random();
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function seedForDay(day: string): number {
  let h = 2166136261;
  for (let i = 0; i < day.length; i++) {
    h ^= day.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Raridade dos poderes: aparece nas cartas de evolução, na lojinha de
// passivas e no compêndio — e pesa no sorteio (mítico é raro de verdade).
export type PowerRarity = "comum" | "raro" | "epico" | "lendario" | "mitico";

export interface PowerRarityDef {
  id: PowerRarity;
  name: string;
  color: string;
  stars: number;
  // Peso relativo no sorteio de poderes novos.
  rollWeight: number;
  blurb: string;
}

export const POWER_RARITIES: PowerRarityDef[] = [
  { id: "comum", name: "Comum", color: "#9fd8c8", stars: 1, rollWeight: 1.3, blurb: "Aparece direto e sustenta qualquer build." },
  { id: "raro", name: "Raro", color: "#38c8ff", stars: 2, rollWeight: 1, blurb: "Um degrau acima: dano e utilidade sólidos." },
  { id: "epico", name: "Épico", color: "#c792ff", stars: 3, rollWeight: 0.72, blurb: "Poder que muda o jeito de jogar a partida." },
  { id: "lendario", name: "Lendário", color: "#ffc24d", stars: 4, rollWeight: 0.54, blurb: "Raro de aparecer e capaz de carregar a run." },
  { id: "mitico", name: "Mítico", color: "#ff4dd8", stars: 5, rollWeight: 0.4, blurb: "O topo da placa: se aparecer, pega sem pensar." },
];

export function powerRarityDef(rarity: PowerRarity): PowerRarityDef {
  return POWER_RARITIES.find((r) => r.id === rarity) ?? POWER_RARITIES[0]!;
}

export interface MutationDef {
  id: string;
  rarity: PowerRarity;
  name: string;
  icon: string;
  tagline: string;
  desc: (lvl: number) => string;
  color: string;
  max: number;
}

export const MUTATIONS: MutationDef[] = [
  {
    id: "garra",
    rarity: "raro",
    name: "Pseudópode com Garra",
    icon: "🐾",
    tagline: "Um braço de verdade, enfim",
    desc: (l) => `Golpeia o inimigo mais perto: ${15 + l * 8} de dano em arco.`,
    color: "#ffb84d",
    max: 5,
  },
  {
    id: "flagelo",
    rarity: "comum",
    name: "Flagelo Propulsor",
    icon: "🌊",
    tagline: "Uma cauda que empurra",
    desc: (l) => `+${l * 8}% de velocidade e impulso recarrega ${l * 10}% mais rápido.`,
    color: "#38c8ff",
    max: 5,
  },
  {
    id: "espinhos",
    rarity: "comum",
    name: "Espinhos de Sílica",
    icon: "🌵",
    tagline: "Quem encosta, se fura",
    desc: (l) => `Inimigos que te tocam levam ${14 + l * 12} de dano e são empurrados.`,
    color: "#e8f4ff",
    max: 5,
  },
  {
    id: "olho",
    rarity: "raro",
    name: "Olho Primitivo",
    icon: "👁️",
    tagline: "Enxergar o ponto fraco",
    desc: (l) => `+${l * 7}% de chance de crítico (dano dobrado) e +${l * 10}% de alcance.`,
    color: "#c792ff",
    max: 5,
  },
  {
    id: "carapaca",
    rarity: "comum",
    name: "Carapaça de Calcário",
    icon: "🐚",
    tagline: "Uma armadura mineral",
    desc: (l) => `Bloqueia ${l * 2} de cada golpe e +${l * 18} de vida máxima.`,
    color: "#9fb7a8",
    max: 5,
  },
  {
    id: "veneno",
    rarity: "raro",
    name: "Glândula de Toxina",
    icon: "☠️",
    tagline: "Veneno em cada toque",
    desc: (l) => `Seus ataques envenenam: ${6 + l * 5} de dano por segundo por 3,5s.`,
    color: "#7ee83c",
    max: 5,
  },
  {
    id: "acido",
    rarity: "raro",
    name: "Vacúolo Ácido",
    icon: "🧪",
    tagline: "Cospe ácido nos inimigos",
    desc: (l) => `Cospe uma bolha ácida de ${12 + l * 8} de dano a cada ${Math.max(0.55, 1.15 - l * 0.12).toFixed(2)}s.`,
    color: "#d8e83c",
    max: 5,
  },
  {
    id: "eletrico",
    rarity: "epico",
    name: "Cílios Elétricos",
    icon: "⚡",
    tagline: "Pelos que dão choque",
    desc: (l) => `Um raio salta entre ${2 + l} inimigos causando ${9 + l * 6} de dano.`,
    color: "#ffe14d",
    max: 5,
  },
  {
    id: "nucleo",
    rarity: "comum",
    name: "Núcleo Magnético",
    icon: "🧲",
    tagline: "Atrai nutrientes de longe",
    desc: (l) => `Atrai DNA de ${l * 45}% mais longe e ganha +${l * 10}% de DNA.`,
    color: "#ff8ad8",
    max: 5,
  },
  {
    id: "foto",
    rarity: "raro",
    name: "Cloroplastos",
    icon: "☀️",
    tagline: "Fotossíntese que cura",
    desc: (l) => `Regenera ${(l * 0.62).toFixed(1).replace(".", ",")} de vida por segundo; parte disso cura seu parceiro perto.`,
    color: "#3ce88a",
    max: 5,
  },
  {
    id: "divisao",
    rarity: "lendario",
    name: "Fissão",
    icon: "🦠",
    tagline: "Você, em miniatura",
    desc: (l) => `${l} mini-ameba${l > 1 ? "s" : ""} orbitando e mordendo quem chega perto.`,
    color: "#2ee6a8",
    max: 4,
  },
  {
    id: "boca",
    rarity: "epico",
    name: "Boca Voraz",
    icon: "👄",
    tagline: "Absorve e se fortalece",
    desc: (l) => `Encostar absorve ${15 + l * 8} de dano/s e devolve um pouco de vida a você (com teto por segundo).`,
    color: "#ff6b6b",
    max: 5,
  },
  {
    id: "membrana",
    rarity: "comum",
    name: "Membrana Elástica",
    icon: "🎈",
    tagline: "Maior, mais difícil de derrubar",
    desc: (l) => `+${l * 22} de vida máxima, corpo maior e empurrões te afetam menos.`,
    color: "#6be8d8",
    max: 5,
  },
  {
    id: "chifre",
    rarity: "raro",
    name: "Chifre de Rinoceronte",
    icon: "🦏",
    tagline: "Impulso vira investida",
    desc: (l) => `Durante o impulso, atravessar inimigos causa ${55 + l * 35} de dano/s e empurra forte.`,
    color: "#f2e3c6",
    max: 5,
  },
  {
    id: "cauda",
    rarity: "epico",
    name: "Cauda de Escorpião",
    icon: "🦂",
    tagline: "Um ferrão que ataca sozinho",
    desc: (l) => `A cada ${Math.max(1.1, 2.4 - l * 0.26).toFixed(1)}s, ferroa o inimigo mais perto: ${20 + l * 13} de dano e veneno.`,
    color: "#ff9a3c",
    max: 5,
  },
  {
    id: "tentaculos",
    rarity: "mitico",
    name: "Tentáculos de Polvo",
    icon: "🐙",
    tagline: "Quem chega perto, fica preso",
    desc: (l) => `Inimigos ao redor ficam ${34 + l * 8}% mais lentos e levam ${15 + l * 10} de dano/s dos tentáculos.`,
    color: "#ff7ac2",
    max: 5,
  },
  {
    id: "asas",
    rarity: "epico",
    name: "Asas de Libélula",
    icon: "🪽",
    tagline: "Rápido demais pra acertar",
    desc: (l) => `+${l * 6}% de velocidade e ${l * 6}% de chance de desviar de qualquer golpe.`,
    color: "#a8e2ff",
    max: 5,
  },
  {
    id: "presas",
    rarity: "lendario",
    name: "Presas Vampíricas",
    icon: "🦷",
    tagline: "Bebe a vida de quem absorve",
    desc: (l) => `Cada inimigo absorvido cura ${(0.45 + l * 0.45).toFixed(1).replace(".", ",")} de vida; críticos curam ${(0.8 + l * 0.8).toFixed(1).replace(".", ",")}. O roubo de vida tem um teto baixo por segundo.`,
    color: "#ff4d6d",
    max: 5,
  },
  {
    id: "camaleao",
    rarity: "epico",
    name: "Pele de Camaleão",
    icon: "🦎",
    tagline: "Some na frente de todo mundo",
    desc: (l) => `De tempos em tempos você fica invisível por ${(0.9 + l * 0.3).toFixed(1)}s: inimigos te perdem de vista e seus críticos aumentam.`,
    color: "#b8e83c",
    max: 5,
  },
  {
    id: "patas",
    rarity: "comum",
    name: "Patinhas de Tardígrado",
    icon: "👣",
    tagline: "Oito perninhas, zero tombo",
    desc: (l) => `+${l * 6}% de velocidade, arranque mais rápido e empurrões quase não te movem.`,
    color: "#d8b48a",
    max: 5,
  },
  {
    id: "orbita",
    rarity: "epico",
    name: "Amebinhas Orbitais",
    icon: "🪐",
    tagline: "Satélites vivos girando ao seu redor",
    desc: (l) => `${1 + l} amebinhas girando rápido ao seu redor: ${11 + l * 5} de dano/s e empurram quem encosta.`,
    color: "#6be8ff",
    max: 4,
  },
  {
    id: "braco",
    rarity: "epico",
    name: "Braço Musculoso",
    icon: "🦾",
    tagline: "Um soco de verdade, enfim",
    desc: (l) =>
      l === 1
        ? `Um braço soca o inimigo mais perto: ${24 + l * 12} de dano e empurrão forte.`
        : `${l >= 2 ? "Dois braços" : "Um braço"} socando: ${24 + l * 12} de dano por soco e empurrão forte${l >= 5 ? ", com raios nos punhos" : ""}.`,
    color: "#ff9a5c",
    max: 5,
  },
  {
    id: "fogo",
    rarity: "epico",
    name: "Mitocôndria Flamejante",
    icon: "🔥",
    tagline: "Você virou uma fogueira viva",
    desc: (l) => `Aura de fogo: ${7 + l * 5} de dano/s ao redor e incendeia (${4 + l * 3}/s por 2,5s).`,
    color: "#ff7a3c",
    max: 5,
  },
  {
    id: "gelo",
    rarity: "epico",
    name: "Cristais de Gelo",
    icon: "❄️",
    tagline: "Congela a placa inteira",
    desc: (l) => `Pulso de gelo a cada ${Math.max(2, 4 - l * 0.4).toFixed(1)}s: ${12 + l * 8} de dano, congela e deixa todo mundo lento.`,
    color: "#a8e8ff",
    max: 5,
  },
  {
    id: "vento",
    rarity: "raro",
    name: "Redemoinho",
    icon: "🌪️",
    tagline: "Ninguém fica perto de você",
    desc: (l) => `Rajada de vento a cada ${Math.max(2, 4.2 - l * 0.45).toFixed(1)}s: joga os inimigos longe com ${20 + l * 14} de dano.`,
    color: "#c8f4e8",
    max: 5,
  },
  {
    id: "laser",
    rarity: "lendario",
    name: "Olho Laser",
    icon: "🔆",
    tagline: "Um raio que derrete quem olhar",
    desc: (l) => `Um feixe contínuo derrete o inimigo mais perto: ${18 + l * 11} de dano/s.`,
    color: "#ff4d6d",
    max: 5,
  },
  {
    id: "bumerangue",
    rarity: "raro",
    name: "Espinho Bumerangue",
    icon: "🪃",
    tagline: "Vai, fura todo mundo e volta",
    desc: (l) => `Arremessa um espinho que atravessa inimigos na ida e na volta: ${20 + l * 12} de dano.`,
    color: "#f2d38a",
    max: 5,
  },
  {
    id: "mina",
    rarity: "epico",
    name: "Ovos Explosivos",
    icon: "🥚",
    tagline: "Você bota ovos. Eles explodem.",
    desc: (l) => `Deixa um ovo-bomba no chão a cada ${Math.max(1.8, 3.8 - l * 0.5).toFixed(1)}s: explode com ${44 + l * 28} de dano em área.`,
    color: "#ffb3d1",
    max: 4,
  },
  {
    id: "chuva",
    rarity: "lendario",
    name: "Chuva de Meteoros",
    icon: "☄️",
    tagline: "O céu da placa está caindo",
    desc: (l) => `A cada ${Math.max(3.2, 5.4 - l * 0.45).toFixed(1)}s, ${2 + l} meteoros caem nos inimigos: ${25 + l * 13} de dano em área.`,
    color: "#ff8a5c",
    max: 5,
  },
  {
    id: "bolha",
    rarity: "comum",
    name: "Bolhas Explosivas",
    icon: "🫧",
    tagline: "Bolhas que perseguem e estouram",
    desc: (l) => `Solta bolhas teleguiadas que estouram nos inimigos: ${15 + l * 8} de dano em área.`,
    color: "#8ad8ff",
    max: 5,
  },
  {
    id: "lingua",
    rarity: "raro",
    name: "Língua de Camaleão",
    icon: "👅",
    tagline: "Puxa a comida pra perto",
    desc: (l) => `A língua agarra o inimigo mais perto e puxa pra você: ${26 + l * 14} de dano e ele fica bem lento.`,
    color: "#ff7ac2",
    max: 5,
  },
  {
    id: "nuvem",
    rarity: "lendario",
    name: "Nuvem de Tempestade",
    icon: "🌩️",
    tagline: "Uma nuvenzinha brava te seguindo",
    desc: (l) => `Uma nuvem te segue e fulmina inimigos com raios de ${38 + l * 19} de dano que atordoam.`,
    color: "#ffe14d",
    max: 5,
  },
  {
    id: "flor",
    rarity: "raro",
    name: "Flor da Vida",
    icon: "🌸",
    tagline: "Borboletas trabalhando pra você",
    desc: (l) => `Borboletas trazem DNA de ${l * 28}% mais longe e a flor regenera ${(l * 0.42).toFixed(1).replace(".", ",")} de vida/s.`,
    color: "#ff8ad8",
    max: 5,
  },
  {
    id: "espelho",
    rarity: "epico",
    name: "Membrana Espelho",
    icon: "🪞",
    tagline: "Bateu, levou de volta",
    desc: (l) => `Devolve ${30 + l * 28}% de todo dano que você recebe para quem te atacou, com empurrão.`,
    color: "#d8f4ff",
    max: 5,
  },
  {
    id: "casca",
    rarity: "raro",
    name: "Casca Explosiva",
    icon: "💣",
    tagline: "Encostou, explodiu",
    desc: (l) => `Quando te acertam, sua casca explode: ${18 + l * 13} de dano e empurrão em tudo ao redor.`,
    color: "#e8c88a",
    max: 5,
  },
  {
    id: "adrenalina",
    rarity: "raro",
    name: "Adrenalina Primordial",
    icon: "❤️‍🔥",
    tagline: "Machucado, você vira um monstro",
    desc: (l) => `Com menos de 55% de vida: +${l * 7}% de velocidade, +${l * 9}% de dano e impulso recarrega mais rápido.`,
    color: "#ff5c5c",
    max: 5,
  },
  {
    id: "gigante",
    rarity: "epico",
    name: "Gigantismo",
    icon: "🐘",
    tagline: "Crescer até virar o chefão",
    desc: (l) => `Corpo bem maior, +${l * 26} de vida máxima e absorver encostando causa +${l * 5} de dano/s.`,
    color: "#8affc8",
    max: 5,
  },
  {
    id: "sorte",
    rarity: "mitico",
    name: "Núcleo da Sorte",
    icon: "🎲",
    tagline: "A placa conspira a seu favor",
    desc: (l) => `Críticos causam ×${(2 + l * 0.35).toFixed(2)} de dano, +${l * 5}% de moedas e DNA às vezes vem em dobro.`,
    color: "#ffc24d",
    max: 5,
  },
];

// ---- active abilities: unlocked and leveled through the same DNA choices,
// fired from their own buttons (dash is the one you are born with) ----

export interface ActiveDef {
  id: string;
  rarity: PowerRarity;
  name: string;
  tagline: string;
  desc: (lvl: number) => string;
  color: string;
  max: number;
  icon: string;
  cooldown: (lvl: number) => number;
}

export const ACTIVES: ActiveDef[] = [
  {
    id: "cura",
    rarity: "raro",
    name: "Cura Celular",
    tagline: "Fecha as feridas na hora",
    desc: (l) => `Recupera ${13 + l * 5}% da vida máxima na hora.`,
    color: "#3ce88a",
    max: 4,
    icon: "💚",
    cooldown: (l) => Math.max(15, 26 - l * 2.5),
  },
  {
    id: "gosma",
    rarity: "raro",
    name: "Gosma Venenosa",
    tagline: "Deixa uma poça de veneno no chão",
    desc: (l) => `Deixa uma poça por ${4.5 + l * 0.8}s: quem pisar leva ${10 + l * 7} de dano/s e fica lento.`,
    color: "#7ee83c",
    max: 4,
    icon: "🟢",
    cooldown: (l) => Math.max(4.5, 9.5 - l * 1.1),
  },
  {
    id: "onda",
    rarity: "epico",
    name: "Rugido Sônico",
    tagline: "Uma onda que joga todo mundo longe",
    desc: (l) => `Onda ao redor: ${22 + l * 15} de dano, empurrão forte e atordoa por ${(0.4 + l * 0.22).toFixed(1)}s.`,
    color: "#38c8ff",
    max: 4,
    icon: "🔊",
    cooldown: (l) => Math.max(6, 12.5 - l * 1.4),
  },
  {
    id: "escudo",
    rarity: "raro",
    name: "Bolha Protetora",
    tagline: "Uma bolha que aguenta o tranco",
    desc: (l) => `Bolha por ${3.5 + l * 0.7}s que absorve ${28 + l * 24} de dano.`,
    color: "#c792ff",
    max: 4,
    icon: "🫧",
    cooldown: (l) => Math.max(9, 18 - l * 2),
  },
  {
    id: "explosao",
    rarity: "epico",
    name: "Explosão Celular",
    tagline: "Você vira uma bomba viva",
    desc: (l) => `Explode ao seu redor: ${52 + l * 38} de dano e joga todo mundo longe.`,
    color: "#ff7a3c",
    max: 4,
    icon: "💥",
    cooldown: (l) => Math.max(7, 13 - l * 1.4),
  },
  {
    id: "salto",
    rarity: "raro",
    name: "Salto Quântico",
    tagline: "Some aqui, aparece ali",
    desc: (l) => `Teletransporta pra frente atravessando inimigos com ${22 + l * 12} de dano, sem poder ser acertado.`,
    color: "#a86bff",
    max: 4,
    icon: "🌀",
    cooldown: (l) => Math.max(5, 10 - l * 1.1),
  },
  {
    id: "furia",
    rarity: "lendario",
    name: "Fúria Primordial",
    tagline: "O modo monstro da ameba",
    desc: (l) => `Por ${(3.6 + l * 0.7).toFixed(1)}s: +${36 + l * 11}% de dano e +30% de velocidade.`,
    color: "#ff4d4d",
    max: 4,
    icon: "🔥",
    cooldown: (l) => Math.max(13, 20 - l * 1.6),
  },
  {
    id: "vortice",
    rarity: "epico",
    name: "Vórtice",
    tagline: "Um buraco que suga todo mundo",
    desc: (l) => `Suga os inimigos ao redor pra perto de você com ${26 + l * 17} de dano e atordoamento longo.`,
    color: "#38c8ff",
    max: 4,
    icon: "🌪️",
    cooldown: (l) => Math.max(8, 14 - l * 1.4),
  },
  {
    id: "zero",
    rarity: "mitico",
    name: "Zero Absoluto",
    tagline: "Congela tudo, sem exceção",
    desc: (l) => `Congela todos os inimigos ao redor por ${(1 + l * 0.28).toFixed(1)}s com ${15 + l * 12} de dano.`,
    color: "#a8e8ff",
    max: 4,
    icon: "❄️",
    cooldown: (l) => Math.max(10, 17 - l * 1.6),
  },
  {
    id: "enxame",
    rarity: "lendario",
    name: "Chamada do Enxame",
    tagline: "Suas filhas vieram ajudar",
    desc: (l) => `Chama ${3 + l} amebinhas guerreiras por ${(8 + l * 1.2).toFixed(0)}s que perseguem e mordem os inimigos.`,
    color: "#2ee6a8",
    max: 4,
    icon: "🐜",
    cooldown: (l) => Math.max(13, 21 - l * 1.8),
  },
];

export const ACTIVE_BY_ID = new Map(ACTIVES.map((a) => [a.id, a]));

// ---- passives: stat boosts bought in the between-wave shop ----
// Level-ups are only for powers (things that grow on your body and hit
// stuff). Plain attributes live here instead: coins collected during a
// wave buy passives in the little shop that opens when the wave falls.
// Coins left unspent still land in the accessory wallet after the run,
// so every purchase is also a choice against saving for a hat.
export interface PassiveDef {
  id: string;
  rarity: PowerRarity;
  name: string;
  icon: string;
  desc: string;
  basePrice: number;
  max: number;
  color: string;
}

export const PASSIVES: PassiveDef[] = [
  { id: "vitalidade", rarity: "comum", name: "Vitalidade", icon: "❤️", desc: "+20 de vida máxima (e cura 20)", basePrice: 70, max: 5, color: "#ff5c7a" },
  { id: "forca", rarity: "epico", name: "Força Bruta", icon: "💪", desc: "+9% de dano em tudo", basePrice: 125, max: 5, color: "#ff8a5c" },
  { id: "velocidade", rarity: "comum", name: "Nado Rápido", icon: "👟", desc: "+6% de velocidade", basePrice: 70, max: 5, color: "#38c8ff" },
  { id: "armadura", rarity: "raro", name: "Casca Grossa", icon: "🛡️", desc: "+2 de armadura", basePrice: 90, max: 5, color: "#d8b48a" },
  { id: "regeneracao", rarity: "epico", name: "Regeneração", icon: "🌿", desc: "+0,4 de vida por segundo", basePrice: 120, max: 4, color: "#3ce88a" },
  { id: "ima", rarity: "comum", name: "Ímã de DNA", icon: "🧲", desc: "+28% de alcance do ímã", basePrice: 60, max: 5, color: "#ffc24d" },
  { id: "critico", rarity: "epico", name: "Olho Clínico", icon: "🎯", desc: "+6% de chance de crítico", basePrice: 100, max: 5, color: "#ffe14d" },
  { id: "impulso", rarity: "raro", name: "Impulso Ágil", icon: "💨", desc: "Impulso recarrega 12% mais rápido", basePrice: 70, max: 5, color: "#a8e2ff" },
  { id: "aprendizado", rarity: "epico", name: "DNA Esperto", icon: "🧬", desc: "+10% de DNA absorvido", basePrice: 120, max: 5, color: "#c792ff" },
  { id: "ganancia", rarity: "raro", name: "Ganância", icon: "🪙", desc: "+8% de moedas dos inimigos", basePrice: 90, max: 5, color: "#ffc24d" },
  { id: "alcance", rarity: "raro", name: "Tentáculos Longos", icon: "🔭", desc: "+10% de alcance dos poderes", basePrice: 90, max: 5, color: "#8ad8ff" },
  { id: "esquiva", rarity: "lendario", name: "Corpo Escorregadio", icon: "🍃", desc: "+5% de chance de esquiva", basePrice: 120, max: 5, color: "#9fe870" },
  // ---- expansão do catálogo: 31 passivas no total. A lojinha sorteia
  // 3 por jogador a cada horda (peso pela raridade) e dá pra roletar.
  { id: "pele-elastica", rarity: "comum", name: "Pele Elástica", icon: "🫧", desc: "+12% de resistência a empurrão e +3% de velocidade", basePrice: 60, max: 5, color: "#a8e2ff" },
  { id: "cilios", rarity: "comum", name: "Cílios Acelerados", icon: "🌀", desc: "+4% de velocidade e impulso 6% mais rápido", basePrice: 65, max: 5, color: "#7ae0ff" },
  { id: "faro", rarity: "comum", name: "Faro de Nutrientes", icon: "👃", desc: "+18% de ímã e +4% de DNA absorvido", basePrice: 65, max: 5, color: "#ffb84d" },
  { id: "digestao", rarity: "raro", name: "Digestão Eficiente", icon: "🍽️", desc: "+0,22 de vida/s e gotas de cura curam +8%", basePrice: 95, max: 5, color: "#3ce88a" },
  { id: "nascente-vital", rarity: "raro", name: "Nascente Vital", icon: "💧", desc: "+1,1% de chance de cair gota de cura dos inimigos que você absorve", basePrice: 85, max: 5, color: "#3ce88a" },
  { id: "membrana-densa", rarity: "comum", name: "Membrana Densa", icon: "🧱", desc: "+1 de armadura e +8 de vida máxima", basePrice: 75, max: 5, color: "#d8b48a" },
  { id: "sensores", rarity: "comum", name: "Sensores de Ponto Fraco", icon: "🔍", desc: "+3% de chance de crítico", basePrice: 70, max: 5, color: "#ffe14d" },
  { id: "bolsa", rarity: "comum", name: "Bolsa de Moedas", icon: "👛", desc: "+5% de moedas dos inimigos e +10 de vida máxima", basePrice: 60, max: 5, color: "#ffc24d" },
  { id: "sangue-acido", rarity: "raro", name: "Sangue Ácido", icon: "🧪", desc: "Devolve 14% do dano recebido a quem te bateu", basePrice: 95, max: 5, color: "#a8e83c" },
  { id: "coracao-duplo", rarity: "epico", name: "Coração Duplo", icon: "💗", desc: "+30 de vida máxima e +0,18 de vida por segundo", basePrice: 130, max: 5, color: "#ff5c7a" },
  { id: "reflexos", rarity: "raro", name: "Reflexos Felinos", icon: "🐾", desc: "+3% de esquiva e +4% de velocidade", basePrice: 95, max: 5, color: "#9fe870" },
  { id: "instinto", rarity: "raro", name: "Instinto Assassino", icon: "🗡️", desc: "Críticos causam +30% de dano", basePrice: 95, max: 5, color: "#ff8a5c" },
  { id: "vampirismo", rarity: "lendario", name: "Vampirismo Menor", icon: "🩸", desc: "Cura 0,16% de todo o dano que você causa (com teto baixo por segundo)", basePrice: 210, max: 2, color: "#ff4d6d" },
  { id: "cacador-chefoes", rarity: "epico", name: "Caçador de Chefões", icon: "👑", desc: "+15% de dano em chefões", basePrice: 130, max: 5, color: "#ffc24d" },
  { id: "sobrecarga", rarity: "epico", name: "Sobrecarga Mitocondrial", icon: "⚡", desc: "+6% de dano em tudo e +5% de velocidade", basePrice: 140, max: 5, color: "#ffe14d" },
  { id: "escudo-muco", rarity: "lendario", name: "Escudo de Muco", icon: "🛡️", desc: "Começa cada horda com um escudo de 24 de vida (25s)", basePrice: 170, max: 5, color: "#c792ff" },
  { id: "furia-sangue", rarity: "lendario", name: "Fúria do Sangue", icon: "🔥", desc: "Até +9% de dano conforme sua vida cai (máx. com vida zerada)", basePrice: 150, max: 5, color: "#ff5c5c" },
  { id: "amuleto", rarity: "lendario", name: "Amuleto Primordial", icon: "🍀", desc: "+4% de crítico, +8% de moedas e +6% de DNA", basePrice: 160, max: 5, color: "#3ce88a" },
  { id: "nucleo-primordial", rarity: "mitico", name: "Núcleo Primordial", icon: "🌌", desc: "+40 de vida, +8% de dano, +6% de velocidade e +1 de armadura", basePrice: 300, max: 3, color: "#ff4dd8" },
];

export const PASSIVE_BY_ID = new Map(PASSIVES.map((d) => [d.id, d]));

// Raridade de qualquer poder/passiva pelo id (cartas, lojinha, compêndio).
const POWER_RARITY_BY_ID = new Map<string, PowerRarity>(
  [...MUTATIONS, ...ACTIVES, ...PASSIVES].map((d) => [d.id, d.rarity]),
);

export function powerRarity(id: string): PowerRarity {
  return POWER_RARITY_BY_ID.get(id) ?? "comum";
}

// Price of the next level: each level costs much more than the last and
// the shop inflates a little as waves climb, matching coin income.
export function passivePrice(def: PassiveDef, currentLvl: number, wave: number, difficulty = 0): number {
  // Cada nível custa bem mais que o anterior e a lojinha inflaciona com as
  // hordas e com a dificuldade (a renda de moeda também sobe nela):
  // dá pra comprar 1–3 passivas por horda, não a loja inteira.
  return Math.round(
    def.basePrice * Math.pow(2.05, currentLvl) * (1 + Math.max(0, wave - 2) * 0.105) *
      (1 + difficulty * 0.2),
  );
}

export function potionPrice(wave: number): number {
  return 80 + wave * 16;
}

// Roletar a lojinha: a 1ª roleta de cada horda é grátis; as seguintes
// custam moedas e o preço sobe a cada roleta (e um pouco com a horda).
export function rerollPrice(rerollsDone: number, wave: number): number {
  if (rerollsDone <= 0) return 0;
  return Math.round(45 * Math.pow(2.2, rerollsDone - 1) * (1 + wave * 0.05));
}

// Sorteia `count` passivas distintas do catálogo de 31, pesando pela
// raridade (comum aparece direto; lendária e mítica são raras de verdade).
// Passivas no nível máximo ficam fora; `exclude` evita repetir as ofertas
// atuais numa roleta quando o catálogo ainda tem folga.
export function rollPassiveOffers(
  owned: Record<string, number>,
  count: number,
  exclude: string[] = [],
  opts: { banned?: string[]; guaranteeEpic?: boolean } = {},
): string[] {
  const banned = opts.banned ?? [];
  const pool = PASSIVES.filter(
    (d) => (owned[d.id] ?? 0) < d.max && !banned.includes(d.id),
  );
  const fresh = pool.filter((d) => !exclude.includes(d.id));
  const candidates = fresh.length >= count ? [...fresh] : [...pool];
  // Passiva que você já pegou aparece mais: upar o que a build pede é
  // gostoso; a lojinha não pode ser só loteria contra você.
  const weightOf = (d: PassiveDef) =>
    powerRarityDef(d.rarity).rollWeight * ((owned[d.id] ?? 0) > 0 ? 1.9 : 1);
  const picks: string[] = [];
  while (picks.length < count && candidates.length > 0) {
    let total = 0;
    for (const d of candidates) total += weightOf(d);
    let roll = rand() * total;
    let idx = candidates.length - 1;
    for (let i = 0; i < candidates.length; i++) {
      roll -= weightOf(candidates[i]!);
      if (roll <= 0) { idx = i; break; }
    }
    const [picked] = candidates.splice(idx, 1);
    if (picked) picks.push(picked.id);
  }
  // Pity da lojinha: depois de algumas vitrines sem nada épico+, uma
  // oferta épica (ou melhor) é garantida.
  if (
    opts.guaranteeEpic &&
    picks.length > 0 &&
    !picks.some((id) => ["epico", "lendario", "mitico"].includes(powerRarity(id)))
  ) {
    const epicPool = pool.filter(
      (d) =>
        ["epico", "lendario", "mitico"].includes(d.rarity) && !picks.includes(d.id),
    );
    const pick = epicPool[Math.floor(rand() * epicPool.length)];
    if (pick) picks[picks.length - 1] = pick.id;
  }
  return picks;
}

// ---- árvore de talentos: upgrades PERMANENTES do personagem ----
// Essência Primordial ✨ é o segundo XP: ganha no fim de cada partida
// (hordas, absorvidos, chefões, vitória e dificuldade contam) e fica no
// personagem pra sempre. Gasta na árvore: 4 ramos, 24 talentos, pontos
// no ramo liberam os andares de cima e cada ramo fecha com um talento
// lendário. As dificuldades acima do Normal foram reajustadas contando
// com esses talentos: sem investir, as hordas finais pesam de verdade;
// com a árvore crescendo junto, a progressão fica saudável.
export type TalentBranchId = "corpo" | "predacao" | "mobilidade" | "evolucao";

export interface TalentBranchDef {
  id: TalentBranchId;
  name: string;
  icon: string;
  color: string;
  tagline: string;
}

export const TALENT_BRANCHES: TalentBranchDef[] = [
  { id: "corpo", name: "Corpo", icon: "🦠", color: "#2ee6a8", tagline: "Aguentar porrada e continuar nadando" },
  { id: "predacao", name: "Predação", icon: "⚔️", color: "#ff8a5c", tagline: "Morder mais forte, critar mais, caçar chefões" },
  { id: "mobilidade", name: "Mobilidade", icon: "💨", color: "#38c8ff", tagline: "Nadar rápido, desviar de tudo, coletar tudo" },
  { id: "evolucao", name: "Evolução", icon: "🧬", color: "#c792ff", tagline: "Crescer mais rápido e farmar mais recompensa" },
];

export interface TalentDef {
  id: string;
  branch: TalentBranchId;
  // 1 = base do ramo … 4 = talento lendário que fecha o ramo.
  tier: number;
  name: string;
  icon: string;
  // Efeito de CADA nível do talento.
  desc: string;
  maxRank: number;
  baseCost: number;
}

export const TALENTS: TalentDef[] = [
  // 🦠 Corpo
  { id: "membrana-viva", branch: "corpo", tier: 1, name: "Membrana Viva", icon: "❤️", desc: "+12 de vida máxima", maxRank: 5, baseCost: 12 },
  { id: "pele-grossa", branch: "corpo", tier: 1, name: "Pele Grossa", icon: "🛡️", desc: "+1 de armadura", maxRank: 5, baseCost: 12 },
  { id: "regeneracao-primordial", branch: "corpo", tier: 2, name: "Regeneração Primordial", icon: "🌿", desc: "+0,18 de vida por segundo", maxRank: 4, baseCost: 28 },
  { id: "corpo-escorregadio", branch: "corpo", tier: 2, name: "Corpo Escorregadio", icon: "🍃", desc: "+2% de chance de esquiva", maxRank: 4, baseCost: 20 },
  { id: "casca-espinhosa", branch: "corpo", tier: 3, name: "Casca Espinhosa", icon: "🌵", desc: "Devolve 11% do dano recebido a quem te bateu", maxRank: 3, baseCost: 30 },
  { id: "segunda-chance", branch: "corpo", tier: 4, name: "Segunda Chance", icon: "💚", desc: "1× por partida, ao cair você revive na hora com 35% da vida e um instante de invencibilidade", maxRank: 1, baseCost: 180 },
  // ⚔️ Predação
  { id: "garras-afiadas", branch: "predacao", tier: 1, name: "Garras Afiadas", icon: "🐾", desc: "+3% de dano em tudo", maxRank: 5, baseCost: 12 },
  { id: "olho-predador", branch: "predacao", tier: 1, name: "Olho Predador", icon: "🎯", desc: "+2,5% de chance de crítico", maxRank: 5, baseCost: 12 },
  { id: "presas-vampiras", branch: "predacao", tier: 2, name: "Presas Vampiras", icon: "🧛", desc: "Cura 0,06% de todo o dano que você causa (com teto baixo por segundo)", maxRank: 4, baseCost: 30 },
  { id: "alcance-predador", branch: "predacao", tier: 2, name: "Alcance do Predador", icon: "🔭", desc: "+4% de alcance dos poderes", maxRank: 4, baseCost: 20 },
  { id: "golpe-fatal", branch: "predacao", tier: 3, name: "Golpe Fatal", icon: "💥", desc: "Críticos causam +25% de dano", maxRank: 3, baseCost: 30 },
  { id: "matador-de-chefoes", branch: "predacao", tier: 4, name: "Matador de Chefões", icon: "👹", desc: "+25% de dano em chefões", maxRank: 1, baseCost: 180 },
  // 💨 Mobilidade
  { id: "nado-veloz", branch: "mobilidade", tier: 1, name: "Nado Veloz", icon: "👟", desc: "+2,5% de velocidade", maxRank: 5, baseCost: 12 },
  { id: "ima-natural", branch: "mobilidade", tier: 1, name: "Ímã Natural", icon: "🧲", desc: "+12% de alcance do ímã de DNA", maxRank: 5, baseCost: 12 },
  { id: "impulso-agil", branch: "mobilidade", tier: 2, name: "Impulso Ágil", icon: "💨", desc: "Impulso recarrega 6% mais rápido", maxRank: 4, baseCost: 20 },
  { id: "ancora-viva", branch: "mobilidade", tier: 2, name: "Âncora Viva", icon: "⚓", desc: "+12% de resistência a empurrões e impulso recarrega 4% mais rápido", maxRank: 4, baseCost: 20 },
  { id: "adrenalina-permanente", branch: "mobilidade", tier: 3, name: "Adrenalina Permanente", icon: "🔥", desc: "Abaixo de 50% de vida: +5% de velocidade e +5% de dano", maxRank: 3, baseCost: 30 },
  { id: "fantasma-da-placa", branch: "mobilidade", tier: 4, name: "Fantasma da Placa", icon: "👻", desc: "Impulso recarrega 20% mais rápido e te deixa invencível por mais 0,35s depois dele", maxRank: 1, baseCost: 180 },
  // 🧬 Evolução
  { id: "dna-esperto", branch: "evolucao", tier: 1, name: "DNA Esperto", icon: "🧬", desc: "+4% de DNA absorvido", maxRank: 5, baseCost: 12 },
  { id: "ganancia-primordial", branch: "evolucao", tier: 1, name: "Ganância Primordial", icon: "🪙", desc: "+5% de moedas dos inimigos e das hordas", maxRank: 5, baseCost: 12 },
  { id: "essencia-viva", branch: "evolucao", tier: 2, name: "Essência Viva", icon: "✨", desc: "+8% de Essência Primordial no fim da partida", maxRank: 4, baseCost: 20 },
  { id: "sorte-primordial", branch: "evolucao", tier: 2, name: "Sorte Primordial", icon: "🍀", desc: "+1% de chance de cair gota de cura dos inimigos", maxRank: 4, baseCost: 24 },
  { id: "dna-inicial", branch: "evolucao", tier: 3, name: "DNA Inicial", icon: "🌱", desc: "Começa a partida com 1 evolução aleatória já no corpo", maxRank: 3, baseCost: 30 },
  { id: "mente-primordial", branch: "evolucao", tier: 4, name: "Mente Primordial", icon: "🧠", desc: "Toda escolha de evolução mostra 1 opção a mais", maxRank: 1, baseCost: 180 },
];

export const TALENT_BY_ID = new Map(TALENTS.map((t) => [t.id, t]));

// Pontos investidos no ramo para liberar cada andar (índice = tier - 1).
export const TALENT_TIER_POINTS = [0, 3, 8, 14];

// Curva nova (2026-12-26, pedido do Julio: a árvore fechava fácil
// demais). A base do ramo continua acessível (12 de essência, dá pra
// comprar os primeiros talentos logo nas primeiras partidas), mas os
// andares de cima e os lendários ficaram bem mais caros: multiplicador
// por andar + crescimento mais íngreme por nível. Árvore inteira:
// ~4.279 -> ~9.830 de essência; caminho mais barato até um lendário:
// ~588 -> ~1.225. Quem já comprou mantém tudo (nada é tirado); o reset
// devolve pelo custo novo.
export const TALENT_TIER_COST_MUL = [1, 1.7, 3.0, 3.6];
export function talentCost(def: TalentDef, currentRank: number): number {
  const tierMul = TALENT_TIER_COST_MUL[def.tier - 1] ?? 1;
  const growth = def.tier === 1 ? 1.55 : 1.8;
  return Math.round(def.baseCost * tierMul * Math.pow(growth, currentRank));
}

export function branchPoints(talents: Record<string, number>, branch: TalentBranchId): number {
  return TALENTS.filter((t) => t.branch === branch).reduce(
    (sum, t) => sum + Math.min(t.maxRank, talents[t.id] ?? 0),
    0,
  );
}

export function totalTalentPoints(talents: Record<string, number>): number {
  return TALENTS.reduce((sum, t) => sum + Math.min(t.maxRank, talents[t.id] ?? 0), 0);
}

// Quanto de essência já foi gasto na árvore (reembolso do reset).
export function talentSpent(talents: Record<string, number>): number {
  let total = 0;
  for (const t of TALENTS) {
    const rank = Math.min(t.maxRank, talents[t.id] ?? 0);
    for (let r = 0; r < rank; r++) total += talentCost(t, r);
  }
  return total;
}

// Essência de uma partida encerrada: hordas e chefões são o grosso,
// absorvidos e vitória somam, e a dificuldade multiplica — farmar no
// Normal rende, mas subir de dificuldade rende bem mais.
export const ESSENCE_DIFFICULTY_MUL = [0.72, 1.15, 1.7, 2.3, 2.95, 3.65, 4.4];

export function essenceForRun(args: {
  wave: number;
  kills: number;
  bosses: number;
  victory: boolean;
  difficulty: number;
  talents: Record<string, number>;
  modifiers?: string[];
  totalWaves?: number;
}): number {
  // Base mais enxuta + multiplicador de dificuldade bem mais íngreme
  // (2026-12-26): farmar no Normal rende pouco de propósito, subir de
  // dificuldade é o caminho pra upar a árvore. Run cheia com vitória
  // (850 absorvidos, 4 chefões): Normal ~113, Difícil ~180, Pesadelo
  // ~266, Inferno ~359, Apocalipse ~461, Extinção ~570, Fim ~688.
  const base =
    Math.min(args.wave, 40) * 2.2 +
    args.kills * 0.025 +
    // Chefão Duplo: dois chefões não pagam essência dobrada.
    args.bosses * ((args.modifiers ?? []).includes("chefao-duplo") ? 7 : 14) +
    (args.victory ? 35 : 0);
  const modifierBonus = (args.modifiers ?? []).reduce(
    (sum, id) => sum + (MODIFIER_BY_ID.get(id)?.essenceBonus ?? 0),
    0,
  );
  const mul =
    (ESSENCE_DIFFICULTY_MUL[Math.min(ESSENCE_DIFFICULTY_MUL.length - 1, Math.max(0, args.difficulty))] ?? 0.72) *
    (1 + modifierBonus) *
    (args.totalWaves === 10 ? 0.62 : 1) *
    (1 + (args.talents["essencia-viva"] ?? 0) * 0.08);
  return Math.max(0, Math.round(base * mul));
}

// ---- moedas separadas (2026-12-26, pedido do Julio) ----
// Antes era uma moeda só: a que comprava passiva na lojinha entre
// hordas era a mesma da loja de skins/acessórios, e a sobra da run
// virava carteira. Agora são três bolsos que não se misturam:
//  - 🪙 moedas da run: só dentro da partida (passivas, roleta, poção).
//    O que sobra no fim NÃO vira carteira.
//  - 💰 moedas da loja: ganhas ao VENCER cada horda, quantidade por
//    horda e por dificuldade (abaixo). Só compram acessório na loja.
//    O saldo que o jogador já tinha continua valendo 1 pra 1 aqui.
//  - 🔮 Fragmento Primordial: moeda das missões diárias, lojinha
//    exclusiva (ver FRAGMENT_ITEMS mais abaixo).
// Equilíbrio (simulação 2026-12-26): run cheia de 20 hordas paga
// Normal 344 · Difícil 498 · Pesadelo 653 · Inferno 807 · Apocalipse
// 962 · Extinção 1.115 · Fim da Evolução 1.270 moedas da loja. Run
// curta (10 hordas) no Normal paga 122; morrer na horda 12, ~155.
// Contra os preços da loja: básico (40–95) em menos de 1 run, raro
// (~300) em ~1 run, épico (~900) em ~3, lendário (~3.000) em ~9 e
// mítico (4.800–8.500) em 14–25 runs no Normal (6,7 runs do topo no
// Fim da Evolução). Farmar horda inicial não compensa: as primeiras
// hordas pagam pouco e o valor cresce com a horda e a dificuldade.
export function shopCoinsForWave(wave: number, difficulty: number): number {
  const w = Math.max(1, Math.floor(wave));
  let base = 6 + Math.min(w, 20) * 0.9;
  if (w % 5 === 0) base *= 1.5; // horda de chefão paga metade a mais
  return Math.round(base * (1 + Math.max(0, difficulty) * 0.45));
}
export function shopCoinsForCampaign(difficulty: number, totalWaves = 20): number {
  let total = 0;
  for (let w = 1; w <= totalWaves; w++) total += shopCoinsForWave(w, difficulty);
  return total;
}
// Teto por partida (anti-farm do infinito): no máximo ~2,2 campanhas
// cheias de moedas da loja numa run só.
export function shopCoinCapForRun(difficulty: number, totalWaves = 20): number {
  return Math.round(shopCoinsForCampaign(difficulty, totalWaves) * 2.2);
}
export function shopCoinsCredited(earned: number, difficulty: number, totalWaves = 20): number {
  return Math.max(0, Math.min(Math.floor(earned), shopCoinCapForRun(difficulty, totalWaves)));
}
// Nomes antigos mantidos como apelido (servidor do coop e telas que
// ainda chamam assim): o teto agora é o das moedas da loja por horda.
export function walletCoinCap(difficulty: number, totalWaves = 20): number {
  return shopCoinCapForRun(difficulty, totalWaves);
}
export function walletCoinsForRun(coins: number, difficulty: number, totalWaves = 20): number {
  return shopCoinsCredited(coins, difficulty, totalWaves);
}

// Modo Aberto também rende essência, mas devagar: é farm tranquilo,
// não substitui enfrentar as hordas.
export function essenceForArena(args: {
  eaten: number;
  kills: number;
  score: number;
  talents: Record<string, number>;
}): number {
  const base = args.eaten * 0.01 + args.kills * 1.5 + args.score * 0.005;
  const mul = 1 + (args.talents["essencia-viva"] ?? 0) * 0.08;
  return Math.min(120, Math.max(0, Math.round(base * mul)));
}


// ---- difficulties, meta-progression unlocks and skins ----
// Every difficulty is a campaign of 20 waves ("hordas"): a boss guards
// waves 5, 10, 15 and 20, new species join as the waves climb, and
// clearing wave 20 unlocks the next difficulty, skins and locked powers.
// After the final boss the player may keep going into endless waves
// 21, 22, 23... that keep scaling until the build finally breaks.

export const TOTAL_WAVES = 20;

export interface DifficultyDef {
  id: string;
  name: string;
  tagline: string;
  hpMul: number;
  dmgMul: number;
  spawnMul: number;
  xpMul: number;
  // Quanto do sustento (roubo de vida + regeneração) funciona nesta
  // dificuldade: nas altas a placa "seca" a cura, então build de
  // vampirismo ajuda sem apagar o dano da horda.
  sustainMul: number;
  color: string;
  // Pontos de talento recomendados pra encarar as hordas finais com
  // saúde. O Normal fecha sem talento nenhum; daí pra cima a árvore
  // de talentos vira parte do caminho.
  recommendedTalents: number;
}

export const DIFFICULTIES: DifficultyDef[] = [
  { id: "normal", name: "Normal", tagline: "A placa como você conhece", hpMul: 1, dmgMul: 1, spawnMul: 1, xpMul: 1, sustainMul: 1, color: "#2ee6a8", recommendedTalents: 0 },
  { id: "dificil", name: "Difícil", tagline: "Inimigos mais fortes e famintos", hpMul: 1.3, dmgMul: 1.2, spawnMul: 1.2, xpMul: 1.28, sustainMul: 0.92, color: "#ffc24d", recommendedTalents: 12 },
  { id: "pesadelo", name: "Pesadelo", tagline: "A placa inteira quer te absorver — e sua cura rende menos", hpMul: 1.46, dmgMul: 1.4, spawnMul: 1.32, xpMul: 1.52, sustainMul: 0.84, color: "#ff8a5c", recommendedTalents: 20 },
  { id: "inferno", name: "Inferno Microscópico", tagline: "Só para amebas lendárias", hpMul: 2.05, dmgMul: 1.95, spawnMul: 1.56, xpMul: 1.58, sustainMul: 0.6, color: "#ff4d6d", recommendedTalents: 44 },
  { id: "apocalipse", name: "Apocalipse Celular", tagline: "O fim da placa de Petri", hpMul: 2.5, dmgMul: 2.28, spawnMul: 1.76, xpMul: 1.68, sustainMul: 0.48, color: "#c792ff", recommendedTalents: 54 },
  { id: "extincao", name: "Extinção", tagline: "A placa quer apagar sua espécie da existência", hpMul: 2.95, dmgMul: 2.58, spawnMul: 1.94, xpMul: 1.76, sustainMul: 0.4, color: "#ff2e88", recommendedTalents: 72 },
  { id: "fim-da-evolucao", name: "Fim da Evolução", tagline: "Nem a seleção natural te salva aqui", hpMul: 3.35, dmgMul: 2.85, spawnMul: 2.1, xpMul: 1.84, sustainMul: 0.34, color: "#e8f4ff", recommendedTalents: 80 },
];

// The four bosses of the campaign, in order (waves 5, 10, 15, 20). Endless
// mode cycles through them again, each return much stronger. `gen` on a
// boss enemy is the index into this list, so rendering and behaviour can
// tell them apart. HP is tuned for a solo Normal run reaching that wave
// with a reasonable build: roughly a 40-55s fight (simulação do
// balanceamento de 2026-12-26: antes passava de 70s nas primeiras).
export interface BossDef {
  name: string;
  tagline: string;
  behavior: string;
  tip: string;
  hp: number;
  speed: number;
  r: number;
  dmgMul: number;
  color: string;
  deep: string;
  // Acessório característico do chefão (personalidade + leitura visual).
  accessory: string;
}

export const BOSSES: BossDef[] = [
  {
    name: "Macrófago, o Mafioso",
    tagline: "Ele investe, cospe esporos em círculo e chama as bactérias.",
    behavior: "Investe com aviso, solta um anel de esporos e chama bactérias e vírus de reforço.",
    tip: "Guarde o impulso para sair da investida e limpe os reforços antes que cerquem você.",
    hp: 1320, speed: 60, r: 84, dmgMul: 1,
    color: "#a855f7", deep: "#3b0764",
    accessory: "fedora, terno risca de giz e corrente dourada",
  },
  {
    name: "Leviatã, o Pirata",
    tagline: "Espiral dupla de esporos e hidras de reforço. Não fique parado!",
    behavior: "Gira uma espiral dupla de esporos, investe e chama hidras e fantasmas.",
    tip: "Ande em círculo no mesmo sentido da espiral e priorize as hidras quando se dividirem.",
    hp: 3050, speed: 68, r: 92, dmgMul: 1.12,
    color: "#2f9be8", deep: "#0b3a5c",
    accessory: "chapéu de pirata, tapa-olho e gancho",
  },
  {
    name: "Matriarca, a Rainha dos Esporos",
    tagline: "Ela chove esporos-bomba, solta filhotes e chama fungos quando machuca.",
    behavior: "Quase não anda: chove bombas nos seus pés, solta esporos sem parar e chama fungos ao perder vida.",
    tip: "Nunca fique sobre as marcas vermelhas; dano em área limpa os filhotes e os fungos juntos.",
    hp: 7000, speed: 44, r: 104, dmgMul: 1.05,
    color: "#a8e83c", deep: "#3c5c14",
    accessory: "coroa dourada, manto real e cogumelos",
  },
  {
    name: "Devorador, o Rei do Caos",
    tagline: "O chefão final. Quando ele enfurece, sai da frente!",
    behavior: "Investe, solta espirais, chama NKs e vírus — e abaixo de 1/3 de vida enfurece: mais rápido e mais bravo.",
    tip: "Guarde habilidades ativas para a fase enfurecida e não gaste o impulso à toa.",
    hp: 14200, speed: 72, r: 112, dmgMul: 1.18,
    color: "#ff3c3c", deep: "#4d0505",
    accessory: "coroa quebrada, chifres e capa rasgada",
  },
];

export function bossForWave(wave: number): BossDef {
  const tier = Math.max(0, Math.floor(wave / 5) - 1);
  return BOSSES[tier % BOSSES.length] ?? BOSSES[0]!;
}

// Powers locked behind clearing a difficulty (index into DIFFICULTIES).
export const LOCKED_BY: Record<string, number> = {
  presas: 0,
  camaleao: 0,
  escudo: 0,
  vortice: 0,
  cauda: 1,
  onda: 1,
  enxame: 1,
  asas: 2,
  nuvem: 2,
  tentaculos: 3,
  zero: 3,
};

export function isUnlocked(id: string, cleared: number): boolean {
  const req = LOCKED_BY[id];
  return req === undefined || cleared > req;
}

export function unlockedPowerIds(cleared: number): string[] {
  return [...MUTATIONS, ...ACTIVES].filter((d) => isUnlocked(d.id, cleared)).map((d) => d.id);
}

// LEGADO: skins de corpo foram removidas do jogo (skin agora é só
// acessório: cabeça/rosto/costas). Esta tabela fica como registro
// histórico e base da conversão única no servidor: cada skin já
// desbloqueada vira moedas da loja e cada exclusiva de Fragmentos
// comprada devolve os 120 🔮. Nenhuma tela oferece skin de corpo.
export interface SkinDef {
  id: string;
  name: string;
  body: string;
  deep: string;
  glow: string;
  nucleus: string;
  pattern: "none" | "spots" | "stars" | "cracks" | "rainbow" | "ghost" | "stripes" | "bubbles" | "lightning" | "petals";
  // Mythic skins carry a living animated effect (flames, lightning,
  // orbiting shards, light ribbons…) drawn around the body in render.ts.
  mythic?: "inferno" | "neon" | "tempestade" | "cosmos" | "aurora" | "frostfire";
  // How many difficulties must be cleared (0 = from the start).
  clearedReq: number;
  bossesReq: number;
  unlockText: string;
}

export const SKINS: SkinDef[] = [
  { id: "verde", name: "Verde Clássica", body: "#2ee6a8", deep: "#0d7a5c", glow: "rgba(46,230,168,0.55)", nucleus: "#0a5c46", pattern: "none", clearedReq: 0, bossesReq: 0, unlockText: "" },
  { id: "azul", name: "Azul Correnteza", body: "#38c8ff", deep: "#1466a8", glow: "rgba(56,200,255,0.55)", nucleus: "#0d4a7a", pattern: "none", clearedReq: 0, bossesReq: 0, unlockText: "" },
  { id: "rosa", name: "Rosa Chiclete", body: "#ff8ad8", deep: "#b83a8c", glow: "rgba(255,138,216,0.55)", nucleus: "#7a1f5c", pattern: "spots", clearedReq: 0, bossesReq: 1, unlockText: "Absorva 1 chefão" },
  { id: "dourada", name: "Dourada Real", body: "#ffc24d", deep: "#b87a14", glow: "rgba(255,194,77,0.6)", nucleus: "#7a4d08", pattern: "spots", clearedReq: 1, bossesReq: 0, unlockText: "Feche no Normal" },
  { id: "cosmica", name: "Roxa Cósmica", body: "#a86bff", deep: "#4d1f9e", glow: "rgba(168,107,255,0.6)", nucleus: "#2b0f5c", pattern: "stars", clearedReq: 2, bossesReq: 0, unlockText: "Feche no Difícil" },
  { id: "lava", name: "Lava Viva", body: "#ff7a3c", deep: "#8c1f08", glow: "rgba(255,122,60,0.65)", nucleus: "#5c0f04", pattern: "cracks", clearedReq: 3, bossesReq: 0, unlockText: "Feche no Pesadelo" },
  { id: "prisma", name: "Prisma Arco-íris", body: "#2ee6a8", deep: "#1466a8", glow: "rgba(255,255,255,0.5)", nucleus: "#333366", pattern: "rainbow", clearedReq: 4, bossesReq: 0, unlockText: "Feche no Inferno" },
  { id: "fantasma", name: "Fantasma Translúcida", body: "#dff6ff", deep: "#7ab8cc", glow: "rgba(200,240,255,0.65)", nucleus: "#4a7a8c", pattern: "ghost", clearedReq: 5, bossesReq: 0, unlockText: "Feche no Apocalipse" },
  // Skins unlocked by absorbing bosses across runs: a reason to keep
  // pushing waves even on difficulties already cleared.
  { id: "sakura", name: "Sakura em Flor", body: "#ffb3d9", deep: "#c95c96", glow: "rgba(255,179,217,0.6)", nucleus: "#8c2f5e", pattern: "petals", clearedReq: 0, bossesReq: 2, unlockText: "Absorva 2 chefões" },
  { id: "mel", name: "Mel Dourado", body: "#ffcf5c", deep: "#c47f10", glow: "rgba(255,207,92,0.6)", nucleus: "#8a5a08", pattern: "bubbles", clearedReq: 0, bossesReq: 3, unlockText: "Absorva 3 chefões" },
  { id: "trovao", name: "Trovão Amarelo", body: "#ffe14d", deep: "#d69a08", glow: "rgba(255,225,77,0.65)", nucleus: "#8a5f04", pattern: "lightning", clearedReq: 0, bossesReq: 4, unlockText: "Absorva 4 chefões" },
  { id: "oceano", name: "Oceano Profundo", body: "#1e6fd9", deep: "#0a2f66", glow: "rgba(56,150,255,0.55)", nucleus: "#061f45", pattern: "bubbles", clearedReq: 0, bossesReq: 6, unlockText: "Absorva 6 chefões" },
  { id: "veneno", name: "Veneno Neon", body: "#8aff3c", deep: "#3c8c14", glow: "rgba(138,255,60,0.6)", nucleus: "#5c1f8c", pattern: "spots", clearedReq: 0, bossesReq: 8, unlockText: "Absorva 8 chefões" },
  { id: "gelo", name: "Gelo Eterno", body: "#b8ecff", deep: "#5ca8cc", glow: "rgba(168,226,255,0.65)", nucleus: "#2f6e8c", pattern: "bubbles", clearedReq: 3, bossesReq: 0, unlockText: "Feche no Pesadelo" },
  { id: "pordosol", name: "Pôr do Sol", body: "#ff9a5c", deep: "#b83a5c", glow: "rgba(255,154,92,0.6)", nucleus: "#7a1f3a", pattern: "stripes", clearedReq: 0, bossesReq: 10, unlockText: "Absorva 10 chefões" },
  { id: "galaxia", name: "Galáxia Distante", body: "#3c3c8c", deep: "#14143c", glow: "rgba(120,120,255,0.6)", nucleus: "#0a0a2e", pattern: "stars", clearedReq: 0, bossesReq: 12, unlockText: "Absorva 12 chefões" },
  { id: "sombra", name: "Sombra Ninja", body: "#4a4a5c", deep: "#1c1c28", glow: "rgba(160,160,200,0.5)", nucleus: "#c2182e", pattern: "stripes", clearedReq: 0, bossesReq: 15, unlockText: "Absorva 15 chefões" },
  { id: "menta", name: "Menta Neon", body: "#5cf2c8", deep: "#128c72", glow: "rgba(92,242,200,0.6)", nucleus: "#0a5c4a", pattern: "bubbles", clearedReq: 0, bossesReq: 5, unlockText: "Absorva 5 chefões" },
  { id: "cafe", name: "Café com Leite", body: "#d8a86b", deep: "#7a4a1e", glow: "rgba(216,168,107,0.55)", nucleus: "#4a2a0d", pattern: "stripes", clearedReq: 0, bossesReq: 7, unlockText: "Absorva 7 chefões" },
  // Míticas: efeitos vivos e animados (chamas, raios, anéis de luz,
  // fragmentos orbitando). Objetivo de longo prazo de quem absorve chefões.
  { id: "fenix", name: "Fênix Primordial", body: "#ff8a3c", deep: "#8c1f08", glow: "rgba(255,138,60,0.75)", nucleus: "#ffe14d", pattern: "cracks", mythic: "inferno", clearedReq: 0, bossesReq: 18, unlockText: "Absorva 18 chefões" },
  { id: "neon", name: "Neon Futurista", body: "#22d3ee", deep: "#1e1b4b", glow: "rgba(34,211,238,0.75)", nucleus: "#ff4dd8", pattern: "stripes", mythic: "neon", clearedReq: 0, bossesReq: 22, unlockText: "Absorva 22 chefões" },
  { id: "tempestade-viva", name: "Tempestade Viva", body: "#ffe14d", deep: "#6d28d9", glow: "rgba(255,225,77,0.75)", nucleus: "#38c8ff", pattern: "lightning", mythic: "tempestade", clearedReq: 0, bossesReq: 26, unlockText: "Absorva 26 chefões" },
  { id: "cosmos-infinito", name: "Cosmos Infinito", body: "#312e81", deep: "#0b0620", glow: "rgba(168,107,255,0.8)", nucleus: "#ff8ad8", pattern: "stars", mythic: "cosmos", clearedReq: 0, bossesReq: 30, unlockText: "Absorva 30 chefões" },
  { id: "aurora-celestial", name: "Aurora Celestial", body: "#34d399", deep: "#155e75", glow: "rgba(52,211,153,0.75)", nucleus: "#c792ff", pattern: "petals", mythic: "aurora", clearedReq: 0, bossesReq: 34, unlockText: "Absorva 34 chefões" },
  { id: "gelo-fogo", name: "Gelo & Fogo Eterno", body: "#7dd3fc", deep: "#7c2d12", glow: "rgba(125,211,252,0.75)", nucleus: "#ff7a3c", pattern: "cracks", mythic: "frostfire", clearedReq: 5, bossesReq: 0, unlockText: "Feche no Apocalipse" },
  { id: "extincao-carmesim", name: "Extinção Carmesim", body: "#ff2e88", deep: "#5c0a2e", glow: "rgba(255,46,136,0.8)", nucleus: "#ffe14d", pattern: "cracks", mythic: "inferno", clearedReq: 6, bossesReq: 0, unlockText: "Feche na Extinção" },
  { id: "vazio-primordial", name: "Vazio Primordial", body: "#e8f4ff", deep: "#1c1038", glow: "rgba(232,244,255,0.85)", nucleus: "#ff2e88", pattern: "stars", mythic: "cosmos", clearedReq: 7, bossesReq: 0, unlockText: "Feche no Fim da Evolução" },
  // Exclusivas da lojinha de Fragmentos 🔮 (rotativas por semana).
  { id: "fragmento-violeta", name: "Fragmento Violeta", body: "#c792ff", deep: "#4d1f9e", glow: "rgba(199,146,255,0.85)", nucleus: "#ffe14d", pattern: "stars", mythic: "cosmos", clearedReq: 99, bossesReq: 0, unlockText: "🔮 Lojinha de Fragmentos (semana dela)" },
  { id: "coracao-de-petri", name: "Coração de Petri", body: "#ff5c8a", deep: "#8c1f4d", glow: "rgba(255,92,138,0.85)", nucleus: "#ffe9a8", pattern: "petals", mythic: "aurora", clearedReq: 99, bossesReq: 0, unlockText: "🔮 Lojinha de Fragmentos (semana dela)" },
  { id: "eclipse-dourado", name: "Eclipse Dourado", body: "#2b2b3c", deep: "#0d0d18", glow: "rgba(255,194,77,0.9)", nucleus: "#ffc24d", pattern: "cracks", mythic: "tempestade", clearedReq: 99, bossesReq: 0, unlockText: "🔮 Lojinha de Fragmentos (semana dela)" },
  { id: "aurora-fragmentada", name: "Aurora Fragmentada", body: "#5cf2c8", deep: "#1e3a8c", glow: "rgba(92,242,200,0.85)", nucleus: "#ff8ad8", pattern: "bubbles", mythic: "aurora", clearedReq: 99, bossesReq: 0, unlockText: "🔮 Lojinha de Fragmentos (semana dela)" },
];

export function skinUnlocked(skin: SkinDef, cleared: number, bossesTotal: number): boolean {
  return cleared >= skin.clearedReq && bossesTotal >= skin.bossesReq;
}

// ---- 🔮 Fragmento Primordial: moeda das missões diárias ----
// Cada missão do dia paga 6 fragmentos (além da essência) e fechar as
// 3 do dia paga +10 de bônus: no máximo 28 por dia. A lojinha
// exclusiva só vende o que a moeda normal não compra, com preço pra
// juntar por alguns dias: consumível em ~meio dia de missões, título
// em ~2–3 dias, cepa rara em ~3–4 e o acessório da semana em ~4–5 dias
// fechando tudo (mais tempo pra quem faz 1–2 missões por dia).
export const FRAGMENT_PER_MISSION = 6;
export const FRAGMENT_ALL_MISSIONS_BONUS = 10;

export interface FragmentItemDef {
  id: string;
  name: string;
  icon: string;
  price: number;
  desc: string;
  // permanente: compra uma vez e fica; consumivel: vira carga pra
  // próxima partida; boost: essência dobrada por algumas runs.
  kind: "permanente" | "consumivel" | "boost";
}
export const FRAGMENT_ITEMS: FragmentItemDef[] = [
  { id: "acessorio-semana", name: "Acessório da Semana", icon: "🎩", price: 120, kind: "permanente", desc: "Um acessório exclusivo em destaque, trocando toda semana. Comprou, é seu pra sempre — o da semana que vem é outro!" },
  { id: "cepa-primordial", name: "Personagem: Astra Primordial", icon: "🔮", price: 90, kind: "permanente", desc: "Desbloqueia a personagem rara Astra, a Primordial: nasce com Núcleo, +8% de dano, +8% de vida e +10% de essência no fim da partida, mas nada 5% mais devagar." },
  { id: "titulo-lenda", name: "Título: Lenda da Placa", icon: "👑", price: 70, kind: "permanente", desc: "Vaidade pura: seu nome no ranking ganha o título 👑 Lenda da Placa com moldura dourada brilhando." },
  { id: "essencia-dobrada", name: "Essência Dobrada ×3 runs", icon: "✨", price: 25, kind: "boost", desc: "As próximas 3 partidas pagam o dobro de Essência Primordial. Empilha se comprar de novo." },
  { id: "passiva-inicial", name: "Passiva Inicial Sorteada", icon: "🎁", price: 15, kind: "consumivel", desc: "Na próxima partida você já nasce com 1 passiva sorteada no corpo, de graça. A carga é gasta ao começar a run." },
  { id: "reroll-ban-extra", name: "Roleta + Banimento Extra", icon: "🎲", price: 10, kind: "consumivel", desc: "Na próxima partida: +2 roletas grátis na escolha de evolução e +1 banimento. A carga é gasta ao começar a run." },
];
export const FRAGMENT_ITEM_BY_ID = new Map(FRAGMENT_ITEMS.map((i) => [i.id, i]));

// Acessórios exclusivos em destaque na lojinha de Fragmentos, um por
// semana (antes era skin de corpo; skin agora é só acessório). Também
// dá pra comprar com moedas na loja normal.
export const FRAGMENT_ACCESSORY_IDS = [
  "corrente-ouro",
  "mochila-jato",
  "monoculo",
  "bandana-vermelha",
];
// Semana do ano (1–53) pra rotação: mesmo acessório pra todo mundo na
// mesma semana, trocando na virada da semana.
export function fragmentAccessoryIdForDate(date: Date): string {
  const start = new Date(date.getFullYear(), 0, 1);
  const week = Math.floor((date.getTime() - start.getTime()) / (7 * 24 * 3600 * 1000));
  return FRAGMENT_ACCESSORY_IDS[week % FRAGMENT_ACCESSORY_IDS.length] ?? FRAGMENT_ACCESSORY_IDS[0]!;
}

// ---- accessories: silly cosmetics bought with coins earned in runs ----
// Purely visual (no stats), so the shop never unbalances the game.

export type Rarity = "basico" | "raro" | "epico" | "lendario" | "mitico";

export const RARITIES: { id: Rarity; name: string; color: string }[] = [
  { id: "basico", name: "Básico", color: "#9fd8c8" },
  { id: "raro", name: "Raro", color: "#38c8ff" },
  { id: "epico", name: "Épico", color: "#c792ff" },
  { id: "lendario", name: "Lendário", color: "#ffc24d" },
  { id: "mitico", name: "Mítico", color: "#ff4dd8" },
];

// Três encaixes equipáveis ao mesmo tempo: cabeça, rosto e costas.
// O equipado viaja como uma string só ("cabeca|rosto|costas", vazio =
// nada naquele encaixe) pra caber nos campos que já existiam no banco,
// nas salas coop e nos snapshots — acessório antigo (um id só) é lido
// no encaixe certo, sem ninguém perder o que comprou.
export type AccessorySlot = "cabeca" | "rosto" | "costas";
export const ACCESSORY_SLOTS: { id: AccessorySlot; name: string; icon: string }[] = [
  { id: "cabeca", name: "Cabeça", icon: "🎩" },
  { id: "rosto", name: "Rosto", icon: "🕶️" },
  { id: "costas", name: "Costas", icon: "🎒" },
];

export interface AccessoryDef {
  id: string;
  name: string;
  rarity: Rarity;
  price: number;
  tagline: string;
  slot: AccessorySlot;
}

export const ACCESSORIES: AccessoryDef[] = [
  // Básicos — cabem no bolso depois da primeira partida
  { id: "florzinha", name: "Florzinha", rarity: "basico", price: 40, tagline: "Um charme primitivo", slot: "cabeca" },
  { id: "chapeu-palha", name: "Chapéu de Palha", rarity: "basico", price: 50, tagline: "Pronto pra praia microscópica", slot: "cabeca" },
  { id: "lacinho", name: "Lacinho Rosa", rarity: "basico", price: 55, tagline: "Fofura em estado puro", slot: "cabeca" },
  { id: "oculos-escuros", name: "Óculos Escuros", rarity: "basico", price: 60, tagline: "Estilo de quem absorve sem olhar", slot: "rosto" },
  { id: "bigode", name: "Bigodão", rarity: "basico", price: 65, tagline: "Respeito instantâneo na placa", slot: "rosto" },
  { id: "gravata", name: "Gravata Borboleta", rarity: "basico", price: 70, tagline: "Elegância unicelular", slot: "rosto" },
  { id: "bone", name: "Boné Virado", rarity: "basico", price: 80, tagline: "Atitude desde o núcleo", slot: "cabeca" },
  { id: "cachecol", name: "Cachecol Vermelho", rarity: "basico", price: 90, tagline: "Quentinho no inverno do laboratório", slot: "rosto" },
  { id: "faixa-karate", name: "Faixa de Karatê", rarity: "basico", price: 95, tagline: "Disciplina de dojo microscópico", slot: "cabeca" },
  // Raros
  { id: "orelhas-gato", name: "Orelhas de Gato", rarity: "raro", price: 220, tagline: "Miau, mas em ameba", slot: "cabeca" },
  { id: "oculos-coracao", name: "Óculos de Coração", rarity: "raro", price: 240, tagline: "Apaixonado por nutrientes", slot: "rosto" },
  { id: "asinhas", name: "Asinhas", rarity: "raro", price: 260, tagline: "Quase voa. Quase.", slot: "costas" },
  { id: "coroa-flores", name: "Coroa de Flores", rarity: "raro", price: 280, tagline: "Rainha do jardim de Petri", slot: "cabeca" },
  { id: "aureola", name: "Auréola de Anjo", rarity: "raro", price: 300, tagline: "Santinha, mas absorve todo mundo", slot: "cabeca" },
  { id: "anteninhas", name: "Anteninhas Alien", rarity: "raro", price: 320, tagline: "Sinal de outro planeta", slot: "cabeca" },
  { id: "chapeu-pirata", name: "Chapéu de Pirata", rarity: "raro", price: 350, tagline: "Tesouro é DNA dourado", slot: "cabeca" },
  { id: "fones", name: "Fones de Ouvido", rarity: "raro", price: 380, tagline: "Ouvindo o som da evolução", slot: "cabeca" },
  { id: "capa-heroi", name: "Capa de Herói", rarity: "raro", price: 420, tagline: "Veio salvar a placa", slot: "costas" },
  // Inspirados no universo dos animes de aventura
  { id: "bone-treinador", name: "Boné de Treinador", rarity: "raro", price: 280, tagline: "Pronto pra capturar todos os nutrientes", slot: "cabeca" },
  { id: "bandana-ninja", name: "Bandana Ninja", rarity: "raro", price: 300, tagline: "Um ninja nunca volta atrás na palavra", slot: "cabeca" },
  { id: "orelhas-raposa", name: "Orelhas de Raposa", rarity: "raro", price: 320, tagline: "Nove caudas de pura energia", slot: "cabeca" },
  { id: "chapeu-capitao", name: "Chapéu do Capitão", rarity: "raro", price: 380, tagline: "O rei dos piratas da placa de Petri", slot: "cabeca" },
  // Épicos
  { id: "moicano", name: "Moicano Arco-íris", rarity: "epico", price: 800, tagline: "Punk de laboratório", slot: "cabeca" },
  { id: "chifres", name: "Chifres de Demônio", rarity: "epico", price: 850, tagline: "O outro lado da auréola", slot: "cabeca" },
  { id: "asas-anjo", name: "Asas de Anjo", rarity: "epico", price: 900, tagline: "Agora voa de verdade (no estilo)", slot: "costas" },
  { id: "rabo-sereia", name: "Rabo de Sereia", rarity: "epico", price: 900, tagline: "Nadando com glamour", slot: "costas" },
  { id: "capa-vampiro", name: "Capa de Vampiro", rarity: "epico", price: 950, tagline: "Combina com presas vampíricas", slot: "costas" },
  { id: "capacete", name: "Capacete de Astronauta", rarity: "epico", price: 1000, tagline: "Um pequeno passo pra ameba", slot: "cabeca" },
  { id: "oculos-vr", name: "Óculos VR", rarity: "epico", price: 1050, tagline: "Enxergando outra dimensão", slot: "rosto" },
  { id: "coroa-ouro", name: "Coroa de Ouro", rarity: "epico", price: 1100, tagline: "Realeza microscópica", slot: "cabeca" },
  { id: "mascara-ninja", name: "Máscara Ninja", rarity: "epico", price: 800, tagline: "Ninguém sabe quem absorveu", slot: "rosto" },
  { id: "espada-pirata", name: "Espada Pirata", rarity: "epico", price: 850, tagline: "Três espadas seria exagero. Uma basta.", slot: "costas" },
  { id: "esfera-estrelada", name: "Esfera Estrelada", rarity: "epico", price: 900, tagline: "Junte sete e faça um pedido", slot: "costas" },
  { id: "cabelo-dourado", name: "Cabelo Dourado Espetado", rarity: "epico", price: 950, tagline: "O poder dela é mais de oito mil!", slot: "cabeca" },
  // Lendários — objetivo de várias partidas
  { id: "chapeu-mago", name: "Chapéu de Mago Supremo", rarity: "lendario", price: 2400, tagline: "Magia antiga da sopa primordial", slot: "cabeca" },
  { id: "asas-dragao", name: "Asas de Dragão", rarity: "lendario", price: 2600, tagline: "O terror alado da placa", slot: "costas" },
  { id: "aureola-celestial", name: "Auréola Celestial", rarity: "lendario", price: 2900, tagline: "Brilho que cega os vírus", slot: "cabeca" },
  { id: "manto-real", name: "Manto Real", rarity: "lendario", price: 3100, tagline: "Majestade absoluta do microscópio", slot: "costas" },
  { id: "coroa-diamante", name: "Coroa de Diamante", rarity: "lendario", price: 3400, tagline: "O maior tesouro da placa de Petri", slot: "cabeca" },
  { id: "terceiro-olho", name: "Terceiro Olho Cósmico", rarity: "lendario", price: 3600, tagline: "Vê o futuro da evolução", slot: "rosto" },
  // Míticos — acima dos lendários: efeitos animados de verdade (chamas,
  // raios, anéis girando, cristais orbitando) e preço de objetivo longo.
  { id: "asas-fenix", name: "Asas de Fênix Flamejantes", rarity: "mitico", price: 4800, tagline: "Asas de fogo vivo que nunca apagam", slot: "costas" },
  { id: "anel-neon", name: "Anel Neon Futurista", rarity: "mitico", price: 5400, tagline: "Tecnologia de outra era girando em volta de você", slot: "costas" },
  { id: "coroa-tempestade", name: "Coroa da Tempestade", rarity: "mitico", price: 6000, tagline: "Raios coroam quem manda na placa", slot: "cabeca" },
  { id: "aureola-eclipse", name: "Auréola do Eclipse", rarity: "mitico", price: 6800, tagline: "Um sol negro com coroa de luz", slot: "cabeca" },
  { id: "manto-galaxia", name: "Manto da Galáxia Viva", rarity: "mitico", price: 7600, tagline: "Estrelas de verdade tecidas no tecido", slot: "costas" },
  { id: "cristais-eternos", name: "Cristais Eternos Orbitais", rarity: "mitico", price: 8500, tagline: "Fragmentos de luz orbitando sem parar", slot: "costas" },
];

// Peças novas da reformulação: fedora de mafioso, óculos de corrida,
// máscaras e mochila — pensadas pra encaixar com os três slots juntos.
ACCESSORIES.push(
  { id: "oculos-corrida", name: "Óculos de Corrida", rarity: "basico", price: 110, tagline: "Aerodinâmica de caçador veloz", slot: "rosto" },
  { id: "mochila-explorador", name: "Mochila de Explorador", rarity: "basico", price: 130, tagline: "DNA, lanche e mapa da placa", slot: "costas" },
  { id: "mascara-gas", name: "Máscara de Gás", rarity: "raro", price: 360, tagline: "A placa anda tóxica hoje", slot: "rosto" },
  { id: "capa-rasgada", name: "Capa Rasgada", rarity: "raro", price: 450, tagline: "Sobreviveu a hordas demais", slot: "costas" },
  { id: "fedora-mafioso", name: "Fedora de Mafioso", rarity: "epico", price: 900, tagline: "Respeito na família da placa", slot: "cabeca" },
  { id: "mascara-oni", name: "Máscara Oni", rarity: "epico", price: 950, tagline: "O terror que mora na placa", slot: "rosto" },
  // Exclusivos da reformulação visual (também giram na lojinha de Fragmentos).
  { id: "corrente-ouro", name: "Corrente de Ouro", rarity: "epico", price: 1500, tagline: "Brilho de chefão, sem precisar ser chefão", slot: "rosto" },
  { id: "bandana-vermelha", name: "Bandana do Caçador", rarity: "lendario", price: 2400, tagline: "Amarrada por quem já viu a placa inteira", slot: "cabeca" },
  { id: "monoculo", name: "Monóculo do Estrategista", rarity: "epico", price: 1100, tagline: "Enxerga a horda antes dela enxergar você", slot: "rosto" },
  { id: "mochila-jato", name: "Mochila a Jato", rarity: "lendario", price: 2800, tagline: "Fugir com estilo também é estratégia", slot: "costas" },
);

export const ACCESSORY_BY_ID = new Map(ACCESSORIES.map((a) => [a.id, a]));

export interface EquippedAccessories {
  cabeca: string | null;
  rosto: string | null;
  costas: string | null;
}
// Lê o equipado em qualquer formato: string nova com os três encaixes,
// id único antigo (vai pro encaixe dele) ou nada.
export function parseEquipped(value: string | null | undefined): EquippedAccessories {
  const out: EquippedAccessories = { cabeca: null, rosto: null, costas: null };
  if (!value) return out;
  for (const part of value.split("|")) {
    const def = ACCESSORY_BY_ID.get(part.trim());
    if (def) out[def.slot] = def.id;
  }
  return out;
}
export function encodeEquipped(eq: EquippedAccessories): string | null {
  if (!eq.cabeca && !eq.rosto && !eq.costas) return null;
  return `${eq.cabeca ?? ""}|${eq.rosto ?? ""}|${eq.costas ?? ""}`;
}
export function equippedIds(value: string | null | undefined): string[] {
  const eq = parseEquipped(value);
  return [eq.cabeca, eq.rosto, eq.costas].filter((id): id is string => id !== null);
}
// Troca um encaixe mantendo os outros dois (prévia real da loja e
// equipar/tirar sem derrubar o resto do visual).
export function withAccessorySlot(
  value: string | null | undefined,
  slotId: AccessorySlot,
  id: string | null,
): string | null {
  const eq = parseEquipped(value);
  eq[slotId] = id;
  return encodeEquipped(eq);
}

// ---- maps: each difficulty rotates through four agar themes, so runs look
// different and harder difficulties feel like harsher places. Visual only.

export interface MapDef {
  id: string;
  name: string;
  tagline: string;
  bg: [string, string, string];
  agar: [string, string, string];
  bubble: string;
  speckA: string;
  speckB: string;
  rim: string;
  rimGlow: string;
  deco: "none" | "flowers" | "lava" | "stars" | "crystals" | "honey" | "toxic" | "waves";
}

export const MAPS: MapDef[] = [
  {
    id: "classica", name: "Placa Clássica", tagline: "A sopa primordial de sempre",
    bg: ["#0a2a33", "#061a22", "#02090e"], agar: ["#14505c", "#0d3a47", "#082631"],
    bubble: "190,255,240", speckA: "160,255,230", speckB: "255,194,77",
    rim: "rgba(200,245,255,0.5)", rimGlow: "rgba(120,220,255,0.28)", deco: "none",
  },
  {
    id: "lagoa", name: "Lagoa Azul", tagline: "Águas calmas e profundas",
    bg: ["#0a2440", "#06162a", "#020812"], agar: ["#14507a", "#0d3a5c", "#082640"],
    bubble: "170,225,255", speckA: "150,220,255", speckB: "255,255,255",
    rim: "rgba(190,230,255,0.55)", rimGlow: "rgba(80,180,255,0.3)", deco: "waves",
  },
  {
    id: "jardim", name: "Jardim Rosa", tagline: "Flores microscópicas por todo lado",
    bg: ["#33102e", "#220a20", "#0e0410"], agar: ["#5c2450", "#471a3d", "#30102a"],
    bubble: "255,200,235", speckA: "255,170,220", speckB: "255,240,170",
    rim: "rgba(255,210,240,0.5)", rimGlow: "rgba(255,120,210,0.28)", deco: "flowers",
  },
  {
    id: "glacial", name: "Placa Glacial", tagline: "Frio de rachar a membrana",
    bg: ["#16303c", "#0d2029", "#050f14"], agar: ["#2a5a6e", "#1d4252", "#122c38"],
    bubble: "230,250,255", speckA: "220,248,255", speckB: "160,230,255",
    rim: "rgba(240,252,255,0.65)", rimGlow: "rgba(170,235,255,0.35)", deco: "crystals",
  },
  {
    id: "dourada", name: "Colmeia Dourada", tagline: "Mel, âmbar e riqueza",
    bg: ["#33240a", "#221806", "#100a02"], agar: ["#5c4514", "#47340d", "#2e2208"],
    bubble: "255,230,170", speckA: "255,214,120", speckB: "255,170,60",
    rim: "rgba(255,235,190,0.55)", rimGlow: "rgba(255,190,80,0.3)", deco: "honey",
  },
  {
    id: "toxica", name: "Pântano Tóxico", tagline: "Borbulhando veneno",
    bg: ["#14330f", "#0c2209", "#041003"], agar: ["#245c1a", "#1a4712", "#0f2e0a"],
    bubble: "200,255,150", speckA: "170,255,110", speckB: "255,255,140",
    rim: "rgba(215,255,190,0.5)", rimGlow: "rgba(140,255,80,0.28)", deco: "toxic",
  },
  {
    id: "vulcanica", name: "Placa Vulcânica", tagline: "Lava correndo sob o ágar",
    bg: ["#38120c", "#260b07", "#120402"], agar: ["#5c2414", "#471a0d", "#2e0f08"],
    bubble: "255,190,150", speckA: "255,160,90", speckB: "255,90,50",
    rim: "rgba(255,215,190,0.5)", rimGlow: "rgba(255,110,60,0.32)", deco: "lava",
  },
  {
    id: "abissal", name: "Abismo Violeta", tagline: "O fundo escuro da placa",
    bg: ["#1c1038", "#120a26", "#06030f"], agar: ["#33205c", "#261747", "#170e2e"],
    bubble: "215,195,255", speckA: "200,170,255", speckB: "140,255,240",
    rim: "rgba(225,210,255,0.5)", rimGlow: "rgba(160,110,255,0.32)", deco: "stars",
  },
];

// Map pools per difficulty (indexes into MAPS): calm places first, hostile
// ones as the difficulty climbs. One is drawn at random each run.
export const MAP_POOLS: number[][] = [
  [0, 1, 2, 3], // Normal: clássica, lagoa, jardim, glacial
  [1, 2, 4, 5], // Difícil: lagoa, jardim, colmeia, pântano
  [5, 4, 6, 7], // Pesadelo: pântano, colmeia, vulcânica, abismo
  [6, 7, 5, 4], // Inferno
  [7, 6, 5, 0], // Apocalipse (a clássica, corrompida pelo contexto)
  [7, 5, 6, 3], // Extinção: abismo, pântano, vulcânica, glacial
  [0, 7, 6, 5], // Fim da Evolução: a clássica vazia e o que sobrou
];

export function pickMap(difficulty: number): number {
  const pool = MAP_POOLS[Math.min(MAP_POOLS.length - 1, Math.max(0, difficulty))] ?? MAP_POOLS[0]!;
  return pool[Math.floor(rand() * pool.length)] ?? 0;
}

export const MUTATION_BY_ID = new Map(MUTATIONS.map((m) => [m.id, m]));

export interface SynergyDef {
  id: string;
  a: string;
  b: string;
  name: string;
  desc: string;
}

export const SYNERGIES: SynergyDef[] = [
  { id: "toxinas", a: "espinhos", b: "veneno", name: "Chuva de Toxinas", desc: "Espinhos envenenam em dobro e espalham toxina para vizinhos." },
  { id: "predador", a: "flagelo", b: "garra", name: "Predador Relâmpago", desc: "Seu impulso corta inimigos no caminho e a garra bate mais rápido em movimento." },
  { id: "tanque", a: "carapaca", b: "boca", name: "Tanque Devorador", desc: "Parte do dano bloqueado pela carapaça vira vida." },
  { id: "tempestade", a: "eletrico", b: "olho", name: "Tempestade Neural", desc: "Raios têm chance de atordoar e críticos soltam um raio extra." },
  { id: "fotossintese", a: "foto", b: "nucleo", name: "Fotossíntese Acelerada", desc: "Cada DNA absorvido cura um pouco; regeneração mais forte com DNA por perto." },
  { id: "enxame", a: "acido", b: "divisao", name: "Enxame Ácido", desc: "Suas mini-amebas também cospem ácido." },
  { id: "fortaleza", a: "carapaca", b: "membrana", name: "Fortaleza Viva", desc: "Vida máxima extra e inimigos que encostam ficam lentos." },
  { id: "cacador", a: "olho", b: "flagelo", name: "Caçador de Correnteza", desc: "Críticos te dão um surto de velocidade." },
  { id: "mergulho", a: "chifre", b: "asas", name: "Mergulho Furioso", desc: "A investida do chifre causa o dobro de dano e termina com surto de velocidade." },
  { id: "ferrao", a: "cauda", b: "veneno", name: "Ferrão Letal", desc: "A ferroada envenena três vezes mais forte e espalha veneno para os vizinhos." },
  { id: "aguaviva", a: "tentaculos", b: "eletrico", name: "Água-viva Elétrica", desc: "Os tentáculos dão choque: dano bem maior em quem fica preso neles." },
  { id: "vampiro", a: "presas", b: "boca", name: "Vampiro Primordial", desc: "Absorver e matar curam 35% a mais (ainda com teto por segundo)." },
  { id: "invisivel", a: "camaleao", b: "olho", name: "Predador Invisível", desc: "Invisível, quase todo golpe seu é crítico." },
  { id: "tardigrado", a: "patas", b: "carapaca", name: "Tardígrado Indestrutível", desc: "Empurrões não te movem, +2 de armadura e regeneração constante." },
  { id: "libelula", a: "asas", b: "foto", name: "Libélula Solar", desc: "Desviar de um golpe te cura e te dá um surto de velocidade." },
  { id: "gosmaacida", a: "gosma", b: "acido", name: "Gosma Ácida", desc: "A poça de gosma causa 55% mais dano." },
  { id: "coracao", a: "cura", b: "foto", name: "Coração Verde", desc: "Sua cura também cura metade no parceiro e recarrega um pouco mais rápido." },
  { id: "bolhafortaleza", a: "escudo", b: "membrana", name: "Bolha Fortaleza", desc: "A bolha absorve 60% mais e devolve dano a quem encosta." },
  { id: "erico", a: "onda", b: "espinhos", name: "Eriço Sônico", desc: "O rugido dispara espinhos: dano extra em tudo ao redor." },
  { id: "polvo", a: "tentaculos", b: "garra", name: "Polvo Lutador", desc: "A garra bate bem mais rápido em quem está preso nos tentáculos." },
  { id: "solar", a: "orbita", b: "divisao", name: "Sistema Solar Vivo", desc: "Amebinhas orbitais e mini-amebas causam 60% mais dano." },
  { id: "quatrobracos", a: "braco", b: "garra", name: "Quatro Braços", desc: "Socos e garras bem mais rápidos e fortes." },
  { id: "tempestadefogo", a: "fogo", b: "vento", name: "Tempestade de Fogo", desc: "A rajada de vento incendeia todo mundo e a aura de fogo cresce." },
  { id: "ondaglacial", a: "gelo", b: "onda", name: "Onda Glacial", desc: "O rugido sônico congela os inimigos atingidos." },
  { id: "olhomorte", a: "laser", b: "olho", name: "Olho da Morte", desc: "O laser causa 60% mais dano e derrete armaduras." },
  { id: "campominado", a: "mina", b: "gosma", name: "Campo Minado Venenoso", desc: "Ovos que explodem deixam uma poça de veneno no chão." },
  { id: "tempestadeperfeita", a: "chuva", b: "eletrico", name: "Tempestade Perfeita", desc: "Cada meteoro solta um raio que salta entre inimigos." },
  { id: "emboscada", a: "lingua", b: "boca", name: "Predador de Emboscada", desc: "A língua causa o dobro de dano e absorver devolve mais vida." },
  { id: "jardim", a: "flor", b: "foto", name: "Jardim Primordial", desc: "Regeneração 30% mais forte e borboletas também curam seu parceiro." },
  { id: "fortalezaespelhada", a: "espelho", b: "carapaca", name: "Fortaleza Espelhada", desc: "O dano devolvido pelo espelho aumenta 60%." },
  { id: "colosso", a: "gigante", b: "membrana", name: "Colosso", desc: "Vida máxima extra e empurrões quase não te movem." },
  { id: "sortevampira", a: "sorte", b: "presas", name: "Sorte Vampírica", desc: "Críticos curam 30% a mais e moedas vêm em quantidade maior." },
  { id: "bolhasprotetoras", a: "bolha", b: "escudo", name: "Bolhas Protetoras", desc: "Bolhas que estouram reforçam sua bolha protetora." },
  { id: "bumerangueveloz", a: "bumerangue", b: "flagelo", name: "Bumerangue Veloz", desc: "O espinho voa mais rápido, volta antes e fura mais forte." },
  { id: "tempestadealada", a: "nuvem", b: "asas", name: "Tempestade Alada", desc: "A nuvem fulmina bem mais rápido." },
  { id: "cascaerico", a: "casca", b: "espinhos", name: "Casca de Eriço", desc: "A explosão da casca dispara espinhos: dano bem maior." },
  { id: "furiagigante", a: "furia", b: "gigante", name: "Fúria do Colosso", desc: "Durante a fúria, você cresce e absorve encostando o dobro." },
  { id: "vorticegelo", a: "vortice", b: "gelo", name: "Vórtice Glacial", desc: "Inimigos sugados pelo vórtice congelam." },
];

export function activeSynergies(muts: Record<string, number>): SynergyDef[] {
  return SYNERGIES.filter((s) => (muts[s.a] ?? 0) > 0 && (muts[s.b] ?? 0) > 0);
}

// ---- mega atualização: afixos, cepas, modificadores, eventos ----
// Tudo que a comunidade do gênero pede contra repetição/autopiloto e
// RNG sem piedade, adaptado à placa: elite com afixo visível, evento
// de Petri com risco/recompensa entre hordas, escolha de rumo no fim,
// reroll/banir/pity nas escolhas e cepa inicial que muda a run.

export interface EliteAffixDef {
  id: string;
  name: string;
  icon: string;
  color: string;
  desc: string;
  tip: string;
}
export const ELITE_AFFIXES: EliteAffixDef[] = [
  { id: "veloz", name: "Veloz", icon: "💨", color: "#38c8ff", desc: "Corre 38% mais rápido, mas tem menos vida.", tip: "Dano em área e lentidão seguram ele; não tente fugir em linha reta." },
  { id: "blindado", name: "Blindado", icon: "🛡️", color: "#d8b48a", desc: "Casca dura: dano direto rende metade. Veneno e fogo furam.", tip: "Traga dano contínuo ou foque nele com tudo de uma vez." },
  { id: "explosivo", name: "Explosivo", icon: "💣", color: "#ff9a3c", desc: "Explode ao morrer, machucando você e a horda.", tip: "Mate de longe ou saia do raio quando ele estiver caindo." },
  { id: "regenerador", name: "Regenerador", icon: "💚", color: "#3ce88a", desc: "Recupera vida sem parar enquanto estiver vivo.", tip: "Dano concentrado vence a regeneração; dano pingado, não." },
  { id: "divisor", name: "Divisor", icon: "🫧", color: "#e8a8ff", desc: "Ao morrer, se divide em dois menores.", tip: "Guarde um dano em área para a família inteira." },
  { id: "atirador", name: "Atirador", icon: "🎯", color: "#ff5c5c", desc: "Cospe leques de esporos mesmo se a espécie não atira.", tip: "Não corra em linha reta; avance em zigue-zague." },
];
export const ELITE_AFFIX_BY_ID = new Map(ELITE_AFFIXES.map((a) => [a.id, a]));

// Absorver muito um bicho aumenta a chance da mutação "dele" aparecer:
// caçar a espécie certa vira estratégia de build (DNA como verbo).
export const HUNT_POWER: Partial<Record<EnemyKind, string>> = {
  bacteria: "boca", virus: "espinhos", paramecio: "flagelo",
  sanguessuga: "presas", fantasma: "camaleao", aguaviva: "eletrico",
  nk: "acido", caracol: "carapaca", fungo: "gosma", protetor: "escudo",
  hidra: "divisao", artilheiro: "chuva", rotifero: "vortice",
  bacteriofago: "asas", esporo: "mina", lampreia: "cauda",
  medusa: "tentaculos", salamandra: "fogo", espectro: "olho",
  incubadora: "divisao", fujao: "lingua", pavio: "mina",
  ourico: "espinhos", escaravelho: "chifre", kraken: "tentaculos",
  serafim: "cura",
};

// Modificadores permanentes da run (eventos, rumo, cepa, desafios).
export interface RunMods {
  dmgMul: number;
  hpMul: number;
  hpAdd: number;
  speedMul: number;
  armorAdd: number;
  critAdd: number;
  regenAdd: number;
  lifestealAdd: number;
  magnetMul: number;
  xpMul: number;
  rangeMul: number;
  dashMul: number;
  dodgeAdd: number;
  rewardMul: number;
  familyMul: Record<string, number>;
}
export function freshMods(): RunMods {
  return {
    dmgMul: 1, hpMul: 1, hpAdd: 0, speedMul: 1, armorAdd: 0, critAdd: 0,
    regenAdd: 0, lifestealAdd: 0, magnetMul: 1, xpMul: 1, rangeMul: 1,
    dashMul: 1, dodgeAdd: 0, rewardMul: 1, familyMul: {},
  };
}

// ---- Absorver e virar: famílias de DNA por tipo de dano ----
// Bicho morto solta DNA da família dele (cor própria). Encher a
// barrinha de uma família abre a evolução com carta daquela família.
// Até 4 poderes absorvidos por run (fora o poder/ativa do personagem
// e o poder lendário de chefão); fusão de dois no máximo libera espaço.
export type FamilyId = "perto" | "longe" | "explosao" | "elemental" | "continuo";
export interface FamilyDef {
  id: FamilyId;
  name: string;
  icon: string;
  color: string;
  desc: string;
}
export const FAMILIES: FamilyDef[] = [
  { id: "perto", name: "Físico de perto", icon: "🐾", color: "#ff8a5c", desc: "Mordida, garra e bote dos caçadores. Dano alto, alcance curto." },
  { id: "longe", name: "Físico de longe", icon: "🎯", color: "#38c8ff", desc: "Tiro e ferrão dos atiradores. Dano médio, alcance grande." },
  { id: "explosao", name: "Explosão", icon: "💥", color: "#ffb84d", desc: "Área pesada e lenta dos pavios e bombardeiros." },
  { id: "elemental", name: "Elemental", icon: "🔮", color: "#c792ff", desc: "Fogo, gelo, raio e ácido: dano com efeito." },
  { id: "continuo", name: "Contínuo", icon: "☠️", color: "#7ee83c", desc: "Veneno, aura e enxame: derrete quem fica perto." },
];
export const FAMILY_BY_ID = new Map(FAMILIES.map((f) => [f.id, f]));
export const MAX_ABSORBED_POWERS = 4;

// Família de cada espécie: o DNA que ela solta e o tempero do poder.
export const ENEMY_FAMILY: Record<string, FamilyId> = {
  bacteria: "perto", virus: "perto", paramecio: "perto", sanguessuga: "continuo",
  fantasma: "perto", nk: "longe", fujao: "longe", medusa: "longe",
  artilheiro: "explosao", pavio: "explosao", esporo: "explosao", fungo: "explosao",
  aguaviva: "elemental", salamandra: "elemental", serafim: "elemental",
  bacteriofago: "elemental", espectro: "elemental", lampreia: "longe",
  caracol: "perto", escaravelho: "perto", ourico: "perto", protetor: "perto",
  hidra: "continuo", incubadora: "continuo", rotifero: "continuo", kraken: "continuo",
  boss: "elemental",
};
// Espécies "tanque" (apetite do Brutus rende mais nelas).
export const TANK_SPECIES = ["caracol", "escaravelho", "ourico", "protetor", "rotifero", "incubadora", "kraken"];

// Família de cada poder absorvível (mutações antigas viraram poderes
// absorvidos que orbitam o personagem; nada grudado no corpo).
export const POWER_FAMILY: Record<string, FamilyId> = {
  garra: "perto", braco: "perto", boca: "perto", chifre: "perto", lingua: "perto",
  espinhos: "perto", carapaca: "perto", membrana: "perto", gigante: "perto",
  patas: "perto", flagelo: "perto", asas: "longe", olho: "longe", acido: "longe",
  bumerangue: "longe", bolha: "longe", laser: "longe", cauda: "longe",
  mina: "explosao", chuva: "explosao", casca: "explosao", explosao: "explosao",
  eletrico: "elemental", fogo: "elemental", gelo: "elemental", vento: "elemental",
  nuvem: "elemental", zero: "elemental", vortice: "elemental", onda: "elemental",
  veneno: "continuo", tentaculos: "continuo", divisao: "continuo", orbita: "continuo",
  presas: "continuo", gosma: "continuo", enxame: "continuo", camaleao: "continuo",
  nucleo: "elemental", foto: "continuo", flor: "continuo", espelho: "elemental",
  adrenalina: "perto", sorte: "elemental", cura: "continuo", escudo: "perto",
  salto: "longe", furia: "perto",
};
export function powerFamily(id: string): FamilyId {
  return POWER_FAMILY[id] ?? "perto";
}

// Aura de resistência ALEATÓRIA (nunca fixa por espécie): elite, alguns
// bichos e chefão podem vir com aura; ela corta 45% daquele tipo.
// Dano contínuo fura qualquer aura — sempre existe resposta na build.
export type AuraId = "fisico" | "elemental" | "explosao";
export const AURAS: { id: AuraId; name: string; icon: string; color: string }[] = [
  { id: "fisico", name: "Aura física", icon: "🛡️", color: "#ff8a5c" },
  { id: "elemental", name: "Aura elemental", icon: "🔮", color: "#c792ff" },
  { id: "explosao", name: "Aura explosiva", icon: "💥", color: "#ffb84d" },
];
export function auraResists(aura: string | null | undefined, family: FamilyId): boolean {
  if (!aura) return false;
  if (aura === "fisico") return family === "perto" || family === "longe";
  if (aura === "elemental") return family === "elemental";
  if (aura === "explosao") return family === "explosao";
  return false;
}

// Fusão: dois poderes no nível máximo viram um poder novo com nome
// próprio, +30% de dano nos dois e um espaço liberado.
export interface FusionDef {
  id: string;
  a: string;
  b: string;
  name: string;
  icon: string;
  color: string;
  desc: string;
}
export const FUSIONS: FusionDef[] = [
  { id: "bomba-teleguiada", a: "mina", b: "acido", name: "Bomba Teleguiada", icon: "🎯", color: "#ffb84d", desc: "Pavio + NK: as bombas perseguem o alvo. Os dois poderes causam +30% e liberam um espaço." },
  { id: "tempestade-viva", a: "chuva", b: "nuvem", name: "Tempestade Viva", icon: "⛈️", color: "#ffe14d", desc: "Meteoro e nuvem viram uma tempestade só: +30% nos dois e um espaço liberado." },
  { id: "predador-absoluto", a: "garra", b: "braco", name: "Predador Absoluto", icon: "🦾", color: "#ff8a5c", desc: "Garra e braço fundidos num arsenal de perto: +30% nos dois e um espaço liberado." },
  { id: "sol-negro", a: "fogo", b: "gelo", name: "Sol Negro", icon: "🌑", color: "#c792ff", desc: "Fogo e gelo no mesmo corpo: +30% nos dois e um espaço liberado." },
  { id: "colonia-real", a: "divisao", b: "orbita", name: "Colônia Real", icon: "👑", color: "#2ee6a8", desc: "Mini-amebas e orbitais viram uma colônia: +30% nos dois e um espaço liberado." },
  { id: "olho-do-caos", a: "laser", b: "olho", name: "Olho do Caos", icon: "👁️", color: "#ff4d6d", desc: "O laser enxerga o ponto fraco de tudo: +30% nos dois e um espaço liberado." },
  { id: "pantano-vivo", a: "veneno", b: "gosma", name: "Pântano Vivo", icon: "🐸", color: "#7ee83c", desc: "Veneno e gosma derretem a placa: +30% nos dois e um espaço liberado." },
  { id: "fortaleza-errante", a: "carapaca", b: "escudo", name: "Fortaleza Errante", icon: "🏰", color: "#d8b48a", desc: "Carapaça e bolha viram fortaleza: +30% nos dois e um espaço liberado." },
  { id: "ferrao-real", a: "cauda", b: "veneno", name: "Ferrão Real", icon: "🦂", color: "#ff9a3c", desc: "Ferrão envenenado de rei: +30% nos dois e um espaço liberado." },
  { id: "furia-primordial-fusao", a: "furia", b: "gigante", name: "Colosso Furioso", icon: "🔥", color: "#ff5c5c", desc: "Fúria em corpo de colosso: +30% nos dois e um espaço liberado." },
];
export const FUSION_BY_ID = new Map(FUSIONS.map((f) => [f.id, f]));

// Poder lendário de cada chefão absorvido (fora dos 4 espaços).
export const BOSS_POWERS: { powerId: string; name: string; desc: string }[] = [
  { powerId: "chuva", name: "Rajada do Mafioso", desc: "Absorveu o Macrófago: chuva de meteoros lendária, fora dos 4 espaços." },
  { powerId: "lingua", name: "Gancho do Pirata", desc: "Absorveu o Leviatã: gancho que puxa a presa, fora dos 4 espaços." },
  { powerId: "divisao", name: "Enxame da Rainha", desc: "Absorveu a Matriarca: enxame de filhotinhas, fora dos 4 espaços." },
  { powerId: "fogo", name: "Fúria do Rei do Caos", desc: "Absorveu o Devorador: aura de fogo do caos, fora dos 4 espaços." },
];

// Personagens jogáveis (as antigas cepas): cada um com nome, cara,
// corpo e passiva própria — a run nasce diferente desde a horda 1.
// Ids, ordem, passivas e desbloqueios são os mesmos de antes.
export interface StrainDef {
  id: string;
  // Nome próprio do personagem (a antiga "cepa" virou gente com cara).
  name: string;
  // Título/classe que combina com a passiva.
  title: string;
  // Personalidade em uma frase, pro card de seleção.
  personality: string;
  icon: string;
  color: string;
  desc: string;
  startPower: string | null;
  // Personagem (não classe): ataque básico, passivinha, ativa própria,
  // apetite (família de DNA que rende mais), ponto fraco (família que
  // digere mal) e fome (teto de DNA de família absorvido por horda).
  basicName: string;
  basicDesc: string;
  passiveName: string;
  passiveDesc: string;
  activeId: string;
  appetiteFamily: FamilyId | null;
  appetiteMul: number;
  weakFamily: FamilyId | null;
  weakMul: number;
  hunger: number;
  debuffDesc: string;
  // Silhueta reserva desenhada por código em render.ts (antes do atlas
  // carregar): largura do corpo,
  // tamanho do braço, sobrancelha, presas, orelhas, espinhos, filhotes.
  shape: {
    bulk: number;
    arm: number;
    brow: number;
    fangs: number;
    ears: boolean;
    spikes: boolean;
    minis: number;
    shard: boolean;
    tuft: boolean;
  };
}
export const STRAINS: StrainDef[] = [
  { id: "classica", name: "Gronk", title: "O Equilibrado", personality: "O clássico da placa. Faz de tudo bem, sem frescura.", icon: "🫧", color: "#63e62e", desc: "Sem regra extra: o personagem de sempre, bom pra aprender a placa.", startPower: null, basicName: "Mordida Clássica", basicDesc: "Absorve encostando, equilibrado em tudo.", passiveName: "Digestão Equilibrada", passiveDesc: "+10% de DNA de todas as famílias.", activeId: "onda", appetiteFamily: null, appetiteMul: 1.1, weakFamily: null, weakMul: 1, hunger: 120, debuffDesc: "Sem ponto fraco — e sem especialidade.", shape: { bulk: 1, arm: 1, brow: 1, fangs: 1, ears: false, spikes: false, minis: 0, shard: false, tuft: true } },
  { id: "tanque", name: "Brutus", title: "O Tanque", personality: "Paredão de músculo. Segura a linha e nem pisca.", icon: "🧱", color: "#38c8ff", desc: "Nasce com Carapaça: +30% de vida, +2 de armadura extra e +5% de dano, mas nada 3% mais devagar.", startPower: "carapaca", basicName: "Cabeçada de Carapaça", basicDesc: "Encosta pesado: dano de perto +10%.", passiveName: "Paredão", passiveDesc: "DNA de bicho tanque rende +60%; carapaça alta.", activeId: "escudo", appetiteFamily: "perto", appetiteMul: 1.5, weakFamily: "longe", weakMul: 0.55, hunger: 95, debuffDesc: "Digere mal DNA de atirador e é lento.", shape: { bulk: 1.22, arm: 1.45, brow: 1.3, fangs: 0, ears: false, spikes: false, minis: 0, shard: false, tuft: false } },
  { id: "predadora", name: "Vex", title: "O Predador", personality: "Magro, rápido e sem piedade. Sorri antes de morder.", icon: "🐾", color: "#ff5c3c", desc: "Nasce com Garra: +12% de dano e +6% de velocidade, mas -8% de vida.", startPower: "garra", basicName: "Mordida Predadora", basicDesc: "Dano de perto +18%, crítico afiado.", passiveName: "Instinto de Caça", passiveDesc: "DNA físico de perto rende +65%.", activeId: "furia", appetiteFamily: "perto", appetiteMul: 1.65, weakFamily: "elemental", weakMul: 0.5, hunger: 135, debuffDesc: "Digere mal DNA elemental (mágico): rende metade; vida baixa.", shape: { bulk: 0.86, arm: 0.9, brow: 1.15, fangs: 2, ears: false, spikes: true, minis: 0, shard: false, tuft: false } },
  { id: "enxame", name: "Murk", title: "O Enxame", personality: "Pequeno sozinho. Perigoso em grupo — e ele traz o grupo.", icon: "🐜", color: "#c792ff", desc: "Nasce com Divisão Celular: mini-amebas desde o começo e +20% de ímã de DNA, mas -8% de vida.", startPower: "divisao", basicName: "Mordidinhas em Grupo", basicDesc: "Filhotinhos mordem junto e herdam parte dos atributos.", passiveName: "Colônia Faminta", passiveDesc: "DNA contínuo/enxame rende +60%; ímã maior.", activeId: "enxame", appetiteFamily: "continuo", appetiteMul: 1.6, weakFamily: "explosao", weakMul: 0.55, hunger: 140, debuffDesc: "Digere mal DNA explosivo; vida baixa.", shape: { bulk: 1.05, arm: 0.95, brow: 1, fangs: 1, ears: false, spikes: false, minis: 3, shard: false, tuft: true } },
  { id: "vampira", name: "Noctis", title: "O Vampiro", personality: "Frio, preciso e sempre com fome. Se alimenta de quem encosta.", icon: "🩸", color: "#e8e4f4", desc: "Nasce com Presas: rouba vida ao bater e ao absorver, mas -6% de vida.", startPower: "presas", basicName: "Mordida Drenadora", basicDesc: "Dano contínuo +12% e rouba vida (com teto).", passiveName: "Sede Noturna", passiveDesc: "DNA de veneno/contínuo rende +55%.", activeId: "gosma", appetiteFamily: "continuo", appetiteMul: 1.55, weakFamily: "perto", weakMul: 0.6, hunger: 115, debuffDesc: "Digere mal DNA físico de perto; vida menor.", shape: { bulk: 0.98, arm: 1, brow: 0.9, fangs: 2, ears: true, spikes: false, minis: 0, shard: false, tuft: true } },
  // Personagem raro da lojinha de Fragmentos 🔮 (desbloqueio permanente;
  // quem já tinha a cepa mantém a Astra desbloqueada).
  { id: "primordial", name: "Astra", title: "A Primordial", personality: "Nasceu antes da placa ter nome. Carrega um fragmento do começo.", icon: "🔮", color: "#c792ff", desc: "Personagem rara dos Fragmentos: nasce com Núcleo, +8% de dano, +8% de vida e +10% de essência no fim, mas nada 5% mais devagar.", startPower: "nucleo", basicName: "Toque Primordial", basicDesc: "Dano elemental +18%.", passiveName: "Memória do Começo", passiveDesc: "DNA elemental rende +65% e +10% de essência.", activeId: "zero", appetiteFamily: "elemental", appetiteMul: 1.65, weakFamily: "perto", weakMul: 0.55, hunger: 110, debuffDesc: "Digere mal DNA físico de perto; nada mais devagar.", shape: { bulk: 1, arm: 1.05, brow: 1, fangs: 1, ears: false, spikes: false, minis: 0, shard: true, tuft: false } },
];
// Nome novo da mesma lista: cepa virou personagem.
export const CHARACTERS = STRAINS;

// Desafios opt-in (modificadores): dificuldade interessante, não só
// número inflado — e pagam essência extra no fim.
export interface ModifierDef {
  id: string;
  name: string;
  icon: string;
  color: string;
  desc: string;
  essenceBonus: number;
}
export const MODIFIERS: ModifierDef[] = [
  { id: "sem-loja", name: "Sem Lojinha", icon: "🚫", color: "#ffc24d", desc: "Nada de passivas entre hordas. Em troca: +65% de DNA, +16% de dano e de vida, raridade alta aparece bem mais e o pity anda rápido.", essenceBonus: 0.45 },
  { id: "chefao-duplo", name: "Chefão Duplo", icon: "👹", color: "#ff4d8d", desc: "Dois chefões de uma vez nas hordas de chefão (cada um um pouco mais fraco, mas juntos bem mais duros).", essenceBonus: 0.22 },
  { id: "divisao-geral", name: "Divisão Geral", icon: "🫧", color: "#e8a8ff", desc: "Bichos têm chance de se dividir em dois ao morrer (os filhos valem pouca recompensa). A placa nunca esvazia.", essenceBonus: 0.1 },
  { id: "vidro", name: "Ameba de Vidro", icon: "💎", color: "#8ad8ff", desc: "Você causa +42% de dano, mas tem só 62% da vida. Recompensas +15%.", essenceBonus: 0.25 },
];
export const MODIFIER_BY_ID = new Map(MODIFIERS.map((m) => [m.id, m]));

// Sinais do coop (emotes + ping): comunicação rápida sem chat. Acenar e
// comemorar aparecem numa bolha sobre a ameba; perigo e "vem aqui"
// marcam um ponto da placa (na frente de quem chamou) com anel pulsante
// e seta na borda da tela dos parceiros. Viajam no input (com seq, pra
// não repetir) e voltam no snapshot — valem no coop do Space (polling)
// e no servidor autoritativo da standalone, sem tocar no equilíbrio.
export type SignalKind = "aceno" | "comemorar" | "perigo" | "aqui";
export interface SignalDef {
  id: SignalKind;
  icon: string;
  label: string;
  color: string;
  ping: boolean; // true = marca ponto no mapa; false = bolha de emote
}
export const SIGNAL_DEFS: SignalDef[] = [
  { id: "aceno", icon: "👋", label: "Acenar", color: "#2ee6a8", ping: false },
  { id: "comemorar", icon: "🎉", label: "Comemorar", color: "#ffc24d", ping: false },
  { id: "perigo", icon: "⚠️", label: "Perigo aqui!", color: "#ff5c5c", ping: true },
  { id: "aqui", icon: "📍", label: "Vem aqui!", color: "#38c8ff", ping: true },
];
export const SIGNAL_BY_ID = new Map(SIGNAL_DEFS.map((d) => [d.id, d]));
export const SIGNAL_COOLDOWN = 1.2; // anti-spam: 1 sinal a cada 1,2s
export interface CoopSignal {
  player: number;
  kind: SignalKind;
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

// Eventos de Petri (entre hordas) e escolhas de rumo (fim da run):
// decisão com risco/recompensa até o fim, pra build fechada não virar
// piloto automático esperando o timer.
export interface PetriEventDef {
  id: string;
  kind: "petri" | "rumo";
  icon: string;
  name: string;
  desc: string;
  color: string;
}
export const PETRI_EVENTS: PetriEventDef[] = [
  { id: "nutriente-risco", kind: "petri", icon: "🧪", name: "Nutriente Arriscado", desc: "Perde 15% da vida máxima, mas ganha +8% de dano pelo resto da partida.", color: "#ff8a5c" },
  { id: "antibiotico", kind: "petri", icon: "💊", name: "Antibiótico", desc: "A próxima horda vem 18% mais dura e rápida — e paga +45% de moedas e DNA.", color: "#38c8ff" },
  { id: "divisao-evento", kind: "petri", icon: "🫧", name: "Divisão Celular", desc: "Ganha +1 nível de Divisão Celular (ou Órbita) e recupera 12% da vida.", color: "#e8a8ff" },
  { id: "mutagenico", kind: "petri", icon: "☢️", name: "Mutagênico Instável", desc: "Uma evolução aleatória sobe de nível na hora, mas sua vida máxima cai 6%.", color: "#a8e83c" },
  { id: "placa-dourada", kind: "petri", icon: "🪙", name: "Placa Dourada", desc: "Moedas na hora pra lojinha — mas a próxima horda traz 25% mais bichos.", color: "#ffc24d" },
  { id: "banho-nutriente", kind: "petri", icon: "🛁", name: "Banho de Nutrientes", desc: "Recupera 45% da vida, ganha 1 banimento de volta e a próxima escolha garante épico+.", color: "#3ce88a" },
  { id: "rumo-predadora", kind: "rumo", icon: "🐾", name: "Rumo: Predadora", desc: "+28% de dano e +1 de Garra, mas -12% de vida máxima. Mata antes de apanhar.", color: "#ffb84d" },
  { id: "rumo-colosso", kind: "rumo", icon: "🧱", name: "Rumo: Colosso", desc: "+35% de vida máxima, +4 de armadura e +1 de Carapaça, mas -8% de velocidade.", color: "#d8b48a" },
  { id: "rumo-enxame", kind: "rumo", icon: "🐜", name: "Rumo: Enxame", desc: "+2 de Divisão Celular e +1 de Órbita, mas -6% de dano. Você vira uma colônia.", color: "#e8a8ff" },
  { id: "rumo-vampira", kind: "rumo", icon: "🩸", name: "Rumo: Vampira", desc: "Roubo de vida forte, +0,5 de regeneração e +1 de Presas, mas -6% de vida máxima.", color: "#ff4d6d" },
  { id: "rumo-relampago", kind: "rumo", icon: "⚡", name: "Rumo: Relâmpago", desc: "+16% de velocidade, impulso recarrega 25% mais rápido, +8% de crítico e +1 de Flagelo.", color: "#ffe14d" },
  { id: "rumo-toxina", kind: "rumo", icon: "🧪", name: "Rumo: Toxina", desc: "+2 de Veneno, +1 de Espinhos e +10% de dano. A placa inteira derrete.", color: "#a8e83c" },
];
export const PETRI_EVENT_BY_ID = new Map(PETRI_EVENTS.map((e) => [e.id, e]));

export interface PendingEvent {
  player: number;
  kind: "petri" | "rumo";
  options: string[];
}

// Anti-frustração de RNG: reroll e banimento por run, com preço claro.
export const FREE_CHOICE_REROLLS = 2;
export const MAX_BANS = 3;
export const PITY_LIMIT = 5;
export const SHOP_PITY_LIMIT = 4;
export function choiceRerollPrice(used: number, bonusFree = 0): number {
  const free = FREE_CHOICE_REROLLS + Math.max(0, bonusFree);
  if (used < free) return 0;
  return 45 + (used - free) * 40;
}

export interface Player {
  idx: number;
  name: string;
  skin: number;
  accessory: string | null;
  // 🪙 moedas da run: só valem dentro da partida.
  coinsRun: number;
  // 💰 moedas da loja ganhas nesta run (por horda vencida): creditadas
  // na carteira permanente no fim, com teto anti-farm.
  shopCoinsRun: number;
  // Cargas da lojinha de Fragmentos aplicadas nesta run.
  bonusBans: number;
  bonusChoiceRerolls: number;
  unlocked: string[];
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  hp: number;
  maxHp: number;
  level: number;
  xp: number;
  xpNext: number;
  muts: Record<string, number>;
  actives: Record<string, number>;
  activeCds: Record<string, number>;
  // Shop passives (stat boosts) and between-wave readiness.
  passives: Record<string, number>;
  // As 3 passivas sorteadas pra este jogador na lojinha atual e quantas
  // vezes ele já roletou nesta horda (a 1ª roleta é grátis).
  shopOffers: string[];
  shopRerolls: number;
  // Talentos permanentes (árvore de talentos): id -> nível, vindos do
  // progresso salvo do jogador. Valem em toda partida, pra sempre.
  talents: Record<string, number>;
  secondChanceUsed: boolean;
  ready: boolean;
  shieldHp: number;
  shieldT: number;
  invisT: number;
  camoT: number;
  stingT: number;
  dashCd: number;
  dashT: number;
  hurtT: number;
  down: boolean;
  reviveP: number;
  swipeT: number;
  spitT: number;
  zapT: number;
  speedSurgeT: number;
  announcedSynergies: string[];
  // Teto de roubo de vida: uma reserva que enche só ~0,9% da vida máxima
  // por segundo (menos ainda nas dificuldades altas). Sem isso, build de
  // vampirismo em horda densa curava mais rápido do que qualquer bicho
  // conseguia bater (imortal) — foi o que quebrou o Pesadelo.
  lifestealPool: number;
  // Generic per-power cooldowns for the newer mutations.
  timers: Record<string, number>;
  buffT: number;
  // Powers picked in recent runs (down-weighted) and options recently
  // offered but not picked (rested for a couple of level-ups), so runs
  // stop repeating the same build over and over.
  avoid: string[];
  seenCd: Record<string, number>;
  // Escolhas de evolução ganhas e ainda não mostradas (level-ups
  // acumulados ou entrada no meio da partida): viram uma tela de
  // escolha por vez, sorteada na hora de mostrar — assim a opção
  // seguinte já enxerga o poder que você acabou de pegar.
  queuedChoices: number;
  // Jogador desconectado/saiu (só o servidor standalone marca): a ameba
  // continua no level do grupo, mas não divide o XP de quem ficou.
  away: boolean;
  // Mega atualização: cepa inicial, modificadores da run (eventos,
  // rumo, desafios), anti-RNG (banidos, rerolls, pity), caça por
  // espécie (absorver bicho atrai a mutação dele) e dano por poder
  // pra tela de fim de run.
  strain: number;
  mods: RunMods;
  banned: string[];
  choiceRerollsUsed: number;
  bansUsed: number;
  pity: number;
  shopPity: number;
  hunt: Record<string, number>;
  dmgByPower: Record<string, number>;
  colonyT: number;
  // Sinais do coop: último seq aplicado (dedupe) e cooldown anti-spam.
  signalSeq: number;
  signalCdT: number;
  // Absorver e virar: barrinhas de DNA por família, fome da horda,
  // fusões feitas, poderes de chefão e espécie mais absorvida.
  familyDna: Record<string, number>;
  familyChoices: Record<string, number>;
  absorbedWave: number;
  fusions: string[];
  bossPowers: string[];
  pendingFamily: string | null;
  speciesAbsorbed: Record<string, number>;
  huntSeq: number;
}

export type EnemyKind =
  | "bacteria" | "virus" | "paramecio" | "fungo" | "nk" | "esporo" | "boss"
  | "caracol" | "aguaviva" | "sanguessuga" | "hidra" | "artilheiro"
  | "protetor" | "fantasma" | "rotifero" | "bacteriofago"
  // Espécies das dificuldades maiores (2 novas por dificuldade).
  // Append-only: snapshots coop transportam o índice nesta lista.
  | "ourico" | "lampreia" | "medusa" | "escaravelho"
  | "salamandra" | "espectro" | "kraken" | "serafim"
  // Anti-círculo: chocador parado, atirador fujão e kamikaze de pavio.
  | "incubadora" | "fujao" | "pavio";
export const ENEMY_KINDS: EnemyKind[] = [
  "bacteria", "virus", "paramecio", "fungo", "nk", "esporo", "boss",
  "caracol", "aguaviva", "sanguessuga", "hidra", "artilheiro",
  "protetor", "fantasma", "rotifero", "bacteriofago",
  "ourico", "lampreia", "medusa", "escaravelho",
  "salamandra", "espectro", "kraken", "serafim",
  "incubadora", "fujao", "pavio",
];

// Display names + the wave each species joins the dish. Waves are the
// pacing device now: something new shows up every couple of waves, all
// the way to the bacteriófago blinking in on wave 18.
export const ENEMY_NAMES: Record<EnemyKind, string> = {
  bacteria: "Bacilo, o Caçador",
  virus: "Virion Espinhoso, o Zigue-Zague",
  paramecio: "Paramécio, o Lançador",
  fungo: "Micélio, o Semeador",
  nk: "NK, a Sentinela",
  esporo: "Esporo, o Kamikaze",
  boss: "Chefão",
  caracol: "Gastropode, o Blindado",
  aguaviva: "Medusoide, a Elétrica",
  sanguessuga: "Hirudínea, a Drenadora",
  hidra: "Hidra, a Múltipla",
  artilheiro: "Balista, o Bombardeiro",
  protetor: "Escudo Dourado, o Guardião",
  fantasma: "Espectro Menor, o Silencioso",
  rotifero: "Rotífero, o Redemoinho",
  bacteriofago: "Fago, o Teleportador",
  ourico: "Equinoderme, o Espinhoso",
  lampreia: "Lampreia, a Cortante",
  medusa: "Cifomedusa, a do Abismo",
  escaravelho: "Coleóptero, o Tanque",
  salamandra: "Salamandra, a Ígnea",
  espectro: "Espectro Maior, o Faminto",
  kraken: "Kraken, o Colossal",
  serafim: "Serafim, o Corrompido",
  incubadora: "Ooteca, a Chocadora",
  fujao: "Fugitivo, o Atirador",
  pavio: "Pavio, o Detonador",
};

export const ENEMY_UNLOCK_WAVE: Record<EnemyKind, number> = {
  // A NK atiradora entra já na horda 2, mas rara e fraquinha no começo
  // (ver pickSpawnKind e o tiro dela): é pra fugir em linha reta deixar
  // de ser seguro desde cedo, sem virar chuva de tiros. A horda 8 é
  // quando ela aparece em formação de verdade.
  bacteria: 1, virus: 2, nk: 2, esporo: 3, paramecio: 3, sanguessuga: 4,
  fantasma: 6, aguaviva: 7, caracol: 9, fungo: 11,
  protetor: 12, hidra: 13, artilheiro: 14, rotifero: 16,
  bacteriofago: 18, boss: 5,
  ourico: 4, lampreia: 7, medusa: 8, escaravelho: 10,
  salamandra: 9, espectro: 12, kraken: 14, serafim: 16,
  pavio: 4, incubadora: 7, fujao: 9,
};

// Dificuldade mínima (índice em DIFFICULTIES) em que a espécie aparece:
// cada dificuldade acima do Normal ganha 2 bichos próprios, que continuam
// aparecendo nas seguintes.
export const ENEMY_MIN_DIFFICULTY: Record<EnemyKind, number> = {
  bacteria: 0, virus: 0, paramecio: 0, fungo: 0, nk: 0, esporo: 0, boss: 0,
  caracol: 0, aguaviva: 0, sanguessuga: 0, hidra: 0, artilheiro: 0,
  protetor: 0, fantasma: 0, rotifero: 0, bacteriofago: 0,
  ourico: 1, lampreia: 1, medusa: 2, escaravelho: 2,
  salamandra: 3, espectro: 3, kraken: 4, serafim: 4,
  incubadora: 0, fujao: 0, pavio: 0,
};

// Bestiário: o que cada bicho faz e como lidar com ele (menu compêndio).
export interface EnemyInfo {
  role: string;
  behavior: string;
  tip: string;
  color: string;
  // Acessório característico da espécie (personalidade + leitura visual).
  accessory: string;
}

export const ENEMY_INFO: Record<Exclude<EnemyKind, "boss">, EnemyInfo> = {
  bacteria: { role: "Caçadora básica", behavior: "Corta seu caminho mirando onde você vai estar e dá um bote depois de tremer com um !. Se você foge, ela acelera atrás.", tip: "Mude de direção na hora do bote e absorva encostando — ela é o lanche da placa.", color: "#ff8a5c", accessory: "bandana vermelha de caçador" },
  virus: { role: "Veloz em zigue-zague", behavior: "Vem serpenteando, antecipa sua rota e dispara num dash quando chega perto.", tip: "Dano em área e espinhos punem o dash dele. Não corra em linha reta.", color: "#ff4d8d", accessory: "óculos de corrida de quem não anda reto" },
  esporo: { role: "Kamikaze", behavior: "Corre até você, arma o pavio e explode em área.", tip: "Mate de longe ou saia do raio quando ele tremer.", color: "#d8e8a0", accessory: "capacete com estrela" },
  paramecio: { role: "Investida longa", behavior: "Mira, treme e atravessa a placa numa investida rápida.", tip: "Ande de lado quando ele telegrafar; a investida passa reto.", color: "#c792ff", accessory: "faixa esportiva de velocista" },
  sanguessuga: { role: "Drenadora", behavior: "Gruda em você, drena sua vida e se cura com ela. Bate bem rápido.", tip: "Impulso desgruda. Não deixe ela ficar colada.", color: "#c94d6d", accessory: "gravata-borboleta de jantar formal" },
  fantasma: { role: "Quase invisível", behavior: "Some de longe e só materializa quando já está mordendo.", tip: "Fique de olho na névoa e no minimapa; ele aparece ao tomar dano.", color: "#dff6ff", accessory: "cartola de cavalheiro invisível" },
  aguaviva: { role: "Pulso elétrico", behavior: "Flutua até perto e solta um pulso elétrico ao redor.", tip: "Saia do círculo quando ela tremer, ou mate antes do pulso.", color: "#8ad8ff", accessory: "fones de ouvido de alta tensão" },
  nk: { role: "Atiradora", behavior: "Aparece cedo, mas raramente: mantém distância e cospe esporos mirando onde você vai estar. Da horda 11, atira em leque de três.", tip: "Não corra em linha reta. Cerque ela: de perto, ela foge em vez de atirar.", color: "#ff5c5c", accessory: "boné virado laranja de atiradora" },
  caracol: { role: "Tanque blindado", behavior: "Lento e duríssimo: a casca corta dano direto pela metade.", tip: "Veneno, fogo e dano contínuo derretem a casca.", color: "#d8b48a", accessory: "elmo de cavaleiro sobre a casca" },
  fungo: { role: "Fábrica de esporos", behavior: "Solta esporos kamikaze sem parar e, ao morrer, libera mais três.", tip: "Priorize o fungo antes que a placa encha de esporos.", color: "#a8c686", accessory: "chapéu de palha de semeador" },
  protetor: { role: "Escudo dourado", behavior: "Protege todos os aliados num raio: eles tomam só 30% do dano direto.", tip: "Derrube o dourado primeiro — ou separe o grupo com vento e vórtice.", color: "#ffe14d", accessory: "medalha de guardião da placa" },
  hidra: { role: "Se divide", behavior: "Ao morrer, vira duas hidras menores, que viram esporos.", tip: "Dano em área resolve a família inteira de uma vez.", color: "#3ce8c8", accessory: "tiara de três cabeças" },
  artilheiro: { role: "Bombardeiro", behavior: "Fica longe e joga bombas com mira nas suas marcas vermelhas.", tip: "Nunca pare sobre a marca; avance em zigue-zague até ele.", color: "#ffb84d", accessory: "capacete de artilharia" },
  rotifero: { role: "Redemoinho vivo", behavior: "Um tanque que puxa você para a boca dele sem parar.", tip: "Impulso para sair do redemoinho e dano de longe para derrubar.", color: "#ff8ad8", accessory: "boia salva-vidas" },
  bacteriofago: { role: "Teleportador", behavior: "Pisca e reaparece do seu lado, pronto para morder.", tip: "Quando ele tremer, prepare o impulso: ele surge a um passo de você.", color: "#b8e83c", accessory: "antena com esfera de teletransporte" },
  ourico: { role: "Tanque de espinhos · Difícil+", behavior: "Casca de sílica que corta dano direto e um pulso de espinhos que empurra quem cerca.", tip: "Veneno e fogo furam a casca; não fique colado quando ele tremer.", color: "#b8c8d8", accessory: "óculos de proteção de sílica" },
  lampreia: { role: "Orbitadora veloz · Difícil+", behavior: "Gira ao seu redor em alta velocidade e atravessa você num dash cortante.", tip: "Espinhos, aura e dano em área punem quem orbita perto demais.", color: "#38c8ff", accessory: "faixa ninja cortante" },
  medusa: { role: "Atiradora do abismo · Pesadelo+", behavior: "Mantém distância e cospe leques de três esporos brilhantes.", tip: "Avance entre os leques; de perto ela recua e para de atirar.", color: "#a86bff", accessory: "coroa roxa do abismo" },
  escaravelho: { role: "Tanque de investida · Pesadelo+", behavior: "Carapaça duríssima e uma investida longa que atravessa a placa.", tip: "Dano contínuo derrete a carapaça; desvie de lado da investida.", color: "#3ce88a", accessory: "chifre dourado de tanque" },
  salamandra: { role: "Trilha de lava · Inferno+", behavior: "Nada rápido deixando poças de lava que queimam quem pisa.", tip: "Não persiga pelo rastro dela: corte caminho pela frente.", color: "#ff7a3c", accessory: "bandana de chamas" },
  espectro: { role: "Caçador espectral · Inferno+", behavior: "Some e reaparece ao seu lado já investindo, faminto.", tip: "Impulso no instante em que ele materializa; dano em área revela o truque.", color: "#c8b8ff", accessory: "capuz de caçador espectral" },
  kraken: { role: "Mini-chefão · Apocalipse", behavior: "Um tanque colossal que puxa você e martela tentáculos com marcas no chão.", tip: "Trate como chefão: saia das marcas, use o impulso contra a sucção.", color: "#ff4d6d", accessory: "chapéu de pirata colossal" },
  serafim: { role: "Curandeiro corrompido · Apocalipse", behavior: "Cura os aliados ao redor e solta anéis de esporos quando cercado.", tip: "Mate o serafim primeiro, senão a horda inteira se regenera.", color: "#fff3d6", accessory: "auréola quebrada" },
  pavio: { role: "Kamikaze de pavio", behavior: "Corre atrás de você com o pavio aceso: pisca cada vez mais rápido e explode em área quando o pavio acaba (ou logo depois de encostar).", tip: "Mate antes de explodir pra ficar com a recompensa — ou saia do raio e deixe ele explodir nos amigos dele.", color: "#ff9a3c", accessory: "pavio aceso soltando faísca" },
  incubadora: { role: "Chocadora parada", behavior: "Fica parada chocando filhotes sem parar. Se você ficar rodando no centro, a placa enche de bicho novo.", tip: "Vá até ela e derrube a mãe: os filhotes quase não valem DNA nem moeda, então farmar neles não compensa.", color: "#e8a8ff", accessory: "avental com filhotinhos no bolso" },
  fujao: { role: "Atirador covarde", behavior: "Atira de longe e foge de você pros cantos da placa, parando só pra atirar (e pra recuperar o fôlego).", tip: "Persiga e encurrale na borda: ele cansa, para pra atirar e é mais lento que você.", color: "#7ae0ff", accessory: "tênis de corrida e boné de fugitivo" },
};

const ENEMY_WEIGHT: Record<EnemyKind, number> = {
  bacteria: 30, virus: 22, esporo: 9, paramecio: 16, sanguessuga: 12,
  fantasma: 10, aguaviva: 10, nk: 11, caracol: 8, fungo: 8,
  protetor: 7, hidra: 8, artilheiro: 8, rotifero: 7, bacteriofago: 9,
  boss: 0,
  ourico: 7, lampreia: 9, medusa: 7, escaravelho: 6,
  salamandra: 8, espectro: 8, kraken: 4, serafim: 5,
  incubadora: 5.5, fujao: 7, pavio: 8,
};

// Themed waves: a composition bias + a banner line, so waves have an
// identity instead of being the same soup with bigger numbers.
const WAVE_THEMES: Record<number, { text: string; bias: Partial<Record<EnemyKind, number>> }> = {
  2: { text: "Eles já atiram: uma NK rara cospe de longe mirando sua rota. Não corra em linha reta!", bias: {} },
  4: { text: "Espinhos de sílica: ouriços blindados rolando pra cima de você!", bias: { ourico: 3, sanguessuga: 1.4 } },
  7: { text: "Correnteza cortante: lampreias orbitando em alta velocidade!", bias: { lampreia: 3, aguaviva: 1.5 } },
  3: { text: "Enxame faminto: vírus e esporos de todos os lados!", bias: { virus: 2.2, esporo: 2.4 } },
  6: { text: "Névoa fantasma: eles quase não aparecem... até morder.", bias: { fantasma: 3, sanguessuga: 1.5 } },
  8: { text: "Chuva de tiros: células NK e medusas do abismo em formação!", bias: { nk: 1.7, medusa: 2.0, virus: 1.3 } },
  9: { text: "Marcha blindada e trilha de lava! Veneno e fogo derretem as cascas.", bias: { caracol: 2.4, salamandra: 2.6, fungo: 1.4 } },
  12: { text: "Guarda dourada e espectros famintos: derrube os protetores primeiro!", bias: { protetor: 2.8, espectro: 2.6, nk: 1.6 } },
  13: { text: "Cabeças que se dividem: hidras por toda a placa!", bias: { hidra: 3, esporo: 1.6 } },
  14: { text: "Artilharia e tentáculos: não fique parado nas marcas vermelhas!", bias: { artilheiro: 2.8, kraken: 2.6, paramecio: 1.4 } },
  16: { text: "Redemoinhos e serafins: mate o curandeiro antes que a horda se regenere!", bias: { rotifero: 3, serafim: 2.8, aguaviva: 1.7 } },
  17: { text: "Caçada invisível: fantasmas e sanguessugas famintas.", bias: { fantasma: 2.6, sanguessuga: 2.2 } },
  18: { text: "Invasão dos fagos: eles piscam e aparecem do seu lado!", bias: { bacteriofago: 3.2, virus: 1.4 } },
  19: { text: "A placa inteira veio te pegar. Segura firme!", bias: { hidra: 1.7, artilheiro: 1.7, protetor: 1.7, rotifero: 1.7, bacteriofago: 1.7 } },
  10: { text: "Incubadoras chocando e fujões atirando dos cantos: nada de ficar rodando no centro!", bias: { incubadora: 2.6, fujao: 2.2, pavio: 1.6 } },
  15: { text: "Pavios acesos por todo lado: mate antes de explodir ou saia do raio!", bias: { pavio: 2.8, incubadora: 1.8, fujao: 1.8 } },
};

export interface Enemy {
  // Stable id so a guest can match the same enemy across snapshots and
  // glide it smoothly instead of teleporting whenever the list shifts.
  id?: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  r: number;
  speed: number;
  dmg: number;
  xp: number;
  touchCd: number;
  poisonT: number;
  poisonDps: number;
  // Quem aplicou o DoT (crédito de kill e dano por poder no fim da run).
  poisonOwner?: number;
  poisonSrc?: string;
  burnT: number;
  burnDps: number;
  burnOwner?: number;
  burnSrc?: string;
  shieldT: number;
  gen: number;
  // Elite variant: bigger, tougher, crowned, worth a lot — and with a
  // visible affix (veloz, blindado, explosivo…) that changes the fight.
  elite: boolean;
  affix: string | null;
  aura: string | null;
  // Boss phase counter (threshold summons / enrage), 0 for regulars.
  phase: number;
  slowT: number;
  // Força do slow atual (multiplicador de velocidade enquanto slowT > 0):
  // tentáculos miticos seguram mais que um pulso de gelo comum.
  slowMul: number;
  stunT: number;
  shootT: number;
  chargeT: number;
  abilityT: number;
  telegraphT: number;
  wob: number;
  flashT: number;
}

export interface Gem { x: number; y: number; v: number; vx: number; vy: number; fam?: string }
// A healing droplet on the agar: walk over it hurt to recover a slice of
// max HP. Full-HP players don't consume it, so it waits for when it matters.
export interface HealDrop { x: number; y: number; vx: number; vy: number; life: number }
export interface Proj {
  x: number; y: number; vx: number; vy: number; dmg: number;
  from: "player" | "enemy";
  kind: "acido" | "esporo" | "bumerangue" | "bolha";
  life: number; owner: number;
  age?: number;
  hits?: Set<Enemy>;
}
export interface Particle { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: string; size: number }
export interface FloatText { x: number; y: number; vy: number; life: number; text: string; color: string; big: boolean; dmg?: boolean }
export interface Zap { pts: { x: number; y: number }[]; life: number }
export interface SwipeFx { x: number; y: number; angle: number; range: number; life: number; color: string }
export interface Puddle { x: number; y: number; r: number; life: number; maxLife: number; dps: number; owner: number; kind?: "gosma" | "fogo" }
export interface RingFx { x: number; y: number; r: number; maxR: number; life: number; color: string }
// Egg-bomb left on the agar; explodes when an enemy steps close.
export interface Mine { x: number; y: number; life: number; owner: number; dmg: number; r: number }
// Falling meteor / lobbed bomb: telegraph circle first, then the boom.
export interface Meteor { x: number; y: number; t: number; total: number; owner: number; dmg: number; r: number; from: "player" | "enemy" }
// Temporary warrior mini-ameba summoned by Chamada do Enxame.
export interface Ally { x: number; y: number; vx: number; vy: number; life: number; owner: number; wob: number }
// Continuous beam (Olho Laser), refreshed every frame while it fires.
export interface Beam { x1: number; y1: number; x2: number; y2: number; color: string; life: number }

export interface PendingChoice { player: number; options: string[] }

export interface GameEvent {
  type: "levelup" | "combo" | "boss" | "bosskill" | "hurt" | "pickup" | "kill" | "down" | "revive" | "over" | "zap" | "spit" | "dash" | "choice" | "unlock" | "heal" | "slime" | "wave" | "shield" | "sting" | "dodge" | "victory" | "map" | "boom" | "freeze" | "teleport" | "vortex" | "summon" | "punch" | "horde" | "maxed" | "gust" | "wavestart" | "waveclear" | "fuse";
  player?: number;
  text?: string;
  powerId?: string;
}

export interface GameState {
  t: number;
  coop: boolean;
  players: Player[];
  enemies: Enemy[];
  gems: Gem[];
  heals: HealDrop[];
  projs: Proj[];
  parts: Particle[];
  texts: FloatText[];
  zaps: Zap[];
  swipes: SwipeFx[];
  puddles: Puddle[];
  rings: RingFx[];
  mines: Mine[];
  meteors: Meteor[];
  allies: Ally[];
  beams: Beam[];
  signals: CoopSignal[];
  kills: number;
  bosses: number;
  spawnT: number;
  nutrientT: number;
  healT: number;
  bossActive: boolean;
  // Wave campaign: current wave (1..20, then endless 21+), its phase,
  // how many budget enemies it has and how many already spawned.
  wave: number;
  // Segundos nesta horda: depois de 2min o dano de todo mundo sobe aos
  // poucos (anti-travamento — build tanque sem DPS não congela a partida).
  waveT: number;
  wavePhase: "fighting" | "shop" | "choice";
  waveBudget: number;
  waveSpawned: number;
  // True after wave 20 falls, until the player chooses endless or menu.
  awaitingChoice: boolean;
  pending: PendingChoice[];
  // Eventos de Petri / escolhas de rumo esperando cada jogador (na
  // lojinha, sem travar o grupo: quem não quiser, pula).
  pendingEvents: PendingEvent[];
  // Caça marcada da horda atual + opções da próxima, fome e banimento
  // de espécie (lojinha). Compartilhado pelo grupo.
  huntMark: string | null;
  huntOptions: string[];
  hungerSpecies: string | null;
  bannedSpecies: string[];
  // Run curta = 10 hordas; normal = 20. Desafios opt-in e seed do dia.
  totalWaves: number;
  modifiers: string[];
  seed: number | null;
  // Efeitos de evento valendo pra próxima horda / horda atual.
  nextBudgetMul: number;
  nextEnemyHpMul: number;
  nextEnemySpeedMul: number;
  nextRewardMul: number;
  waveRewardMul: number;
  // Qualidade adaptativa (o cliente ajusta): 0 alta, 1 média, 2 baixa.
  // Reduz partículas e o teto de bichos vivos sem mudar o orçamento
  // da horda — a dificuldade continua a mesma, só o visual alivia.
  fxQuality: number;
  entityCapMul: number;
  over: boolean;
  difficulty: number;
  map: number;
  victory: boolean;
  shake: number;
  events: GameEvent[];
}

export interface Input {
  x: number;
  y: number;
  dash: boolean;
  actives?: string[];
  // Sinal do coop (emote/ping) com seq crescente por jogador: o mesmo
  // input pode ser reenviado pelo transporte sem repetir o sinal.
  signal?: { kind: SignalKind; seq: number };
  huntAction?: { seq: number; kind: string; mode: "marcar" | "fome" | "banir" };
}

// Velocidades pensadas contra os 218 do jogador sem mutação: fugir
// continua possível, mas não de graça — os caçadores do começo chegam
// perto o bastante pra bote/dash/tiro importarem, e quem fica pra trás
// acelera pra reengajar (ver o "fôlego de caça" no step).
export const ENEMY_BASE: Record<EnemyKind, { hp: number; speed: number; dmg: number; r: number; xp: number }> = {
  bacteria: { hp: 22, speed: 110, dmg: 9, r: 20, xp: 1 },
  virus: { hp: 13, speed: 158, dmg: 7, r: 15, xp: 1 },
  paramecio: { hp: 30, speed: 118, dmg: 12, r: 24, xp: 3 },
  fungo: { hp: 130, speed: 50, dmg: 16, r: 38, xp: 6 },
  nk: { hp: 46, speed: 84, dmg: 9, r: 24, xp: 4 },
  esporo: { hp: 9, speed: 178, dmg: 6, r: 11, xp: 1 },
  boss: { hp: 1500, speed: 60, dmg: 26, r: 84, xp: 40 },
  caracol: { hp: 128, speed: 42, dmg: 13, r: 34, xp: 7 },
  aguaviva: { hp: 55, speed: 60, dmg: 11, r: 27, xp: 5 },
  sanguessuga: { hp: 34, speed: 144, dmg: 8, r: 17, xp: 4 },
  hidra: { hp: 82, speed: 72, dmg: 12, r: 31, xp: 8 },
  artilheiro: { hp: 60, speed: 52, dmg: 13, r: 26, xp: 7 },
  protetor: { hp: 115, speed: 58, dmg: 10, r: 30, xp: 8 },
  fantasma: { hp: 42, speed: 110, dmg: 12, r: 21, xp: 6 },
  rotifero: { hp: 215, speed: 46, dmg: 12, r: 36, xp: 10 },
  bacteriofago: { hp: 40, speed: 100, dmg: 13, r: 19, xp: 7 },
  // Espécies das dificuldades maiores: fortes, mas pagam bem em DNA/moedas.
  ourico: { hp: 82, speed: 50, dmg: 14, r: 32, xp: 7 },
  lampreia: { hp: 38, speed: 162, dmg: 11, r: 17, xp: 6 },
  medusa: { hp: 68, speed: 64, dmg: 13, r: 30, xp: 9 },
  escaravelho: { hp: 165, speed: 58, dmg: 16, r: 36, xp: 11 },
  salamandra: { hp: 85, speed: 98, dmg: 15, r: 26, xp: 10 },
  espectro: { hp: 55, speed: 126, dmg: 15, r: 22, xp: 10 },
  kraken: { hp: 330, speed: 46, dmg: 18, r: 46, xp: 16 },
  serafim: { hp: 95, speed: 98, dmg: 14, r: 28, xp: 13 },
  // Anti-círculo: a incubadora é um tanque parado, o fujão é rápido mas
  // mais lento que o jogador, e o pavio corre pra explodir em cima.
  incubadora: { hp: 240, speed: 0, dmg: 10, r: 40, xp: 12 },
  fujao: { hp: 58, speed: 166, dmg: 12, r: 22, xp: 9 },
  pavio: { hp: 46, speed: 174, dmg: 14, r: 20, xp: 7 },
};

function makePlayer(
  idx: number,
  name: string,
  skin = idx,
  unlocked: string[] = [],
  accessory: string | null = null,
  avoid: string[] = [],
  talents: Record<string, number> = {},
): Player {
  return {
    idx,
    name,
    skin,
    accessory,
    coinsRun: 25, // trocado inicial pra primeira lojinha já ter escolha
    shopCoinsRun: 0,
    bonusBans: 0,
    bonusChoiceRerolls: 0,
    unlocked,
    x: [-80, 80, -80, 80][idx] ?? 0,
    y: [-60, -60, 80, 80][idx] ?? 0,
    vx: 0,
    vy: 0,
    facing: idx === 0 ? 0 : Math.PI,
    hp: 120,
    maxHp: 120,
    level: 1,
    xp: 0,
    xpNext: 5,
    muts: {},
    actives: {},
    activeCds: {},
    passives: {},
    shopOffers: [],
    shopRerolls: 0,
    talents,
    secondChanceUsed: false,
    ready: false,
    shieldHp: 0,
    shieldT: 0,
    invisT: 0,
    camoT: 6,
    stingT: 1,
    dashCd: 0,
    dashT: 0,
    hurtT: 0,
    down: false,
    reviveP: 0,
    swipeT: 0,
    spitT: 0,
    zapT: 0,
    speedSurgeT: 0,
    announcedSynergies: [],
    lifestealPool: 0,
    timers: {},
    buffT: 0,
    avoid,
    seenCd: {},
    queuedChoices: 0,
    away: false,
    strain: 0,
    mods: freshMods(),
    banned: [],
    choiceRerollsUsed: 0,
    bansUsed: 0,
    pity: 0,
    shopPity: 0,
    hunt: {},
    dmgByPower: {},
    colonyT: 0,
    signalSeq: 0,
    signalCdT: 0,
    familyDna: {},
    familyChoices: {},
    absorbedWave: 0,
    fusions: [],
    bossPowers: [],
    pendingFamily: null,
    speciesAbsorbed: {},
    huntSeq: 0,
  };
}

export interface CreateOpts {
  difficulty?: number;
  skins?: number[];
  unlocks?: string[][];
  accessories?: (string | null)[];
  avoids?: string[][];
  talents?: Record<string, number>[];
  map?: number;
  totalWaves?: number;
  modifiers?: string[];
  seed?: number | null;
  strains?: number[];
  // Cargas da lojinha de Fragmentos 🔮 aplicadas ao nascer (por jogador).
  startBonuses?: { passive?: boolean; rerollBan?: boolean }[];
}

export function createGame(names: string[], opts: CreateOpts = {}): GameState {
  rngState = opts.seed ?? null;
  const state: GameState = {
    t: 0,
    coop: names.length > 1,
    players: names.map((n, i) =>
      makePlayer(
        i,
        n,
        opts.skins?.[i] ?? i,
        opts.unlocks?.[i] ?? unlockedPowerIds(0),
        opts.accessories?.[i] ?? null,
        opts.avoids?.[i] ?? [],
        opts.talents?.[i] ?? {},
      ),
    ),
    enemies: [],
    gems: [],
    heals: [],
    projs: [],
    parts: [],
    texts: [],
    zaps: [],
    swipes: [],
    puddles: [],
    rings: [],
    mines: [],
    meteors: [],
    allies: [],
    beams: [],
    signals: [],
    kills: 0,
    bosses: 0,
    spawnT: 1.2,
    nutrientT: 2.4,
    healT: 20,
    bossActive: false,
    wave: 1,
    waveT: 0,
    wavePhase: "fighting",
    waveBudget: 0,
    waveSpawned: 0,
    awaitingChoice: false,
    pending: [],
    pendingEvents: [],
    huntMark: null,
    huntOptions: [],
    hungerSpecies: null,
    bannedSpecies: [],
    totalWaves: opts.totalWaves === 10 ? 10 : TOTAL_WAVES,
    modifiers: (opts.modifiers ?? []).filter((id) => MODIFIER_BY_ID.has(id)),
    seed: opts.seed ?? null,
    nextBudgetMul: 1,
    nextEnemyHpMul: 1,
    nextEnemySpeedMul: 1,
    nextRewardMul: 1,
    waveRewardMul: 1,
    fxQuality: 0,
    entityCapMul: 1,
    over: false,
    difficulty: Math.min(DIFFICULTIES.length - 1, Math.max(0, opts.difficulty ?? 0)),
    map: 0,
    victory: false,
    shake: 0,
    events: [],
  };
  // Starter nutrients close by so the first mutation comes fast, plus one
  // healing droplet to teach that the green drops restore life.
  for (let i = 0; i < 18; i++) {
    const a = rand() * Math.PI * 2;
    const d = 110 + rand() * 430;
    state.gems.push({
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      v: i % 6 === 5 ? 2 : 1,
      vx: 0,
      vy: 0,
    });
  }
  const ha = rand() * Math.PI * 2;
  state.heals.push({ x: Math.cos(ha) * 230, y: Math.sin(ha) * 230, vx: 0, vy: 0, life: 60 });
  // Talentos já valem no nascimento: vida cheia contando o bônus e,
  // com DNA Inicial, evoluções aleatórias já no corpo.
  for (const p of state.players) {
    const starter = Math.min(3, p.talents["dna-inicial"] ?? 0);
    if (starter > 0) {
      const pool = MUTATIONS.filter((m) => p.unlocked.includes(m.id));
      for (let i = 0; i < starter && pool.length > 0; i++) {
        const pick = pool.splice(Math.floor(rand() * pool.length), 1)[0];
        if (pick) p.muts[pick.id] = (p.muts[pick.id] ?? 0) + 1;
      }
      p.announcedSynergies = activeSynergies(combinedBuild(p)).map((s) => s.id);
    }
    statsFor(p);
    p.hp = p.maxHp;
  }
  // Cepa inicial + desafios opt-in: regra própria desde a horda 1.
  state.players.forEach((p, i) => {
    const strainIdx = Math.min(STRAINS.length - 1, Math.max(0, opts.strains?.[i] ?? 0));
    p.strain = strainIdx;
    const strain = STRAINS[strainIdx] ?? STRAINS[0]!;
    // A cepa nasce com o poder dela mesmo se ele ainda está trancado nas
    // escolhas (Presas da Vampira): é o corpo dela, não um desbloqueio.
    if (strain.startPower) {
      p.muts[strain.startPower] = (p.muts[strain.startPower] ?? 0) + 1;
    }
    // Ativa própria do personagem (fora dos 4 espaços absorvidos).
    p.actives[strain.activeId] = Math.max(1, p.actives[strain.activeId] ?? 0);
    p.activeCds[strain.activeId] = 0;
    // Temperos de dano por família (balanceado: +10~18% no forte,
    // -10~18% no oposto; nada de multiplicador quebrado).
    if (strain.id === "classica") { p.mods.xpMul *= 1.1; p.mods.dmgMul *= 1.05; }
    if (strain.id === "tanque") { p.mods.familyMul.perto = 1.1; p.mods.familyMul.continuo = 0.9; }
    if (strain.id === "predadora") { p.mods.familyMul.perto = 1.18; p.mods.familyMul.elemental = 0.82; p.mods.critAdd += 0.04; }
    if (strain.id === "enxame") { p.mods.familyMul.continuo = 1.1; p.mods.familyMul.explosao = 0.9; }
    if (strain.id === "vampira") { p.mods.familyMul.continuo = 1.12; p.mods.familyMul.perto = 0.9; }
    if (strain.id === "primordial") { p.mods.familyMul.elemental = 1.18; p.mods.familyMul.perto = 0.85; }
    if (strain.id === "tanque") { p.mods.hpMul *= 1.22; p.mods.armorAdd += 2; p.mods.dmgMul *= 1.05; p.mods.speedMul *= 0.97; }
    if (strain.id === "predadora") { p.mods.dmgMul *= 1.12; p.mods.speedMul *= 1.06; p.mods.hpMul *= 0.92; }
    if (strain.id === "enxame") { p.mods.magnetMul *= 1.2; p.mods.hpMul *= 0.92; }
    if (strain.id === "vampira") { p.mods.lifestealAdd += 0.004; p.mods.hpMul *= 0.94; }
    if (strain.id === "primordial") { p.mods.dmgMul *= 1.08; p.mods.hpMul *= 1.08; p.mods.speedMul *= 0.95; }
    if (state.modifiers.includes("vidro")) {
      p.mods.dmgMul *= 1.42;
      p.mods.hpMul *= 0.62;
      p.mods.rewardMul *= 1.15;
    }
    if (state.modifiers.includes("sem-loja")) {
      // Sem passivas, o DNA rende mais: evoluir mais rápido compensa
      // a lojinha fechada (simulação mostrou queda grande demais).
      p.mods.xpMul *= 1.65;
      p.mods.dmgMul *= 1.16;
      p.mods.hpMul *= 1.16;
    }
    p.announcedSynergies = activeSynergies(combinedBuild(p)).map((s) => s.id);
    // Cargas de Fragmento: passiva sorteada já no corpo e/ou roletas
    // e banimento extras nesta run.
    const bonus = opts.startBonuses?.[i];
    if (bonus?.rerollBan) {
      p.bonusChoiceRerolls += 2;
      p.bonusBans += 1;
    }
    if (bonus?.passive) {
      const [pick] = rollPassiveOffers(p.passives, 1, [], { banned: p.banned });
      if (pick) {
        p.passives[pick] = (p.passives[pick] ?? 0) + 1;
        const def = PASSIVE_BY_ID.get(pick);
        if (def) {
          state.events.push({
            type: "choice",
            player: p.idx,
            text: `🎁 Passiva inicial dos Fragmentos: ${def.icon} ${def.name}!`,
          });
        }
      }
    }
    statsFor(p);
    p.hp = p.maxHp;
  });
  state.huntOptions = rollHuntOptions(state);
  state.map = opts.map ?? pickMap(state.difficulty);
  const mapDef = MAPS[state.map] ?? MAPS[0]!;
  state.events.push({ type: "map", text: `${mapDef.name} — ${mapDef.tagline}` });
  startWave(state, 1);
  return state;
}

export interface Stats {
  speed: number;
  radius: number;
  armor: number;
  crit: number;
  critMul: number;
  dmgMul: number;
  rangeMul: number;
  magnet: number;
  xpMul: number;
  regen: number;
  // Fração do dano causado que volta como vida (passiva + talento).
  lifesteal: number;
  dashCdMax: number;
  knockResist: number;
  dodge: number;
  synergies: SynergyDef[];
}

export function combinedBuild(p: Player): Record<string, number> {
  return { ...p.muts, ...p.actives };
}

// Quantos espaços de poder absorvido estão ocupados: poder/ativa do
// personagem e poder de chefão não contam; par fundido conta 1.
export function absorbedSlotsUsed(p: Player): number {
  const ch = STRAINS[p.strain] ?? STRAINS[0]!;
  const ids = new Set([...Object.keys(p.muts), ...Object.keys(p.actives)]);
  ids.delete(ch.startPower ?? "");
  ids.delete(ch.activeId);
  for (const id of p.bossPowers) ids.delete(id);
  let used = ids.size;
  for (const fid of p.fusions) {
    const f = FUSION_BY_ID.get(fid);
    if (f && ids.has(f.a) && ids.has(f.b)) used -= 1;
  }
  return Math.max(0, used);
}
export function familyNeedFor(p: Player, family: string): number {
  const done = p.familyChoices[family] ?? 0;
  return Math.round(24 + done * 13 + p.level * 1.2);
}
export function appetiteMulFor(p: Player, kind: string): number {
  const ch = STRAINS[p.strain] ?? STRAINS[0]!;
  const fam = ENEMY_FAMILY[kind] ?? "perto";
  let mul = 1;
  if (ch.appetiteFamily === null) mul = ch.appetiteMul;
  else if (ch.appetiteFamily === fam) mul = ch.appetiteMul;
  else if (ch.weakFamily === fam) mul = ch.weakMul;
  if (ch.id === "tanque" && TANK_SPECIES.includes(kind)) mul = Math.max(mul, 1.6);
  return mul;
}
// Atributos estilo Brotato (número real, pro pause): derivados dos
// mods/passivas/personagem que a simulação já usa.
export function attributesFor(p: Player) {
  const st = statsFor(p);
  const fam = (f: FamilyId) => Math.round((p.mods.familyMul[f] ?? 1) * 100);
  return [
    { label: "Vida", value: `${Math.round(p.hp)}/${p.maxHp}` },
    { label: "Velocidade", value: String(Math.round(st.speed)) },
    { label: "Vel. de ataque", value: `${Math.round(100 / Math.max(0.4, st.dashCdMax / 2.3))}%` },
    { label: "Dano de perto", value: `${fam("perto")}%` },
    { label: "Dano de longe", value: `${fam("longe")}%` },
    { label: "Dano elemental", value: `${fam("elemental")}%` },
    { label: "Dano explosivo", value: `${fam("explosao")}%` },
    { label: "Dano contínuo", value: `${fam("continuo")}%` },
    { label: "Área/alcance", value: `${Math.round(st.rangeMul * 100)}%` },
    { label: "Crítico", value: `${Math.round(st.crit * 100)}% ×${st.critMul.toFixed(1)}` },
    { label: "Armadura", value: String(Math.round(st.armor)) },
    { label: "Esquiva", value: `${Math.round(st.dodge * 100)}%` },
    { label: "Regeneração", value: `${st.regen.toFixed(1)}/s` },
    { label: "Ímã de DNA", value: String(Math.round(st.magnet)) },
    { label: "Sorte (DNA)", value: `${Math.round(st.xpMul * 100)}%` },
    { label: "Apetite/fome", value: `${Math.round(p.absorbedWave)}/${(STRAINS[p.strain] ?? STRAINS[0]!).hunger}` },
  ];
}
export function rollHuntOptions(state: GameState): string[] {
  const nextWave = state.wave + 1;
  const pool = ENEMY_KINDS.filter(
    (k) => k !== "boss" && state.difficulty >= ENEMY_MIN_DIFFICULTY[k] &&
      ENEMY_UNLOCK_WAVE[k] <= nextWave + 1 && !state.bannedSpecies.includes(k),
  );
  const picks: string[] = [];
  const copy = [...pool];
  while (picks.length < 3 && copy.length > 0) {
    const i = Math.floor(rand() * copy.length);
    const [k] = copy.splice(i, 1);
    if (k && !picks.some((x) => ENEMY_FAMILY[x] === ENEMY_FAMILY[k])) picks.push(k);
    else if (k && picks.length >= 2) picks.push(k);
  }
  return picks;
}
export const HUNT_FOME_PRICE = 60;
export const HUNT_BAN_PRICE = 40;
export function applyHuntAction(state: GameState, playerIdx: number, kind: string, mode: "marcar" | "fome" | "banir"): boolean {
  const p = state.players[playerIdx];
  if (!p || state.over || kind === "boss" || !ENEMY_KINDS.includes(kind as EnemyKind)) return false;
  if (mode === "marcar") {
    state.huntMark = kind;
    state.events.push({ type: "choice", player: p.idx, text: `🎯 Caça marcada: ${ENEMY_NAMES[kind as EnemyKind]} — aparece mais e o DNA rende o dobro!` });
    return true;
  }
  if (mode === "fome") {
    if (p.coinsRun < HUNT_FOME_PRICE) return false;
    p.coinsRun -= HUNT_FOME_PRICE;
    state.hungerSpecies = kind;
    state.events.push({ type: "choice", player: p.idx, text: `🍽️ Fome de ${ENEMY_NAMES[kind as EnemyKind]}: vem em bando na próxima horda!` });
    return true;
  }
  if (p.coinsRun < HUNT_BAN_PRICE || state.bannedSpecies.includes(kind)) return false;
  p.coinsRun -= HUNT_BAN_PRICE;
  state.bannedSpecies.push(kind);
  if (state.huntMark === kind) state.huntMark = null;
  state.events.push({ type: "choice", player: p.idx, text: `🚫 ${ENEMY_NAMES[kind as EnemyKind]} banido pelo resto da run.` });
  return true;
}

// Cache de sinergias por jogador: statsFor é chamado a cada dano (DoT
// tica por inimigo, por frame) e recalcular as 38 sinergias era quase
// metade da CPU da simulação — no celular de quem hospeda o coop isso
// vira travamento. A build só cresce durante a partida (poder nunca é
// removido), então o conjunto de sinergias só muda quando entra um
// poder novo: a chave é a quantidade de poderes distintos. O
// deserialize invalida o cache porque troca a build por fora.
const synergyCache = new WeakMap<
  Player,
  { distinct: number; list: SynergyDef[]; ids: Set<string> }
>();
function synergiesFor(p: Player): { list: SynergyDef[]; ids: Set<string> } {
  const distinct = Object.keys(p.muts).length + Object.keys(p.actives).length;
  const cached = synergyCache.get(p);
  if (cached && cached.distinct === distinct) return cached;
  const list = activeSynergies(combinedBuild(p));
  const entry = { distinct, list, ids: new Set(list.map((s) => s.id)) };
  synergyCache.set(p, entry);
  return entry;
}

export function statsFor(p: Player): Stats {
  const m = (id: string) => p.muts[id] ?? 0;
  const pas = (id: string) => p.passives[id] ?? 0;
  const tal = (id: string) => p.talents[id] ?? 0;
  const { list: synergies, ids: synergyIds } = synergiesFor(p);
  const has = (id: string) => synergyIds.has(id);
  const maxHpBonus =
    m("carapaca") * 18 + m("membrana") * 22 + m("gigante") * 26 +
    pas("vitalidade") * 20 + pas("membrana-densa") * 8 +
    pas("coracao-duplo") * 30 + pas("bolsa") * 10 +
    pas("nucleo-primordial") * 40 + tal("membrana-viva") * 12 +
    (has("fortaleza") ? 60 : 0) + (has("colosso") ? 70 : 0);
  p.maxHp = Math.round((120 + maxHpBonus + p.mods.hpAdd) * p.mods.hpMul);
  const adrenalina = p.hp < p.maxHp * 0.55 ? m("adrenalina") : 0;
  const lowHpTal = p.hp < p.maxHp * 0.5 ? tal("adrenalina-permanente") : 0;
  const furiaLvl = p.buffT > 0 ? (p.actives["furia"] ?? 0) : 0;
  // Velocidade tem teto suave: empilhar tudo continua rápido, mas não
  // vira teleporte (fugir em linha reta não pode ser escudo eterno).
  const speedBonus =
    m("flagelo") * 0.08 + m("asas") * 0.06 + m("patas") * 0.06 +
    pas("velocidade") * 0.06 + pas("cilios") * 0.04 +
    pas("reflexos") * 0.04 + pas("sobrecarga") * 0.05 +
    pas("nucleo-primordial") * 0.06 + pas("pele-elastica") * 0.03 +
    tal("nado-veloz") * 0.025 + lowHpTal * 0.05 +
    adrenalina * 0.07 - m("gigante") * 0.01;
  const speedMul =
    1 + (speedBonus <= 0.7 ? speedBonus : 0.7 + (speedBonus - 0.7) * 0.3);
  return {
    speed:
      218 * speedMul * p.mods.speedMul *
      (p.speedSurgeT > 0 ? 1.32 : 1) *
      (furiaLvl > 0 ? 1.3 : 1),
    radius:
      27 + Math.min(10, p.level * 0.35) + m("membrana") * 3.2 +
      m("boca") * 1.6 + m("gigante") * 4.5 +
      (furiaLvl > 0 && has("furiagigante") ? 7 : 0),
    armor: m("carapaca") * 2 + pas("armadura") * 2 + pas("membrana-densa") +
      pas("nucleo-primordial") + tal("pele-grossa") + (has("tardigrado") ? 2 : 0) +
      p.mods.armorAdd,
    // Crítico tem teto: empilhar todas as fontes não pode virar 126%
    // de chance com multiplicador x6 (apagava qualquer outra build).
    crit: Math.min(
      0.75,
      0.04 +
        m("olho") * 0.07 +
        pas("critico") * 0.06 + pas("sensores") * 0.03 + pas("amuleto") * 0.04 +
        tal("olho-predador") * 0.025 + p.mods.critAdd +
        (p.invisT > 0 ? (has("invisivel") ? 0.55 : 0.15) : 0),
    ),
    critMul: Math.min(4.5, 2 + m("sorte") * 0.35 + pas("instinto") * 0.3 + tal("golpe-fatal") * 0.25),
    dmgMul:
      (1 + adrenalina * 0.09) *
      (1 + pas("forca") * 0.09) *
      (1 + pas("sobrecarga") * 0.06) *
      (1 + pas("nucleo-primordial") * 0.08) *
      (1 + pas("furia-sangue") * 0.09 * Math.max(0, 1 - p.hp / Math.max(1, p.maxHp))) *
      (1 + tal("garras-afiadas") * 0.03) *
      (1 + lowHpTal * 0.05) *
      p.mods.dmgMul *
      (p.colonyT > 0 ? 1.08 : 1) *
      (furiaLvl > 0 ? 1.36 + furiaLvl * 0.11 : 1),
    rangeMul: (1 + m("olho") * 0.1) * (1 + pas("alcance") * 0.1) * (1 + tal("alcance-predador") * 0.04) * p.mods.rangeMul,
    magnet: 118 * (1 + m("nucleo") * 0.45 + m("flor") * 0.28) * (1 + pas("ima") * 0.28) * (1 + pas("faro") * 0.18) * (1 + tal("ima-natural") * 0.12) * p.mods.magnetMul,
    xpMul: (1 + m("nucleo") * 0.1) * (1 + pas("aprendizado") * 0.1) * (1 + pas("faro") * 0.04) * (1 + pas("amuleto") * 0.06) * (1 + tal("dna-esperto") * 0.04) * p.mods.xpMul,
    // Regen: fontes empilhadas têm retorno decrescente e teto baixo
    // proporcional à vida máxima. Empilhar TUDO ajuda, mas não apaga o
    // dano da horda — sustento segura a barra, não enche ela sozinho.
    regen: (() => {
      const raw =
        (m("foto") * 0.62 + m("flor") * 0.42) * (has("jardim") ? 1.3 : 1) +
        pas("regeneracao") * 0.4 + pas("digestao") * 0.22 +
        pas("coracao-duplo") * 0.18 + tal("regeneracao-primordial") * 0.18 +
        (has("tardigrado") ? 0.3 : 0);
      const soft = 0.5 + p.maxHp * 0.006;
      const eff = raw <= soft ? raw : soft + (raw - soft) * 0.3;
      return Math.min(eff, 0.7 + p.maxHp * 0.01) + p.mods.regenAdd;
    })(),
    lifesteal: pas("vampirismo") * 0.0016 + tal("presas-vampiras") * 0.0006 + p.mods.lifestealAdd,
    // Impulso tem piso de recarga: sem isso, empilhar recarga deixava o
    // impulso pronto antes de acabar (invencível o tempo todo).
    dashCdMax: Math.max(
      0.85,
      2.3 * (1 - m("flagelo") * 0.1) * (1 - m("asas") * 0.05) *
        Math.pow(0.88, pas("impulso")) * Math.pow(0.94, pas("cilios")) *
        Math.pow(0.94, tal("impulso-agil")) * Math.pow(0.96, tal("ancora-viva")) *
        (tal("fantasma-da-placa") > 0 ? 0.8 : 1) *
        (1 - adrenalina * 0.06) * p.mods.dashMul,
    ),
    knockResist: has("tardigrado")
      ? 1
      : Math.min(
          0.92,
          m("membrana") * 0.13 + m("carapaca") * 0.06 + m("patas") * 0.11 +
          pas("pele-elastica") * 0.12 +
            m("gigante") * 0.08 + tal("ancora-viva") * 0.12 + (has("colosso") ? 0.25 : 0),
        ),
    dodge: Math.min(0.45, m("asas") * 0.06 + pas("esquiva") * 0.05 + pas("reflexos") * 0.03 + tal("corpo-escorregadio") * 0.02 + p.mods.dodgeAdd),
    synergies,
  };
}

function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function burst(state: GameState, x: number, y: number, color: string, n: number, speed = 130) {
  // Qualidade adaptativa: aparelho sofrendo = menos partículas, sem
  // mudar nada da simulação (só o enfeite alivia). Por isso partícula
  // usa Math.random, nunca o rand() da simulação: no desafio diário,
  // consumir a seed com enfeite fazia cada aparelho enfrentar uma
  // placa diferente conforme a qualidade gráfica.
  const cap = state.fxQuality >= 2 ? 110 : state.fxQuality === 1 ? 210 : 340;
  const scaled = state.fxQuality >= 2 ? Math.ceil(n * 0.35) : state.fxQuality === 1 ? Math.ceil(n * 0.65) : n;
  for (let i = 0; i < scaled && state.parts.length < cap; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.9);
    state.parts.push({
      x, y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: 0.45 + Math.random() * 0.5,
      maxLife: 0.9,
      color,
      size: 2 + Math.random() * 4,
    });
  }
}

function floatText(state: GameState, x: number, y: number, text: string, color = "#e6fff5", big = false, dmg = false) {
  if (state.texts.length > 40) state.texts.shift();
  state.texts.push({ x, y, vy: -46, life: big ? 1.6 : 0.85, text, color, big, dmg });
}

// Toda cura de "roubo de vida" (presas, boca, vampirismo, tanque,
// libélula, fotossíntese) passa por aqui e consome a reserva do jogador.
// A reserva enche devagar (~0,9% da vida máxima/s, ver step) e guarda
// pouca folga pra rajadas: sustenta a build sem deixar ela imortal.
function healLifesteal(p: Player, amount: number) {
  if (p.down || amount <= 0 || p.hp >= p.maxHp) return;
  const healed = Math.min(amount, p.lifestealPool, p.maxHp - p.hp);
  if (healed <= 0) return;
  p.lifestealPool -= healed;
  p.hp += healed;
}

function damageEnemy(
  state: GameState,
  e: Enemy,
  raw: number,
  owner: Player,
  opts: { knockX?: number; knockY?: number; poisonMul?: number; canCrit?: boolean; dot?: boolean; pierceArmor?: boolean; src?: string } = {},
) {
  const stats = statsFor(owner);
  let dmg = raw * stats.dmgMul;
  // Tipo de dano pela família do poder: tempero do personagem, fusão
  // (+30%) e aura de resistência aleatória (-45% naquele tipo).
  const family = opts.src ? powerFamily(opts.src) : "perto";
  dmg *= owner.mods.familyMul[family] ?? 1;
  // Arsenal concentrado: cada espaço absorvido ocupado rende +5%
  // (4 espaços = +20%), compensando sair de ~10 poderes espalhados.
  dmg *= 1 + absorbedSlotsUsed(owner) * 0.05;
  if (opts.src && owner.fusions.some((fid) => {
    const f = FUSION_BY_ID.get(fid);
    return f && (f.a === opts.src || f.b === opts.src);
  })) dmg *= 1.3;
  if (auraResists(e.aura, family)) dmg *= 0.55;
  // Anti-travamento: horda longa demais, o jogador bate bem mais
  // forte (até +120%) pra placa sempre resolver — arrasto não é desafio.
  if (state.waveT > 90) dmg *= 1 + Math.min(1.2, (state.waveT - 90) * 0.006);
  if (e.kind === "boss") {
    dmg *= 1 + (owner.talents["matador-de-chefoes"] ?? 0) * 0.25;
    dmg *= 1 + (owner.passives["cacador-chefoes"] ?? 0) * 0.15;
  }
  // Caracol shell and Protetor aura shrug off direct hits; damage over
  // time (poison, burn, auras) melts through — bring the right power.
  if (!opts.dot && !opts.pierceArmor) {
    if (e.kind === "caracol") dmg *= 0.52;
    if (e.kind === "ourico") dmg *= 0.58;
    if (e.kind === "escaravelho") dmg *= 0.56;
    if (e.kind === "kraken") dmg *= 0.8;
    if (e.shieldT > 0 && e.kind !== "protetor") dmg *= 0.38;
    if (e.affix === "blindado") dmg *= 0.58;
  }
  let crit = false;
  if (opts.canCrit !== false && rand() < stats.crit) {
    dmg *= stats.critMul;
    crit = true;
    if (stats.synergies.some((s) => s.id === "cacador")) owner.speedSurgeT = Math.max(owner.speedSurgeT, 1.1);
    const presas = owner.muts["presas"] ?? 0;
    if (presas > 0 && !owner.down) {
      const heal =
        (0.8 + presas * 0.8) *
        (stats.synergies.some((s) => s.id === "vampiro") ? 1.35 : 1) *
        (stats.synergies.some((s) => s.id === "sortevampira") ? 1.3 : 1);
      healLifesteal(owner, heal);
    }
    if (stats.synergies.some((s) => s.id === "tempestade")) {
      zapChain(state, owner, e.x, e.y, 1, 14 + (owner.muts["eletrico"] ?? 0) * 6);
    }
  }
  e.hp -= dmg;
  e.flashT = 0.09;
  if (opts.src && dmg > 0) {
    owner.dmgByPower[opts.src] = (owner.dmgByPower[opts.src] ?? 0) + dmg;
  }
  if (!owner.down && dmg > 0 && stats.lifesteal > 0) {
    healLifesteal(owner, dmg * stats.lifesteal);
  }
  if (opts.knockX !== undefined && opts.knockY !== undefined && e.kind !== "boss") {
    const resist =
      (e.kind === "fungo" ? 0.25 : e.kind === "caracol" ? 0.12 :
      e.kind === "protetor" ? 0.4 : e.kind === "hidra" ? 0.55 :
      e.kind === "rotifero" ? 0.3 : e.kind === "ourico" ? 0.2 :
      e.kind === "escaravelho" ? 0.18 : e.kind === "kraken" ? 0.12 :
      e.kind === "incubadora" ? 0.12 :
      e.kind === "serafim" ? 0.5 : 1) * (e.elite ? 0.35 : 1);
    e.vx += opts.knockX * resist;
    e.vy += opts.knockY * resist;
  }
  const veneno = owner.muts["veneno"] ?? 0;
  if (veneno > 0) {
    e.poisonT = 3.5;
    const dps = (6 + veneno * 5) * (opts.poisonMul ?? 1);
    if (dps >= e.poisonDps) { e.poisonOwner = owner.idx; e.poisonSrc = "veneno"; }
    e.poisonDps = Math.max(e.poisonDps, dps);
  }
  if (crit || dmg >= 26) {
    floatText(state, e.x + (rand() - 0.5) * 20, e.y - e.r - 6, String(Math.round(dmg)), crit ? "#ffe14d" : "#ffffff", crit, true);
  }
  if (e.hp <= 0) killEnemy(state, e, owner);
}

// Coins per absorbed enemy, credited to whoever landed the kill. Harder
// difficulties pay more, mirroring the DNA multiplier.
const COIN_VALUE: Record<EnemyKind, number> = {
  bacteria: 1, virus: 1, paramecio: 2, fungo: 5, nk: 4, esporo: 1, boss: 60,
  caracol: 6, aguaviva: 4, sanguessuga: 3, hidra: 7, artilheiro: 6,
  protetor: 7, fantasma: 5, rotifero: 8, bacteriofago: 6,
  ourico: 7, lampreia: 6, medusa: 8, escaravelho: 10,
  salamandra: 9, espectro: 9, kraken: 16, serafim: 12,
  incubadora: 12, fujao: 8, pavio: 6,
};

// Chance an absorbed enemy leaves a healing droplet behind. Tough enemies
// are a reliable pharmacy; the boss always drops a few. (v26: chances
// subiram ~50-80% nos bichos comuns — a cura tinha ficado rara demais
// depois do nerf do roubo de vida. O teto de gotas no chão e a cura de
// 10% da vida máxima por gota seguram o exagero.)
const HEAL_DROP_CHANCE: Record<EnemyKind, number> = {
  bacteria: 0.022, virus: 0.022, paramecio: 0.032, fungo: 0.14, nk: 0.055, esporo: 0.014, boss: 1,
  caracol: 0.12, aguaviva: 0.05, sanguessuga: 0.045, hidra: 0.1,
  artilheiro: 0.06, protetor: 0.11, fantasma: 0.05,
  rotifero: 0.12, bacteriofago: 0.055,
  ourico: 0.1, lampreia: 0.05, medusa: 0.075, escaravelho: 0.12,
  salamandra: 0.075, espectro: 0.06, kraken: 0.24, serafim: 0.13,
  incubadora: 0.12, fujao: 0.055, pavio: 0.045,
};

function dropHeal(state: GameState, x: number, y: number) {
  if (state.heals.length >= 4) return;
  const a = rand() * Math.PI * 2;
  const s = 30 + rand() * 80;
  state.heals.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 35 });
}

function killEnemy(state: GameState, e: Enemy, owner: Player) {
  if (e.hp <= -9000) return;
  e.hp = -99999;
  // Filhote de incubadora (gen 9) e pavio que explodiu sozinho: quase
  // nenhuma recompensa, senão ficar farmando a chocadora vira estratégia.
  const filhote = e.gen === 9;
  // Filho de incubadora não conta como absorvido no placar/missões:
  // senão a chocadora infla kills, essência e ranking sem risco.
  if (!filhote) state.kills += 1;
  // Caça por espécie: absorver o bicho atrai a mutação dele nas
  // próximas escolhas (teto pra não virar garantia).
  const huntPower = HUNT_POWER[e.kind];
  if (huntPower && !filhote) {
    owner.hunt[huntPower] = Math.min(60, (owner.hunt[huntPower] ?? 0) + (e.elite ? 6 : 1));
  }
  // DNA de família: enche a barrinha da família do bicho (apetite do
  // personagem e caça marcada multiplicam; fome da horda limita).
  // Barrinha cheia = evolução com carta daquela família.
  if (!filhote && e.kind !== "boss") {
    const fam = ENEMY_FAMILY[e.kind] ?? "perto";
    owner.speciesAbsorbed[e.kind] = (owner.speciesAbsorbed[e.kind] ?? 0) + 1;
    const hungerCap = (STRAINS[owner.strain] ?? STRAINS[0]!).hunger;
    const room = Math.max(0, hungerCap - owner.absorbedWave);
    const gain = Math.min(room,
      (e.elite ? 6 : Math.max(1, e.xp * 0.55)) *
      appetiteMulFor(owner, e.kind) *
      (state.huntMark === e.kind ? 2 : 1));
    if (gain > 0) {
      owner.absorbedWave += gain;
      owner.familyDna[fam] = (owner.familyDna[fam] ?? 0) + gain;
      const need = familyNeedFor(owner, fam);
      if ((owner.familyDna[fam] ?? 0) >= need) {
        owner.familyDna[fam] = (owner.familyDna[fam] ?? 0) - need;
        owner.familyChoices[fam] = (owner.familyChoices[fam] ?? 0) + 1;
        owner.pendingFamily = fam;
        owner.queuedChoices += 1;
        floatText(state, owner.x, owner.y - 84, `${FAMILY_BY_ID.get(fam)?.icon ?? "🧬"} DNA ${FAMILY_BY_ID.get(fam)?.name.toUpperCase()} CHEIO!`, FAMILY_BY_ID.get(fam)?.color ?? "#ffc24d", true);
        materializeChoices(state);
      }
    }
  }
  const sorte = owner.muts["sorte"] ?? 0;
  const coinMul =
    (1 + sorte * 0.05) *
    (1 + (owner.passives["ganancia"] ?? 0) * 0.08) *
    (1 + (owner.passives["bolsa"] ?? 0) * 0.05) *
    (1 + (owner.passives["amuleto"] ?? 0) * 0.08) *
    (1 + (owner.talents["ganancia-primordial"] ?? 0) * 0.05) *
    (statsFor(owner).synergies.some((s) => s.id === "sortevampira") ? 1.35 : 1);
  // Coins feed the between-wave shop, so income grows with the wave to
  // keep pace with shop prices and tougher enemies.
  const baseCoins =
    (e.kind === "boss"
      ? (50 + state.wave * 4) * (state.modifiers.includes("chefao-duplo") ? 0.55 : 1)
      : COIN_VALUE[e.kind] * (e.elite ? 4 : 1)) *
    (e.affix ? 1.6 : 1) * state.waveRewardMul * owner.mods.rewardMul;
  const coins = filhote
    ? 0
    : Math.round(
        baseCoins * 0.62 * (e.gen === 8 ? 0.15 : 1) *
          (1 + state.difficulty * 0.1) *
          coopRewardMul(state.players.length) * coinMul,
      );
  // Coins are shared evenly: in a group nobody should starve in the
  // shop just because a partner landed the last hits. A fração fica
  // guardada (sem mínimo de 1 por jogador): com mínimo, coop de 4
  // multiplicava a renda da lojinha por quase 4 (simulação 2026-12-26).
  const share = coins / state.players.length;
  for (const p of state.players) p.coinsRun += share;
  if (e.kind === "boss" || e.elite || e.kind === "fungo" || e.kind === "nk" || e.kind === "hidra" || e.kind === "protetor") {
    floatText(state, e.x, e.y - e.r - 22, `+${coins} 🪙`, "#ffc24d", e.kind === "boss");
  }
  if (
    !filhote &&
    ((e.elite && rand() < 0.65) ||
    rand() <
      HEAL_DROP_CHANCE[e.kind] +
        (owner.talents["sorte-primordial"] ?? 0) * 0.01 +
        (owner.passives["nascente-vital"] ?? 0) * 0.011)
  ) dropHeal(state, e.x, e.y);
  if (e.kind === "boss") {
    dropHeal(state, e.x + 60, e.y + 30);
  }
  const presas = owner.muts["presas"] ?? 0;
  if (presas > 0 && !owner.down) {
    const heal =
      (0.45 + presas * 0.45) *
      (statsFor(owner).synergies.some((s) => s.id === "vampiro") ? 1.35 : 1) *
      (e.kind === "boss" ? 4 : 1);
    healLifesteal(owner, heal);
  }
  state.events.push({ type: "kill", player: owner.idx });
  const colors: Record<EnemyKind, string> = {
    bacteria: "#ff8a5c", virus: "#ff4d8d", paramecio: "#c792ff",
    fungo: "#a8c686", nk: "#ff5c5c", esporo: "#d8e8a0",
    boss: (BOSSES[e.gen] ?? BOSSES[0]!).color,
    caracol: "#d8b48a", aguaviva: "#8ad8ff", sanguessuga: "#c94d6d",
    hidra: "#3ce8c8", artilheiro: "#ffb84d", protetor: "#ffe14d",
    fantasma: "#dff6ff", rotifero: "#ff8ad8", bacteriofago: "#b8e83c",
    ourico: "#b8c8d8", lampreia: "#38c8ff", medusa: "#a86bff",
    escaravelho: "#3ce88a", salamandra: "#ff7a3c", espectro: "#c8b8ff",
    kraken: "#ff4d6d", serafim: "#fff3d6",
    incubadora: "#e8a8ff", fujao: "#7ae0ff", pavio: "#ff9a3c",
  };
  burst(state, e.x, e.y, colors[e.kind], e.kind === "boss" ? 90 : 14, e.kind === "boss" ? 260 : 150);
  const gems = filhote ? (rand() < 0.15 ? 1 : 0) : e.kind === "boss" ? (state.modifiers.includes("chefao-duplo") ? 15 : 26) : e.gen === 8 ? Math.max(1, Math.round(e.xp * 0.25)) : e.xp;
  for (let i = 0; i < gems; i++) {
    const a = rand() * Math.PI * 2;
    const s = 40 + rand() * 130;
    state.gems.push({
      x: e.x, y: e.y,
      v: e.kind === "boss" ? 4 : 1,
      vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      fam: ENEMY_FAMILY[e.kind] ?? "perto",
    });
  }
  if (e.kind === "fungo") {
    for (let i = 0; i < 3; i++) spawnEnemy(state, "esporo", e.x + (rand() - 0.5) * 60, e.y + (rand() - 0.5) * 60);
  }
  if (e.kind === "hidra") {
    // A hidra splits: big one becomes two small ones, small ones burst
    // into spores. Area damage is the answer.
    if (e.gen === 0) {
      for (let i = 0; i < 2; i++) {
        spawnEnemy(state, "hidra", e.x + (i === 0 ? -34 : 34), e.y + (rand() - 0.5) * 40, 1);
      }
      floatText(state, e.x, e.y - e.r - 16, "ELA SE DIVIDIU!", "#3ce8c8");
    } else {
      for (let i = 0; i < 2; i++) spawnEnemy(state, "esporo", e.x + (rand() - 0.5) * 50, e.y + (rand() - 0.5) * 50);
    }
  }
  // Afixos que agem na morte: explosivo machuca todo mundo no raio,
  // divisor vira dois menores. O desafio opt-in "divisão geral" faz
  // qualquer bicho poder se dividir.
  if (e.affix === "explosivo") {
    const radius = 150;
    burst(state, e.x, e.y, "#ff9a3c", 36, 260);
    state.rings.push({ x: e.x, y: e.y, r: 14, maxR: radius, life: 0.38, color: "#ff9a3c" });
    state.shake = Math.max(state.shake, 6);
    state.events.push({ type: "boom" });
    for (const pl of state.players) {
      if (!pl.down && dist2(e.x, e.y, pl.x, pl.y) < radius * radius) {
        hurtPlayer(state, pl, e.dmg * 1.45, e);
      }
    }
    for (const other of [...state.enemies]) {
      if (other === e || other.hp <= 0 || other.kind === "boss") continue;
      if (dist2(e.x, e.y, other.x, other.y) < radius * radius) {
        damageEnemy(state, other, e.dmg * 1.8, owner, { canCrit: false });
      }
    }
  }
  if ((e.affix === "divisor" || (state.modifiers.includes("divisao-geral") && e.gen !== 8 && e.kind !== "boss" && !filhote && rand() < 0.16)) && state.enemies.length < 105) {
    for (let i = 0; i < 2; i++) {
      spawnEnemy(state, e.kind === "hidra" ? "esporo" : e.kind, e.x + (i === 0 ? -30 : 30), e.y + (rand() - 0.5) * 36);
      const child = state.enemies[state.enemies.length - 1];
      if (child) {
        child.gen = 8;
        child.hp *= 0.5;
        child.maxHp *= 0.5;
        child.r *= 0.72;
        child.xp = Math.max(1, Math.round(child.xp * 0.5));
      }
    }
    if (e.affix === "divisor") floatText(state, e.x, e.y - e.r - 16, "ELE SE DIVIDIU!", "#e8a8ff");
  }
  if (e.kind === "boss") {
    state.bosses += 1;
    state.bossActive = false;
    state.shake = Math.max(state.shake, 14);
    const bossName = (BOSSES[e.gen] ?? BOSSES[0]!).name;
    state.events.push({ type: "bosskill", text: `${bossName} absorvido!` });
    floatText(state, e.x, e.y - 90, "CHEFÃO ABSORVIDO!", "#ffc24d", true);
    for (const p of state.players) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.07);
    // Chefão absorvido: poder lendário dele pra todo mundo, fora dos
    // 4 espaços. Já no máximo? Vira moeda e cura.
    const bossPower = BOSS_POWERS[e.gen % BOSS_POWERS.length] ?? BOSS_POWERS[0]!;
    for (const p of state.players) {
      const def = MUTATION_BY_ID.get(bossPower.powerId);
      const cur = p.muts[bossPower.powerId] ?? 0;
      if (def && cur < def.max) {
        p.muts[bossPower.powerId] = cur + 1;
        if (!p.bossPowers.includes(bossPower.powerId)) p.bossPowers.push(bossPower.powerId);
        state.events.push({ type: "unlock", player: p.idx, text: `👑 ${bossPower.name}! ${bossPower.desc}` });
        floatText(state, p.x, p.y - 96, `👑 ${bossPower.name.toUpperCase()}!`, "#ffc24d", true);
      } else {
        p.coinsRun += 120;
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.15);
      }
    }
  }
}

// ---- wave scaling ----
// Enemy strength is a function of the wave (not the clock), so clearing
// fast never punishes you and kiting never makes a wave easier. HP grows
// gently early, then bends upward; endless waves compound on top.
export function waveHpMul(wave: number): number {
  const base = 1 + (wave - 1) * 0.13 + Math.pow(Math.max(0, wave - 9), 1.5) * 0.026;
  return wave > TOTAL_WAVES ? base * Math.pow(1.07, wave - TOTAL_WAVES) : base;
}

export function waveDmgMul(wave: number): number {
  const base = 1 + (wave - 1) * 0.034;
  return wave > TOTAL_WAVES ? base * Math.pow(1.03, wave - TOTAL_WAVES) : base;
}

function waveSpeedMul(wave: number): number {
  return 1 + Math.min(0.28, (wave - 1) * 0.008);
}

export function isBossWave(wave: number): boolean {
  return wave % 5 === 0;
}

// How many budget enemies a wave throws at you. Boss waves have a smaller
// trickle of adds; the boss itself is the main event.
// Co-op balance for 1-4 players: more amebas means more enemies, a bit
// tougher, but DNA and coins scale up too so nobody starves in a group
// (gems and kill coins go to whoever grabs them).
export function coopBudgetMul(players: number): number {
  return 1 + 0.78 * Math.max(0, players - 1);
}
export function coopHpMul(players: number): number {
  return 1 + 0.3 * Math.max(0, players - 1);
}
export function coopBossHpMul(players: number): number {
  return 1 + 0.78 * Math.max(0, players - 1);
}
export function coopRewardMul(players: number): number {
  return 1 + 0.18 * Math.max(0, players - 1);
}

export function waveBudgetFor(wave: number, difficulty: number, players: number): number {
  const diff = DIFFICULTIES[difficulty] ?? DIFFICULTIES[0]!;
  const diffMul = Math.sqrt(diff.spawnMul) * coopBudgetMul(players);
  if (isBossWave(wave)) {
    return Math.round((10 + wave * 0.8) * diffMul);
  }
  const endless = wave > TOTAL_WAVES ? Math.pow(1.05, wave - TOTAL_WAVES) : 1;
  // Hordas finais um pouco mais enxutas: no teste árduo a 16 e a 19
  // duravam mais que chefão sem matar ninguém (arrasto, não perigo).
  const lateTrim = wave === 19 ? 0.76 : wave >= 16 ? 0.84 : wave >= 13 ? 0.92 : 1;
  return Math.round(
    (11 + wave * 2.8 + Math.pow(wave, 1.6) * 0.45) * diffMul * endless * lateTrim,
  );
}

function eliteChance(wave: number, difficulty = 0): number {
  // Elites com afixo entram já na horda 8 (raros) e crescem: é a
  // decisão no meio da horda que quebra o piloto automático. Nas
  // dificuldades finais eles corrompem a placa desde mais cedo.
  const bonus = difficulty >= 6 ? 0.05 : difficulty >= 5 ? 0.03 : 0;
  const fromWave = difficulty >= 5 ? 6 : 8;
  if (wave < fromWave) return 0;
  return Math.min(0.22, 0.014 + Math.max(0, wave - 8) * 0.007 + bonus);
}

let nextEnemyId = 1;

function spawnEnemy(
  state: GameState,
  kind: EnemyKind,
  x?: number,
  y?: number,
  gen = 0,
  opts: { elite?: boolean } = {},
) {
  const base = ENEMY_BASE[kind];
  const diff = DIFFICULTIES[state.difficulty] ?? DIFFICULTIES[0]!;
  const elite = Boolean(opts.elite) && kind !== "boss";
  const affix = elite
    ? (ELITE_AFFIXES[Math.floor(rand() * ELITE_AFFIXES.length)]?.id ?? null)
    : null;
  let hp: number;
  let r: number;
  let speed: number;
  let dmg: number;
  let bossGen = gen;
  if (kind === "boss") {
    const tier = Math.max(0, Math.floor(state.wave / 5) - 1);
    bossGen = tier % BOSSES.length;
    const def = BOSSES[bossGen] ?? BOSSES[0]!;
    // Each boss tier is roughly double the previous one, so endless
    // returns of an early boss still outscale the final boss.
    hp =
      def.hp *
      Math.pow(1.95, Math.floor(tier / BOSSES.length)) *
      (1 + (diff.hpMul - 1) * 0.72) *
      coopBossHpMul(state.players.length);
    r = def.r * (1 + Math.floor(tier / BOSSES.length) * 0.08);
    speed = def.speed * (0.95 + rand() * 0.1);
    dmg = 23 * def.dmgMul * waveDmgMul(state.wave) * diff.dmgMul;
  } else {
    const hpScale =
      waveHpMul(state.wave) *
      diff.hpMul *
      coopHpMul(state.players.length) *
      state.nextEnemyHpMul *
      (kind === "hidra" && gen > 0 ? 0.38 : 1) *
      (elite ? 3.1 : 1) *
      (affix === "veloz" ? 0.78 : affix === "blindado" ? 1.15 : affix === "regenerador" ? 1.15 : 1);
    hp = base.hp * hpScale;
    r = base.r * (kind === "hidra" && gen > 0 ? 0.62 : 1) * (elite ? 1.45 : 1);
    speed =
      base.speed *
      (0.9 + rand() * 0.25) *
      waveSpeedMul(state.wave) *
      state.nextEnemySpeedMul *
      (elite ? 0.92 : 1) *
      (affix === "veloz" ? 1.38 : affix === "blindado" ? 0.82 : 1);
    dmg = base.dmg * waveDmgMul(state.wave) * diff.dmgMul * (elite ? 1.35 : 1);
  }
  let sx = x;
  let sy = y;
  if (sx === undefined || sy === undefined) {
    const anchor = state.players[Math.floor(rand() * state.players.length)] ?? state.players[0];
    // Interceptação: quase metade dos reforços nasce na frente de quem
    // está correndo, cortando a rota de fuga. Correr em círculo sem
    // olhar pra frente deixa de ser escudo — tem bicho novo no caminho.
    const anchorSpeed = anchor ? Math.hypot(anchor.vx, anchor.vy) : 0;
    const a =
      anchor && anchorSpeed > 90 && rand() < 0.45
        ? Math.atan2(anchor.vy, anchor.vx) + (rand() - 0.5) * 2.2
        : rand() * Math.PI * 2;
    // Horda 1 nasce um pouco mais longe: dá tempo de ler o aviso e
    // entender o joystick antes do primeiro bote.
    const d = (state.wave === 1 ? 630 : 540) + rand() * 200;
    sx = (anchor?.x ?? 0) + Math.cos(a) * d;
    sy = (anchor?.y ?? 0) + Math.sin(a) * d;
    const dc = Math.hypot(sx, sy);
    if (dc > ARENA_R - 40) {
      sx *= (ARENA_R - 40) / dc;
      sy *= (ARENA_R - 40) / dc;
    }
  }
  state.enemies.push({
    id: nextEnemyId++,
    kind,
    x: sx, y: sy, vx: 0, vy: 0,
    hp,
    maxHp: hp,
    r,
    speed,
    dmg,
    xp: (kind === "hidra" && gen > 0 ? 3 : base.xp) * (elite ? 5 : 1),
    touchCd: 0,
    poisonT: 0,
    poisonDps: 0,
    burnT: 0,
    burnDps: 0,
    shieldT: 0,
    gen: bossGen,
    elite,
    affix,
    aura: (() => {
      const chance = kind === "boss" ? 0.45 : elite ? 0.6 : state.wave >= 6 ? 0.035 : 0;
      if (rand() >= chance) return null;
      return AURAS[Math.floor(rand() * AURAS.length)]?.id ?? null;
    })(),
    phase: 0,
    slowT: 0,
    slowMul: 0.45,
    stunT: 0,
    shootT: 1 + rand() * 2,
    chargeT: 2 + rand() * 2,
    // Pavio nasce aceso (4,2s até explodir); incubadora choca logo.
    abilityT: kind === "pavio" ? 4.2 : kind === "incubadora" ? 2.6 : 2.5 + rand() * 3,
    telegraphT: 0,
    wob: rand() * Math.PI * 2,
    flashT: 0,
  });
  if (elite) {
    const def = affix ? ELITE_AFFIX_BY_ID.get(affix) : undefined;
    floatText(
      state, sx, sy - r - 18,
      def ? `★ ELITE ${def.icon} ${def.name.toUpperCase()} ★` : "★ ELITE ★",
      def?.color ?? "#ffc24d", true,
    );
    burst(state, sx, sy, def?.color ?? "#ffc24d", 16, 140);
  }
}

function pickSpawnKind(state: GameState): EnemyKind {
  const wave = state.wave;
  const theme = WAVE_THEMES[wave];
  let total = 0;
  const weights: { kind: EnemyKind; w: number }[] = [];
  for (const kind of ENEMY_KINDS) {
    if (kind === "boss") continue;
    // Espécies próprias das dificuldades maiores só entram nelas.
    if (state.difficulty < ENEMY_MIN_DIFFICULTY[kind]) continue;
    const unlock = ENEMY_UNLOCK_WAVE[kind];
    if (wave < unlock) continue;
    let w = ENEMY_WEIGHT[kind];
    let mul = 1;
    // Showcase a species in its first two waves so players learn it.
    // A NK é a exceção: ela entra cedo justamente pra ser rara, então
    // nada de vitrine — o peso dela sobe aos poucos até a horda 8.
    if (wave <= unlock + 1 && unlock > 1 && kind !== "nk") mul *= 1.9;
    if (kind === "nk" && wave < 8) mul *= 0.3 + wave * 0.07;
    // The basic soup thins out late so the scary stuff takes over.
    if ((kind === "bacteria" || kind === "virus") && wave > 14) {
      mul *= Math.max(0.3, 1 - (wave - 14) * 0.08);
    }
    if (theme?.bias[kind]) mul *= theme.bias[kind] ?? 1;
    // Nas dificuldades novas, os bichos mais cruéis dominam a placa.
    if (state.difficulty >= 5 && (kind === "kraken" || kind === "serafim" || kind === "espectro" || kind === "salamandra" || kind === "medusa" || kind === "escaravelho")) {
      mul *= state.difficulty >= 6 ? 1.9 : 1.5;
    }
    // Teto no empilhamento: tema x vitrine x dificuldade inundava a
    // horda 16 de serafins que se curavam em cadeia e a horda nunca
    // acabava (teste árduo 2026-12-26).
    w *= Math.min(3.2, mul);
    if (state.bannedSpecies.includes(kind)) w = 0;
    if (state.huntMark === kind) w *= 2.6;
    if (state.hungerSpecies === kind) w *= 3;
    weights.push({ kind, w });
    total += w;
  }
  let roll = rand() * total;
  for (const entry of weights) {
    roll -= entry.w;
    if (roll <= 0) return entry.kind;
  }
  return "bacteria";
}

// ---- wave campaign state machine ----

export function remainingInWave(state: GameState): number {
  const alive = state.enemies.filter((e) => e.hp > 0).length;
  return Math.max(0, state.waveBudget - state.waveSpawned) + alive;
}

function spawnBudgetEnemy(state: GameState) {
  const kind = pickSpawnKind(state);
  const elite = rand() < eliteChance(state.wave, state.difficulty);
  spawnEnemy(state, kind, undefined, undefined, 0, { elite });
  state.waveSpawned += 1;
}

function startWave(state: GameState, wave: number) {
  state.wave = wave;
  state.waveT = 0;
  state.wavePhase = "fighting";
  state.waveBudget = Math.round(
    waveBudgetFor(wave, state.difficulty, state.players.length) * state.nextBudgetMul,
  );
  state.waveRewardMul = state.nextRewardMul;
  state.nextBudgetMul = 1;
  state.nextRewardMul = 1;
  // nextEnemyHpMul/SpeedMul valem pra horda inteira e zeram no fim
  // dela (waveCleared), porque os reforços nascem ao longo da horda.
  state.waveSpawned = 0;
  state.pendingEvents = [];
  state.spawnT = 0.7;
  for (const p of state.players) {
    p.ready = false;
    p.absorbedWave = 0;
    // Ninguém começa a horda caído (ex.: entrou no meio da lojinha ou
    // caiu bem no fim da horda anterior): levanta com 35% de vida.
    if (p.down && !state.over) {
      p.down = false;
      p.reviveP = 0;
      p.hp = Math.max(p.hp, p.maxHp * 0.35);
    }
    // Escudo de Muco (passiva lendária): escudo fresquinho a cada horda.
    const muco = p.passives["escudo-muco"] ?? 0;
    if (muco > 0 && !p.down) {
      p.shieldHp = Math.max(p.shieldHp, 24 * muco);
      p.shieldT = Math.max(p.shieldT, 25);
    }
  }

  const newSpecies = ENEMY_KINDS.filter(
    (k) =>
      k !== "boss" &&
      ENEMY_UNLOCK_WAVE[k] === wave &&
      state.difficulty >= ENEMY_MIN_DIFFICULTY[k],
  );
  const theme = WAVE_THEMES[wave];
  const endless = wave > state.totalWaves;
  let text: string;
  if (isBossWave(wave)) {
    const boss = bossForWave(wave);
    text = endless
      ? `${boss.name} voltou, ainda mais forte! ${boss.tagline}`
      : `${boss.name}! ${boss.tagline}`;
  } else if (theme) {
    text = theme.text;
  } else if (endless) {
    text = "O infinito aperta: mais bichos, mais fortes, sem parar.";
  } else if (wave === 1) {
    text = "Sobreviva às 20 hordas. Um chefão guarda cada 5ª horda!";
  } else {
    text = `${state.waveBudget} bichos a caminho. Boa sorte!`;
  }
  if (newSpecies.length > 0 && wave > 1) {
    text += ` Novo bicho: ${newSpecies.map((k) => ENEMY_NAMES[k]).join(" e ")}!`;
  }
  state.events.push({
    type: "wavestart",
    text: `Horda ${wave}${endless ? " ∞" : `/${state.totalWaves}`} — ${text}`,
  });

  if (isBossWave(wave)) {
    state.bossActive = true;
    spawnEnemy(state, "boss");
    if (state.modifiers.includes("chefao-duplo")) {
      // Desafio opt-in: dois chefões, cada um um pouco mais fraco.
      const first = state.enemies[state.enemies.length - 1];
      if (first) { first.hp *= 0.68; first.maxHp *= 0.68; }
      spawnEnemy(state, "boss", -(first?.x ?? 300), -(first?.y ?? 0));
      const second = state.enemies[state.enemies.length - 1];
      if (second) { second.hp *= 0.68; second.maxHp *= 0.68; }
    }
    const bossDef = bossForWave(wave);
    state.events.push({
      type: "boss",
      text: state.modifiers.includes("chefao-duplo")
        ? `DOIS ${bossDef.name} entraram na placa! ${bossDef.tip}`
        : `${bossDef.name} entrou na placa! ${bossDef.tip}`,
    });
    state.shake = Math.max(state.shake, 12);
    for (const e of state.enemies) {
      if (e.kind !== "boss") continue;
      state.rings.push({ x: e.x, y: e.y, r: 20, maxR: e.r * 2.6, life: 0.6, color: bossDef.color });
      floatText(state, e.x, e.y - e.r - 34, `👹 ${bossDef.name.toUpperCase()}`, bossDef.color, true);
      burst(state, e.x, e.y, bossDef.color, 44, 240);
    }
    const adds = Math.min(6, state.waveBudget);
    for (let i = 0; i < adds; i++) spawnBudgetEnemy(state);
  } else {
    // An opening pack so the wave starts with action, not waiting.
    // Na horda 1 o pacote é menor: é a horda de aprender a nadar.
    const pack = state.wave === 1
      ? 4
      : Math.max(4, Math.round(state.waveBudget * 0.3));
    for (let i = 0; i < pack; i++) spawnBudgetEnemy(state);
  }
}

function waveCleared(state: GameState) {
  const diff = DIFFICULTIES[state.difficulty] ?? DIFFICULTIES[0]!;
  state.nextEnemyHpMul = 1;
  state.nextEnemySpeedMul = 1;
  // Leftover adds burst into DNA when the boss falls: clean, satisfying,
  // and the shop opens on a quiet dish.
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    e.hp = -99999;
    burst(state, e.x, e.y, "#ffc24d", 10, 130);
    for (let i = 0; i < Math.min(4, e.xp); i++) {
      const a = rand() * Math.PI * 2;
      state.gems.push({
        x: e.x, y: e.y, v: 1,
        vx: Math.cos(a) * 90, vy: Math.sin(a) * 90,
      });
    }
  }
  state.enemies = state.enemies.filter((e) => e.hp > -9000);
  state.projs = state.projs.filter((pr) => pr.from === "player");

  const bonus = Math.round(
    (32 + state.wave * 3.5) * (1 + state.difficulty * 0.18) *
      (state.modifiers.includes("sem-loja") ? 1.4 : 1),
  );
  for (const p of state.players) {
    const pBonus = Math.round(bonus * (1 + (p.talents["ganancia-primordial"] ?? 0) * 0.05));
    p.coinsRun += pBonus;
    // 💰 Moedas da loja: pagas por horda vencida (valor por horda e
    // dificuldade), separadas das moedas da run. Ganância Primordial
    // também rende aqui. Creditadas na carteira no fim da partida.
    const shopGain = Math.round(
      shopCoinsForWave(state.wave, state.difficulty) *
        (1 + (p.talents["ganancia-primordial"] ?? 0) * 0.05),
    );
    p.shopCoinsRun += shopGain;
    // Quem caiu na horda levanta pra lojinha: sem isso o jogador caído
    // não conseguia comprar nem roletar (buyPassive/rerollShop recusam
    // quem está down) e só restava pular pra próxima horda — bug
    // relatado no celular em 2026-12-26.
    if (p.down) {
      p.down = false;
      p.reviveP = 0;
      p.hp = Math.max(p.hp, p.maxHp * 0.35);
      state.events.push({ type: "revive", player: p.idx, text: `${p.name} levantou pra lojinha!` });
    }
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.08);
    p.ready = false;
    burst(state, p.x, p.y, "#2ee6a8", 26, 180);
    floatText(state, p.x, p.y - 70, `HORDA ${state.wave} VENCIDA! +${pBonus} 🪙 · +${shopGain} 💰`, "#2ee6a8", true);
  }
  dropHeal(state, state.players[0]?.x ?? 0, (state.players[0]?.y ?? 0) - 120);

  if (state.wave === state.totalWaves && !state.victory) {
    state.victory = true;
    state.awaitingChoice = true;
    state.wavePhase = "choice";
    const victoryBonus = 150 * (state.difficulty + 1);
    for (const p of state.players) {
      p.coinsRun += victoryBonus;
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.5);
      burst(state, p.x, p.y, "#ffc24d", 60, 260);
      floatText(state, p.x, p.y - 96, "VITÓRIA!", "#ffc24d", true);
    }
    state.events.push({
      type: "victory",
      text: `Você venceu as ${state.totalWaves} hordas no ${diff.name}! Continue no infinito ou volte ao menu.`,
    });
    state.shake = Math.max(state.shake, 8);
    return;
  }

  state.huntMark = null;
  state.hungerSpecies = null;
  openShop(state);
  state.events.push({
    type: "waveclear",
    text: `Horda ${state.wave} vencida! A lojinha sorteou 3 passivas pra você.`,
  });
}

function updateWaves(state: GameState, dt: number) {
  if (state.wavePhase !== "fighting") return;
  const alive = state.enemies.filter((e) => e.hp > 0).length;
  const cap = Math.max(12, Math.round(
    (26 + state.wave * 1.3) * (1 + 0.22 * Math.max(0, state.players.length - 1)) *
      state.entityCapMul,
  ));
  if (state.waveSpawned < state.waveBudget) {
    state.spawnT -= dt;
    if (state.spawnT <= 0 && alive < cap) {
      // Trickle pacing: spread the budget over ~40-65s so a wave has
      // time to breathe, but hurry up when the dish is nearly empty so
      // strong builds never stand around waiting.
      const targetSeconds = 30 + state.wave;
      let interval = targetSeconds / Math.max(1, state.waveBudget);
      if (alive <= 3) interval *= 0.4;
      else if (alive < cap * 0.35) interval *= 0.7;
      const batch = interval < 0.32 ? 2 : 1;
      for (let i = 0; i < batch && state.waveSpawned < state.waveBudget; i++) {
        spawnBudgetEnemy(state);
      }
      state.spawnT = Math.max(0.22, interval);
    }
  }
  const bossAlive = state.enemies.some((e) => e.kind === "boss" && e.hp > 0);
  // The boss spawns the moment its wave starts, so no living boss means
  // it fell (killEnemy also clears bossActive; this is belt and braces).
  const done = isBossWave(state.wave)
    ? !bossAlive
    : state.waveSpawned >= state.waveBudget && alive === 0;
  if (done) waveCleared(state);
}

// Player chose to keep going after wave 20: shop first, then wave 21.
export function continueEndless(state: GameState) {
  if (!state.awaitingChoice) return;
  state.awaitingChoice = false;
  openShop(state);
  for (const p of state.players) p.ready = false;
  state.events.push({
    type: "waveclear",
    text: `Modo infinito! Reforce as passivas na lojinha e encare a horda ${state.wave + 1}.`,
  });
}

// Host/solo starts the next wave from the shop.
export function startNextWave(state: GameState) {
  if (state.wavePhase !== "shop") return;
  startWave(state, state.wave + 1);
}

export function setReady(state: GameState, playerIdx: number, ready: boolean) {
  const p = state.players[playerIdx];
  if (p) p.ready = ready;
}

// A lojinha abre com 3 passivas sorteadas por jogador (do catálogo de
// 30, pesando a raridade) e a 1ª roleta grátis pra quem não curtiu.
function openShop(state: GameState) {
  state.wavePhase = "shop";
  state.huntOptions = rollHuntOptions(state);
  const semLoja = state.modifiers.includes("sem-loja");
  for (const p of state.players) {
    p.shopRerolls = 0;
    if (semLoja) {
      p.shopOffers = [];
      continue;
    }
    p.shopOffers = rollPassiveOffers(p.passives, 3, [], {
      banned: p.banned,
      guaranteeEpic: p.shopPity >= SHOP_PITY_LIMIT,
    });
    p.shopPity = p.shopOffers.some((id) =>
      ["epico", "lendario", "mitico"].includes(powerRarity(id)),
    )
      ? 0
      : p.shopPity + 1;
  }
  openPetriEvent(state);
}

// Qual evento abre depois de cada horda: Petri no começo/meio, rumo
// no fim (muda o estilo da build), e no infinito a placa continua
// pregando peças. Run curta comprime o calendário.
function openPetriEvent(state: GameState) {
  const w = state.wave;
  const short = state.totalWaves === 10;
  let kind: "petri" | "rumo" | null = null;
  if (short) {
    if (w === 3 || w === 6) kind = "petri";
    else if (w === 8) kind = "rumo";
  } else if (w > state.totalWaves) {
    if (w % 5 === 3) kind = "petri";
  } else {
    if (w === 3 || w === 6 || w === 9) kind = "petri";
    else if (w === 12 || w === 16) kind = "rumo";
    else if (w === 18) kind = "petri";
  }
  if (!kind) return;
  const pool = PETRI_EVENTS.filter((e) => e.kind === kind);
  state.pendingEvents = state.players
    .filter((p) => !p.away)
    .map((p) => {
      const options: string[] = [];
      const bag = [...pool];
      while (options.length < 3 && bag.length > 0) {
        const idx = Math.floor(rand() * bag.length);
        const [pick] = bag.splice(idx, 1);
        if (pick) options.push(pick.id);
      }
      return { player: p.idx, kind: kind as "petri" | "rumo", options };
    });
  state.events.push({
    type: "horde",
    text: kind === "rumo"
      ? "🧬 Escolha de rumo na lojinha: uma decisão que muda o estilo da sua build!"
      : "🧫 Evento de Petri na lojinha: risco e recompensa, você decide!",
  });
}

function grantPower(state: GameState, p: Player, id: string): boolean {
  const activeDef = ACTIVE_BY_ID.get(id);
  if (activeDef) {
    if ((p.actives[id] ?? 0) >= activeDef.max) return false;
    p.actives[id] = (p.actives[id] ?? 0) + 1;
    p.activeCds[id] = 0;
  } else {
    const def = MUTATION_BY_ID.get(id);
    if (!def || (p.muts[id] ?? 0) >= def.max) return false;
    p.muts[id] = (p.muts[id] ?? 0) + 1;
  }
  const beforeHp = p.maxHp;
  statsFor(p);
  if (p.maxHp > beforeHp) p.hp += p.maxHp - beforeHp;
  for (const s of activeSynergies(combinedBuild(p))) {
    if (!p.announcedSynergies.includes(s.id)) {
      p.announcedSynergies.push(s.id);
      state.events.push({ type: "combo", player: p.idx, text: `${s.name} — ${s.desc}` });
    }
  }
  return true;
}

export function chooseEvent(state: GameState, playerIdx: number, eventId: string): boolean {
  const idx = state.pendingEvents.findIndex((e) => e.player === playerIdx);
  if (idx < 0) return false;
  const pending = state.pendingEvents[idx];
  if (!pending || !pending.options.includes(eventId)) return false;
  const p = state.players[playerIdx];
  if (!p) return false;
  state.pendingEvents.splice(idx, 1);
  const beforeHp = p.maxHp;
  switch (eventId) {
    case "nutriente-risco":
      p.hp = Math.max(1, p.hp - p.maxHp * 0.15);
      p.mods.dmgMul *= 1.08;
      break;
    case "antibiotico":
      // Efeito compartilhado não empilha no coop: só o primeiro
      // antibiótico da lojinha vale; os outros viram moedas.
      if (state.nextRewardMul <= 1) {
        state.nextEnemyHpMul *= 1.18;
        state.nextEnemySpeedMul *= 1.08;
        state.nextRewardMul *= 1.45;
      } else {
        p.coinsRun += 50 + state.wave * 4;
      }
      break;
    case "divisao-evento":
      // Divisão no máximo (4): o evento cai pra Órbita, não desperdiça.
      if (!grantPower(state, p, "divisao")) grantPower(state, p, "orbita");
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.12);
      break;
    case "mutagenico": {
      const owned = combinedBuild(p);
      const pool = [...MUTATIONS, ...ACTIVES].filter(
        (d) => (owned[d.id] ?? 0) < d.max && p.unlocked.includes(d.id) && !p.banned.includes(d.id),
      );
      const pick = pool[Math.floor(rand() * pool.length)];
      if (pick) grantPower(state, p, pick.id);
      p.mods.hpMul *= 0.94;
      break;
    }
    case "placa-dourada":
      p.coinsRun += 110 + state.wave * 10;
      // Orçamento compartilhado também não empilha no coop.
      if (state.nextBudgetMul <= 1) state.nextBudgetMul *= 1.25;
      break;
    case "banho-nutriente":
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.45);
      p.bansUsed = Math.max(0, p.bansUsed - 1);
      p.pity = Math.max(p.pity, PITY_LIMIT);
      break;
    case "rumo-predadora":
      p.mods.dmgMul *= 1.28; p.mods.hpMul *= 0.88;
      grantPower(state, p, "garra");
      break;
    case "rumo-colosso":
      p.mods.hpMul *= 1.35; p.mods.armorAdd += 4; p.mods.speedMul *= 0.92;
      grantPower(state, p, "carapaca");
      break;
    case "rumo-enxame":
      p.mods.dmgMul *= 0.94;
      if (!grantPower(state, p, "divisao")) grantPower(state, p, "orbita");
      if (!grantPower(state, p, "divisao")) grantPower(state, p, "orbita");
      if (!grantPower(state, p, "orbita")) grantPower(state, p, "divisao");
      break;
    case "rumo-vampira":
      p.mods.lifestealAdd += 0.004; p.mods.regenAdd += 0.5; p.mods.hpMul *= 0.94;
      grantPower(state, p, "presas");
      break;
    case "rumo-relampago":
      p.mods.speedMul *= 1.16; p.mods.dashMul *= 0.75; p.mods.critAdd += 0.08;
      grantPower(state, p, "flagelo");
      break;
    case "rumo-toxina":
      p.mods.dmgMul *= 1.1;
      grantPower(state, p, "veneno");
      grantPower(state, p, "veneno");
      grantPower(state, p, "espinhos");
      break;
    default:
      return false;
  }
  statsFor(p);
  if (p.maxHp > beforeHp) p.hp += p.maxHp - beforeHp;
  if (p.hp > p.maxHp) p.hp = p.maxHp;
  const def = PETRI_EVENT_BY_ID.get(eventId);
  floatText(state, p.x, p.y - 72, `${def?.icon ?? "🧫"} ${def?.name ?? ""}`, def?.color ?? "#2ee6a8", true);
  burst(state, p.x, p.y, def?.color ?? "#2ee6a8", 30, 190);
  state.events.push({ type: "choice", player: p.idx, text: def?.name });
  return true;
}

export function skipEvent(state: GameState, playerIdx: number): boolean {
  const idx = state.pendingEvents.findIndex((e) => e.player === playerIdx);
  if (idx < 0) return false;
  state.pendingEvents.splice(idx, 1);
  return true;
}

// Roletar: troca as 3 ofertas por outras sorteadas. A 1ª é grátis; as
// próximas custam moedas, subindo a cada roleta (ver rerollPrice).
export function rerollShop(state: GameState, playerIdx: number): boolean {
  if (state.wavePhase !== "shop" || state.over) return false;
  const p = state.players[playerIdx];
  if (!p || p.down) return false;
  const price = rerollPrice(p.shopRerolls, state.wave);
  if (p.coinsRun < price) return false;
  if (state.modifiers.includes("sem-loja")) return false;
  p.coinsRun -= price;
  p.shopRerolls += 1;
  p.shopOffers = rollPassiveOffers(p.passives, 3, p.shopOffers, {
    banned: p.banned,
    guaranteeEpic: p.shopPity >= SHOP_PITY_LIMIT,
  });
  p.shopPity = p.shopOffers.some((id) =>
    ["epico", "lendario", "mitico"].includes(powerRarity(id)),
  )
    ? 0
    : p.shopPity + 1;
  floatText(state, p.x, p.y - 60, "🎲 Roletou!", "#ffc24d", true);
  burst(state, p.x, p.y, "#ffc24d", 18, 150);
  state.events.push({ type: "choice", player: p.idx, text: "roleta" });
  return true;
}

// Buy a passive (or the healing potion) with run coins, between waves.
// Só dá pra comprar uma das 3 ofertas sorteadas; o espaço comprado é
// reposto por outra passiva sorteada na hora.
export function buyPassive(state: GameState, playerIdx: number, passiveId: string): boolean {
  if (state.wavePhase !== "shop" || state.over) return false;
  const p = state.players[playerIdx];
  if (!p || p.down) return false;
  if (passiveId === "pocao") {
    const price = potionPrice(state.wave);
    if (p.coinsRun < price || p.hp >= p.maxHp - 0.5) return false;
    p.coinsRun -= price;
    const heal = p.maxHp * 0.32;
    p.hp = Math.min(p.maxHp, p.hp + heal);
    floatText(state, p.x, p.y - 60, `+${Math.round(heal)} 💚`, "#3ce88a", true);
    burst(state, p.x, p.y, "#3ce88a", 24, 150);
    state.events.push({ type: "heal", player: p.idx });
    return true;
  }
  const def = PASSIVE_BY_ID.get(passiveId);
  if (!def || !p.shopOffers.includes(passiveId)) return false;
  const lvl = p.passives[passiveId] ?? 0;
  if (lvl >= def.max) return false;
  const price = passivePrice(def, lvl, state.wave, state.difficulty);
  if (p.coinsRun < price) return false;
  p.coinsRun -= price;
  const beforeHp = p.maxHp;
  p.passives[passiveId] = lvl + 1;
  statsFor(p);
  if (p.maxHp > beforeHp) p.hp += p.maxHp - beforeHp;
  floatText(state, p.x, p.y - 60, `${def.icon} ${def.name} ${lvl + 1}`, def.color, true);
  burst(state, p.x, p.y, def.color, 22, 160);
  state.events.push({ type: "choice", player: p.idx, text: def.name });
  // O espaço comprado é reposto por outra passiva sorteada (sem repetir
  // as que já estão na vitrine nem a que acabou de sair, se der).
  const slot = p.shopOffers.indexOf(passiveId);
  const others = p.shopOffers.filter((_, i) => i !== slot);
  const [refill] = rollPassiveOffers(p.passives, 1, [...others, passiveId], {
    banned: p.banned,
  });
  if (slot >= 0) {
    if (refill) p.shopOffers[slot] = refill;
    else p.shopOffers.splice(slot, 1);
  }
  return true;
}

// Vender 1 nível de passiva no pause (mexer na build no meio da run):
// devolve metade do preço daquele nível em moedas da partida.
export function passiveSellValue(def: PassiveDef, lvl: number, wave: number, difficulty = 0): number {
  return Math.floor(passivePrice(def, Math.max(0, lvl - 1), wave, difficulty) / 2);
}

export function sellPassive(state: GameState, playerIdx: number, passiveId: string): boolean {
  if (state.over) return false;
  const p = state.players[playerIdx];
  if (!p || p.down) return false;
  const def = PASSIVE_BY_ID.get(passiveId);
  const lvl = p.passives[passiveId] ?? 0;
  if (!def || lvl <= 0) return false;
  const refund = passiveSellValue(def, lvl, state.wave, state.difficulty);
  p.passives[passiveId] = lvl - 1;
  statsFor(p);
  if (p.hp > p.maxHp) p.hp = p.maxHp;
  p.coinsRun += refund;
  floatText(state, p.x, p.y - 60, `${def.icon} vendeu · +🪙 ${refund}`, "#ffc24d", true);
  burst(state, p.x, p.y, "#ffc24d", 16, 140);
  state.events.push({ type: "choice", player: p.idx, text: `vendeu ${def.name}` });
  return true;
}

function zapChain(state: GameState, owner: Player, fromX: number, fromY: number, jumps: number, dmg: number) {
  const hit = new Set<Enemy>();
  let cx = fromX;
  let cy = fromY;
  const pts = [{ x: owner.x, y: owner.y }];
  for (let i = 0; i < jumps; i++) {
    let best: Enemy | undefined;
    let bestD = 260 * 260;
    for (const e of state.enemies) {
      if (e.hp <= 0 || hit.has(e)) continue;
      const d = dist2(cx, cy, e.x, e.y);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best) break;
    hit.add(best);
    pts.push({ x: best.x, y: best.y });
    const stun = statsFor(owner).synergies.some((s) => s.id === "tempestade") && rand() < 0.3;
    if (stun) best.stunT = Math.max(best.stunT, 0.8);
    damageEnemy(state, best, dmg, owner, { canCrit: false, src: "eletrico" });
    cx = best.x;
    cy = best.y;
  }
  if (pts.length > 1) {
    state.zaps.push({ pts, life: 0.16 });
    state.events.push({ type: "zap", player: owner.idx });
  }
}

// Area blast around a point: damage + outward push + ring/particles.
function explodeAt(
  state: GameState,
  x: number,
  y: number,
  radius: number,
  dmg: number,
  owner: Player,
  push: number,
  color: string,
  src = "explosao",
) {
  state.rings.push({ x, y, r: 12, maxR: radius, life: 0.4, color });
  burst(state, x, y, color, 22, 210);
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d > radius + e.r) continue;
    const a = Math.atan2(e.y - y, e.x - x);
    const fall = 1 - Math.min(0.55, (d / (radius + e.r)) * 0.55);
    damageEnemy(state, e, dmg * fall, owner, {
      knockX: Math.cos(a) * push,
      knockY: Math.sin(a) * push,
      src,
    });
  }
}

// Central player-damage path: dodge (asas), shield bubble, armor, down.
function hurtPlayer(state: GameState, p: Player, raw: number, attacker?: Enemy): boolean {
  if (p.down || p.dashT > 0 || (p.timers["fantasma"] ?? 0) > 0) return false;
  const stats = statsFor(p);
  const dodgeChance = stats.dodge + (p.invisT > 0 ? 0.45 : 0);
  if (rand() < dodgeChance) {
    state.events.push({ type: "dodge", player: p.idx });
    floatText(state, p.x, p.y - stats.radius - 14, "desviou!", "#a8e2ff");
    if (stats.synergies.some((s) => s.id === "libelula")) {
      healLifesteal(p, 1.5);
      p.speedSurgeT = Math.max(p.speedSurgeT, 1);
    }
    return false;
  }
  // Armadura tem retorno decrescente e nunca apaga o golpe inteiro:
  // empilhar 35 de armadura não pode deixar tudo em 1 de dano.
  const armorEff =
    stats.armor <= 12 ? stats.armor : 12 + (stats.armor - 12) * 0.45;
  const antiStall = state.waveT > 120 ? 1 + Math.min(0.35, (state.waveT - 120) * 0.0025) : 1;
  let dealt = Math.max(1, raw * antiStall * 0.18, raw * antiStall - armorEff);
  if (p.shieldT > 0 && p.shieldHp > 0) {
    const absorbed = Math.min(p.shieldHp, dealt);
    p.shieldHp -= absorbed;
    dealt -= absorbed;
    burst(state, p.x, p.y, "#c792ff", 5, 90);
    if (p.shieldHp <= 0) p.shieldT = 0;
    if (dealt <= 0) return true;
  }
  p.hp -= dealt;
  p.hurtT = 0.35;
  state.events.push({ type: "hurt", player: p.idx });
  burst(state, p.x, p.y, "#ff5c5c", 8, 130);
  // Membrana Espelho: send the hit right back.
  const espelho = p.muts["espelho"] ?? 0;
  if (espelho > 0 && attacker && attacker.hp > 0) {
    const mul = stats.synergies.some((s) => s.id === "fortalezaespelhada") ? 1.6 : 1;
    const a = Math.atan2(attacker.y - p.y, attacker.x - p.x);
    damageEnemy(state, attacker, raw * (0.3 + espelho * 0.28) * mul, p, {
      src: "espelho",
      knockX: Math.cos(a) * 330,
      knockY: Math.sin(a) * 330,
      canCrit: false,
    });
    burst(state, attacker.x, attacker.y, "#d8f4ff", 7, 120);
  }
  // Sangue Ácido (passiva da lojinha): devolve parte do dano recebido.
  const acido = p.passives["sangue-acido"] ?? 0;
  if (acido > 0 && attacker && attacker.hp > 0) {
    damageEnemy(state, attacker, raw * 0.14 * acido, p, { canCrit: false, src: "sangue-acido" });
    burst(state, attacker.x, attacker.y, "#a8e83c", 6, 120);
  }
  // Casca Espinhosa (talento): devolve parte do dano a quem bateu.
  const espinhosa = p.talents["casca-espinhosa"] ?? 0;
  if (espinhosa > 0 && attacker && attacker.hp > 0) {
    damageEnemy(state, attacker, raw * 0.11 * espinhosa, p, { canCrit: false, src: "casca-espinhosa" });
    burst(state, attacker.x, attacker.y, "#a8e83c", 6, 120);
  }
  // Casca Explosiva: getting hit sets off the shell (with a cooldown).
  const casca = p.muts["casca"] ?? 0;
  if (casca > 0 && (p.timers["casca"] ?? 0) <= 0 && p.hp > 0) {
    p.timers["casca"] = 2.2;
    const erico = stats.synergies.some((s) => s.id === "cascaerico");
    explodeAt(
      state, p.x, p.y, 130 + casca * 12,
      (18 + casca * 13) * (erico ? 1.8 : 1), p, 460, "#e8c88a", "casca",
    );
    state.events.push({ type: "boom", player: p.idx });
  }
  if (p.hp <= 0 && (p.talents["segunda-chance"] ?? 0) > 0 && !p.secondChanceUsed) {
    // Segunda Chance (talento lendário): revive na hora, 1× por partida.
    p.secondChanceUsed = true;
    p.hp = p.maxHp * 0.35;
    p.timers["fantasma"] = 1.2;
    p.hurtT = 0;
    burst(state, p.x, p.y, "#ffc24d", 46, 240);
    floatText(state, p.x, p.y - 80, "💚 SEGUNDA CHANCE!", "#ffc24d", true);
    state.events.push({ type: "revive", player: p.idx, text: `${p.name} usou a Segunda Chance!` });
    return true;
  }
  if (p.hp <= 0) {
    p.hp = 0;
    p.down = true;
    p.reviveP = 0;
    p.shieldT = 0;
    p.shieldHp = 0;
    state.events.push({ type: "down", player: p.idx, text: `${p.name} caiu!` });
    burst(state, p.x, p.y, "#ff5c5c", 40, 220);
    if (state.players.every((q) => q.down)) {
      state.over = true;
      state.events.push({ type: "over" });
    }
  }
  return true;
}

function fireActive(state: GameState, p: Player, id: string) {
  const lvl = p.actives[id] ?? 0;
  const def = ACTIVE_BY_ID.get(id);
  if (!def || lvl <= 0 || p.down || (p.activeCds[id] ?? 0) > 0) return;
  const stats = statsFor(p);
  const has = (s: string) => stats.synergies.some((x) => x.id === s);
  p.activeCds[id] = def.cooldown(lvl) * (id === "cura" && has("coracao") ? 0.85 : 1);
  if (id === "cura") {
    const heal = p.maxHp * (0.13 + lvl * 0.05);
    p.hp = Math.min(p.maxHp, p.hp + heal);
    floatText(state, p.x, p.y - stats.radius - 18, `+${Math.round(heal)}`, "#3ce88a", true);
    burst(state, p.x, p.y, "#3ce88a", 24, 130);
    state.rings.push({ x: p.x, y: p.y, r: 10, maxR: stats.radius + 46, life: 0.45, color: "#3ce88a" });
    if (has("coracao")) {
      const partner = state.players.find((q) => q.idx !== p.idx && !q.down);
      if (partner) {
        partner.hp = Math.min(partner.maxHp, partner.hp + heal * 0.5);
        burst(state, partner.x, partner.y, "#3ce88a", 18, 120);
      }
    }
    state.events.push({ type: "heal", player: p.idx });
  } else if (id === "gosma") {
    const dps = (10 + lvl * 7) * (has("gosmaacida") ? 1.55 : 1);
    state.puddles.push({
      x: p.x, y: p.y,
      r: 82 + lvl * 14,
      life: 4.5 + lvl * 0.8,
      maxLife: 4.5 + lvl * 0.8,
      dps,
      owner: p.idx,
    });
    if (state.puddles.length > 14) state.puddles.shift();
    burst(state, p.x, p.y, "#7ee83c", 20, 110);
    state.events.push({ type: "slime", player: p.idx });
  } else if (id === "onda") {
    const radius = 185 + lvl * 28;
    const dmg = 22 + lvl * 15 + (has("erico") ? 10 + (p.muts["espinhos"] ?? 0) * 10 : 0);
    state.rings.push({ x: p.x, y: p.y, r: 14, maxR: radius, life: 0.4, color: "#38c8ff" });
    state.shake = Math.max(state.shake, 5);
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d > radius + e.r) continue;
      const a = Math.atan2(e.y - p.y, e.x - p.x);
      e.stunT = Math.max(e.stunT, 0.4 + lvl * 0.22 + (has("ondaglacial") ? 0.9 : 0));
      if (has("ondaglacial")) e.slowT = Math.max(e.slowT, 2);
      damageEnemy(state, e, dmg, p, {
        src: "onda",
        knockX: Math.cos(a) * 560,
        knockY: Math.sin(a) * 560,
      });
    }
    state.events.push({ type: "wave", player: p.idx });
  } else if (id === "escudo") {
    p.shieldHp = (28 + lvl * 24) * (has("bolhafortaleza") ? 1.6 : 1);
    p.shieldT = 3.5 + lvl * 0.7;
    burst(state, p.x, p.y, "#c792ff", 18, 120);
    state.events.push({ type: "shield", player: p.idx });
  } else if (id === "explosao") {
    explodeAt(state, p.x, p.y, 200 + lvl * 30, 52 + lvl * 38, p, 620, "#ff7a3c");
    state.shake = Math.max(state.shake, 9);
    state.events.push({ type: "boom", player: p.idx });
  } else if (id === "salto") {
    const dist = 260 + lvl * 40;
    const fromX = p.x;
    const fromY = p.y;
    burst(state, p.x, p.y, "#a86bff", 24, 170);
    p.x += Math.cos(p.facing) * dist;
    p.y += Math.sin(p.facing) * dist;
    const dc = Math.hypot(p.x, p.y);
    const maxD = ARENA_R - stats.radius;
    if (dc > maxD) {
      p.x *= maxD / dc;
      p.y *= maxD / dc;
    }
    p.dashT = Math.max(p.dashT, 0.35);
    // The quantum trail cuts everything between the two points.
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      const steps = 8;
      for (let i = 0; i <= steps; i++) {
        const tx = fromX + ((p.x - fromX) * i) / steps;
        const ty = fromY + ((p.y - fromY) * i) / steps;
        if (dist2(tx, ty, e.x, e.y) < (stats.radius + e.r) ** 2) {
          damageEnemy(state, e, 22 + lvl * 12, p, { canCrit: false, src: "salto" });
          break;
        }
      }
    }
    state.beams.push({ x1: fromX, y1: fromY, x2: p.x, y2: p.y, color: "#a86bff", life: 0.28 });
    burst(state, p.x, p.y, "#a86bff", 24, 170);
    state.events.push({ type: "teleport", player: p.idx });
  } else if (id === "furia") {
    p.buffT = 3.6 + lvl * 0.7;
    burst(state, p.x, p.y, "#ff4d4d", 34, 220);
    state.rings.push({ x: p.x, y: p.y, r: 12, maxR: stats.radius + 70, life: 0.45, color: "#ff4d4d" });
    floatText(state, p.x, p.y - stats.radius - 24, "FÚRIA!", "#ff4d4d", true);
    state.events.push({ type: "boom", player: p.idx });
  } else if (id === "vortice") {
    const radius = 320 + lvl * 35;
    state.rings.push({ x: p.x, y: p.y, r: radius, maxR: stats.radius + 30, life: 0.5, color: "#38c8ff" });
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d > radius + e.r) continue;
      const a = Math.atan2(p.y - e.y, p.x - e.x);
      // Chefão sente o dano, mas não é sugado nem atordoado.
      if (e.kind !== "boss") {
        e.stunT = Math.max(e.stunT, has("vorticegelo") ? 1.5 : 0.95);
        e.slowT = Math.max(e.slowT, 1.4);
        e.slowMul = Math.min(e.slowMul, 0.45);
      }
      damageEnemy(state, e, 26 + lvl * 17, p, {
        src: "vortice",
        knockX: e.kind === "boss" ? 0 : Math.cos(a) * 720,
        knockY: e.kind === "boss" ? 0 : Math.sin(a) * 720,
      });
    }
    burst(state, p.x, p.y, "#38c8ff", 26, 200);
    state.events.push({ type: "vortex", player: p.idx });
  } else if (id === "zero") {
    const radius = 260 + lvl * 35;
    state.rings.push({ x: p.x, y: p.y, r: 14, maxR: radius, life: 0.5, color: "#a8e8ff" });
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      if (dist2(p.x, p.y, e.x, e.y) > (radius + e.r) ** 2) continue;
      e.stunT = Math.max(e.stunT, (1 + lvl * 0.28) * (e.kind === "boss" ? 0.35 : 1));
      e.slowT = Math.max(e.slowT, 2.4);
      damageEnemy(state, e, 15 + lvl * 12, p, { canCrit: false, src: "zero" });
      burst(state, e.x, e.y, "#a8e8ff", 5, 80);
    }
    state.events.push({ type: "freeze", player: p.idx });
  } else if (id === "enxame") {
    const n = 3 + lvl;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      state.allies.push({
        x: p.x + Math.cos(a) * 46,
        y: p.y + Math.sin(a) * 46,
        vx: Math.cos(a) * 160,
        vy: Math.sin(a) * 160,
        life: 8 + lvl * 1.2,
        owner: p.idx,
        wob: rand() * Math.PI * 2,
      });
    }
    burst(state, p.x, p.y, "#2ee6a8", 26, 180);
    state.events.push({ type: "summon", player: p.idx });
  }
}

// At most four active buttons fit a thumb (and the Q/E/R/F keys), so a
// build picks four actives and levels those; the rest wait for another run.
export const MAX_ACTIVES = 4;

function rollOptions(p: Player, exclude: string[] = [], semLoja = false, state?: GameState): string[] {
  const owned = combinedBuild(p);
  const ownedActiveCount = ACTIVES.filter((a) => (p.actives[a.id] ?? 0) > 0).length;
  const slotsFull = absorbedSlotsUsed(p) >= MAX_ABSORBED_POWERS;
  const pool = [
    ...MUTATIONS.filter(
      (m) => (p.muts[m.id] ?? 0) < m.max && p.unlocked.includes(m.id) && !p.banned.includes(m.id) &&
        (!slotsFull || (p.muts[m.id] ?? 0) > 0),
    ),
    ...ACTIVES.filter(
      (a) =>
        (p.actives[a.id] ?? 0) < a.max &&
        p.unlocked.includes(a.id) &&
        !p.banned.includes(a.id) &&
        ((p.actives[a.id] ?? 0) > 0 || (ownedActiveCount < MAX_ACTIVES && !slotsFull)),
    ),
  ].filter((d) => !exclude.includes(d.id));
  const weightOf = (id: string): number => {
    let w = 3;
    const lvl = owned[id] ?? 0;
    // Raridade pesa: mítico é raro de verdade. Quem já pegou o poder
    // continua vendo ele para subir de nível (peso suavizado).
    const rarityW = powerRarityDef(powerRarity(id)).rollWeight;
    w *= lvl > 0 ? Math.sqrt(rarityW) : rarityW;
    // Pedido do Julio: pegou um poder, ele volta mais pra você upar a
    // build — perceptível, sem fechar a porta pra poder novo.
    if (lvl > 0) w += 2.6 + lvl * 0.7;
    else w += 2; // brand-new powers get a real chance every level
    // Caça: absorveu muito o bicho, a mutação dele fica mais perto.
    const hunted = p.hunt[id] ?? 0;
    if (hunted > 0) w += Math.min(3.2, hunted * 0.07);
    // Sem lojinha: a raridade alta compensa a falta de passivas.
    if (semLoja && ["epico", "lendario", "mitico"].includes(powerRarity(id))) w *= 1.9;
    // Soft focus: once six distinct mutations are on the body, new ones
    // get rarer and upgrades take over, so the build has an identity
    // instead of becoming a soup of level-1 powers. (Attributes are the
    // shop's job now, not the level-up's.)
    const distinctMuts = Object.keys(p.muts).length;
    if (lvl === 0 && distinctMuts >= 5 && !ACTIVE_BY_ID.has(id)) {
      // Poder novo comum/raro descansa; épico+ continua disputando, senão
      // mítico praticamente nunca aparece depois que a build fecha.
      const divisor = ["epico", "lendario", "mitico"].includes(powerRarity(id)) ? 2.4 : 4;
      w = Math.max(0.35, w / divisor);
    }
    // Bias toward completing a synergy.
    for (const s of SYNERGIES) {
      if ((s.a === id && (owned[s.b] ?? 0) > 0) || (s.b === id && (owned[s.a] ?? 0) > 0)) w += 4;
    }
    // Powers from the last runs rest: this is what stops every run from
    // turning into gosma + chifre again.
    if (p.avoid.includes(id) && lvl === 0) w = Math.max(0.35, w / 4);
    // Options offered and refused rest for a couple of level-ups.
    if ((p.seenCd[id] ?? 0) > 0 && lvl === 0) w = Math.max(0.35, w / 3);
    return w;
  };
  const drawWeighted = (ids: string[]): string | undefined => {
    if (ids.length === 0) return undefined;
    let total = 0;
    const weights = ids.map((id) => {
      const w = weightOf(id);
      total += w;
      return w;
    });
    let roll = rand() * total;
    for (let i = 0; i < ids.length; i++) {
      roll -= weights[i] ?? 0;
      if (roll <= 0) return ids[i];
    }
    return ids[ids.length - 1];
  };
  const options: string[] = [];
  const optionCount = 3 + ((p.talents["mente-primordial"] ?? 0) > 0 ? 1 : 0);
  while (options.length < optionCount && options.length < pool.length) {
    const remaining = pool.map((m) => m.id).filter((id) => !options.includes(id));
    const pick = drawWeighted(remaining);
    if (!pick) break;
    options.push(pick);
  }
  // Guarantee at least one power the player does not own yet, whenever the
  // pool still has fresh ones — every level-up should offer a new toy.
  const freshPool = pool.filter((m) => (owned[m.id] ?? 0) === 0).map((m) => m.id);
  const distinctMuts = Object.keys(p.muts).length;
  if (
    distinctMuts < 7 &&
    freshPool.length > 0 && options.length > 0 && !options.some((id) => (owned[id] ?? 0) === 0)
  ) {
    const pick = drawWeighted(freshPool.filter((id) => !options.includes(id)));
    if (pick) options[options.length - 1] = pick;
  }
  // Nobody should start weaponless: until the player owns a damaging
  // power, every choice offers at least one (sim found wave 1 stalling
  // for minutes when the first picks were all utility).
  const DAMAGE_IDS = ["garra", "braco", "acido", "eletrico", "orbita", "laser", "divisao", "bumerangue", "bolha", "cauda", "fogo", "chuva", "nuvem", "espinhos", "boca"];
  const hasDamage = DAMAGE_IDS.some((id) => (owned[id] ?? 0) > 0);
  if (!hasDamage && options.length > 0 && !options.some((id) => DAMAGE_IDS.includes(id))) {
    const freshDamage = pool.filter((m) => DAMAGE_IDS.includes(m.id));
    const pick = freshDamage[Math.floor(rand() * freshDamage.length)];
    if (pick) options[options.length - 1] = pick.id;
  }
  // First active ability is guaranteed to show up from level 3 on.
  const hasActive = ownedActiveCount > 0;
  if (!hasActive && p.level >= 3 && !options.some((id) => ACTIVE_BY_ID.has(id))) {
    const fresh = ACTIVES.filter(
      (a) => (p.actives[a.id] ?? 0) < a.max && p.unlocked.includes(a.id) && !p.banned.includes(a.id),
    );
    const pick = fresh[Math.floor(rand() * fresh.length)];
    if (pick && options.length > 0) options[options.length - 1] = pick.id;
  }
  // Pity de raridade: X escolhas sem épico+ e a próxima garante um.
  const pityLimit = semLoja ? 3 : PITY_LIMIT;
  if (
    p.pity >= pityLimit &&
    options.length > 0 &&
    !options.some((id) => ["epico", "lendario", "mitico"].includes(powerRarity(id)))
  ) {
    const epicPool = pool
      .filter((d) => ["epico", "lendario", "mitico"].includes(powerRarity(d.id)))
      .map((d) => d.id)
      .filter((id) => !options.includes(id));
    const pick = drawWeighted(epicPool);
    if (pick) options[options.length - 1] = pick;
  }
  // Fusão pronta (dois poderes no máximo): carta especial na frente.
  const fusionReady = FUSIONS.find((f) =>
    !p.fusions.includes(f.id) && !exclude.includes(`fusao:${f.id}`) &&
    (owned[f.a] ?? 0) >= (MUTATION_BY_ID.get(f.a)?.max ?? ACTIVE_BY_ID.get(f.a)?.max ?? 5) &&
    (owned[f.b] ?? 0) >= (MUTATION_BY_ID.get(f.b)?.max ?? ACTIVE_BY_ID.get(f.b)?.max ?? 5));
  if (fusionReady) options.unshift(`fusao:${fusionReady.id}`);
  // Carta garantida da família cheia / da caça marcada.
  const wantFamily = p.pendingFamily ??
    (state?.huntMark ? ENEMY_FAMILY[state.huntMark] : null);
  if (wantFamily && !options.some((id) => !id.startsWith("fusao:") && powerFamily(id) === wantFamily)) {
    const famPool = pool.filter((d) => powerFamily(d.id) === wantFamily && !options.includes(d.id));
    const pick = famPool[Math.floor(rand() * famPool.length)];
    if (pick && options.length > 0) options[options.length - 1] = pick.id;
  }
  // Recusar por moeda sempre é uma saída (build fechada não trava).
  if (!exclude.includes("recusar-moedas")) options.push("recusar-moedas");
  return options;
}

// Reroll da escolha de evolução: 2 grátis por run, depois moedas.
// Banir: até 3 poderes por run somem das suas escolhas (e da lojinha).
export function rerollChoice(state: GameState, playerIdx: number): boolean {
  const pending = state.pending.find((c) => c.player === playerIdx);
  const p = state.players[playerIdx];
  if (!pending || !p || state.over) return false;
  const price = choiceRerollPrice(p.choiceRerollsUsed, p.bonusChoiceRerolls);
  if (p.coinsRun < price) return false;
  p.coinsRun -= price;
  p.choiceRerollsUsed += 1;
  const fresh = rollOptions(p, pending.options, state.modifiers.includes("sem-loja"), state);
  pending.options = fresh.length > 0 ? fresh : rollOptions(p, [], state.modifiers.includes("sem-loja"), state);
  if (pending.options.some((id) => ["epico", "lendario", "mitico"].includes(powerRarity(id)))) {
    p.pity = 0;
  }
  state.events.push({ type: "choice", player: p.idx, text: "roleta de evolução" });
  return true;
}

export function banPower(state: GameState, playerIdx: number, powerId: string): boolean {
  const p = state.players[playerIdx];
  if (!p || state.over || p.bansUsed >= MAX_BANS + p.bonusBans) return false;
  if (p.banned.includes(powerId)) return false;
  if ((combinedBuild(p)[powerId] ?? 0) > 0) return false;
  if ((p.passives[powerId] ?? 0) > 0) return false;
  const pending = state.pending.find((c) => c.player === playerIdx);
  const inChoice = pending?.options.includes(powerId) ?? false;
  const inShop = p.shopOffers.includes(powerId);
  if (!inChoice && !inShop) return false;
  p.banned.push(powerId);
  p.bansUsed += 1;
  if (pending && inChoice) {
    const others = pending.options.filter((id) => id !== powerId);
    const [fresh] = rollOptions(p, others, state.modifiers.includes("sem-loja"), state);
    pending.options = fresh ? [...others, fresh] : others;
    if (pending.options.some((id) => ["epico", "lendario", "mitico"].includes(powerRarity(id)))) {
      p.pity = 0;
    }
  }
  if (inShop) {
    const others = p.shopOffers.filter((id) => id !== powerId);
    const [refill] = rollPassiveOffers(p.passives, 1, others, { banned: p.banned });
    p.shopOffers = refill ? [...others, refill] : others;
  }
  floatText(state, p.x, p.y - 66, "🚫 Banido nesta run!", "#ffb3b3", true);
  state.events.push({ type: "choice", player: p.idx, text: "banimento" });
  return true;
}

export function applyChoice(state: GameState, playerIdx: number, mutationId: string): boolean {
  const pendingIdx = state.pending.findIndex((c) => c.player === playerIdx);
  if (pendingIdx < 0) return false;
  const pending = state.pending[pendingIdx];
  if (!pending || !pending.options.includes(mutationId)) return false;
  const p = state.players[playerIdx];
  if (!p) return false;
  state.pending.splice(pendingIdx, 1);
  // Refused options rest for the next two level-ups.
  for (const id of pending.options) {
    if (id !== mutationId && (combinedBuild(p)[id] ?? 0) === 0) p.seenCd[id] = 2;
  }
  if (mutationId === "recusar-moedas") {
    const coins = 40 + state.wave * 4;
    p.coinsRun += coins;
    p.pendingFamily = null;
    floatText(state, p.x, p.y - 70, `+${coins} 🪙`, "#ffc24d", true);
    state.events.push({ type: "choice", player: playerIdx, text: `Recusou a evolução por ${coins} moedas.` });
    materializeChoices(state);
    return true;
  }
  if (mutationId.startsWith("fusao:")) {
    const fusion = FUSION_BY_ID.get(mutationId.slice(6));
    if (fusion && !p.fusions.includes(fusion.id)) {
      p.fusions.push(fusion.id);
      p.pendingFamily = null;
      burst(state, p.x, p.y, fusion.color, 60, 260);
      floatText(state, p.x, p.y - 96, `✨ FUSÃO: ${fusion.name.toUpperCase()}!`, fusion.color, true);
      state.events.push({ type: "combo", player: playerIdx, text: `${fusion.name} — ${fusion.desc}`, powerId: `fusao:${fusion.id}` });
    }
    materializeChoices(state);
    return true;
  }
  p.pendingFamily = null;
  const beforeHp = p.maxHp;
  const activeDef = ACTIVE_BY_ID.get(mutationId);
  const isNewActive = Boolean(activeDef) && (p.actives[mutationId] ?? 0) === 0;
  if (activeDef) {
    p.actives[mutationId] = (p.actives[mutationId] ?? 0) + 1;
    p.activeCds[mutationId] = 0;
  } else {
    p.muts[mutationId] = (p.muts[mutationId] ?? 0) + 1;
  }
  statsFor(p); // refresh maxHp
  if (p.maxHp > beforeHp) p.hp += p.maxHp - beforeHp;
  p.hp = Math.min(p.maxHp, p.hp + 3);
  const def = activeDef ?? MUTATION_BY_ID.get(mutationId);
  burst(state, p.x, p.y, def?.color ?? "#2ee6a8", 26, 170);
  if (def && (def.rarity === "lendario" || def.rarity === "mitico")) {
    const rarityDef = powerRarityDef(def.rarity);
    floatText(
      state, p.x, p.y - 104,
      `${"★".repeat(rarityDef.stars)} ${rarityDef.name.toUpperCase()}!`,
      rarityDef.color, true,
    );
    burst(state, p.x, p.y, rarityDef.color, 40, 230);
  }
  state.events.push({ type: "choice", player: playerIdx, text: def?.name, powerId: mutationId });
  const newLvl = (combinedBuild(p)[mutationId] ?? 0);
  if (def && newLvl >= def.max) {
    state.events.push({
      type: "maxed",
      player: playerIdx,
      text: `${def.name} no nível MÁXIMO! Olha o brilho dela agora.`,
    });
    floatText(state, p.x, p.y - 84, "NÍVEL MÁXIMO!", def.color, true);
    burst(state, p.x, p.y, def.color, 44, 240);
  }
  if (isNewActive && activeDef) {
    state.events.push({
      type: "unlock",
      player: playerIdx,
      text: `${activeDef.icon} ${activeDef.name} — ${activeDef.tagline}. Toque no botão novo para usar!`,
    });
    floatText(state, p.x, p.y - 64, "NOVA HABILIDADE!", "#ffc24d", true);
  }
  for (const s of activeSynergies(combinedBuild(p))) {
    if (!p.announcedSynergies.includes(s.id)) {
      p.announcedSynergies.push(s.id);
      state.events.push({ type: "combo", player: playerIdx, text: `${s.name} — ${s.desc}` });
      floatText(state, p.x, p.y - 60, `COMBO: ${s.name}!`, "#ffc24d", true);
    }
  }
  // Level-ups acumulados (ou entrada no meio da partida): a próxima
  // escolha da fila abre na sequência, já sorteada com a build nova.
  materializeChoices(state);
  return true;
}

// Mostra a próxima escolha de evolução de cada jogador que tem escolha
// na fila e ainda não está com a tela aberta. No level compartilhado
// todo mundo ganha a escolha no mesmo instante, então as telas abrem
// juntas pra todo mundo — o jogo desacelera uma vez só por level.
export function materializeChoices(state: GameState) {
  for (const p of state.players) {
    // Quem está fora (desconectado/saiu) acumula as escolhas na fila,
    // mas a tela não abre pra ele: senão a partida ficaria em câmera
    // lenta esperando alguém que não está lá. Ao voltar, as escolhas
    // aparecem uma por vez.
    if (p.away || p.queuedChoices <= 0) continue;
    if (state.pending.some((c) => c.player === p.idx)) continue;
    const options = rollOptions(p, [], state.modifiers.includes("sem-loja"), state);
    if (options.length === 0) {
      p.queuedChoices = 0; // build no máximo: nada mais pra escolher
      continue;
    }
    p.pity = options.some((id) =>
      ["epico", "lendario", "mitico"].includes(powerRarity(id)),
    )
      ? 0
      : p.pity + 1;
    p.queuedChoices -= 1;
    state.pending.push({ player: p.idx, options });
  }
}

// Quem entra no meio da partida coop nasce no level do grupo e recebe
// as escolhas de evolução que o grupo já teve, uma por vez, pra montar
// a própria build e alcançar todo mundo.
export function syncPlayerToGroupLevel(state: GameState, p: Player) {
  const ref = state.players.find((q) => q !== p);
  if (!ref) return;
  p.level = ref.level;
  p.xp = ref.xp;
  p.xpNext = ref.xpNext;
  p.queuedChoices += Math.max(0, ref.level - 1);
  materializeChoices(state);
}

// XP e level são do GRUPO: todo DNA que qualquer jogador absorve vai
// pra barra comum (espelhada em level/xp/xpNext de cada jogador, pra
// HUD e snapshot continuarem simples) e, quando o grupo sobe de nível,
// todo mundo sobe junto e escolhe evolução ao mesmo tempo — nada de o
// jogo desacelerar uma vez pra cada jogador em momentos diferentes.
// O ganho é dividido pelo tamanho do grupo pra manter o ritmo de
// evolução de antes: sem dividir, cada jogador uparia N vezes mais
// rápido e a partida viraria passeio. Quem está desconectado (away)
// não entra na divisão, mas continua acompanhando o level do grupo.
// Solo: grupo de 1, exatamente como sempre foi.
function gainXp(state: GameState, p: Player, amount: number) {
  const diff = DIFFICULTIES[state.difficulty] ?? DIFFICULTIES[0]!;
  const active = Math.max(1, state.players.filter((q) => !q.away).length);
  const gain =
    (amount * statsFor(p).xpMul * diff.xpMul * coopRewardMul(active) *
      state.waveRewardMul) / active;
  for (const q of state.players) q.xp += gain;
  const ref = state.players[0] ?? p;
  while (ref.xp >= ref.xpNext) {
    for (const q of state.players) {
      q.xp -= q.xpNext;
      q.level += 1;
    }
    // Gentle early curve so the first mutations arrive quickly, then it
    // steepens hard: a 20-wave run should end around level 24-28, not
    // with every power in the game maxed.
    const xpNext = Math.round(
      (4 + ref.level * 3.6 + Math.pow(ref.level, 1.6) +
        Math.pow(Math.max(0, ref.level - 11), 2) * 3.6) * 1.15,
    );
    for (const q of state.players) {
      q.xpNext = xpNext;
      // Caído também sobe junto (e escolhe evolução caído mesmo).
      q.hp = Math.min(q.maxHp, q.hp + 6);
      for (const id of Object.keys(q.seenCd)) {
        q.seenCd[id] = Math.max(0, (q.seenCd[id] ?? 0) - 1);
      }
      q.queuedChoices += 1;
      burst(state, q.x, q.y, "#ffc24d", 30, 200);
      state.events.push({ type: "levelup", player: q.idx });
    }
  }
  materializeChoices(state);
}

export function step(state: GameState, inputs: Input[], rawDt: number) {
  if (state.over) return;
  // Slow motion while someone is choosing a mutation: the choice matters,
  // but the partner shouldn't die for it.
  const clamped = Math.max(0, Math.min(rawDt, 0.05));
  const dt = clamped * (state.pending.length > 0 ? 0.1 : 1);
  state.t += dt;
  state.shake = Math.min(16, Math.max(0, state.shake - clamped * 34));

  // Victory choice: the dish holds its breath while the player decides
  // between endless waves and the menu. Only effects decay.
  if (state.wavePhase === "choice") {
    for (const pt of state.parts) { pt.life -= clamped; pt.x += pt.vx * clamped; pt.y += pt.vy * clamped; }
    state.parts = state.parts.filter((pt) => pt.life > 0);
    for (const tx of state.texts) { tx.life -= clamped; tx.y += tx.vy * clamped; }
    state.texts = state.texts.filter((tx) => tx.life > 0);
    for (const sig of state.signals) sig.life -= clamped;
    state.signals = state.signals.filter((sig) => sig.life > 0);
    return;
  }

  // ---- wave campaign: budget spawning + clear detection ----
  if (state.wavePhase === "fighting") state.waveT += dt;
  updateWaves(state, dt);
  // Ambient nutrients keep sprouting on the agar near the players, so XP
  // never runs dry even before the first weapon mutation. The ring distance
  // forces movement (and risk) instead of passive farming in place.
  // Só durante a horda: entre uma horda e outra (lojinha) não nasce XP
  // novo, senão dá pra ficar farmando nível infinito sem risco nenhum.
  // O DNA que já estava no chão continua coletável.
  if (state.wavePhase === "fighting") state.nutrientT -= dt;
  if (state.wavePhase === "fighting" && state.nutrientT <= 0) {
    state.nutrientT = 2.9;
    if (state.gems.length < 80) {
      const living = state.players.filter((p) => !p.down);
      const anchor = living[Math.floor(rand() * living.length)] ?? state.players[0];
      if (anchor) {
        const a = rand() * Math.PI * 2;
        const d = 290 + rand() * 390;
        let gx = anchor.x + Math.cos(a) * d;
        let gy = anchor.y + Math.sin(a) * d;
        const dc = Math.hypot(gx, gy);
        if (dc > ARENA_R - 50) {
          gx *= (ARENA_R - 50) / dc;
          gy *= (ARENA_R - 50) / dc;
        }
        const roll = rand();
        const v = state.wave >= 10 && roll < 0.05 ? 3 : roll < 0.17 ? 2 : 1;
        state.gems.push({ x: gx, y: gy, v, vx: 0, vy: 0 });
        burst(state, gx, gy, "#ffc24d", 4, 55);
      }
    }
  }
  // A healing droplet also sprouts on its own now and then, but only while
  // someone is actually hurt — no clutter when everyone is full. Também só
  // durante a horda: na lojinha não nasce gota grátis pra encher a vida.
  if (state.wavePhase === "fighting") state.healT -= dt;
  if (state.wavePhase === "fighting" && state.healT <= 0) {
    const someoneHurt = state.players.some((p) => !p.down && p.hp < p.maxHp * 0.75);
    if (someoneHurt && state.heals.length < 3) {
      state.healT = 42;
      const hurt = state.players.filter((p) => !p.down && p.hp < p.maxHp * 0.75);
      const anchor = hurt[Math.floor(rand() * hurt.length)] ?? state.players[0];
      if (anchor) {
        const a = rand() * Math.PI * 2;
        const d = 240 + rand() * 300;
        let hx = anchor.x + Math.cos(a) * d;
        let hy = anchor.y + Math.sin(a) * d;
        const dc = Math.hypot(hx, hy);
        if (dc > ARENA_R - 50) {
          hx *= (ARENA_R - 50) / dc;
          hy *= (ARENA_R - 50) / dc;
        }
        state.heals.push({ x: hx, y: hy, vx: 0, vy: 0, life: 35 });
        burst(state, hx, hy, "#3ce88a", 8, 70);
      }
    } else {
      state.healT = 7; // check again soon
    }
  }
  // ---- players ----
  for (const p of state.players) {
    const input = inputs[p.idx] ?? { x: 0, y: 0, dash: false };
    const stats = statsFor(p);
    // Sinal do coop (emote/ping): vale mesmo caído (pedir socorro com
    // ping é o uso mais importante), com dedupe por seq e anti-spam.
    p.signalCdT = Math.max(0, p.signalCdT - dt);
    if (input.huntAction && input.huntAction.seq > p.huntSeq) {
      p.huntSeq = input.huntAction.seq;
      applyHuntAction(state, p.idx, input.huntAction.kind, input.huntAction.mode);
    }
    if (
      input.signal &&
      input.signal.seq > p.signalSeq &&
      SIGNAL_BY_ID.has(input.signal.kind)
    ) {
      p.signalSeq = input.signal.seq;
      if (p.signalCdT <= 0) {
        p.signalCdT = SIGNAL_COOLDOWN;
        const def = SIGNAL_BY_ID.get(input.signal.kind)!;
        // Ping marca um ponto na frente da ameba (pra onde ela olha);
        // emote acompanha o corpo (x/y são só o ponto de partida).
        const reach = def.ping ? 170 : 0;
        let sx = p.x + Math.cos(p.facing) * reach;
        let sy = p.y + Math.sin(p.facing) * reach;
        const sd = Math.hypot(sx, sy);
        if (sd > ARENA_R - 40) {
          sx *= (ARENA_R - 40) / sd;
          sy *= (ARENA_R - 40) / sd;
        }
        // Um sinal por jogador: o novo substitui o anterior.
        state.signals = state.signals.filter((sig) => sig.player !== p.idx);
        state.signals.push({
          player: p.idx,
          kind: def.id,
          x: sx,
          y: sy,
          life: def.ping ? 3.2 : 2.2,
          maxLife: def.ping ? 3.2 : 2.2,
        });
        if (def.id === "comemorar") burst(state, p.x, p.y - stats.radius, "#ffc24d", 16, 170);
        if (def.id === "perigo") burst(state, sx, sy, "#ff5c5c", 10, 130);
      }
    }
    p.hurtT = Math.max(0, p.hurtT - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.speedSurgeT = Math.max(0, p.speedSurgeT - dt);
    p.shieldT = Math.max(0, p.shieldT - dt);
    if (p.shieldT <= 0) p.shieldHp = 0;
    p.invisT = Math.max(0, p.invisT - dt);
    for (const id of Object.keys(p.activeCds)) {
      p.activeCds[id] = Math.max(0, (p.activeCds[id] ?? 0) - dt);
    }
    p.buffT = Math.max(0, p.buffT - dt);
    for (const id of Object.keys(p.timers)) {
      p.timers[id] = Math.max(0, (p.timers[id] ?? 0) - dt);
    }
    if (p.buffT > 0 && Math.random() < dt * 14) {
      burst(state, p.x, p.y + stats.radius * 0.6, "#ff7a3c", 2, 70);
    }
    // Pele de Camaleão: periodic invisibility.
    const camaleao = p.muts["camaleao"] ?? 0;
    if (camaleao > 0 && !p.down) {
      p.camoT -= dt;
      if (p.camoT <= 0) {
        p.invisT = 0.9 + camaleao * 0.3;
        p.camoT = Math.max(6, 11 - camaleao * 0.8);
        burst(state, p.x, p.y, "#b8e83c", 14, 90);
      }
    }

    if (p.down) {
      p.vx *= 0.9;
      p.vy *= 0.9;
      // Partner revives by staying close; solo has no one, so down = over.
      const partner = state.players.find((q) => q.idx !== p.idx && !q.down);
      if (partner && dist2(p.x, p.y, partner.x, partner.y) < 120 * 120) {
        p.reviveP += dt / 3;
        if (Math.random() < 0.4) burst(state, p.x, p.y, "#2ee6a8", 2, 70);
        if (p.reviveP >= 1) {
          p.down = false;
          p.reviveP = 0;
          p.hp = p.maxHp * 0.45;
          state.events.push({ type: "revive", player: p.idx, text: `${p.name} voltou!` });
          burst(state, p.x, p.y, "#2ee6a8", 34, 210);
        }
      } else {
        p.reviveP = Math.max(0, p.reviveP - dt / 6);
      }
      continue;
    }

    // Colônia: amebas perto uma da outra se fortalecem (+8% de dano
    // via statsFor e um fio de regeneração). Coop que nenhum
    // concorrente tem: ficar junto vira estratégia, não só revive.
    p.colonyT = Math.max(0, p.colonyT - dt);
    if (state.players.length > 1 && !p.down) {
      const nearPartner = state.players.some(
        (q) => q.idx !== p.idx && !q.down && dist2(p.x, p.y, q.x, q.y) < 270 * 270,
      );
      if (nearPartner) {
        p.colonyT = 0.6;
        p.hp = Math.min(p.maxHp, p.hp + 0.32 * dt);
      }
    }

    const mag = Math.hypot(input.x, input.y);
    const nx = mag > 0.12 ? input.x / Math.max(1, mag) : 0;
    const ny = mag > 0.12 ? input.y / Math.max(1, mag) : 0;
    if (mag > 0.12) p.facing = Math.atan2(ny, nx);

    if (input.dash && p.dashCd <= 0 && mag > 0.12) {
      p.dashT = 0.22;
      p.dashCd = stats.dashCdMax;
      if ((p.talents["fantasma-da-placa"] ?? 0) > 0) p.timers["fantasma"] = 0.57;
      state.events.push({ type: "dash", player: p.idx });
      burst(state, p.x, p.y, p.idx === 0 ? "#2ee6a8" : "#38c8ff", 10, 110);
    }
    const wasDashing = p.dashT > 0;
    p.dashT = Math.max(0, p.dashT - dt);
    if (wasDashing && p.dashT <= 0 && stats.synergies.some((s) => s.id === "mergulho")) {
      p.speedSurgeT = Math.max(p.speedSurgeT, 1.1);
    }
    for (const id of input.actives ?? []) fireActive(state, p, id);
    const dashMul = p.dashT > 0 ? 3.35 : 1;
    const accel = p.dashT > 0 ? 16 : 9.5 + (p.muts["patas"] ?? 0) * 1.4;
    p.vx += (nx * stats.speed * dashMul - p.vx) * Math.min(1, accel * dt);
    p.vy += (ny * stats.speed * dashMul - p.vy) * Math.min(1, accel * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const dc = Math.hypot(p.x, p.y);
    const maxD = ARENA_R - stats.radius;
    if (dc > maxD) {
      p.x *= maxD / dc;
      p.y *= maxD / dc;
    }

    // Predador Relâmpago cuts on dash; Chifre turns the dash into a charge.
    const chifre = p.muts["chifre"] ?? 0;
    if (p.dashT > 0 && (chifre > 0 || stats.synergies.some((s) => s.id === "predador"))) {
      const dps =
        (stats.synergies.some((s) => s.id === "predador") ? 240 : 0) +
        (chifre > 0
          ? (55 + chifre * 35) * (stats.synergies.some((s) => s.id === "mergulho") ? 2 : 1)
          : 0);
      for (const e of state.enemies) {
        if (e.hp > 0 && dist2(p.x, p.y, e.x, e.y) < (stats.radius + e.r + 14) ** 2) {
          const a = Math.atan2(e.y - p.y, e.x - p.x);
          damageEnemy(state, e, dps * dt, p, {
            canCrit: false,
            src: chifre > 0 ? "chifre" : "flagelo",
            knockX: chifre > 0 ? Math.cos(a) * 340 * dt * 8 : undefined,
            knockY: chifre > 0 ? Math.sin(a) * 340 * dt * 8 : undefined,
          });
        }
      }
    }

    // Reserva de roubo de vida enchendo devagar (teto ~0,9% da vida
    // máx/s, e menos nas dificuldades altas via sustainMul). É o teto
    // global que impede build de vampirismo de virar imortalidade.
    const sustainMul = (DIFFICULTIES[state.difficulty] ?? DIFFICULTIES[0]!).sustainMul;
    const lifestealRate = (0.35 + p.maxHp * 0.009) * sustainMul * (1 + (p.muts["presas"] ?? 0) * 0.13);
    p.lifestealPool = Math.min(lifestealRate * 1.2, p.lifestealPool + lifestealRate * dt);

    // Regen + partner aura (também rende menos nas dificuldades altas).
    if (stats.regen > 0) {
      let regen = stats.regen * sustainMul;
      if (stats.synergies.some((s) => s.id === "fotossintese")) {
        const dnaNear = state.gems.some((g) => dist2(p.x, p.y, g.x, g.y) < 260 * 260);
        if (dnaNear) regen *= 1.25;
      }
      p.hp = Math.min(p.maxHp, p.hp + regen * dt);
      const partner = state.players.find((q) => q.idx !== p.idx && !q.down);
      if (
        partner &&
        (dist2(p.x, p.y, partner.x, partner.y) < 230 * 230 ||
          stats.synergies.some((s) => s.id === "jardim"))
      ) {
        partner.hp = Math.min(partner.maxHp, partner.hp + regen * 0.2 * dt);
      }
    }

    // ---- auto attacks ----
    const garra = p.muts["garra"] ?? 0;
    p.swipeT -= dt;
    if (garra > 0 && p.swipeT <= 0) {
      const range = (118 + garra * 10) * stats.rangeMul;
      let best: Enemy | undefined;
      let bestD = range * range;
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const d = dist2(p.x, p.y, e.x, e.y);
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) {
        const moving = Math.hypot(p.vx, p.vy) > 90;
        const cdMul =
          (moving && stats.synergies.some((s) => s.id === "predador") ? 0.62 : 1) *
          (best.slowT > 0 && stats.synergies.some((s) => s.id === "polvo") ? 0.55 : 1) *
          (stats.synergies.some((s) => s.id === "quatrobracos") ? 0.72 : 1);
        p.swipeT = Math.max(0.34, 0.78 - garra * 0.07) * cdMul;
        const angle = Math.atan2(best.y - p.y, best.x - p.x);
        p.facing = angle;
        state.swipes.push({ x: p.x, y: p.y, angle, range, life: 0.18, color: p.idx === 0 ? "#2ee6a8" : "#38c8ff" });
        for (const e of state.enemies) {
          if (e.hp <= 0) continue;
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d > range + e.r) continue;
          let da = Math.atan2(e.y - p.y, e.x - p.x) - angle;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          if (Math.abs(da) < 1.15) {
            damageEnemy(state, e, (15 + garra * 8) * (stats.synergies.some((s) => s.id === "quatrobracos") ? 1.35 : 1), p, {
              knockX: Math.cos(angle) * 260,
              knockY: Math.sin(angle) * 260,
              src: "garra",
            });
          }
        }
      } else {
        p.swipeT = 0.12;
      }
    }

    const acido = p.muts["acido"] ?? 0;
    p.spitT -= dt;
    if (acido > 0 && p.spitT <= 0) {
      const range = 360 * stats.rangeMul;
      let best: Enemy | undefined;
      let bestD = range * range;
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const d = dist2(p.x, p.y, e.x, e.y);
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) {
        p.spitT = Math.max(0.55, 1.15 - acido * 0.12);
        const a = Math.atan2(best.y - p.y, best.x - p.x);
        state.projs.push({
          x: p.x + Math.cos(a) * stats.radius, y: p.y + Math.sin(a) * stats.radius,
          vx: Math.cos(a) * 430, vy: Math.sin(a) * 430,
          dmg: 12 + acido * 8, from: "player", kind: "acido", life: 1.1, owner: p.idx,
        });
        state.events.push({ type: "spit", player: p.idx });
        // Enxame Ácido: clones spit too.
        if (stats.synergies.some((s) => s.id === "enxame")) {
          const clones = p.muts["divisao"] ?? 0;
          for (let i = 0; i < clones; i++) {
            const ca = state.t * 2.2 + (i / Math.max(1, clones)) * Math.PI * 2;
            const cxp = p.x + Math.cos(ca) * (stats.radius + 34);
            const cyp = p.y + Math.sin(ca) * (stats.radius + 34);
            const ta = Math.atan2(best.y - cyp, best.x - cxp);
            state.projs.push({
              x: cxp, y: cyp, vx: Math.cos(ta) * 400, vy: Math.sin(ta) * 400,
              dmg: (12 + acido * 8) * 0.55, from: "player", kind: "acido", life: 1.1, owner: p.idx,
            });
          }
        }
      } else {
        p.spitT = 0.15;
      }
    }

    const eletrico = p.muts["eletrico"] ?? 0;
    p.zapT -= dt;
    if (eletrico > 0 && p.zapT <= 0) {
      const anyNear = state.enemies.some((e) => e.hp > 0 && dist2(p.x, p.y, e.x, e.y) < 270 * 270);
      if (anyNear) {
        p.zapT = Math.max(0.95, 1.8 - eletrico * 0.16);
        zapChain(state, p, p.x, p.y, 2 + eletrico, 9 + eletrico * 6);
      } else {
        p.zapT = 0.2;
      }
    }

    // Fissão clones bite on orbit.
    const clones = p.muts["divisao"] ?? 0;
    for (let i = 0; i < clones; i++) {
      const ca = state.t * 2.2 + (i / Math.max(1, clones)) * Math.PI * 2;
      const cxp = p.x + Math.cos(ca) * (stats.radius + 34);
      const cyp = p.y + Math.sin(ca) * (stats.radius + 34);
      for (const e of state.enemies) {
        if (e.hp > 0 && dist2(cxp, cyp, e.x, e.y) < (17 + e.r) ** 2) {
          const solar = stats.synergies.some((s) => s.id === "solar") ? 1.6 : 1;
          damageEnemy(state, e, (10 + clones * 3.2) * dt * 2.6 * solar, p, { canCrit: false, dot: true, src: "divisao" });
        }
      }
    }

    // Cauda de Escorpião: auto-sting the nearest enemy.
    const cauda = p.muts["cauda"] ?? 0;
    p.stingT -= dt;
    if (cauda > 0 && p.stingT <= 0) {
      const range = 205 * stats.rangeMul;
      let best: Enemy | undefined;
      let bestD = range * range;
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const d = dist2(p.x, p.y, e.x, e.y);
        if (d < bestD) { bestD = d; best = e; }
      }
      if (best) {
        p.stingT = Math.max(1.1, 2.4 - cauda * 0.26);
        const lethal = stats.synergies.some((s) => s.id === "ferrao");
        const angle = Math.atan2(best.y - p.y, best.x - p.x);
        state.swipes.push({ x: best.x, y: best.y, angle, range: 34, life: 0.16, color: "#ff9a3c" });
        damageEnemy(state, best, 20 + cauda * 13, p, { poisonMul: lethal ? 3 : 1.4, src: "cauda" });
        best.poisonT = Math.max(best.poisonT, 3);
        const caudaDps = (5 + cauda * 3) * (lethal ? 3 : 1);
        if (caudaDps >= best.poisonDps) { best.poisonOwner = p.idx; best.poisonSrc = "cauda"; }
        best.poisonDps = Math.max(best.poisonDps, caudaDps);
        if (lethal) {
          for (const other of state.enemies) {
            if (other !== best && other.hp > 0 && dist2(best.x, best.y, other.x, other.y) < 120 * 120) {
              other.poisonT = Math.max(other.poisonT, 2.5);
              if (8 + cauda * 4 >= other.poisonDps) { other.poisonOwner = p.idx; other.poisonSrc = "cauda"; }
              other.poisonDps = Math.max(other.poisonDps, 8 + cauda * 4);
            }
          }
        }
        state.events.push({ type: "sting", player: p.idx });
      } else {
        p.stingT = 0.18;
      }
    }

    // Tentáculos de Polvo: slow + squeeze aura (electric with Água-viva).
    const tentaculos = p.muts["tentaculos"] ?? 0;
    if (tentaculos > 0) {
      const auraR = stats.radius + 90 + tentaculos * 14;
      const zapAura = stats.synergies.some((s) => s.id === "aguaviva");
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        if (dist2(p.x, p.y, e.x, e.y) < (auraR + e.r) ** 2) {
          e.slowT = Math.max(e.slowT, 0.25);
          e.slowMul = Math.min(e.slowMul, 1 - (0.34 + tentaculos * 0.08));
          const dps = (15 + tentaculos * 10) * (zapAura ? 2 : 1);
          damageEnemy(state, e, dps * dt, p, { canCrit: false, src: "tentaculos" });
          if (zapAura && Math.random() < dt * 2.2) {
            state.zaps.push({ pts: [{ x: p.x, y: p.y }, { x: e.x, y: e.y }], life: 0.12 });
          }
        }
      }
    }

    // ---- newer mutations ----
    const has = (id: string) => stats.synergies.some((s) => s.id === id);
    const nearestEnemy = (range: number): Enemy | undefined => {
      let best: Enemy | undefined;
      let bestD = range * range;
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const d = dist2(p.x, p.y, e.x, e.y);
        if (d < bestD) { bestD = d; best = e; }
      }
      return best;
    };

    // Amebinhas Orbitais: fast wide orbit, damage + push on contact.
    const orbita = p.muts["orbita"] ?? 0;
    if (orbita > 0) {
      const n = 1 + orbita;
      const orbitR = stats.radius + 52 + orbita * 7;
      const dps = (11 + orbita * 5) * (has("solar") ? 1.6 : 1);
      for (let i = 0; i < n; i++) {
        const ca = state.t * 3.1 + (i / n) * Math.PI * 2;
        const cxp = p.x + Math.cos(ca) * orbitR;
        const cyp = p.y + Math.sin(ca) * orbitR;
        for (const e of state.enemies) {
          if (e.hp <= 0 || dist2(cxp, cyp, e.x, e.y) >= (19 + e.r) ** 2) continue;
          const a = Math.atan2(e.y - p.y, e.x - p.x);
          damageEnemy(state, e, dps * dt, p, {
            canCrit: false,
            dot: true,
            src: "orbita",
            knockX: Math.cos(a) * 300 * dt * 6,
            knockY: Math.sin(a) * 300 * dt * 6,
          });
        }
      }
    }

    // Braço Musculoso: one arm at level 1, two from level 2, lightning fists at max.
    const braco = p.muts["braco"] ?? 0;
    if (braco > 0 && (p.timers["braco"] ?? 0) <= 0) {
      const range = (150 + braco * 12) * stats.rangeMul;
      const targets = state.enemies
        .filter((e) => e.hp > 0 && dist2(p.x, p.y, e.x, e.y) < range * range)
        .sort((a, b) => dist2(p.x, p.y, a.x, a.y) - dist2(p.x, p.y, b.x, b.y))
        .slice(0, braco >= 2 ? 2 : 1);
      if (targets.length > 0) {
        p.timers["braco"] =
          Math.max(0.7, 1.55 - braco * 0.12) * (has("quatrobracos") ? 0.72 : 1);
        for (const target of targets) {
          const angle = Math.atan2(target.y - p.y, target.x - p.x);
          state.swipes.push({
            x: target.x, y: target.y, angle,
            range: 40 + braco * 5, life: 0.18,
            color: braco >= 5 ? "#ffe14d" : "#ff9a5c",
          });
          damageEnemy(state, target, (24 + braco * 12) * (has("quatrobracos") ? 1.3 : 1), p, {
            src: "braco",
            knockX: Math.cos(angle) * (430 + braco * 60),
            knockY: Math.sin(angle) * (430 + braco * 60),
          });
          burst(state, target.x, target.y, "#ff9a5c", 8, 140);
          if (braco >= 5) zapChain(state, p, target.x, target.y, 2, 18);
        }
        state.events.push({ type: "punch", player: p.idx });
      } else {
        p.timers["braco"] = 0.14;
      }
    }

    // Mitocôndria Flamejante: fire aura that ignites.
    const fogo = p.muts["fogo"] ?? 0;
    if (fogo > 0) {
      const auraR = stats.radius + 70 + fogo * 10 + (has("tempestadefogo") ? 34 : 0);
      for (const e of state.enemies) {
        if (e.hp <= 0 || dist2(p.x, p.y, e.x, e.y) >= (auraR + e.r) ** 2) continue;
        e.burnT = Math.max(e.burnT, 2.5);
        if (4 + fogo * 3 >= e.burnDps) { e.burnOwner = p.idx; e.burnSrc = "fogo"; }
        e.burnDps = Math.max(e.burnDps, 4 + fogo * 3);
        damageEnemy(state, e, (7 + fogo * 5) * dt, p, { canCrit: false, dot: true, src: "fogo" });
        if (Math.random() < dt * 5) burst(state, e.x, e.y, "#ff7a3c", 1, 60);
      }
      if (Math.random() < dt * 10) {
        const a = Math.random() * Math.PI * 2;
        burst(state, p.x + Math.cos(a) * stats.radius, p.y + Math.sin(a) * stats.radius, "#ffb84d", 1, 55);
      }
    }

    // Cristais de Gelo: periodic frost pulse.
    const gelo = p.muts["gelo"] ?? 0;
    if (gelo > 0 && (p.timers["gelo"] ?? 0) <= 0) {
      const radius = 150 + gelo * 22;
      const anyNear = state.enemies.some(
        (e) => e.hp > 0 && dist2(p.x, p.y, e.x, e.y) < (radius + e.r) ** 2,
      );
      if (anyNear) {
        p.timers["gelo"] = Math.max(2, 4 - gelo * 0.4);
        state.rings.push({ x: p.x, y: p.y, r: 14, maxR: radius, life: 0.45, color: "#a8e8ff" });
        for (const e of state.enemies) {
          if (e.hp <= 0 || dist2(p.x, p.y, e.x, e.y) >= (radius + e.r) ** 2) continue;
          e.stunT = Math.max(e.stunT, (0.25 + gelo * 0.12) * (e.kind === "boss" ? 0.3 : 1));
          e.slowT = Math.max(e.slowT, 1.6);
          e.slowMul = Math.min(e.slowMul, 0.45);
          damageEnemy(state, e, 12 + gelo * 8, p, { canCrit: false, src: "gelo" });
          burst(state, e.x, e.y, "#a8e8ff", 4, 75);
        }
        state.events.push({ type: "freeze", player: p.idx });
      } else {
        p.timers["gelo"] = 0.2;
      }
    }

    // Redemoinho: gust that throws everyone away.
    const vento = p.muts["vento"] ?? 0;
    if (vento > 0 && (p.timers["vento"] ?? 0) <= 0) {
      const radius = 170 + vento * 24;
      const anyNear = state.enemies.some(
        (e) => e.hp > 0 && dist2(p.x, p.y, e.x, e.y) < (radius + e.r) ** 2,
      );
      if (anyNear) {
        p.timers["vento"] = Math.max(2, 4.2 - vento * 0.45);
        state.rings.push({ x: p.x, y: p.y, r: 14, maxR: radius, life: 0.45, color: "#c8f4e8" });
        for (const e of state.enemies) {
          if (e.hp <= 0 || dist2(p.x, p.y, e.x, e.y) >= (radius + e.r) ** 2) continue;
          const a = Math.atan2(e.y - p.y, e.x - p.x);
          if (has("tempestadefogo")) {
            e.burnT = Math.max(e.burnT, 2.5);
            if (6 + vento * 3 >= e.burnDps) { e.burnOwner = p.idx; e.burnSrc = "vento"; }
            e.burnDps = Math.max(e.burnDps, 6 + vento * 3);
          }
          damageEnemy(state, e, 20 + vento * 14, p, {
            src: "vento",
            knockX: Math.cos(a) * (520 + vento * 70),
            knockY: Math.sin(a) * (520 + vento * 70),
          });
        }
        burst(state, p.x, p.y, "#c8f4e8", 18, 190);
        state.events.push({ type: "gust", player: p.idx });
      } else {
        p.timers["vento"] = 0.2;
      }
    }

    // Olho Laser: continuous melting beam on the nearest enemy.
    const laser = p.muts["laser"] ?? 0;
    if (laser > 0) {
      const target = nearestEnemy((330 + laser * 25) * stats.rangeMul);
      if (target) {
        const dps = (18 + laser * 11) * (has("olhomorte") ? 1.6 : 1);
        damageEnemy(state, target, dps * dt, p, {
          canCrit: false,
          dot: true,
          src: "laser",
          pierceArmor: has("olhomorte"),
        });
        state.beams.push({
          x1: p.x + Math.cos(p.facing) * stats.radius * 0.5,
          y1: p.y + Math.sin(p.facing) * stats.radius * 0.5 - stats.radius * 0.35,
          x2: target.x, y2: target.y,
          color: "#ff4d6d", life: 0.06,
        });
        if (Math.random() < dt * 12) burst(state, target.x, target.y, "#ff4d6d", 2, 90);
      }
    }

    // Espinho Bumerangue: pierces out and back.
    const bumerangue = p.muts["bumerangue"] ?? 0;
    if (bumerangue > 0 && (p.timers["bumerangue"] ?? 0) <= 0) {
      const target = nearestEnemy(420 * stats.rangeMul);
      if (target) {
        const veloz = has("bumerangueveloz");
        p.timers["bumerangue"] =
          Math.max(1.6, 3 - bumerangue * 0.28) * (veloz ? 0.65 : 1);
        const a = Math.atan2(target.y - p.y, target.x - p.x);
        const speed = veloz ? 640 : 500;
        state.projs.push({
          x: p.x, y: p.y,
          vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
          dmg: (20 + bumerangue * 12) * (veloz ? 1.35 : 1),
          from: "player", kind: "bumerangue",
          life: 1.5, owner: p.idx, age: 0, hits: new Set(),
        });
        state.events.push({ type: "spit", player: p.idx });
      } else {
        p.timers["bumerangue"] = 0.18;
      }
    }

    // Ovos Explosivos: lay egg-bombs while moving around.
    const mina = p.muts["mina"] ?? 0;
    if (mina > 0 && (p.timers["mina"] ?? 0) <= 0) {
      p.timers["mina"] = Math.max(1.8, 3.8 - mina * 0.5);
      const mine = {
        x: p.x, y: p.y, life: 16, owner: p.idx,
        dmg: 44 + mina * 28, r: 105 + mina * 10,
      };
      state.mines.push(mine);
      const mineCap = 3 + mina + (state.coop ? 2 : 0);
      const own = state.mines.filter((mm) => mm.owner === p.idx);
      if (own.length > mineCap) {
        const oldest = own[0];
        if (oldest) state.mines.splice(state.mines.indexOf(oldest), 1);
      }
    }

    // Chuva de Meteoros: telegraphed rocks on enemy heads.
    const chuva = p.muts["chuva"] ?? 0;
    if (chuva > 0 && (p.timers["chuva"] ?? 0) <= 0) {
      const candidates = state.enemies.filter(
        (e) => e.hp > 0 && dist2(p.x, p.y, e.x, e.y) < 560 * 560,
      );
      if (candidates.length > 0) {
        p.timers["chuva"] = Math.max(3.2, 5.4 - chuva * 0.45);
        for (let i = 0; i < 2 + chuva; i++) {
          const target = candidates[Math.floor(rand() * candidates.length)]!;
          state.meteors.push({
            x: target.x + (rand() - 0.5) * 70,
            y: target.y + (rand() - 0.5) * 70,
            t: 0.75 + i * 0.14, total: 0.75 + i * 0.14,
            owner: p.idx, dmg: 25 + chuva * 13, r: 78, from: "player",
          });
        }
      } else {
        p.timers["chuva"] = 0.3;
      }
    }

    // Bolhas Explosivas: homing bubbles.
    const bolha = p.muts["bolha"] ?? 0;
    if (bolha > 0 && (p.timers["bolha"] ?? 0) <= 0) {
      const target = nearestEnemy(460 * stats.rangeMul);
      if (target) {
        p.timers["bolha"] = Math.max(1.15, 2.1 - bolha * 0.22);
        const a = Math.atan2(target.y - p.y, target.x - p.x) + (rand() - 0.5) * 0.7;
        state.projs.push({
          x: p.x, y: p.y - stats.radius * 0.4,
          vx: Math.cos(a) * 210, vy: Math.sin(a) * 210,
          dmg: 15 + bolha * 8,
          from: "player", kind: "bolha", life: 3.2, owner: p.idx, age: 0,
        });
      } else {
        p.timers["bolha"] = 0.18;
      }
    }

    // Língua de Camaleão: grab and pull the nearest enemy in.
    const lingua = p.muts["lingua"] ?? 0;
    if (lingua > 0 && (p.timers["lingua"] ?? 0) <= 0) {
      const target = nearestEnemy((300 + lingua * 30) * stats.rangeMul);
      if (target && target.kind !== "boss") {
        p.timers["lingua"] = Math.max(1.5, 3.1 - lingua * 0.32);
        const a = Math.atan2(p.y - target.y, p.x - target.x);
        target.slowT = Math.max(target.slowT, 1.6);
        target.slowMul = Math.min(target.slowMul, 0.35);
        damageEnemy(state, target, (26 + lingua * 14) * (has("emboscada") ? 2 : 1), p, {
          src: "lingua",
          knockX: Math.cos(a) * 520,
          knockY: Math.sin(a) * 520,
        });
        state.beams.push({
          x1: p.x, y1: p.y, x2: target.x, y2: target.y,
          color: "#ff7ac2", life: 0.22,
        });
        state.events.push({ type: "sting", player: p.idx });
      } else {
        p.timers["lingua"] = 0.2;
      }
    }

    // Nuvem de Tempestade: the little cloud zaps on its own.
    const nuvem = p.muts["nuvem"] ?? 0;
    if (nuvem > 0 && (p.timers["nuvem"] ?? 0) <= 0) {
      const candidates = state.enemies.filter(
        (e) => e.hp > 0 && dist2(p.x, p.y, e.x, e.y) < 480 * 480,
      );
      if (candidates.length > 0) {
        p.timers["nuvem"] =
          Math.max(1.6, 3.2 - nuvem * 0.34) * (has("tempestadealada") ? 0.6 : 1);
        const target = candidates[Math.floor(rand() * candidates.length)]!;
        const cloudX = p.x + Math.sin(state.t * 1.7 + p.idx * 2) * 26;
        const cloudY = p.y - stats.radius - 44;
        state.zaps.push({
          pts: [{ x: cloudX, y: cloudY }, { x: target.x, y: target.y }],
          life: 0.18,
        });
        target.stunT = Math.max(target.stunT, target.kind === "boss" ? 0.15 : 0.5);
        damageEnemy(state, target, 38 + nuvem * 19, p, { canCrit: false, src: "nuvem" });
        burst(state, target.x, target.y, "#ffe14d", 10, 130);
        state.events.push({ type: "zap", player: p.idx });
      } else {
        p.timers["nuvem"] = 0.25;
      }
    }
  }

  // ---- puddles (Gosma Venenosa do jogador; lava da salamandra) ----
  for (const pud of state.puddles) {
    pud.life -= dt;
    if (pud.kind === "fogo" && pud.owner < 0) {
      // Lava inimiga: queima em ticks de 0,5s quem estiver pisando.
      if (pud.life % 0.5 < dt) {
        for (const pl of state.players) {
          if (pl.down) continue;
          const rr = pud.r + statsFor(pl).radius * 0.55;
          if (dist2(pud.x, pud.y, pl.x, pl.y) < rr * rr) {
            hurtPlayer(state, pl, pud.dps * 0.5);
            burst(state, pl.x, pl.y, "#ff7a3c", 5, 90);
          }
        }
      }
      continue;
    }
    const owner = state.players[pud.owner] ?? state.players[0];
    if (!owner) continue;
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      if (dist2(pud.x, pud.y, e.x, e.y) < (pud.r + e.r * 0.5) ** 2) {
        e.slowT = Math.max(e.slowT, 0.3);
        e.slowMul = Math.min(e.slowMul, 0.55);
        e.poisonT = Math.max(e.poisonT, 1.2);
        if (pud.dps * 0.35 >= e.poisonDps) { e.poisonOwner = owner.idx; e.poisonSrc = "gosma"; }
        e.poisonDps = Math.max(e.poisonDps, pud.dps * 0.35);
        damageEnemy(state, e, pud.dps * dt, owner, { canCrit: false, dot: true, src: "gosma" });
        if (Math.random() < dt * 3) burst(state, e.x, e.y, "#7ee83c", 2, 55);
      }
    }
  }
  state.puddles = state.puddles.filter((pud) => pud.life > 0);

  // ---- egg-bombs ----
  for (const mine of state.mines) {
    mine.life -= dt;
    const owner = state.players[mine.owner] ?? state.players[0];
    if (!owner || mine.life <= 0) continue;
    const triggered = state.enemies.some(
      (e) => e.hp > 0 && dist2(mine.x, mine.y, e.x, e.y) < (64 + e.r) ** 2,
    );
    if (triggered) {
      mine.life = 0;
      explodeAt(state, mine.x, mine.y, mine.r, mine.dmg, owner, 480, "#ffb3d1", "mina");
      state.shake = Math.max(state.shake, 5);
      state.events.push({ type: "boom", player: owner.idx });
      if (statsFor(owner).synergies.some((s) => s.id === "campominado")) {
        state.puddles.push({
          x: mine.x, y: mine.y, r: mine.r * 0.8,
          life: 4, maxLife: 4, dps: 16, owner: owner.idx,
        });
      }
    }
  }
  state.mines = state.mines.filter((mine) => mine.life > 0);

  // ---- meteors & lobbed bombs ----
  for (const met of state.meteors) {
    met.t -= dt;
    if (met.t > 0) continue;
    if (met.from === "player") {
      const owner = state.players[met.owner] ?? state.players[0];
      if (!owner) continue;
      explodeAt(state, met.x, met.y, met.r, met.dmg, owner, 340, "#ff8a5c", "chuva");
      state.shake = Math.max(state.shake, 4);
      state.events.push({ type: "boom", player: owner.idx });
      if (statsFor(owner).synergies.some((s) => s.id === "tempestadeperfeita")) {
        zapChain(state, owner, met.x, met.y, 3, 16 + (owner.muts["eletrico"] ?? 0) * 6);
      }
    } else {
      state.rings.push({ x: met.x, y: met.y, r: 12, maxR: met.r, life: 0.4, color: "#ffb84d" });
      burst(state, met.x, met.y, "#ffb84d", 24, 220);
      state.shake = Math.max(state.shake, 5);
      for (const p of state.players) {
        if (!p.down && dist2(met.x, met.y, p.x, p.y) < (met.r + statsFor(p).radius * 0.5) ** 2) {
          hurtPlayer(state, p, met.dmg);
        }
      }
      state.events.push({ type: "boom" });
    }
  }
  state.meteors = state.meteors.filter((met) => met.t > 0);

  // ---- warrior mini-amebas (Chamada do Enxame) ----
  for (const ally of state.allies) {
    ally.life -= dt;
    const owner = state.players[ally.owner] ?? state.players[0];
    if (!owner) continue;
    const lvl = owner.actives["enxame"] ?? 1;
    let target: Enemy | undefined;
    let bestD = Infinity;
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      const d = dist2(ally.x, ally.y, e.x, e.y);
      if (d < bestD) { bestD = d; target = e; }
    }
    const anchor = target ?? owner;
    const d = Math.hypot(anchor.x - ally.x, anchor.y - ally.y) || 1;
    const want = target ? 0 : 70;
    const dirX = d > want ? (anchor.x - ally.x) / d : 0;
    const dirY = d > want ? (anchor.y - ally.y) / d : 0;
    ally.vx += (dirX * 300 - ally.vx) * Math.min(1, 6 * dt);
    ally.vy += (dirY * 300 - ally.vy) * Math.min(1, 6 * dt);
    ally.x += ally.vx * dt;
    ally.y += ally.vy * dt;
    if (target && bestD < (17 + target.r) ** 2) {
      damageEnemy(state, target, (10 + lvl * 5) * dt * 1.6, owner, {
        canCrit: false,
        dot: true,
        src: "enxame",
      });
      if (Math.random() < dt * 6) burst(state, target.x, target.y, "#2ee6a8", 2, 80);
    }
    if (ally.life <= 0) burst(state, ally.x, ally.y, "#2ee6a8", 10, 110);
  }
  state.allies = state.allies.filter((ally) => ally.life > 0);

  // ---- enemies ----
  const aliveCount = state.enemies.filter((e) => e.hp > 0).length;
  // Reta final da horda: os últimos bichos vêm pra cima em vez de serem
  // caçados um a um — e fugir deles só adia, não resolve.
  const cleanupFury =
    state.wavePhase === "fighting" && state.waveSpawned >= state.waveBudget
      ? aliveCount <= 4
        ? 1.45
        : aliveCount <= 8
          ? 1.22
          : 1
      : 1;
  for (const e of state.enemies) {
    if (e.hp <= 0) continue;
    // Horda arrastada demais: a placa deteriora e corrói quem sobrou,
    // pra partida sempre resolver (build de contato sem alcance não
    // pode ficar 4 minutos caçando o último bicho).
    if (state.wavePhase === "fighting" && state.waveT > 150) {
      const rate = (e.kind === "boss" ? 0.0012 : 0.0035) *
        Math.min(3, 1 + (state.waveT - 150) / 60);
      e.hp -= e.maxHp * rate * dt;
      if (e.hp <= 0) {
        const owner = state.players.find((q) => !q.down) ?? state.players[0];
        if (owner) killEnemy(state, e, owner);
        continue;
      }
    }
    e.flashT = Math.max(0, e.flashT - dt);
    e.touchCd = Math.max(0, e.touchCd - dt);
    e.slowT = Math.max(0, e.slowT - dt);
    if (e.slowT <= 0) e.slowMul = 0.45;
    e.stunT = Math.max(0, e.stunT - dt);
    e.shieldT = Math.max(0, e.shieldT - dt);
    if (e.burnT > 0) {
      e.burnT -= dt;
      const dealt = e.burnDps * dt;
      e.hp -= dealt;
      const owner = state.players[e.burnOwner ?? 0] ?? state.players[0];
      if (owner && e.burnSrc) owner.dmgByPower[e.burnSrc] = (owner.dmgByPower[e.burnSrc] ?? 0) + dealt;
      if (Math.random() < 0.35) burst(state, e.x, e.y - e.r * 0.6, "#ff7a3c", 1, 55);
      if (e.hp <= 0) {
        if (owner) killEnemy(state, e, owner);
        continue;
      }
      if (e.burnT <= 0) e.burnDps = 0;
    }
    if (e.poisonT > 0) {
      e.poisonT -= dt;
      const dealt = e.poisonDps * dt;
      e.hp -= dealt;
      const owner = state.players[e.poisonOwner ?? 0] ?? state.players[0];
      if (owner && e.poisonSrc) owner.dmgByPower[e.poisonSrc] = (owner.dmgByPower[e.poisonSrc] ?? 0) + dealt;
      if (Math.random() < 0.25) burst(state, e.x, e.y - e.r * 0.5, "#7ee83c", 1, 40);
      if (e.hp <= 0) {
        if (owner) killEnemy(state, e, owner);
        continue;
      }
      if (e.poisonT <= 0) e.poisonDps = 0;
    }

    // Target the nearest living, visible player (camouflage breaks aggro).
    let target: Player | undefined;
    let bestD = Infinity;
    for (const p of state.players) {
      if (p.down || p.invisT > 0) continue;
      const d = dist2(e.x, e.y, p.x, p.y);
      if (d < bestD) { bestD = d; target = p; }
    }
    if (!target) {
      // Everyone is hidden or down: drift toward the dish center, confused.
      const dc = Math.hypot(e.x, e.y) || 1;
      e.vx += ((-e.x / dc) * e.speed * 0.35 - e.vx) * Math.min(1, 2 * dt);
      e.vy += ((-e.y / dc) * e.speed * 0.35 - e.vy) * Math.min(1, 2 * dt);
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      continue;
    }
    const d = Math.sqrt(bestD) || 1;
    // Mira preditiva: quem caça corre pra onde o jogador vai estar, não
    // pra onde ele está. Correr em linha reta vira alvo fácil; mudar de
    // direção é o que salva. Quem mantém distância (atiradoras) usa a
    // posição real pra se posicionar e só antecipa no tiro.
    const kiting =
      e.kind === "nk" || e.kind === "medusa" ||
      e.kind === "artilheiro" || e.kind === "serafim" || e.kind === "fujao";
    const leadT = kiting
      ? 0
      : Math.min(0.5, d / Math.max(60, e.speed * 2.4)) * 0.7;
    const aimX = target.x + target.vx * leadT;
    const aimY = target.y + target.vy * leadT;
    const aimD = Math.hypot(aimX - e.x, aimY - e.y) || 1;
    let dirX = (aimX - e.x) / aimD;
    let dirY = (aimY - e.y) / aimD;
    // Flanco: cada caçador desvia um pouquinho pro seu lado enquanto
    // está longe, então a horda cerca em leque em vez de formar uma
    // fila indiana atrás do jogador.
    if (!kiting && d > 170 && e.kind !== "boss") {
      const flank = Math.sin(e.wob * 3.7) * 0.17;
      const cos = Math.cos(flank);
      const sin = Math.sin(flank);
      const rx = dirX * cos - dirY * sin;
      dirY = dirX * sin + dirY * cos;
      dirX = rx;
    }
    let speedMul = e.stunT > 0 ? 0 : e.slowT > 0 ? e.slowMul : 1;
    // The last stragglers of a wave charge in instead of being hunted.
    if (e.kind !== "boss") speedMul *= cleanupFury;
    // Fôlego de caça: quem ficou pra trás acelera pra reengajar, então
    // deixar a horda comendo poeira não neutraliza ninguém — ela volta
    // pro jogo. O bônus some conforme chega perto, pra não atropelar.
    if (d > 420 && e.kind !== "boss" && e.kind !== "incubadora" && e.kind !== "pavio" && e.slowT <= 0 && e.stunT <= 0) {
      // Folga nas duas primeiras hordas pra quem está começando do zero.
      const grace = state.wave === 1 ? 0.45 : state.wave === 2 ? 0.75 : 1;
      const catchUp = Math.min(0.75, (d - 420) / 650) * grace;
      // Atiradora longe demais acelera igual pra voltar ao alcance do
      // tiro; perto, o fôlego é metade pra ela não grudar em você.
      speedMul *= 1 + (kiting && d < 560 ? catchUp * 0.5 : catchUp);
    }

    // Afixos de elite que agem durante a luta.
    if (e.affix === "regenerador" && e.stunT <= 0 && e.hp < e.maxHp) {
      e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.009 * dt);
      if (Math.random() < dt * 5) burst(state, e.x, e.y - e.r * 0.7, "#3ce88a", 1, 45);
    }
    if (e.affix === "atirador" && e.stunT <= 0) {
      e.shootT -= dt;
      if (e.shootT <= 0 && d < 540) {
        e.shootT = 3.1 + rand() * 0.8;
        const baseA = Math.atan2(target.y + target.vy * 0.35 - e.y, target.x + target.vx * 0.35 - e.x);
        for (const off of [-0.24, 0, 0.24]) {
          state.projs.push({
            x: e.x, y: e.y,
            vx: Math.cos(baseA + off) * 250, vy: Math.sin(baseA + off) * 250,
            dmg: e.dmg * 0.8, from: "enemy", kind: "esporo", life: 2.3, owner: -1,
          });
        }
        burst(state, e.x, e.y, "#ff5c5c", 7, 90);
      }
    }

    // ---- enemy abilities (Brotato-style: telegraph, then burst) ----
    e.abilityT -= dt;
    e.telegraphT = Math.max(0, e.telegraphT - dt);
    if (e.telegraphT > 0 && e.stunT <= 0) speedMul *= 0.18; // winding up

    if (e.kind === "virus") {
      const zig = Math.sin(state.t * 5 + e.wob) * 0.55;
      const px = -dirY;
      const py = dirX;
      dirX += px * zig;
      dirY += py * zig;
      const m = Math.hypot(dirX, dirY) || 1;
      dirX /= m;
      dirY /= m;
      // Dash burst toward where the player is heading (dir já antecipa).
      if (e.abilityT <= 0 && d > 120 && d < 420 && e.stunT <= 0) {
        e.abilityT = 2.3 + rand() * 1.3;
        e.vx += dirX * 520;
        e.vy += dirY * 520;
        burst(state, e.x, e.y, "#ff4d8d", 5, 80);
      }
    }
    if (e.kind === "bacteria") {
      // Bote curto com aviso visível — mirado na rota do jogador, então
      // quem só corre reto toma; quem corta de lado escapa.
      if (e.abilityT <= 0 && d < 265 && e.stunT <= 0) {
        if (e.telegraphT <= 0 && e.abilityT > -0.38) {
          e.telegraphT = 0.38;
        }
        if (e.abilityT <= -0.38) {
          e.abilityT = 2.4 + rand() * 1.4;
          e.telegraphT = 0;
          e.vx += dirX * 580;
          e.vy += dirY * 580;
        }
      } else if (e.abilityT < 0) {
        e.abilityT = 0.4;
        e.telegraphT = 0;
      }
    }
    if (e.kind === "paramecio") {
      // Long telegraphed charge.
      e.chargeT -= dt;
      if (e.chargeT <= 0 && d < 420 && e.stunT <= 0) {
        if (e.telegraphT <= 0 && e.chargeT > -0.55) e.telegraphT = 0.55;
        if (e.chargeT <= -0.55) {
          e.vx += dirX * 640;
          e.vy += dirY * 640;
          e.chargeT = 3 + rand() * 1.2;
          e.telegraphT = 0;
          burst(state, e.x, e.y, "#c792ff", 8, 100);
        }
      } else if (e.chargeT < 0) {
        e.chargeT = 0.5;
        e.telegraphT = 0;
      }
    }
    if (e.kind === "fungo") {
      // Sheds spore minions while alive.
      if (e.abilityT <= 0 && state.enemies.length < 110) {
        e.abilityT = 4.5 + rand() * 2;
        spawnEnemy(state, "esporo", e.x + (rand() - 0.5) * 70, e.y + (rand() - 0.5) * 70);
        burst(state, e.x, e.y - e.r * 0.6, "#a8c686", 8, 80);
      }
    }
    if (e.kind === "esporo") {
      // Kamikaze: fuses and explodes up close.
      if (d < 86 && e.stunT <= 0) {
        e.telegraphT = Math.max(e.telegraphT, 0.12);
        e.abilityT = Math.min(e.abilityT, 0) - dt * 1.6;
        speedMul *= 0.35;
        if (e.abilityT <= -0.55) {
          burst(state, e.x, e.y, "#d8e8a0", 26, 220);
          state.rings.push({ x: e.x, y: e.y, r: 12, maxR: 105, life: 0.35, color: "#d8e8a0" });
          for (const p of state.players) {
            if (!p.down && dist2(e.x, e.y, p.x, p.y) < 108 * 108) {
              hurtPlayer(state, p, e.dmg * 1.7);
            }
          }
          const owner = state.players[0];
          if (owner) killEnemy(state, e, owner);
          continue;
        }
      } else {
        e.abilityT = Math.min(0, e.abilityT + dt);
      }
    }
    if (e.kind === "nk") {
      // Kiting shooter; fan of three once the run heats up.
      const towardX = dirX;
      const towardY = dirY;
      if (d < 240) { dirX *= -1; dirY *= -1; }
      else if (d < 330) {
        const strafe = Math.sin(state.t * 1.7 + e.wob) > 0 ? 1 : -1;
        dirX = -towardY * strafe;
        dirY = towardX * strafe;
        speedMul *= 0.7;
      }
      e.shootT -= dt;
      if (e.shootT <= 0 && d < 460) {
        // Antes da horda 8 ela é uma ameaça de fundo: atira devagar,
        // com esporo mais lento e fraco. Depois, vira atiradora de
        // verdade. O tiro antecipa a rota — fugir reto não basta.
        const early = state.wave < 8;
        e.shootT = early ? 3.7 + rand() * 0.9 : 2.7 + rand() * 0.8;
        const shots = state.wave >= 11 ? [-0.22, 0, 0.22] : [0];
        const projSpeed = early ? 232 : 262;
        const flightT = d / projSpeed;
        const aimA = Math.atan2(
          target.y + target.vy * flightT * (early ? 0.5 : 0.68) - e.y,
          target.x + target.vx * flightT * (early ? 0.5 : 0.68) - e.x,
        );
        for (const off of shots) {
          state.projs.push({
            x: e.x, y: e.y,
            vx: Math.cos(aimA + off) * projSpeed, vy: Math.sin(aimA + off) * projSpeed,
            dmg: e.dmg * (early ? 0.78 : 1), from: "enemy", kind: "esporo", life: 2.2, owner: -1,
          });
        }
      }
    }
    if (e.kind === "aguaviva") {
      // Drifts in, then pulses electricity around itself.
      speedMul *= 0.75 + Math.sin(state.t * 2.4 + e.wob) * 0.35;
      if (e.abilityT <= 0 && d < 300 && e.stunT <= 0) {
        if (e.telegraphT <= 0 && e.abilityT > -0.5) e.telegraphT = 0.5;
        if (e.abilityT <= -0.5) {
          e.abilityT = 3.2 + rand() * 1.2;
          e.telegraphT = 0;
          state.rings.push({ x: e.x, y: e.y, r: 12, maxR: 128, life: 0.4, color: "#8ad8ff" });
          burst(state, e.x, e.y, "#8ad8ff", 16, 160);
          for (const p of state.players) {
            if (!p.down && dist2(e.x, e.y, p.x, p.y) < 132 * 132) {
              hurtPlayer(state, p, e.dmg * 1.15, e);
            }
          }
        }
      } else if (e.abilityT < 0) {
        e.abilityT = 0.5;
        e.telegraphT = 0;
      }
    }
    if (e.kind === "sanguessuga") {
      // Wiggles fast and lunges the last stretch to latch on.
      const wig = Math.sin(state.t * 9 + e.wob) * 0.5;
      const px = -dirY;
      const py = dirX;
      dirX += px * wig;
      dirY += py * wig;
      const m = Math.hypot(dirX, dirY) || 1;
      dirX /= m;
      dirY /= m;
      if (e.abilityT <= 0 && d > 90 && d < 320 && e.stunT <= 0) {
        e.abilityT = 2 + rand() * 1.1;
        e.vx += dirX * 480;
        e.vy += dirY * 480;
      }
    }
    if (e.kind === "artilheiro") {
      // Keeps its distance and lobs telegraphed bombs at your feet.
      if (d < 300) { dirX *= -1; dirY *= -1; }
      else if (d < 400) {
        const strafe = Math.sin(state.t * 1.3 + e.wob) > 0 ? 1 : -1;
        const tx = dirX;
        dirX = -dirY * strafe;
        dirY = tx * strafe;
        speedMul *= 0.65;
      }
      e.shootT -= dt;
      if (e.shootT <= 0 && d < 620 && e.stunT <= 0) {
        e.shootT = 3.4 + rand() * 0.9;
        e.telegraphT = Math.max(e.telegraphT, 0.35);
        state.meteors.push({
          x: target.x + target.vx * 0.35,
          y: target.y + target.vy * 0.35,
          t: 0.95, total: 0.95,
          owner: -1, dmg: e.dmg * 1.45, r: 94, from: "enemy",
        });
      }
    }
    if (e.kind === "protetor") {
      // Shields every ally nearby: kill the golden one first, or push
      // the pack apart with vento/vórtice.
      for (const other of state.enemies) {
        if (other === e || other.hp <= 0 || other.kind === "boss") continue;
        if (dist2(e.x, e.y, other.x, other.y) < 165 * 165) {
          other.shieldT = Math.max(other.shieldT, 0.3);
        }
      }
      if (Math.random() < dt * 3) burst(state, e.x, e.y - e.r, "#ffe14d", 1, 45);
    }
    if (e.kind === "fantasma") {
      // Nearly invisible until it is close (rendering fades it out).
      speedMul *= d > 200 ? 1.12 : 0.92;
    }
    if (e.kind === "rotifero") {
      // A living whirlpool: drags nearby players toward its mouth.
      // Dash out, or kill it from range.
      speedMul *= 0.9;
      if (e.stunT <= 0) {
        for (const p of state.players) {
          if (p.down || p.dashT > 0) continue;
          const pd = Math.hypot(p.x - e.x, p.y - e.y);
          if (pd > 330 || pd < 1) continue;
          const pull = 240 * (1 - pd / 330) * dt;
          p.vx += ((e.x - p.x) / pd) * pull * 3.2;
          p.vy += ((e.y - p.y) / pd) * pull * 3.2;
        }
        if (Math.random() < dt * 6) {
          const a = Math.random() * Math.PI * 2;
          burst(state, e.x + Math.cos(a) * 120, e.y + Math.sin(a) * 120, "#ff8ad8", 1, 40);
        }
      }
      if (e.abilityT <= 0) {
        e.abilityT = 3.6;
        state.rings.push({ x: e.x, y: e.y, r: 330, maxR: e.r, life: 0.55, color: "#ff8ad8" });
      }
    }
    if (e.kind === "bacteriofago") {
      // Blinks: telegraphs, vanishes, reappears right next to you.
      if (e.abilityT <= 0 && d > 200 && d < 620 && e.stunT <= 0) {
        if (e.telegraphT <= 0 && e.abilityT > -0.45) e.telegraphT = 0.45;
        if (e.abilityT <= -0.45) {
          e.abilityT = 3.1 + rand() * 1.1;
          e.telegraphT = 0;
          burst(state, e.x, e.y, "#b8e83c", 14, 130);
          const a = rand() * Math.PI * 2;
          e.x = target.x + Math.cos(a) * 155;
          e.y = target.y + Math.sin(a) * 155;
          const dc2 = Math.hypot(e.x, e.y);
          if (dc2 > ARENA_R - e.r) {
            e.x *= (ARENA_R - e.r) / dc2;
            e.y *= (ARENA_R - e.r) / dc2;
          }
          e.vx = 0;
          e.vy = 0;
          burst(state, e.x, e.y, "#b8e83c", 14, 130);
          state.events.push({ type: "teleport" });
        }
      } else if (e.abilityT < 0) {
        e.abilityT = 0.5;
        e.telegraphT = 0;
      }
    }
    if (e.kind === "ourico") {
      // Casca de sílica: pulso de espinhos que machuca e empurra quem cerca.
      speedMul *= 0.92;
      if (e.abilityT <= 0 && d < 240 && e.stunT <= 0) {
        if (e.telegraphT <= 0 && e.abilityT > -0.5) e.telegraphT = 0.5;
        if (e.abilityT <= -0.5) {
          e.abilityT = 3.4 + rand() * 1.2;
          e.telegraphT = 0;
          state.rings.push({ x: e.x, y: e.y, r: 14, maxR: 132, life: 0.38, color: "#b8c8d8" });
          burst(state, e.x, e.y, "#d8e8f4", 20, 210);
          for (const pl of state.players) {
            if (pl.down || dist2(e.x, e.y, pl.x, pl.y) > 136 * 136) continue;
            hurtPlayer(state, pl, e.dmg * 1.05, e);
            const ka = Math.atan2(pl.y - e.y, pl.x - e.x);
            pl.vx += Math.cos(ka) * 330;
            pl.vy += Math.sin(ka) * 330;
          }
        }
      } else if (e.abilityT < 0) {
        e.abilityT = 0.5;
        e.telegraphT = 0;
      }
    }
    if (e.kind === "lampreia") {
      // Orbita o alvo em alta velocidade e atravessa num dash cortante.
      const side = e.wob > Math.PI ? 1 : -1;
      if (d < 300) {
        const tx = -dirY * side;
        const ty = dirX * side;
        const radial = d > 205 ? 0.75 : d < 125 ? -0.55 : 0.12;
        dirX = tx + dirX * radial;
        dirY = ty + dirY * radial;
        const m = Math.hypot(dirX, dirY) || 1;
        dirX /= m;
        dirY /= m;
        speedMul *= 1.12;
      }
      if (e.abilityT <= 0 && d > 120 && d < 340 && e.stunT <= 0) {
        e.abilityT = 2.4 + rand() * 1.2;
        const towardX = (target.x - e.x) / d;
        const towardY = (target.y - e.y) / d;
        e.vx += towardX * 620;
        e.vy += towardY * 620;
        burst(state, e.x, e.y, "#38c8ff", 7, 110);
      }
    }
    if (e.kind === "medusa") {
      // Atiradora do abismo: mantém distância e cospe leque de três.
      const towardX = dirX;
      const towardY = dirY;
      if (d < 260) { dirX *= -1; dirY *= -1; }
      else if (d < 390) {
        const strafe = Math.sin(state.t * 1.5 + e.wob) > 0 ? 1 : -1;
        dirX = -towardY * strafe;
        dirY = towardX * strafe;
        speedMul *= 0.72;
      }
      e.shootT -= dt;
      if (e.shootT <= 0 && d < 520 && e.stunT <= 0) {
        e.shootT = 3.4 + rand() * 0.9;
        // Leque mirado na rota do jogador, não na posição dele.
        const flightT = d / 248;
        const baseA = Math.atan2(
          target.y + target.vy * flightT * 0.6 - e.y,
          target.x + target.vx * flightT * 0.6 - e.x,
        );
        for (const off of [-0.3, 0, 0.3]) {
          state.projs.push({
            x: e.x, y: e.y,
            vx: Math.cos(baseA + off) * 248, vy: Math.sin(baseA + off) * 248,
            dmg: e.dmg * 0.85, from: "enemy", kind: "esporo", life: 2.4, owner: -1,
          });
        }
        burst(state, e.x, e.y, "#a86bff", 8, 90);
      }
    }
    if (e.kind === "escaravelho") {
      // Tanque de carapaça: investida longa telegrafada.
      e.chargeT -= dt;
      if (e.chargeT <= 0 && d > 170 && d < 520 && e.stunT <= 0) {
        if (e.telegraphT <= 0 && e.chargeT > -0.62) e.telegraphT = 0.62;
        if (e.chargeT <= -0.62) {
          e.vx += dirX * 740;
          e.vy += dirY * 740;
          e.chargeT = 3.6 + rand() * 1.3;
          e.telegraphT = 0;
          burst(state, e.x, e.y, "#3ce88a", 12, 130);
          state.shake = Math.max(state.shake, 4);
        }
      } else if (e.chargeT < 0) {
        e.chargeT = 0.5;
        e.telegraphT = 0;
      }
    }
    if (e.kind === "salamandra") {
      // Trilha de lava: poças que queimam quem pisa (owner -1 = inimigo).
      const wig = Math.sin(state.t * 7 + e.wob) * 0.32;
      dirX += -dirY * wig;
      dirY += dirX * wig;
      const m = Math.hypot(dirX, dirY) || 1;
      dirX /= m;
      dirY /= m;
      e.shootT -= dt;
      if (e.shootT <= 0 && e.stunT <= 0) {
        e.shootT = 0.68;
        if (state.puddles.length < 34) {
          state.puddles.push({
            x: e.x, y: e.y, r: 56,
            life: 3.4, maxLife: 3.4, dps: e.dmg * 0.85, owner: -1, kind: "fogo",
          });
        }
        if (Math.random() < 0.6) burst(state, e.x, e.y, "#ff7a3c", 3, 70);
      }
    }
    if (e.kind === "espectro") {
      // Some e reaparece ao lado já investindo.
      speedMul *= 1.05;
      if (e.abilityT <= 0 && d > 180 && d < 640 && e.stunT <= 0) {
        if (e.telegraphT <= 0 && e.abilityT > -0.42) e.telegraphT = 0.42;
        if (e.abilityT <= -0.42) {
          e.abilityT = 3 + rand() * 1.1;
          e.telegraphT = 0;
          burst(state, e.x, e.y, "#c8b8ff", 16, 140);
          const a = rand() * Math.PI * 2;
          e.x = target.x + Math.cos(a) * 128;
          e.y = target.y + Math.sin(a) * 128;
          const dc2 = Math.hypot(e.x, e.y);
          if (dc2 > ARENA_R - e.r) {
            e.x *= (ARENA_R - e.r) / dc2;
            e.y *= (ARENA_R - e.r) / dc2;
          }
          const la = Math.atan2(target.y - e.y, target.x - e.x);
          e.vx = Math.cos(la) * 540;
          e.vy = Math.sin(la) * 540;
          burst(state, e.x, e.y, "#c8b8ff", 16, 140);
          state.events.push({ type: "teleport" });
        }
      } else if (e.abilityT < 0) {
        e.abilityT = 0.5;
        e.telegraphT = 0;
      }
    }
    if (e.kind === "kraken") {
      // Mini-chefão: sucção constante + tentáculos martelando com marcas.
      speedMul *= 0.9;
      if (e.stunT <= 0) {
        for (const pl of state.players) {
          if (pl.down || pl.dashT > 0) continue;
          const pd = Math.hypot(pl.x - e.x, pl.y - e.y);
          if (pd > 310 || pd < 1) continue;
          const pull = 190 * (1 - pd / 310) * dt;
          pl.vx += ((e.x - pl.x) / pd) * pull * 3;
          pl.vy += ((e.y - pl.y) / pd) * pull * 3;
        }
      }
      if (e.abilityT <= 0 && d < 640 && e.stunT <= 0) {
        e.abilityT = 4.3 + rand() * 1.1;
        e.telegraphT = Math.max(e.telegraphT, 0.4);
        for (let i = 0; i < 2; i++) {
          state.meteors.push({
            x: target.x + target.vx * 0.32 + (rand() - 0.5) * 150,
            y: target.y + target.vy * 0.32 + (rand() - 0.5) * 150,
            t: 0.95, total: 0.95,
            owner: -1, dmg: e.dmg * 1.35, r: 98, from: "enemy",
          });
        }
        state.rings.push({ x: e.x, y: e.y, r: 310, maxR: e.r, life: 0.5, color: "#ff4d6d" });
      }
    }
    if (e.kind === "serafim") {
      // Curandeiro corrompido: regenera aliados e solta anel de esporos.
      if (d < 240) { dirX *= -1; dirY *= -1; }
      else if (d < 370) {
        const strafe = Math.sin(state.t * 1.9 + e.wob) > 0 ? 1 : -1;
        const tx = dirX;
        dirX = -dirY * strafe;
        dirY = tx * strafe;
        speedMul *= 0.78;
      }
      if (e.abilityT <= 0 && e.stunT <= 0) {
        e.abilityT = 4.2;
        let healed = 0;
        for (const other of state.enemies) {
          if (other.hp <= 0 || other.kind === "boss") continue;
          // Serafim não cura serafim: em grupo eles se sustentavam pra
          // sempre e a horda 16 travava nas dificuldades altas.
          if (other.kind === "serafim" && other !== e) continue;
          if (dist2(e.x, e.y, other.x, other.y) > 230 * 230) continue;
          const amount = other.maxHp * (other === e ? 0.012 : 0.034);
          if (other.hp < other.maxHp) {
            other.hp = Math.min(other.maxHp, other.hp + amount);
            healed += 1;
            burst(state, other.x, other.y - other.r * 0.6, "#fff3d6", 4, 60);
          }
        }
        if (healed > 0) {
          state.rings.push({ x: e.x, y: e.y, r: 16, maxR: 230, life: 0.45, color: "#fff3d6" });
          floatText(state, e.x, e.y - e.r - 18, "✚ CURANDO!", "#fff3d6");
        }
      }
      e.shootT -= dt;
      if (e.shootT <= 0 && d < 430 && e.stunT <= 0) {
        e.shootT = 4.7 + rand() * 1.1;
        const off = rand() * Math.PI * 2;
        for (let i = 0; i < 8; i++) {
          const a = off + (i / 8) * Math.PI * 2;
          state.projs.push({
            x: e.x + Math.cos(a) * e.r, y: e.y + Math.sin(a) * e.r,
            vx: Math.cos(a) * 205, vy: Math.sin(a) * 205,
            dmg: e.dmg * 0.68, from: "enemy", kind: "esporo", life: 2.6, owner: -1,
          });
        }
      }
    }
    if (e.kind === "incubadora") {
      // Chocadora parada: não anda, só choca filhotes. Quem fica rodando
      // no centro vê a placa encher — tem que ir até ela matar a mãe.
      // Filhotes (gen 9) quase não valem recompensa e têm teto de vivos,
      // então deixar ela viva farmando não compensa.
      speedMul = 0;
      if (e.stunT > 0) e.abilityT += dt; // congelada não choca
      if (e.abilityT < 0.55 && e.stunT <= 0) e.telegraphT = Math.max(e.telegraphT, 0.12);
      if (e.abilityT <= 0 && e.stunT <= 0) {
        const filhotesVivos = state.enemies.filter((o) => o.gen === 9 && o.hp > 0).length;
        const capFilhotes = 8 + state.players.length * 4;
        if (filhotesVivos < capFilhotes && state.enemies.length < 105) {
          const n = e.elite ? 3 : 2;
          for (let i = 0; i < n; i++) {
            const roll = rand();
            const kind: EnemyKind =
              state.wave >= 10 && roll < 0.22 ? "esporo"
              : state.wave >= 12 && roll < 0.36 ? "sanguessuga"
              : roll < 0.62 ? "bacteria" : "virus";
            const a = rand() * Math.PI * 2;
            spawnEnemy(state, kind, e.x + Math.cos(a) * (e.r + 16), e.y + Math.sin(a) * (e.r + 16));
            const child = state.enemies[state.enemies.length - 1];
            if (child) {
              child.gen = 9;
              child.hp *= 0.85;
              child.maxHp *= 0.85;
              child.vx = Math.cos(a) * 150;
              child.vy = Math.sin(a) * 150;
            }
          }
          burst(state, e.x, e.y - e.r * 0.5, "#e8a8ff", 14, 110);
          e.abilityT = Math.max(3.2, 4.2 - state.wave * 0.03) * (e.elite ? 0.82 : 1);
        } else {
          e.abilityT = 0.8; // placa cheia de filhote: espera vaga
        }
      }
    }
    if (e.kind === "fujao") {
      // Atirador covarde: atira de longe e foge pros cantos da placa,
      // forçando o jogador a sair do centro e perseguir. É mais lento
      // que o jogador, para pra atirar e cansa — dá pra encurralar.
      const dcE = Math.hypot(e.x, e.y) || 1;
      const outX = e.x / dcE;
      const outY = e.y / dcE;
      // Fôlego: foge por um tempo (chargeT), depois cansa (phase 1).
      e.chargeT -= dt;
      if (e.phase === 0 && e.chargeT <= 0 && d < 460) {
        e.phase = 1;
        e.chargeT = 1.25;
        floatText(state, e.x, e.y - e.r - 14, "cansou!", "#7ae0ff");
      } else if (e.phase === 1 && e.chargeT <= 0) {
        e.phase = 0;
        e.chargeT = 3.4;
      }
      if (d < 460) {
        // Foge do jogador E pra borda; encurralado na borda, desliza
        // de lado ao longo dela (dá pra cortar o caminho dele).
        const awayX = (e.x - target.x) / d;
        const awayY = (e.y - target.y) / d;
        if (dcE > ARENA_R - 190) {
          const side = awayX * -outY + awayY * outX >= 0 ? 1 : -1;
          dirX = -outY * side + awayX * 0.35;
          dirY = outX * side + awayY * 0.35;
        } else {
          dirX = awayX * 0.72 + outX * 0.55;
          dirY = awayY * 0.72 + outY * 0.55;
        }
        const m = Math.hypot(dirX, dirY) || 1;
        dirX /= m;
        dirY /= m;
        speedMul = Math.min(speedMul, e.phase === 1 ? 0.4 : 0.92);
      } else {
        // Longe demais: volta devagar até o alcance do tiro.
        speedMul = Math.min(speedMul, 0.6);
      }
      e.shootT -= dt;
      if (e.shootT < 0.45 && e.shootT > 0 && d < 580 && e.stunT <= 0) {
        e.telegraphT = Math.max(e.telegraphT, 0.12); // para e mira
      }
      if (e.shootT <= 0 && d < 580 && e.stunT <= 0) {
        e.shootT = 2.6 + rand() * 0.7;
        const projSpeed = 302;
        const flightT = d / projSpeed;
        const aimA = Math.atan2(
          target.y + target.vy * flightT * 0.55 - e.y,
          target.x + target.vx * flightT * 0.55 - e.x,
        );
        const shots = e.elite ? [-0.16, 0.16] : [0];
        for (const off of shots) {
          state.projs.push({
            x: e.x, y: e.y,
            vx: Math.cos(aimA + off) * projSpeed, vy: Math.sin(aimA + off) * projSpeed,
            dmg: e.dmg * 0.95, from: "enemy", kind: "esporo", life: 2.1, owner: -1,
          });
        }
        burst(state, e.x, e.y, "#7ae0ff", 6, 90);
      } else if (e.shootT <= 0) {
        e.shootT = 0.4;
      }
    }
    if (e.kind === "pavio") {
      // Kamikaze de pavio: corre atrás do jogador já aceso. Pisca e apita
      // no fim do pavio e explode em área — obriga a se deslocar. Matar
      // antes da explosão paga recompensa cheia; explodir sozinho, não.
      if (e.stunT > 0) e.abilityT += dt; // congelado, o pavio apaga
      if (d < 78 && e.abilityT > 0.55) e.abilityT = 0.55; // encostou: acende de vez
      if (e.abilityT < 1.15 && e.stunT <= 0) {
        e.telegraphT = Math.max(e.telegraphT, 0.12);
        speedMul *= 1.12;
        if (e.phase === 0) {
          e.phase = 1;
          state.events.push({ type: "fuse" });
          floatText(state, e.x, e.y - e.r - 16, "💣 VAI EXPLODIR!", "#ff9a3c");
        } else if (e.phase === 1 && e.abilityT < 0.55) {
          e.phase = 2;
          state.events.push({ type: "fuse" });
        }
      }
      if (e.abilityT <= 0 && e.stunT <= 0) {
        const radius = e.elite ? 165 : 140;
        burst(state, e.x, e.y, "#ff9a3c", 34, 250);
        burst(state, e.x, e.y, "#ffe14d", 18, 190);
        state.rings.push({ x: e.x, y: e.y, r: 14, maxR: radius, life: 0.38, color: "#ff9a3c" });
        state.shake = Math.max(state.shake, 7);
        state.events.push({ type: "boom" });
        for (const pl of state.players) {
          if (!pl.down && dist2(e.x, e.y, pl.x, pl.y) < radius * radius) {
            hurtPlayer(state, pl, e.dmg * 2.2, e);
          }
        }
        // A explosão também machuca a horda (e acende pavios vizinhos).
        const owner = state.players[0];
        for (const other of [...state.enemies]) {
          if (other === e || other.hp <= 0) continue;
          if (dist2(e.x, e.y, other.x, other.y) > radius * radius) continue;
          if (other.kind === "pavio") other.abilityT = Math.min(other.abilityT, 0.12);
          else if (owner && other.kind !== "boss") damageEnemy(state, other, e.dmg * 1.4, owner, { canCrit: false });
        }
        e.gen = 9; // explodiu sozinho: sem recompensa cheia
        if (owner) killEnemy(state, e, owner);
        continue;
      }
    }
    if (e.kind === "boss") {
      // Four bosses, four fights. gen: 0 Macrófago, 1 Leviatã,
      // 2 Matriarca dos Esporos, 3 Devorador Primordial.
      const hpFrac = e.hp / Math.max(1, e.maxHp);
      const enraged = hpFrac < 0.25;
      // Fase nova aos 50% pra todo chefão: padrão muda, não é só HP.
      if ((e.gen === 0 || e.gen === 1) && e.phase === 0 && hpFrac < 0.5) {
        e.phase = 1;
        const def = BOSSES[e.gen] ?? BOSSES[0]!;
        floatText(state, e.x, e.y - e.r - 34, `⚠ ${def.name.toUpperCase()} MUDOU O PADRÃO!`, def.color, true);
        state.events.push({ type: "boss", text: `${def.name} mudou o padrão: pancadas marcadas no chão e reforços!` });
        state.shake = Math.max(state.shake, 9);
        state.rings.push({ x: e.x, y: e.y, r: 20, maxR: e.r * 2.8, life: 0.55, color: def.color });
        if (state.enemies.length < 70) {
          spawnEnemy(state, e.gen === 1 ? "hidra" : "virus", e.x - 170, e.y + 40);
          spawnEnemy(state, e.gen === 1 ? "fantasma" : "bacteria", e.x + 170, e.y + 40);
        }
      }
      if (enraged && e.phase < 3 && e.gen !== 2) {
        // Último quarto de vida: todo chefão acelera o padrão.
        if (e.phase === 2 || e.gen !== 3) {
          const wasPhase = e.phase;
          e.phase = 3;
          if (wasPhase < 3 && hpFrac > 0.2) {
            floatText(state, e.x, e.y - e.r - 34, "🔥 ÚLTIMA FÚRIA! 🔥", "#ff3c3c", true);
            state.shake = Math.max(state.shake, 10);
          }
        }
      }
      if (e.gen === 3 && e.phase === 0 && hpFrac < 0.66) {
        e.phase = 1;
        floatText(state, e.x, e.y - e.r - 30, "ELE ESTÁ FICANDO BRAVO!", "#ff8a5c", true);
        state.shake = Math.max(state.shake, 8);
        if (state.enemies.length < 70) {
          spawnEnemy(state, "nk", e.x - 160, e.y);
          spawnEnemy(state, "nk", e.x + 160, e.y);
        }
      }
      if (e.gen === 3 && hpFrac < 0.33 && e.phase === 1) {
        e.phase = 2;
        floatText(state, e.x, e.y - e.r - 30, "🔥 ENFURECIDO! 🔥", "#ff3c3c", true);
        state.shake = Math.max(state.shake, 12);
        burst(state, e.x, e.y, "#ff3c3c", 50, 240);
      }
      if (enraged) speedMul *= e.gen === 3 ? 1.5 : 1.28;
      if (e.gen === 2) speedMul *= 0.85; // the Matriarch barely moves

      // Matriarch sheds fungus guards at HP thresholds.
      if (e.gen === 2) {
        const thresholds = [0.75, 0.5, 0.25];
        const crossed = thresholds.filter((t) => hpFrac < t).length;
        if (crossed > e.phase) {
          e.phase = crossed;
          floatText(state, e.x, e.y - e.r - 30, "ELA CHAMOU OS FUNGOS!", "#a8e83c", true);
          if (state.enemies.length < 70) {
            spawnEnemy(state, "fungo", e.x - 190, e.y + 60);
            spawnEnemy(state, "fungo", e.x + 190, e.y + 60);
            for (let i = 0; i < 4; i++) {
              spawnEnemy(state, "esporo", e.x + (rand() - 0.5) * 240, e.y + (rand() - 0.5) * 240);
            }
          }
        }
        // Constant spore shedding.
        if (rand() < dt * 0.55 && state.enemies.length < 80) {
          spawnEnemy(state, "esporo", e.x + (rand() - 0.5) * 160, e.y + (rand() - 0.5) * 160);
          burst(state, e.x, e.y - e.r * 0.7, "#a8e83c", 6, 90);
        }
      }

      // Charge (everyone except the Matriarch).
      e.chargeT -= dt;
      if (e.gen !== 2 && e.chargeT <= 0 && d > 210 && e.stunT <= 0) {
        if (e.telegraphT <= 0 && e.chargeT > -0.7) e.telegraphT = 0.7;
        if (e.chargeT <= -0.7) {
          const power = enraged ? 800 : 680;
          e.vx += dirX * power;
          e.vy += dirY * power;
          e.chargeT = (enraged ? 2.7 : e.gen === 1 ? 3.8 : 4.4) * (hpFrac < 0.5 ? 0.85 : 1);
          e.telegraphT = 0;
          state.shake = Math.max(state.shake, 7);
        }
      } else if (e.chargeT < 0) {
        e.chargeT = 0.6;
        e.telegraphT = 0;
      }

      // Summons.
      e.shootT -= dt;
      if (e.shootT <= 0 && state.enemies.length < 75) {
        e.shootT = e.gen === 2 ? 7.2 : 6.4;
        if (e.gen === 1) {
          spawnEnemy(state, "hidra", e.x + (rand() - 0.5) * 220, e.y + (rand() - 0.5) * 220);
          spawnEnemy(state, "fantasma", e.x + (rand() - 0.5) * 220, e.y + (rand() - 0.5) * 220);
        } else if (e.gen === 2) {
          // Spore bombs rain on the players' feet.
          for (const p of state.players) {
            if (p.down) continue;
            for (let i = 0; i < 2; i++) {
              state.meteors.push({
                x: p.x + p.vx * 0.4 + (rand() - 0.5) * 190,
                y: p.y + p.vy * 0.4 + (rand() - 0.5) * 190,
                t: 1.05, total: 1.05,
                owner: -1, dmg: e.dmg * 1.25, r: 104, from: "enemy",
              });
            }
          }
          burst(state, e.x, e.y - e.r, "#a8e83c", 20, 160);
        } else if (e.gen === 3) {
          const kinds: EnemyKind[] = enraged
            ? ["bacteriofago", "sanguessuga", "virus"]
            : ["nk", "virus", "virus"];
          for (const k of kinds) {
            spawnEnemy(state, k, e.x + (rand() - 0.5) * 240, e.y + (rand() - 0.5) * 240);
          }
        } else {
          for (let i = 0; i < 3; i++) {
            spawnEnemy(state, rand() < 0.5 ? "virus" : "bacteria", e.x + (rand() - 0.5) * 190, e.y + (rand() - 0.5) * 190);
          }
        }
        // Pancada telegrafada: marcas vermelhas no chão antes do golpe
        // (gen 0/3 sempre; Leviatã entra na fase nova). Sair da marca
        // é a decisão — não é dano inevitável.
        if (e.gen === 0 || e.gen === 3 || (e.gen === 1 && e.phase >= 1)) {
          for (const pl of state.players) {
            if (pl.down) continue;
            state.meteors.push({
              x: pl.x + pl.vx * 0.42,
              y: pl.y + pl.vy * 0.42,
              t: 1.0, total: 1.0,
              owner: -1, dmg: e.dmg * 1.3, r: 112, from: "enemy",
            });
          }
          e.telegraphT = Math.max(e.telegraphT, 0.45);
        }
      }

      // Spore rings: radial (Macrófago), double spiral (Leviatã),
      // slow dense ring (Matriarca), everything at once (Devorador).
      if (e.abilityT <= 0) {
        e.abilityT =
          (e.gen === 1 ? 6.8 : e.gen === 2 ? 6.8 : enraged ? 4 : e.gen === 3 ? 5.6 : 7.6) *
          (hpFrac < 0.5 ? 0.82 : 1);
        const n = 10 + Math.floor(state.wave / 2) + (enraged ? 6 : 0);
        const off = rand() * Math.PI * 2;
        const def = BOSSES[e.gen] ?? BOSSES[0]!;
        for (let i = 0; i < n; i++) {
          const a = off + (i / n) * Math.PI * 2;
          const spd = e.gen === 2 ? 165 : 215;
          state.projs.push({
            x: e.x + Math.cos(a) * e.r, y: e.y + Math.sin(a) * e.r,
            vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
            dmg: e.dmg * 0.65, from: "enemy", kind: "esporo", life: 2.8, owner: -1,
          });
          if (e.gen === 1 || (e.gen === 3 && e.phase >= 1)) {
            const a2 = a + 0.32;
            state.projs.push({
              x: e.x + Math.cos(a2) * e.r, y: e.y + Math.sin(a2) * e.r,
              vx: Math.cos(a2) * 185, vy: Math.sin(a2) * 185,
              dmg: e.dmg * 0.55, from: "enemy", kind: "esporo", life: 3, owner: -1,
            });
          }
        }
        burst(state, e.x, e.y, def.color, 22, 170);
      }
    }

    e.vx += (dirX * e.speed * speedMul - e.vx) * Math.min(1, 4.4 * dt);
    e.vy += (dirY * e.speed * speedMul - e.vy) * Math.min(1, 4.4 * dt);
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    const dc = Math.hypot(e.x, e.y);
    if (dc > ARENA_R - e.r) {
      e.x *= (ARENA_R - e.r) / dc;
      e.y *= (ARENA_R - e.r) / dc;
    }

    // Contact with players: absorb damage out, touch damage in.
    for (const p of state.players) {
      if (p.down || e.hp <= 0) continue;
      const stats = statsFor(p);
      const rr = stats.radius + e.r;
      if (dist2(e.x, e.y, p.x, p.y) > rr * rr) continue;

      const boca = p.muts["boca"] ?? 0;
      const gigante = p.muts["gigante"] ?? 0;
      const furiaColosso =
        p.buffT > 0 && stats.synergies.some((x) => x.id === "furiagigante") ? 2 : 1;
      const absorbDps = (15 + boca * 8 + gigante * 5) * furiaColosso;
      damageEnemy(state, e, absorbDps * dt, p, { canCrit: false, dot: true, src: "boca" });
      if (boca > 0) {
        const mul =
          (stats.synergies.some((x) => x.id === "vampiro") ? 1.35 : 1) *
          (stats.synergies.some((x) => x.id === "emboscada") ? 1.25 : 1);
        healLifesteal(p, absorbDps * dt * 0.04 * mul);
      }
      // Sanguessuga latched on: drains you and heals itself.
      if (e.kind === "sanguessuga" && p.dashT <= 0) {
        e.hp = Math.min(e.maxHp, e.hp + 7 * dt);
        if (rand() < dt * 4) burst(state, e.x, e.y, "#ff4d6d", 1, 50);
      }
      if (stats.synergies.some((s) => s.id === "fortaleza")) {
        e.slowT = Math.max(e.slowT, 0.4);
        e.slowMul = Math.min(e.slowMul, 0.5);
      }

      if (e.touchCd <= 0 && p.dashT <= 0) {
        e.touchCd = e.kind === "sanguessuga" ? 0.4 : 0.65;
        const raw = e.dmg;
        const hadShield = p.shieldT > 0 && p.shieldHp > 0;
        const landed = hurtPlayer(state, p, raw, e);
        if (!landed) continue;
        state.shake = Math.max(state.shake, e.kind === "boss" ? 12 : 4);
        const ka = Math.atan2(p.y - e.y, p.x - e.x);
        if (hadShield && stats.synergies.some((x) => x.id === "bolhafortaleza") && e.hp > 0) {
          damageEnemy(state, e, 14 + (p.actives["escudo"] ?? 0) * 8, p, {
            src: "escudo",
            knockX: -Math.cos(ka) * 300,
            knockY: -Math.sin(ka) * 300,
            canCrit: false,
          });
        }
        p.vx += Math.cos(ka) * 190 * (1 - stats.knockResist);
        p.vy += Math.sin(ka) * 190 * (1 - stats.knockResist);
        if (stats.synergies.some((s) => s.id === "tanque")) {
          healLifesteal(p, Math.min(raw, stats.armor) * 0.25);
        }
        const espinhos = p.muts["espinhos"] ?? 0;
        if (espinhos > 0 && e.hp > 0) {
          const tox = stats.synergies.some((s) => s.id === "toxinas");
          damageEnemy(state, e, 14 + espinhos * 12, p, {
            src: "espinhos",
            knockX: -Math.cos(ka) * 320,
            knockY: -Math.sin(ka) * 320,
            poisonMul: tox ? 2 : 1,
          });
          if (tox) {
            for (const other of state.enemies) {
              if (other !== e && other.hp > 0 && dist2(e.x, e.y, other.x, other.y) < 130 * 130) {
                other.poisonT = Math.max(other.poisonT, 2.5);
                    other.poisonOwner = p.idx; other.poisonSrc = "veneno";
                other.poisonDps = Math.max(other.poisonDps, 7 + (p.muts["veneno"] ?? 0) * 4);
              }
            }
          }
        }
      }
    }
  }
  state.enemies = state.enemies.filter((e) => e.hp > -9000);

  // Enemy separation (cheap, sampled pairs via grid-less O(n²) with cap).
  const es = state.enemies;
  for (let i = 0; i < es.length; i++) {
    const a = es[i];
    if (!a) continue;
    for (let j = i + 1; j < es.length; j++) {
      const b = es[j];
      if (!b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const rr = (a.r + b.r) * 0.82;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.01 && d2 < rr * rr) {
        const d = Math.sqrt(d2);
        const push = ((rr - d) / d) * 0.32;
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
      }
    }
  }

  // ---- projectiles ----
  for (const pr of state.projs) {
    pr.life -= dt;
    pr.age = (pr.age ?? 0) + dt;
    const owner = state.players[pr.owner] ?? state.players[0];
    if (pr.kind === "bumerangue" && owner) {
      // Out for half the flight, then it homes back to the thrower,
      // piercing everything both ways (once per enemy per leg).
      if (pr.age > 0.62) {
        if (!pr.hits) pr.hits = new Set();
        if (pr.age - dt <= 0.62) pr.hits.clear();
        const a = Math.atan2(owner.y - pr.y, owner.x - pr.x);
        const speed = Math.hypot(pr.vx, pr.vy) || 500;
        pr.vx += (Math.cos(a) * speed * 1.15 - pr.vx) * Math.min(1, 7 * dt);
        pr.vy += (Math.sin(a) * speed * 1.15 - pr.vy) * Math.min(1, 7 * dt);
        if (dist2(pr.x, pr.y, owner.x, owner.y) < 34 * 34) pr.life = 0;
      }
    }
    if (pr.kind === "bolha" && owner) {
      let target: Enemy | undefined;
      let bestD = Infinity;
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const d = dist2(pr.x, pr.y, e.x, e.y);
        if (d < bestD) { bestD = d; target = e; }
      }
      if (target) {
        const a = Math.atan2(target.y - pr.y, target.x - pr.x);
        pr.vx += (Math.cos(a) * 300 - pr.vx) * Math.min(1, 3.4 * dt);
        pr.vy += (Math.sin(a) * 300 - pr.vy) * Math.min(1, 3.4 * dt);
      }
      pr.x += Math.sin(state.t * 7 + pr.y * 0.05) * 26 * dt;
    }
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;
    if (pr.from === "player") {
      for (const e of state.enemies) {
        if (e.hp <= 0 || dist2(pr.x, pr.y, e.x, e.y) >= (e.r + 11) ** 2) continue;
        if (pr.kind === "bumerangue") {
          if (pr.hits?.has(e)) continue;
          pr.hits?.add(e);
          if (owner) damageEnemy(state, e, pr.dmg, owner, { src: "bumerangue" });
          burst(state, pr.x, pr.y, "#f2d38a", 6, 110);
          continue;
        }
        if (pr.kind === "bolha") {
          if (owner) {
            const bolhaLvl = owner.muts["bolha"] ?? 1;
            explodeAt(state, pr.x, pr.y, 62 + bolhaLvl * 6, pr.dmg, owner, 260, "#8ad8ff", "bolha");
            if (statsFor(owner).synergies.some((s) => s.id === "bolhasprotetoras")) {
              owner.shieldHp = Math.min(70, owner.shieldHp + 6);
              owner.shieldT = Math.max(owner.shieldT, 2.2);
            }
          }
          pr.life = 0;
          break;
        }
        if (owner) damageEnemy(state, e, pr.dmg, owner, { src: "acido" });
        burst(state, pr.x, pr.y, "#d8e83c", 7, 110);
        pr.life = 0;
        break;
      }
    } else {
      for (const p of state.players) {
        if (p.down) continue;
        const stats = statsFor(p);
        if (dist2(pr.x, pr.y, p.x, p.y) < (stats.radius + 8) ** 2) {
          hurtPlayer(state, p, pr.dmg);
          pr.life = 0;
          break;
        }
      }
    }
  }
  state.projs = state.projs.filter((pr) => pr.life > 0);

  // ---- gems ----
  for (const g of state.gems) {
    g.x += g.vx * dt;
    g.y += g.vy * dt;
    g.vx *= 0.88;
    g.vy *= 0.88;
    let nearest: Player | undefined;
    let bestD = Infinity;
    for (const p of state.players) {
      if (p.down) continue;
      const d = dist2(g.x, g.y, p.x, p.y);
      if (d < bestD) { bestD = d; nearest = p; }
    }
    if (!nearest) continue;
    const stats = statsFor(nearest);
    const d = Math.sqrt(bestD);
    if (d < stats.magnet) {
      const pull = 620 * (1 - d / (stats.magnet * 1.6));
      g.vx += ((nearest.x - g.x) / (d || 1)) * pull * dt * 3.4;
      g.vy += ((nearest.y - g.y) / (d || 1)) * pull * dt * 3.4;
    }
    if (d < stats.radius + 12) {
      g.v = -g.v; // mark collected (negative), value kept for xp
      let amount = -g.v;
      const sorte = nearest.muts["sorte"] ?? 0;
      if (sorte > 0 && rand() < sorte * 0.035) {
        amount *= 2;
        floatText(state, nearest.x, nearest.y - stats.radius - 16, "DNA em dobro! 🍀", "#ffc24d");
      }
      gainXp(state, nearest, amount);
      if (stats.synergies.some((s) => s.id === "fotossintese")) {
        healLifesteal(nearest, 0.15);
      }
      state.events.push({ type: "pickup", player: nearest.idx });
      burst(state, nearest.x, nearest.y, "#ffc24d", 3, 80);
    }
  }
  state.gems = state.gems.filter((g) => g.v > 0);
  if (state.gems.length > 420) state.gems.splice(0, state.gems.length - 420);

  // ---- healing droplets ----
  for (const hd of state.heals) {
    hd.life -= dt;
    hd.x += hd.vx * dt;
    hd.y += hd.vy * dt;
    hd.vx *= 0.88;
    hd.vy *= 0.88;
    // Only drift toward (and get consumed by) someone who needs the life.
    let nearest: Player | undefined;
    let bestD = Infinity;
    for (const p of state.players) {
      if (p.down || p.hp >= p.maxHp - 0.5) continue;
      const d = dist2(hd.x, hd.y, p.x, p.y);
      if (d < bestD) { bestD = d; nearest = p; }
    }
    if (!nearest) continue;
    const stats = statsFor(nearest);
    const d = Math.sqrt(bestD);
    if (d < stats.magnet * 1.15) {
      const pull = 560 * (1 - d / (stats.magnet * 1.8));
      hd.vx += ((nearest.x - hd.x) / (d || 1)) * pull * dt * 3.4;
      hd.vy += ((nearest.y - hd.y) / (d || 1)) * pull * dt * 3.4;
    }
    if (d < stats.radius + 14) {
      const heal =
        Math.max(9, nearest.maxHp * 0.1) *
        (1 + (nearest.passives["digestao"] ?? 0) * 0.08);
      nearest.hp = Math.min(nearest.maxHp, nearest.hp + heal);
      hd.life = 0;
      floatText(state, nearest.x, nearest.y - stats.radius - 18, `+${Math.round(heal)} 💚`, "#3ce88a", true);
      burst(state, nearest.x, nearest.y, "#3ce88a", 20, 130);
      state.rings.push({ x: nearest.x, y: nearest.y, r: 10, maxR: stats.radius + 40, life: 0.4, color: "#3ce88a" });
      state.events.push({ type: "heal", player: nearest.idx });
    }
  }
  state.heals = state.heals.filter((hd) => hd.life > 0);

  // ---- fx decay ----
  for (const pt of state.parts) {
    pt.life -= clamped;
    pt.x += pt.vx * clamped;
    pt.y += pt.vy * clamped;
    pt.vx *= 0.92;
    pt.vy *= 0.92;
  }
  state.parts = state.parts.filter((pt) => pt.life > 0);
  for (const tx of state.texts) {
    tx.life -= clamped;
    tx.y += tx.vy * clamped;
  }
  state.texts = state.texts.filter((tx) => tx.life > 0);
  for (const z of state.zaps) z.life -= clamped;
  state.zaps = state.zaps.filter((z) => z.life > 0);
  for (const s of state.swipes) s.life -= clamped;
  state.swipes = state.swipes.filter((s) => s.life > 0);
  for (const ring of state.rings) {
    ring.life -= clamped;
    ring.r += (ring.maxR - ring.r) * Math.min(1, clamped * 9);
  }
  state.rings = state.rings.filter((ring) => ring.life > 0);
  for (const beam of state.beams) beam.life -= clamped;
  state.beams = state.beams.filter((beam) => beam.life > 0);
  for (const sig of state.signals) sig.life -= clamped;
  state.signals = state.signals.filter((sig) => sig.life > 0);
}

// ---- snapshot sync (host -> guest) ----

const r1 = (n: number) => Math.round(n * 10) / 10;
const r0 = (n: number) => Math.round(n);

export function serialize(state: GameState): string {
  const boss = state.enemies.find((e) => e.kind === "boss" && e.hp > 0);
  return JSON.stringify({
    t: r1(state.t),
    kills: state.kills,
    bosses: state.bosses,
    over: state.over,
    difficulty: state.difficulty,
    map: state.map,
    victory: state.victory,
    wave: state.wave,
    wavePhase: state.wavePhase,
    waveLeft: remainingInWave(state),
    waveBudget: state.waveBudget,
    awaitingChoice: state.awaitingChoice,
    totalWaves: state.totalWaves,
    modifiers: state.modifiers,
    pendingEvents: state.pendingEvents,
    huntMark: state.huntMark,
    huntOptions: state.huntOptions,
    hungerSpecies: state.hungerSpecies,
    bannedSpecies: state.bannedSpecies,
    boss: boss ? [r0(boss.hp), r0(boss.maxHp), boss.gen] : null,
    players: state.players.map((p) => [
      r0(p.x), r0(p.y), r0(p.hp), r0(p.maxHp), p.level, r1(p.xp), p.xpNext,
      r1(p.facing), p.down ? 1 : 0, r1(p.reviveP), p.muts, p.name, r1(p.dashCd),
      p.actives,
      // Cooldowns rounded: raw floats added ~15 chars each to every
      // snapshot, many times per second, for no visible gain.
      Object.fromEntries(Object.entries(p.activeCds).map(([id, cd]) => [id, r1(cd)])),
      p.skin, p.shieldT > 0 ? 1 : 0, p.invisT > 0 ? 1 : 0,
      p.coinsRun, p.accessory, p.buffT > 0 ? 1 : 0, p.passives, p.ready ? 1 : 0,
      // Talents never change mid-run and the guest already got them from
      // the lobby roster; resending the whole tree every snapshot was
      // pure weight. Null = keep what you have.
      null, p.shopOffers, p.shopRerolls,
      // Velocity lets the guest extrapolate between snapshots instead of
      // chasing a stale position (the old guest view moved in steps).
      r0(p.vx), r0(p.vy),
      // Mega atualização: anti-RNG, mods, cepa e dano por poder.
      {
        banned: p.banned,
        rerolls: p.choiceRerollsUsed,
        bans: p.bansUsed,
        pity: p.pity,
        shopPity: p.shopPity,
        mods: p.mods,
        strain: p.strain,
        dmg: p.dmgByPower,
        queued: p.queuedChoices,
        hunt: p.hunt,
        shopCoins: p.shopCoinsRun,
        bonusBans: p.bonusBans,
        bonusRerolls: p.bonusChoiceRerolls,
        familyDna: p.familyDna,
        familyChoices: p.familyChoices,
        absorbedWave: Math.round(p.absorbedWave),
        fusions: p.fusions,
        bossPowers: p.bossPowers,
        speciesAbsorbed: p.speciesAbsorbed,
      },
    ]),
    puddles: state.puddles.map((pud) => [r0(pud.x), r0(pud.y), r0(pud.r), r1(pud.life / pud.maxLife), pud.kind === "fogo" ? 1 : 0]),
    enemies: state.enemies
      .filter((e) => e.hp > 0)
      .map((e) => [ENEMY_KINDS.indexOf(e.kind), r0(e.x), r0(e.y), r0(e.hp), r0(e.maxHp), r0(e.r), e.poisonT > 0 ? 1 : 0, e.flashT > 0 ? 1 : 0, e.telegraphT > 0 ? 1 : 0, e.shieldT > 0 ? 1 : 0, e.gen, e.burnT > 0 ? 1 : 0, e.stunT > 0.05 ? 1 : 0, e.elite ? 1 : 0, r0(e.vx), r0(e.vy), e.id ?? 0, e.affix ? ELITE_AFFIXES.findIndex((a) => a.id === e.affix) : -1, e.aura ? AURAS.findIndex((a) => a.id === e.aura) : -1]),
    gems: state.gems.map((g) => [r0(g.x), r0(g.y), g.v, g.fam ? FAMILIES.findIndex((f) => f.id === g.fam) : -1]),
    heals: state.heals.map((hd) => [r0(hd.x), r0(hd.y), r0(hd.life)]),
    projs: state.projs.map((pr) => [
      r0(pr.x), r0(pr.y),
      pr.kind === "acido" ? 0 : pr.kind === "esporo" ? 1 : pr.kind === "bumerangue" ? 2 : 3,
      r0(pr.vx), r0(pr.vy),
    ]),
    mines: state.mines.map((mine) => [r0(mine.x), r0(mine.y)]),
    meteors: state.meteors.map((met) => [
      r0(met.x), r0(met.y), r0(met.r),
      r1(1 - Math.max(0, met.t) / Math.max(0.01, met.total)),
      met.from === "enemy" ? 1 : 0,
    ]),
    allies: state.allies.map((ally) => [r0(ally.x), r0(ally.y), ally.owner, r0(ally.vx), r0(ally.vy)]),
    beams: state.beams.map((beam) => [r0(beam.x1), r0(beam.y1), r0(beam.x2), r0(beam.y2), beam.color]),
    signals: state.signals.map((sig) => [sig.player, sig.kind, r0(sig.x), r0(sig.y), r1(sig.life), r1(sig.maxLife)]),
    pending: state.pending,
    events: state.events.splice(0, state.events.length),
  });
}

interface PlayerExtra {
  banned?: string[];
  rerolls?: number;
  bans?: number;
  pity?: number;
  shopPity?: number;
  mods?: RunMods;
  strain?: number;
  dmg?: Record<string, number>;
  queued?: number;
  hunt?: Record<string, number>;
  shopCoins?: number;
  bonusBans?: number;
  bonusRerolls?: number;
  familyDna?: Record<string, number>;
  familyChoices?: Record<string, number>;
  absorbedWave?: number;
  fusions?: string[];
  bossPowers?: string[];
  speciesAbsorbed?: Record<string, number>;
}

export function deserialize(json: string, into: GameState): GameEvent[] {
  let data: {
    t: number; kills: number; bosses: number; over: boolean;
    difficulty: number; map: number; victory: boolean;
    wave?: number; wavePhase?: GameState["wavePhase"];
    waveLeft?: number; waveBudget?: number; awaitingChoice?: boolean;
    totalWaves?: number; modifiers?: string[]; pendingEvents?: PendingEvent[];
    huntMark?: string | null; huntOptions?: string[]; hungerSpecies?: string | null; bannedSpecies?: string[];
    boss: [number, number, number?] | null;
    players: [number, number, number, number, number, number, number, number, number, number, Record<string, number>, string, number, Record<string, number>, Record<string, number>, number, number, number, number, string | null, number?, Record<string, number>?, number?, (Record<string, number> | null)?, string[]?, number?, number?, number?, PlayerExtra?][];
    puddles: [number, number, number, number, number?][];
    enemies: [number, number, number, number, number, number, number, number, number, number?, number?, number?, number?, number?, number?, number?, number?, number?, number?][];
    gems: [number, number, number, number?][];
    heals: [number, number, number][];
    projs: [number, number, number, number?, number?][];
    mines?: [number, number][];
    meteors?: [number, number, number, number, number][];
    allies?: [number, number, number, number?, number?][];
    beams?: [number, number, number, number, string][];
    signals?: [number, string, number, number, number, number][];
    pending: PendingChoice[];
    events: GameEvent[];
  };
  try {
    data = JSON.parse(json) as typeof data;
  } catch {
    return [];
  }
  into.t = data.t;
  into.kills = data.kills;
  into.bosses = data.bosses;
  into.over = data.over;
  into.difficulty = data.difficulty ?? 0;
  into.map = data.map ?? 0;
  into.victory = Boolean(data.victory);
  into.wave = data.wave ?? 1;
  into.wavePhase = data.wavePhase ?? "fighting";
  into.waveBudget = data.waveBudget ?? 0;
  // waveSpawned is host-only; the guest HUD reads waveLeft from here.
  into.waveSpawned = Math.max(0, (data.waveBudget ?? 0) - Math.max(0, (data.waveLeft ?? 0) - data.enemies.length));
  into.awaitingChoice = Boolean(data.awaitingChoice);
  into.totalWaves = data.totalWaves === 10 ? 10 : TOTAL_WAVES;
  into.modifiers = (data.modifiers ?? []).filter((id) => MODIFIER_BY_ID.has(id));
  into.pendingEvents = data.pendingEvents ?? [];
  into.huntMark = data.huntMark ?? null;
  into.huntOptions = data.huntOptions ?? [];
  into.hungerSpecies = data.hungerSpecies ?? null;
  into.bannedSpecies = data.bannedSpecies ?? [];
  into.bossActive = data.boss !== null;
  into.pending = data.pending ?? [];
  into.players = data.players.map((arr, i) => {
    const prev = into.players[i];
    const p = prev ?? makePlayer(i, arr[11]);
    p.x = arr[0]; p.y = arr[1]; p.hp = arr[2]; p.maxHp = arr[3];
    p.level = arr[4]; p.xp = arr[5]; p.xpNext = arr[6]; p.facing = arr[7];
    p.down = arr[8] === 1; p.reviveP = arr[9]; p.muts = arr[10]; p.name = arr[11];
    p.dashCd = arr[12];
    p.actives = arr[13] ?? {};
    synergyCache.delete(p);
    p.activeCds = arr[14] ?? {};
    p.skin = arr[15] ?? i;
    p.shieldT = arr[16] ? 1 : 0;
    p.invisT = arr[17] ? 1 : 0;
    p.coinsRun = arr[18] ?? 0;
    p.accessory = arr[19] ?? null;
    p.buffT = arr[20] ? 1 : 0;
    p.passives = arr[21] ?? {};
    p.ready = arr[22] === 1;
    p.talents = arr[23] ?? p.talents;
    p.shopOffers = arr[24] ?? [];
    p.shopRerolls = arr[25] ?? 0;
    p.vx = arr[26] ?? 0;
    p.vy = arr[27] ?? 0;
    const extra = arr[28];
    if (extra) {
      p.banned = extra.banned ?? [];
      p.choiceRerollsUsed = extra.rerolls ?? 0;
      p.bansUsed = extra.bans ?? 0;
      p.pity = extra.pity ?? 0;
      p.shopPity = extra.shopPity ?? 0;
      p.mods = { ...freshMods(), ...(extra.mods ?? {}) };
      p.strain = extra.strain ?? 0;
      p.dmgByPower = extra.dmg ?? {};
      p.queuedChoices = extra.queued ?? p.queuedChoices;
      p.hunt = extra.hunt ?? {};
      p.shopCoinsRun = extra.shopCoins ?? p.shopCoinsRun;
      p.bonusBans = extra.bonusBans ?? p.bonusBans;
      p.bonusChoiceRerolls = extra.bonusRerolls ?? p.bonusChoiceRerolls;
      p.familyDna = extra.familyDna ?? p.familyDna;
      p.familyChoices = extra.familyChoices ?? p.familyChoices;
      p.absorbedWave = extra.absorbedWave ?? p.absorbedWave;
      p.fusions = extra.fusions ?? p.fusions;
      p.bossPowers = extra.bossPowers ?? p.bossPowers;
      p.speciesAbsorbed = extra.speciesAbsorbed ?? p.speciesAbsorbed;
    }
    return p;
  });
  into.enemies = data.enemies.map((arr) => {
    const kind = ENEMY_KINDS[arr[0]] ?? "bacteria";
    return {
      id: arr[16] || undefined,
      kind, x: arr[1], y: arr[2], vx: arr[14] ?? 0, vy: arr[15] ?? 0,
      hp: arr[3], maxHp: arr[4], r: arr[5], speed: 0, dmg: 0, xp: 1,
      touchCd: 0, poisonT: arr[6] ? 1 : 0, poisonDps: 0,
      burnT: arr[11] ? 1 : 0, burnDps: 0,
      shieldT: arr[9] ? 0.3 : 0, gen: arr[10] ?? 0,
      elite: arr[13] === 1,
      affix: arr[17] !== undefined && arr[17] >= 0 ? (ELITE_AFFIXES[arr[17]]?.id ?? null) : null,
      aura: arr[18] !== undefined && arr[18] >= 0 ? (AURAS[arr[18]]?.id ?? null) : null,
      phase: 0,
      slowT: 0, slowMul: 0.45, stunT: arr[12] ? 0.4 : 0,
      shootT: 0, chargeT: 0, abilityT: 0, telegraphT: arr[8] ? 0.3 : 0, wob: arr[1] * 0.01, flashT: arr[7] ? 0.09 : 0,
    };
  });
  into.puddles = (data.puddles ?? []).map((arr) => ({
    x: arr[0], y: arr[1], r: arr[2], life: arr[3], maxLife: 1, dps: 0,
    owner: arr[4] ? -1 : 0, kind: arr[4] ? "fogo" as const : "gosma" as const,
  }));
  into.gems = data.gems.map((arr) => ({ x: arr[0], y: arr[1], v: arr[2], vx: 0, vy: 0, fam: arr[3] !== undefined && arr[3] >= 0 ? FAMILIES[arr[3]]?.id : undefined }));
  into.heals = (data.heals ?? []).map((arr) => ({ x: arr[0], y: arr[1], vx: 0, vy: 0, life: arr[2] }));
  into.projs = data.projs.map((arr) => ({
    x: arr[0], y: arr[1], vx: arr[3] ?? 0, vy: arr[4] ?? 0, dmg: 0,
    from: arr[2] === 1 ? "enemy" as const : "player" as const,
    kind:
      arr[2] === 0 ? "acido" as const :
      arr[2] === 1 ? "esporo" as const :
      arr[2] === 2 ? "bumerangue" as const : "bolha" as const,
    life: 1, owner: 0,
  }));
  into.mines = (data.mines ?? []).map((arr) => ({
    x: arr[0], y: arr[1], life: 1, owner: 0, dmg: 0, r: 90,
  }));
  into.meteors = (data.meteors ?? []).map((arr) => ({
    x: arr[0], y: arr[1], r: arr[2],
    t: 1 - arr[3], total: 1, owner: 0, dmg: 0,
    from: arr[4] ? "enemy" as const : "player" as const,
  }));
  into.allies = (data.allies ?? []).map((arr) => ({
    x: arr[0], y: arr[1], vx: arr[3] ?? 0, vy: arr[4] ?? 0, life: 1, owner: arr[2], wob: arr[0] * 0.01,
  }));
  into.beams = (data.beams ?? []).map((arr) => ({
    x1: arr[0], y1: arr[1], x2: arr[2], y2: arr[3], color: arr[4], life: 0.12,
  }));
  into.signals = (data.signals ?? [])
    .filter((arr) => SIGNAL_BY_ID.has(arr[1] as SignalKind))
    .map((arr) => ({
      player: arr[0],
      kind: arr[1] as SignalKind,
      x: arr[2],
      y: arr[3],
      life: arr[4],
      maxLife: arr[5] || arr[4] || 1,
    }));
  return data.events ?? [];
}

// ---- guest-side prediction ----
// The guest's own ameba used to move only when a host snapshot came back,
// so every joystick touch felt delayed by the full round trip (input ->
// server -> host -> server -> guest). Instead the guest simulates its own
// movement locally with the exact same model step() uses, and gently
// reconciles toward the host's authoritative position. The host still
// decides everything that matters (damage, pickups, deaths); prediction
// only removes the perceived input lag.
export interface GuestPrediction {
  dashT: number;
  dashCd: number;
  // One dash press = one predicted dash, even while the flag stays up
  // waiting for the next sync tick to carry it to the host.
  dashLatched: boolean;
}

export function predictGuestPlayer(
  p: Player,
  input: Input,
  rawDt: number,
  pred: GuestPrediction,
  slowMo: boolean,
): void {
  if (!input.dash) pred.dashLatched = false;
  if (p.down) {
    p.vx = 0;
    p.vy = 0;
    pred.dashT = 0;
    return;
  }
  const dt = Math.min(rawDt, 0.05) * (slowMo ? 0.1 : 1);
  const stats = statsFor(p);
  pred.dashCd = Math.max(0, pred.dashCd - dt);
  const mag = Math.hypot(input.x, input.y);
  const nx = mag > 0.12 ? input.x / Math.max(1, mag) : 0;
  const ny = mag > 0.12 ? input.y / Math.max(1, mag) : 0;
  if (mag > 0.12) p.facing = Math.atan2(ny, nx);
  if (input.dash && !pred.dashLatched && pred.dashCd <= 0 && mag > 0.12) {
    pred.dashT = 0.22;
    pred.dashCd = stats.dashCdMax;
    pred.dashLatched = true;
  }
  pred.dashT = Math.max(0, pred.dashT - dt);
  const dashMul = pred.dashT > 0 ? 3.35 : 1;
  const accel = pred.dashT > 0 ? 16 : 9.5 + (p.muts["patas"] ?? 0) * 1.4;
  p.vx += (nx * stats.speed * dashMul - p.vx) * Math.min(1, accel * dt);
  p.vy += (ny * stats.speed * dashMul - p.vy) * Math.min(1, accel * dt);
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  const dc = Math.hypot(p.x, p.y);
  const maxD = ARENA_R - stats.radius;
  if (dc > maxD) {
    p.x *= maxD / dc;
    p.y *= maxD / dc;
  }
}

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${m}:${rest.toString().padStart(2, "0")}`;
}
