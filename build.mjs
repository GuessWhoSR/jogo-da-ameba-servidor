// Build da versão standalone (roda no Render e local):
//   1. servidor: server/src/entry.ts -> dist/actions.mjs (esbuild,
//      trocando o SDK da plataforma e o drizzle pelos substitutos
//      locais em server/src/shims);
//   2. cliente: client/src/main.tsx -> public/app.js (esbuild, React);
//   3. estilos: client/src/theme.css -> public/app.css (Tailwind v4);
//   4. public/index.html a partir de client/index.html.

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(root, "dist"), { recursive: true });
mkdirSync(join(root, "public"), { recursive: true });

await build({
  entryPoints: [join(root, "server/src/entry.ts")],
  outfile: join(root, "dist/actions.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  // Driver do Postgres (Neon) fica externo: resolvido pelo
  // node_modules do servidor, sem inchar nem quebrar o bundle.
  external: ["pg"],
  alias: {
    "@hatch/space-sdk": join(root, "server/src/shims/space-sdk.ts"),
    "drizzle-orm/sqlite-core": join(root, "server/src/shims/sqlite-core.ts"),
    "drizzle-orm": join(root, "server/src/shims/drizzle-orm.ts"),
  },
});
console.log("servidor: dist/actions.mjs");

await build({
  entryPoints: [join(root, "client/src/main.tsx")],
  outfile: join(root, "public/app.js"),
  bundle: true,
  platform: "browser",
  format: "iife",
  target: ["es2020", "safari15"],
  jsx: "automatic",
  loader: { ".css": "empty", ".webp": "file", ".woff2": "file" },
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
console.log("cliente: public/app.js");

const tailwindBin = join(
  root,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tailwindcss.cmd" : "tailwindcss",
);
execFileSync(
  tailwindBin,
  [
    "-i", join(root, "client/src/theme.css"),
    "-o", join(root, "public/app.css"),
    "--minify",
  ],
  { stdio: "inherit", cwd: root },
);
console.log("estilos: public/app.css");

copyFileSync(join(root, "client/index.html"), join(root, "public/index.html"));
console.log("página: public/index.html");
console.log("Build pronto. Suba com: npm start");
