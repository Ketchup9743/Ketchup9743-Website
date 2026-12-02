# Ketchup9743 Website

A static portfolio deployed on Cloudflare Pages, with Pages Functions providing a private sign-in and a server-side Pterodactyl Client API proxy.

## Deploy to Cloudflare Pages

1. Push this repository to GitHub and create a Pages project from it.
2. Set the build output directory to `public`. No build command is needed.
3. Add the environment variables below in **Settings → Variables and Secrets** for both Production and Preview environments as needed.
4. Create a KV namespace and bind it as `PANEL_SESSIONS` in **Settings → Functions → KV namespace bindings**. Use separate namespaces for Production and Preview.
5. Deploy the project. Cloudflare serves the portfolio files from `public/` and deploys the `functions/` routes alongside them.

| Variable | Description |
| --- | --- |
| `PANEL_USERNAME` | Username for the private portfolio panel. |
| `PANEL_PASSWORD` | Password for the private portfolio panel. |
| `SESSION_SECRET` | Random secret of at least 32 characters used to sign sessions. |
| `PTERO_URL` | HTTPS URL of your Pterodactyl panel, e.g. `https://panel.example.com`. |
| `PTERO_API_KEY` | Pterodactyl Client API key. Store as a secret. |
| `PANEL_SESSIONS` | KV namespace binding used to expire and revoke panel sessions. |

Set the first five values as Cloudflare variables or secrets; store `PANEL_PASSWORD`, `SESSION_SECRET`, and `PTERO_API_KEY` as secrets. Do not commit real values to this repository. Use a Client API key with only the permissions you need: server list plus read access to startup settings and network allocations. Pages Functions keep the key server-side and return only the server limits, startup command and variable metadata, and network allocation details needed by the panel. Startup variable values are not exposed.

The panel provides a server overview with Dashboard, Startup, and Network tabs. These views are read-only; live usage charts, console access, power controls, and editing startup or network settings are not enabled.

## Local development

Use Wrangler Pages to preview the site and Functions:

```sh
npx wrangler pages dev public
```

Create a local `.dev.vars` file with the five values above (use a long random `SESSION_SECRET` and an HTTPS Pterodactyl URL). `.dev.vars` is gitignored. Do not use production credentials for local testing. For local sessions, create KV namespaces with Wrangler and add the binding IDs to `wrangler.toml`:

```sh
npx wrangler kv namespace create PANEL_SESSIONS
npx wrangler kv namespace create PANEL_SESSIONS_PREVIEW
```

```toml
[[kv_namespaces]]
binding = "PANEL_SESSIONS"
id = "<production namespace id>"
preview_id = "<preview namespace id>"
```

For production, consider adding a Cloudflare rate-limiting rule for `/api/auth/login`.

## Personalize the portfolio

Update the current-work, tech-stack, and workflow cards in `public/index.html` with your own projects, tools, and experience levels.
