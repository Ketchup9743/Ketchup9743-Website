import { fetchPterodactylJson } from '../../../../_shared/pterodactyl.js';
import { jsonResponse } from '../../../../_shared/auth.js';

export async function onRequestGet({ request, env, params }) {
  const identifier = params.identifier;
  if (typeof identifier !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(identifier)) {
    return jsonResponse({ error: 'Invalid server identifier.' }, 400);
  }

  const result = await fetchPterodactylJson(request, env, `servers/${identifier}/startup`);
  if (result.response) return result.response;
  const startup = result.data?.data;
  if (!startup || typeof startup !== 'object') {
    return jsonResponse({ error: 'Pterodactyl returned invalid startup settings.' }, 502);
  }
  const variables = Array.isArray(startup.variables) ? startup.variables.map((variable) => ({
    name: typeof variable.name === 'string' ? variable.name : '',
    description: typeof variable.description === 'string' ? variable.description : '',
    environmentVariable: typeof variable.env_variable === 'string' ? variable.env_variable : '',
    value: typeof variable.server_value === 'string' ? variable.server_value : '',
    editable: Boolean(variable.is_editable),
    configured: typeof variable.server_value === 'string' && variable.server_value.length > 0,
  })) : [];

  return jsonResponse({
    command: typeof startup.startup_command === 'string' ? startup.startup_command : '',
    variables,
  });
}
