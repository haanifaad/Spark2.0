import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, unlink, type FileHandle } from "node:fs/promises";
import { dirname, join } from "node:path";

export const BACKUP_MAGIC = Buffer.from("SPARKBK1", "ascii");
export const DEFAULT_BACKUP_CHUNK_SIZE = 4 * 1024 * 1024;
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = {
  N: 131072,
  r: 8,
  p: 1,
  keyLen: 32,
};

const MAX_HEADER_BYTES = 64 * 1024;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SCRYPT_MAXMEM = 256 * 1024 * 1024;

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
  keyLen: 32;
}

export interface BackupCryptoHeader {
  formatVersion: 1;
  kdf: "scrypt" | "raw-key";
  scrypt?: {
    salt: string;
    N: number;
    r: number;
    p: number;
    keyLen: 32;
  };
  cipher: "aes-256-gcm";
  chunkSize: number;
  createdAt: string;
}

export type BackupAuth =
  | { passphrase: string; scrypt?: Partial<ScryptParams> }
  | { key: Uint8Array };

async function deriveKeyScrypt(passphrase: string, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  return await new Promise<Buffer>((resolveKey, rejectKey) => {
    scrypt(
      passphrase,
      salt,
      params.keyLen,
      { N: params.N, r: params.r, p: params.p, maxmem: SCRYPT_MAXMEM },
      (error, derivedKey) => {
        if (error) rejectKey(error);
        else resolveKey(derivedKey);
      },
    );
  });
}

function uint32BE(value: number): Buffer {
  const buf = Buffer.allocUnsafe(4);
  buf.writeUInt32BE(value >>> 0, 0);
  return buf;
}

function uint8Buf(value: number): Buffer {
  return Buffer.from([value & 0xff]);
}

function buildChunkAad(headerBytes: Buffer, chunkIndex: number, isFinal: boolean): Buffer {
  return Buffer.concat([BACKUP_MAGIC, headerBytes, uint32BE(chunkIndex), uint8Buf(isFinal ? 1 : 0)]);
}

async function resolveAuthForEncrypt(auth: BackupAuth, chunkSize: number): Promise<{ header: BackupCryptoHeader; key: Buffer }> {
  const createdAt = new Date().toISOString();
  if ("key" in auth) {
    if (auth.key.length !== 32) {
      throw new Error("Raw backup encryption key must be 32 bytes.");
    }
    return {
      key: Buffer.from(auth.key),
      header: {
        formatVersion: 1,
        kdf: "raw-key",
        cipher: "aes-256-gcm",
        chunkSize,
        createdAt,
      },
    };
  }

  if (!auth.passphrase) {
    throw new Error("Backup passphrase cannot be empty.");
  }
  const params: ScryptParams = {
    N: auth.scrypt?.N ?? DEFAULT_SCRYPT_PARAMS.N,
    r: auth.scrypt?.r ?? DEFAULT_SCRYPT_PARAMS.r,
    p: auth.scrypt?.p ?? DEFAULT_SCRYPT_PARAMS.p,
    keyLen: 32,
  };
  const salt = randomBytes(16);
  const key = await deriveKeyScrypt(auth.passphrase, salt, params);
  return {
    key,
    header: {
      formatVersion: 1,
      kdf: "scrypt",
      scrypt: {
        salt: salt.toString("base64"),
        N: params.N,
        r: params.r,
        p: params.p,
        keyLen: 32,
      },
      cipher: "aes-256-gcm",
      chunkSize,
      createdAt,
    },
  };
}

async function resolveAuthForDecrypt(auth: BackupAuth, header: BackupCryptoHeader): Promise<Buffer> {
  if (header.formatVersion !== 1 || header.cipher !== "aes-256-gcm") {
    throw new Error("Unsupported encrypted backup format.");
  }
  if (header.kdf === "raw-key") {
    if (!("key" in auth) || auth.key.length !== 32) {
      throw new Error("This backup requires a 32-byte raw encryption key.");
    }
    return Buffer.from(auth.key);
  }
  if (!("passphrase" in auth) || !header.scrypt) {
    throw new Error("This backup requires a passphrase.");
  }
  const salt = Buffer.from(header.scrypt.salt, "base64");
  return await deriveKeyScrypt(auth.passphrase, salt, {
    N: header.scrypt.N,
    r: header.scrypt.r,
    p: header.scrypt.p,
    keyLen: 32,
  });
}

