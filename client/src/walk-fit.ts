// GERADO por artes/recortar-andar.py — não editar na mão.
// Deslocamento da cabeça em cada quadro do ciclo de andar
// desenhado (animacao/<nome>-andar-1..4), em fração da
// largura/altura do sprite, em relação ao sprite base.
// render.ts soma isto nas âncoras de acessório/mutação pra
// chapéu, óculos e costas acompanharem o passo.
export const WALK_HEAD: Record<string, { dx: number; dy: number }[]> = {"astra": [{"dx": -0.0298, "dy": 0.0327}, {"dx": -0.0177, "dy": -0.0055}, {"dx": -0.0289, "dy": 0.0298}, {"dx": -0.0258, "dy": 0.0004}], "brutus": [{"dx": 0.0033, "dy": -0.0189}, {"dx": -0.0006, "dy": -0.1542}, {"dx": 0.0011, "dy": -0.0248}, {"dx": -0.0003, "dy": -0.1571}], "gronk": [{"dx": 0.0052, "dy": 0.0029}, {"dx": 0.0013, "dy": -0.1265}, {"dx": -0.0061, "dy": -0.0}, {"dx": -0.0006, "dy": -0.1236}], "murk": [{"dx": -0.0004, "dy": 0.0531}, {"dx": 0.0002, "dy": 0.0531}, {"dx": -0.0001, "dy": 0.0531}, {"dx": -0.0002, "dy": 0.0531}], "noctis": [{"dx": 0.0018, "dy": 0.0179}, {"dx": 0.0004, "dy": -0.035}, {"dx": 0.0009, "dy": 0.0238}, {"dx": 0.0009, "dy": -0.035}], "vex": [{"dx": 0.0037, "dy": 0.0433}, {"dx": 0.003, "dy": -0.0067}, {"dx": 0.0133, "dy": 0.0463}, {"dx": 0.0011, "dy": 0.0022}]};
// k: altura do quadro de andar / altura do sprite base;
// foot: linha dos pés (fração do quadro); boost: escala do
// corpo andando em relação ao base (acessório acompanha).
export const WALK_DRAW: Record<string, { k: number; foot: number; boost: number }> = {"astra": {"boost": 1.1, "foot": 0.978, "k": 1.0676}, "brutus": {"boost": 1.2, "foot": 0.9806, "k": 1.2118}, "gronk": {"boost": 1.16, "foot": 0.9799, "k": 1.1735}, "murk": {"boost": 1.03, "foot": 0.9763, "k": 0.9912}, "noctis": {"boost": 1.1, "foot": 0.9783, "k": 1.0853}, "vex": {"boost": 1.06, "foot": 0.9775, "k": 1.0471}};
