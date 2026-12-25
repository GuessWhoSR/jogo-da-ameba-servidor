# Jogo da Ameba — versão standalone (Render)

O jogo completo num serviço Node só, pronto pra hospedar no Render:
cliente (HTML/JS/CSS), ações do jogo (progresso por código fixo,
ranking, lista de salas públicas, Modo Aberto) e o relay rápido do
coop (WebSocket na mesma origem, salas por código de 5 caracteres,
até 4 jogadores, snapshots a ~20/s e inputs a ~30/s, ping visível).

## Por que esta versão existe

O link público do Muse recusa sincronizar quando o jogo contém
conexão externa — foi o que bloqueou a v22. Então a versão que usa o
servidor rápido mora fora da plataforma: aqui. O jogo no Muse
continua existindo e sincronizável, sem conexão externa; esta pasta é
a cópia que roda no Render, na Virgínia, perto dos jogadores.

## Como funciona por dentro

- `client/src/` — o jogo (copiado do Space por
  `scripts/sincronizar-do-space.mjs`, com poucos ajustes: sem SDK da
  plataforma, identidade e cópia do progresso salvas no navegador,
  relay WebSocket real em `relay.ts`, ações via `POST /actions`).
- `server/src/actions.ts` + `schema.ts` — as mesmas ações do Space,
  sem alteração de regra: progresso, talentos, loja, ranking, salas,
  lista pública e Modo Aberto (placa de até 30) funcionam igual.
- `server/src/db.ts` — banco em memória com persistência em
  `data/db.json` (progresso + ranking). Salas e placa pública vivem
  só na memória: se o servidor reiniciar, as salas fecham (os
  jogadores criam outra) e a placa recomeça.
- `server/server.mjs` — HTTP (jogo + `/actions` + `/health`) e o
  relay WebSocket em `/ws`, reaproveitando o protocolo já testado do
  servidor relay original.
- `build.mjs` — esbuild (cliente e servidor) + Tailwind v4.

## Rodar local

Requer Node.js 20 ou mais novo.

```bash
cd jogo-da-ameba-render
npm install
npm run build
npm start          # http://localhost:10000
npm test           # teste de integração (sobe o serviço e joga coop simulado)
```

## Deploy no Render

1. Subir esta pasta num repositório GitHub.
2. No Render: **New + → Blueprint**, selecionar o repositório. O
   `render.yaml` já configura: web service Node, plano **free**,
   região **Virginia**, build `npm install --include=dev && npm run
   build`, start `npm start`, health check em `/health`.
   (Alternativa sem Blueprint: **New + → Web Service** com os mesmos
   valores.)
3. Aguardar o deploy e abrir a URL, algo como
   `https://jogo-da-ameba.onrender.com`. Esse é o endereço pra passar
   pros amigos.
4. Conferir `https://<nome>.onrender.com/health` →
   `{"ok":true,...}`.

O servidor relay antigo (`jogo-da-ameba-servidor`) não é mais
necessário depois que este estiver no ar — o relay mora aqui dentro.
Ele pode ser desligado no painel do Render quando quiser.

## Atualizar o jogo

Quando o jogo mudar no Muse:

```bash
node scripts/sincronizar-do-space.mjs   # copia o jogo novo + ajustes
npm run build && npm test               # confere local
git add -A && git commit -m "atualiza o jogo" && git push
```

O Render faz deploy sozinho a partir do GitHub. Se o script de
sincronização parar com erro, é porque algum trecho do jogo mudou de
jeito que o ajuste não reconhece — ele avisa qual, em vez de gerar
versão quebrada em silêncio.

## Limitações honestas do plano free

- **Hibernação:** após ~15 min sem visitas, o serviço dorme; a
  primeira abertura depois disso leva ~1 minuto. Abrir o endereço
  antes de jogar acorda ele.
- **Disco efêmero:** redeploy ou reinício pode apagar `data/db.json`.
  O progresso de cada jogador tem uma **cópia no navegador dele** e o
  jogo restaura sozinho se o servidor voltar zerado; a conta (código
  fixo) também fica lembrada no aparelho. O que pode resetar de
  verdade num redeploy é o **ranking geral** (recordes de todo mundo)
  e progresso de quem trocar de navegador sem anotar o código. Pra
  persistência garantida, o próximo passo é um banco externo ou o
  plano pago com disco — quando o jogo crescer.
- **Ping:** Virgínia é a região do Render mais perto do Brasil;
  espere ~110–125 ms. Bem melhor que o polling antigo, mas não é
  zero lag. Um servidor no Brasil continua sendo o objetivo de longo
  prazo.
