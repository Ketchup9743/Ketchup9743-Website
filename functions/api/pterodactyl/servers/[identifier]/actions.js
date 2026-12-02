import { isSameOrigin, jsonResponse } from '../../../../_shared/auth.js';
import { fetchPterodactylJson } from '../../../../_shared/pterodactyl.js';

const validId = /^[a-zA-Z0-9_-]{1,128}$/;

function requiredString(body, key, maxLength = 4096) {
  const value = body[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    throw new Error(`A valid ${key} is required.`);
  }
  return value;
}

function optionalString(body, key, maxLength = 4096) {
  const value = body[key];
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > maxLength) throw new Error(`Invalid ${key}.`);
  return value;
}

function jsonBody(value) {
  return { body: JSON.stringify(value) };
}

function filePath(body, key) {
  const value = requiredString(body, key, 1024);
  if (!value.startsWith('/') || value.includes('\0') || value.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error(`Invalid ${key}.`);
  }
  return value;
}

function relativeFilePath(value, key) {
  if (typeof value !== 'string' || !value || value.length > 1024 || value.startsWith('/')
    || value.includes('\0') || value.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error(`Invalid ${key}.`);
  }
  return value;
}

function idPath(body, key) {
  const rawValue = body[key];
  if ((!Number.isInteger(rawValue) && typeof rawValue !== 'string') || String(rawValue).length > 128) {
    throw new Error(`Invalid ${key}.`);
  }
  const value = String(rawValue);
  if (!validId.test(value)) throw new Error(`Invalid ${key}.`);
  return value;
}

