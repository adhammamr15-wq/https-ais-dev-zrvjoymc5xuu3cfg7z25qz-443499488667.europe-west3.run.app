import crypto from 'crypto';
import fs from 'fs';
import { isDemoMode, SESSIONS_FILE, writeFileAtomic, type DbMode } from './store.ts';
import type { SafeUser, UserRecord } from './types.ts';

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  const derived = crypto.scryptSync(password, storedSalt, 64);
  const stored = Buffer.from(storedHash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function safeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function getConfiguredAdminEnv(): { email: string; passcode: string } | null {
  const rawEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
  const rawPasscode = process.env.ADMIN_PASSCODE?.trim() || '';
  if (!rawEmail || !rawPasscode) return null;
  return { email: rawEmail, passcode: rawPasscode };
}

export function verifyAdminEnvCredentials(email: string, passcode: string): boolean {
  const configured = getConfiguredAdminEnv();
  if (!configured) return false;
  const emailNormalized = email.trim().toLowerCase();
  const passcodeNormalized = passcode.trim();
  const emailMatches = safeStringEqual(emailNormalized, configured.email);
  const passcodeMatches = safeStringEqual(passcodeNormalized, configured.passcode);
  return emailMatches && passcodeMatches;
}

export function sanitizeUser(user: UserRecord): SafeUser {
  const { passwordHash: _h, passwordSalt: _s, ...safe } = user;
  return safe;
}

export interface SessionEntry {
  userId: string;
  role: UserRecord['role'];
  restaurantId?: string;
  mode: DbMode;
  createdAt: number;
  expiresAt: number;
}

export type WsChannel = 'customer' | 'restaurant' | 'admin';

export interface WsTicketEntry {
  sessionToken: string;
  sessionTokenHash: string;
  userId: string;
  role: UserRecord['role'];
  restaurantId?: string;
  mode: DbMode;
  channel: WsChannel;
  expiresAt: number;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const WS_TICKET_TTL_MS = 1000 * 60; // 60 seconds, single-use
// Keyed by SHA-256 hash of raw Bearer token so raw tokens are never stored on disk
const sessions = new Map<string, SessionEntry>();
const wsTickets = new Map<string, WsTicketEntry>();
let sessionsLoaded = false;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function currentMode(): DbMode {
  return isDemoMode() ? 'demo' : 'live';
}

function isValidStoredSession(entry: unknown): entry is SessionEntry {
  if (!entry || typeof entry !== 'object') return false;
  const e = entry as Record<string, unknown>;
  return (
    typeof e.userId === 'string' &&
    e.userId.length > 0 &&
    typeof e.role === 'string' &&
    (e.mode === 'live' || e.mode === 'demo') &&
    typeof e.createdAt === 'number' &&
    typeof e.expiresAt === 'number'
  );
}

function saveSessionsToDisk(): void {
  const now = Date.now();
  const payload: Record<string, SessionEntry> = {};
  for (const [tokenHash, entry] of sessions.entries()) {
    if (now <= entry.expiresAt) {
      payload[tokenHash] = entry;
    } else {
      sessions.delete(tokenHash);
    }
  }
  try {
    writeFileAtomic(SESSIONS_FILE, JSON.stringify({ version: 1, sessions: payload }, null, 2), 0o600);
  } catch (err) {
    console.error('[sessions] Failed to persist sessions file:', err instanceof Error ? err.message : err);
  }
}

export function loadSessionsFromDisk(): void {
  sessions.clear();
  sessionsLoaded = true;
  if (!fs.existsSync(SESSIONS_FILE)) return;
  try {
    const raw = fs.readFileSync(SESSIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as { version?: number; sessions?: Record<string, unknown> };
    const stored = parsed?.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {};
    const now = Date.now();
    let pruned = false;
    for (const [tokenHash, entry] of Object.entries(stored)) {
      if (!/^[a-f0-9]{64}$/.test(tokenHash) || !isValidStoredSession(entry)) {
        pruned = true;
        continue;
      }
      if (now > entry.expiresAt) {
        pruned = true;
        continue;
      }
      sessions.set(tokenHash, entry);
    }
    if (pruned) saveSessionsToDisk();
  } catch (err) {
    console.error('[sessions] Failed to load sessions file:', err instanceof Error ? err.message : err);
  }
}

function ensureSessionsLoaded(): void {
  if (!sessionsLoaded) {
    loadSessionsFromDisk();
  }
}

// Initialize immediately on module load
loadSessionsFromDisk();

function resolveChannelForRole(role: UserRecord['role']): WsChannel {
  if (role === 'admin') return 'admin';
  if (role === 'restaurant_owner' || role === 'restaurant_manager' || role === 'restaurant_staff') {
    return 'restaurant';
  }
  return 'customer';
}

function pruneExpiredWsTickets(): void {
  const now = Date.now();
  for (const [ticket, entry] of wsTickets.entries()) {
    if (now > entry.expiresAt) {
      wsTickets.delete(ticket);
    }
  }
}

export function issueSession(user: UserRecord): string {
  ensureSessionsLoaded();
  const mode = currentMode();
  const token = `${mode}_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashToken(token);
  const now = Date.now();
  sessions.set(tokenHash, {
    userId: user.id,
    role: user.role,
    restaurantId: user.restaurantId,
    mode,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  saveSessionsToDisk();
  return token;
}

export function getSession(token?: string | null): SessionEntry | null {
  ensureSessionsLoaded();
  if (!token) return null;
  const tokenHash = hashToken(token);
  const entry = sessions.get(tokenHash);
  if (!entry) return null;
  if (entry.mode !== currentMode()) return null;
  if (Date.now() > entry.expiresAt) {
    sessions.delete(tokenHash);
    saveSessionsToDisk();
    return null;
  }
  return entry;
}

export function getSessionAnyMode(token?: string | null): SessionEntry | null {
  ensureSessionsLoaded();
  if (!token) return null;
  const tokenHash = hashToken(token);
  const entry = sessions.get(tokenHash);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessions.delete(tokenHash);
    saveSessionsToDisk();
    return null;
  }
  return entry;
}

export function issueWsTicket(sessionToken: string): { ticket: string; channel: WsChannel; expiresInSeconds: number } | null {
  pruneExpiredWsTickets();
  const session = getSession(sessionToken);
  if (!session) return null;
  const channel = resolveChannelForRole(session.role);
  if (channel === 'restaurant' && !session.restaurantId) {
    return null;
  }
  const ticket = `wst_${crypto.randomBytes(24).toString('hex')}`;
  wsTickets.set(ticket, {
    sessionToken,
    sessionTokenHash: hashToken(sessionToken),
    userId: session.userId,
    role: session.role,
    restaurantId: session.restaurantId,
    mode: session.mode,
    channel,
    expiresAt: Date.now() + WS_TICKET_TTL_MS,
  });
  return { ticket, channel, expiresInSeconds: WS_TICKET_TTL_MS / 1000 };
}

export function consumeWsTicket(ticket?: string | null): WsTicketEntry | null {
  pruneExpiredWsTickets();
  if (!ticket || !ticket.startsWith('wst_')) return null;
  const entry = wsTickets.get(ticket);
  if (!entry) return null;
  // Single-use: delete immediately on first attempt
  wsTickets.delete(ticket);
  if (Date.now() > entry.expiresAt) return null;
  // Verify the backing session is still valid
  const activeSession = getSessionAnyMode(entry.sessionToken);
  if (!activeSession || activeSession.mode !== entry.mode) return null;
  return entry;
}

export function revokeSession(token?: string | null): void {
  ensureSessionsLoaded();
  if (!token) return;
  const tokenHash = hashToken(token);
  const entry = sessions.get(tokenHash);
  if (entry && entry.mode === currentMode()) {
    sessions.delete(tokenHash);
    for (const [ticket, tEntry] of wsTickets.entries()) {
      if (tEntry.sessionTokenHash === tokenHash) {
        wsTickets.delete(ticket);
      }
    }
    saveSessionsToDisk();
  }
}

export function revokeAllDemoSessions(): void {
  ensureSessionsLoaded();
  let changed = false;
  for (const [tokenHash, entry] of sessions.entries()) {
    if (entry.mode === 'demo') {
      sessions.delete(tokenHash);
      changed = true;
    }
  }
  for (const [ticket, tEntry] of wsTickets.entries()) {
    if (tEntry.mode === 'demo') {
      wsTickets.delete(ticket);
    }
  }
  if (changed) saveSessionsToDisk();
}

export function revokeSessionsForUsers(userIds: string[]): void {
  ensureSessionsLoaded();
  if (!userIds.length) return;
  const targets = new Set(userIds);
  const mode = currentMode();
  let changed = false;
  for (const [tokenHash, entry] of sessions.entries()) {
    if (entry.mode === mode && targets.has(entry.userId)) {
      sessions.delete(tokenHash);
      changed = true;
    }
  }
  for (const [ticket, tEntry] of wsTickets.entries()) {
    if (tEntry.mode === mode && targets.has(tEntry.userId)) {
      wsTickets.delete(ticket);
    }
  }
  if (changed) saveSessionsToDisk();
}

export function parseBearerToken(authHeader?: string): string | null {
  if (!authHeader) return null;
  const [scheme, value] = authHeader.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !value) return null;
  return value.trim();
}
