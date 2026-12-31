import {
  findUniqueFolderName,
  remappedSceneNotes,
  slugifyName,
} from "./foundryHelpers.mjs";
import {
  applyHazardOverlay,
  buildCurrencyItems,
  buildSystemLootFallback,
  buildSystemMonsterStub,
  buildTavernNpcActorData,
  generateItemLookupCandidates,
  getSystemAdapter,
  resolveFoundrySystemId,
  resolveStockSpritePath,
} from "./systemAdapters.mjs";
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
    systemId: game.system?.id ?? "pf2e",
    existingFolders: Array.from(game.folders ?? []),
    packs: Array.from(game.packs ?? []),
    async ensureDirectory(target) {
      const parts = target.split("/").filter(Boolean);
      const startIndex = parts[0] === "worlds" && parts.length >= 2 ? 2 : 0;
      let current = startIndex === 2 ? `worlds/${parts[1]}` : "";

      for (let i = startIndex; i < parts.length; i++) {
        const parentPath = current;
        const nextPath = current ? `${current}/${parts[i]}` : parts[i];
        let exists = false;
        if (parentPath && typeof FilePickerImpl.browse === "function") {
          try {
            const browsing = await FilePickerImpl.browse("data", parentPath);
            exists = Array.isArray(browsing?.dirs) && browsing.dirs.includes(nextPath);
          } catch {
            exists = false;
          }
        }
        if (!exists) {
          try {
            await FilePickerImpl.createDirectory("data", nextPath);
          } catch (err) {
            const msg = String(err?.message ?? err ?? "");
            if (!/EEXIST|already exists/i.test(msg)) {
              console.warn(`Crypt & Keg Importer: could not create directory "${nextPath}":`, err);
            }
          }
        }
        current = nextPath;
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

const EXCLUDED_ITEM_PACK_SUFFIXES = [
  "spells-srd",
  "feats-srd",
  "actionspf2e",
  "spell-effects",
  "equipment-effects",
  "feat-effects",
  "classfeatures",
  "ancestryfeatures",
  "heritages",
  "backgrounds",
  "classes",
  "ancestries",
  "deities",
  "conditionsitems",
];

function isCandidateEquipmentPack(pack) {
  if (!pack || pack.documentName !== "Item") return false;
  const col = String(pack.collection || "").toLowerCase();
  return !EXCLUDED_ITEM_PACK_SUFFIXES.some((suffix) => col.endsWith(suffix));
}

async function buildEquipmentSlugIndex(packs, adapter) {
  const orderedPacks = [];
  const seenCols = new Set();

  for (const id of adapter.equipmentPacks ?? []) {
    const pack = packs.find((p) => p.collection === id);
    if (pack && !seenCols.has(pack.collection)) {
      seenCols.add(pack.collection);
      orderedPacks.push(pack);
    }
  }
  for (const pack of packs) {
    if (isCandidateEquipmentPack(pack) && !seenCols.has(pack.collection)) {
      seenCols.add(pack.collection);
      orderedPacks.push(pack);
    }
  }

  const slugMap = new Map();
  const indexedPacks = await Promise.all(
    orderedPacks.map(async (pack) => ({
      pack,
      idx: indexSize(pack.index) > 0 ? pack.index : await pack.getIndex(),
    })),
  );

  for (const { pack, idx } of indexedPacks) {
    const values = idx?.values ? idx.values() : idx ?? [];
    for (const entry of values) {
      const slug = slugifyName(entry?.name);
      if (slug && !slugMap.has(slug)) {
        slugMap.set(slug, { pack, entry });
      }
    }
  }

  return slugMap;
}

async function populateLootActorItems(actorData, lootPayload, equipSlugMap, adapter, warnings) {
  if (!lootPayload) return;
  const items = Array.isArray(actorData.items) ? [...actorData.items] : [];
  items.push(...buildCurrencyItems(lootPayload, adapter));

  for (const item of lootPayload.items ?? []) {
    const candidates = generateItemLookupCandidates(item.name, adapter.foundrySystemId);
    let matchedDoc = null;
    let renameToOriginal = false;

    for (const candidate of candidates) {
      const hit = equipSlugMap.get(slugifyName(candidate.name));
      if (hit) {
        const doc = await hit.pack.getDocument(hit.entry._id);
        if (doc) {
          matchedDoc = doc;
          renameToOriginal = Boolean(candidate.renameToOriginal);
          break;
        }
      }
    }

    if (matchedDoc) {
      const obj = matchedDoc.toObject();
      delete obj._id;
      obj.system = obj.system ?? {};
      obj.system.quantity = item.quantity ?? 1;
      if (renameToOriginal) {
        obj.name = item.name;
        const summarySuffix = item.summary ? ` — ${item.summary}` : "";
        const prefix = `<p><em>${item.name}</em>${summarySuffix}</p>`;
        obj.system.description = obj.system.description ?? {};
        obj.system.description.value = `${prefix}${obj.system.description.value ?? ""}`;
      }
      items.push(obj);
      continue;
    }

    warnings.push(
      `Loot item "${item.name}" not found in ${adapter.foundrySystemId} equipment compendiums; listed in Journal.`,
    );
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
 * @param {{ folderName?: string; noFolder?: boolean; hideMonsters?: boolean; populateLoot?: boolean }} [options]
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

  const activeSystemId = env.systemId ?? "pf2e";
  const adapter = getSystemAdapter(activeSystemId);
  if (manifest.systemId) {
    const expectedSystem = resolveFoundrySystemId(manifest.systemId);
    if (expectedSystem !== activeSystemId) {
      warnings.push(
        `Bundle was generated for "${manifest.systemId}" but active world system is "${activeSystemId}"; adapted actors to "${activeSystemId}".`,
      );
    }
  }

  // 1. Resolve Folders (no folder, reuse/create explicit folder, or unique auto folder) & uploadDir
  const explicitFolderName = String(options.folderName || "").trim();
  const useNoFolder = Boolean(options.noFolder);
  const baseFolderName = explicitFolderName || `${manifest.title} (${manifest.seed})`;
  const existingFolders = env.existingFolders ?? [];
  const existingNamesFor = (type) =>
    existingFolders.filter((f) => f.type === type).map((f) => f.name);

  const seedPrefix = sanitizePrefix(manifest.seed);
  let uniqueSceneFolderName = null;
  let uploadDir = `worlds/${env.worldId}/crypt-and-keg/${seedPrefix}`;

  if (!useNoFolder && !explicitFolderName) {
    uniqueSceneFolderName = findUniqueFolderName(baseFolderName, existingNamesFor("Scene"));
    const suffixMatch = uniqueSceneFolderName.match(/ \((\d+)\)$/);
    uploadDir = suffixMatch
      ? `worlds/${env.worldId}/crypt-and-keg/${seedPrefix}-${suffixMatch[1]}`
      : `worlds/${env.worldId}/crypt-and-keg/${seedPrefix}`;
  }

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
    if (!res || !res.path) {
      warnings.push(
        `Failed to upload "${filename}" to "${uploadDir}" — check Foundry FilePicker permissions or console (F12).`,
      );
      console.warn("Crypt & Keg Importer upload failed:", { uploadDir, filename, res });
      return null;
    }
    uploadedPaths.set(zipPath, res.path);
    return res.path;
  };

  for (const sceneMeta of manifest.scenes) {
    await uploadPng(sceneMeta.playerImagePath);
  }
  for (const custom of manifest.customAssets ?? []) {
    await uploadPng(custom.zipPath);
  }

  const resolveOrCreateFolder = async (type) => {
    if (useNoFolder) return null;
    if (explicitFolderName) {
      const targetLower = explicitFolderName.toLowerCase();
      const found = existingFolders.find(
        (f) =>
          f.type === type &&
          String(f.name || "").trim().toLowerCase() === targetLower,
      );
      if (found) {
        return { ...found, id: found.id ?? found._id };
      }
      return await env.createFolder({ name: explicitFolderName, type });
    }
    const name =
      type === "Scene"
        ? uniqueSceneFolderName
        : findUniqueFolderName(baseFolderName, existingNamesFor(type));
    return await env.createFolder({ name, type });
  };

  const sceneFolder = await resolveOrCreateFolder("Scene");
  const journalFolder = await resolveOrCreateFolder("JournalEntry");
  const actorFolder = await resolveOrCreateFolder("Actor");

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
  journalPayload.folder = journalFolder?.id ?? null;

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
  const monsterTypes = adapter.monsterPacks;
  let equipSlugMapPromise = null;
  const getEquipSlugMap = () => {
    if (!equipSlugMapPromise) {
      equipSlugMapPromise = buildEquipmentSlugIndex(env.packs, adapter);
    }
    return equipSlugMapPromise;
  };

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
        `Monster "${creature.name}" not found in ${activeSystemId} compendiums; created placeholder NPC.`,
      );
      actorData = buildSystemMonsterStub(creature, adapter);
    }

    delete actorData._id;
    actorData.folder = actorFolder?.id ?? null;
    const created = await env.createActor(actorData);
    monsterActorCache.set(key, created);
    return created;
  }

  async function createHiddenTokenActor(tok) {
    const isTreasure = tok.tokenKind === "treasure";
    const packName = isTreasure
      ? `${MODULE_ID}.crypt-and-keg-loot`
      : `${MODULE_ID}.crypt-and-keg-hazards`;

    let actorData = adapter.useModuleStockPacks
      ? await resolveModuleStockActor(env.packs, packName, tok.stockId)
      : null;

    if (!actorData) {
      const defaultImg = resolveStockSpritePath(tok.stockId, tok.tokenKind, MODULE_ID);
      actorData = isTreasure
        ? buildSystemLootFallback(tok, defaultImg, adapter)
        : {
            name: tok.name,
            type: adapter.hazardActorType,
            img: defaultImg,
            system: { details: {} },
            prototypeToken: {
              name: tok.name,
              hidden: true,
              disposition: -1,
              texture: { src: defaultImg, scaleX: 1, scaleY: 1 },
            },
          };
    }

    // Overlay scaled hazard stats from manifest whether from compendium or fallback
    if (!isTreasure && tok.hazard) {
      applyHazardOverlay(actorData, tok, adapter);
    }

    delete actorData._id;
    actorData.name = tok.name;
    actorData.folder = actorFolder?.id ?? null;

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
      const equipSlugMap = await getEquipSlugMap();
      await populateLootActorItems(actorData, tok.loot, equipSlugMap, adapter, warnings);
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
    scenePayload.folder = sceneFolder?.id ?? null;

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
          resolveStockSpritePath(hTok.stockId, hTok.tokenKind, MODULE_ID);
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
        const actor = await env.createActor(
          buildTavernNpcActorData(npc, actorFolder?.id ?? null, adapter),
        );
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

    // Foundry VTT v14 stores scene background images on embedded Level documents
    if (uploadedMap && createdScene?.levels) {
      const levels = createdScene.levels;
      const targetLevel =
        (typeof levels.get === "function" && createdScene.initialLevel
          ? levels.get(createdScene.initialLevel)
          : null) ??
        levels.contents?.[0] ??
        Array.from(typeof levels.values === "function" ? levels.values() : levels)[0];
      if (
        targetLevel &&
        targetLevel.background?.src !== uploadedMap &&
        typeof targetLevel.update === "function"
      ) {
        await targetLevel.update({ "background.src": uploadedMap });
      }
      if (typeof createdScene.createThumbnail === "function") {
        try {
          await createdScene.createThumbnail();
        } catch {
          // Non-fatal thumbnail generation error
        }
      }
    }

    createdScenes.push(createdScene);
  }

  return {
    scenes: createdScenes,
    journal: createdJournal,
    folders: { sceneFolder, journalFolder, actorFolder },
    warnings,
  };
}
