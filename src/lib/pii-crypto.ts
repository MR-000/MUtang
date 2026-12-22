import crypto from 'crypto';

const CIPHER_PREFIX = 'enc:v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function getEncryptionKey(): Buffer {
  const raw = process.env.PII_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new Error('PII_ENCRYPTION_KEY environment variable is not configured.');
  }
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error('PII_ENCRYPTION_KEY must be a 64-character hex string (32 bytes).');
  }
  return Buffer.from(raw, 'hex');
}

export function isEncryptedPii(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(CIPHER_PREFIX);
}

/**
 * 민감 개인정보(신분증 번호, 전화번호, GCash 번호)를 AES-256-GCM 으로 암호화합니다.
 * 이미 암호화된 값(enc:v1:...)은 이중 암호화를 방지하기 위해 그대로 반환합니다.
 */
export function encryptPii(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (isEncryptedPii(trimmed)) return trimmed;

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${CIPHER_PREFIX}${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * AES-256-GCM 으로 암호화된 개인정보를 복호화합니다.
 * 레거시 평문(enc:v1: 미포함)은 하위 호환을 위해 그대로 반환합니다.
 * 복호화 실패 시 암호문 원문이 노출되지 않도록 null 을 반환합니다.
 */
export function decryptPii(value: string | null | undefined): string | null {
  if (value === null || value === undefined || typeof value !== 'string') return null;
  if (!value) return null;
  if (!isEncryptedPii(value)) return value;

  try {
    const parts = value.slice(CIPHER_PREFIX.length).split(':');
    if (parts.length !== 3) return null;

    const [ivB64, authTagB64, cipherB64] = parts;
    if (!ivB64 || !authTagB64 || !cipherB64) return null;

    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const ciphertext = Buffer.from(cipherB64, 'base64');

    if (iv.length !== IV_LENGTH || authTag.length !== 16) return null;

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch (err) {
    console.error('[pii-crypto] 복호화 실패:', err instanceof Error ? err.message : 'unknown');
    return null;
  }
}

/**
 * 전화번호/GCash 번호를 복호화 후 가운데를 가림 처리합니다.
 * 예: 09171234567 -> 0917-***-4567
 */
export function maskPhone(value: string | null | undefined): string | null {
  const plain = decryptPii(value);
  if (!plain) return null;
  const trimmed = plain.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) return '*'.repeat(trimmed.length);
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}${'*'.repeat(trimmed.length - 4)}${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 4)}-***-${trimmed.slice(-4)}`;
}

export function maskGcash(value: string | null | undefined): string | null {
  return maskPhone(value);
}

/**
 * 신분증 번호를 복호화 후 뒤 4자리만 남기고 앞부분을 가림 처리합니다.
 * 예: 1234567890 -> ******7890
 */
export function maskIdNumber(value: string | null | undefined): string | null {
  const plain = decryptPii(value);
  if (!plain) return null;
  const trimmed = plain.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) return '*'.repeat(trimmed.length);
  return `${'*'.repeat(Math.max(4, trimmed.length - 4))}${trimmed.slice(-4)}`;
}