function actionRequest(body, identifier) {
  switch (body.action) {
    case 'power': {
      const signal = requiredString(body, 'signal', 16);
      if (!['start', 'stop', 'restart', 'kill'].includes(signal)) throw new Error('Invalid power signal.');
      return { resource: `servers/${identifier}/power`, method: 'POST', ...jsonBody({ signal }) };
    }
    case 'command':
      return {
        resource: `servers/${identifier}/command`,
        method: 'POST',
        ...jsonBody({ command: requiredString(body, 'command', 2048) }),
      };
    case 'file-write': {
      const file = filePath(body, 'file');
      if (typeof body.content !== 'string' || body.content.length > 262144) throw new Error('Invalid file content.');
      const content = body.content;
      return {
        resource: `servers/${identifier}/files/write`,
        method: 'POST',
        query: { file },
        body: content,
        contentType: 'text/plain; charset=utf-8',
      };
    }
    case 'file-create-folder': {
      const name = requiredString(body, 'name', 255);
      if (name === '.' || name === '..' || /[\\/\0]/.test(name)) throw new Error('Invalid folder name.');
      return {
        resource: `servers/${identifier}/files/create-folder`,
        method: 'POST',
        ...jsonBody({ root: filePath(body, 'root'), name }),
      };
    }
    case 'file-delete': {
      const root = filePath(body, 'root');
      if (!Array.isArray(body.files) || body.files.length < 1 || body.files.length > 100) {
        throw new Error('Select between 1 and 100 files to delete.');
      }
      const files = body.files.map((file) => relativeFilePath(file, 'file path'));
      return { resource: `servers/${identifier}/files/delete`, method: 'POST', ...jsonBody({ root, files }) };
    }
    case 'file-rename':
      return {
        resource: `servers/${identifier}/files/rename`,
        method: 'PUT',
        ...jsonBody({
          root: filePath(body, 'root'),
          files: [{
            from: relativeFilePath(body.from, 'source path'),
            to: relativeFilePath(body.to, 'destination path'),
          }],
        }),
      };
    case 'file-copy':
      return {
        resource: `servers/${identifier}/files/copy`,
        method: 'POST',
        ...jsonBody({ location: filePath(body, 'location') }),
      };
    case 'startup-variable':
      return {
        resource: `servers/${identifier}/startup/variable`,
        method: 'PUT',
        ...jsonBody({
          key: requiredString(body, 'key', 128),
          value: optionalString(body, 'value', 4096),
        }),
      };
    case 'network-create':
      return { resource: `servers/${identifier}/network/allocations`, method: 'POST', ...jsonBody({}) };
    case 'network-primary': {
      const allocation = idPath(body, 'allocation');
      return { resource: `servers/${identifier}/network/allocations/${allocation}/primary`, method: 'POST', ...jsonBody({}) };
    }
    case 'network-delete': {
      const allocation = idPath(body, 'allocation');
      return { resource: `servers/${identifier}/network/allocations/${allocation}`, method: 'DELETE' };
    }
    case 'database-create':
      return {
        resource: `servers/${identifier}/databases`,
        method: 'POST',
        ...jsonBody({
          database: requiredString(body, 'database', 48),
          remote: optionalString(body, 'remote', 255),
        }),
      };
    case 'database-delete': {
      const database = idPath(body, 'database');
      return { resource: `servers/${identifier}/databases/${database}`, method: 'DELETE' };
    }
    case 'database-rotate': {
      const database = idPath(body, 'database');
      return { resource: `servers/${identifier}/databases/${database}/rotate-password`, method: 'POST', ...jsonBody({}) };
    }
    case 'backup-create':
      return {
        resource: `servers/${identifier}/backups`,
        method: 'POST',
        ...jsonBody({ name: optionalString(body, 'name', 64) || undefined }),
      };
    case 'backup-delete': {
      const backup = idPath(body, 'backup');
      return { resource: `servers/${identifier}/backups/${backup}`, method: 'DELETE' };
    }
    case 'backup-restore': {
      const backup = idPath(body, 'backup');
      return { resource: `servers/${identifier}/backups/${backup}/restore`, method: 'POST', ...jsonBody({ truncate: true }) };
    }
    case 'schedule-create':
      return {
        resource: `servers/${identifier}/schedules`,
        method: 'POST',
        ...jsonBody({
          name: requiredString(body, 'name', 191),
          minute: requiredString(body, 'minute', 100),
          hour: requiredString(body, 'hour', 100),
          day_of_month: requiredString(body, 'day_of_month', 100),
          month: requiredString(body, 'month', 100),
          day_of_week: requiredString(body, 'day_of_week', 100),
          timezone: requiredString(body, 'timezone', 100),
          is_active: body.is_active !== false,
        }),
      };
    case 'schedule-delete': {
      const schedule = idPath(body, 'schedule');
      return { resource: `servers/${identifier}/schedules/${schedule}`, method: 'DELETE' };
    }
    case 'schedule-update': {
      const schedule = idPath(body, 'schedule');
      return {
        resource: `servers/${identifier}/schedules/${schedule}`,
        method: 'POST',
        ...jsonBody({
          name: requiredString(body, 'name', 191),
          minute: requiredString(body, 'minute', 100),
          hour: requiredString(body, 'hour', 100),
          day_of_month: requiredString(body, 'day_of_month', 100),
          month: requiredString(body, 'month', 100),
          day_of_week: requiredString(body, 'day_of_week', 100),
          timezone: requiredString(body, 'timezone', 100),
          is_active: body.is_active !== false,
        }),
      };
    }
    case 'schedule-execute': {
      const schedule = idPath(body, 'schedule');
      return { resource: `servers/${identifier}/schedules/${schedule}/execute`, method: 'POST', ...jsonBody({}) };
    }
    case 'schedule-task-create': {
      const schedule = idPath(body, 'schedule');
      const action = requiredString(body, 'task_action', 32);
      if (!['command', 'power', 'backup'].includes(action)) throw new Error('Invalid schedule task action.');
      return {
        resource: `servers/${identifier}/schedules/${schedule}/tasks`,
        method: 'POST',
        ...jsonBody({
          action,
          payload: requiredString(body, 'payload', 2048),
          time_offset: Number.isInteger(body.time_offset) ? body.time_offset : 0,
          is_queued: body.is_queued !== false,
        }),
      };
    }
    case 'schedule-task-delete': {
      const schedule = idPath(body, 'schedule');
      const task = idPath(body, 'task');
      return { resource: `servers/${identifier}/schedules/${schedule}/tasks/${task}`, method: 'DELETE' };
    }
    case 'user-create':
      if (!Array.isArray(body.permissions) || body.permissions.some((permission) => typeof permission !== 'string')) {
        throw new Error('A list of valid user permissions is required.');
      }
      return {
        resource: `servers/${identifier}/users`,
        method: 'POST',
        ...jsonBody({
          email: requiredString(body, 'email', 254),
          permissions: body.permissions.slice(0, 100),
        }),
      };
    case 'user-update': {
      const user = idPath(body, 'user');
      if (!Array.isArray(body.permissions) || body.permissions.some((permission) => typeof permission !== 'string')) {
        throw new Error('A list of valid user permissions is required.');
      }
      return {
        resource: `servers/${identifier}/users/${user}`,
        method: 'POST',
        ...jsonBody({ permissions: body.permissions.slice(0, 100) }),
      };
    }
    case 'user-delete': {
      const user = idPath(body, 'user');
      return { resource: `servers/${identifier}/users/${user}`, method: 'DELETE' };
    }
    case 'server-rename':
      return {
        resource: `servers/${identifier}/settings/rename`,
        method: 'POST',
        ...jsonBody({
          name: requiredString(body, 'name', 191),
          description: optionalString(body, 'description', 191),
        }),
      };
    case 'server-reinstall':
      return { resource: `servers/${identifier}/settings/reinstall`, method: 'POST', ...jsonBody({}) };
    default:
      throw new Error('Unknown server action.');
  }
}

async function readAction(request) {
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 300000) throw new Error('Action request is too large.');
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > 300000) throw new Error('Action request is too large.');
  const body = JSON.parse(text);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('A JSON action is required.');
  return body;
}

export async function onRequestPost({ request, env, params }) {
  const identifier = params.identifier;
  if (typeof identifier !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(identifier)) {
    return jsonResponse({ error: 'Invalid server identifier.' }, 400);
  }
  if (!isSameOrigin(request)) return jsonResponse({ error: 'Request origin was rejected.' }, 403);

  let action;
  try {
    action = actionRequest(await readAction(request), identifier);
  } catch (error) {
    return jsonResponse({ error: error instanceof SyntaxError ? 'A valid JSON action is required.' : error.message }, 400);
  }

  const result = await fetchPterodactylJson(request, env, action.resource, action);
  if (result.response) return result.response;
  return jsonResponse({ ok: true, data: result.data });
}
