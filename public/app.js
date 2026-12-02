const root = document.documentElement;
const settingsButton = document.querySelector('#settings-button');
const settingsPopover = document.querySelector('#settings-popover');
const homeView = document.querySelector('#home-view');
const authView = document.querySelector('#auth-view');
const panelView = document.querySelector('#panel-view');
const loginForm = document.querySelector('#login-form');
const authMessage = document.querySelector('#auth-message');
const panelMessage = document.querySelector('#panel-message');
const serverList = document.querySelector('#server-list');
const serverListSection = document.querySelector('#server-list-section');
const serverWorkspace = document.querySelector('#server-workspace');
const panelActionMessage = document.querySelector('#panel-action-message');
let selectedServer = null;
let resourceTimer = null;
let consoleSocket = null;
let consoleRequestId = 0;
let currentDirectory = '/';
let openFilePath = null;
let startupVariables = [];

function setRoute() {
  const route = window.location.hash;
  if (route !== '#/panel') {
    stopResourcePolling();
    disconnectConsole(false);
  }
  homeView.hidden = route === '#/auth' || route === '#/panel';
  authView.hidden = route !== '#/auth';
  panelView.hidden = route !== '#/panel';
  document.querySelectorAll('.navigation a[data-route]').forEach((link) => {
    const target = link.dataset.route;
    const active = route === target
      || (target === '#/' && (route === '' || route === '#/'))
      || (target === '#/auth' && route === '#/panel');
    link.classList.toggle('active', active);
  });
  settingsPopover.hidden = true;
  settingsButton.setAttribute('aria-expanded', 'false');

  if (route === '#/panel') {
    loadServers();
  }
}

settingsButton.addEventListener('click', () => {
  settingsPopover.hidden = !settingsPopover.hidden;
  settingsButton.setAttribute('aria-expanded', String(!settingsPopover.hidden));
});

document.querySelectorAll('.swatch').forEach((swatch) => {
  swatch.addEventListener('click', () => {
    const accent = swatch.dataset.accent;
    root.dataset.accent = accent;
    localStorage.setItem('portfolio-accent', accent);
    document.querySelectorAll('.swatch').forEach((item) => {
      item.setAttribute('aria-pressed', String(item === swatch));
    });
  });
});

const savedAccent = localStorage.getItem('portfolio-accent');
if (savedAccent && document.querySelector(`[data-accent="${savedAccent}"]`)) {
  root.dataset.accent = savedAccent;
  document.querySelector(`[data-accent="${savedAccent}"]`).setAttribute('aria-pressed', 'true');
  document.querySelectorAll('.swatch').forEach((item) => {
    if (item.dataset.accent !== savedAccent) item.setAttribute('aria-pressed', 'false');
  });
}

async function loadTechStack() {
  const list = document.querySelector('#tech-stack-list');
  const message = document.querySelector('#tech-stack-message');
  try {
    const response = await fetch('/tech.json', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`Couldn't load tech.json (${response.status}).`);
    const data = await response.json();
    if (!data || !Array.isArray(data.technologies)) {
      throw new Error('tech.json must contain a technologies array.');
    }
    if (data.technologies.some((technology) => (
      !technology || typeof technology.name !== 'string' || !technology.name.trim()
      || typeof technology.level !== 'string' || !technology.level.trim()
    ))) {
      throw new Error('Each technology needs a non-empty name and level.');
    }

    list.replaceChildren();
    if (data.technologies.length === 0) {
      const emptyRow = document.createElement('div');
      emptyRow.className = 'stack-row';
      const name = document.createElement('span');
      name.className = 'stack-name';
      name.textContent = 'No technologies added yet';
      const level = document.createElement('span');
      level.className = 'stack-level';
      level.textContent = 'Edit tech.json';
      emptyRow.append(name, level);
      list.append(emptyRow);
      return;
    }

    const badges = ['badge-lilac', 'badge-mint', 'badge-peach'];
    data.technologies.forEach((technology, index) => {
      const row = document.createElement('div');
      row.className = 'stack-row';
      const badge = document.createElement('span');
      badge.className = `stack-badge ${badges[index % badges.length]}`;
      badge.textContent = String(index + 1).padStart(2, '0');
      const name = document.createElement('span');
      name.className = 'stack-name';
      name.textContent = technology.name.trim();
      const level = document.createElement('span');
      level.className = 'stack-level';
      level.textContent = technology.level.trim();
      row.append(badge, name, level);
      list.append(row);
    });
  } catch (error) {
    list.replaceChildren();
    message.textContent = error.message;
    message.classList.add('is-error');
  }
}

