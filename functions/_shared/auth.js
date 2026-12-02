export const SESSION_TTL_SECONDS = Object.freeze({
  standard: 8 * 60 * 60,
  remembered: 30 * 24 * 60 * 60,
});
const encoder = new TextEncoder();

function base64UrlEncode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function getSigningKey(secret) {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export function jsonResponse(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

export function isSameOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin || origin !== new URL(request.url).origin) return false;
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  return !fetchSite || fetchSite === 'same-origin' || fetchSite === 'none';
}

export function createSessionCookie(token, request, lifetimeSeconds = SESSION_TTL_SECONDS.standard) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  const maxAge = token ? lifetimeSeconds : 0;
  return `panel_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

export async function verifyCredentials(username, password, env) {
  const key = await getSigningKey(env.SESSION_SECRET);
  const expectedUsername = await crypto.subtle.sign('HMAC', key, encoder.encode(`username:${env.PANEL_USERNAME}`));
  const expectedPassword = await crypto.subtle.sign('HMAC', key, encoder.encode(`password:${env.PANEL_PASSWORD}`));
  const [validUsername, validPassword] = await Promise.all([
    crypto.subtle.verify('HMAC', key, expectedUsername, encoder.encode(`username:${username}`)),
    crypto.subtle.verify('HMAC', key, expectedPassword, encoder.encode(`password:${password}`)),
  ]);
  return validUsername && validPassword;
}

export async function createSessionToken(username, secret, lifetimeSeconds = SESSION_TTL_SECONDS.standard) {
  if (!Object.values(SESSION_TTL_SECONDS).includes(lifetimeSeconds)) {
    throw new Error('Invalid session lifetime.');
  }
  const key = await getSigningKey(secret);
  const id = crypto.randomUUID();
  const payload = base64UrlEncode(encoder.encode(JSON.stringify({
    id,
    username,
    expiresAt: Date.now() + lifetimeSeconds * 1000,
  })));
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  const token = `${payload}.${base64UrlEncode(new Uint8Array(signature))}`;
  return { id, token };
}

async function readSession(request, username, secret) {
  const cookie = request.headers.get('Cookie') || '';
  const sessionCookie = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('panel_session='));
  const token = sessionCookie?.slice('panel_session='.length);
  if (!token) return false;

  try {
    const [payload, encodedSignature, ...extra] = token.split('.');
    if (!payload || !encodedSignature || extra.length) return false;
    const key = await getSigningKey(secret);
    const signature = base64UrlDecode(encodedSignature);
    const valid = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(payload));
    if (!valid) return false;

    const session = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload)));
    return session.username === username
      && typeof session.id === 'string'
      && Number.isFinite(session.expiresAt)
      && session.expiresAt > Date.now()
      ? session
      : null;
  } catch {
    return null;
  }
}

export async function hasValidSession(request, username, env) {
  if (!env.PANEL_SESSIONS) return false;
  const session = await readSession(request, username, env.SESSION_SECRET);
  if (!session) return false;
  return await env.PANEL_SESSIONS.get(session.id) === username;
}

export async function revokeSession(request, username, env) {
  if (!env.PANEL_SESSIONS) return;
  const session = await readSession(request, username, env.SESSION_SECRET);
  if (session) await env.PANEL_SESSIONS.delete(session.id);
}
