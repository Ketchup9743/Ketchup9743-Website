import { isSameOrigin, jsonResponse } from '../../../../_shared/auth.js';
import { fetchPterodactylJson } from '../../../../_shared/pterodactyl.js';

const validIdentifier = /^[a-zA-Z0-9_-]{1,64}$/;
const invalidCloseCodes = new Set([1004, 1005, 1006, 1015]);

function upgradeResponse(client) {
  return new Response(null, { status: 101, webSocket: client });
}

function sendFailure(server, client, message) {
  server.send(JSON.stringify({ event: 'auth error', args: [message] }));
  server.close(1011, 'Upstream console connection failed');
  return upgradeResponse(client);
}

function closePeer(destination, event) {
  if (destination.readyState !== WebSocket.OPEN) return;
  const canForwardCode = event.code >= 1000 && event.code < 5000 && !invalidCloseCodes.has(event.code);
  destination.close(
    canForwardCode ? event.code : 1011,
    canForwardCode ? event.reason : 'Console connection closed unexpectedly',
  );
}

function bridge(source, destination) {
  source.binaryType = 'arraybuffer';
  source.addEventListener('message', (event) => {
    if (destination.readyState === WebSocket.OPEN) destination.send(event.data);
  });
  source.addEventListener('close', (event) => closePeer(destination, event));
  source.addEventListener('error', () => {
    if (destination.readyState === WebSocket.OPEN) destination.close(1011, 'Console connection error');
  });
}

export async function onRequestGet({ request, env, params }) {
  if (typeof params.identifier !== 'string' || !validIdentifier.test(params.identifier)) {
    return new Response('Invalid server identifier.', { status: 400 });
  }
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response('Expected a WebSocket upgrade.', { status: 426 });
  }
  if (!isSameOrigin(request)) return new Response('Request origin was rejected.', { status: 403 });

  const [client, server] = Object.values(new WebSocketPair());
  server.accept({ allowHalfOpen: true });

  const ticketResult = await fetchPterodactylJson(
    request,
    env,
    `servers/${params.identifier}/websocket`,
  );
  if (ticketResult.response) {
    const result = await ticketResult.response.json().catch(() => null);
    return sendFailure(server, client, result?.error || 'Could not get a Pterodactyl console ticket.');
  }

  const connection = ticketResult.data?.data;
  if (typeof connection?.socket !== 'string' || typeof connection?.token !== 'string') {
    return sendFailure(server, client, 'Pterodactyl returned invalid console credentials.');
  }

  let upstreamUrl;
  let panelOrigin;
  try {
    const panelUrl = new URL(env.PTERO_URL);
    upstreamUrl = new URL(connection.socket);
    if (upstreamUrl.protocol !== 'wss:' || upstreamUrl.username || upstreamUrl.password || upstreamUrl.hash) {
      return sendFailure(server, client, 'Pterodactyl returned an invalid secure WebSocket address.');
    }
    upstreamUrl.protocol = 'https:';
    panelOrigin = panelUrl.origin;
  } catch {
    return sendFailure(server, client, 'The Pterodactyl panel or Wings WebSocket address is invalid.');
  }

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(upstreamUrl, {
      headers: {
        Upgrade: 'websocket',
        Origin: panelOrigin,
      },
      redirect: 'manual',
    });
  } catch {
    return sendFailure(server, client, 'Cloudflare could not reach Wings. Check its address, TLS certificate, and firewall/port settings.');
  }

  const upstream = upstreamResponse.webSocket;
  if (upstreamResponse.status !== 101 || !upstream) {
    return sendFailure(server, client, `Wings rejected the WebSocket upgrade (${upstreamResponse.status}). Check its configuration and console access.`);
  }

  upstream.binaryType = 'arraybuffer';
  upstream.accept({ allowHalfOpen: true });
  bridge(server, upstream);
  bridge(upstream, server);
  upstream.send(JSON.stringify({ event: 'auth', args: [connection.token] }));

  return upgradeResponse(client);
}
