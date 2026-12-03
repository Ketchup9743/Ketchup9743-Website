import { hasValidSession, jsonResponse } from './auth.js';

export async function fetchPterodactylJson(request, env, resource = '', options = {}) {
  if (!env.PANEL_USERNAME || !env.SESSION_SECRET || !env.PANEL_SESSIONS) {
    return { response: jsonResponse({ error: 'Panel sign-in is not configured.' }, 503) };
  }
  try {
    if (!await hasValidSession(request, env.PANEL_USERNAME, env)) {
      return { response: jsonResponse({ error: 'Sign in to access the panel.' }, 401) };
    }
  } catch {
    return { response: jsonResponse({ error: 'Panel session could not be verified.' }, 503) };
  }
  if (!env.PTERO_URL || !env.PTERO_API_KEY) {
    return { response: jsonResponse({ error: 'Pterodactyl access is not configured.' }, 503) };
  }

  let endpoint;
  try {
    const panelUrl = new URL(env.PTERO_URL);
    if (panelUrl.protocol !== 'https:' || panelUrl.username || panelUrl.password || panelUrl.search || panelUrl.hash) {
      return { response: jsonResponse({ error: 'PTERO_URL must be an HTTPS panel URL without credentials or query parameters.' }, 503) };
    }
    const prefix = panelUrl.pathname.replace(/\/+$/, '');
    endpoint = new URL(`${prefix}/api/client${resource ? `/${resource}` : ''}`, panelUrl.origin);
  } catch {
    return { response: jsonResponse({ error: 'PTERO_URL is invalid.' }, 503) };
  }

  try {
    const {
      method = 'GET',
      query = {},
      body,
      contentType = 'application/json',
    } = options;
    for (const [key, value] of Object.entries(query)) {
      if (typeof value === 'string') endpoint.searchParams.set(key, value);
    }

    const headers = {
      Accept: 'application/vnd.pterodactyl.v1+json',
      Authorization: `Bearer ${env.PTERO_API_KEY}`,
    };
    if (body !== undefined) headers['Content-Type'] = contentType;

    const response = await fetch(endpoint, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const responseBody = await response.text();
      let detail = '';
      try {
        const errorBody = JSON.parse(responseBody);
        const apiDetails = [
          ...(Array.isArray(errorBody?.errors)
            ? errorBody.errors.map((error) => error?.detail)
            : []),
          errorBody?.message,
          errorBody?.detail,
          errorBody?.error,
        ];
        const apiDetail = apiDetails.find((value) => typeof value === 'string' && value.trim());
        if (apiDetail) {
          detail = apiDetail.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        }
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      const message = `Pterodactyl API request failed (${response.status})${detail ? `: ${detail}` : '.'}`;
      return { response: jsonResponse({ error: message }, 502) };
    }
    if (response.status === 204) return { data: null };
    const responseType = (response.headers.get('Content-Type') || '').toLowerCase();
    if (!responseType.includes('json')) return { data: await response.text() };
    return { data: await response.json() };
  } catch (error) {
    const message = error.name === 'TimeoutError' || error.name === 'AbortError'
      ? 'Pterodactyl API request timed out.'
      : error instanceof SyntaxError
        ? 'Pterodactyl returned an invalid response.'
        : error.message;
    return { response: jsonResponse({ error: message }, 502) };
  }
}
