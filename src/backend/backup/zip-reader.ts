import { mkdir, open, writeFile, type FileHandle } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import { crc32 } from "node:zlib";

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const END_SIG = 0x06054b50;
const ZIP64_END_SIG = 0x06064b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EXTRA_ID = 0x0001;
const UINT16_MAX = 0xffff;
const UINT32_MAX = 0xffffffff;

export interface ZipCentralEntry {
  name: string;
  compressionMethod: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function assertSafeZipEntryName(name: string): void {
  if (!name || name.includes("\0") || name.includes("\\") || name.startsWith("/") || isAbsolute(name)) {
    throw new Error(`Unsafe ZIP entry name: ${name}`);
  }
  const segments = name.split("/");
  if (segments.some((segment) => segment === "..")) {
    throw new Error(`Zip-slip path traversal rejected: ${name}`);
  }
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.allocUnsafe(length);
  let read = 0;
  while (read < length) {
    const { bytesRead } = await handle.read(buf, read, length - read, position + read);
    if (bytesRead === 0) break;
    read += bytesRead;
  }
  if (read !== length) {
    throw new Error("Unexpected EOF while reading backup ZIP archive.");
  }
  return buf;
}

function parseZip64Extra(
  extra: Buffer,
  needUncompressed: boolean,
  needCompressed: boolean,
  needOffset: boolean,
): { uncompressedSize?: number; compressedSize?: number; localHeaderOffset?: number } {
  let cursor = 0;
  while (cursor + 4 <= extra.length) {
    const headerId = extra.readUInt16LE(cursor);
    const dataSize = extra.readUInt16LE(cursor + 2);
    cursor += 4;
    if (headerId === ZIP64_EXTRA_ID) {
      let inner = cursor;
      const out: { uncompressedSize?: number; compressedSize?: number; localHeaderOffset?: number } = {};
      if (needUncompressed && inner + 8 <= cursor + dataSize) {
        out.uncompressedSize = Number(extra.readBigUInt64LE(inner));
        inner += 8;
      }
      if (needCompressed && inner + 8 <= cursor + dataSize) {
        out.compressedSize = Number(extra.readBigUInt64LE(inner));
        inner += 8;
      }
      if (needOffset && inner + 8 <= cursor + dataSize) {
        out.localHeaderOffset = Number(extra.readBigUInt64LE(inner));
      }
      return out;
    }
    cursor += dataSize;
  }
  return {};
}

export class BackupZipReader {
  private constructor(
    private readonly handle: FileHandle,
    readonly entries: ReadonlyMap<string, ZipCentralEntry>,
  ) {}

  static async open(zipPath: string): Promise<BackupZipReader> {
    const handle = await open(zipPath, "r");
    try {
      const { size } = await handle.stat();
      if (size < 22) {
        throw new Error("Archive is too small to be a valid ZIP file.");
      }
      const tailLen = Math.min(size, 65_557);
      const tailStart = size - tailLen;
      const tail = await readAt(handle, tailStart, tailLen);

      let eocdOffsetInTail = -1;
      for (let i = tail.length - 22; i >= 0; i -= 1) {
        if (tail.readUInt32LE(i) === END_SIG) {
          eocdOffsetInTail = i;
          break;
        }
      }
      if (eocdOffsetInTail < 0) {
        throw new Error("Invalid ZIP archive: End of Central Directory not found.");
      }

      const eocdAbs = tailStart + eocdOffsetInTail;
      let totalEntries = tail.readUInt16LE(eocdOffsetInTail + 10);
      let cdSize = tail.readUInt32LE(eocdOffsetInTail + 12);
      let cdOffset = tail.readUInt32LE(eocdOffsetInTail + 16);

      if (eocdAbs >= 20 && (totalEntries === UINT16_MAX || cdSize === UINT32_MAX || cdOffset === UINT32_MAX)) {
        const locator = await readAt(handle, eocdAbs - 20, 20);
        if (locator.readUInt32LE(0) === ZIP64_LOCATOR_SIG) {
          const zip64EocdOffset = Number(locator.readBigUInt64LE(8));
          const zip64Eocd = await readAt(handle, zip64EocdOffset, 56);
          if (zip64Eocd.readUInt32LE(0) !== ZIP64_END_SIG) {
            throw new Error("Invalid ZIP64 End of Central Directory.");
          }
          totalEntries = Number(zip64Eocd.readBigUInt64LE(32));
          cdSize = Number(zip64Eocd.readBigUInt64LE(40));
          cdOffset = Number(zip64Eocd.readBigUInt64LE(48));
        }
      }

      const cdBuffer = await readAt(handle, cdOffset, cdSize);
      const entries = new Map<string, ZipCentralEntry>();
      let cursor = 0;
      for (let count = 0; count < totalEntries; count += 1) {
        if (cursor + 46 > cdBuffer.length || cdBuffer.readUInt32LE(cursor) !== CENTRAL_SIG) {
          throw new Error("Corrupt ZIP central directory entry.");
        }
        const compressionMethod = cdBuffer.readUInt16LE(cursor + 10);
        const crc = cdBuffer.readUInt32LE(cursor + 16);
        let compressedSize = cdBuffer.readUInt32LE(cursor + 20);
        let uncompressedSize = cdBuffer.readUInt32LE(cursor + 24);
        const nameLen = cdBuffer.readUInt16LE(cursor + 28);
        const extraLen = cdBuffer.readUInt16LE(cursor + 30);
        const commentLen = cdBuffer.readUInt16LE(cursor + 32);
        let localHeaderOffset = cdBuffer.readUInt32LE(cursor + 42);

        const nameStart = cursor + 46;
        const name = cdBuffer.subarray(nameStart, nameStart + nameLen).toString("utf8");
        assertSafeZipEntryName(name);
        const extra = cdBuffer.subarray(nameStart + nameLen, nameStart + nameLen + extraLen);

        if (uncompressedSize === UINT32_MAX || compressedSize === UINT32_MAX || localHeaderOffset === UINT32_MAX) {
          const z64 = parseZip64Extra(
            extra,
            uncompressedSize === UINT32_MAX,
            compressedSize === UINT32_MAX,
            localHeaderOffset === UINT32_MAX,
          );
          if (z64.uncompressedSize !== undefined) uncompressedSize = z64.uncompressedSize;
          if (z64.compressedSize !== undefined) compressedSize = z64.compressedSize;
          if (z64.localHeaderOffset !== undefined) localHeaderOffset = z64.localHeaderOffset;
        }

        entries.set(name, {
          name,
          compressionMethod,
          crc32: crc >>> 0,
          compressedSize,
          uncompressedSize,
          localHeaderOffset,
        });
        cursor = nameStart + nameLen + extraLen + commentLen;
      }

      return new BackupZipReader(handle, entries);
    } catch (error) {
      await handle.close().catch(() => undefined);
      throw error;
    }
  }

