# LLM API Arena Design

Date: 2026-06-27

## Summary

LLM API Arena is a browser-only workbench for configuring, testing, probing, and benchmarking LLM APIs from a static GitHub Pages deployment. The product is optimized for individual developer use: API keys stay in the browser, providers are called directly from the page, and all results can be exported as portable JSON or CSV.

The core design is not "one chat box with several base URLs." It is a protocol-aware API lab with three connected concepts:

- **Providers**: credentials, base URLs, protocol adapters, headers, and CORS/API health.
- **Models**: concrete model IDs plus declared and observed capabilities.
- **Evaluations**: quick capability probes and repeatable benchmark suites.

## Product Goals

- Support multiple API protocols: Anthropic Messages API, OpenAI Chat Completions API, OpenAI Responses API, and future compatible providers.
- Let users add models by selecting a protocol, filling a base URL and API key, then immediately running a minimal "hi" smoke test before either fetching `/models` or manually adding model IDs.
- Quickly verify model capabilities such as text, image understanding, image generation, server-side tools, reasoning, speech/audio input, and video input.
- Run lightweight benchmarks for capability and performance, borrowing structure from mature evaluation systems without requiring a backend.
- Stay deployable as static files on GitHub Pages.

## Comparable Products

There are adjacent products, but they cover different centers of gravity:

- **OpenRouter**: unified paid routing and marketplace with model lists, rankings, provider routing, and an OpenAI-compatible API. It is closest to the "many providers, one interface" part, but it is itself a hosted provider/router rather than a local browser workbench for testing arbitrary user-supplied endpoints.
- **Artificial Analysis**: independent model and provider analysis across intelligence, speed, cost, and modality leaderboards. It is strongest as an external benchmark/reference site, not a personal API endpoint tester.
- **LMArena / Chatbot Arena**: public human-preference arena and leaderboard. It validates model quality by crowd comparison, not whether a user's own API key, base URL, CORS path, and protocol capabilities work from a static page.
- **LiteLLM**: unified SDK/proxy/gateway for many model providers using OpenAI-style interfaces. It is relevant as an interoperability reference and optional future proxy target, but bundling it directly would move the product away from the no-backend browser-only constraint.

LLM API Arena should therefore position itself as a personal protocol conformance and capability workbench: "Can this endpoint, with this key and protocol, work from my browser, and what can this model actually do?"

## Non-Goals

- No private server, queue, database, or hosted proxy.
- No attempt to bypass provider CORS restrictions.
- No bundled large benchmark datasets such as full MMLU, GSM8K, or HumanEval.
- No public leaderboard in the first version.
- No guarantee that browser-stored API keys are secure against a compromised browser, malicious extension, or shared profile.

## System Shape

The application is a static frontend with a protocol adapter layer. The UI never talks to provider APIs directly; all provider-specific request formats, response parsing, usage accounting, and error normalization live behind adapters.

![LLM API Arena architecture](assets/llm-api-arena-architecture.svg)

```mermaid
flowchart LR
  User[Developer in Browser] --> UI[Static UI]
  UI --> Store[Local Browser Store]
  UI --> Runner[Chat, Probe, Benchmark Runners]
  Runner --> Registry[Protocol Adapter Registry]
  Registry --> OpenAIChat[OpenAI Chat Completions Adapter]
  Registry --> OpenAIResponses[OpenAI Responses Adapter]
  Registry --> Anthropic[Anthropic Messages Adapter]
  Registry --> Future[Future Provider Adapters]
  OpenAIChat --> ProviderAPI[Provider HTTP APIs]
  OpenAIResponses --> ProviderAPI
  Anthropic --> ProviderAPI
  Future --> ProviderAPI
  Runner --> Results[Local Results + Export]
```

## Information Architecture

The first screen should be the working tool, not a marketing page. A compact dashboard layout fits the use case best.

