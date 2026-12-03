const IDE_STARTERS = {
  python: 'name = input("Enter your name: ")\nprint(f"Hello, {name}!")\n',
  csharp: 'Console.WriteLine("Enter your name:");\nvar name = Console.ReadLine();\nConsole.WriteLine($"Hello, {name}!");\n',
  java: 'import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner input = new Scanner(System.in);\n        String name = input.hasNextLine() ? input.nextLine() : "world";\n        System.out.println("Hello, " + name + "!");\n    }\n}\n',
};
const LOCAL_WORKSPACE_KEY = 'ketchup9743-code-workspace-v1';
const IDE_FILE_EXTENSIONS = { py: 'python', cs: 'csharp', java: 'java' };
const IDE_FILE_NAMES = { python: 'scratch.py', csharp: 'scratch.cs', java: 'scratch.java' };
const SYNTAX_LANGUAGES = {
  bash: 'bash',
  cjs: 'javascript',
  cs: 'csharp',
  css: 'css',
  htm: 'markup',
  html: 'markup',
  java: 'java',
  js: 'javascript',
  json: 'json',
  md: 'markdown',
  markdown: 'markdown',
  mjs: 'javascript',
  properties: 'properties',
  py: 'python',
  scss: 'scss',
  sh: 'bash',
  sql: 'sql',
  ts: 'typescript',
  tsx: 'tsx',
  xml: 'markup',
  yaml: 'yaml',
  yml: 'yaml',
};
const DEVICON_BY_EXTENSION = {
  cjs: 'devicon-javascript-plain colored',
  cs: 'devicon-csharp-plain colored',
  css: 'devicon-css3-plain colored',
  htm: 'devicon-html5-plain colored',
  html: 'devicon-html5-plain colored',
  java: 'devicon-java-plain colored',
  js: 'devicon-javascript-plain colored',
  json: 'devicon-json-plain colored',
  mjs: 'devicon-javascript-plain colored',
  py: 'devicon-python-plain colored',
  ts: 'devicon-typescript-plain colored',
  tsx: 'devicon-typescript-plain colored',
};
const PRISM_BASE = 'https://cdn.jsdelivr.net/npm/prismjs@1.30.0/';
const PRISM_INTEGRITY = {
  core: 'sha384-Cn/s7dpCMIb2rgIjtCYcpcv3LPJjUciybJ5G/sGMK025lFiqdJ4pRgUEgIcolGuJ',
  python: 'sha384-WJdEkJKrbsqw0evQ4GB6mlsKe5cGTxBOw4KAEIa52ZLB7DDpliGkwdme/HMa5n1m',
  csharp: 'sha384-nMKYzg6yfy0qgpaRpVhHvZp0gT5sgvmZYlFC0XAKZSp+zFUB9rE6zsdmIEiou4bV',
  java: 'sha384-DioAMZB4yk91W6LuFit5wJDh8c5Ov09f/MBvja94y0PodMqTpTZeBeejqpRUru7D',
};

const languageSelect = document.querySelector('#ide-language');
const codeInput = document.querySelector('#ide-code');
const codeHighlight = document.querySelector('#ide-code-highlight');
const codeEditor = document.querySelector('#ide-code-editor');
const stdinInput = document.querySelector('#ide-stdin');
const output = document.querySelector('#ide-output');
const status = document.querySelector('#ide-status');
const runButton = document.querySelector('#ide-run');
const stopButton = document.querySelector('#ide-stop');
const saveButton = document.querySelector('#code-save');
const filePathLabel = document.querySelector('#ide-file-path');
const editorTabName = document.querySelector('#ide-editor-tab-name');
const ideCard = document.querySelector('#code-card');
const fullscreenButton = document.querySelector('#code-fullscreen');
const codeDirectoryInput = document.querySelector('#code-directory');
const codeFilesMessage = document.querySelector('#code-files-message');
const codeFileList = document.querySelector('#code-file-list');
const codeStatusLanguage = document.querySelector('#code-status-language');
let currentLanguage = languageSelect.value;
let currentHighlightLanguage = currentLanguage;
let currentCodeFilePath = null;
let currentCodeDirectory = '/';
let worker = null;
let workerLanguage = null;
let compileAbortController = null;
let runTimer = null;
let activeRun = false;
let prismPromise = null;
const prismLanguagePromises = new Map();
const codeByLanguage = { ...IDE_STARTERS };
let ansiState = { color: null, bold: false };
let localWorkspace = { version: 1, entries: { '/': { type: 'directory' } } };
let workspaceLoadError = null;

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle('is-error', isError);
}

