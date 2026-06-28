# LLM API Arena

LLM API Arena is a browser-only workbench for configuring, testing, probing, and benchmarking LLM APIs. It is built with React, Vite, and Mantine, then deployed as static files.

## Features

- Configure OpenAI Chat Completions, OpenAI Responses, and Anthropic Messages endpoints.
- Store API keys only in the current browser with `localStorage`.
- Run a fast `hi` smoke test before spending time on model metadata.
- Manage provider endpoints and each provider's model catalog in one place.
- Fetch `/models` where the provider supports it, or add model IDs manually from the Providers page.
- Chat with the selected provider and record latency/token metadata.
- Stream OpenAI Responses-style Server-Sent Events into the Playground as deltas arrive.
- Run capability probes for text and structured JSON, with manual/unsupported states for richer modalities.
- Run lightweight benchmark prompts across one or more providers.
- Export results as JSON or CSV.
- Export/import provider configuration with API keys redacted.

## Run locally

Install dependencies and start the Vite dev server:

```sh
npm install
npm run dev
```

Then visit the local URL printed by Vite.

## Test

```sh
npm test
npm run build
```

The tests cover protocol-independent core behavior: provider defaults, header parsing, endpoint building, browser policy classification, error normalization, and result aggregation.

## Deploy to GitHub Pages

Run `npm run build` and publish the generated `dist/` directory. A GitHub Actions workflow can use the standard sequence `npm ci`, `npm test`, and `npm run build`.

## Browser API compatibility

Direct browser calls require the provider to allow CORS from the page origin. This app cannot bypass CORS from static GitHub Pages.

Mixed-content rules also matter. An HTTPS GitHub Pages deployment generally cannot call a plain HTTP API endpoint unless the browser treats the target as a trustworthy local endpoint. Prefer HTTPS provider URLs for hosted use.

For OpenAI Responses-compatible local gateways, the API endpoint may be either a base URL such as `http://localhost:8765/v1` or the full operation URL such as `http://localhost:8765/v1/responses`. If the gateway returns Server-Sent Events, the app parses the completed response stream.

Because API keys are entered into the browser, use limited-scope keys and avoid sharing the browser profile or exported local storage.
