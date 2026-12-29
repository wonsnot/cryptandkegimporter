import {
  findUniqueFolderName,
  remappedSceneNotes,
  slugifyName,
} from "./foundryHelpers.mjs";
import { readZipEntries } from "./zipReader.mjs";

const MODULE_ID = "crypt-and-keg-importer";

function decodeJson(bytes, label = "JSON") {
  if (!bytes) {
    throw new Error(`Missing required file in ZIP: ${label}`);
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function sanitizePrefix(seed) {
  const cleaned = String(seed || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return cleaned || "dungeon";
}

function indexSize(idx) {
  if (!idx) return 0;
  return typeof idx.size === "number" ? idx.size : (idx.length ?? 0);
}

function indexFind(idx, predicate) {
  if (!idx) return undefined;
  if (typeof idx.find === "function") return idx.find(predicate);
  for (const item of idx.values ? idx.values() : idx) {
    if (predicate(item)) return item;
  }
  return undefined;
}

function createDefaultFoundryEnv() {
  const FilePickerImpl =
    foundry?.applications?.apps?.FilePicker?.implementation ?? FilePicker;

  return {
    worldId: game.world.id,
    existingFolders: Array.from(game.folders ?? []),
    packs: Array.from(game.packs ?? []),
    async ensureDirectory(target) {
      const parts = target.split("/").filter(Boolean);
      let current = "";
      for (const part of parts) {
        current = current ? `${current}/${part}` : part;
        try {
          await FilePickerImpl.createDirectory("data", current);
        } catch {
          // Directory already exists
        }
      }
    },
    async uploadFile(target, file) {
      return await FilePickerImpl.upload("data", target, file, {}, { notify: false });
    },
    async createFolder(data) {
      return await Folder.create(data);
    },
    async createJournal(data) {
      return await JournalEntry.create(data);
    },
    async createActor(data) {
      return await Actor.create(data);
    },
    async createScene(data) {
      return await Scene.create(data);
    },
  };
}

async function resolveCompendiumActorByName(packs, name, preferredCollections = []) {
  const targetSlug = slugifyName(name);
  const targetLower = String(name || "").trim().toLowerCase();

  const candidatePacks = packs.filter(
    (p) => p.documentName === "Actor" && !String(p.collection || "").startsWith(`${MODULE_ID}.`),
  );

  const sortedPacks = [...candidatePacks].sort((a, b) => {
    const ai = preferredCollections.indexOf(a.collection);
    const bi = preferredCollections.indexOf(b.collection);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return 0;
  });

  for (const pack of sortedPacks) {
    const idx = indexSize(pack.index) > 0 ? pack.index : await pack.getIndex();
    const match = indexFind(idx, (entry) => {
      if (entry.type && entry.type !== "npc") return false;
      const entryName = String(entry.name || "").trim().toLowerCase();
      return entryName === targetLower || slugifyName(entryName) === targetSlug;
    });
    if (match) {
      const doc = await pack.getDocument(match._id);
      if (doc) return doc.toObject();
    }
  }
  return null;
}

async function resolveModuleStockActor(packs, collection, stockId) {
  const pack = packs.find((p) => p.collection === collection);
  if (!pack) return null;
  const idx = await pack.getIndex({ fields: ["flags.crypt-and-keg.stockId"] });
  const targetSlug = slugifyName(stockId);
  const match = indexFind(idx, (entry) => {
    const flagId = entry.flags?.["crypt-and-keg"]?.stockId;
    if (flagId && slugifyName(flagId) === targetSlug) return true;
    return slugifyName(entry.name) === targetSlug;
  });
  if (!match) return null;
  const doc = await pack.getDocument(match._id);
  return doc ? doc.toObject() : null;
}

async function populateLootActorItems(actorData, lootPayload, packs, warnings) {
  if (!lootPayload) return;
  const items = Array.isArray(actorData.items) ? [...actorData.items] : [];

  const currency = lootPayload.currency ?? {};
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
        type: "treasure",
        system: {
          quantity: qty,
          price: { value: { [denom]: 1 } },
        },
      });
    }
  }

  const equipPack = packs.find((p) => p.collection === "pf2e.equipment-srd");
  const equipIndex = equipPack
    ? indexSize(equipPack.index) > 0
      ? equipPack.index
      : await equipPack.getIndex()
    : null;

  for (const item of lootPayload.items ?? []) {
    const slug = slugifyName(item.name);
    const match = indexFind(
      equipIndex,
      (e) =>
        String(e.name || "").trim().toLowerCase() === item.name.toLowerCase() ||
        slugifyName(e.name) === slug,
    );
    if (match && equipPack) {
      const doc = await equipPack.getDocument(match._id);
      if (doc) {
        const obj = doc.toObject();
        delete obj._id;
        if (obj.system) obj.system.quantity = item.quantity ?? 1;
        items.push(obj);
        continue;
      }
    }
    warnings.push(`Loot item "${item.name}" not found in pf2e.equipment-srd; listed in Journal.`);
  }

  actorData.items = items;
}

