// Fonte de jogo embutida no próprio pacote (sem conexão externa, pra
// não quebrar a sincronização do link público): display pesada e
// itálica pros títulos e condensada pros textos/números. Arquivos
// subsetados (latino + acentos) a partir da Noto Sans (licença OFL).
import displayUrl from "./assets/ameba-display.woff2";
import condUrl from "./assets/ameba-cond.woff2";
import condBoldUrl from "./assets/ameba-cond-bold.woff2";

const faces: [string, string, string, string][] = [
  ["Ameba Display", displayUrl, "900", "italic"],
  ["Ameba Cond", condUrl, "500", "normal"],
  ["Ameba Cond", condBoldUrl, "700 900", "normal"],
];

for (const [family, url, weight, style] of faces) {
  try {
    const face = new FontFace(family, `url(${url}) format("woff2")`, {
      weight,
      style,
      display: "swap",
    });
    (document.fonts as unknown as { add: (f: FontFace) => void }).add(face);
    void face.load().catch(() => undefined);
  } catch {
    // Sem FontFace (navegador antigo): cai pras fontes do sistema.
  }
}
