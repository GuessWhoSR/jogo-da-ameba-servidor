// Filtro de nome do dono do jogo.
//
// Regra única, do Julio: bloquear quando o nome juntar "Julio" (com
// variações de acento, espaço, pontuação, números e letras repetidas)
// com algo ofensivo no mesmo nome — tipo "Julio bicha" ou "Julio gay",
// que é zombaria com ele. Todo o resto é liberado: "Julio" sozinho
// pode, palavrão sozinho pode, nome normal pode.
//
// Vale pro nome do jogador, nome da sala/servidor público e ranking.
// O cliente usa pra avisar na hora; o servidor standalone importa este
// mesmo arquivo e valida de verdade (match.ts + server.mjs), então não
// dá pra burlar mexendo no cliente.

export const OFFENSIVE_NAME_MESSAGE = "Esse nome é ofensivo, escolhe outro aí.";

const JULIO_VARIANTS = ["julio", "juliu", "juliao", "julinho"];

// Ofensas que, juntas com "Julio" no mesmo nome, bloqueiam. Sozinhas
// não bloqueiam nada.
const OFFENSE_TOKENS = new Set([
  // zombaria homofóbica (o caso que motivou a regra)
  "gay", "gayzao", "bicha", "bichinha", "viado", "viadinho", "veado",
  "baitola", "boiola", "marica", "mariquinha", "traveco", "sapatao",
  "homossexual", "fresco", "frangote", "fag", "faggot",
  // palavrões e xingamentos comuns
  "puta", "puto", "putinha", "putaria", "fdp", "vtnc", "vsf", "pqp",
  "caralho", "porra", "merda", "bosta", "foda", "foder", "fodase",
  "buceta", "xoxota", "xana", "xereca", "piroca", "pica", "rola",
  "pau", "cu", "cuzao", "arrombado", "arrombada", "cacete",
  "corno", "corna", "chifrudo", "vagabundo", "vagabunda", "vadia",
  "safado", "safada", "tarado", "prostituta",
  "idiota", "imbecil", "otario", "babaca", "escroto", "burro",
  "trouxa", "retardado", "mongoloide", "aleijado", "fracassado",
  "perdedor", "covarde", "lixo", "nojento", "feio", "gordo",
  "macaco", "crioulo", "pedofilo", "estuprador", "nazista",
  "fuck", "shit", "bitch", "cunt", "dick", "pussy", "whore", "slut",
  "retard", "loser", "stupid", "idiot", "ugly", "fat",
]);

// Termos longos e inequívocos: pegam também grudados ("juliobicha",
// "bichajulio") sem depender de espaço.
const OFFENSE_SUBSTRINGS = [
  "bicha", "viado", "baitola", "boiola", "traveco", "sapatao",
  "homossexual", "caralho", "buceta", "piroca", "arrombado",
  "vagabundo", "vagabunda", "chifrudo", "retardado", "fracassado",
  "fodase", "cuzao", "faggot",
];

// Palavras inocentes que contêm um pedaço ofensivo: removidas antes da
// checagem pra não bloquear nome normal ("Julio Picanha" pode).
const INNOCENT = [
  "gaylord", "bichano", "picanha", "picante", "computador", "disputa",
  "deputado", "deputada", "reputacao",
];

const LEET: Record<string, string> = {
  "0": "o", "3": "e", "4": "a", "5": "s", "7": "t",
  "@": "a", "$": "s",
  // "1" é ambíguo: vale por "i" (b1cha) e por "l" (ju1io). A checagem
  // roda nas duas leituras.
};

function collapseRepeats(text: string): string {
  return text.replace(/(.)\1+/g, "$1");
}

function normalizeTokens(name: string, oneAs: "i" | "l"): string[] {
  const cleaned = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split("")
    .map((ch) => (ch === "1" ? oneAs : (LEET[ch] ?? ch)))
    .join("");
  return cleaned
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map(collapseRepeats);
}

/**
 * true só quando o nome junta "Julio" (ou variação) com algo ofensivo.
 * "Julio" sozinho, palavrão sozinho e nomes normais retornam false.
 */
export function isOffensiveName(name: unknown): boolean {
  if (typeof name !== "string" || !name.trim()) return false;
  return checkTokens(normalizeTokens(name, "i")) || checkTokens(normalizeTokens(name, "l"));
}

function checkTokens(tokens: string[]): boolean {
  if (tokens.length === 0) return false;
  let compact = collapseRepeats(tokens.join(""));
  for (const innocent of INNOCENT) {
    compact = compact.split(innocent).join("");
  }
  const hasJulio = JULIO_VARIANTS.some((v) => compact.includes(v));
  if (!hasJulio) return false;
  if (tokens.some((t) => OFFENSE_TOKENS.has(t))) return true;
  if (OFFENSE_SUBSTRINGS.some((t) => compact.includes(t))) return true;
  // Grudado sem espaço, inclusive termos curtos: "juliogay", "gayjulio".
  for (const variant of JULIO_VARIANTS) {
    for (const offense of OFFENSE_TOKENS) {
      if (
        compact.includes(variant + offense) ||
        compact.includes(offense + variant)
      ) {
        return true;
      }
    }
  }
  return false;
}
