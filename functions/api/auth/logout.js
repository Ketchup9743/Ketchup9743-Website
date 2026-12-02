import {
  createSessionCookie,
  isSameOrigin,
  jsonResponse,
  revokeSession,
} from '../../_shared/auth.js';

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request)) {
    return jsonResponse({ error: 'Request origin was rejected.' }, 403);
  }
  try {
    await revokeSession(request, env.PANEL_USERNAME, env);
  } catch (error) {
    return jsonResponse({ error: error.message }, 503);
  }
  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': createSessionCookie('', request) });
}