function buildLegacyManifest(entries) {
  const names = Array.from(entries.keys());
  const sceneFiles = names.filter((n) => n.endsWith("-foundry-scene.json"));
  const journalFile =
    names.find((n) => n.endsWith("-foundry-journal.json")) ??
    names.find((n) => n.endsWith("-tavern-journal.json"));
  if (sceneFiles.length === 0 || !journalFile) {
    throw new Error(
      "ZIP does not contain a crypt-and-keg-manifest.json or legacy foundry-scene.json + journal.json.",
    );
  }

  const firstScene = decodeJson(entries.get(sceneFiles[0]), sceneFiles[0]);
  const seed = sanitizePrefix(firstScene.flags?.["crypt-and-keg"]?.seed ?? firstScene.name);
  const isTavern = journalFile.endsWith("-tavern-journal.json");

  const scenes = sceneFiles.map((sceneFile, idx) => {
    const sceneJson = decodeJson(entries.get(sceneFile), sceneFile);
    const basePrefix = sceneFile.replace(/-foundry-scene\.json$/, "");
    const playerPng =
      names.find((n) => n === `${basePrefix}-battlemap-player.png`) ??
      names.find((n) => n.endsWith("-battlemap-player.png")) ??
      sceneJson.background?.src;
    return {
      id: isTavern ? `floor-${idx}` : "dungeon",
      label: sceneJson.name || `Imported Scene ${idx + 1}`,
      sceneJsonPath: sceneFile,
      playerImagePath: playerPng,
      width: sceneJson.width,
      height: sceneJson.height,
      gridSizePx: sceneJson.grid?.size ?? 140,
    };
  });

  return {
    schemaVersion: "1.0",
    mode: isTavern ? "tavern" : "dungeon",
    title: firstScene.name || "Imported Map",
    seed,
    partyLevel: firstScene.flags?.["crypt-and-keg"]?.partyLevel ?? 1,
    partySize: firstScene.flags?.["crypt-and-keg"]?.partySize ?? 4,
    scenes,
    journalPath: journalFile,
    encounters: [],
    tavernNpcs: [],
    hiddenTokens: [],
    customAssets: [],
    _isLegacy: true,
  };
}

/**
 * Imports a Crypt & Keg `.zip` archive into Foundry VTT v14.
 * @param {Uint8Array | File} zipInput
 * @param {{ folderName?: string; hideMonsters?: boolean; populateLoot?: boolean }} [options]
 * @param {ReturnType<typeof createDefaultFoundryEnv>} [env]
 */
