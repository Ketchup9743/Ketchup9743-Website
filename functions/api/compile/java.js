import { hasValidSession, isSameOrigin, jsonResponse } from '../../_shared/auth.js';

const JUDGE0_URL = 'https://judge0-ce.p.rapidapi.com';
const JUDGE0_HOST = 'judge0-ce.p.rapidapi.com';
const JAVA_LANGUAGE_ID = 91;
const MAX_BODY_BYTES = 28_000;
const MAX_SOURCE_LENGTH = 24_000;
const MAX_STDIN_LENGTH = 4_000;
const MAX_RESPONSE_BYTES = 65_536;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

class Judge0Error extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function authorize(request, env) {
  if (!isSameOrigin(request)) return jsonResponse({ error: 'Request origin was rejected.' }, 403);
  if (!env.PANEL_USERNAME || !env.SESSION_SECRET || !env.PANEL_SESSIONS) {
    return jsonResponse({ error: 'Panel sign-in is not configured.' }, 503);
  }
  try {
    if (!await hasValidSession(request, env.PANEL_USERNAME, env)) {
      return jsonResponse({ error: 'Sign in to compile Java.' }, 401);
    }
  } catch {
    return jsonResponse({ error: 'Panel session could not be verified.' }, 503);
  }
  if (!env.JUDGE0_API_KEY) return jsonResponse({ error: 'Java compilation is not configured.' }, 503);
  return null;
}

async function readRequestBody(request) {
  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_BODY_BYTES) throw new Judge0Error('Compile request is too large.', 413);
  let text;
  try {
    text = await request.text();
  } catch {
    throw new Judge0Error('The compile request could not be read.', 400);
  }
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new Judge0Error('Compile request is too large.', 413);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw new Judge0Error('A valid JSON compile request is required.', 400);
    throw error;
  }
}

async function judge0Request(env, pathname, body) {
  const url = new URL(pathname, JUDGE0_URL);
  url.searchParams.set('base64_encoded', 'false');
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-RapidAPI-Key': env.JUDGE0_API_KEY,
      'X-RapidAPI-Host': JUDGE0_HOST,
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(12_000),
  });
  const responseText = await response.text();
  if (new TextEncoder().encode(responseText).byteLength > MAX_RESPONSE_BYTES) {
    throw new Judge0Error('The compiler returned an unexpectedly large response.', 502);
  }
  let result;
  try {
    result = JSON.parse(responseText);
  } catch (error) {
    if (error instanceof SyntaxError) throw new Judge0Error('The compiler returned an invalid response.', 502);
    throw error;
  }
  if (!response.ok) {
    const message = response.status === 401 || response.status === 403
      ? 'Judge0 rejected the configured API key.'
      : response.status === 429
        ? 'Judge0 rate limit reached. Try again later.'
        : `Judge0 rejected the request (${response.status}).`;
    throw new Judge0Error(message, response.status === 429 ? 429 : 502);
  }
  return result;
}

function publicStatus(result) {
  if (!result || !result.status || !Number.isInteger(result.status.id)
    || typeof result.status.description !== 'string') {
    throw new Judge0Error('Judge0 returned an invalid submission status.', 502);
  }
  const bounded = (value) => typeof value === 'string' ? value.slice(0, 16_000) : '';
  return {
    status: { id: result.status.id, description: result.status.description },
    stdout: bounded(result.stdout),
    stderr: bounded(result.stderr),
    compile_output: bounded(result.compile_output),
    message: bounded(result.message),
    time: typeof result.time === 'string' || typeof result.time === 'number' ? result.time : null,
    memory: typeof result.memory === 'string' || typeof result.memory === 'number' ? result.memory : null,
  };
}

function errorResponse(error) {
  if (error instanceof Judge0Error) return jsonResponse({ error: error.message }, error.status);
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return jsonResponse({ error: 'The compiler request timed out.' }, 504);
  }
  console.error('Judge0 request failed.', error);
  return jsonResponse({ error: 'The compiler service could not be reached.' }, 502);
}

export async function onRequestPost({ request, env }) {
  const authError = await authorize(request, env);
  if (authError) return authError;

  let body;
  try {
    body = await readRequestBody(request);
  } catch (error) {
    return errorResponse(error);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ error: 'A JSON compile request is required.' }, 400);
  }

  try {
    if (body.action === 'submit') {
      if (typeof body.source !== 'string' || body.source.trim().length === 0 || body.source.length > MAX_SOURCE_LENGTH
        || (body.stdin !== undefined && (typeof body.stdin !== 'string' || body.stdin.length > MAX_STDIN_LENGTH))) {
        return jsonResponse({ error: 'Java source or standard input is invalid or too large.' }, 400);
      }
      const result = await judge0Request(env, '/submissions', {
        language_id: JAVA_LANGUAGE_ID,
        source_code: body.source,
        stdin: body.stdin || '',
      });
      if (typeof result?.token !== 'string' || !TOKEN_PATTERN.test(result.token)) {
        return jsonResponse({ error: 'Judge0 did not return a valid submission token.' }, 502);
      }
      return jsonResponse({ token: result.token }, 202);
    }

    if (body.action === 'poll') {
      if (typeof body.token !== 'string' || !TOKEN_PATTERN.test(body.token)) {
        return jsonResponse({ error: 'A valid submission token is required.' }, 400);
      }
      const result = await judge0Request(
        env,
        `/submissions/${encodeURIComponent(body.token)}?fields=stdout,stderr,compile_output,message,status,time,memory`,
      );
      return jsonResponse(publicStatus(result));
    }
    return jsonResponse({ error: 'Unknown compile action.' }, 400);
  } catch (error) {
    return errorResponse(error);
  }
}
