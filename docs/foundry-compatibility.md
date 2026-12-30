# Crypt & Keg — Foundry VTT v14 Bundle & Compatibility Specification

**Schema Version:** `1.0`  
**Target Platform:** Foundry VTT v14 (`pf2e`, `sf2e`, `dnd5e`, `pf1`, `D35E`, `sfrpg`)

This document defines the `.zip` archive layout and `<seed>-crypt-and-keg-manifest.json` contract used by **Crypt & Keg** and the **`crypt-and-keg-importer`** Foundry VTT v14 module. Any external battlemap generator, script, or Foundry module that follows this specification is 100% compatible with the one-stop importer.

---

## 1. `.zip` Archive Layout

Every Crypt & Keg export `.zip` uses a sanitized lowercase seed prefix (`<seed>`, matching `/^[a-z0-9-]+$/`, max 40 chars).

### Required Files
- `<seed>-crypt-and-keg-manifest.json` — Master manifest (`schemaVersion: "1.0"`).
- `<seed>-foundry-journal.json` (or `<seed>-tavern-journal.json`) — Foundry v14 `JournalEntry` JSON containing overview and per-room `pages[]`.
- For each scene in `manifest.scenes[]`:
  - `sceneJsonPath` (e.g., `<seed>-foundry-scene.json` or `<seed>-ground-foundry-scene.json`) — Foundry v14 `Scene` JSON (`walls`, `lights`, `notes`, `grid`, `width`, `height`).
  - `playerImagePath` (e.g., `<seed>-battlemap-player.png`) — Clean player-facing map image.

### Optional / Backward-Compatibility Files
- `custom-assets/<assetId>.png` — Custom PNG token/trap/loot artwork referenced by `manifest.hiddenTokens[].customAssetPath` and listed in `manifest.customAssets[]`.
- `<seed>-battlemap.dd2vtt` — Universal VTT v0.3 export for `FVTT-DD-Import`.
- `<seed>-battlemap-gm.png` — Annotated GM reference map.
- `<seed>-place-map-notes-v14.js` & `<seed>-IMPORT-README.txt` — Zero-module fallback utilities.

---

## 2. `<seed>-crypt-and-keg-manifest.json` Schema (`1.0`)

```json
{
  "schemaVersion": "1.0",
  "mode": "dungeon",
  "systemId": "pf2e",
  "systemName": "Pathfinder 2e",
  "currencyUnit": "gp",
  "resolvedSettingStyle": "fantasy_tavern",
  "title": "The Whispering Ossuary",
  "seed": "ossuary-77",
  "partyLevel": 5,
  "partySize": 4,
  "scenes": [
    {
      "id": "dungeon",
      "label": "The Whispering Ossuary",
      "sceneJsonPath": "ossuary-77-foundry-scene.json",
      "playerImagePath": "ossuary-77-battlemap-player.png",
      "gmImagePath": "ossuary-77-battlemap-gm.png",
      "width": 3500,
      "height": 2800,
      "gridSizePx": 140
    }
  ],
  "journalPath": "ossuary-77-foundry-journal.json",
  "encounters": [
    {
      "roomId": 3,
      "sceneId": "dungeon",
      "severity": "moderate",
      "creatures": [
        {
          "creatureId": "skeleton-guard",
          "name": "Skeleton Guard",
          "level": -1,
          "count": 2,
          "traits": ["Mindless", "Skeleton", "Undead"],
          "role": "soldier",
          "placements": [
            { "x": 1400, "y": 980 },
            { "x": 1540, "y": 980 }
          ]
        }
      ]
    }
  ],
  "tavernNpcs": [],
  "hiddenTokens": [
    {
      "id": "AbCdEf1234567890",
      "sceneId": "dungeon",
      "roomId": 3,
      "tokenKind": "trap",
      "stockId": "scything-blades",
      "name": "Trap: Scything Wall Blades (DC 18)",
      "x": 1260,
      "y": 980,
      "width": 1,
      "height": 1,
      "hidden": true,
      "hazard": {
        "name": "Scything Wall Blades",
        "level": 2,
        "complex": false,
        "xpValue": 40,
        "traits": ["Mechanical", "Trap"],
        "stealthDc": 18,
        "disableSkill": "Thievery",
        "disableDc": 18,
        "disableSummary": "Jam the counterweight mechanism inside the wall groove.",
        "trigger": "A creature steps on a recessed pressure flagstone.",
        "effect": "Concealed wall slits sweep steel blades across the passage."
      }
    },
    {
      "id": "ZyXwVu0987654321",
      "sceneId": "dungeon",
      "roomId": 3,
      "tokenKind": "treasure",
      "stockId": "chest",
      "name": "Treasure: Room 3 (45 gp)",
      "x": 1680,
      "y": 1120,
      "width": 1,
      "height": 1,
      "hidden": true,
      "customAssetPath": "custom-assets/my-gilded-chest.png",
      "loot": {
        "containerDescription": "Iron-bound oak chest",
        "totalValueGp": 45,
        "currency": { "pp": 0, "gp": 25, "sp": 100, "cp": 0 },
        "items": [
          {
            "name": "Minor Healing Potion",
            "level": 1,
            "quantity": 2,
            "unitPriceGp": 4,
            "category": "consumable",
            "subcategory": "potion",
            "summary": "Restores 1d8 HP."
          }
        ]
      }
    }
  ],
  "customAssets": [
    {
      "assetId": "my-gilded-chest",
      "zipPath": "custom-assets/my-gilded-chest.png",
      "kind": "treasure"
    }
  ]
}
```