function appendTerminalText(text) {
  const ansi = /\u001b\[([0-9;]*)m/g;
  let cursor = 0;
  let match;

  const append = (value) => {
    if (!value) return;
    if (ansiState.color === null && !ansiState.bold) {
      output.append(document.createTextNode(value));
      return;
    }
    const span = document.createElement('span');
    if (ansiState.color !== null) span.classList.add(`ide-ansi-${ansiState.color}`);
    if (ansiState.bold) span.classList.add('ide-ansi-bold');
    span.textContent = value;
    output.append(span);
  };

  while ((match = ansi.exec(text))) {
    append(text.slice(cursor, match.index));
    const codes = match[1] ? match[1].split(';').map(Number) : [0];
    for (const code of codes) {
      if (code === 0) ansiState = { color: null, bold: false };
      else if (code === 1) ansiState.bold = true;
      else if (code === 22) ansiState.bold = false;
      else if (code === 39) ansiState.color = null;
      else if (code >= 30 && code <= 37) ansiState.color = code - 30 + 15;
      else if (code >= 90 && code <= 97) ansiState.color = code - 90 + 8;
    }
    cursor = ansi.lastIndex;
  }
  append(text.slice(cursor));
  output.scrollTop = output.scrollHeight;
}

function clearTerminal() {
  output.replaceChildren();
  ansiState = { color: null, bold: false };
}

function setRunning(running) {
  activeRun = running;
  runButton.disabled = running;
  stopButton.disabled = !running;
}

function stopRunner(message = 'Stopped') {
  if (runTimer) clearTimeout(runTimer);
  runTimer = null;
  compileAbortController?.abort();
  compileAbortController = null;
  worker?.terminate();
  worker = null;
  workerLanguage = null;
  setRunning(false);
  setStatus(message);
}

function completeRun(success) {
  if (runTimer) clearTimeout(runTimer);
  runTimer = null;
  compileAbortController = null;
  setRunning(false);
  setStatus(success ? 'Finished' : 'Finished with errors', !success);
}

function updateFileLabels(path = IDE_FILE_NAMES[currentLanguage]) {
  filePathLabel.textContent = path;
  editorTabName.textContent = path.split('/').pop();
}

function parentLocalPath(path) {
  const index = path.lastIndexOf('/');
  return index <= 0 ? '/' : path.slice(0, index);
}

function normalizeLocalPath(path) {
  if (typeof path !== 'string' || path.includes('\0') || path.includes('\\')) {
    throw new Error('Enter a valid local workspace path.');
  }
  const parts = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return `/${parts.join('/')}`;
}

function readLocalWorkspace() {
  let saved;
  try {
    saved = localStorage.getItem(LOCAL_WORKSPACE_KEY);
  } catch {
    throw new Error('Browser storage is unavailable for the local Code workspace.');
  }
  if (saved === null) return { version: 1, entries: { '/': { type: 'directory' } } };

  let workspace;
  try {
    workspace = JSON.parse(saved);
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Saved Code workspace data is invalid.');
    throw error;
  }
  if (!workspace || workspace.version !== 1 || !workspace.entries
    || typeof workspace.entries !== 'object' || Array.isArray(workspace.entries)
    || workspace.entries['/']?.type !== 'directory') {
    throw new Error('Saved Code workspace data has an invalid structure.');
  }

  for (const [path, entry] of Object.entries(workspace.entries)) {
    if (path === '/') continue;
    const parts = path.split('/').filter(Boolean);
    if (!path.startsWith('/') || path.includes('\0') || path.includes('\\')
      || parts.some((part) => part === '.' || part === '..')
      || normalizeLocalPath(path) !== path
      || !entry || !['directory', 'file'].includes(entry.type)
      || (entry.type === 'file' && typeof entry.content !== 'string')) {
      throw new Error('Saved Code workspace contains an invalid entry.');
    }
    if (workspace.entries[parentLocalPath(path)]?.type !== 'directory') {
      throw new Error('Saved Code workspace contains an entry without a parent folder.');
    }
  }
  return workspace;
}

function showCodeFilesMessage(message, isError = false) {
  codeFilesMessage.hidden = false;
  codeFilesMessage.textContent = message;
  codeFilesMessage.classList.toggle('is-error', isError);
}

function renderLocalFiles() {
  codeDirectoryInput.value = currentCodeDirectory;
  codeFileList.replaceChildren();
  if (workspaceLoadError) {
    showCodeFilesMessage(workspaceLoadError, true);
    return;
  }

  const directEntries = Object.entries(localWorkspace.entries)
    .filter(([path]) => path !== '/' && parentLocalPath(path) === currentCodeDirectory)
    .sort(([pathA, entryA], [pathB, entryB]) => {
      if (entryA.type !== entryB.type) return entryA.type === 'directory' ? -1 : 1;
      return pathA.localeCompare(pathB);
    });
  if (!directEntries.length) {
    showCodeFilesMessage(currentCodeDirectory === '/'
      ? 'No files or folders yet. Create one to start.'
      : 'This folder is empty.');
    return;
  }
  codeFilesMessage.hidden = true;
  directEntries.forEach(([path, entry]) => {
    const name = path.split('/').pop();
    const row = document.createElement('article');
    row.className = 'file-row ide-local-file-row';
    const open = document.createElement('button');
    open.className = 'file-open ide-local-open';
    open.type = 'button';
    open.append(createWorkspaceIcon(name, entry.type === 'directory'));
    const label = document.createElement('span');
    label.className = 'ide-entry-name';
    label.textContent = name;
    open.append(label);
    open.addEventListener('click', () => {
      if (entry.type === 'directory') {
        currentCodeDirectory = path;
        renderLocalFiles();
      } else {
        openLocalFile(path);
      }
    });
    const meta = document.createElement('span');
    meta.className = 'file-meta';
    meta.textContent = entry.type === 'directory'
      ? 'Folder'
      : `${new TextEncoder().encode(entry.content).byteLength} B`;
    const remove = document.createElement('button');
    remove.className = 'danger-button';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete ${name}`);
    remove.addEventListener('click', () => deleteLocalEntry(path));
    row.append(open, meta, remove);
    codeFileList.append(row);
  });
}

function createWorkspaceIcon(name, isDirectory) {
  if (isDirectory) {
    const icon = document.createElement('span');
    icon.className = 'ide-entry-icon ide-folder-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 20 16" focusable="false"><path d="M1 2.5A1.5 1.5 0 0 1 2.5 1h5l2 2H17.5A1.5 1.5 0 0 1 19 4.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 1 13.5z"/></svg>';
    return icon;
  }
  const extension = name.split('.').pop().toLowerCase();
  const icon = document.createElement('i');
  icon.className = `ide-entry-icon ${DEVICON_BY_EXTENSION[extension] || 'ide-generic-file-icon'}`;
  icon.setAttribute('aria-hidden', 'true');
  if (!DEVICON_BY_EXTENSION[extension]) icon.textContent = '▤';
  return icon;
}

function persistLocalWorkspace(entries) {
  if (workspaceLoadError) {
    showCodeFilesMessage(workspaceLoadError, true);
    return false;
  }
  try {
    localStorage.setItem(LOCAL_WORKSPACE_KEY, JSON.stringify({ version: 1, entries }));
  } catch (error) {
    const message = error?.name === 'QuotaExceededError'
      ? 'Browser storage is full; the workspace was not saved.'
      : 'Browser storage could not save the workspace.';
    showCodeFilesMessage(message, true);
    return false;
  }
  localWorkspace = { version: 1, entries };
  renderLocalFiles();
  return true;
}

function validLocalName(name) {
  return typeof name === 'string' && name.trim() === name && name.length > 0
    && name.length <= 128 && name !== '.' && name !== '..'
    && !/[\\/\0]/.test(name);
}

function createLocalFile() {
  const name = window.prompt('New file name');
  if (name === null) return;
  if (!validLocalName(name)) {
    showCodeFilesMessage('Enter a valid file name without slashes.', true);
    return;
  }
  const path = normalizeLocalPath(`${currentCodeDirectory}/${name}`);
  if (localWorkspace.entries[path]) {
    showCodeFilesMessage('A file or folder with that name already exists.', true);
    return;
  }
  if (persistLocalWorkspace({ ...localWorkspace.entries, [path]: { type: 'file', content: '' } })) {
    openLocalFile(path);
  }
}

function createLocalFolder() {
  const name = window.prompt('New folder name');
  if (name === null) return;
  if (!validLocalName(name)) {
    showCodeFilesMessage('Enter a valid folder name without slashes.', true);
    return;
  }
  const path = normalizeLocalPath(`${currentCodeDirectory}/${name}`);
  if (localWorkspace.entries[path]) {
    showCodeFilesMessage('A file or folder with that name already exists.', true);
    return;
  }
  persistLocalWorkspace({ ...localWorkspace.entries, [path]: { type: 'directory' } });
}

function openLocalFile(path) {
  const entry = localWorkspace.entries[path];
  if (!entry || entry.type !== 'file') {
    showCodeFilesMessage('That local file no longer exists.', true);
    return;
  }
  stopRunner('Ready');
  currentCodeFilePath = path;
  const extension = path.split('.').pop().toLowerCase();
  const language = IDE_FILE_EXTENSIONS[extension];
  if (language) {
    codeByLanguage[currentLanguage] = codeInput.value;
    currentLanguage = language;
    languageSelect.value = language;
  }
  currentHighlightLanguage = SYNTAX_LANGUAGES[extension] || 'none';
  codeInput.value = entry.content;
  codeByLanguage[currentLanguage] = entry.content;
  saveButton.disabled = false;
  codeStatusLanguage.textContent = languageSelect.selectedOptions[0].textContent;
  updateFileLabels(path);
  void updateHighlight();
}

function saveLocalFile() {
  if (!currentCodeFilePath || workspaceLoadError) return;
  const content = codeInput.value;
  if (new TextEncoder().encode(content).byteLength > 262_144) {
    showCodeFilesMessage('Code files are limited to 256 KB.', true);
    return;
  }
  const currentEntry = localWorkspace.entries[currentCodeFilePath];
  if (!currentEntry || currentEntry.type !== 'file') {
    showCodeFilesMessage('The open local file no longer exists.', true);
    return;
  }
  const entries = {
    ...localWorkspace.entries,
    [currentCodeFilePath]: { type: 'file', content },
  };
  if (persistLocalWorkspace(entries)) showCodeFilesMessage('Saved in this browser.');
}

function deleteLocalEntry(path) {
  const name = path.split('/').pop();
  if (!window.confirm(`Delete "${name}" from the local Code workspace?`)) return;
  const entries = { ...localWorkspace.entries };
  for (const entryPath of Object.keys(entries)) {
    if (entryPath === path || entryPath.startsWith(`${path}/`)) delete entries[entryPath];
  }
  if (!persistLocalWorkspace(entries)) return;
  if (currentCodeFilePath === path || currentCodeFilePath?.startsWith(`${path}/`)) {
    currentCodeFilePath = null;
    codeInput.value = codeByLanguage[currentLanguage];
    saveButton.disabled = true;
    currentHighlightLanguage = currentLanguage;
    updateFileLabels();
    void updateHighlight();
  }
}

function loadLocalWorkspace() {
  try {
    localWorkspace = readLocalWorkspace();
    workspaceLoadError = null;
  } catch (error) {
    workspaceLoadError = error instanceof Error ? error.message : 'The local Code workspace could not be loaded.';
  }
  renderLocalFiles();
}

window.loadLocalWorkspace = loadLocalWorkspace;
window.refreshIDEHighlight = () => void updateHighlight();

function createWorker(language) {
  if (worker && workerLanguage === language) return worker;
  worker?.terminate();
  worker = language === 'python'
    ? new Worker('/python-worker.js', { type: 'module' })
    : new Worker('/csharp-worker.js', { type: 'module' });
  workerLanguage = language;
  worker.addEventListener('message', (event) => {
    if (!activeRun) return;
    const message = event.data;
    if (message.type === 'stdout') appendTerminalText(message.text);
    if (message.type === 'stderr') appendTerminalText(message.text);
    if (message.type === 'progress') setStatus(message.message);
    if (message.type === 'error') {
      appendTerminalText(`${message.message}\n`);
      completeRun(false);
    }
    if (message.type === 'done') completeRun(message.success);
  });
  worker.addEventListener('error', (event) => {
    appendTerminalText(`${event.message || 'The browser worker failed.'}\n`);
    completeRun(false);
  });
  return worker;
}

async function runCode() {
  if (activeRun) return;
  clearTerminal();
  setRunning(true);
  if (currentLanguage === 'java') {
    setStatus('Submitting Java source to Judge0…');
    compileAbortController = new AbortController();
    const controller = compileAbortController;
    runTimer = setTimeout(() => {
      appendTerminalText('Java compilation timed out and polling was stopped.\n');
      stopRunner('Timed out');
      status.classList.add('is-error');
    }, 75_000);
    await runJavaCode(controller);
    return;
  }
  setStatus(`Starting ${currentLanguage === 'python' ? 'Python' : 'C#'}…`);

  try {
    const runner = createWorker(currentLanguage);
    runner.postMessage({
      type: 'run',
      source: codeInput.value,
      stdin: stdinInput.value,
    });
    const timeout = currentLanguage === 'python' ? 120_000 : 180_000;
    runTimer = setTimeout(() => {
      appendTerminalText('Execution timed out and the worker was stopped.\n');
      stopRunner('Timed out');
      status.classList.add('is-error');
    }, timeout);
  } catch (error) {
    appendTerminalText(`${error instanceof Error ? error.message : String(error)}\n`);
    completeRun(false);
  }
}

async function runJavaCode(controller) {
  const sendRequest = async (body) => {
    const response = await fetch('/api/compile/java', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let result;
    try {
      result = await response.json();
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error('The Java compiler returned an invalid response.');
      throw error;
    }
    if (!response.ok) throw new Error(result?.error || `Java compile request failed (${response.status}).`);
    return result;
  };

  try {
    const submission = await sendRequest({
      action: 'submit',
      source: codeInput.value,
      stdin: stdinInput.value,
    });
    if (typeof submission.token !== 'string') throw new Error('Judge0 did not return a submission token.');

    for (let attempt = 0; attempt < 45; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (controller.signal.aborted) return;
      const result = await sendRequest({ action: 'poll', token: submission.token });
      if (result.status?.id === 1 || result.status?.id === 2) {
        setStatus(result.status.description || 'Compiling Java…');
        continue;
      }
      if (!Number.isInteger(result.status?.id)) throw new Error('Judge0 returned an invalid compilation status.');
      if (result.stdout) appendTerminalText(result.stdout);
      if (result.compile_output) appendTerminalText(`${result.compile_output}\n`);
      if (result.stderr) appendTerminalText(`${result.stderr}\n`);
      if (result.message) appendTerminalText(`${result.message}\n`);
      if (!result.stdout && !result.compile_output && !result.stderr && !result.message) {
        appendTerminalText(`${result.status.description}\n`);
      }
      completeRun(result.status.id === 3);
      return;
    }
    appendTerminalText('Judge0 did not finish before the polling limit.\n');
    completeRun(false);
  } catch (error) {
    if (controller.signal.aborted) return;
    appendTerminalText(`${error instanceof Error ? error.message : String(error)}\n`);
    completeRun(false);
  }
}

function loadPrismScript(path, integrity) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${PRISM_BASE}${path}`;
    script.integrity = integrity;
    script.crossOrigin = 'anonymous';
    script.addEventListener('load', resolve, { once: true });
    script.addEventListener('error', () => reject(new Error('Syntax highlighting could not be loaded.')), { once: true });
    document.head.append(script);
  });
}

async function updateHighlight() {
  const language = currentHighlightLanguage;
  if (!prismPromise) {
    prismPromise = window.Prism
      ? Promise.resolve()
      : loadPrismScript('prism.min.js', PRISM_INTEGRITY.core).catch((error) => {
          prismPromise = null;
          throw error;
        });
  }

  try {
    await prismPromise;
    if (!window.Prism.languages[language]) {
      if (PRISM_INTEGRITY[language]) {
        if (!prismLanguagePromises.has(language)) {
          const languagePromise = loadPrismScript(`components/prism-${language}.min.js`, PRISM_INTEGRITY[language])
            .catch((error) => {
              prismLanguagePromises.delete(language);
              throw error;
            });
          prismLanguagePromises.set(language, languagePromise);
        }
        await prismLanguagePromises.get(language);
      } else if (typeof window.loadPrismLanguage === 'function') {
        await window.loadPrismLanguage(language);
      }
    }
    if (language !== currentHighlightLanguage) return;
    if (!window.Prism.languages[language]) throw new Error('Syntax highlighting is unavailable.');
    const grammar = window.Prism.languages[language];
    codeEditor.classList.remove('is-plain');
    codeHighlight.className = `language-${language}`;
    codeHighlight.innerHTML = window.Prism.highlight(codeInput.value, grammar, language);
  } catch {
    codeEditor.classList.add('is-plain');
    codeHighlight.textContent = '';
  }
}

languageSelect.addEventListener('change', () => {
  const previousLanguage = currentLanguage;
  currentLanguage = languageSelect.value;
  if (currentCodeFilePath) {
    codeByLanguage[currentLanguage] = codeInput.value;
    const extension = currentCodeFilePath.split('.').pop().toLowerCase();
    currentHighlightLanguage = SYNTAX_LANGUAGES[extension] || currentLanguage;
    showCodeFilesMessage('Unsaved changes.');
  } else {
    codeByLanguage[previousLanguage] = codeInput.value;
    codeInput.value = codeByLanguage[currentLanguage] || IDE_STARTERS[currentLanguage];
    currentHighlightLanguage = currentLanguage;
    updateFileLabels();
  }
  if ((workerLanguage && workerLanguage !== currentLanguage) || compileAbortController) stopRunner();
  runButton.disabled = false;
  codeStatusLanguage.textContent = languageSelect.selectedOptions[0].textContent;
  if (currentCodeFilePath) saveButton.disabled = false;
  void updateHighlight();
});

codeInput.addEventListener('input', () => {
  codeByLanguage[currentLanguage] = codeInput.value;
  if (currentCodeFilePath) {
    saveButton.disabled = false;
    showCodeFilesMessage('Unsaved changes.');
  }
  void updateHighlight();
});
codeInput.addEventListener('scroll', () => {
  codeHighlight.parentElement.scrollTop = codeInput.scrollTop;
  codeHighlight.parentElement.scrollLeft = codeInput.scrollLeft;
});
codeInput.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') {
    event.preventDefault();
    codeInput.setRangeText('  ', codeInput.selectionStart, codeInput.selectionEnd, 'end');
    codeInput.dispatchEvent(new Event('input', { bubbles: true }));
  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    void runCode();
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveLocalFile();
  }
});
runButton.addEventListener('click', () => void runCode());
stopButton.addEventListener('click', () => stopRunner());
saveButton.addEventListener('click', saveLocalFile);
document.querySelector('#code-new-file').addEventListener('click', createLocalFile);
document.querySelector('#code-new-folder').addEventListener('click', createLocalFolder);
document.querySelector('#code-files-refresh').addEventListener('click', loadLocalWorkspace);
document.querySelector('#code-files-up').addEventListener('click', () => {
  currentCodeDirectory = parentLocalPath(currentCodeDirectory);
  renderLocalFiles();
});
codeDirectoryInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  try {
    const path = normalizeLocalPath(codeDirectoryInput.value);
    if (localWorkspace.entries[path]?.type !== 'directory') throw new Error('That local folder does not exist.');
    currentCodeDirectory = path;
    renderLocalFiles();
  } catch (error) {
    showCodeFilesMessage(error instanceof Error ? error.message : 'Invalid folder path.', true);
    codeDirectoryInput.value = currentCodeDirectory;
  }
});
document.querySelector('#code-explorer-button').addEventListener('click', () => codeDirectoryInput.focus());
document.querySelector('#code-run-shortcut').addEventListener('click', () => void runCode());
fullscreenButton.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await ideCard.requestFullscreen();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'Fullscreen could not be opened.', true);
  }
});
document.addEventListener('fullscreenchange', () => {
  const fullscreen = document.fullscreenElement === ideCard;
  fullscreenButton.textContent = fullscreen ? 'Exit fullscreen ⤢' : 'Fullscreen ⛶';
  fullscreenButton.setAttribute('aria-label', fullscreen ? 'Exit fullscreen' : 'Enter fullscreen');
});
document.querySelectorAll('[data-server-tab]').forEach((button) => {
  button.addEventListener('click', () => {
    if (button.dataset.serverTab === 'code') void updateHighlight();
  });
});
window.addEventListener('beforeunload', () => worker?.terminate());

codeInput.value = IDE_STARTERS[currentLanguage];
codeStatusLanguage.textContent = languageSelect.selectedOptions[0].textContent;
updateFileLabels();
loadLocalWorkspace();