async function readExact(handle: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(buffer, offset, length - offset, position + offset);
    if (bytesRead === 0) break;
    offset += bytesRead;
  }
  return offset === length ? buffer : buffer.subarray(0, offset);
}

export async function encryptFileToBackup(
  plaintextPath: string,
  destBackupPath: string,
  auth: BackupAuth,
  options?: { chunkSize?: number },
): Promise<{ bytesWritten: number; header: BackupCryptoHeader; ciphertextSha256: string; plaintextSha256: string }> {
  const chunkSize = options?.chunkSize ?? DEFAULT_BACKUP_CHUNK_SIZE;
  if (!Number.isInteger(chunkSize) || chunkSize < 1024 || chunkSize > 64 * 1024 * 1024) {
    throw new Error(`Invalid backup chunk size: ${chunkSize}`);
  }

  const { header, key } = await resolveAuthForEncrypt(auth, chunkSize);
  const headerBytes = Buffer.from(JSON.stringify(header), "utf8");
  if (headerBytes.length > MAX_HEADER_BYTES) {
    throw new Error("Backup crypto header exceeded maximum size.");
  }

  await mkdir(dirname(destBackupPath), { recursive: true });
  const tempPath = join(dirname(destBackupPath), `.spark-bk-${process.pid}-${Date.now()}.tmp`);
  const cipherHash = createHash("sha256");
  const plainHash = createHash("sha256");
  let bytesWritten = 0;

  let outHandle: FileHandle | null = null;
  try {
    outHandle = await open(tempPath, "w");
    const prefix = Buffer.concat([BACKUP_MAGIC, uint32BE(headerBytes.length), headerBytes]);
    await outHandle.write(prefix);
    cipherHash.update(prefix);
    bytesWritten += prefix.length;

    const writeChunk = async (plainChunk: Buffer, chunkIndex: number, isFinal: boolean): Promise<void> => {
      if (plainChunk.length > 0) plainHash.update(plainChunk);
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(buildChunkAad(headerBytes, chunkIndex, isFinal));
      const encrypted = Buffer.concat([cipher.update(plainChunk), cipher.final()]);
      const tag = cipher.getAuthTag();
      const frame = Buffer.concat([
        uint32BE(chunkIndex),
        uint8Buf(isFinal ? 1 : 0),
        iv,
        tag,
        uint32BE(encrypted.length),
        encrypted,
      ]);
      await outHandle!.write(frame);
      cipherHash.update(frame);
      bytesWritten += frame.length;
    };

    let buffered = Buffer.alloc(0);
    let chunkIndex = 0;

    for await (const rawPart of createReadStream(plaintextPath, { highWaterMark: Math.min(chunkSize, 1024 * 1024) })) {
      const part = Buffer.isBuffer(rawPart) ? rawPart : Buffer.from(rawPart);
      buffered = buffered.length === 0 ? part : Buffer.concat([buffered, part]);
      while (buffered.length > chunkSize) {
        const slice = buffered.subarray(0, chunkSize);
        buffered = buffered.subarray(chunkSize);
        await writeChunk(slice, chunkIndex, false);
        chunkIndex += 1;
      }
    }

    await writeChunk(buffered, chunkIndex, true);
    await outHandle.sync();
    await outHandle.close();
    outHandle = null;

    await rename(tempPath, destBackupPath);
    return {
      bytesWritten,
      header,
      ciphertextSha256: cipherHash.digest("hex"),
      plaintextSha256: plainHash.digest("hex"),
    };
  } catch (error) {
    if (outHandle) {
      await outHandle.close().catch(() => undefined);
    }
    await unlink(tempPath).catch(() => undefined);
    throw error;
  } finally {
    key.fill(0);
  }
}

