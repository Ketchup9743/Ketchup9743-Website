import {
  createSessionCookie,
  createSessionToken,
  isSameOrigin,
  jsonResponse,
  SESSION_TTL_SECONDS,
  verifyCredentials,
} from '../../_shared/auth.js';

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) {
    return jsonResponse({ error: 'Request origin was rejected.' }, 403);
  }
  if (!env.PANEL_USERNAME || !env.PANEL_PASSWORD || !env.SESSION_SECRET || !env.PANEL_SESSIONS) {
    return jsonResponse({ error: 'Panel sign-in is not configured.' }, 503);
  }
  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > 4096) return jsonResponse({ error: 'Sign-in request is too large.' }, 413);

  let credentials;
  try {
    credentials = await request.json();
  } catch {
    return jsonResponse({ error: 'A valid JSON sign-in request is required.' }, 400);
  }
  if (!credentials || typeof credentials.username !== 'string' || typeof credentials.password !== 'string') {
    return jsonResponse({ error: 'A username and password are required.' }, 400);
  }

  try {
    const valid = await verifyCredentials(credentials.username, credentials.password, env);
    if (!valid) return jsonResponse({ error: 'Invalid username or password.' }, 401);

    const lifetimeSeconds = credentials.rememberDevice === true
      ? SESSION_TTL_SECONDS.remembered
      : SESSION_TTL_SECONDS.standard;
    const { id, token } = await createSessionToken(env.PANEL_USERNAME, env.SESSION_SECRET, lifetimeSeconds);
    await env.PANEL_SESSIONS.put(id, env.PANEL_USERNAME, { expirationTtl: lifetimeSeconds });
    return jsonResponse({ ok: true }, 200, { 'Set-Cookie': createSessionCookie(token, request, lifetimeSeconds) });
  } catch (error) {
    return jsonResponse({ error: error.message }, 503);
  }
}
