# Ketchup9743 Website

Static portfolio and authenticated Cloudflare Pages panel for a Pterodactyl server account.

## Cloudflare Pages

- Repository root: leave blank.
- Build command: none.
- Build output directory: `public`.
- Runtime variables/secrets: `PANEL_USERNAME`, `PANEL_PASSWORD`, `SESSION_SECRET`, `PTERO_URL`, and `PTERO_API_KEY`.
- KV binding: `PANEL_SESSIONS`, configured in `wrangler.toml`.

Store `PANEL_PASSWORD`, `SESSION_SECRET`, and `PTERO_API_KEY` as Cloudflare secrets. `SESSION_SECRET` must be at least 32 characters. Keep `.env` private; it is Git-ignored. After changing configuration, deploy the production branch again.

`PTERO_URL` must be the HTTPS origin of the Pterodactyl panel. `PTERO_API_KEY` must be a Client API key. The key must have access to the selected servers and the Pterodactyl permissions required by the actions you use.

## Panel features

The authenticated panel includes:

- Live CPU, memory, disk, network, and uptime metrics. Resource values refresh every five seconds and show used/max; a zero limit is shown as unlimited.
- Dashboard power controls and the Pterodactyl WebSocket console.
- Server file browsing, text editing, folder creation, rename, and delete.
- Database, schedule, subuser, backup, network, startup, settings, and activity views with supported Client API actions.
- A Mods page reserved for the custom commands you choose to add.

Actions are limited by the permissions of the configured Pterodactyl Client API key. Console access connects to the Pterodactyl WebSocket using a short-lived ticket; the API key remains server-side. File deletes, backup restores, server reinstall, and power operations can affect server data or availability.

The browser must be able to reach the Wings WebSocket address returned by Pterodactyl over `wss://`, with a valid TLS certificate. If the console still cannot connect, check Wings reachability, firewall/port settings, origin allowlisting, and the Client API key's console permission.

## Local checks

Run `node --check` on the JavaScript files. Pages Functions can be previewed using Wrangler Pages with a local KV binding and local environment variables.