async function loadServers() {
  selectedServer = null;
  serverWorkspace.hidden = true;
  serverListSection.hidden = false;
  panelActionMessage.hidden = true;
  panelMessage.hidden = false;
  panelMessage.textContent = 'Loading your servers…';
  serverList.replaceChildren();

  try {
    const response = await fetch('/api/pterodactyl/servers', {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    });
    if (response.status === 401) {
      window.location.hash = '#/auth';
      return;
    }

    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error(`Server list endpoint returned invalid JSON (${response.status}).`);
    }
    if (!response.ok) {
      throw new Error(typeof result.error === 'string'
        ? result.error
        : `Server list request failed (${response.status}).`);
    }
    if (!Array.isArray(result.data)) throw new Error('The server returned an invalid server list.');
    if (result.data.length === 0) {
      panelMessage.textContent = 'No servers are available for this account.';
      return;
    }

    panelMessage.hidden = true;
    result.data.forEach(({ attributes }) => {
      if (!attributes || typeof attributes.name !== 'string') {
        throw new Error('The server returned invalid server details.');
      }
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'server-row server-select';
      row.setAttribute('aria-label', `Open ${attributes.name}`);
      const details = document.createElement('div');
      const name = document.createElement('p');
      name.className = 'server-name';
      name.textContent = attributes.name;
      const meta = document.createElement('p');
      meta.className = 'server-meta';
      meta.textContent = attributes.identifier || 'Pterodactyl server';
      const state = document.createElement('span');
      const isRunning = attributes.status === 'running';
      state.className = `server-state${isRunning ? ' is-running' : ''}`;
      const dot = document.createElement('span');
      dot.className = 'status-dot';
      state.append(dot, document.createTextNode(attributes.status || 'unknown'));
      const open = document.createElement('span');
      open.className = 'server-open';
      open.setAttribute('aria-hidden', 'true');
      open.textContent = '↗';
      details.append(name, meta);
      row.append(details, state, open);
      row.addEventListener('click', () => openServer(attributes));
      serverList.append(row);
    });
  } catch (error) {
    panelMessage.textContent = error instanceof TypeError
      ? 'The private panel service is not configured on this site yet. Connect a server-side Pterodactyl API proxy to enable server access.'
      : error.message;
  }
}

function formatBytes(bytes) {
  const amount = Number(bytes);
  if (!Number.isFinite(amount) || amount < 0) return '—';
  if (amount < 1024 * 1024) return `${(amount / 1024).toFixed(0)} KiB`;
  const gib = amount / (1024 ** 3);
  if (gib >= 1) return `${gib.toFixed(2)} GiB`;
  return `${(amount / (1024 ** 2)).toFixed(0)} MiB`;
}

function stopResourcePolling() {
  if (resourceTimer !== null) {
    clearInterval(resourceTimer);
    resourceTimer = null;
  }
}

function setResourceMetric(name, used, limit, formatter) {
  const usedElement = document.querySelector(`#server-${name}-used`);
  const limitElement = document.querySelector(`#server-${name}-limit`);
  const meter = document.querySelector(`#server-${name}-meter`);
  const progress = meter.parentElement;
  const validLimit = Number.isFinite(limit) && limit > 0;
  const percentage = validLimit ? Math.min(100, Math.max(0, (used / limit) * 100)) : 0;
  usedElement.textContent = formatter(used);
  limitElement.textContent = validLimit ? formatter(limit) : limit === 0 ? 'Unlimited' : 'Not available';
  meter.style.width = `${percentage}%`;
  progress.setAttribute('aria-valuenow', String(percentage));
}

async function refreshResources() {
  if (!selectedServer?.identifier) return;
  const identifier = selectedServer.identifier;

  try {
    const result = await apiGet(`/api/pterodactyl/servers/${encodeURIComponent(identifier)}/resources`);
    if (selectedServer?.identifier !== identifier) return;
    const limits = selectedServer.limits || {};
    setResourceMetric('cpu', result.cpu, Number(limits.cpu), (value) => `${Number(value).toFixed(1)}%`);
    setResourceMetric('memory', result.memoryBytes, Number(limits.memory) * 1024 * 1024, formatBytes);
    setResourceMetric('disk', result.diskBytes, Number(limits.disk) * 1024 * 1024, formatBytes);
    updateServerStatus(result.currentState);
    document.querySelector('#resource-updated').textContent = `Updated ${new Date().toLocaleTimeString()}`;
    document.querySelector('#server-uptime').textContent = formatUptime(result.uptime);
    document.querySelector('#network-rx').textContent = formatBytes(result.networkRxBytes);
    document.querySelector('#network-tx').textContent = formatBytes(result.networkTxBytes);
  } catch (error) {
    document.querySelector('#resource-updated').textContent = error.message;
  }
}

