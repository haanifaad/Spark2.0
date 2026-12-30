export const ENCRYPTED_SECRET_PREFIX = 'enc:safeStorage:v1:';

export interface SecretCodec {
  isAvailable: () => boolean;
  encrypt: (plain: string) => string;
  decrypt: (cipherText: string) => string;
}

export interface ElectronSafeStorageLike {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

export function isEncryptedSecret(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_SECRET_PREFIX);
}

export function createElectronSafeStorageCodec(safeStorage: ElectronSafeStorageLike): SecretCodec {
  return {
    isAvailable: () => {
      try {
        return safeStorage.isEncryptionAvailable();
      } catch {
        return false;
      }
    },
    encrypt: (plain: string) => safeStorage.encryptString(plain).toString('base64'),
    decrypt: (cipherText: string) => safeStorage.decryptString(Buffer.from(cipherText, 'base64')),
  };
}

export function encryptSecret(value: string, codec?: SecretCodec): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return '';
  if (isEncryptedSecret(trimmed)) return trimmed;
  if (!codec || !codec.isAvailable()) return trimmed;
  const cipher = codec.encrypt(trimmed);
  return `${ENCRYPTED_SECRET_PREFIX}${cipher}`;
}

export function decryptSecret(
  stored: string,
  codec?: SecretCodec,
): { value: string; needsMigration: boolean; decryptFailed: boolean } {
  const raw = typeof stored === 'string' ? stored.trim() : '';
  if (!raw) {
    return { value: '', needsMigration: false, decryptFailed: false };
  }
  if (!isEncryptedSecret(raw)) {
    return {
      value: raw,
      needsMigration: Boolean(codec && codec.isAvailable()),
      decryptFailed: false,
    };
  }
  if (!codec || !codec.isAvailable()) {
    return { value: '', needsMigration: false, decryptFailed: true };
  }
  try {
    const payload = raw.slice(ENCRYPTED_SECRET_PREFIX.length);
    return {
      value: codec.decrypt(payload),
      needsMigration: false,
      decryptFailed: false,
    };
  } catch {
    return { value: '', needsMigration: false, decryptFailed: true };
  }
}
