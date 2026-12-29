/**
 * Browser-safe PKZIP reader supporting Store (method 0) and Deflate (method 8)
 * using the standard Web Streams `DecompressionStream("deflate-raw")`.
 */

const MAX_UNCOMPRESSED_BYTES = 60 * 1024 * 1024;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function inflateRawBytes(compressed) {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const writePromise = (async () => {
    await writer.write(compressed);
    await writer.close();
  })();

  const readPromise = (async () => {
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_UNCOMPRESSED_BYTES) {
        throw new Error("ZIP entry exceeds maximum uncompressed size limit.");
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  })();

  const [, out] = await Promise.all([writePromise, readPromise]);
  return out;
}

function findEocdOffset(bytes) {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

function normalizeSafeZipPath(rawName) {
  const normalized = String(rawName || "").replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Unsafe ZIP entry path: ${rawName}`);
  }
  const parts = normalized.split("/");
  if (parts.some((p) => p === "..")) {
    throw new Error(`Unsafe ZIP path traversal entry: ${rawName}`);
  }
  return normalized;
}

/**
 * Extracts all entries from a PKZIP buffer into a `Map<string, Uint8Array>`.
 * @param {Uint8Array} bytes
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function readZipEntries(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    bytes = new Uint8Array(bytes);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: End of Central Directory not found.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (cdOffset + cdSize > bytes.length) {
    throw new Error("Invalid ZIP archive: Central Directory out of bounds.");
  }

  const decoder = new TextDecoder();
  const entries = new Map();

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("Invalid ZIP archive: corrupt Central Directory header.");
    }

    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const compSize = view.getUint32(cursor + 20, true);
    const uncompSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    if (cursor + 46 + nameLen + extraLen + commentLen > bytes.length) {
      throw new Error("Invalid ZIP archive: Central Directory entry out of bounds.");
    }

    const rawName = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    const name = normalizeSafeZipPath(rawName);
    if (
      name.endsWith("/") ||
      name.startsWith("__MACOSX/") ||
      name.endsWith(".DS_Store")
    ) {
      continue;
    }

    if (uncompSize > MAX_UNCOMPRESSED_BYTES) {
      throw new Error(`ZIP entry ${name} exceeds max uncompressed size (${uncompSize} bytes).`);
    }

    if (
      localHeaderOffset + 30 > bytes.length ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      throw new Error(`Invalid ZIP local header for entry: ${name}`);
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > bytes.length) {
      throw new Error(`Truncated ZIP payload for entry: ${name}`);
    }

    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);
    let payload;
    if (method === 0) {
      payload = new Uint8Array(rawSlice);
    } else if (method === 8) {
      payload = await inflateRawBytes(rawSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${name}`);
    }

    if (payload.byteLength !== uncompSize) {
      throw new Error(`ZIP size mismatch for ${name}: expected ${uncompSize}, got ${payload.byteLength}.`);
    }
    if (crc32(payload) !== expectedCrc) {
      throw new Error(`ZIP CRC-32 mismatch for ${name}.`);
    }

    entries.set(name, payload);
  }

  return entries;
}
