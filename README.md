# Crypt & Keg Importer (Foundry VTT v14)

One-stop `.zip` importer for **Crypt & Keg** dungeons, multi-level taverns, and sci-fi cantinas in **Foundry VTT v14** (supporting **PF2e**, **SF2e**, **D&D 5e / 2024**, **PF1e**, **D&D 3.5e**, and **SF1e**).

## Features

- **One-Click `.zip` Upload:** Adds **Import Crypt & Keg (.zip)** to the Scenes sidebar header.
- **Complete Scene Assembly:** Uploads player map PNGs and custom token PNGs into `worlds/<worldId>/crypt-and-keg/<seed>/`, builds walls, secret doors (`door: 2`), locked doors (`ds: 2`), lights, and linked `NoteDocument` pins.
- **Organized Folders:** Groups each import's Scenes, Journal Entry, and Actors into dedicated non-colliding Folders.
- **Multi-System Compendium Resolution:** Resolves encounter creatures from installed system compendiums (`pf2e`, `sf2e`, `dnd5e`, `pf1`, `D35E`, `sfrpg`) without duplicating compendium entries, and adapts loot/hazard/NPC schemas to the active Foundry world.
- **Hidden Traps & Loot:** Ships built-in stock `crypt-and-keg-loot` and `crypt-and-keg-hazards` compendium templates (with PF2e pack support and cross-system fallback) plus stock sprites, placing all trap and loot tokens with `hidden: true`.
- **Tavern & Cantina Staff/Patrons:** Places named innkeepers/bartenders, staff, and patrons as `npc` tokens on their respective floors (preserving demeanor, social DCs, and notes).
- **Stretch Goal — Loot Population:** Optional checkbox to populate created `loot` actors with rolled currency and matched `pf2e.equipment-srd` items.

## Install in Foundry VTT v14

1. Open Foundry VTT v14 Setup → **Add-on Modules** → **Install Module**.
2. Paste the **Manifest URL** into the box at the bottom and click **Install**:
   ```text
   https://raw.githubusercontent.com/wonsnot/cryptandkegimporter/main/module.json
   ```
   *(Use the `raw.githubusercontent.com` URL above — not the GitHub `/blob/main/module.json` web page link.)*
3. Launch your world, go to **Game Settings → Manage Modules**, and enable **Crypt & Keg Importer**.
4. Open the **Scenes** sidebar and click **Import Crypt & Keg (.zip)**.

### Quick Links
- **Module Repository:** https://github.com/wonsnot/cryptandkegimporter
- **Manifest URL:** `https://raw.githubusercontent.com/wonsnot/cryptandkegimporter/main/module.json`
- **Direct ZIP Download:** https://github.com/wonsnot/cryptandkegimporter/archive/refs/heads/main.zip
- **Crypt & Keg Generator:** https://github.com/wonsnot/cryptandkeg

## Building from Source (Developers)

1. From the Crypt & Keg repository root, sync stock sprites and generate compendium source JSONs:
   ```bash
   node --experimental-strip-types scripts/build-foundry-module.ts
   ```
2. **Required before installing in Foundry:** Compile the LevelDB compendium packs using Foundry's CLI (`@foundryvtt/foundryvtt-cli`):
   ```bash
   fvtt package workon crypt-and-keg-importer --type Module
   fvtt package pack crypt-and-keg-loot --in packs-src/loot --out packs/crypt-and-keg-loot
   fvtt package pack crypt-and-keg-hazards --in packs-src/hazards --out packs/crypt-and-keg-hazards
   ```
3. Copy or symlink `foundry-module/crypt-and-keg-importer` into your Foundry `Data/modules/` directory and enable **Crypt & Keg Importer** in your Foundry v14 world.

## Compatibility Specification

See [docs/foundry-compatibility.md](docs/foundry-compatibility.md) for the full `.zip` and `crypt-and-keg-manifest.json` (`1.0`) specification.