function formatUptime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${days ? `${days}d ` : ''}${hours}h ${minutes}m`;
}

function updateServerStatus(status) {
  const value = typeof status === 'string' ? status : 'unknown';
  const isRunning = value === 'running';
  document.querySelector('#selected-server-status').textContent = value;
  document.querySelector('#selected-server-status').classList.toggle('is-running', isRunning);
  document.querySelector('#selected-server-dot').classList.toggle('is-running', isRunning);
  document.querySelector('#dashboard-server-status').textContent = value;
  document.querySelector('#dashboard-status-heading').textContent = isRunning ? 'Server is online' : `Server is ${value}`;
}

function openServer(server) {
  selectedServer = server;
  stopResourcePolling();
  disconnectConsole(false);
  serverListSection.hidden = true;
  serverWorkspace.hidden = false;
  panelActionMessage.hidden = true;

  document.querySelector('#selected-server-name').textContent = server.name;
  document.querySelector('#dashboard-server-name').textContent = server.name;
  document.querySelector('#dashboard-server-id').textContent = server.identifier || '—';
  document.querySelector('#rename-server').value = server.name;
  document.querySelector('#server-description').value = server.description || '';
  updateServerStatus(server.status);
  selectServerTab('dashboard');
}

function selectServerTab(tab) {
  document.querySelectorAll('.server-tab-panel').forEach((panel) => {
    panel.hidden = panel.id !== `tab-${tab}`;
  });
  document.querySelectorAll('.server-tab').forEach((button) => {
    const active = button.dataset.serverTab === tab;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  stopResourcePolling();
  if (tab === 'dashboard') {
    refreshResources();
    resourceTimer = setInterval(refreshResources, 5000);
  }
  if (tab !== 'console') disconnectConsole(false);
  if (tab === 'console') appendConsoleLine('Select Connect to open the server console.');
  if (tab === 'files') loadFiles(currentDirectory);
  if (tab === 'databases') loadDatabases();
  if (tab === 'schedules') loadSchedules();
  if (tab === 'users') loadUsers();
  if (tab === 'backups') loadBackups();
  if (tab === 'startup') loadStartup();
  if (tab === 'network') loadNetwork();
  if (tab === 'settings') document.querySelector('#settings-message').hidden = true;
  if (tab === 'activity') loadActivity();
}

async function apiGet(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  });
  if (response.status === 401) {
    window.location.hash = '#/auth';
    throw new Error('Your panel session expired. Sign in again.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.error === 'string' ? result.error : `Request failed (${response.status}).`);
  }
  if (result === null) throw new Error('The panel returned an invalid response.');
  return result;
}

async function postServerAction(action, values = {}) {
  if (!selectedServer?.identifier) throw new Error('Select a server first.');
  const response = await fetch(`/api/pterodactyl/servers/${encodeURIComponent(selectedServer.identifier)}/actions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ action, ...values }),
  });
  if (response.status === 401) {
    window.location.hash = '#/auth';
    throw new Error('Your panel session expired. Sign in again.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.error === 'string' ? result.error : `Action failed (${response.status}).`);
  }
  return result;
}

async function loadPanelData(resource, messageElement, contentElement, render) {
  if (!selectedServer?.identifier) {
    messageElement.textContent = 'Select a server to view this information.';
    return;
  }

  messageElement.hidden = false;
  messageElement.textContent = 'Loading from Pterodactyl…';
  contentElement.hidden = true;

  try {
    const result = await apiGet(`/api/pterodactyl/servers/${encodeURIComponent(selectedServer.identifier)}/${resource}`);
    render(result);
    messageElement.hidden = true;
    contentElement.hidden = false;
  } catch (error) {
    messageElement.hidden = false;
    messageElement.textContent = error instanceof TypeError
      ? 'The private panel service could not be reached.'
      : error.message;
  }
}

function loadStartup() {
  const message = document.querySelector('#startup-message');
  const content = document.querySelector('#startup-content');
  loadPanelData('startup', message, content, (result) => {
    document.querySelector('#startup-command').textContent = result.command || 'No startup command is available.';
    const variables = document.querySelector('#startup-variables');
    variables.replaceChildren();
    if (!Array.isArray(result.variables) || result.variables.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-detail';
      empty.textContent = 'No startup variables are available.';
      variables.append(empty);
      return;
    }

    startupVariables = result.variables;
    result.variables.forEach((variable) => {
      const row = document.createElement('article');
      row.className = 'variable-row';
      const info = document.createElement('div');
      const name = document.createElement('p');
      name.className = 'variable-name';
      name.textContent = variable.name || variable.environmentVariable || 'Startup variable';
      const description = document.createElement('p');
      description.className = 'variable-description';
      description.textContent = variable.description || variable.environmentVariable;
      const input = document.createElement('input');
      input.className = 'variable-input';
      input.dataset.variable = variable.environmentVariable;
      input.value = variable.value || '';
      input.disabled = !variable.editable;
      input.setAttribute('aria-label', `${variable.name || variable.environmentVariable} value`);
      info.append(name, description);
      row.append(info, input);
      variables.append(row);
    });
  });
}

