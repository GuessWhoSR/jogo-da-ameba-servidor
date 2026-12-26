// Arte nova no DOM (menus, cartas, loja, compêndio, perfil): o sprite
// sai do mesmo atlas do canvas, então menu e partida mostram o mesmo
// desenho — nada de imagem velha desencontrada do jogo.
import type { CSSProperties } from "react";
import {
  ATLAS_URLS, ATLAS_W, atlasHeight, hasSprite, powerSpriteKey, spriteRect,
} from "./sprites";

// Mostra um sprite do atlas num quadrado de `size` px, sem deformar.
export function SpriteImg({
  spriteKey,
  size,
  className,
  style,
  title,
}: {
  spriteKey: string;
  size: number;
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  const rect = spriteRect(spriteKey);
  if (!rect) return null;
  const scale = size / Math.max(rect.w, rect.h);
  const w = rect.w * scale;
  const h = rect.h * scale;
  return (
    <span
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={className}
      style={{
        display: "inline-block",
        width: size,
        height: size,
        flex: "none",
        backgroundImage: `url(${ATLAS_URLS[rect.a]})`,
        backgroundRepeat: "no-repeat",
        backgroundSize: `${ATLAS_W * scale}px ${atlasHeight(rect.a) * scale}px`,
        backgroundPosition: `${(size - w) / 2 - rect.x * scale}px ${(size - h) / 2 - rect.y * scale}px`,
        ...style,
      }}
    />
  );
}

// Ícone desenhado de habilidade/passiva, animado (flutua, pulsa e tem
// brilho varrendo) dentro do medalhão cartoon na cor do poder. Poder
// novo sem arte ainda cai no emoji do catálogo, sem quebrar a tela.
export function PowerIcon({
  powerId,
  icon,
  color,
  size = 54,
  animated = true,
}: {
  powerId: string;
  icon: string;
  color: string;
  size?: number;
  animated?: boolean;
}) {
  const key = powerSpriteKey(powerId);
  const temArte = hasSprite(key);
  return (
    <span
      aria-hidden="true"
      className={`power-badge ${animated ? "power-badge-anim" : ""}`}
      style={{
        ["--power" as string]: color,
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.32),
        fontSize: Math.round(size * 0.52),
      }}
    >
      {temArte ? (
        <SpriteImg spriteKey={key} size={Math.round(size * 0.86)} className="power-icon-img" />
      ) : (
        icon
      )}
    </span>
  );
}

// Ícone desenhado sem medalhão (botões do HUD, listas): sprite do atlas
// ou, se o poder novo ainda não tem arte, o emoji do catálogo.
export function PowerSprite({
  powerId,
  icon,
  size = 34,
  className,
}: {
  powerId: string;
  icon: string;
  size?: number;
  className?: string;
}) {
  const key = powerSpriteKey(powerId);
  if (!hasSprite(key)) {
    return (
      <span aria-hidden="true" className={className} style={{ fontSize: Math.round(size * 0.8), lineHeight: 1 }}>
        {icon}
      </span>
    );
  }
  return <SpriteImg spriteKey={key} size={size} className={className} />;
}
