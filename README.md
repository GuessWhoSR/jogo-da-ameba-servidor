# Jogo da Ameba — versão standalone (Render)

O jogo completo num serviço Node só, pronto pra hospedar no Render:
cliente (HTML/JS/CSS), ações do jogo (progresso por código fixo,
ranking, lista de salas públicas, Modo Aberto) e o **servidor
autoritativo do coop** (WebSocket na mesma origem, salas por código
de 5 caracteres, até 4 jogadores, snapshots a 20/s e inputs a 30/s,
ping visível pra todo mundo).

## Servidor autoritativo (ninguém hospeda no celular)

A partida coop é simulada **no servidor** (`server/src/match.ts`),
rodando o mesmo motor do jogo (`client/src/game.ts`, puro) em tick
fixo de 30/s por sala. Quem cria a sala é só o jogador 1 (líder do
lobby, aperta "começar"): nenhum celular simula nada, todos os
clientes só mandam input (joystick, impulso, habilidades, escolhas de
level-up, compras da lojinha, pronto) e renderizam os snapshots que o
servidor manda pra todo mundo ao mesmo tempo — **o ping é o mesmo pra
quem criou e pra quem entrou**. Se o criador sair ou cair, a partida
continua pros outros (a liderança do lobby passa pra quem ficou, a
ameba de quem caiu fica caída e intocável, e a vaga fica guardada pra
reconexão por 90s). Entrada no meio da partida funciona se houver
vaga (nasce uma ameba nova). Level-up e lojinha são individuais,
sincronizados pelo servidor; a próxima horda começa quando todos os
conectados estão prontos. Recompensas (moedas, essência, recorde,
vitória/desbloqueios) são creditadas pelo servidor, uma vez por
jogador por partida — no fim, na saída ou quando a reconexão expira.
Solo continua rodando local no cliente. O **Modo Aberto** ainda é
simulado no aparelho de quem entra primeiro na placa (pode ter um
atrasinho) — migrar ele pro servidor autoritativo é o próximo passo,
não foi feito nesta versão.

Filtro de nome (regra do dono): nome que junta "Julio" (com variações
de acento, espaço, pontuação, números e letras repetidas) com algo
ofensivo é rejeitado no cliente e no servidor — vale pra nome do
jogador, nome da sala e ranking. "Julio" sozinho e palavrão sozinho
são liberados (`client/src/nameFilter.ts`, importado também pelo
servidor).

## Por que esta versão existe

O link público do Muse recusa sincronizar quando o jogo contém
conexão externa — foi o que bloqueou a v22. Então a versão que usa o
servidor rápido mora fora da plataforma: aqui. O jogo no Muse
continua existindo e sincronizável, sem conexão externa; esta pasta é
a cópia que roda no Render, na Virgínia, perto dos jogadores.

## Como funciona por dentro

- `client/src/` — o jogo (base copiada do Space, com os ajustes da
  versão externa: sem SDK da plataforma, identidade e cópia do
  progresso salvas no navegador, cliente do servidor autoritativo em
  `relay.ts`, filtro de nome em `nameFilter.ts`, ações via
  `POST /actions`). O `App.tsx` daqui já diverge do Space no coop
  (todos renderizam snapshot do servidor) — ver o aviso no script de
  sincronização.
- `server/src/match.ts` — o servidor autoritativo do coop: salas,
  tick de simulação com o motor de `client/src/game.ts`, snapshots,
  reconexão, entrada no meio, recompensas creditadas no servidor e
  espelho da sala no banco pra lista pública continuar certa.
- `server/src/actions.ts` + `schema.ts` — as mesmas ações do Space,
  sem alteração de regra: progresso, talentos, loja, ranking, salas,
  lista pública e Modo Aberto (placa de até 30) funcionam igual.
- `server/src/db.ts` — banco em memória com persistência em
  `data/db.json` (progresso + ranking). Salas e placa pública vivem
  só na memória: se o servidor reiniciar, as salas fecham (os
  jogadores criam outra) e a placa recomeça.
- `server/server.mjs` — HTTP (jogo + `/actions` + `/health`) e o
  WebSocket do coop em `/ws`, roteando pro `match.ts`.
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
necessário: o coop inteiro (simulação inclusive) mora aqui dentro.
Ele pode ser desligado no painel do Render quando quiser.

## Atualizar o jogo

⚠️ **Atenção:** desde o servidor autoritativo, o `App.tsx` desta
versão diverge do Space no coop inteiro (lá quem cria simula no
celular; aqui o servidor simula). Rodar
`scripts/sincronizar-do-space.mjs` do jeito antigo **reverteria** o
coop autoritativo. Por isso o script agora para com um aviso e só
roda com `--force`, pra ninguém apagar a arquitetura nova sem querer.
Antes da próxima sincronização de verdade, o script precisa ser
atualizado pra reaplicar as mudanças do coop autoritativo por cima do
código novo do Space (ou o coop autoritativo precisa ser portado pro
Space primeiro). Os arquivos próprios do standalone (`relay.ts`,
`nameFilter.ts`, `server/src/match.ts`, `server/*`, `build.mjs`) não
são tocados pelo script.

```bash
npm run build && npm test               # confere local
git add -A && git commit -m "atualiza o jogo" && git push
```

O Render faz deploy sozinho a partir do GitHub.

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
  espere ~110–125 ms — agora **igual pra todo mundo**, inclusive pra
  quem criou a sala, porque a partida roda no servidor e não no
  celular de ninguém. Não é zero lag (a viagem até a Virgínia
  continua existindo, uma vez só, igual pros dois lados, com predição
  local da própria ameba por cima). Um servidor no Brasil continua
  sendo o objetivo de longo prazo pra derrubar esse ping pra ~5–15 ms.
- **Modo Aberto:** ainda simulado no aparelho de quem entra primeiro
  na placa; pode ter atrasinho pra quem entra depois. As salas do
  coop já são autoritativas no servidor.
