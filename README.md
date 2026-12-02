# Ketchup9743 Website

Static portfolio and authenticated Cloudflare Pages panel for a Pterodactyl server account.

## Cloudflare Pages

- Repository root: leave blank.
- Build command: none.
- Build output directory: `public`.
- Runtime variables/secrets: `PANEL_USERNAME`, `PANEL_PASSWORD`, `SESSION_SECRET`, `PTERO_URL`, and `PTERO_API_KEY`.
- KV binding: `PANEL_SESSIONS`, configured in `wrangler.toml`.
- Optional “Remember this browser” sign-in lasts 30 days; unchecked sign-in lasts 8 hours.

Store `PANEL_PASSWORD`, `SESSION_SECRET`, and `PTERO_API_KEY` as Cloudflare secrets. `SESSION_SECRET` must be at least 32 characters. Keep `.env` private; it is Git-ignored. After changing configuration, deploy the production branch again.

`PTERO_URL` must be the HTTPS origin of the Pterodactyl panel. `PTERO_API_KEY` must be a Client API key. The key must have access to the selected servers and the Pterodactyl permissions required by the actions you use.

## Panel features

The authenticated panel includes:

- Live CPU, memory, disk, network, and uptime metrics. Resource values refresh every two seconds and show used/max; a zero limit is shown as unlimited. The dashboard includes rolling CPU, memory, and network-throughput charts plus the primary allocation address.
- Immediate Start, Restart, and Stop controls, and the Pterodactyl WebSocket console.
- Server file browsing, text editing, folder creation, rename, and delete.
- Database, schedule, subuser, backup, network, startup, settings, and activity views with supported Client API actions.
- A Mods tab with read-only `usage --memory`, `usage --cpu`, and `usage --storage` commands. Each fetches fresh used/max resource values from Pterodactyl.
- The portfolio tech stack is loaded from `public/tech.json`; edit its `technologies` array with `{ "name": "...", "level": "..." }` entries.

Actions are limited by the permissions of the configured Pterodactyl Client API key. Console access is proxied through Pages using a short-lived ticket and the panel's origin; the API key and ticket remain server-side. File deletes, backup restores, server reinstall, and power operations can affect server data or availability.

Cloudflare must be able to reach the Wings WebSocket address returned by Pterodactyl over `wss://`, with a valid TLS certificate. If the console still cannot connect, check Wings reachability from Cloudflare, firewall/port settings, and the Client API key's console permission.

## Local checks

Run `node --check` on the JavaScript files. Pages Functions can be previewed using Wrangler Pages with a local KV binding and local environment variables.