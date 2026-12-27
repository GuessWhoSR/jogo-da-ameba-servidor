# Biblioteca de artes do Jogo da Ameba

Todas as artes do jogo moram aqui, organizadas e reutilizáveis. O jogo
em si carrega só os atlas empacotados em `client/src/assets/`
(`atlas-personagens.webp`, `atlas-bichos.webp`, `atlas-acessorios.webp`,
`atlas-poderes.webp` e `atlas-animacao.webp`, ~5 MB no total); esta pasta é a fonte de verdade
pra gerar de novo, recortar diferente ou criar conteúdo novo no mesmo
estilo (cartoon adulto limpo, traço grosso, contorno preto forte, pouca
gosma/bolha, nada fofo/infantil, sem cigarro, sem bebida alcoólica).

## Pastas

- `referencias/` — folhas e mockups aprovados pelo Julio (personagem
  base com acessórios, personagens jogáveis, chefões temáticos, bichos
  comuns, gameplay, tela de evolução, tela inicial). É a régua de
  estilo: arte nova tem que parecer da mesma família.
- `fontes/` — folhas geradas originais (grade sobre magenta puro):
  bichos restantes + Astra + extras, acessórios, ícones de
  poderes/passivas e poses de animação. Guardadas pra recortar de novo
  se precisar.
- `personagens/` — Gronk, Brutus, Vex, Murk, Noctis e Astra (sprite
  base de cada um).
- `poses/` — pose de ataque (usar poder) e de dano (apanhar) dos 6
  personagens + pose de fúria dos 4 chefões (é o sprite base deles;
  a entrada de fase anima aura/escala/rugido por cima no render).
- `bichos/` — as 26 espécies comuns, cada uma com nome biológico +
  apelido e acessório que entrega o comportamento.
- `chefoes/` — Macrófago Mafioso, Leviatã Pirata, Matriarca Rainha
  dos Esporos e Devorador Rei do Caos.
- `acessorios/` — 56 peças (cabeça/rosto/costas), nome do arquivo =
  id do acessório no catálogo. Skin agora é só acessório.
- `poderes/` — 81 ícones desenhados: 38 mutações, 10 ativas, 31
  passivas da lojinha e extras (dash, reviver, essência, fragmento).
  Nome do arquivo = id do poder/passiva.
- `mapas/` — mini-ameba aliada, cristal de DNA, gota de cura e moeda.
- `animacao/` — quadros de andar e atacar de todo o elenco
  (`<nome>-passo-a`, `<nome>-passo-b`, `<nome>-ataque`), gerados de
  `gerar-animacoes.py` a partir do sprite base aprovado: perna
  levanta, braço balança, corpo ginga no jeito de cada espécie
  (marcha, quadrúpede, nada, flutua, pulsa, desliza, gira, parado).
  O ciclo no jogo é passo-a -> base -> passo-b -> base no ritmo da
  velocidade, com balanço/poeira por cima (render.ts).

## Scripts

- `processar-artes.py` — recorta as folhas de `fontes/` (chroma-key do
  magenta com desfazimento de borda + limpeza de componentes) e as
  folhas aprovadas de `referencias/` (fundo escuro removido por
  flood-fill, contorno preto refeito), gerando os sprites individuais.
  Leva ~50 s.
- `gerar-animacoes.py` — gera os quadros de `animacao/` deformando o
  sprite base (identidade intacta). Personagem/bicho/chefão novo:
  salve o sprite base, rode este script e depois o montar-atlas.
  Leva ~2 min.
- `limpar-recortes.py` — tira fundo opaco quadrado dos ícones de
  poder, pedaço de vizinho encostado na borda de acessório e véu
  fantasma de alpha baixo; recorta na caixa do desenho.
- `montar-atlas.py` — empacota os sprites individuais nos 5 atlas de
  `client/src/assets/` e regenera `client/src/atlas-data.ts` com os
  retângulos. Leva ~30 s. **Não editar `atlas-data.ts` na mão.**

## Como adicionar conteúdo novo

O passo a passo completo (catálogo + arte + servidor) está no topo de
`client/src/game.ts` e em `client/src/sprites.ts`. Resumo:

1. Desenhe/gerere o sprite transparente no estilo das referências e
   salve em `artes/<categoria>/<id>.webp`.
2. Rode `python3 artes/montar-atlas.py`.
3. Registre no catálogo (`game.ts`): poder em `MUTATIONS`/`ACTIVES`,
   passiva em `SHOP_PASSIVES`, acessório em `ACCESSORIES` (**sempre no
   fim da lista**, a ordem vira índice no código de sincronização),
   personagem em `STRAINS`, bicho em `ENEMY_KINDS`, chefão em
   `BOSSES`. Acessório também precisa de preço/encaixe espelhados em
   `server/src/actions.ts` (o servidor é a autoridade da carteira).
4. Nome/descrição em inglês em `client/src/i18n.ts`.
5. Copie os arquivos alterados pra standalone
   (`~/workspace/jogo-da-ameba-render/`) e rode build/testes lá.

Acessório e poder funcionam por convenção de nome
(`acessorios/<id>`, `poderes/<id>`): sem arte ainda, o ícone cai no
emoji do catálogo sem quebrar a tela. Personagem/bicho/chefão novo
registra a chave em `CHARACTER_SPRITES`/`ENEMY_SPRITES`/`BOSS_SPRITES`
(`client/src/sprites.ts`); fases de chefão (50%/fúria 25%), dano,
morte e telegrafado já animam sozinhos a partir do sprite.

## Backup e volta

Backup da v45 (antes dos sprites) fora do projeto, em
`~/workspace/jogo-da-ameba-backups/v45-pre-sprites/` (client, server,
drizzle, space.json e DATA-PLAN.md). Pra voltar: restaurar essas
pastas por cima e rebuildar — a migração 0018 é só aditiva (coluna
nova), então o banco continua compatível.

## Absorver e virar (2026-12-27)

Poder absorvido não gruda mais no corpo: o ícone desenhado de
`poderes/<id>.webp` orbita o personagem (anel na cor da família do
DNA; maior a cada nível, brilho no máximo). A arma de cada espécie é
o mesmo ícone do poder que ela entrega ao ser absorvida
(`HUNT_POWER` em game.ts), desenhado ao lado do bicho com anel da
família — leitura perfeita sem arte nova. DNA no chão ganha anel na
cor da família. Fusões reutilizam os ícones dos dois poderes no
compêndio. Pra poder novo: ícone em `poderes/` + família em
`POWER_FAMILY` + rodar `montar-atlas.py`.