export async function importCryptAndKegZip(zipInput, options = {}, env = createDefaultFoundryEnv()) {
  const zipBytes =
    zipInput instanceof Uint8Array
      ? zipInput
      : new Uint8Array(await zipInput.arrayBuffer());

  const entries = await readZipEntries(zipBytes);
  const warnings = [];

  const manifestEntryName = Array.from(entries.keys()).find((n) =>
    n.endsWith("-crypt-and-keg-manifest.json"),
  );
  const manifest = manifestEntryName
    ? decodeJson(entries.get(manifestEntryName), manifestEntryName)
    : buildLegacyManifest(entries);

  if (!Array.isArray(manifest.scenes) || manifest.scenes.length === 0) {
    throw new Error("Manifest contains no scenes to import.");
  }
  if (!entries.has(manifest.journalPath)) {
    throw new Error(`Manifest references missing journal file: ${manifest.journalPath}`);
  }

  // 1. Create non-colliding Folders and unique uploadDir
  const baseFolderName =
    String(options.folderName || "").trim() || `${manifest.title} (${manifest.seed})`;
  const existingNamesFor = (type) =>
    (env.existingFolders ?? [])
      .filter((f) => f.type === type)
      .map((f) => f.name);

  const uniqueSceneFolderName = findUniqueFolderName(baseFolderName, existingNamesFor("Scene"));
  const suffixMatch = uniqueSceneFolderName.match(/ \((\d+)\)$/);
  const seedPrefix = sanitizePrefix(manifest.seed);
  const uploadDir = suffixMatch
    ? `worlds/${env.worldId}/crypt-and-keg/${seedPrefix}-${suffixMatch[1]}`
    : `worlds/${env.worldId}/crypt-and-keg/${seedPrefix}`;

  if (typeof env.ensureDirectory === "function") {
    await env.ensureDirectory(uploadDir);
  }

  // 2. Upload PNGs (scene maps + custom token assets)
  const uploadedPaths = new Map();
  const uploadPng = async (zipPath) => {
    if (!zipPath) return null;
    if (uploadedPaths.has(zipPath)) return uploadedPaths.get(zipPath);
    const bytes = entries.get(zipPath);
    if (!bytes) {
      warnings.push(`Referenced PNG missing from ZIP: ${zipPath}`);
      return null;
    }
    const filename = zipPath.split("/").pop();
    const fileObj =
      typeof File !== "undefined"
        ? new File([bytes], filename, { type: "image/png" })
        : { name: filename, size: bytes.byteLength, bytes };
    const res = await env.uploadFile(uploadDir, fileObj);
    const resolved = res?.path ?? `${uploadDir}/${filename}`;
    uploadedPaths.set(zipPath, resolved);
    return resolved;
  };

  for (const sceneMeta of manifest.scenes) {
    await uploadPng(sceneMeta.playerImagePath);
  }
  for (const custom of manifest.customAssets ?? []) {
    await uploadPng(custom.zipPath);
  }

  const sceneFolder = await env.createFolder({
    name: uniqueSceneFolderName,
    type: "Scene",
  });
  const journalFolder = await env.createFolder({
    name: findUniqueFolderName(baseFolderName, existingNamesFor("JournalEntry")),
    type: "JournalEntry",
  });
  const actorFolder = await env.createFolder({
    name: findUniqueFolderName(baseFolderName, existingNamesFor("Actor")),
    type: "Actor",
  });

  // 3. Import JournalEntry & map page IDs via metadata/name (not just array index)
  const journalRaw = decodeJson(entries.get(manifest.journalPath), manifest.journalPath);
  const oldPagesMeta = (journalRaw.pages ?? []).map((p) => ({
    oldId: p._id,
    name: p.name,
    flagRoom: p.flags?.["crypt-and-keg"]?.roomId ?? null,
    flagFloor: p.flags?.["crypt-and-keg"]?.floorId ?? null,
  }));
  const journalPayload = structuredClone(journalRaw);
  delete journalPayload._id;
  if (Array.isArray(journalPayload.pages)) {
    for (const p of journalPayload.pages) {
      delete p._id;
    }
  }
  journalPayload.folder = journalFolder.id;

  const createdJournal = await env.createJournal(journalPayload);
  const pageIdMap = new Map();
  const createdPages = Array.from(createdJournal.pages ?? []);
  for (let i = 0; i < oldPagesMeta.length; i++) {
    const meta = oldPagesMeta[i];
    if (!meta.oldId) continue;
    const matched =
      createdPages.find(
        (cp) =>
          meta.flagRoom !== null &&
          cp.flags?.["crypt-and-keg"]?.roomId === meta.flagRoom &&
          (cp.flags?.["crypt-and-keg"]?.floorId ?? null) === meta.flagFloor,
      ) ??
      createdPages.find((cp) => cp.name === meta.name) ??
      createdPages[i];
    if (matched) {
      pageIdMap.set(meta.oldId, matched.id ?? matched._id);
    }
  }

  // 4. Resolve & create Actors
  const monsterActorCache = new Map();
  const monsterTypes = [
    "pf2e.pathfinder-monster-core",
    "pf2e.pathfinder-bestiary",
  ];

  async function getOrCreateMonsterActor(creature) {
    const key = slugifyName(creature.name);
    if (monsterActorCache.has(key)) return monsterActorCache.get(key);

    let actorData = await resolveCompendiumActorByName(
      env.packs,
      creature.name,
      monsterTypes,
    );
    if (!actorData) {
      warnings.push(
        `Monster "${creature.name}" not found in PF2e compendiums; created placeholder NPC.`,
      );
      actorData = {
        name: creature.name,
        type: "npc",
        img: "icons/svg/mystery-man.svg",
        system: {
          details: {
            level: { value: creature.level ?? 0 },
            blurb: `Placeholder for ${creature.name} (${(creature.traits ?? []).join(", ")})`,
          },
        },
        prototypeToken: {
          name: creature.name,
          texture: { src: "icons/svg/mystery-man.svg", scaleX: 1, scaleY: 1 },
        },
      };
    }

    delete actorData._id;
    actorData.folder = actorFolder.id;
    const created = await env.createActor(actorData);
    monsterActorCache.set(key, created);
    return created;
  }

  async function createHiddenTokenActor(tok) {
    const isTreasure = tok.tokenKind === "treasure";
    const packName = isTreasure
      ? `${MODULE_ID}.crypt-and-keg-loot`
      : `${MODULE_ID}.crypt-and-keg-hazards`;

    let actorData = await resolveModuleStockActor(env.packs, packName, tok.stockId);
    if (!actorData) {
      const defaultImg = isTreasure ? "icons/svg/chest.svg" : "icons/svg/trap.svg";
      actorData = {
        name: tok.name,
        type: isTreasure ? "loot" : "hazard",
        img: defaultImg,
        system: isTreasure
          ? {
              lootSheetType: "Loot",
              details: {
                description: `<p>${tok.loot?.containerDescription ?? tok.name}</p>`,
              },
            }
          : { details: {} },
        prototypeToken: {
          name: tok.name,
          hidden: true,
          disposition: isTreasure ? 0 : -1,
          texture: { src: defaultImg, scaleX: 1, scaleY: 1 },
        },
      };
    }

    // Overlay scaled hazard stats from manifest whether from compendium or fallback
    if (!isTreasure && tok.hazard) {
      actorData.system = actorData.system ?? {};
      actorData.system.details = {
        ...(actorData.system.details ?? {}),
        isComplex: Boolean(tok.hazard.complex),
        level: { value: tok.hazard.level ?? 0 },
        disable: `<p><strong>${tok.hazard.disableSkill} DC ${tok.hazard.disableDc}</strong>: ${tok.hazard.disableSummary}</p>`,
        description: `<p><strong>Stealth DC:</strong> ${tok.hazard.stealthDc}</p><p><strong>Trigger:</strong> ${tok.hazard.trigger}</p><p><strong>Effect:</strong> ${tok.hazard.effect}</p>`,
      };
      actorData.system.attributes = {
        ...(actorData.system.attributes ?? {}),
        stealth: {
          ...(actorData.system.attributes?.stealth ?? {}),
          value: Math.max(0, (tok.hazard.stealthDc ?? 10) - 10),
          details: `DC ${tok.hazard.stealthDc}`,
        },
      };
    }

    delete actorData._id;
    actorData.name = tok.name;
    actorData.folder = actorFolder.id;

    let customSrc = null;
    if (tok.customAssetPath) {
      customSrc = uploadedPaths.get(tok.customAssetPath) ?? null;
      if (!customSrc) {
        warnings.push(`Custom token PNG not found for ${tok.name}: ${tok.customAssetPath}`);
      }
    }
    if (customSrc) {
      actorData.img = customSrc;
      actorData.prototypeToken = actorData.prototypeToken ?? {};
      actorData.prototypeToken.texture = {
        ...(actorData.prototypeToken.texture ?? {}),
        src: customSrc,
      };
    }

    if (isTreasure && options.populateLoot && tok.loot) {
      await populateLootActorItems(actorData, tok.loot, env.packs, warnings);
    }

    const created = await env.createActor(actorData);
    return { created, customSrc };
  }

  // 5. Create Scene(s)
  const createdScenes = [];
  const hideMonsters = options.hideMonsters !== false;

  for (const sceneMeta of manifest.scenes) {
    const sceneRaw = decodeJson(
      entries.get(sceneMeta.sceneJsonPath),
      sceneMeta.sceneJsonPath,
    );
    const scenePayload = structuredClone(sceneRaw);
    delete scenePayload._id;
    scenePayload.folder = sceneFolder.id;

    const uploadedMap = uploadedPaths.get(sceneMeta.playerImagePath);
    if (uploadedMap) {
      scenePayload.background = {
        ...(scenePayload.background ?? {}),
        src: uploadedMap,
      };
    }

    scenePayload.notes = remappedSceneNotes(
      scenePayload.notes,
      createdJournal.id ?? createdJournal._id,
      pageIdMap,
    );

    const tokens = [];

    if (manifest._isLegacy) {
      for (const tok of scenePayload.tokens ?? []) {
        tokens.push({ ...tok, hidden: true });
      }
    } else {
      for (const hTok of manifest.hiddenTokens ?? []) {
        if (hTok.sceneId !== sceneMeta.id) continue;
        const { created, customSrc } = await createHiddenTokenActor(hTok);
        const texSrc =
          customSrc ??
          created.prototypeToken?.texture?.src ??
          created.img ??
          (hTok.tokenKind === "treasure" ? "icons/svg/chest.svg" : "icons/svg/trap.svg");
        tokens.push({
          name: hTok.name,
          actorId: created.id ?? created._id,
          actorLink: false,
          x: hTok.x,
          y: hTok.y,
          width: hTok.width ?? 1,
          height: hTok.height ?? 1,
          hidden: true,
          disposition: hTok.tokenKind === "treasure" ? 0 : -1,
          texture: { src: texSrc, scaleX: 1, scaleY: 1, tint: "#ffffff" },
          flags: {
            "crypt-and-keg": {
              tokenKind: hTok.tokenKind,
              roomId: hTok.roomId,
              stockId: hTok.stockId,
            },
          },
        });
      }

      for (const enc of manifest.encounters ?? []) {
        if (enc.sceneId !== sceneMeta.id) continue;
        for (const creature of enc.creatures ?? []) {
          const actor = await getOrCreateMonsterActor(creature);
          const texSrc =
            actor.prototypeToken?.texture?.src ??
            actor.img ??
            "icons/svg/mystery-man.svg";
          for (const pos of creature.placements ?? []) {
            tokens.push({
              name: creature.name,
              actorId: actor.id ?? actor._id,
              actorLink: false,
              x: pos.x,
              y: pos.y,
              width: actor.prototypeToken?.width ?? 1,
              height: actor.prototypeToken?.height ?? 1,
              hidden: hideMonsters,
              disposition: -1,
              texture: { src: texSrc, scaleX: 1, scaleY: 1, tint: "#ffffff" },
              flags: {
                "crypt-and-keg": {
                  tokenKind: "monster",
                  roomId: enc.roomId,
                },
              },
            });
          }
        }
      }

      for (const npc of manifest.tavernNpcs ?? []) {
        if (npc.sceneId !== sceneMeta.id) continue;
        const actor = await env.createActor({
          name: npc.name,
          type: "npc",
          folder: actorFolder.id,
          img: "icons/svg/mystery-man.svg",
          system: {
            details: {
              blurb: `${npc.role}${npc.ancestry ? ` (${npc.ancestry})` : ""}`,
              publicNotes: npc.notes ?? "",
            },
          },
          prototypeToken: {
            name: npc.name,
            actorLink: true,
            disposition: 0,
            texture: { src: "icons/svg/mystery-man.svg", scaleX: 1, scaleY: 1 },
          },
        });
        tokens.push({
          name: npc.name,
          actorId: actor.id ?? actor._id,
          actorLink: true,
          x: npc.x,
          y: npc.y,
          width: 1,
          height: 1,
          hidden: Boolean(npc.hidden),
          disposition: 0,
          texture: {
            src: "icons/svg/mystery-man.svg",
            scaleX: 1,
            scaleY: 1,
            tint: "#ffffff",
          },
          flags: {
            "crypt-and-keg": {
              tokenKind: "tavern-npc",
              kind: npc.kind,
              role: npc.role,
            },
          },
        });
      }
    }

    scenePayload.tokens = tokens;
    const createdScene = await env.createScene(scenePayload);
    createdScenes.push(createdScene);
  }

  return {
    scenes: createdScenes,
    journal: createdJournal,
    folders: { sceneFolder, journalFolder, actorFolder },
    warnings,
  };
}
