import { importCryptAndKegZip } from "./importer.mjs";

function escapeHtmlAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function openImportDialog() {
  const DialogV2 = foundry.applications.api.DialogV2;

  const existingFolderNames = Array.from(
    new Set(
      Array.from(game.folders ?? [])
        .filter((f) => ["Scene", "JournalEntry", "Actor"].includes(f.type))
        .map((f) => String(f.name || "").trim())
        .filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b));

  const datalistOptions = existingFolderNames
    .map((name) => `<option value="${escapeHtmlAttr(name)}"></option>`)
    .join("");

  const content = `
    <div style="display:flex;flex-direction:column;gap:10px;">
      <p style="margin:0;font-size:13px;">
        Select a <strong>Crypt &amp; Keg</strong> <code>.zip</code> bundle (dungeon or multi-floor tavern)
        to import scenes, walls, secret/locked doors, lights, linked journal &amp; map notes,
        compendium monsters, and hidden trap/loot tokens.
      </p>
      <label>
        <strong>1. Crypt &amp; Keg Export (.zip)</strong><br/>
        <input type="file" name="zipFile" accept=".zip,application/zip" required />
      </label>
      <label>
        <strong>2. Folder Name (optional)</strong><br/>
        <input type="text" name="folderName" list="ck-existing-folders" placeholder="Auto: Title (Seed) — or pick/type existing folder" style="width:100%;" />
        <datalist id="ck-existing-folders">${datalistOptions}</datalist>
      </label>
      <label style="display:flex;align-items:center;gap:6px;">
        <input type="checkbox" name="noFolder" />
        <span>No folder (import directly to top level)</span>
      </label>
      <label style="display:flex;align-items:center;gap:6px;">
        <input type="checkbox" name="hideMonsters" checked />
        <span>Hide monster tokens on import</span>
      </label>
      <label style="display:flex;align-items:center;gap:6px;">
        <input type="checkbox" name="populateLoot" />
        <span>Populate loot actors with rolled currency &amp; PF2e equipment (stretch)</span>
      </label>
    </div>
  `;

  await DialogV2.prompt({
    window: { title: "Import Crypt & Keg (.zip)" },
    content,
    render: (_event, dialog) => {
      const folderInput = dialog.element.querySelector('input[name="folderName"]');
      const noFolderCheckbox = dialog.element.querySelector('input[name="noFolder"]');
      if (folderInput && noFolderCheckbox) {
        const syncState = () => {
          folderInput.disabled = noFolderCheckbox.checked;
        };
        noFolderCheckbox.addEventListener("change", syncState);
        syncState();
      }
    },
    ok: {
      label: "Import Bundle",
      callback: async (_event, _button, dialog) => {
        const fileInput = dialog.element.querySelector('input[name="zipFile"]');
        const file = fileInput?.files?.[0];
        if (!file) {
          return ui.notifications.warn("Please select a Crypt & Keg .zip file.");
        }

        const noFolder = Boolean(
          dialog.element.querySelector('input[name="noFolder"]')?.checked,
        );
        const folderName = String(
          dialog.element.querySelector('input[name="folderName"]')?.value || "",
        ).trim();
        const hideMonsters = Boolean(
          dialog.element.querySelector('input[name="hideMonsters"]')?.checked,
        );
        const populateLoot = Boolean(
          dialog.element.querySelector('input[name="populateLoot"]')?.checked,
        );

        ui.notifications.info("Importing Crypt & Keg bundle...");
        try {
          const result = await importCryptAndKegZip(file, {
            noFolder,
            folderName: noFolder ? undefined : (folderName || undefined),
            hideMonsters,
            populateLoot,
          });
          const msg = `Imported ${result.scenes.length} scene(s) and journal "${result.journal.name}".`;
          ui.notifications.info(msg);
          if (result.warnings.length > 0) {
            ui.notifications.warn(
              `Crypt & Keg import completed with ${result.warnings.length} warning(s) — check console (F12).`,
            );
            console.warn("Crypt & Keg Importer warnings:", result.warnings);
          }
        } catch (err) {
          console.error("Crypt & Keg Importer failed:", err);
          ui.notifications.error(`Crypt & Keg import failed: ${err.message}`);
        }
      },
    },
  });
}

Hooks.on("renderSceneDirectory", (_app, html) => {
  if (!game.user?.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const actions =
    root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
  if (!actions || actions.querySelector(".ck-import-btn")) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ck-import-btn";
  btn.innerHTML = `<i class="fas fa-file-import"></i> Import Crypt &amp; Keg (.zip)`;
  btn.addEventListener("click", () => openImportDialog());
  actions.appendChild(btn);
});