function loadNetwork() {
  const message = document.querySelector('#network-message');
  const allocations = document.querySelector('#allocation-list');
  loadPanelData('network', message, allocations, (result) => {
    allocations.replaceChildren();
    if (!Array.isArray(result.data) || result.data.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-detail';
      empty.textContent = 'No network allocations are available.';
      allocations.append(empty);
      return;
    }

    result.data.forEach((allocation) => {
      const row = document.createElement('article');
      row.className = 'allocation-row';
      const details = document.createElement('div');
      const address = document.createElement('p');
      address.className = 'allocation-address';
      address.textContent = `${allocation.alias || allocation.ip || 'Address'}${allocation.port ? `:${allocation.port}` : ''}`;
      const host = document.createElement('p');
      host.className = 'allocation-host';
      host.textContent = allocation.ip || 'IP not provided';
      details.append(address, host);
      row.append(details);
      if (allocation.primary) {
        const primary = document.createElement('span');
        primary.className = 'allocation-primary';
        primary.textContent = 'PRIMARY';
        row.append(primary);
      }
      if (!allocation.primary && allocation.id) {
        row.append(makeButton('Set primary', () => runPanelAction('network-primary', { allocation: allocation.id }, loadNetwork)));
      }
      if (allocation.id) {
        row.append(makeButton('Remove', () => {
          if (window.confirm('Remove this network allocation?')) {
            runPanelAction('network-delete', { allocation: allocation.id }, loadNetwork);
          }
        }, 'danger-button'));
      }
      allocations.append(row);
    });
  });
}

function makeButton(label, onClick, className = 'secondary-button') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function showPanelMessage(element, message, isError = false) {
  element.hidden = false;
  element.textContent = message;
  element.classList.toggle('is-error', isError);
}

async function runPanelAction(action, values = {}, after, messageElement = panelActionMessage) {
  showPanelMessage(messageElement, 'Sending request to Pterodactyl…');
  try {
    const result = await postServerAction(action, values);
    showPanelMessage(messageElement, result.data?.attributes?.password
      ? 'Action completed. A generated credential was returned; rotate or view it in Pterodactyl if needed.'
      : 'Action completed.');
    if (after) await after(result);
    return result;
  } catch (error) {
    showPanelMessage(messageElement, error.message, true);
    return null;
  }
}

async function loadCollection(resource, messageElement, listElement, renderEntry, emptyMessage) {
  showPanelMessage(messageElement, 'Loading from Pterodactyl…');
  listElement.replaceChildren();
  try {
    const result = await apiGet(`/api/pterodactyl/servers/${encodeURIComponent(selectedServer.identifier)}/data/${resource}`);
    const entries = Array.isArray(result.data) ? result.data : [];
    if (!entries.length) {
      showPanelMessage(messageElement, emptyMessage);
      return;
    }
    messageElement.hidden = true;
    entries.forEach(({ attributes }) => {
      if (attributes) renderEntry(attributes);
    });
  } catch (error) {
    showPanelMessage(messageElement, error.message, true);
  }
}

function loadFiles(directory = currentDirectory) {
  currentDirectory = normalizeDirectory(directory);
  document.querySelector('#file-directory').value = currentDirectory;
  const message = document.querySelector('#files-message');
  const list = document.querySelector('#file-list');
  showPanelMessage(message, 'Loading directory…');
  list.replaceChildren();
  document.querySelector('#file-editor').hidden = true;
  apiGet(`/api/pterodactyl/servers/${encodeURIComponent(selectedServer.identifier)}/data/files-list?directory=${encodeURIComponent(currentDirectory)}`)
    .then((result) => {
      const entries = Array.isArray(result.data) ? result.data : [];
      message.hidden = true;
      if (!entries.length) {
        showPanelMessage(message, 'This directory is empty.');
        return;
      }
      entries.forEach(({ attributes }) => {
        if (!attributes || typeof attributes.name !== 'string') return;
        const row = document.createElement('article');
        row.className = 'file-row';
        const open = makeButton(`${attributes.is_directory ? '▸' : '▤'}  ${attributes.name}`, () => {
          if (attributes.is_directory) {
            loadFiles(joinPath(currentDirectory, attributes.name));
          } else {
            openFile(joinPath(currentDirectory, attributes.name));
          }
        }, 'file-open');
        const meta = document.createElement('span');
        meta.className = 'file-meta';
        meta.textContent = attributes.is_directory ? 'Folder' : formatBytes(attributes.size || 0);
        const rename = makeButton('Rename', () => renameFile(attributes.name));
        const remove = makeButton('Delete', () => deleteFile(attributes.name), 'danger-button');
        row.append(open, meta, rename, remove);
        list.append(row);
      });
    })
    .catch((error) => showPanelMessage(message, error.message, true));
}

function normalizeDirectory(path) {
  const parts = path.split('/').filter(Boolean);
  const normalized = [];
  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') normalized.pop();
    else normalized.push(part);
  }
  return `/${normalized.join('/')}`;
}

function joinPath(base, name) {
  return normalizeDirectory(`${base}/${name}`);
}

function parentPath(path) {
  const parts = normalizeDirectory(path).split('/').filter(Boolean);
  parts.pop();
  return `/${parts.join('/')}`;
}

