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

function setRoute() {
  const route = window.location.hash;
  homeView.hidden = route === '#/auth' || route === '#/panel';
  authView.hidden = route !== '#/auth';
  panelView.hidden = route !== '#/panel';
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

function formatLimit(value, unit) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 'Not available';
  if (amount === 0) return 'Unlimited';
  if (unit === 'cpu') return `${amount}%`;
  if (amount >= 1024) return `${(amount / 1024).toFixed(amount % 1024 === 0 ? 0 : 1)} GiB`;
  return `${amount} MiB`;
}

function openServer(server) {
  selectedServer = server;
  serverListSection.hidden = true;
  serverWorkspace.hidden = false;
  panelActionMessage.hidden = true;

  const status = server.status || 'unknown';
  const isRunning = status === 'running';
  const selectedStatus = document.querySelector('#selected-server-status');
  const selectedDot = document.querySelector('#selected-server-dot');
  selectedStatus.textContent = status;
  selectedStatus.classList.toggle('is-running', isRunning);
  selectedDot.classList.toggle('is-running', isRunning);
  document.querySelector('#selected-server-name').textContent = server.name;
  document.querySelector('#dashboard-server-name').textContent = server.name;
  document.querySelector('#dashboard-server-status').textContent = status;
  document.querySelector('#dashboard-server-id').textContent = server.identifier || '—';
  document.querySelector('#dashboard-status-heading').textContent = isRunning ? 'Server is online' : `Server is ${status}`;
  document.querySelector('#server-cpu-limit').textContent = formatLimit(server.limits?.cpu, 'cpu');
  document.querySelector('#server-memory-limit').textContent = formatLimit(server.limits?.memory, 'memory');
  document.querySelector('#server-disk-limit').textContent = formatLimit(server.limits?.disk, 'disk');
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

  if (tab === 'startup') loadStartup();
  if (tab === 'network') loadNetwork();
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
    const response = await fetch(
      `/api/pterodactyl/servers/${encodeURIComponent(selectedServer.identifier)}/${resource}`,
      { headers: { Accept: 'application/json' }, credentials: 'same-origin' },
    );
    if (response.status === 401) {
      window.location.hash = '#/auth';
      return;
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);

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
      const state = document.createElement('span');
      state.className = 'variable-state';
      state.textContent = variable.configured ? 'Configured' : 'Not set';
      info.append(name, description);
      row.append(info, state);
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
      allocations.append(row);
    });
  });
}

document.querySelectorAll('[data-server-tab]').forEach((button) => {
  button.addEventListener('click', () => selectServerTab(button.dataset.serverTab));
});

document.querySelector('#servers-back').addEventListener('click', () => {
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
setRoute();