```mermaid
flowchart TB
  App[LLM API Arena]
  App --> Providers[Providers]
  App --> Models[Models]
  App --> Playground[Playground]
  App --> Capabilities[Capability Probes]
  App --> Benchmarks[Benchmarks]
  App --> Results[Results]

  Providers --> ProviderForm[Protocol, Base URL, Key, Headers]
  Providers --> Health[CORS + Auth Health]
  Models --> FetchModels[Fetch Models]
  Models --> ManualModels[Manual Add]
  Playground --> TextChat[Text Chat]
  Playground --> MediaInputs[Image, Audio, Video Inputs]
  Capabilities --> ProbeMatrix[Pass/Fail Capability Matrix]
  Benchmarks --> Suites[Benchmark Suites]
  Results --> Export[JSON/CSV Export]
```

### Providers

Provider records represent API endpoints, not model families. One OpenAI-compatible endpoint and one Anthropic endpoint are separate providers even if they expose similarly named models.

Provider fields:

- `id`
- `name`
- `protocol`: `openai-chat-completions`, `openai-responses`, `anthropic-messages`
- `baseUrl`
- `apiKey`
- `headers`
- `corsStatus`
- `authStatus`
- `modelFetchStatus`
- `createdAt`
- `updatedAt`

### Models

Model records are attached to one provider. Capabilities are split into declared capabilities and observed capabilities because provider metadata is often incomplete.

Model fields:

- `id`
- `providerId`
- `modelId`
- `displayName`
- `declaredCapabilities`
- `observedCapabilities`
- `notes`
- `createdAt`
- `updatedAt`

Capability flags:

- `text`
- `visionInput`
- `imageGeneration`
- `audioInput`
- `videoInput`
- `reasoning`
- `serverTools`
- `clientTools`
- `structuredOutput`
- `streaming`

## Protocol Adapter Contract

Every protocol adapter implements the same app-facing contract:

```ts
type ProtocolAdapter = {
  id: string;
  label: string;
  listModels(provider): Promise<ModelListResult>;
  chat(request): Promise<NormalizedResponse>;
  probe(request): Promise<CapabilityProbeResult>;
  benchmark(request): Promise<BenchmarkCaseResult>;
  normalizeUsage(raw): NormalizedUsage;
  normalizeError(error): NormalizedError;
};
```

This keeps provider-specific differences out of the UI and makes future protocols additive.

Adapter implementations should follow official provider API definitions and official SDK behavior where practical, but the browser-only deployment means the first implementation should use explicit `fetch` request builders instead of bundling Node-oriented SDKs. If an official browser-safe SDK exists for a protocol, it can be wrapped behind the same adapter contract. Third-party compatibility layers such as LiteLLM are useful references and possible optional proxy targets, but should not be a required dependency in the static app because they add weight, another trust boundary, and possible divergence from official provider behavior.

```mermaid
sequenceDiagram
  participant UI
  participant Runner
  participant Adapter
  participant API as Provider API
  participant Store

  UI->>Runner: run chat/probe/benchmark
  Runner->>Adapter: normalized request
  Adapter->>API: provider-specific HTTP request
  API-->>Adapter: provider-specific response
  Adapter-->>Runner: normalized response or normalized error
  Runner->>Store: persist result
  Runner-->>UI: update progress and output
```

### Initial Adapters

OpenAI Chat Completions:

- Model list: `GET /models` when available.
- Chat: `POST /chat/completions`.
- Best for OpenAI-compatible providers and simple text/vision smoke tests.

OpenAI Responses:

- Model list: `GET /models` when available.
- Response generation: `POST /responses`.
- Preferred path for reasoning, multimodal inputs, and server-side tools when provider support is present.

Anthropic Messages:

- Model list: Anthropic `/v1/models`.
- Response generation: Anthropic Messages API.
- Tool probes should distinguish Anthropic server tools from browser-executed client tools.

## Model Add Flow

```mermaid
flowchart TD
  Start[Add Provider] --> ChooseProtocol[Choose Protocol]
  ChooseProtocol --> Credentials[Enter Base URL, API Key, Headers]
  Credentials --> Smoke[Test minimal hi request]
  Smoke --> TestHealth[Test CORS, Auth, and Protocol Shape]
  TestHealth --> Fetch{Fetch /models works?}
  Fetch -->|Yes| Import[Import Model List]
  Fetch -->|No| Manual[Manual Model Entry]
  Import --> Probe[Optional Capability Probes]
  Manual --> Probe
  Probe --> Ready[Models Ready for Playground and Benchmarks]
```

