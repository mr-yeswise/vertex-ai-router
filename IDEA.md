# Ideas

Notes for future work. **Nothing here is implemented or promised** — this is not a
roadmap. The router today is the FastAPI proxy in `main.py`; see [`README.md`](README.md)
for what it actually does and [`CODEBASE.md`](CODEBASE.md) for how it is built.

Considered directions, none of them in the code:

- Policy-driven routing: a config file mapping request metadata to models, regions and
  quotas. Today the client picks the model, and only `gemini-*` ids are accepted.
- Circuit breaking. Today only 429/5xx are retried, with a fixed backoff window
  (`VERTEX_RETRY_*`).
- Per-route latency, token-cost and error-rate metrics with OpenTelemetry export. Today
  the log is the only telemetry; `/health` reports status, project and region.
- A CLI that validates routing config and simulates decisions offline.

If you want one of these, open an issue first: the Gemini-only, credentials-stay-in-your-
own-project design constrains what fits here.
