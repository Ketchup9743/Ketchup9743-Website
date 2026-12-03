let wasmSharpPromise;
const WASMSHARP_ASSET_BASE = 'https://cdn.jsdelivr.net/npm/@wasmsharp/core@0.10.2/';
let wasmSharpIntegrityPromise;
let wasmSharpFetchWrapped = false;

function makeRunnableSource(source, input) {
  const lines = source.split('\n');
  let insertionPoint = 0;
  let inBlockComment = false;

  while (insertionPoint < lines.length) {
    const line = lines[insertionPoint].trim();
    if (inBlockComment) {
      if (line.includes('*/')) inBlockComment = false;
      insertionPoint += 1;
    } else if (!line || line.startsWith('//')) {
      insertionPoint += 1;
    } else if (line.startsWith('/*')) {
      inBlockComment = !line.includes('*/');
      insertionPoint += 1;
    } else if (/^(global\s+)?using\s+.+;\s*$/.test(line)) {
      insertionPoint += 1;
    } else {
      break;
    }
  }

  const inputBytes = new TextEncoder().encode(input);
  let inputBinary = '';
  for (let offset = 0; offset < inputBytes.length; offset += 0x8000) {
    inputBinary += String.fromCharCode(...inputBytes.subarray(offset, offset + 0x8000));
  }
  const inputBase64 = btoa(inputBinary);
  const setup = `Console.SetIn(new StringReader(Encoding.UTF8.GetString(Convert.FromBase64String("${inputBase64}"))));`;
  const prefix = 'using System;\nusing System.IO;\nusing System.Text;\n';
  const leadingSource = lines.slice(0, insertionPoint).join('\n');
  const runnableSource = `${prefix}${leadingSource}\n${setup}\n${lines.slice(insertionPoint).join('\n')}`;
  return { runnableSource, userSourceStart: prefix.length + leadingSource.length + setup.length + 2 };
}

async function getWasmSharp() {
  if (!wasmSharpPromise) {
    wasmSharpPromise = Promise.all([
      import('/wasmsharp/wasmsharp.js'),
      loadWasmSharpIntegrity(),
    ]).then(async ([{ WasmSharpModule }, integrity]) => {
      if (!wasmSharpFetchWrapped) {
        installWasmSharpFetchIntegrity(integrity);
        wasmSharpFetchWrapped = true;
      }
      return WasmSharpModule.initializeAsync({
        disableWebWorker: true,
        assembliesUrl: WASMSHARP_ASSET_BASE,
        onDownloadResourceProgress: (loaded, total) => {
          self.postMessage({ type: 'progress', message: `Loading C# runtime (${loaded}/${total})…` });
        },
      });
    }).catch((error) => {
      wasmSharpPromise = null;
      throw error;
    });
  }
  return wasmSharpPromise;
}

async function loadWasmSharpIntegrity() {
  if (!wasmSharpIntegrityPromise) {
    wasmSharpIntegrityPromise = fetch('/wasmsharp/integrity.json')
      .then(async (response) => {
        if (!response.ok) throw new Error(`The C# runtime integrity manifest could not be loaded (${response.status}).`);
        const manifest = await response.json();
        if (manifest.package !== '@wasmsharp/core'
          || manifest.version !== '0.10.2'
          || manifest.algorithm !== 'SHA-256'
          || !manifest.assets
          || typeof manifest.assets !== 'object') {
          throw new Error('The C# runtime integrity manifest is invalid.');
        }
        return manifest.assets;
      })
      .catch((error) => {
        wasmSharpIntegrityPromise = null;
        throw error;
      });
  }
  return wasmSharpIntegrityPromise;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function installWasmSharpFetchIntegrity(assets) {
  const nativeFetch = self.fetch.bind(self);
  const baseUrl = new URL(WASMSHARP_ASSET_BASE);
  self.fetch = async (input, init) => {
    const requestUrl = new URL(input instanceof Request ? input.url : input, self.location.href);
    const response = await nativeFetch(input, init);
    if (!response.ok || requestUrl.origin !== baseUrl.origin || !requestUrl.pathname.startsWith(baseUrl.pathname)) {
      return response;
    }

    const path = decodeURIComponent(requestUrl.pathname.slice(baseUrl.pathname.length));
    const expected = assets[path];
    if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/i.test(expected)) {
      throw new Error(`The C# runtime requested an unverified asset: ${path}`);
    }
    const bytes = await response.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    if (bytesToBase64(new Uint8Array(digest)) !== hexToBase64(expected)) {
      throw new Error(`The C# runtime asset failed its integrity check: ${path}`);
    }
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(bytes, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

function hexToBase64(hex) {
  const bytes = new Uint8Array(hex.match(/.{2}/g).map((part) => Number.parseInt(part, 16)));
  return bytesToBase64(bytes);
}

self.addEventListener('message', async (event) => {
  if (event.data?.type !== 'run') return;

  try {
    self.postMessage({ type: 'progress', message: 'Loading C# runtime…' });
    const wasmSharp = await getWasmSharp();
    self.postMessage({ type: 'progress', message: 'Compiling C#…' });
    const { runnableSource, userSourceStart } = makeRunnableSource(event.data.source, event.data.stdin || '');
    const compilation = await wasmSharp.createCompilationAsync(runnableSource);
    const result = await compilation.run();

    if (result.stdOut) self.postMessage({ type: 'stdout', text: result.stdOut });
    if (result.stdErr) self.postMessage({ type: 'stderr', text: result.stdErr });
    for (const diagnostic of result.diagnostics) {
      const sourceOffset = diagnostic.location?.start - userSourceStart;
      const location = Number.isInteger(sourceOffset) && sourceOffset >= 0
        ? ` (line ${event.data.source.slice(0, sourceOffset).split('\n').length})`
        : '';
      self.postMessage({
        type: diagnostic.severity === 'Error' ? 'stderr' : 'stdout',
        text: `${diagnostic.severity} ${diagnostic.id}${location}: ${diagnostic.message}\n`,
      });
    }
    self.postMessage({ type: 'done', success: result.success });
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});
