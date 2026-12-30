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
