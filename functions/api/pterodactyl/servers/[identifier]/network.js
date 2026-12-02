import { fetchPterodactylJson } from '../../../../_shared/pterodactyl.js';
import { jsonResponse } from '../../../../_shared/auth.js';

export async function onRequestGet({ request, env, params }) {
  const identifier = params.identifier;
  if (typeof identifier !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(identifier)) {
    return jsonResponse({ error: 'Invalid server identifier.' }, 400);
  }

  const result = await fetchPterodactylJson(request, env, `servers/${identifier}/network/allocations`);
  if (result.response) return result.response;
  if (!Array.isArray(result.data?.data)) {
    return jsonResponse({ error: 'Pterodactyl returned invalid network allocations.' }, 502);
  }

  const allocations = result.data.data.map(({ attributes }) => ({
    id: attributes?.id ?? attributes?.uuid,
    ip: typeof attributes?.ip === 'string' ? attributes.ip : '',
    alias: typeof attributes?.ip_alias === 'string' ? attributes.ip_alias : '',
    port: Number.isInteger(attributes?.port) ? attributes.port : null,
    notes: typeof attributes?.notes === 'string' ? attributes.notes : '',
    primary: Boolean(attributes?.is_default),
  }));
  return jsonResponse({ data: allocations });
}