---

## 3. Field & Contract Rules

### Token Policy
The importer creates Foundry `TokenDocument`s **only** for:
1. **Loot Actors** (`hiddenTokens[]` with `tokenKind: "treasure"`, **always** `hidden: true`)
2. **Traps / Hazards** (`hiddenTokens[]` with `tokenKind: "trap"`, **always** `hidden: true`)
3. **Monsters** (`encounters[].creatures[].placements[]`, `hidden` controlled by the GM's import checkbox, default `true`)
4. **Tavern Staff & Patrons** (`tavernNpcs[]`, `hidden: false`, `actorLink: true`)

Normal baked-in map furniture (`table`, `bookshelf`, `pillar`, etc.) is rendered directly into `playerImagePath` and is **never** spawned as tokens.

### Coordinates & Units
- All `x`, `y` coordinates in `encounters[].creatures[].placements[]`, `tavernNpcs[]`, `hiddenTokens[]`, and `scene.notes[]` are in **pixels** relative to `(0, 0)` top-left of the target Scene (`padding: 0`).
- `width` and `height` on tokens are in **grid squares** (typically `1`).

### `stockId` Conventions
The importer resolves `hiddenTokens[].stockId` against its built-in compendium packs (`crypt-and-keg-importer.crypt-and-keg-loot` and `crypt-and-keg-importer.crypt-and-keg-hazards`) by matching `flags["crypt-and-keg"].stockId` or slugified actor name:
- **Loot `stockId`s:** `chest`, `strongbox`, `reliquary`, `sarcophagus`, `pack_stash`, `crate`, `barrel` (any `loot_container` prop kind).
- **Hazard `stockId`s:** Slugified hazard IDs from `pf2e-data/hazards.json` (e.g., `scything-blades`, `poisoned-dart-gallery`, `whispering-sepulcher-haunt`, `hidden-pit-trap`).
- **Custom Artwork Override:** If `customAssetPath` is present and exists in the `.zip`, it overrides the compendium actor's default sprite on both the created world Actor and placed Token.

### Multi-System Support & Compendium Lookup
Crypt & Keg exports `systemId` (`"pf2e" | "pf1e" | "dnd35e" | "dnd5e" | "dnd55e" | "sf1e" | "sf2e"`), `systemName`, `currencyUnit` (`"gp"`, `"credits"`, `"upbs"`), and `resolvedSettingStyle` (`"fantasy_tavern"` | `"sci_fi_cantina"`).

During import, the module inspects the active Foundry world (`game.system.id`) and adapts Actor types, compendium lookups, currency items, and Tavern/Cantina NPC sheets accordingly:

| Crypt & Keg `systemId` | Foundry `game.system.id` | Loot / Hazard Actor Types | Prioritized Compendiums |
|---|---|---|---|
| `pf2e` | `pf2e` | `loot` / `hazard` | `pf2e.pathfinder-monster-core`, `pf2e.pathfinder-bestiary`, `pf2e.equipment-srd` |
| `sf2e` | `sf2e` | `loot` / `hazard` | `sf2e.alien-core`, `sf2e.starfinder-alien-core`, `sf2e.equipment` |
| `dnd5e`, `dnd55e` | `dnd5e` | `npc` / `npc` | `dnd5e.monsters`, `dnd5e.actors24`, `dnd5e.items` |
| `pf1e` | `pf1` | `npc` / `npc` | `pf1.monsters`, `pf1.bestiary`, `pf1.items` |
| `dnd35e` | `D35E` | `npc` / `npc` | `D35E.bestiary`, `D35E.items` |
| `sf1e` | `sfrpg` | `npc` / `hazard` | `sfrpg.alien-archives`, `sfrpg.equipment` |

If `manifest.systemId` differs from the active Foundry world system, the importer adapts actors to the active world's schema and logs a warning. If no compendium match exists for a monster, a minimal `npc` placeholder (carrying `cr` / `level` and `ratingLabel`) is created and a warning is logged.

### Legacy `.zip` Fallback
If a `.zip` does not contain `*-crypt-and-keg-manifest.json`, the importer falls back to detecting `*-foundry-scene.json`, `*-foundry-journal.json`, and `*-battlemap-player.png`, importing the scene, journal, remapped notes, and any embedded `scene.tokens` (forced `hidden: true`).
