/**
 * Pure helper functions for folder naming, slugification, and note ID remapping.
 */

export function slugifyName(name) {
  return (
    String(name || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "unknown"
  );
}

/**
 * Returns a non-colliding folder name by appending `(2)`, `(3)`, etc. when
 * `baseName` already exists in `existingNames`.
 * @param {string} baseName
 * @param {string[]} existingNames
 * @returns {string}
 */
export function findUniqueFolderName(baseName, existingNames) {
  const existing = new Set(existingNames);
  if (!existing.has(baseName)) return baseName;
  let n = 2;
  while (existing.has(`${baseName} (${n})`)) {
    n++;
  }
  return `${baseName} (${n})`;
}

/**
 * Remaps `entryId` and `pageId` on Scene NoteDocument data to newly created
 * JournalEntry and JournalEntryPage IDs.
 * @param {Array<Record<string, any>>} notes
 * @param {string} journalId
 * @param {Map<string, string>} pageIdMap
 * @returns {Array<Record<string, any>>}
 */
export function remappedSceneNotes(notes, journalId, pageIdMap) {
  return (notes || []).map((note) => {
    const clone = structuredClone(note);
    clone.entryId = journalId;
    if (clone.pageId && pageIdMap.has(clone.pageId)) {
      clone.pageId = pageIdMap.get(clone.pageId);
    }
    return clone;
  });
}
