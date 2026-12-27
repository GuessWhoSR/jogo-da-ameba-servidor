// Pacote da comunidade: telinha de novidades, desafio semanal e a
// imagem de compartilhar build no fim da run. Arquivo igual nas duas
// cópias do jogo (Space e standalone) — mexeu aqui, copia pra outra.
//
// Textos em português, traduzidos na exibição pelo i18n.ts (tr/tf),
// igual ao resto do jogo.

import { MODIFIERS, seedForDay } from "./game";
import { drawAmeba } from "./render";

// ---------- Novidades / What's new ----------
// Pra anunciar uma atualização nova: adiciona uma entrada NO TOPO desta
// lista (ícone, data, título e texto curtinho) e a tradução dela no
// dicionário de i18n.ts. A aba 📰 Novidades mostra na ordem daqui.
export interface NewsEntry {
  icon: string;
  date: string; // AAAA-MM-DD
  title: string;
  body: string;
}

export const NEWS: NewsEntry[] = [
  {
    icon: "🧥",
    date: "2026-12-27",
    title: "Personagens refeitos em camadas: habilidade virou equipamento!",
    body: "Os 6 personagens foram redesenhados num molde só, pensado pra vestir: costas com capa, asa ou mochila, botas nos pés, armadura no tronco, cinto na cintura, uma arma em cada braço, peça na cabeça e óculos ou máscara no rosto. As habilidades mudaram de nome e de cara pra encaixar nas camadas — Olho Laser virou Óculos Laser, Nuvem de Tempestade virou Coroa da Tempestade, Presas Vampíricas viraram Máscara Vampírica, Salto Quântico virou Botas de Mola — mas o efeito e o balanceamento são exatamente os mesmos. Nada mais flutua nem fica colado: cada poder é uma peça grande vestida no boneco, andando, virando e atacando junto com ele, nos 6 personagens.",
  },
  {
    icon: "🔄",
    date: "2026-12-27",
    title: "Virada suave e poder no lugar certo!",
    body: "Virar de lado agora é um giro de verdade: o personagem passa por uma pose de perfil desenhada, com a cabeça liderando e o pé pivotando — nada de imagem só espelhando. As passivas da lojinha saíram do visual do boneco (o benefício continua exatamente igual) pra deixar só as habilidades que você ganha ao upar aparecendo no corpo. E cada uma das 48 habilidades foi revisada nos 6 personagens: Salto Quântico agora é perna de mola de verdade nos dois quadris, presa vampírica nasce na boca, olho de caramujo substitui os olhos e build combinada mescla sem uma parte tampar a outra.",
  },
  {
    icon: "🧩",
    date: "2026-12-27",
    title: "Poder encaixado em cada personagem!",
    body: "Cada habilidade e passiva foi calibrada personagem por personagem: olho laser cai no olho, presa vampírica nasce na boca, braço-garra sai do ombro e perna de mola pisa no chão — parado, andando nas quatro direções e virando de lado. E cada parte se mexe junto: garra balança e avança no golpe, capa voa, frasco balança no cinto, olho de caramujo ondula. Os acessórios antigos de cabeça, rosto e costas saíram da loja pra serem refeitos combinando com o visual novo — o que você já comprou continua guardado, sem perder nada.",
  },
  {
    icon: "🚶",
    date: "2026-12-26",
    title: "Todo mundo andando de verdade!",
    body: "Lapidação de animação e encaixe: personagem, bichos e chefões agora andam com ciclo de passo de verdade (perna, braço, gingado e poeira), cada um no seu jeito — nadando, pulando, deslizando, flutuando. Bicho atirador mira, atira com clarão saindo da arminha e recua; os outros dão bote, investida e pulso animados. Acessórios e habilidades foram reencaixados personagem por personagem: chapéu senta, óculos cai no olho, mochila aparece no ombro e a boca da mutação fica na boca do boneco.",
  },
  {
    icon: "🎩",
    date: "2026-12-26",
    title: "Desenho de verdade: sprites e animação nova!",
    body: "Reformulação visual completa: personagem, bichos, chefões e mapa agora são desenho cartoon de verdade, com animação de andar, atacar, apanhar e morrer — e chefão mudando de fase aos 50% e em fúria aos 25%. Habilidades e passivas ganharam ícone desenhado e animado. Skin de corpo saiu: skin agora é só acessório (cabeça, rosto e costas), e quem tinha skin antiga recebeu moedas da loja e Fragmentos de volta, sem perder nada. Quatro acessórios novos na loja e na lojinha de Fragmentos!",
  },
  {
    icon: "👹",
    date: "2026-12-26",
    title: "Personagens de verdade e visual novo!",
    body: "As cepas viraram personagens com nome, cara e corpo: Gronk, Brutus, Vex, Murk, Noctis e a rara Astra. Bichos e chefões redesenhados no cartoon — Macrófago Mafioso, Leviatã Pirata, Matriarca Rainha dos Esporos e Devorador Rei do Caos. Agora dá pra vestir cabeça, rosto e costas ao mesmo tempo, com prévia real na loja, e a tela inicial ganhou arte nova combinando com o tema.",
  },
  {
    icon: "🎨",
    date: "2026-12-26",
    title: "Identidade cartoon nova!",
    body: "O jogo inteiro ganhou cara própria: fonte de jogo, caixinhas com contorno preto e sombra dura, HUD padrão em todos os menus, tela inicial de mobile e versão web caprichada. Dentro da partida, traço cartoon limpo, menos bolha e menos gosma — e cada bicho e chefão agora tem nome próprio e um acessório característico pra reconhecer de longe!",
  },
  {
    icon: "🏅",
    date: "2026-12-26",
    title: "Perfil, conquistas e medalhas!",
    body: "Nova aba Perfil com suas conquistas pessoais: horda máxima, poder que mais deu dano na vida, horda em cada dificuldade e 28 medalhas pra colecionar. E no ranking, toque numa pessoa pra ver o perfil dela!",
  },
  {
    icon: "📣",
    date: "2026-12-26",
    title: "Pacote da comunidade chegou!",
    body: "Compartilhe a imagem da sua build no fim da run, mande emotes e ping pros parceiros no coop, encare o desafio semanal valendo Fragmentos e acompanhe as novidades por aqui.",
  },
  {
    icon: "🌐",
    date: "2026-12-26",
    title: "Português e inglês",
    body: "O jogo inteiro agora fala português e inglês: troque no seletor 🇧🇷 PT / 🇺🇸 EN da tela inicial, das opções ou do pause. Dá pra jogar junto com quem usa o outro idioma.",
  },
  {
    icon: "🏆",
    date: "2026-12-26",
    title: "Ranking separado por dificuldade",
    body: "Cada dificuldade tem sua própria lista no ranking: run longa no Normal não rouba mais o topo do Pesadelo. O desafio do dia e o da semana têm lista própria.",
  },
  {
    icon: "🔮",
    date: "2026-12-26",
    title: "Moedas separadas e Fragmento Primordial",
    body: "Moeda da run só vale dentro da partida; moeda da loja cai a cada horda vencida. Missões do dia pagam Fragmento Primordial, com lojinha exclusiva: acessório da semana, personagem rara, título de ranking e mais.",
  },
  {
    icon: "🧬",
    date: "2026-12-26",
    title: "Evolução lado a lado",
    body: "Ao subir de nível, as opções ficam uma do lado da outra só com imagem e nome: toque numa pra ver a descrição e confirme no botão verde. Nada de evoluir sem querer.",
  },
  {
    icon: "☣️",
    date: "2026-12-26",
    title: "Menus de laboratório de contenção",
    body: "Os menus internos ganharam clima biohazard/militar: painéis angulares, listras de perigo e câmara de contenção pra provar acessório antes de comprar.",
  },
];