async function openFile(path) {
  const message = document.querySelector('#files-message');
  const editor = document.querySelector('#file-editor');
  showPanelMessage(message, `Loading ${path}…`);
  try {
    const result = await apiGet(`/api/pterodactyl/servers/${encodeURIComponent(selectedServer.identifier)}/data/files-contents?file=${encodeURIComponent(path)}`);
    const content = typeof result === 'string' ? result : result.content;
    if (typeof content !== 'string') throw new Error('Pterodactyl returned invalid file contents.');
    openFilePath = path;
    document.querySelector('#file-editor-path').textContent = path;
    document.querySelector('#file-editor-content').value = content;
    editor.hidden = false;
    message.hidden = true;
    document.querySelector('#file-editor-content').focus();
  } catch (error) {
    showPanelMessage(message, error.message, true);
  }
}

async function saveFile() {
  if (!openFilePath) return;
  const content = document.querySelector('#file-editor-content').value;
  await runPanelAction('file-write', { file: openFilePath, content }, () => loadFiles(currentDirectory), document.querySelector('#files-message'));
}

async function createFile() {
  const name = window.prompt('New file name');
  if (!name || name.includes('/') || name.includes('\0')) return;
  await runPanelAction('file-write', { file: joinPath(currentDirectory, name), content: '' }, () => loadFiles(currentDirectory), document.querySelector('#files-message'));
}

async function createFolder() {
  const name = window.prompt('New folder name');
  if (!name || name.includes('/') || name.includes('\0')) return;
  await runPanelAction('file-create-folder', { root: currentDirectory, name }, () => loadFiles(currentDirectory), document.querySelector('#files-message'));
}

async function renameFile(name) {
  const replacement = window.prompt('Rename to', name);
  if (!replacement || replacement === name || replacement.includes('/')) return;
  await runPanelAction('file-rename', { root: currentDirectory, from: name, to: replacement }, () => loadFiles(currentDirectory), document.querySelector('#files-message'));
}

async function deleteFile(name) {
  if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return;
  await runPanelAction('file-delete', { root: currentDirectory, files: [name] }, () => loadFiles(currentDirectory), document.querySelector('#files-message'));
}

function loadDatabases() {
  const message = document.querySelector('#databases-message');
  const list = document.querySelector('#database-list');
  loadCollection('databases', message, list, (database) => {
    const row = document.createElement('article');
    row.className = 'data-row';
    const info = document.createElement('div');
    const name = document.createElement('p');
    name.className = 'data-title';
    name.textContent = database.name || database.database || 'Database';
    const detail = document.createElement('p');
    detail.className = 'data-detail';
    detail.textContent = `${database.username || '—'} @ ${database.host?.address || database.host || '—'}:${database.host?.port || database.port || '—'}`;
    info.append(name, detail);
    const id = database.id || database.uuid || database.name;
    row.append(info, makeButton('Rotate password', () => {
      if (window.confirm('Rotate this database password? The current password will stop working.')) {
        runPanelAction('database-rotate', { database: id }, loadDatabases, message);
      }
    }), makeButton('Delete', () => {
      if (window.confirm('Delete this database? This cannot be undone.')) {
        runPanelAction('database-delete', { database: id }, loadDatabases, message);
      }
    }, 'danger-button'));
    list.append(row);
  }, 'No databases are configured for this server.');
}

function loadSchedules() {
  const message = document.querySelector('#schedules-message');
  const list = document.querySelector('#schedule-list');
  loadCollection('schedules', message, list, (schedule) => {
    const row = document.createElement('article');
    row.className = 'data-row';
    const info = document.createElement('div');
    const name = document.createElement('p');
    name.className = 'data-title';
    name.textContent = schedule.name || 'Scheduled task';
    const cron = schedule.cron || {};
    const detail = document.createElement('p');
    detail.className = 'data-detail';
    detail.textContent = `${cron.minute ?? '*'} ${cron.hour ?? '*'} ${cron.day_of_month ?? '*'} ${cron.month ?? '*'} ${cron.day_of_week ?? '*'} · ${schedule.is_active ? 'Active' : 'Paused'}`;
    info.append(name, detail);
    const id = schedule.id || schedule.uuid;
    row.append(info);
    const taskList = document.createElement('div');
    taskList.className = 'schedule-task-list';
    const tasks = schedule.relationships?.tasks?.data || [];
    tasks.forEach(({ attributes: task }) => {
      if (!task) return;
      const taskRow = document.createElement('div');
      taskRow.className = 'schedule-task';
      const taskDetail = document.createElement('span');
      taskDetail.textContent = `${task.action || 'Task'}: ${task.payload || ''}`;
      taskRow.append(taskDetail, makeButton('Remove task', () => runPanelAction(
        'schedule-task-delete',
        { schedule: id, task: task.id },
        loadSchedules,
        message,
      ), 'danger-button'));
      taskList.append(taskRow);
    });
    if (tasks.length) row.append(taskList);
    row.append(makeButton(schedule.is_active ? 'Pause' : 'Resume', () => runPanelAction('schedule-update', {
      schedule: id,
      name: schedule.name,
      minute: cron.minute ?? '*',
      hour: cron.hour ?? '*',
      day_of_month: cron.day_of_month ?? '*',
      month: cron.month ?? '*',
      day_of_week: cron.day_of_week ?? '*',
      timezone: schedule.timezone || 'UTC',
      is_active: !schedule.is_active,
    }, loadSchedules, message)), makeButton('Run now', () => runPanelAction('schedule-execute', { schedule: id }, loadSchedules, message)), makeButton('Delete', () => {
      if (window.confirm(`Delete schedule "${schedule.name || ''}"?`)) runPanelAction('schedule-delete', { schedule: id }, loadSchedules, message);
    }, 'danger-button'), makeButton('Add command task', () => {
      const command = window.prompt('Command to run for this scheduled task');
      if (command) runPanelAction('schedule-task-create', {
        schedule: id,
        task_action: 'command',
        payload: command,
        time_offset: 0,
        is_queued: true,
      }, loadSchedules, message);
    }));
    list.append(row);
  }, 'No schedules are set up.');
}

