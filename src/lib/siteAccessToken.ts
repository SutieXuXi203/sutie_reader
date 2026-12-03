import { jwtVerify, SignJWT } from 'jose';

const MIN_SECRET_LENGTH = 32;
const DEFAULT_SITE_UNLOCK_EXP = '7d';

export function getSiteUnlockSecretRaw(): string {
  return (process.env.SITE_UNLOCK_SECRET || process.env.JWT_SECRET || '').trim();
}

function getValidatedSiteUnlockSecret(explicitSecret?: string): string {
  const secret = (explicitSecret ?? getSiteUnlockSecretRaw()).trim();
  if (!secret) {
    throw new Error('SITE_UNLOCK_SECRET / JWT_SECRET environment variable is missing');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    const message = `SITE_UNLOCK_SECRET / JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters`;
    if (process.env.NODE_ENV === 'production') {
      throw new Error(message);
    }
  }
  return secret;
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Tạo dấu vân tay ngắn (16 hex) của UNLOCK_PIN bằng HMAC-SHA256 để gắn vào `site_access_token`.
 * Khi đổi UNLOCK_PIN, toàn bộ cookie mở khóa cũ lập tức mất hiệu lực mà không cần lưu bảng PIN trên server.
 */
export async function computeSitePinVersion(pin: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`site_pin_v1:${pin}`)
  );
  const bytes = new Uint8Array(sig);
  let hex = '';
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function createSiteAccessTokenValue(options: {
  pin?: string;
  secret?: string;
  expirationTime?: string;
} = {}): Promise<string> {
  const secret = getValidatedSiteUnlockSecret(options.secret);
  const pin = (options.pin ?? process.env.UNLOCK_PIN ?? '').trim();
  const pv = pin ? await computeSitePinVersion(pin, secret) : undefined;
  const jti =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  return new SignJWT({
    scope: 'site_unlock',
    ...(pv ? { pv } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(options.expirationTime ?? DEFAULT_SITE_UNLOCK_EXP)
    .sign(new TextEncoder().encode(secret));
}

export async function verifySiteAccessTokenValue(
  token: string | null | undefined,
  options: { pin?: string; secret?: string } = {}
): Promise<boolean> {
  if (!token) return false;
  const secret = (options.secret ?? getSiteUnlockSecretRaw()).trim();
  if (!secret) return false;

  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    if (payload.scope !== 'site_unlock') return false;

    const expectedPin = (options.pin ?? process.env.UNLOCK_PIN ?? '').trim();
    if (expectedPin) {
      if (typeof payload.pv !== 'string' || !payload.pv) return false;
      const expectedVersion = await computeSitePinVersion(expectedPin, secret);
      if (!constantTimeEqualStrings(payload.pv, expectedVersion)) return false;
    }

    return true;
  } catch {
    return false;
  }
}
