# Crypt & Keg Importer (Foundry VTT v14)

One-stop `.zip` importer for **Crypt & Keg** dungeons and multi-level taverns in **Foundry VTT v14** (Pathfinder 2e).

## Features

- **One-Click `.zip` Upload:** Adds **Import Crypt & Keg (.zip)** to the Scenes sidebar header.
- **Complete Scene Assembly:** Uploads player map PNGs and custom token PNGs into `worlds/<worldId>/crypt-and-keg/<seed>/`, builds walls, secret doors (`door: 2`), locked doors (`ds: 2`), lights, and linked `NoteDocument` pins.
- **Organized Folders:** Groups each import's Scenes, Journal Entry, and Actors into dedicated non-colliding Folders.
- **PF2e Compendium Monsters:** Resolves encounter creatures from installed PF2e Bestiary / Monster Core compendiums without duplicating compendium entries.
- **Hidden Traps & Loot:** Ships built-in stock `crypt-and-keg-loot` and `crypt-and-keg-hazards` compendium templates with stock sprites, placing all trap and loot tokens with `hidden: true`.
- **Tavern Staff & Patrons:** Places named innkeepers, staff, and patrons as `npc` tokens on their respective tavern floors.
- **Stretch Goal — Loot Population:** Optional checkbox to populate created `loot` actors with rolled currency and matched `pf2e.equipment-srd` items.

## Installation & Building Compendiums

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
3. Copy or symlink `foundry-module/crypt-and-keg-importer` into your Foundry `Data/modules/` directory and enable **Crypt & Keg Importer** in your PF2e world.

## Compatibility Specification

See [docs/foundry-compatibility.md](../../docs/foundry-compatibility.md) for the full `.zip` and `crypt-and-keg-manifest.json` (`1.0`) specification.