function loadUsers() {
  const message = document.querySelector('#users-message');
  const list = document.querySelector('#user-list');
  loadCollection('users', message, list, (user) => {
    const row = document.createElement('article');
    row.className = 'data-row';
    const info = document.createElement('div');
    const name = document.createElement('p');
    name.className = 'data-title';
    name.textContent = user.email || user.username || 'Subuser';
    const detail = document.createElement('p');
    detail.className = 'data-detail';
    detail.textContent = `${user.permissions?.length || 0} permissions`;
    info.append(name, detail);
    row.append(info, makeButton('Edit access', () => {
      const permissions = window.prompt(
        'Enter comma-separated Pterodactyl permissions.',
        Array.isArray(user.permissions) ? user.permissions.join(', ') : '',
      );
      if (permissions === null) return;
      runPanelAction('user-update', {
        user: user.uuid || user.id,
        permissions: permissions.split(',').map((permission) => permission.trim()).filter(Boolean),
      }, loadUsers, message);
    }), makeButton('Remove access', () => {
      if (window.confirm(`Remove ${user.email || 'this user'} from the server?`)) {
        runPanelAction('user-delete', { user: user.uuid || user.id }, loadUsers, message);
      }
    }, 'danger-button'));
    list.append(row);
  }, 'No subusers are assigned to this server.');
}

function loadBackups() {
  const message = document.querySelector('#backups-message');
  const list = document.querySelector('#backup-list');
  loadCollection('backups', message, list, (backup) => {
    const row = document.createElement('article');
    row.className = 'data-row';
    const info = document.createElement('div');
    const name = document.createElement('p');
    name.className = 'data-title';
    name.textContent = backup.name || 'Backup';
    const detail = document.createElement('p');
    detail.className = 'data-detail';
    detail.textContent = `${formatBytes(backup.bytes || 0)} · ${backup.is_successful ? 'Complete' : 'In progress'}${backup.is_locked ? ' · Locked' : ''}`;
    info.append(name, detail);
    const id = backup.uuid || backup.identifier;
    row.append(info, makeButton('Download', async () => {
      try {
        const result = await apiGet(`/api/pterodactyl/servers/${encodeURIComponent(selectedServer.identifier)}/data/backup-download?backup=${encodeURIComponent(id)}`);
        const url = result.data?.attributes?.url || result.attributes?.url;
        if (typeof url !== 'string' || new URL(url).protocol !== 'https:') throw new Error('Pterodactyl did not return a secure download URL.');
        window.open(url, '_blank', 'noopener,noreferrer');
      } catch (error) {
        showPanelMessage(message, error.message, true);
      }
    }), makeButton('Restore', () => {
      if (window.confirm('Restore this backup? Current server files may be overwritten.')) {
        runPanelAction('backup-restore', { backup: id }, loadBackups, message);
      }
    }), makeButton('Delete', () => {
      if (window.confirm('Delete this backup permanently?')) runPanelAction('backup-delete', { backup: id }, loadBackups, message);
    }, 'danger-button'));
    list.append(row);
  }, 'No backups found.');
}

function loadActivity() {
  const message = document.querySelector('#activity-message');
  const list = document.querySelector('#activity-list');
  loadCollection('activity', message, list, (event) => {
    const row = document.createElement('article');
    row.className = 'activity-row';
    const title = document.createElement('p');
    title.className = 'data-title';
    title.textContent = event.description || event.event || 'Server event';
    const detail = document.createElement('p');
    detail.className = 'data-detail';
    detail.textContent = `${event.created_at || ''}${event.ip ? ` · ${event.ip}` : ''}`;
    row.append(title, detail);
    list.append(row);
  }, 'No activity recorded.');
}

function appendConsoleLine(text) {
  const output = document.querySelector('#console-output');
  const lines = [...output.textContent.split('\n').filter(Boolean), String(text)];
  output.textContent = lines.slice(-300).join('\n');
  output.scrollTop = output.scrollHeight;
}

