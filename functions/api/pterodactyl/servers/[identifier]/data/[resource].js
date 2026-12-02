import { jsonResponse } from '../../../../../_shared/auth.js';
import { fetchPterodactylJson } from '../../../../../_shared/pterodactyl.js';

const resourcePaths = {
  server: (identifier) => `servers/${identifier}`,
  activity: (identifier) => `servers/${identifier}/activity`,
  'files-list': (identifier) => `servers/${identifier}/files/list`,
  'files-contents': (identifier) => `servers/${identifier}/files/contents`,
  databases: (identifier) => `servers/${identifier}/databases`,
  schedules: (identifier) => `servers/${identifier}/schedules`,
  users: (identifier) => `servers/${identifier}/users`,
  backups: (identifier) => `servers/${identifier}/backups`,
  allocations: (identifier) => `servers/${identifier}/network/allocations`,
  'files-upload-url': (identifier) => `servers/${identifier}/files/upload`,
  'backup-download': (identifier, backup) => `servers/${identifier}/backups/${backup}/download`,
};

function validServerPath(value) {
  return value.startsWith('/')
    && value.length <= 1024
    && !value.includes('\0')
    && !value.split('/').some((part) => part === '.' || part === '..');
}

export async function onRequestGet({ request, env, params }) {
  const identifier = params.identifier;
  if (typeof identifier !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(identifier)) {
    return jsonResponse({ error: 'Invalid server identifier.' }, 400);
  }
  const resource = params.resource;
  if (!Object.hasOwn(resourcePaths, resource)) return jsonResponse({ error: 'Unknown server resource.' }, 404);
  const getPath = resourcePaths[resource];

  const incomingUrl = new URL(request.url);
  const query = {};
  const backup = incomingUrl.searchParams.get('backup');
  const directory = incomingUrl.searchParams.get('directory');
  const file = incomingUrl.searchParams.get('file');
  if (resource === 'schedules') query.include = 'tasks';
  if (resource === 'files-list') {
    if (directory === null || !validServerPath(directory)) return jsonResponse({ error: 'A valid directory is required.' }, 400);
    query.directory = directory;
  }
  if (resource === 'files-contents') {
    if (!file || !validServerPath(file)) return jsonResponse({ error: 'A valid file path is required.' }, 400);
    query.file = file;
  }
  if (resource === 'files-upload-url') {
    if (directory === null || !validServerPath(directory)) return jsonResponse({ error: 'A valid directory is required.' }, 400);
    query.directory = directory;
  }
  if (resource === 'backup-download' && (!backup || !/^[a-zA-Z0-9_-]{1,128}$/.test(backup))) {
    return jsonResponse({ error: 'A valid backup identifier is required.' }, 400);
  }

  const result = await fetchPterodactylJson(
    request,
    env,
    resource === 'backup-download' ? getPath(identifier, backup) : getPath(identifier),
    { query },
  );
  if (result.response) return result.response;
  return jsonResponse(result.data);
}
