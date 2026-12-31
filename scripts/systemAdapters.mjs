/**
 * System adapters mapping Crypt & Keg `systemId`s and Foundry VTT v14 `game.system.id`s
 * to appropriate Actor types, compendium packs, currency formats, and schemas.
 */

const MANIFEST_TO_FOUNDRY_SYSTEM = {
  pf2e: "pf2e",
  sf2e: "sf2e",
  dnd5e: "dnd5e",
  dnd55e: "dnd5e",
  pf1e: "pf1",
  dnd35e: "D35E",
  sf1e: "sfrpg",
};

const SYSTEM_CONFIGS = {
  pf2e: {
    foundrySystemId: "pf2e",
    lootActorType: "loot",
    hazardActorType: "hazard",
    useModuleStockPacks: true,
    monsterPacks: ["pf2e.pathfinder-monster-core", "pf2e.pathfinder-bestiary"],
    equipmentPacks: ["pf2e.equipment-srd"],
  },
  sf2e: {
    foundrySystemId: "sf2e",
    lootActorType: "loot",
    hazardActorType: "hazard",
    useModuleStockPacks: false,
    monsterPacks: ["sf2e.alien-core", "sf2e.starfinder-alien-core"],
    equipmentPacks: ["sf2e.equipment", "sf2e.equipment-srd"],
  },
  dnd5e: {
    foundrySystemId: "dnd5e",
    lootActorType: "npc",
    hazardActorType: "npc",
    useModuleStockPacks: false,
    monsterPacks: ["dnd5e.monsters", "dnd5e.actors24"],
    equipmentPacks: ["dnd5e.items", "dnd5e.equipment24"],
  },
  pf1: {
    foundrySystemId: "pf1",
    lootActorType: "npc",
    hazardActorType: "npc",
    useModuleStockPacks: false,
    monsterPacks: ["pf1.monsters", "pf1.bestiary"],
    equipmentPacks: ["pf1.items", "pf1.weapons-and-ammo"],
  },
  D35E: {
    foundrySystemId: "D35E",
    lootActorType: "npc",
    hazardActorType: "npc",
    useModuleStockPacks: false,
    monsterPacks: ["D35E.bestiary"],
    equipmentPacks: ["D35E.items"],
  },
  sfrpg: {
    foundrySystemId: "sfrpg",
    lootActorType: "npc",
    hazardActorType: "hazard",
    useModuleStockPacks: false,
    monsterPacks: ["sfrpg.alien-archives"],
    equipmentPacks: ["sfrpg.equipment"],
  },
};

export function resolveFoundrySystemId(manifestSystemId) {
  return MANIFEST_TO_FOUNDRY_SYSTEM[manifestSystemId] ?? manifestSystemId ?? "pf2e";
}

export function getSystemAdapter(activeFoundrySystemId) {
  return SYSTEM_CONFIGS[activeFoundrySystemId] ?? {
    foundrySystemId: activeFoundrySystemId || "pf2e",
    lootActorType: "npc",
    hazardActorType: "npc",
    useModuleStockPacks: false,
    monsterPacks: [],
    equipmentPacks: [],
  };
}

export function buildSystemMonsterStub(creature, adapter) {
  const ratingText = creature.ratingLabel ?? `Level ${creature.level ?? 0}`;
  const traitsText = (creature.traits ?? []).join(", ");
  const isPf2eLike = adapter.foundrySystemId === "pf2e" || adapter.foundrySystemId === "sf2e";

  const system = isPf2eLike
    ? {
        details: {
          level: { value: creature.level ?? 0 },
          blurb: `Placeholder for ${creature.name} (${ratingText}${traitsText ? `, ${traitsText}` : ""})`,
        },
      }
    : {
        details: {
          cr: creature.cr ?? creature.level ?? 0,
          biography: {
            value: `<p>Placeholder for <strong>${creature.name}</strong> (${ratingText}${traitsText ? ` — ${traitsText}` : ""}).</p>`,
          },
        },
      };

  return {
    name: creature.name,
    type: "npc",
    img: "icons/svg/mystery-man.svg",
    system,
    prototypeToken: {
      name: creature.name,
      texture: { src: "icons/svg/mystery-man.svg", scaleX: 1, scaleY: 1 },
    },
  };
}

