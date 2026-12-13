import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SSE_TICKET_TTL_MS = 30 * 1000;
const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 20;

interface SessionEntry {
  username: string;
  expiresAt: number;
}

interface SseTicketEntry {
  username: string;
  expiresAt: number;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const activeSessions = new Map<string, SessionEntry>();
const sseTickets = new Map<string, SseTicketEntry>();
const failedLoginAttempts = new Map<string, RateLimitEntry>();

function constantTimeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function verifyScryptPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function authenticateUser(username: string, password: string): boolean {
  const cleanUser = username.trim();
  if (!cleanUser || !password) return false;

  const envUser = process.env.AUTH_USERNAME?.trim();
  const envPass = process.env.AUTH_PASSWORD;
  if (envUser && envPass) {
    return (
      constantTimeStringEqual(cleanUser.toLowerCase(), envUser.toLowerCase()) &&
      constantTimeStringEqual(password, envPass)
    );
  }

  const row = db
    .prepare('SELECT username, password_hash FROM users WHERE LOWER(username) = LOWER(?)')
    .get(cleanUser) as { username: string; password_hash: string } | undefined;

  if (!row) {
    // Perform dummy scrypt to keep response timing consistent
    verifyScryptPassword(password, '00000000000000000000000000000000:' + '0'.repeat(128));
    return false;
  }

  return verifyScryptPassword(password, row.password_hash);
}

function signSessionId(sessionId: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(sessionId)
    .digest('hex');
}

export function createSessionToken(username: string): string {
  const sessionId = crypto.randomBytes(24).toString('hex');
  activeSessions.set(sessionId, {
    username,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return `${sessionId}.${signSessionId(sessionId)}`;
}

export function verifySessionToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const sessionId = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!sessionId || !providedSig) return null;

  const expectedSig = signSessionId(sessionId);
  if (providedSig.length !== expectedSig.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(providedSig, 'hex'), Buffer.from(expectedSig, 'hex'))) {
      return null;
    }
  } catch {
    return null;
  }

  const entry = activeSessions.get(sessionId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    activeSessions.delete(sessionId);
    return null;
  }

  return entry.username;
}

export function revokeSessionToken(token: string | null | undefined): void {
  if (!token) return;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return;
  const sessionId = token.slice(0, dotIdx);
  activeSessions.delete(sessionId);
}

export function createSseTicket(username: string): string {
  const now = Date.now();
  for (const [k, v] of sseTickets.entries()) {
    if (v.expiresAt < now) sseTickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  sseTickets.set(ticket, {
    username,
    expiresAt: now + SSE_TICKET_TTL_MS,
  });
  return ticket;
}

export function consumeSseTicket(ticket: string | null | undefined): string | null {
  if (!ticket) return null;
  const entry = sseTickets.get(ticket);
  if (!entry) return null;
  sseTickets.delete(ticket);
  if (Date.now() > entry.expiresAt) return null;
  return entry.username;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export function checkLoginRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const entry = failedLoginAttempts.get(clientKey);
  if (!entry || now > entry.resetAt) {
    return true;
  }
  return entry.count < MAX_FAILED_ATTEMPTS;
}

export function recordLoginAttempt(clientKey: string, success: boolean): void {
  if (success) {
    failedLoginAttempts.delete(clientKey);
    return;
  }
  const now = Date.now();
  const entry = failedLoginAttempts.get(clientKey);
  if (!entry || now > entry.resetAt) {
    failedLoginAttempts.set(clientKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: string;
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  const username = verifySessionToken(token);
  if (!username) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }
  req.authUser = username;
  next();
}
