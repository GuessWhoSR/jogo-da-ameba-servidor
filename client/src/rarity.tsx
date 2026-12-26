import type { CSSProperties } from "react";
import { tr, useLang } from "./i18n";
import { powerRarityDef, type PowerRarity } from "./game";

// Rarity badge: name + stars, colored by tier. Used on evolution cards,
// the passive shop and the compendium so "this pull is great" reads fast.
export function RarityBadge({
  rarity,
  small = false,
}: {
  rarity: PowerRarity;
  small?: boolean;
}) {
  useLang();
  const def = powerRarityDef(rarity);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-black tracking-widest uppercase ${
        small ? "px-2 py-0.5 text-[9px]" : "px-2.5 py-1 text-[10px]"
      } ${rarity === "mitico" ? "mythic-hue" : ""}`}
      style={{
        background: `${def.color}26`,
        color: def.color,
        border: `1.5px solid ${def.color}`,
        boxShadow: def.stars >= 4 ? `0 0 12px -2px ${def.color}` : undefined,
      }}
    >
      <span aria-hidden="true">{"★".repeat(def.stars)}</span>
      {tr(def.name)}
    </span>
  );
}

// Frame styling for a rarity card: colored border, tinted background and,
// for legendary/mythic, a breathing glow + moving shine.
export function rarityCardProps(rarity: PowerRarity): {
  className: string;
  style: CSSProperties;
} {
  const def = powerRarityDef(rarity);
  const fancy = def.stars >= 4;
  return {
    className: fancy ? "rarity-glow rarity-shine" : "",
    style: {
      borderColor: def.color,
      borderWidth: def.stars >= 3 ? 3 : 2,
      background: `linear-gradient(165deg, ${def.color}24, rgba(4,20,28,0.96) 55%)`,
      ["--rarity" as string]: def.color,
    } as CSSProperties,
  };
}