export async function decryptBackupToFile(
  srcBackupPath: string,
  destPlaintextPath: string,
  auth: BackupAuth,
): Promise<{ header: BackupCryptoHeader; plaintextSha256: string; plaintextBytes: number }> {
  await mkdir(dirname(destPlaintextPath), { recursive: true });
  const tempPath = join(dirname(destPlaintextPath), `.spark-dec-${process.pid}-${Date.now()}.tmp`);

  let inHandle: FileHandle | null = null;
  let outHandle: FileHandle | null = null;
  let key: Buffer | null = null;

  try {
    inHandle = await open(srcBackupPath, "r");
    const fileStat = await inHandle.stat();
    const totalSize = fileStat.size;

    const magicAndLen = await readExact(inHandle, BACKUP_MAGIC.length + 4, 0);
    if (magicAndLen.length < BACKUP_MAGIC.length + 4) {
      throw new Error("Encrypted backup is truncated or empty.");
    }
    const magic = magicAndLen.subarray(0, BACKUP_MAGIC.length);
    if (!timingSafeEqual(magic, BACKUP_MAGIC)) {
      throw new Error("File is not a valid Spark encrypted backup.");
    }

    const headerLen = magicAndLen.readUInt32BE(BACKUP_MAGIC.length);
    if (headerLen === 0 || headerLen > MAX_HEADER_BYTES) {
      throw new Error("Encrypted backup header length is invalid.");
    }

    let position = BACKUP_MAGIC.length + 4;
    const headerBytes = await readExact(inHandle, headerLen, position);
    if (headerBytes.length !== headerLen) {
      throw new Error("Encrypted backup header is truncated.");
    }
    position += headerLen;

    const header = JSON.parse(headerBytes.toString("utf8")) as BackupCryptoHeader;
    key = await resolveAuthForDecrypt(auth, header);

    outHandle = await open(tempPath, "w");
    const plainHash = createHash("sha256");
    let plaintextBytes = 0;
    let expectedChunkIndex = 0;
    let sawFinal = false;

    const framePrefixSize = 4 + 1 + IV_BYTES + TAG_BYTES + 4;
    while (position < totalSize) {
      if (sawFinal) {
        throw new Error("Encrypted backup contains unexpected trailing data after final chunk.");
      }

      const framePrefix = await readExact(inHandle, framePrefixSize, position);
      if (framePrefix.length < framePrefixSize) {
        throw new Error("Encrypted backup frame header is truncated.");
      }
      position += framePrefixSize;

      const chunkIndex = framePrefix.readUInt32BE(0);
      const isFinalByte = framePrefix[4];
      if (chunkIndex !== expectedChunkIndex) {
        throw new Error(`Encrypted backup chunk sequence mismatch (expected ${expectedChunkIndex}, got ${chunkIndex}).`);
      }
      if (isFinalByte !== 0 && isFinalByte !== 1) {
        throw new Error("Encrypted backup final-chunk marker is invalid.");
      }
      const isFinal = isFinalByte === 1;
      const iv = framePrefix.subarray(5, 5 + IV_BYTES);
      const tag = framePrefix.subarray(5 + IV_BYTES, 5 + IV_BYTES + TAG_BYTES);
      const cipherLen = framePrefix.readUInt32BE(5 + IV_BYTES + TAG_BYTES);
      if (cipherLen > header.chunkSize + 1024) {
        throw new Error("Encrypted backup chunk exceeds declared chunkSize.");
      }

      const ciphertext = cipherLen === 0 ? Buffer.alloc(0) : await readExact(inHandle, cipherLen, position);
      if (ciphertext.length !== cipherLen) {
        throw new Error("Encrypted backup chunk payload is truncated.");
      }
      position += cipherLen;

      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      decipher.setAAD(buildChunkAad(headerBytes, chunkIndex, isFinal));

      let plainChunk: Buffer;
      try {
        plainChunk = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      } catch {
        throw new Error("Backup decryption failed: wrong passphrase/key or tampered archive.");
      }

      if (plainChunk.length > 0) {
        await outHandle.write(plainChunk);
        plainHash.update(plainChunk);
        plaintextBytes += plainChunk.length;
      }

      expectedChunkIndex += 1;
      if (isFinal) {
        sawFinal = true;
      }
    }

    if (!sawFinal) {
      throw new Error("Encrypted backup is incomplete (missing final authenticated chunk).");
    }

    await outHandle.sync();
    await outHandle.close();
    outHandle = null;
    await inHandle.close();
    inHandle = null;

    await rename(tempPath, destPlaintextPath);
    return {
      header,
      plaintextSha256: plainHash.digest("hex"),
      plaintextBytes,
    };
  } catch (error) {
    if (outHandle) await outHandle.close().catch(() => undefined);
    if (inHandle) await inHandle.close().catch(() => undefined);
    await unlink(tempPath).catch(() => undefined);
    throw error;
  } finally {
    if (key) key.fill(0);
  }
}