  async readEntryBytes(name: string, maxBytes = 64 * 1024 * 1024): Promise<Buffer> {
    const entry = this.entries.get(name);
    if (!entry) {
      throw new Error(`Missing ZIP entry: ${name}`);
    }
    if (entry.compressionMethod !== 0) {
      throw new Error(`Unsupported ZIP compression method (${entry.compressionMethod}) for ${name}.`);
    }
    if (entry.uncompressedSize > maxBytes) {
      throw new Error(`ZIP entry ${name} exceeds size limit (${entry.uncompressedSize} bytes).`);
    }

    const localHeader = await readAt(this.handle, entry.localHeaderOffset, 30);
    if (localHeader.readUInt32LE(0) !== LOCAL_SIG) {
      throw new Error(`Invalid ZIP local header for ${name}.`);
    }
    const localNameLen = localHeader.readUInt16LE(26);
    const localExtraLen = localHeader.readUInt16LE(28);
    const dataOffset = entry.localHeaderOffset + 30 + localNameLen + localExtraLen;
    const data = entry.uncompressedSize === 0 ? Buffer.alloc(0) : await readAt(this.handle, dataOffset, entry.uncompressedSize);
    const actualCrc = crc32(data) >>> 0;
    if (actualCrc !== entry.crc32) {
      throw new Error(`CRC32 mismatch on ZIP entry ${name}.`);
    }
    return data;
  }

  async extractEntryToFile(name: string, destPath: string): Promise<number> {
    const entry = this.entries.get(name);
    if (!entry) {
      throw new Error(`Missing ZIP entry: ${name}`);
    }
    if (entry.compressionMethod !== 0) {
      throw new Error(`Unsupported ZIP compression method (${entry.compressionMethod}) for ${name}.`);
    }

    const localHeader = await readAt(this.handle, entry.localHeaderOffset, 30);
    if (localHeader.readUInt32LE(0) !== LOCAL_SIG) {
      throw new Error(`Invalid ZIP local header for ${name}.`);
    }
    const localNameLen = localHeader.readUInt16LE(26);
    const localExtraLen = localHeader.readUInt16LE(28);
    const dataOffset = entry.localHeaderOffset + 30 + localNameLen + localExtraLen;

    await mkdir(dirname(destPath), { recursive: true });
    if (entry.uncompressedSize <= 16 * 1024 * 1024) {
      const data = await this.readEntryBytes(name);
      await writeFile(destPath, data);
      return data.length;
    }

    const outHandle = await open(destPath, "w");
    try {
      const chunkSize = 1024 * 1024;
      let remaining = entry.uncompressedSize;
      let cursor = dataOffset;
      let runningCrc = 0;
      while (remaining > 0) {
        const toRead = Math.min(remaining, chunkSize);
        const chunk = await readAt(this.handle, cursor, toRead);
        runningCrc = crc32(chunk, runningCrc);
        await outHandle.write(chunk);
        cursor += toRead;
        remaining -= toRead;
      }
      if ((runningCrc >>> 0) !== entry.crc32) {
        throw new Error(`CRC32 mismatch on ZIP entry ${name}.`);
      }
      await outHandle.sync();
      return entry.uncompressedSize;
    } finally {
      await outHandle.close();
    }
  }

  async close(): Promise<void> {
    await this.handle.close();
  }
}
