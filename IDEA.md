A policy-driven request router that dispatches Gemini and Vertex AI     Agent platofrm APi through google cloud Auth 

- Define YAML routing policies mapping request metadata to models, regions, and quotas.
- Expose an OpenAI-compatible HTTP proxy with streaming, retries, and circuit breaking.
- Track per-route latency, token cost, error rates, and emit OpenTelemetry metrics.
- Provide a CLI to validate policies and simulate routing decisions offline.