function setConsoleConnected(connected, message = '') {
  document.querySelector('#console-connection').textContent = connected ? 'Connected' : 'Disconnected';
  document.querySelector('#console-connection').classList.toggle('is-running', connected);
  document.querySelector('#console-command').disabled = !connected;
  document.querySelector('#console-form button[type="submit"]').disabled = !connected;
  document.querySelector('#console-connect').disabled = connected;
  document.querySelector('#console-disconnect').disabled = !connected;
  if (message) document.querySelector('#console-message').textContent = message;
}

function connectConsole() {
  if (!selectedServer?.identifier || consoleSocket) return;
  const identifier = selectedServer.identifier;
  const requestId = ++consoleRequestId;
  setConsoleConnected(false, 'Requesting a short-lived console ticket…');
  apiGet(`/api/pterodactyl/servers/${encodeURIComponent(identifier)}/console`)
    .then(({ socket, token }) => {
      if (requestId !== consoleRequestId || selectedServer?.identifier !== identifier
        || document.querySelector('#tab-console').hidden) return;
      const socketUrl = new URL(socket);
      if (socketUrl.protocol !== 'wss:' && socketUrl.protocol !== 'ws:') throw new Error('Pterodactyl returned an invalid console URL.');
      if (window.location.protocol === 'https:' && socketUrl.protocol !== 'wss:') throw new Error('The console requires a secure WebSocket URL (wss).');
      const ws = new WebSocket(socketUrl.toString());
      consoleSocket = ws;
      let authenticated = false;
      let failureMessage = '';
      const connectionTimer = setTimeout(() => {
        if (consoleSocket !== ws || authenticated) return;
        failureMessage = ws.readyState === WebSocket.OPEN
          ? 'Console authentication timed out. Check the Pterodactyl API key permissions and Wings configuration.'
          : 'Console connection timed out. Check that the Wings WebSocket address, TLS certificate, and port are reachable from your browser.';
        setConsoleConnected(false, failureMessage);
        ws.close();
      }, 15000);
      setConsoleConnected(false, 'Connecting to the server console…');
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ event: 'auth', args: [token] }));
      });
      ws.addEventListener('message', (message) => {
        let event;
        try {
          event = JSON.parse(message.data);
        } catch {
          appendConsoleLine(message.data);
          return;
        }
        if (event.event === 'console output') appendConsoleLine(Array.isArray(event.args) ? event.args.join('\n') : '');
        else if (event.event === 'status') updateServerStatus(event.args?.[0] || 'unknown');
        else if (event.event === 'auth success') {
          authenticated = true;
          clearTimeout(connectionTimer);
          ws.send(JSON.stringify({ event: 'send logs', args: [] }));
          setConsoleConnected(true, 'Console connected.');
        }
        else if (event.event === 'auth error') {
          failureMessage = `Pterodactyl rejected console authentication: ${event.args?.[0] || 'unknown error'}`;
          appendConsoleLine(failureMessage);
          setConsoleConnected(false, failureMessage);
          ws.close();
        } else if (event.event === 'token expiring') appendConsoleLine('Console access ticket is expiring; reconnect if the session closes.');
      });
      ws.addEventListener('error', () => {
        failureMessage = 'Could not reach the Pterodactyl console. Check Wings WebSocket reachability, TLS, firewall/port settings, and console permissions.';
        setConsoleConnected(false, failureMessage);
      });
      ws.addEventListener('close', (event) => {
        clearTimeout(connectionTimer);
        if (consoleSocket === ws) consoleSocket = null;
        const messageText = failureMessage
          || (event.code === 1000 ? 'Console disconnected.' : `Console connection closed (${event.code}). Check Wings connectivity and API key permissions.`);
        setConsoleConnected(false, messageText);
      });
    })
    .catch((error) => {
      if (requestId !== consoleRequestId) return;
      setConsoleConnected(false, error.message);
    });
}

function disconnectConsole(updateMessage = true) {
  consoleRequestId += 1;
  if (consoleSocket) {
    const socket = consoleSocket;
    consoleSocket = null;
    socket.close();
  }
  setConsoleConnected(false, updateMessage ? 'Console disconnected.' : '');
}

document.querySelectorAll('[data-power]').forEach((button) => {
  button.addEventListener('click', () => {
    const signal = button.dataset.power;
    runPanelAction('power', { signal }, refreshResources, document.querySelector('#power-message'));
  });
});

document.querySelector('#console-connect').addEventListener('click', connectConsole);
document.querySelector('#console-disconnect').addEventListener('click', () => disconnectConsole());
document.querySelector('#console-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const command = document.querySelector('#console-command');
  if (!command.value.trim() || consoleSocket?.readyState !== WebSocket.OPEN) return;
  consoleSocket.send(JSON.stringify({ event: 'send command', args: [command.value] }));
  command.value = '';
});

