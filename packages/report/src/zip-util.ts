import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";

export interface ZipEntry {
  name: string; // relative posix path
  data: Buffer;
}

/**
 * Portable, pure-Node ZIP archiver and safe unpacker.
 * Enforces:
 * - Traversal protection: forbids "..", absolute paths, and Windows drive letters (FL-21, FL-24).
 * - Maximum uncompressed size quota (prevents zip bombs).
 * - CRC-32 and length integrity verification.
 */
export class SafeZip {
  private static crcTable: Uint32Array | null = null;

  private static getCrcTable(): Uint32Array {
    if (this.crcTable) return this.crcTable;
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c >>> 0;
    }
    this.crcTable = table;
    return table;
  }

  public static crc32(buf: Buffer): number {
    const table = this.getCrcTable();
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc = (crc >>> 8) ^ table[(crc ^ buf[i]!) & 0xff]!;
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  /**
   * Packs an array of entries into a standard ZIP buffer.
   */
  public static pack(entries: ZipEntry[]): Buffer {
    if (entries.length > 65535) {
      throw new Error(
        `Too many ZIP entries (${entries.length}): maximum 65535 supported`,
      );
    }
    const localHeaders: Buffer[] = [];
    const centralHeaders: Buffer[] = [];
    let offset = 0;

    const seenNames = new Set<string>();
    for (const entry of entries) {
      const normalizedName = entry.name.replace(/\\/g, "/").replace(/^\/+/, "");
      if (seenNames.has(normalizedName)) {
        throw new Error(`Duplicate archive entry path: ${normalizedName}`);
      }
      seenNames.add(normalizedName);
      const nameBuf = Buffer.from(normalizedName, "utf8");
      const uncompressed = entry.data;
      const compressed = zlib.deflateRawSync(uncompressed);
      const crc = this.crc32(uncompressed);

      // Local file header (30 bytes + name length + compressed size)
      const localHdr = Buffer.alloc(30);
      localHdr.writeUInt32LE(0x04034b50, 0); // signature
      localHdr.writeUInt16LE(20, 4); // version needed (2.0)
      localHdr.writeUInt16LE(0, 6); // general purpose bit flag
      localHdr.writeUInt16LE(8, 8); // compression method (8 = deflate)
      localHdr.writeUInt16LE(0, 10); // file time
      localHdr.writeUInt16LE(0, 12); // file date
      localHdr.writeUInt32LE(crc, 14); // crc32
      localHdr.writeUInt32LE(compressed.length, 18); // compressed size
      localHdr.writeUInt32LE(uncompressed.length, 22); // uncompressed size
      localHdr.writeUInt16LE(nameBuf.length, 26); // file name length
      localHdr.writeUInt16LE(0, 28); // extra field length

      const localRecord = Buffer.concat([localHdr, nameBuf, compressed]);
      localHeaders.push(localRecord);

      // Central directory file header (46 bytes + name length)
      const centralHdr = Buffer.alloc(46);
      centralHdr.writeUInt32LE(0x02014b50, 0); // signature
      centralHdr.writeUInt16LE(20, 4); // version made by
      centralHdr.writeUInt16LE(20, 6); // version needed
      centralHdr.writeUInt16LE(0, 8); // flags
      centralHdr.writeUInt16LE(8, 10); // compression method
      centralHdr.writeUInt16LE(0, 12); // time
      centralHdr.writeUInt16LE(0, 14); // date
      centralHdr.writeUInt32LE(crc, 16); // crc32
      centralHdr.writeUInt32LE(compressed.length, 20); // compressed size
      centralHdr.writeUInt32LE(uncompressed.length, 24); // uncompressed size
      centralHdr.writeUInt16LE(nameBuf.length, 28); // file name length
      centralHdr.writeUInt16LE(0, 30); // extra length
      centralHdr.writeUInt16LE(0, 32); // comment length
      centralHdr.writeUInt16LE(0, 34); // disk number start
      centralHdr.writeUInt16LE(0, 36); // internal file attributes
      centralHdr.writeUInt32LE(0, 38); // external file attributes
      centralHdr.writeUInt32LE(offset, 42); // relative offset of local header

      centralHeaders.push(Buffer.concat([centralHdr, nameBuf]));
      offset += localRecord.length;
    }

    const centralDirBuffer = Buffer.concat(centralHeaders);

    // End of central directory record (22 bytes)
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // signature
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // disk number with start of central directory
    eocd.writeUInt16LE(entries.length, 8); // entries on this disk
    eocd.writeUInt16LE(entries.length, 10); // total entries
    eocd.writeUInt32LE(centralDirBuffer.length, 12); // size of central directory
    eocd.writeUInt32LE(offset, 16); // offset of central directory
    eocd.writeUInt16LE(0, 20); // zip comment length

    return Buffer.concat([...localHeaders, centralDirBuffer, eocd]);
  }

  /**
   * Safely unpacks a ZIP buffer into memory, validating EOCD, Central Directory,
   * Local File Header consistency, paths, symlinks, entry count, and byte quotas.
   */
  public static unpack(
    buf: Buffer,
    options?: { maxTotalBytes?: number; maxEntries?: number },
  ): ZipEntry[] {
    const maxTotalBytes = options?.maxTotalBytes ?? 50 * 1024 * 1024; // 50 MiB limit
    const maxEntries = options?.maxEntries ?? 2000;
    let totalUnpacked = 0;
    const entries: ZipEntry[] = [];
    const seenNames = new Set<string>();

    // 1. Scan backwards for End of Central Directory (EOCD: 0x06054b50)
    if (buf.length < 22) {
      throw new Error("Corrupt ZIP or missing End of Central Directory (EOCD)");
    }
    const minEocdOffset = Math.max(0, buf.length - 65557);
    let eocdOffset = -1;
    for (let pos = buf.length - 22; pos >= minEocdOffset; pos--) {
      if (buf.readUInt32LE(pos) === 0x06054b50) {
        const commentLen = buf.readUInt16LE(pos + 20);
        if (pos + 22 + commentLen === buf.length) {
          eocdOffset = pos;
          break;
        }
      }
    }
    if (eocdOffset === -1) {
      throw new Error("Invalid ZIP: missing End of Central Directory (EOCD)");
    }

    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    const cdSize = buf.readUInt32LE(eocdOffset + 12);
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);

    if (totalEntries > maxEntries) {
      throw new Error(
        `Archive entry count (${totalEntries}) exceeds maxEntries limit (${maxEntries})`,
      );
    }
    if (cdOffset + cdSize > eocdOffset) {
      throw new Error("Corrupt ZIP central directory bounds exceed EOCD");
    }

    // 2. Parse Central Directory entries and cross-verify each against Local File Header
    let curCd = cdOffset;
    for (let idx = 0; idx < totalEntries; idx++) {
      if (curCd + 46 > cdOffset + cdSize) {
        throw new Error("Truncated ZIP central directory header");
      }
      if (buf.readUInt32LE(curCd) !== 0x02014b50) {
        throw new Error(`Corrupt ZIP central directory signature at ${curCd}`);
      }

      const cdFlags = buf.readUInt16LE(curCd + 8);
      if ((cdFlags & 0x08) !== 0) {
        throw new Error(
          "Streaming data-descriptor ZIP entries are not supported",
        );
      }
      const cdMethod = buf.readUInt16LE(curCd + 10);
      const cdCrc = buf.readUInt32LE(curCd + 16);
      const cdCompSize = buf.readUInt32LE(curCd + 20);
      const cdUncompSize = buf.readUInt32LE(curCd + 24);
      const cdNameLen = buf.readUInt16LE(curCd + 28);
      const cdExtraLen = buf.readUInt16LE(curCd + 30);
      const cdCommentLen = buf.readUInt16LE(curCd + 32);
      const extAttrs = buf.readUInt32LE(curCd + 38);
      const localHeaderOffset = buf.readUInt32LE(curCd + 42);

      if (
        curCd + 46 + cdNameLen + cdExtraLen + cdCommentLen >
        cdOffset + cdSize
      ) {
        throw new Error("Truncated ZIP central directory entry");
      }

      const cdName = buf.toString("utf8", curCd + 46, curCd + 46 + cdNameLen);
      const unixMode = (extAttrs >>> 16) & 0o170000;
      if (unixMode === 0o120000) {
        throw new Error(`Symlink entry forbidden in archive: ${cdName}`);
      }

      const normalizedEntryName = cdName.replace(/\\/g, "/");
      if (
        !normalizedEntryName ||
        normalizedEntryName.includes("\0") ||
        normalizedEntryName.split("/").some((seg) => seg === "..") ||
        normalizedEntryName.startsWith("/") ||
        path.isAbsolute(cdName) ||
        /^[a-zA-Z]:/.test(normalizedEntryName)
      ) {
        throw new Error(
          `Suspicious path traversal entry in archive: ${cdName}`,
        );
      }
      if (seenNames.has(normalizedEntryName)) {
        throw new Error(
          `Duplicate entry in ZIP archive: ${normalizedEntryName}`,
        );
      }
      seenNames.add(normalizedEntryName);

      // 3. Cross-verify Local File Header
      if (localHeaderOffset + 30 > cdOffset) {
        throw new Error(
          `Truncated ZIP local file header at offset ${localHeaderOffset}`,
        );
      }
      if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error(
          `Corrupt ZIP local file header at offset ${localHeaderOffset}`,
        );
      }
      const lfhFlags = buf.readUInt16LE(localHeaderOffset + 6);
      if ((lfhFlags & 0x08) !== 0) {
        throw new Error(
          "Streaming data-descriptor ZIP entries are not supported",
        );
      }
      const lfhMethod = buf.readUInt16LE(localHeaderOffset + 8);
      const lfhCrc = buf.readUInt32LE(localHeaderOffset + 14);
      const lfhCompSize = buf.readUInt32LE(localHeaderOffset + 18);
      const lfhUncompSize = buf.readUInt32LE(localHeaderOffset + 22);
      const lfhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const lfhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);

      const nameStart = localHeaderOffset + 30;
      const nameEnd = nameStart + lfhNameLen;
      const dataStart = nameEnd + lfhExtraLen;
      const dataEnd = dataStart + lfhCompSize;
      if (nameEnd > cdOffset || dataEnd > cdOffset) {
        throw new Error("Truncated ZIP entry payload");
      }

      const lfhName = buf.toString("utf8", nameStart, nameEnd);
      if (lfhName !== cdName) {
        throw new Error(
          `ZIP polyglot mismatch: CD name '${cdName}' != LFH name '${lfhName}'`,
        );
      }
      if (
        lfhMethod !== cdMethod ||
        lfhCrc !== cdCrc ||
        lfhCompSize !== cdCompSize ||
        lfhUncompSize !== cdUncompSize
      ) {
        throw new Error(
          `ZIP header metadata mismatch between Central Directory and Local Header for '${cdName}'`,
        );
      }

      const remainingQuota = maxTotalBytes - totalUnpacked;
      if (cdUncompSize > remainingQuota) {
        throw new Error(
          `Uncompressed archive size exceeded safety limit of ${maxTotalBytes} bytes`,
        );
      }

      const compData = buf.subarray(dataStart, dataEnd);
      let uncompressedData: Buffer;
      if (cdMethod === 0) {
        uncompressedData = Buffer.from(compData);
      } else if (cdMethod === 8) {
        try {
          uncompressedData = zlib.inflateRawSync(compData, {
            maxOutputLength: remainingQuota,
          });
        } catch (err: any) {
          throw new Error(
            `Failed to inflate ZIP entry '${cdName}' within ${maxTotalBytes}-byte quota: ${err?.message ?? err}`,
          );
        }
      } else {
        throw new Error(`Unsupported compression method in ZIP: ${cdMethod}`);
      }

      if (uncompressedData.length !== cdUncompSize) {
        throw new Error(
          `ZIP entry '${cdName}' uncompressed length mismatch: expected ${cdUncompSize}, got ${uncompressedData.length}`,
        );
      }

      totalUnpacked += uncompressedData.length;
      if (totalUnpacked > maxTotalBytes) {
        throw new Error(
          `Uncompressed archive size exceeded safety limit of ${maxTotalBytes} bytes`,
        );
      }

      const crcActual = this.crc32(uncompressedData);
      if (crcActual !== cdCrc) {
        throw new Error(`CRC-32 checksum mismatch for entry '${cdName}'`);
      }

      entries.push({
        name: normalizedEntryName,
        data: uncompressedData,
      });

      curCd += 46 + cdNameLen + cdExtraLen + cdCommentLen;
    }

    return entries;
  }
}
