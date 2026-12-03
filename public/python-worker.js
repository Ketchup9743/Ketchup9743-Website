const PYODIDE_VERSION = '0.28.2';
const PYODIDE_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
const PYODIDE_LOCK_INTEGRITY = '9ub0L0UfQq/7vN2wDoyaMnjcvzmfV6q58/Vog5p/9KY=';
const PYODIDE_WASM_INTEGRITY = 'v8JNPYk3nlKaq+qE6YkpTP+nl63Nv4/3QBnmkKBkiNk=';
const PYODIDE_STDLIB_INTEGRITY = 'n7JoMAx1K1TlB7GW/LdT56FTJpceGS6+A5bhJ3ig34Q=';
const PYODIDE_ASSET_INTEGRITY = {
  'pyodide-lock.json': PYODIDE_LOCK_INTEGRITY,
  'pyodide.asm.wasm': PYODIDE_WASM_INTEGRITY,
  'python_stdlib.zip': PYODIDE_STDLIB_INTEGRITY,
};
let pyodidePromise;
let pyodideFetchWrapped = false;

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function assertIntegrity(buffer, expected) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  if (bytesToBase64(new Uint8Array(digest)) !== expected) {
    throw new Error('A Python runtime asset failed its integrity check.');
  }
}

function installPyodideFetchIntegrity() {
  if (pyodideFetchWrapped) return;
  const nativeFetch = self.fetch.bind(self);
  const baseUrl = new URL(PYODIDE_BASE);
  self.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, self.location.href);
    const result = await nativeFetch(input, init);
    if (!result.ok || url.origin !== baseUrl.origin || !url.pathname.startsWith(baseUrl.pathname)) return result;

    const asset = url.pathname.slice(baseUrl.pathname.length);
    const expected = PYODIDE_ASSET_INTEGRITY[asset];
    if (!expected) return result;

    const bytes = await result.arrayBuffer();
    await assertIntegrity(bytes, expected);
    const headers = new Headers(result.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(bytes, {
      status: result.status,
      statusText: result.statusText,
      headers,
    });
  };
  pyodideFetchWrapped = true;
}

async function getPyodide() {
  if (!pyodidePromise) {
    installPyodideFetchIntegrity();
    pyodidePromise = import('/pyodide/pyodide.mjs')
      .then(({ loadPyodide }) => loadPyodide({ indexURL: PYODIDE_BASE, asmURL: '/pyodide/' }))
      .catch((error) => {
        pyodidePromise = null;
        throw error;
      });
  }
  return pyodidePromise;
}

self.addEventListener('message', async (event) => {
  if (event.data?.type !== 'run') return;

  try {
    const pyodide = await getPyodide();
    const stdin = String(event.data.stdin || '').replace(/\r\n?/g, '\n');
    const inputCharacters = Array.from(`${stdin}\n`, (character) => character.codePointAt(0));

    pyodide.setStdout({ batched: (text) => self.postMessage({ type: 'stdout', text }) });
    pyodide.setStderr({ batched: (text) => self.postMessage({ type: 'stderr', text }) });
    pyodide.setStdin({ stdin: () => inputCharacters.shift() ?? null, isatty: () => true });
    await pyodide.runPythonAsync(event.data.source);
    self.postMessage({ type: 'done', success: true });
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});
