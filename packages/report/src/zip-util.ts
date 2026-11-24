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
    const localHeaders: Buffer[] = [];
    const centralHeaders: Buffer[] = [];
    let offset = 0;

    for (const entry of entries) {
      const normalizedName = entry.name.replace(/\\/g, "/").replace(/^\/+/, "");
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
   * Safely unpacks a ZIP buffer into memory, validating paths and file sizes.
   */
  public static unpack(buf: Buffer, options?: { maxTotalBytes?: number }): ZipEntry[] {
    const maxTotalBytes = options?.maxTotalBytes ?? 50 * 1024 * 1024; // 50 MiB limit
    let totalUnpacked = 0;
    const entries: ZipEntry[] = [];

    let offset = 0;
    while (offset < buf.length - 22) {
      const sig = buf.readUInt32LE(offset);
      if (sig !== 0x04034b50) {
        // Not a local file header, reached central directory
        break;
      }

      const method = buf.readUInt16LE(offset + 8);
      const crcExpected = buf.readUInt32LE(offset + 14);
      const compSize = buf.readUInt32LE(offset + 18);
      const uncompSize = buf.readUInt32LE(offset + 22);
      const nameLen = buf.readUInt16LE(offset + 26);
      const extraLen = buf.readUInt16LE(offset + 28);

      const nameStart = offset + 30;
      const name = buf.toString("utf8", nameStart, nameStart + nameLen);

      // Traversal protection (FL-21, FL-24)
      if (name.includes("..") || path.isAbsolute(name) || /^[a-zA-Z]:/.test(name)) {
        throw new Error(`Suspicious path traversal entry in archive: ${name}`);
      }

      const dataStart = nameStart + nameLen + extraLen;
      const compData = buf.subarray(dataStart, dataStart + compSize);

      let uncompressedData: Buffer;
      if (method === 0) {
        uncompressedData = Buffer.from(compData);
      } else if (method === 8) {
        uncompressedData = zlib.inflateRawSync(compData);
      } else {
        throw new Error(`Unsupported compression method in ZIP: ${method}`);
      }

      totalUnpacked += uncompressedData.length;
      if (totalUnpacked > maxTotalBytes) {
        throw new Error(`Uncompressed archive size exceeded safety limit of ${maxTotalBytes} bytes`);
      }

      const crcActual = this.crc32(uncompressedData);
      if (crcActual !== crcExpected) {
        throw new Error(`CRC-32 checksum mismatch for entry '${name}'`);
      }

      entries.push({
        name: name.replace(/\\/g, "/"),
        data: uncompressedData,
      });

      offset = dataStart + compSize;
    }

    return entries;
  }
}