document.querySelector('#file-directory').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') loadFiles(event.currentTarget.value);
});
document.querySelector('#files-refresh').addEventListener('click', () => loadFiles(document.querySelector('#file-directory').value));
document.querySelector('#files-up').addEventListener('click', () => loadFiles(parentPath(currentDirectory)));
document.querySelector('#file-new').addEventListener('click', createFile);
document.querySelector('#folder-new').addEventListener('click', createFolder);
document.querySelector('#file-save').addEventListener('click', saveFile);
document.querySelector('#file-close').addEventListener('click', () => {
  openFilePath = null;
  document.querySelector('#file-editor').hidden = true;
});

document.querySelector('#database-create-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const database = document.querySelector('#database-name');
  runPanelAction('database-create', { database: database.value }, () => {
    database.value = '';
    loadDatabases();
  }, document.querySelector('#databases-message'));
});

document.querySelector('#schedule-create-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const cron = document.querySelector('#schedule-cron').value.trim().split(/\s+/);
  if (cron.length !== 5) {
    showPanelMessage(document.querySelector('#schedules-message'), 'Enter five cron fields: minute hour day month weekday.', true);
    return;
  }
  const [minute, hour, day_of_month, month, day_of_week] = cron;
  const name = document.querySelector('#schedule-name');
  runPanelAction('schedule-create', {
    name: name.value,
    minute,
    hour,
    day_of_month,
    month,
    day_of_week,
    timezone: document.querySelector('#schedule-timezone').value,
    is_active: true,
  }, () => {
    name.value = '';
    loadSchedules();
  }, document.querySelector('#schedules-message'));
});

document.querySelector('#user-create-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const email = document.querySelector('#subuser-email');
  const permissions = [...document.querySelectorAll('.permission-options input:checked')].map((input) => input.value);
  runPanelAction('user-create', { email: email.value, permissions }, () => {
    email.value = '';
    loadUsers();
  }, document.querySelector('#users-message'));
});

document.querySelector('#backup-create-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = document.querySelector('#backup-name');
  runPanelAction('backup-create', { name: name.value }, () => {
    name.value = '';
    loadBackups();
  }, document.querySelector('#backups-message'));
});

document.querySelector('#allocation-add').addEventListener('click', () => {
  runPanelAction('network-create', {}, loadNetwork, document.querySelector('#network-message'));
});

document.querySelector('#startup-save').addEventListener('click', async () => {
  const inputs = [...document.querySelectorAll('.variable-input:not(:disabled)')];
  for (const input of inputs) {
    const variable = startupVariables.find((item) => item.environmentVariable === input.dataset.variable);
    if (!variable || variable.value === input.value) continue;
    const result = await runPanelAction('startup-variable', {
      key: input.dataset.variable,
      value: input.value,
    }, undefined, document.querySelector('#startup-message'));
    if (!result) return;
    variable.value = input.value;
  }
  showPanelMessage(document.querySelector('#startup-message'), 'Startup variables saved.');
});

document.querySelector('#server-rename-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = document.querySelector('#rename-server').value;
  const description = document.querySelector('#server-description').value;
  runPanelAction('server-rename', { name, description }, () => {
    selectedServer.name = name;
    selectedServer.description = description;
    document.querySelector('#selected-server-name').textContent = name;
    document.querySelector('#dashboard-server-name').textContent = name;
  }, document.querySelector('#settings-message'));
});

document.querySelector('#server-reinstall').addEventListener('click', () => {
  if (!window.confirm('Reinstall this server? This can overwrite server files and cannot be undone.')) return;
  if (!window.confirm('Confirm reinstall. Are you sure you want to continue?')) return;
  runPanelAction('server-reinstall', {}, undefined, document.querySelector('#settings-message'));
});

document.querySelectorAll('[data-server-tab]').forEach((button) => {
  button.addEventListener('click', () => selectServerTab(button.dataset.serverTab));
});

document.querySelector('#servers-back').addEventListener('click', () => {
  stopResourcePolling();
  disconnectConsole(false);
  selectedServer = null;
  serverWorkspace.hidden = true;
  serverListSection.hidden = false;
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  authMessage.textContent = 'Signing in…';
  const formData = new FormData(loginForm);

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        username: formData.get('username'),
        password: formData.get('password'),
        rememberDevice: formData.get('rememberDevice') === 'on',
      }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || `Sign-in failed (${response.status}).`);
    }
    window.location.hash = '#/panel';
  } catch (error) {
    authMessage.textContent = error instanceof TypeError
      ? 'The private sign-in service is not configured on this site yet.'
      : error.message;
  }
});

document.querySelector('#logout-button').addEventListener('click', async () => {
  try {
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (!response.ok) throw new Error(`Sign-out failed (${response.status}).`);
  } catch (error) {
    panelActionMessage.hidden = false;
    panelActionMessage.textContent = error instanceof TypeError
      ? 'The private sign-in service is not configured on this site yet.'
      : error.message;
    return;
  }
  window.location.hash = '#/auth';
});

window.addEventListener('hashchange', setRoute);
loadTechStack();
setRoute();