Model fetching should be a best-effort convenience. A failed model list call must not block manual model creation.

The first successful action in the add flow should be a minimal protocol-specific request, such as sending `hi` with a tiny output limit. This gives fast feedback that the key, base URL, selected protocol, request body, CORS path, and response parser are viable before the user spends time configuring model metadata.

## Capability Probes

Capability probes are short, purpose-built smoke tests. They answer "can this model do the thing right now from this browser and provider config?"

Initial probes:

- **Text sanity**: ask for a tiny deterministic response.
- **Vision input**: upload or use a built-in small test image and ask a simple visual question.
- **Image generation**: call the image generation path for adapters that support it.
- **Reasoning**: send a reasoning-enabled request and record whether reasoning controls are accepted.
- **Server web search**: configure provider-specific server tool options and ask for a recent fact with citations or source mentions.
- **Structured output**: request JSON matching a small schema and validate parseability.
- **Streaming**: run a small streamed response and verify incremental chunks.

Probe result fields:

- `probeId`
- `providerId`
- `modelId`
- `status`: `pass`, `fail`, `unsupported`, `blocked`
- `latencyMs`
- `usage`
- `requestSummary`
- `responseSummary`
- `error`
- `rawRequest`
- `rawResponse`

## Benchmark Design

The benchmark runner should follow mature evaluation practice in miniature:

- A suite is a versioned set of cases.
- A case declares required capabilities.
- Scoring is explicit and attached to the case.
- Results store raw output plus normalized metrics.
- Aggregates are derived from immutable run records.

```mermaid
flowchart LR
  Suite[Benchmark Suite] --> Cases[Cases]
  Cases --> Runner[Runner]
  Models[Selected Models] --> Runner
  Runner --> RawRuns[Raw Run Records]
  RawRuns --> Scoring[Scoring Pipeline]
  Scoring --> Metrics[Metrics and Comparison Table]
  RawRuns --> Export[JSON/CSV Export]
```

Suite schema:

```json
{
  "id": "arena-smoke-v1",
  "name": "Arena Smoke Benchmark",
  "version": "1.0.0",
  "cases": [
    {
      "id": "summarization-001",
      "category": "reasoning",
      "requiresCapabilities": ["text"],
      "input": {
        "messages": [
          {
            "role": "user",
            "content": "Summarize this paragraph in three bullets..."
          }
        ]
      },
      "scoring": {
        "type": "contains",
        "expected": ["latency", "cost", "quality"]
      },
      "parameters": {
        "temperature": 0,
        "maxOutputTokens": 256
      }
    }
  ]
}
```

Initial scoring modes:

- `exactMatch`
- `contains`
- `regex`
- `jsonParse`
- `manual`

Later scoring modes:

- `llmJudge`, using a selected judge model.
- `pairwise`, comparing two model outputs.
- `semanticSimilarity`, if a browser-friendly embedding path is added.

Initial metrics:

- success rate
- latency p50, p95, min, max
- total tokens, input tokens, output tokens when provider returns them
- error rate by normalized error category
- score by case and aggregate score by suite

Cost estimation should be deferred until there is a maintained price table or user-supplied pricing config. A stale built-in price table is worse than no cost estimate.

## Benchmark Research Notes

The design borrows concepts from established systems without copying their backend-heavy shape:

- HELM-style separation of scenarios, runs, metrics, and visible prompt/response traces.
- lm-evaluation-harness-style task definitions, deterministic scoring, few-shot support, and metric aggregation.
- OpenAI evals-style custom private evals and JSON-like run records.

The browser-only constraint changes the implementation:

- Small bundled smoke suites are appropriate.
- Large public datasets should be imported by the user or referenced externally.
- Long-running evaluation queues, distributed workers, and hidden judge services are out of scope.
- Every request is constrained by browser CORS, tab lifetime, and provider rate limits.

## Data Storage

Use browser storage first:

- `localStorage` for small app state and settings.
- IndexedDB later for large run records, media attachments, and benchmark suites.
- Export/import as JSON for portability.

API key handling:

- API keys are stored only in the current browser.
- Config export redacts API keys by default.
- The UI must warn that browser storage is not a secure secret manager.
- Users should use limited-scope API keys for this tool.