export function buildSystemLootFallback(tok, defaultImg, adapter) {
  const isPf2eLike = adapter.foundrySystemId === "pf2e" || adapter.foundrySystemId === "sf2e";
  const desc = tok.loot?.containerDescription ?? tok.name;
  const totalDisplay = tok.loot?.totalValueDisplay ?? `${tok.loot?.totalValueGp ?? 0} gp`;
  const currencySummary = tok.loot?.currency?.formatted ?? totalDisplay;

  const system = isPf2eLike
    ? {
        lootSheetType: "Loot",
        details: {
          description: `<p>${desc}</p><p><strong>Value:</strong> ${currencySummary}</p>`,
        },
      }
    : {
        details: {
          biography: {
            value: `<p><strong>Loot Container:</strong> ${desc}</p><p><strong>Total Value:</strong> ${currencySummary}</p>`,
          },
        },
      };

  return {
    name: tok.name,
    type: adapter.lootActorType,
    img: defaultImg,
    system,
    prototypeToken: {
      name: tok.name,
      hidden: true,
      disposition: 0,
      texture: { src: defaultImg, scaleX: 1, scaleY: 1 },
    },
  };
}

export function applyHazardOverlay(actorData, tok, adapter) {
  if (!tok.hazard) return;
  const h = tok.hazard;
  const isPf2eLike = adapter.foundrySystemId === "pf2e" || adapter.foundrySystemId === "sf2e";
  const noticeLabel = h.noticeSkill ?? "Stealth";
  const ratingText = h.ratingLabel ?? `Level ${h.level ?? 0}`;

  actorData.system = actorData.system ?? {};

  if (isPf2eLike) {
    actorData.system.details = {
      ...(actorData.system.details ?? {}),
      isComplex: Boolean(h.complex),
      level: { value: h.level ?? 0 },
      disable: `<p><strong>${h.disableSkill} DC ${h.disableDc}</strong>: ${h.disableSummary}</p>`,
      description: `<p><strong>${noticeLabel} DC:</strong> ${h.stealthDc} (${ratingText})</p><p><strong>Trigger:</strong> ${h.trigger}</p><p><strong>Effect:</strong> ${h.effect}</p>`,
    };
    actorData.system.attributes = {
      ...(actorData.system.attributes ?? {}),
      stealth: {
        ...(actorData.system.attributes?.stealth ?? {}),
        value: Math.max(0, (h.stealthDc ?? 10) - 10),
        details: `${noticeLabel} DC ${h.stealthDc}`,
      },
    };
  } else {
    actorData.system.details = {
      ...(actorData.system.details ?? {}),
      cr: h.level ?? 0,
      biography: {
        value: `<p><strong>${h.typeLabel ?? "Hazard"} (${ratingText})</strong></p><p><strong>${noticeLabel} DC:</strong> ${h.stealthDc} | <strong>${h.disableSkill} DC:</strong> ${h.disableDc}</p><p><strong>Disable:</strong> ${h.disableSummary}</p><p><strong>Trigger:</strong> ${h.trigger}</p><p><strong>Effect:</strong> ${h.effect}</p>`,
      },
    };
  }
}

