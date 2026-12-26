// Sincroniza o código do jogo a partir do projeto do Space
// (../ts-spaces/jogo-da-ameba) para esta versão standalone do Render.
//
// O que ele faz:
//   1. copia cliente (App, game, render, arena, compêndio, talentos,
//      previews, rarity, theme.css) e servidor (actions.ts, schema.ts)
//      exatamente como estão no Space;
//   2. aplica os poucos ajustes que só a versão externa precisa
//      (sem SDK da plataforma, identidade/progresso salvos no navegador,
//      textos da aba Progresso);
//   3. confere cada ajuste: se algum trecho esperado não for encontrado
//      (porque o jogo mudou), ele para com erro em vez de gerar uma
//      versão quebrada em silêncio.
//
// Os arquivos próprios do standalone (client/src/api.ts, relay.ts,
// nameFilter.ts, main.tsx, server/* incluindo match.ts, build.mjs)
// NÃO são tocados aqui. Mesmo assim, App.tsx é copiado por cima — e é
// nele que mora a metade cliente do coop autoritativo (ver o aviso
// acima).
//
// Uso: node scripts/sincronizar-do-space.mjs [caminho-do-space]

// ⚠️ AVISO (servidor autoritativo + contas): esta versão diverge do
// Space no coop inteiro — aqui a partida é simulada no servidor
// (server/src/match.ts) e todos os clientes só mandam input e
// renderizam snapshot; no Space quem cria a sala simula no celular.
// E diverge nas contas: usuário/senha com Postgres externo (Neon)
// mora em server/src/auth.ts + db.ts, com ajustes em actions.ts
// (ctx.accountKey), schema.ts (accounts/sessions), App.tsx e api.ts
// (tela da conta) — o Space não pode ter conexão externa, então lá
// não há login por senha. Sincronizar do jeito antigo REVERTERIA o
// coop autoritativo E as contas. Por isso este script para aqui e só
// continua com --force, pra ninguém apagar a arquitetura nova sem
// querer. Antes de sincronizar de verdade, atualize este script pra
// reaplicar as mudanças do coop autoritativo e das contas por cima
// do código novo do Space.
if (!process.argv.includes("--force")) {
  console.error(
    "Parando: sincronizar agora reverteria o coop autoritativo " +
      "(servidor simulando a partida) e as contas com usuário/senha " +
      "pro modelo antigo do Space. Veja o aviso no topo deste " +
      "script e no README. Se for isso mesmo que você quer, rode com --force.",
  );
  process.exit(1);
}

import { copyFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const space = resolve(process.argv[2] ?? join(root, "..", "ts-spaces", "jogo-da-ameba"));

const clientFiles = [
  "App.tsx", "Compendium.tsx", "Talents.tsx", "arena.ts", "game.ts",
  "previews.tsx", "rarity.tsx", "render.ts", "theme.css", "globals.d.ts",
];
mkdirSync(join(root, "client", "src"), { recursive: true });
mkdirSync(join(root, "server", "src"), { recursive: true });
for (const f of clientFiles) {
  copyFileSync(join(space, "client", "src", f), join(root, "client", "src", f));
}
// Artes da tela inicial (fundo do mar microscópico, retrato e paisagem).
mkdirSync(join(root, "client", "src", "assets"), { recursive: true });
for (const f of ["menu-bg-tall.webp", "menu-bg-wide.webp"]) {
  copyFileSync(
    join(space, "client", "src", "assets", f),
    join(root, "client", "src", "assets", f),
  );
}
for (const f of ["actions.ts", "schema.ts"]) {
  copyFileSync(join(space, "server", "src", f), join(root, "server", "src", f));
}
console.log(`Copiado de ${space}`);

function patch(file, replacements) {
  const path = join(root, file);
  let text = readFileSync(path, "utf8");
  for (const [name, from, to] of replacements) {
    const count = typeof from === "string"
      ? text.split(from).length - 1
      : (text.match(from) ?? []).length;
    if (count !== 1) {
      throw new Error(
        `Ajuste "${name}" em ${file}: esperava 1 ocorrência, achei ${count}. ` +
        `O jogo do Space mudou — atualize scripts/sincronizar-do-space.mjs.`,
      );
    }
    text = typeof from === "string" ? text.replace(from, to) : text.replace(from, to);
    console.log(`  ok: ${name}`);
  }
  writeFileSync(path, text);
}

patch("client/src/App.tsx", [
  [
    "imports sem SDK da plataforma",
    `import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
`,
    "",
  ],
  [
    "FIELDS e SafeAreaTopScrim locais",
    "const FIELDS = actionFields<typeof Actions>();",
    `// Versão standalone (Render): limites dos campos iguais aos esquemas do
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
}`,
  ],
  [
    "identidade salva no navegador",
    `function getClientId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    Math.random().toString(36).slice(2) + Date.now().toString(36)
  );
}`,
    `// Versão standalone (Render): fora da plataforma pode salvar no
// navegador, então a identidade da sessão e a conta (código fixo) ficam
// guardadas aqui — fechar e reabrir a página volta pra mesma conta, e o
// progresso também tem uma cópia local (ver api.ts) caso o servidor
// reinicie e perca o arquivo de dados.
const ACCOUNT_KEY = "ameba-conta";
const SESSION_KEY = "ameba-sessao";
function getClientId(): string {
  try {
    const account = window.localStorage.getItem(ACCOUNT_KEY);
    if (account) return \`acct:\${account}\`;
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
}`,
  ],
  [
    "lembrar a conta ao entrar",
    `  const switchAccount = useCallback((accountCode: string) => {
    prefsHydratedRef.current = false;`,
    `  const switchAccount = useCallback((accountCode: string) => {
    try {
      window.localStorage.setItem(ACCOUNT_KEY, accountCode);
    } catch {
      /* navegador sem armazenamento: segue só nesta sessão */
    }
    prefsHydratedRef.current = false;`,
  ],
  [
    "esquecer a conta ao sair",
    `                      prefsHydratedRef.current = false;
                      prefsDirtyRef.current.clear();
                      setClientId(getClientId());`,
    `                      prefsHydratedRef.current = false;
                      prefsDirtyRef.current.clear();
                      try {
                        window.localStorage.removeItem(ACCOUNT_KEY);
                      } catch {
                        /* sem armazenamento: nada a esquecer */
                      }
                      setClientId(getClientId());`,
  ],
  [
    "texto do login",
    "Se seu progresso está em outro lugar (Muse ou navegador), sincroniza com o código comprido aqui embaixo pra trazer ele pra cá.",
    "Se seu progresso está em outro lugar (no Muse ou em outro endereço do jogo), sincroniza com o código comprido aqui embaixo pra trazer ele pra cá.",
  ],
  [
    "texto da aba Progresso",
    /Sendo bem direto: o jogo aqui no <strong>Muse<\/strong> e o\{" "\}\s*<strong>link do navegador<\/strong> guardam o progresso em\s*lugares separados, e a plataforma não deixa os dois\s*compartilharem o mesmo banco — então o progresso não se\s*sincroniza sozinho entre eles\./,
    `Sendo bem direto: esta versão do jogo guarda seu progresso
              no <strong>servidor</strong> e também deixa uma{" "}
              <strong>cópia neste navegador</strong> — se o servidor
              reiniciar e perder os dados, o jogo restaura seu progresso
              sozinho a partir dessa cópia. Já o jogo no{" "}
              <strong>Muse</strong> guarda o progresso em outro lugar,
              então entre lá e aqui ele não se sincroniza sozinho.`,
  ],
]);

patch("client/src/theme.css", [
  [
    "fontes do Tailwind",
    '@import "tailwindcss-safe-area";',
    '@import "tailwindcss-safe-area";\n@source "./";',
  ],
]);

console.log("Standalone sincronizado. Agora: npm install && npm run build && npm start");