## Error Handling

Normalize errors into stable categories:

- `cors_blocked`
- `mixed_content_blocked`
- `auth_failed`
- `rate_limited`
- `model_not_found`
- `unsupported_capability`
- `invalid_request`
- `provider_error`
- `network_error`
- `timeout`
- `parse_error`

Each error view should show:

- friendly summary
- provider status code if available
- normalized category
- raw error body in a collapsible debug panel
- suggested next action

## Pure Frontend Constraints

The static deployment model is a product constraint, not an implementation detail.

- If a provider blocks browser CORS requests, the app should report that clearly and keep manual configuration available.
- Mixed-content rules matter: a GitHub Pages HTTPS app cannot reliably call arbitrary plain-HTTP provider endpoints from the browser. HTTPS app to HTTPS API is the preferred path; HTTP app to HTTPS API is generally allowed but not the intended hosted deployment; local HTTP endpoints may receive special browser treatment but should still be detected and explained rather than assumed to work.
- The health check should distinguish likely browser policy failures before or alongside the network request: `cors_blocked`, `mixed_content_blocked`, insecure context, DNS/network failure, and provider auth failure should produce different messages when observable.
- Server-side tools are testable only when the provider executes them, such as provider-hosted web search or image generation.
- Client-side tools can be simulated in the browser, but local filesystem, shell, and private network tools are out of scope.
- Large benchmark runs may be interrupted when the tab sleeps or reloads.
- Secret handling is suitable for personal use, not multi-user SaaS.

## Implementation Phases

### Phase 1: Foundation

- Split the current static app into modules.
- Add provider and model stores.
- Add adapter registry.
- Preserve no-build GitHub Pages deployability.
- Keep the existing OpenAI-compatible chat path working.

### Phase 2: Provider and Model Management

- Add protocol selector.
- Add model list fetching per adapter.
- Add manual model entry.
- Add CORS/auth/model-list health checks.
- Add provider import/export with key redaction.

### Phase 3: Protocol Adapters

- Implement OpenAI Chat Completions adapter.
- Implement OpenAI Responses adapter.
- Implement Anthropic Messages adapter.
- Normalize request, response, usage, and error records.

### Phase 4: Capability Probes

- Add probe runner.
- Add text, vision, structured output, reasoning, server tool, image generation, and streaming probes where supported.
- Store observed capabilities per model.

### Phase 5: Benchmark Runner

- Add suite schema and bundled smoke suite.
- Add deterministic scoring modes.
- Add run progress, stop/resume boundaries, and result export.
- Add aggregate metrics table.

### Phase 6: Review and Polish

- Add raw request/response inspectors.
- Improve mobile layout.
- Add documentation for provider-specific setup.
- Add sample benchmark suite imports.

## Open Design Questions

- Whether to introduce a lightweight build step later. The current recommendation is no build step until module complexity makes it necessary.
- Whether to support streaming in the first protocol-adapter pass or after core non-streaming paths are stable.
- Whether image generation should be part of the OpenAI Responses adapter, a separate Images adapter, or both.
- Whether large run records should move to IndexedDB immediately or only after localStorage becomes limiting.

## References

- OpenAI Chat Completions API: https://platform.openai.com/docs/api-reference/chat
- OpenAI Responses API: https://platform.openai.com/docs/api-reference/responses
- OpenAI Models API: https://platform.openai.com/docs/api-reference/models/list
- Anthropic Messages API: https://docs.anthropic.com/en/api/messages
- Anthropic Models API: https://docs.anthropic.com/en/api/models-list
- Anthropic tool use: https://docs.anthropic.com/en/docs/agents-and-tools/tool-use/overview
- Anthropic vision: https://docs.anthropic.com/en/docs/build-with-claude/vision
- OpenRouter: https://openrouter.ai/
- Artificial Analysis: https://artificialanalysis.ai/
- LMArena: https://lmarena.ai/
- LiteLLM: https://docs.litellm.ai/
- HELM: https://github.com/stanford-crfm/helm
- lm-evaluation-harness: https://github.com/EleutherAI/lm-evaluation-harness
- OpenAI Evals: https://github.com/openai/evals