export function buildCurrencyItems(lootPayload, adapter) {
  const items = [];
  const currency = lootPayload?.currency ?? {};
  const isSf = adapter.foundrySystemId === "sf2e" || adapter.foundrySystemId === "sfrpg";

  if (isSf) {
    const credits = currency.credits ?? 0;
    const upbs = currency.upbs ?? 0;
    if (credits > 0) {
      items.push({
        name: "Credits",
        type: "treasure",
        system: { quantity: credits },
      });
    }
    if (upbs > 0) {
      items.push({
        name: "UPBs",
        type: "treasure",
        system: { quantity: upbs },
      });
    }
    return items;
  }

  const coinMap = [
    ["Platinum Pieces", currency.pp ?? 0, "pp"],
    ["Gold Pieces", currency.gp ?? 0, "gp"],
    ["Silver Pieces", currency.sp ?? 0, "sp"],
    ["Copper Pieces", currency.cp ?? 0, "cp"],
  ];
  for (const [label, qty, denom] of coinMap) {
    if (qty > 0) {
      items.push({
        name: label,
        type: adapter.foundrySystemId === "pf2e" ? "treasure" : "loot",
        system: {
          quantity: qty,
          price: { value: { [denom]: 1 } },
        },
      });
    }
  }
  return items;
}

export function buildTavernNpcActorData(npc, folderId, adapter) {
  const blurb = `${npc.role}${npc.ancestry ? ` (${npc.ancestry})` : ""}`;
  const detailsParts = [];
  if (npc.demeanor) detailsParts.push(`Demeanor: ${npc.demeanor}`);
  if (typeof npc.dc === "number") detailsParts.push(`Social DC: ${npc.dc}`);
  if (npc.notes) detailsParts.push(npc.notes);
  const fullNotes = detailsParts.join(" | ");

  const isPf2eLike = adapter.foundrySystemId === "pf2e" || adapter.foundrySystemId === "sf2e";
  const system = isPf2eLike
    ? {
        details: {
          blurb,
          publicNotes: fullNotes,
        },
      }
    : {
        details: {
          biography: {
            value: `<p><strong>${blurb}</strong></p><p>${fullNotes}</p>`,
          },
        },
      };

  return {
    name: npc.name,
    type: "npc",
    folder: folderId,
    img: "icons/svg/mystery-man.svg",
    system,
    prototypeToken: {
      name: npc.name,
      actorLink: true,
      disposition: 0,
      texture: { src: "icons/svg/mystery-man.svg", scaleX: 1, scaleY: 1 },
    },
  };
}

const PF2E_ITEM_ALIASES = {
  "goggles of night": "Obsidian Goggles",
  "everburning torch": "Everlight Crystal",
  "bag of holding (type i)": "Spacious Pouch (Type I)",
  "shadow-weave mantle (apex)": "Cloak of the Bat",
  "staff of power (greater)": "Staff of Power",
};

