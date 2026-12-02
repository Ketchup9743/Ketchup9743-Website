import { jsonResponse } from '../../../../_shared/auth.js';
import { fetchPterodactylJson } from '../../../../_shared/pterodactyl.js';

export async function onRequestGet({ request, env, params }) {
  const identifier = params.identifier;
  if (typeof identifier !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(identifier)) {
    return jsonResponse({ error: 'Invalid server identifier.' }, 400);
  }

  const result = await fetchPterodactylJson(request, env, `servers/${identifier}/resources`);
  if (result.response) return result.response;
  const attributes = result.data?.attributes;
  const resources = attributes?.resources;
  if (!attributes || !resources || typeof resources !== 'object') {
    return jsonResponse({ error: 'Pterodactyl returned invalid live resource data.' }, 502);
  }

  return jsonResponse({
    currentState: typeof attributes.current_state === 'string' ? attributes.current_state : 'unknown',
    uptime: Number.isFinite(resources.uptime) ? resources.uptime : 0,
    cpu: Number.isFinite(resources.cpu_absolute) ? resources.cpu_absolute : 0,
    memoryBytes: Number.isFinite(resources.memory_bytes) ? resources.memory_bytes : 0,
    diskBytes: Number.isFinite(resources.disk_bytes) ? resources.disk_bytes : 0,
    networkRxBytes: Number.isFinite(resources.network_rx_bytes) ? resources.network_rx_bytes : 0,
    networkTxBytes: Number.isFinite(resources.network_tx_bytes) ? resources.network_tx_bytes : 0,
  });
}
