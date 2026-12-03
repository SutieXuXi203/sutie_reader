import 'server-only';

import { cookies } from 'next/headers';
import { jwtVerify } from 'jose';
import { cache } from 'react';
import { createHash } from 'node:crypto';
import { connectDB } from '@/lib/db';
import { User } from '@/models/User';
import { redisGet, redisSet, redisDel, redisDelByPattern, redisSAdd, redisPopSet, getRedisClient } from './redis';
import { revokeToken as revokeTokenInStore, isTokenRevoked, isTokenRevokedInDb } from './tokenBlacklist';
import { createSiteAccessTokenValue, verifySiteAccessTokenValue } from './siteAccessToken';

export { isTokenRevoked };

/**
 * Thu hồi token và xóa luôn bản cache RAM của instance hiện tại (nếu không, instance này vẫn trả phiên cũ tới 15 giây).
 */
export async function revokeToken(token?: string | null, ttlSeconds?: number): Promise<void> {
  if (token) userMemoryCache.delete(token);
  await revokeTokenInStore(token, ttlSeconds);
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatar?: string;
  role: 'guest' | 'user' | 'admin';
}

const MIN_JWT_SECRET_LENGTH = 32;

function encodeJwtSecret(secret: string | undefined, envName: string): Uint8Array {
  if (!secret) {
    throw new Error(`${envName} environment variable is missing`);
  }
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    const message = `${envName} must be at least ${MIN_JWT_SECRET_LENGTH} characters`;
    if (process.env.NODE_ENV === 'production') {
      throw new Error(message);
    }
    console.warn(`[security] ${message}`);
  }
  return new TextEncoder().encode(secret);
}

export function getJwtSecret(): Uint8Array {
  return encodeJwtSecret(process.env.JWT_SECRET, 'JWT_SECRET');
}

/**
 * Secret ký JWT upload ngắn hạn (`scope: 'upload'`).
 * Ưu tiên `UPLOAD_JWT_SECRET` để tách khóa khỏi `JWT_SECRET` phiên đăng nhập; nếu chưa cấu hình thì dùng `JWT_SECRET`.
 */
export function getUploadJwtSecret(): Uint8Array {
  const uploadSecret = process.env.UPLOAD_JWT_SECRET;
  if (uploadSecret && uploadSecret.trim() !== '') {
    return encodeJwtSecret(uploadSecret, 'UPLOAD_JWT_SECRET');
  }
  return getJwtSecret();
}

export async function createSiteAccessToken(): Promise<string> {
  return createSiteAccessTokenValue();
}

export async function verifySiteAccessToken(token?: string | null): Promise<boolean> {
  if (!token) return false;
  if (!(await verifySiteAccessTokenValue(token))) return false;
  if (await isTokenRevoked(token)) return false;
  return true;
}

type LeanAuthUser = {
  _id: unknown;
  email?: string;
  name?: string;
  avatar?: string;
  role?: 'guest' | 'user' | 'admin';
  isVerified?: boolean;
};

type SessionPayload = {
  id: string;
  email?: string;
  name?: string;
  avatar?: string;
  role?: 'guest' | 'user' | 'admin';
};

const getSessionPayload = cache(async (token?: string | null): Promise<SessionPayload | null> => {
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    // Chỉ chấp nhận session JWT (không mang claim scope như 'upload' hay 'site_unlock')
    if (payload.scope !== undefined) {
      return null;
    }
    const id =
      typeof payload.id === 'string'
        ? payload.id
        : typeof payload.userId === 'string'
          ? payload.userId
          : typeof payload.sub === 'string'
            ? payload.sub
            : null;
    const email = typeof payload.email === 'string' ? payload.email : undefined;
    const name = typeof payload.name === 'string' ? payload.name : undefined;
    const avatar = typeof payload.avatar === 'string' ? payload.avatar : undefined;
    const role =
      payload.role === 'admin' || payload.role === 'user' || payload.role === 'guest'
        ? payload.role
        : undefined;

    if (!id) return null;

    return { id, email, name, avatar, role };
  } catch {
    return null;
  }
});

