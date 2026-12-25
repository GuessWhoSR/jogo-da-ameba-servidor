# Jogo da Ameba — servidor relay

Servidor WebSocket enxuto para o modo cooperativo do Jogo da Ameba.

Hoje o anfitrião simula a partida no próprio celular e o convidado recebe o
estado por polling lento, o que causa lag para quem entra. Este servidor é a
primeira versão externa: um **relay rápido**. Anfitrião e convidados conectam
aqui, entram numa sala por código, e o servidor só repassa mensagens:

- convidado → anfitrião: inputs (joystick, impulso, habilidades);
- anfitrião → convidados: snapshots e eventos da partida.

Ele **não** simula o jogo, não tem banco de dados e não guarda progresso.
É só presença de salas + repasse com o mínimo de latência.

Hospedagem alvo: **Render, região Virginia (US East), plano free**.
Não há região no Brasil no Render; Virginia é a mais perto. Ping esperado do
Brasil: ~110–125 ms. Bem melhor que o esquema atual, mas não é zero lag.
No plano free o serviço hiberna após ~15 minutos sem tráfego e leva cerca de
1 minuto para acordar — abrir `https://<nome>.onrender.com/health` antes de
jogar acorda ele.

## Como rodar local

Requer Node.js 20 ou mais novo (LTS atual: 24).

```bash
cd jogo-da-ameba-servidor
npm install
npm start          # sobe na porta 10000 (ou $PORT)
npm test           # sobe o servidor numa porta de teste e roda os clientes simulados
```

Saúde: `GET http://localhost:10000/health` → `{"ok":true,"rooms":0,"uptime":...}`

## Protocolo

WebSocket com mensagens JSON pequenas. Toda mensagem tem o campo `t` (tipo).
Conexão aceita de qualquer origem (o cliente roda no link público e no app).
Sem autenticação nesta versão: quem tem o código da sala entra.

Ao conectar, o servidor manda:

```json
{"t":"hello","id":7,"serverTs":1735689600000}
```

### Criar sala (anfitrião)

Cliente → servidor (código opcional; sem código, o servidor gera um):

```json
{"t":"create","name":"Julio"}
{"t":"create","name":"Julio","code":"ABC23"}
```

Servidor → anfitrião:

```json
{"t":"room_created","code":"K7QX2","you":{"id":7,"name":"Julio","host":true},
 "players":[{"id":7,"name":"Julio","host":true}]}
```

Códigos têm 5 caracteres sem ambíguos (sem `0/O`, `1/I/L`):
`ABCDEFGHJKMNPQRSTUVWXYZ23456789`.

### Entrar em sala (convidado, até 3 = 4 jogadores no total)

```json
{"t":"join","code":"K7QX2","name":"Amigo"}
```

Servidor → convidado: `{"t":"joined","code":"K7QX2","you":{...},"players":[...]}`
Servidor → resto da sala: `{"t":"player_joined","code":"K7QX2","player":{...},"players":[...]}`

### Relay (o coração)

```json
{"t":"relay","data":{ "...": "qualquer JSON do jogo" }}
```

- Se quem manda é o **anfitrião**, o servidor entrega para **todos os convidados**.
- Se quem manda é um **convidado**, entrega **só para o anfitrião**.

Quem recebe vê:

```json
{"t":"relay","from":7,"data":{ "...": "o mesmo data, intacto" }}
```

O conteúdo de `data` é livre: snapshot, input, evento, o que o cliente definir.
O servidor não interpreta nada.

### Sair / sala fechando

```json
{"t":"leave"}
```

- Convidado sai → resto da sala recebe `{"t":"player_left","player":{...},"players":[...]}`.
- Anfitrião sai ou desconecta → sala fecha e todos recebem
  `{"t":"room_closed","code":"K7QX2","reason":"host_left"}`.
  (`reason` pode ser `host_left`, `disconnected` ou `empty`.)

### Ping (medir latência)

```json
{"t":"ping","ts":1735689600000}
```

Resposta: `{"t":"pong","ts":1735689600000,"serverTs":...}`.
Latência de ida e volta ≈ `Date.now() - ts` ao receber o pong.

### Erros

```json
{"t":"error","error":"room_not_found"}
```

| erro | quando |
| --- | --- |
| `invalid_code` | código fora do formato (5 caracteres do alfabeto) |
| `code_in_use` | anfitrião pediu um código que já existe |
| `room_not_found` | sala não existe (ou anfitrião já saiu) |
| `room_full` | sala já tem 4 jogadores |
| `already_in_room` | já está numa sala; saia antes |
| `not_in_room` | tentou relay sem estar em sala |
| `missing_data` | relay sem campo `data` |
| `invalid_json` / `invalid_message` / `unknown_type` | mensagem malformada |
| `rate_limited` | passou de 240 mensagens/segundo na conexão |
| `server_full` | limite de salas simultâneas atingido |

### Limites

- Mensagem máxima: 64 KB (snapshot cabe folgado; acima disso a conexão cai).
- Rate limit: 240 mensagens/segundo por conexão.
- Heartbeat do servidor a cada 25 s; conexão sem resposta é derrubada
  (e a saída é avisada à sala como qualquer desconexão).
- Sala fecha quando o anfitrião sai; salas órfãs são limpas em até 60 s.

## Deploy no Render

O que depende da conta do Julio (o resto já está pronto neste pacote):

1. Criar conta gratuita em render.com (pode entrar com Google ou GitHub).
2. Colocar esta pasta num repositório Git (GitHub) — ou usar o deploy manual
   do Render apontando para o repositório. O Render faz deploy a partir de Git.
3. No painel do Render: **New + → Blueprint**, selecionar o repositório.
   Ele lê o `render.yaml` desta pasta e já configura: web service Node,
   plano free, região **Virginia**, health check em `/health`.
   (Alternativa sem Blueprint: **New + → Web Service**, runtime Node,
   região Virginia, build `npm install`, start `npm start`.)
4. Aguardar o primeiro deploy e anotar a URL, algo como
   `https://jogo-da-ameba-servidor.onrender.com`.
5. Testar: abrir `https://<nome>.onrender.com/health` no navegador
   (responde `{"ok":true,...}`) e conectar o cliente em
   `wss://<nome>.onrender.com`.

Depois disso, o passo seguinte é ligar o cliente do jogo neste servidor:
trocar o polling atual por WebSocket usando o protocolo acima, mantendo o
anfitrião como autoridade da simulação nesta primeira versão.

Lembrete do plano free: hiberna após ~15 min sem uso e demora ~1 min para
acordar. Se um dia quiser sempre ligado, o plano pago inicial do Render
resolve; e o objetivo de longo prazo continua sendo um servidor no Brasil
(ping de 5–15 ms) quando o jogo crescer.
