import { jsonResponse } from '../../_shared/auth.js';
import { fetchPterodactylJson } from '../../_shared/pterodactyl.js';

export async function onRequestGet({ request, env }) {
  const result = await fetchPterodactylJson(request, env);
  if (result.response) return result.response;
  if (!Array.isArray(result.data?.data)) return jsonResponse({ error: 'Pterodactyl returned an invalid server list.' }, 502);

  const data = result.data.data.map(({ attributes }) => ({
    attributes: {
      name: attributes?.name,
      description: attributes?.description,
      identifier: attributes?.identifier,
      status: attributes?.status || attributes?.current_state || 'unknown',
      limits: {
        cpu: attributes?.limits?.cpu,
        memory: attributes?.limits?.memory,
        disk: attributes?.limits?.disk,
      },
    },
  }));
  return jsonResponse({ data });
}