export async function getSessionUserFromToken(token?: string | null): Promise<AuthUser | null> {
  const payload = await getSessionPayload(token);
  if (!payload || !payload.email) return null;

  return {
    id: payload.id,
    email: payload.email,
    name: payload.name || payload.email.split('@')[0] || payload.email,
    avatar: payload.avatar || '',
    role: payload.role || 'guest',
  };
}

const USER_CACHE_TTL_MS = 15_000;
const USER_REDIS_TTL_MS = 60_000;
const USER_CACHE_MAX_ENTRIES = 5_000;
const userMemoryCache = new Map<string, { user: AuthUser | null; expiresAt: number }>();

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 32);
}

function setUserCache(token: string, user: AuthUser | null, ttlMs: number) {
  userMemoryCache.delete(token);
  if (userMemoryCache.size >= USER_CACHE_MAX_ENTRIES) {
    const now = Date.now();
    for (const [key, entry] of userMemoryCache) {
      if (entry.expiresAt <= now) userMemoryCache.delete(key);
    }
    while (userMemoryCache.size >= USER_CACHE_MAX_ENTRIES) {
      const oldest = userMemoryCache.keys().next().value;
      if (oldest === undefined) break;
      userMemoryCache.delete(oldest);
    }
  }
  userMemoryCache.set(token, { user, expiresAt: Date.now() + ttlMs });
}

export const getCurrentUserFromToken = cache(async (token?: string | null): Promise<AuthUser | null> => {
  if (!token) return null;

  // Kiểm tra Token Blacklist TRƯỚC L1 RAM cache: tránh trả về phiên cũ từ RAM sau khi token bị thu hồi trên instance khác
  if (await isTokenRevoked(token)) {
    userMemoryCache.delete(token);
    return null;
  }

  // L1: RAM Memory Cache (bỏ qua cache RAM đối với quyền admin khi Redis sẵn sàng để hạ quyền có hiệu lực tức thì trên mọi instance)
  const now = Date.now();
  const hasRedis = Boolean(getRedisClient());
  const cached = userMemoryCache.get(token);
  if (cached && cached.expiresAt > now && !(hasRedis && cached.user?.role === 'admin')) {
    return cached.user;
  }

  // L2: Redis User Session Cache (kèm kiểm tra epoch chống read-through race khi clearUserCache vừa chạy)
  const tokenHash = hashToken(token);
  const sessionKey = `session:user:${tokenHash}`;
  const redisVal = await redisGet(sessionKey);
  if (redisVal !== null) {
    try {
      const parsed = JSON.parse(redisVal) as AuthUser | { user: AuthUser | null; cachedAt?: number } | null;
      const isEnvelope = Boolean(parsed && typeof parsed === 'object' && 'user' in parsed);
      const cachedUser = isEnvelope
        ? (parsed as { user: AuthUser | null }).user
        : (parsed as AuthUser | null);
      const cachedAt = isEnvelope ? (parsed as { cachedAt?: number }).cachedAt ?? 0 : 0;

      let staleByEpoch = false;
      if (cachedUser?.id) {
        const epochRaw = await redisGet(`session:epoch:${cachedUser.id}`);
        const epochMs = epochRaw ? Number(epochRaw) : 0;
        if (Number.isFinite(epochMs) && epochMs > 0 && cachedAt <= epochMs) {
          staleByEpoch = true;
        }
      }

      if (!staleByEpoch) {
        if (!(hasRedis && cachedUser?.role === 'admin')) {
          setUserCache(token, cachedUser, USER_CACHE_TTL_MS);
        }
        return cachedUser;
      }
    } catch {
      // Bỏ qua lỗi parse và truy vấn tiếp DB
    }
  }

  const payload = await getSessionPayload(token);
  if (!payload) return null;

  try {
    const queryStartedAt = Date.now();
    await connectDB();
    // Có Redis thì isTokenRevoked ở trên chỉ tra Redis: ở đường đi tới DB (cache phiên đã mất/hết hạn) tra thêm danh sách thu hồi bền vững
    if (getRedisClient() && (await isTokenRevokedInDb(token))) {
      setUserCache(token, null, 10_000);
      return null;
    }
    const user = (await User.findById(payload.id)
      .select('email name avatar role isVerified')
      .lean()) as LeanAuthUser | null;

    if (!user || !user.email || !user.role) {
      setUserCache(token, null, 10_000);
      void redisSet(sessionKey, JSON.stringify({ user: null, cachedAt: queryStartedAt }), 10_000);
      return null;
    }
    if (user.role !== 'admin' && user.isVerified !== true) {
      setUserCache(token, null, 10_000);
      void redisSet(sessionKey, JSON.stringify({ user: null, cachedAt: queryStartedAt }), 10_000);
      return null;
    }

    const authUser: AuthUser = {
      id: String(user._id),
      email: user.email,
      name: user.name || payload.name || user.email.split('@')[0] || user.email,
      avatar: typeof user.avatar === 'string' ? user.avatar : '',
      role: user.role,
    };

    if (!(hasRedis && authUser.role === 'admin')) {
      setUserCache(token, authUser, USER_CACHE_TTL_MS);
    }
    void redisSet(sessionKey, JSON.stringify({ user: authUser, cachedAt: queryStartedAt }), USER_REDIS_TTL_MS);
    // Chỉ mục user -> khóa phiên: để clearUserCache(userId) xóa đúng các khóa của người đó. Hạn dài hơn hạn của khóa phiên.
    void redisSAdd(`session:uidx:${authUser.id}`, tokenHash, USER_REDIS_TTL_MS * 5);
    return authUser;
  } catch {
    return null;
  }
});