function toOrdinal(num) {
  const n = Number(num);
  if (n % 100 >= 11 && n % 100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/**
 * Generates an ordered list of compendium lookup candidates for a generated
 * loot item name, normalizing PF2e/SF2e Remaster naming differences (tiered
 * consumables, runes, renamed items, and generic scroll/wand templates).
 *
 * @param {string} itemName
 * @param {string} [foundrySystemId]
 * @returns {Array<{ name: string; renameToOriginal?: boolean }>}
 */
export function generateItemLookupCandidates(itemName, foundrySystemId = "pf2e") {
  const raw = String(itemName || "").trim();
  if (!raw) return [];

  const candidates = [];
  const seen = new Set();
  const add = (name, renameToOriginal = false) => {
    const clean = String(name || "").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(renameToOriginal ? { name: clean, renameToOriginal: true } : { name: clean });
  };

  // 1. Exact name
  add(raw);

  // 2. PF2e/Remaster aliases
  const lower = raw.toLowerCase();
  if (foundrySystemId === "pf2e" || foundrySystemId === "sf2e") {
    if (PF2E_ITEM_ALIASES[lower]) {
      add(PF2E_ITEM_ALIASES[lower]);
    }
  }

  // 3. Strip trailing " (Apex)"
  const apexStripped = raw.replace(/\s*\(apex\)\s*$/i, "");
  if (apexStripped !== raw) {
    add(apexStripped);
  }

  // 4. Potency rune: "+1 Armor Potency Rune" -> "Armor Potency (+1)"
  const potencyMatch = raw.match(/^\+(\d+)\s+(.+?)\s+rune$/i);
  if (potencyMatch) {
    add(`${potencyMatch[2]} (+${potencyMatch[1]})`);
  }

  // 5. Tiered rune: "Greater Striking Rune" -> "Striking (Greater)" and "Greater Striking"
  const tieredRuneMatch = raw.match(/^(minor|lesser|moderate|greater|major|true)\s+(.+?)\s+rune$/i);
  if (tieredRuneMatch) {
    add(`${tieredRuneMatch[2]} (${tieredRuneMatch[1]})`);
    add(`${tieredRuneMatch[1]} ${tieredRuneMatch[2]}`);
  }

  // 6. Plain rune: "Striking Rune" -> "Striking"
  const plainRuneMatch = raw.match(/^(.+?)\s+rune$/i);
  if (plainRuneMatch) {
    add(plainRuneMatch[1]);
  }

  // 7. Tiered item: "Moderate Healing Potion" -> "Healing Potion (Moderate)"
  const tieredItemMatch = raw.match(/^(minor|lesser|moderate|greater|major|true)\s+(.+)$/i);
  if (tieredItemMatch) {
    add(`${tieredItemMatch[2]} (${tieredItemMatch[1]})`);
  }

  // 8. Strip trailing parenthetical qualifier fallback
  const parenStripped = raw.replace(/\s*\([^)]+\)\s*$/, "");
  if (parenStripped !== raw) {
    add(parenStripped);
  }

  // 9. Generic PF2e/SF2e Scroll & Wand templates (renamed back to original on import)
  if (foundrySystemId === "pf2e" || foundrySystemId === "sf2e") {
    const scrollMatch = raw.match(/^scroll\s+of\s+.+?\(rank\s+(\d+)\)$/i);
    if (scrollMatch) {
      const ord = toOrdinal(scrollMatch[1]);
      add(`Scroll of ${ord}-rank Spell`, true);
      add(`Scroll of ${ord}-Level Spell`, true);
    }

    const wandMatch = raw.match(/^wand\s+of\s+.+?\(rank\s+(\d+)\)$/i);
    if (wandMatch) {
      const ord = toOrdinal(wandMatch[1]);
      add(`Magic Wand (${ord}-rank Spell)`, true);
      add(`Magic Wand (${ord}-Level Spell)`, true);
    }
  }

  return candidates;
}

const KNOWN_STOCK_SPRITE_IDS = new Set([
  // Loot containers
  "chest",
  "strongbox",
  "reliquary",
  "sarcophagus",
  "pack_stash",
  "crate",
  "barrel",
  // Hazards / traps
  "scything-blades",
  "poisoned-dart-gallery",
  "whispering-sepulcher-haunt",
  "collapsing-stalactite-snare",
  "toxic-sewer-gas-vent",
  "arcane-glyph-of-warding",
  "prismatic-obelisk",
  "flooding-sluice-chamber",
  "soul-siphon-brazier",
  "hidden-pit-trap",
  "spore-belching-fungi",
  "murder-hole-fire-pots",
]);

/**
 * Resolves a stock loot/hazard `stockId` to its bundled isometric PNG sprite
 * path inside the module, falling back to Foundry's default SVG icons.
 *
 * @param {string} stockId
 * @param {"trap" | "treasure"} tokenKind
 * @param {string} [moduleId]
 * @returns {string}
 */
export function resolveStockSpritePath(
  stockId,
  tokenKind,
  moduleId = "crypt-and-keg-importer",
) {
  const clean = String(stockId || "").trim().toLowerCase();
  if (KNOWN_STOCK_SPRITE_IDS.has(clean)) {
    return `modules/${moduleId}/assets/stock-sprites/${clean}.png`;
  }
  return tokenKind === "treasure" ? "icons/svg/chest.svg" : "icons/svg/trap.svg";
}
