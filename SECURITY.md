# <img src="docs/assets/icons/shield-adc.svg" width="24" height="24" align="absmiddle" /> Security policy

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/security-boundary-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/security-boundary-light.svg" />
    <img alt="Vertex AI Router Security Boundary" src="docs/assets/security-boundary-light.svg" width="100%" />
  </picture>
</p>

## Supported versions

The project is developed on `main` and has no long-lived release branches. Fixes land on
`main`; the Windows builds CI publishes from `main` are the only binaries. If you run an
older build, reproduce on the current `main` before reporting.

## Reporting a vulnerability

Use GitHub's private reporting: **Security → Report a vulnerability** on
<https://github.com/mr-yeswise/vertex-ai-router>. That opens a private advisory visible
only to the maintainer. Please do not open a public issue for anything that involves
credential handling, request forwarding or the Router Studio proxy.

Include what you need to make the report reproducible: affected file or endpoint, the
request that triggers it, the version or commit, and your OS and Python version.

## What the project treats as a vulnerability

- Reading `PROXY_API_KEY`, the project id or a service-account key from a place other than
  the documented settings file, the environment, or the caller's own request.
- Getting a request routed to a host outside Vertex AI, or the Studio proxy (`backend/`)
  reaching a host outside its SSRF allow-list.
- Bypassing the bearer check on `/v1/*`, or the `X-App-Proxy` / WebSocket auth check on `/api-proxy` and `/ws-proxy`.
- A path where a key ends up in a log, an error body, or a git-committed file.

## Operator responsibilities

- Keep `ROUTER_HOST` / `API_BACKEND_HOST` on `127.0.0.1`. The router is guarded only by
  `PROXY_API_KEY`, so exposing it means anyone who reaches the port and knows the key spends
  your Google Cloud budget.
- Use a random key of at least 24 characters (`openssl rand -base64 32`). Startup refuses
  short and placeholder keys on purpose.
- Keep `.env` and the desktop app's `router.env` unreadable to other users (the apps write
  mode 0600) and out of version control.
- Rotate `PROXY_API_KEY` by editing `.env` and restarting; there is no key store to clean
  up. Rotate a service-account key in Google Cloud, then update
  `GOOGLE_APPLICATION_CREDENTIALS`.

The router holds credentials for your Google Cloud project and forwards prompts there.
Nothing else leaves the machine: there is no telemetry and no third-party endpoint.
