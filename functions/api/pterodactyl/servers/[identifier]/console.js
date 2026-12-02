import { jsonResponse } from '../../../../_shared/auth.js';
import { fetchPterodactylJson } from '../../../../_shared/pterodactyl.js';

export async function onRequestGet({ request, env, params }) {
  const identifier = params.identifier;
  if (typeof identifier !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(identifier)) {
    return jsonResponse({ error: 'Invalid server identifier.' }, 400);
  }

  const result = await fetchPterodactylJson(request, env, `servers/${identifier}/websocket`);
  if (result.response) return result.response;
  const connection = result.data?.data;
  if (typeof connection?.socket !== 'string' || typeof connection?.token !== 'string') {
    return jsonResponse({ error: 'Pterodactyl returned invalid console credentials.' }, 502);
  }
  return jsonResponse({ socket: connection.socket, token: connection.token });
}
