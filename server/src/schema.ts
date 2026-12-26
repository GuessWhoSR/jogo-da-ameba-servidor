import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// A co-op room: the host simulates the game and publishes snapshots here;
// the guest publishes its input. Both poll through actions.
export const rooms = sqliteTable("rooms", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  hostKey: text("host_key").notNull(),
  guestKey: text("guest_key"),
  hostName: text("host_name").notNull(),
  guestName: text("guest_name"),
  difficulty: integer("difficulty").notNull().default(0),
  guestSkin: integer("guest_skin").notNull().default(1),
  guestAccessory: text("guest_accessory"),
  guestUnlocks: text("guest_unlocks"),
  guestAvoid: text("guest_avoid"),
  guestTalents: text("guest_talents"),
  hostSkin: integer("host_skin").notNull().default(0),
  hostAccessory: text("host_accessory"),
  hostTalents: text("host_talents"),
  // Public servers show up in the multiplayer server list while the
  // host waits in the lobby; private rooms only take the join code.
  isPublic: integer("is_public").notNull().default(0),
  serverName: text("server_name"),
  // Slots 2 and 3: rooms hold up to four players (host + three guests).
  guest2Key: text("guest2_key"),
  guest2Name: text("guest2_name"),
  guest2Skin: integer("guest2_skin").notNull().default(2),
  guest2Accessory: text("guest2_accessory"),
  guest2Unlocks: text("guest2_unlocks"),
  guest2Avoid: text("guest2_avoid"),
  guest2Talents: text("guest2_talents"),
  guest2Input: text("guest2_input"),
  guest3Key: text("guest3_key"),
  guest3Name: text("guest3_name"),
  guest3Skin: integer("guest3_skin").notNull().default(3),
  guest3Accessory: text("guest3_accessory"),
  guest3Unlocks: text("guest3_unlocks"),
  guest3Avoid: text("guest3_avoid"),
  guest3Talents: text("guest3_talents"),
  guest3Input: text("guest3_input"),
  status: text("status", { enum: ["waiting", "playing", "finished"] })
    .notNull()
    .default("waiting"),
  snapshot: text("snapshot"),
  guestInput: text("guest_input"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Finished runs, for the best-runs list on the menu.
export const records = sqliteTable("records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playerKey: text("player_key").notNull(),
  name: text("name").notNull(),
  mode: text("mode", { enum: ["solo", "coop"] }).notNull(),
  seconds: integer("seconds").notNull(),
  kills: integer("kills").notNull(),
  level: integer("level").notNull(),
  bosses: integer("bosses").notNull().default(0),
  difficulty: integer("difficulty").notNull().default(0),
  victory: integer("victory").notNull().default(0),
  // Highest wave reached (21+ means endless mode).
  wave: integer("wave").notNull().default(0),
  // Desafio diário: dia (AAAA-MM-DD) da run, pra ranking do dia.
  daily: text("daily"),
  // Desafio semanal: segunda-feira da semana (AAAA-MM-DD), pra ranking
  // da semana e pras metas de Fragmento da semana.
  weekly: text("weekly"),
  // Título de vaidade da lojinha de Fragmentos, congelado no recorde.
  title: text("title"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Meta-progression per player: difficulties cleared unlock the next
// difficulty, skins and locked powers. Coins earned in runs buy cosmetic
// accessories in the shop; owned/equipped live here too.
export const progress = sqliteTable("progress", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playerKey: text("player_key").notNull().unique(),
  cleared: integer("cleared").notNull().default(0),
  victories: integer("victories").notNull().default(0),
  bossesTotal: integer("bosses_total").notNull().default(0),
  runs: integer("runs").notNull().default(0),
  // 💰 Moedas da loja (permanentes): ganhas por horda vencida, só
  // compram acessório. Saldo antigo continua valendo 1 pra 1 aqui;
  // moeda da run (🪙) não mora no banco, só na partida.
  coins: integer("coins").notNull().default(0),
  // 🔮 Fragmento Primordial: moeda das missões diárias + lojinha
  // exclusiva. fragment_items: JSON com permanentes comprados (skins
  // exclusivas, cepa primordial, título); cargas e boost à parte.
  fragments: integer("fragments").notNull().default(0),
  fragmentItems: text("fragment_items").notNull().default("[]"),
  fragmentPassiveCharges: integer("fragment_passive_charges").notNull().default(0),
  fragmentRerollCharges: integer("fragment_reroll_charges").notNull().default(0),
  essenceBoostRuns: integer("essence_boost_runs").notNull().default(0),
  equippedTitle: text("equipped_title"),
  // Conversão das skins de corpo removidas: JSON {coins, fragments,
  // skins} do que foi convertido em moedas/Fragmentos, uma única vez.
  // Null = ainda não converteu (ou conta nova, sem nada a converter).
  skinConversion: text("skin_conversion"),
  // Essência Primordial: o XP permanente que compra talentos na árvore.
  essence: integer("essence").notNull().default(0),
  // Árvore de talentos: JSON { talentoId: nível }.
  talents: text("talents").notNull().default("{}"),
  ownedAccessories: text("owned_accessories").notNull().default("[]"),
  equippedAccessory: text("equipped_accessory"),
  // Portable player code: type it on another device (e.g. playing from a
  // shared link without signing in) to bring this progress along.
  code: text("code").unique(),
  // Player preferences live with the progress row in the space's own
  // database (no browser storage, so the public link can be published).
  displayName: text("display_name"),
  muted: integer("muted").notNull().default(0),
  preferredDifficulty: integer("preferred_difficulty").notNull().default(0),
  preferredSkin: integer("preferred_skin").notNull().default(0),
  // Powers picked in recent runs (JSON array); they rest in the next
  // ones so builds stop repeating.
  lastPicks: text("last_picks").notNull().default("[]"),
  // Mega atualização: opções de clareza/performance, cepa preferida,
  // combos descobertos (compêndio), missões do dia e run solo salva
  // pra retomar depois de fechar. Colunas novas entram sozinhas no
  // banco existente (db.ts faz ADD COLUMN IF NOT EXISTS).
  fxOpacity: integer("fx_opacity").notNull().default(85),
  damageNumbers: integer("damage_numbers").notNull().default(1),
  damageSize: integer("damage_size").notNull().default(100),
  reduceFlash: integer("reduce_flash").notNull().default(0),
  qualityMode: integer("quality_mode").notNull().default(0),
  preferredStrain: integer("preferred_strain").notNull().default(0),
  discovered: text("discovered").notNull().default("[]"),
  // Idioma do jogo ("pt"/"en"); null = nunca escolheu.
  language: text("language"),
  missionsDay: text("missions_day"),
  missionsDone: integer("missions_done").notNull().default(0),
  // Desafio semanal: semana atual (segunda-feira AAAA-MM-DD) e metas já
  // pagas nela (bitmask: horda 10, horda 15, vitória). Virar a semana
  // zera a máscara sem apagar Fragmento já ganho.
  weeklyKey: text("weekly_key"),
  weeklyClaimed: integer("weekly_claimed").notNull().default(0),
  // Perfil/conquistas: dano acumulado da vida inteira por poder
  // (JSON { poderId: dano }), somado ao fim de cada run solo/coop.
  lifetimeDamage: text("lifetime_damage").notNull().default("{}"),
  // Id público opaco do perfil (ranking -> perfil). Não autoriza nada:
  // a chave interna do jogador nunca sai do servidor.
  publicId: text("public_id").unique(),
  runSnapshot: text("run_snapshot"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Modo Aberto: one public plate for up to 30 real players. The first
// active player is the host and simulates; everyone else sends input and
// renders the host snapshot stored in arena_world.
export const arenaPlayers = sqliteTable("arena_players", {
  playerKey: text("player_key").primaryKey(),
  // Ephemeral public id shown to other arena players. The internal
  // playerKey (which authorizes progress/coins for guests) never leaves
  // the server.
  publicId: text("public_id"),
  name: text("name").notNull(),
  skin: integer("skin").notNull().default(0),
  accessory: text("accessory"),
  // Talentos permanentes (JSON), lidos do progresso ao entrar na placa.
  talents: text("talents").notNull().default("{}"),
  input: text("input"),
  joinedAt: integer("joined_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  lastSeen: integer("last_seen", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Contas com usuário + senha (só na versão standalone/Render): o
// progresso da conta mora na linha de `progress` com
// player_key = accounts.player_key ("account:<uuid>"), então logar em
// qualquer aparelho carrega o mesmo progresso, sem código. A senha
// nunca é guardada: só o hash scrypt (ver server/src/auth.ts).
// linked_code: código fixo AMEBA-XXXX-XXXX já vinculado a esta conta
// (uma vez só; o progresso dele foi juntado ao da conta).
export const accounts = sqliteTable("accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull(),
  usernameLower: text("username_lower").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  playerKey: text("player_key").notNull().unique(),
  linkedCode: text("linked_code").unique(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Sessões de login: o navegador guarda o token num cookie httpOnly e
// aqui fica só o SHA-256 dele, com validade de 30 dias. Sair apaga a
// linha; vazar o banco não vaza sessão utilizável.
export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  accountId: integer("account_id").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const arenaWorld = sqliteTable("arena_world", {
  id: integer("id").primaryKey(),
  hostKey: text("host_key"),
  snapshot: text("snapshot"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
