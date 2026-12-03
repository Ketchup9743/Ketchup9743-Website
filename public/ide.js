const IDE_STARTERS = {
  python: 'name = input("Enter your name: ")\nprint(f"Hello, {name}!")\n',
  csharp: 'Console.WriteLine("Enter your name:");\nvar name = Console.ReadLine();\nConsole.WriteLine($"Hello, {name}!");\n',
};
const PRISM_BASE = 'https://cdn.jsdelivr.net/npm/prismjs@1.30.0/';
const PRISM_INTEGRITY = {
  core: 'sha384-Cn/s7dpCMIb2rgIjtCYcpcv3LPJjUciybJ5G/sGMK025lFiqdJ4pRgUEgIcolGuJ',
  python: 'sha384-WJdEkJKrbsqw0evQ4GB6mlsKe5cGTxBOw4KAEIa52ZLB7DDpliGkwdme/HMa5n1m',
  csharp: 'sha384-nMKYzg6yfy0qgpaRpVhHvZp0gT5sgvmZYlFC0XAKZSp+zFUB9rE6zsdmIEiou4bV',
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
let currentLanguage = languageSelect.value;
let worker = null;
let workerLanguage = null;
let runTimer = null;
let activeRun = false;
let prismPromise = null;
const prismLanguagePromises = new Map();
const codeByLanguage = { ...IDE_STARTERS };
let ansiState = { color: null, bold: false };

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
  worker?.terminate();
  worker = null;
  workerLanguage = null;
  setRunning(false);
  setStatus(message);
}

function completeRun(success) {
  if (runTimer) clearTimeout(runTimer);
  runTimer = null;
  setRunning(false);
  setStatus(success ? 'Finished' : 'Finished with errors', !success);
}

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
  const language = currentLanguage === 'python' ? 'python' : 'csharp';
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
      if (!prismLanguagePromises.has(language)) {
        const languagePromise = loadPrismScript(`components/prism-${language}.min.js`, PRISM_INTEGRITY[language])
          .catch((error) => {
            prismLanguagePromises.delete(language);
            throw error;
          });
        prismLanguagePromises.set(language, languagePromise);
      }
      await prismLanguagePromises.get(language);
    }
    if (language !== (currentLanguage === 'python' ? 'python' : 'csharp')) return;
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
  codeByLanguage[currentLanguage] = codeInput.value;
  currentLanguage = languageSelect.value;
  codeInput.value = codeByLanguage[currentLanguage];
  if (workerLanguage && workerLanguage !== currentLanguage) stopRunner();
  void updateHighlight();
});

codeInput.addEventListener('input', () => {
  codeByLanguage[currentLanguage] = codeInput.value;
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
  }
});
runButton.addEventListener('click', () => void runCode());
stopButton.addEventListener('click', () => stopRunner());
document.querySelectorAll('[data-server-tab]').forEach((button) => {
  button.addEventListener('click', () => {
    if (button.dataset.serverTab === 'ide') void updateHighlight();
  });
});
window.addEventListener('beforeunload', () => worker?.terminate());

codeInput.value = IDE_STARTERS[currentLanguage];