export interface SessionLifetimeOptions {
  rememberMe: boolean;
  remainingSeconds?: number;
  expirationTime: string;
  cookieMaxAge?: number;
}

/**
 * Bảo toàn thời hạn và chế độ rememberMe của phiên gốc khi đúc lại JWT (refresh/đổi hồ sơ),
 * tránh nâng cấp ngầm cookie phiên tạm (session-only) thành cookie 7 ngày.
 */
export function resolveSessionLifetime(payload: {
  rm?: unknown;
  exp?: unknown;
  iat?: unknown;
}): SessionLifetimeOptions | null {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const remainingSeconds =
    typeof payload.exp === 'number' ? payload.exp - nowSeconds : undefined;

  if (remainingSeconds !== undefined && remainingSeconds <= 0) {
    return null;
  }

  const rememberMe =
    typeof payload.rm === 'boolean'
      ? payload.rm
      : typeof payload.exp === 'number' && typeof payload.iat === 'number'
        ? payload.exp - payload.iat > 24 * 60 * 60
        : false;

  return {
    rememberMe,
    remainingSeconds,
    expirationTime: remainingSeconds ? `${remainingSeconds}s` : rememberMe ? '7d' : '24h',
    cookieMaxAge: rememberMe ? (remainingSeconds ?? 60 * 60 * 24 * 7) : undefined,
  };
}

export async function clearUserCache(userId?: string): Promise<void> {
  if (!userId) {
    userMemoryCache.clear();
  } else {
    for (const [token, entry] of userMemoryCache.entries()) {
      if (entry.user && entry.user.id === userId) {
        userMemoryCache.delete(token);
      }
    }
  }
  try {
    await clearRedisUserSessions(userId);
  } catch (err) {
    console.warn('[AUTH WARN] Không thể xóa session cache trên Redis:', err);
  }
}

/**
 * Xóa session cache trên Redis để các serverless instance khác đồng bộ lập tức.
 * Có userId: chỉ xóa các khóa của người đó nhờ chỉ mục `session:uidx:<userId>` (không SCAN toàn bộ keyspace, không làm
 * mọi người dùng khác phải truy vấn lại MongoDB). Không có userId: xóa tất cả.
 */
async function clearRedisUserSessions(userId?: string): Promise<void> {
  if (!userId) {
    await redisDelByPattern('session:user:*');
    return;
  }
  const [, hashes] = await Promise.all([
    redisSet(`session:epoch:${userId}`, String(Date.now()), USER_REDIS_TTL_MS * 2),
    redisPopSet(`session:uidx:${userId}`),
  ]);
  if (hashes.length > 0) {
    await redisDel(...hashes.map((hash) => `session:user:${hash}`));
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  return getCurrentUserFromToken(cookieStore.get('token')?.value);
}