// ---------- Desafio semanal ----------
// Uma run especial por semana (segunda a domingo): mesma seed pra todo
// mundo, dois mutadores malucos combinados e recompensa em Fragmento
// Primordial por metas de horda. A semana é identificada pela segunda-
// feira dela (AAAA-MM-DD); virar a semana troca regra, seed e ranking
// sozinho, sem apagar recompensa já ganha.
export function weekKeyOf(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dow = (d.getDay() + 6) % 7; // 0 = segunda
  d.setDate(d.getDate() - dow);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

const WEEKLY_COMBOS: [string, string][] = [
  ["vidro", "divisao-geral"],
  ["chefao-duplo", "vidro"],
  ["sem-loja", "divisao-geral"],
  ["chefao-duplo", "divisao-geral"],
  ["sem-loja", "vidro"],
  ["chefao-duplo", "sem-loja"],
];

export function weeklyModifiers(weekKey: string): string[] {
  const combo = WEEKLY_COMBOS[seedForDay(`semana-${weekKey}`) % WEEKLY_COMBOS.length];
  const ids = (combo ?? ["vidro", "divisao-geral"]).filter((id) =>
    MODIFIERS.some((m) => m.id === id),
  );
  return ids.length > 0 ? ids : ["vidro"];
}

// Metas da semana (o servidor paga igualzinho, uma vez por meta/semana):
// horda 10 → 15 🔮, horda 15 → +10 🔮, fechar a run → +15 🔮.
export const WEEKLY_TIERS = [
  { wave: 10, fragments: 15, victory: false },
  { wave: 15, fragments: 10, victory: false },
  { wave: 20, fragments: 15, victory: true },
] as const;
export const WEEKLY_TOTAL_FRAGMENTS = WEEKLY_TIERS.reduce(
  (acc, t) => acc + t.fragments,
  0,
);

// ---------- Compartilhar build (imagem do fim da run) ----------
// Gera um PNG bonitinho (1080×1350, formato de post) com a ameba real
// do jogador — personagem, acessórios e mutações desenhados igual ao jogo —
// nome, horda, dificuldade e poderes principais. Tudo no cliente:
// compartilhar nativo do celular quando der, senão baixa o arquivo.
export interface BuildCardPower {
  icon: string;
  name: string;
  level: number;
  color: string;
}

export interface BuildCardOpts {
  gameTitle: string;
  playerName: string;
  headline: string; // ex.: "Caiu na horda 14" / "Fechou as 20 hordas!"
  difficultyName: string;
  difficultyColor: string;
  strainLabel: string;
  muts: Record<string, number>;
  skin: number;
  accessory: string | null;
  stats: { label: string; value: string }[];
  powers: BuildCardPower[];
  powersTitle: string;
  levelShort: string; // "Nv" / "Lv"
  footer: string;
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export async function renderBuildCard(opts: BuildCardOpts): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas indisponível");

  // Fundo: fundo do mar microscópico + placa de Petri.
  const bg = ctx.createRadialGradient(W / 2, H * 0.42, 80, W / 2, H * 0.5, H * 0.78);
  bg.addColorStop(0, "#0a3d5c");
  bg.addColorStop(0.55, "#06263d");
  bg.addColorStop(1, "#020d1a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const agar = ctx.createRadialGradient(W / 2 - 160, 470, 60, W / 2, 560, 470);
  agar.addColorStop(0, "rgba(46,230,168,0.30)");
  agar.addColorStop(0.7, "rgba(24,140,160,0.20)");
  agar.addColorStop(1, "rgba(10,60,90,0.05)");
  ctx.fillStyle = agar;
  ctx.beginPath();
  ctx.arc(W / 2, 560, 462, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(140,240,255,0.35)";
  ctx.lineWidth = 5;
  ctx.stroke();

  // Bolhinhas determinísticas (mesma arte em toda imagem).
  let seed = 1234567;
  const rand = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 70; i++) {
    const bx = rand() * W;
    const by = rand() * H;
    const br = 3 + rand() * 17;
    ctx.fillStyle = `rgba(160,230,255,${0.05 + rand() * 0.13})`;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(200,245,255,0.18)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Listras de perigo do laboratório (topo e rodapé).
  const stripes = (y: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, W, 26);
    ctx.clip();
    for (let x = -40; x < W + 40; x += 56) {
      ctx.fillStyle = "#f5c518";
      ctx.beginPath();
      ctx.moveTo(x, y + 26);
      ctx.lineTo(x + 28, y);
      ctx.lineTo(x + 56, y);
      ctx.lineTo(x + 28, y + 26);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#0a0a0a";
      ctx.beginPath();
      ctx.moveTo(x + 28, y + 26);
      ctx.lineTo(x + 56, y);
      ctx.lineTo(x + 84, y);
      ctx.lineTo(x + 56, y + 26);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };
  stripes(0);
  stripes(H - 26);

  ctx.textAlign = "center";

  // Título do jogo + nome do jogador.
  ctx.font = '900 italic 64px "Ameba Display", sans-serif';
  ctx.fillStyle = "#e6fff5";
  ctx.shadowColor = "rgba(56,200,255,0.65)";
  ctx.shadowBlur = 26;
  ctx.fillText(fitText(ctx, opts.gameTitle.toUpperCase(), W - 120), W / 2, 118);
  ctx.shadowBlur = 0;

  ctx.font = '900 76px "Ameba Display", sans-serif';
  ctx.fillStyle = "#ffffff";
  ctx.fillText(fitText(ctx, opts.playerName, W - 140), W / 2, 208);

  ctx.font = '800 40px "Ameba Display", sans-serif';
  ctx.fillStyle = "#a8ffd9";
  ctx.fillText(fitText(ctx, opts.headline, W - 140), W / 2, 266);

  // Dificuldade + cepa em plaquinhas.
  const chip = (text: string, cx: number, color: string) => {
    ctx.font = '900 34px "Ameba Display", sans-serif';
    const w = Math.min(470, ctx.measureText(text).width + 56);
    roundRectPath(ctx, cx - w / 2, 292, w, 58, 29);
    ctx.fillStyle = "rgba(2,20,26,0.72)";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(fitText(ctx, text, w - 40), cx, 332);
  };
  chip(opts.difficultyName, W / 2 - 248, opts.difficultyColor);
  chip(opts.strainLabel, W / 2 + 248, "#c792ff");

  // A ameba evoluída, desenhada igualzinho ao jogo.
  drawAmeba(ctx, W / 2, 585, 185, -0.35, opts.muts, opts.skin, 1.4, {
    accessory: opts.accessory,
  });

  // Estatísticas da run.
  const stats = opts.stats.slice(0, 5);
  const tileW = (W - 120 - (stats.length - 1) * 16) / Math.max(1, stats.length);
  stats.forEach((st, i) => {
    const x = 60 + i * (tileW + 16);
    roundRectPath(ctx, x, 845, tileW, 118, 24);
    ctx.fillStyle = "rgba(2,20,26,0.66)";
    ctx.fill();
    ctx.strokeStyle = "rgba(120,230,200,0.35)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.font = '900 44px "Ameba Display", sans-serif';
    ctx.fillStyle = "#2ee6a8";
    ctx.fillText(fitText(ctx, st.value, tileW - 18), x + tileW / 2, 902);
    ctx.font = '800 27px "Ameba Display", sans-serif';
    ctx.fillStyle = "rgba(230,255,245,0.72)";
    ctx.fillText(fitText(ctx, st.label, tileW - 14), x + tileW / 2, 942);
  });

  // Poderes principais.
  ctx.font = '900 38px "Ameba Display", sans-serif';
  ctx.fillStyle = "#ffc24d";
  ctx.fillText(opts.powersTitle, W / 2, 1032);

  const powers = opts.powers.slice(0, 6);
  if (powers.length === 0) {
    ctx.font = '800 34px "Ameba Display", sans-serif';
    ctx.fillStyle = "rgba(230,255,245,0.75)";
    ctx.fillText("🫧", W / 2, 1105);
  } else {
    const cols = powers.length <= 3 ? powers.length : 3;
    const cellW = (W - 120 - (cols - 1) * 16) / cols;
    powers.forEach((pw, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = 60 + col * (cellW + 16);
      const y = 1058 + row * 104;
      roundRectPath(ctx, x, y, cellW, 90, 22);
      ctx.fillStyle = "rgba(2,20,26,0.66)";
      ctx.fill();
      ctx.strokeStyle = pw.color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.font = "40px system-ui, sans-serif";
      ctx.fillText(pw.icon, x + 46, y + 60);
      ctx.textAlign = "left";
      ctx.font = '900 31px "Ameba Display", sans-serif';
      ctx.fillStyle = pw.color;
      ctx.fillText(fitText(ctx, pw.name, cellW - 118), x + 88, y + 42);
      ctx.font = '800 26px "Ameba Display", sans-serif';
      ctx.fillStyle = "rgba(230,255,245,0.75)";
      ctx.fillText(`${opts.levelShort} ${pw.level}`, x + 88, y + 74);
      ctx.textAlign = "center";
    });
  }

  ctx.font = '800 32px "Ameba Display", sans-serif';
  ctx.fillStyle = "rgba(168,226,255,0.92)";
  ctx.fillText(fitText(ctx, opts.footer, W - 120), W / 2, H - 62);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("não consegui gerar a imagem"));
    }, "image/png");
  });
}

// Compartilha a imagem pelo menu nativo do celular quando der; se não
// der (desktop, navegador sem suporte), baixa o PNG. Devolve o que
// aconteceu pra tela avisar o jogador.
export async function shareBuildCard(
  opts: BuildCardOpts,
  shareTitle: string,
  shareText: string,
): Promise<"shared" | "downloaded" | "cancelled"> {
  const blob = await renderBuildCard(opts);
  const file = new File([blob], "minha-ameba.png", { type: "image/png" });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files: File[]; title: string; text: string }) => Promise<void>;
  };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: shareTitle, text: shareText });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      // Cai pro download abaixo.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "minha-ameba.png";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
