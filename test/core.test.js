import test from "node:test";
import assert from "node:assert/strict";

import {
  aggregateResults,
  buildImageReferenceIndex,
  buildEndpoint,
  buildResponsesPayload,
  CAPABILITIES,
  classifyBrowserPolicy,
  createProvider,
  createEventStreamParser,
  extractAnthropicText,
  extractChatCompletionsText,
  extractResponsesText,
  normalizeProviderTools,
  normalizeError,
  parseEventStream,
  parseHeaders,
  promptMessagesForChat,
  persistedState,
  recentConversationImages,
  streamEventText,
} from "../src/core.js";

test("createProvider returns a complete OpenAI-compatible provider", () => {
  const provider = createProvider({ name: "Local", baseUrl: "http://localhost:11434/v1" });

  assert.equal(provider.name, "Local");
  assert.equal(provider.protocol, "openai-chat-completions");
  assert.equal(provider.baseUrl, "http://localhost:11434/v1");
  assert.equal(provider.model, "gpt-4.1-mini");
  assert.deepEqual(provider.declaredCapabilities, ["text", "streaming"]);
  assert.match(provider.id, /^provider-/);
});

test("capabilities include descriptions for probe selection and results", () => {
  assert.ok(CAPABILITIES.length > 0);
  assert.ok(CAPABILITIES.every((capability) => typeof capability.description === "string" && capability.description.length > 20));
});

test("createProvider preserves fetched and manual model catalogs", () => {
  const provider = createProvider({
    name: "Custom",
    model: "custom-default",
    fetchedModels: ["custom-default", "remote-model"],
    manualModels: ["manual-model"],
  });

  assert.deepEqual(provider.fetchedModels, ["custom-default", "remote-model"]);
  assert.deepEqual(provider.manualModels, ["manual-model"]);
});

test("createProvider preserves an explicitly empty model", () => {
  const provider = createProvider({ name: "Custom", model: "" });

  assert.equal(provider.model, "");
});

test("createProvider preserves provider tool catalogs", () => {
  const provider = createProvider({
    name: "Tool Provider",
    tools: [
      {
        id: "tool-search",
        enabled: true,
        mode: "server",
        name: "web_search",
        serverType: "web_search_preview",
        config: { search_context_size: "low" },
      },
    ],
  });

  assert.deepEqual(provider.tools, [
    {
      id: "tool-search",
      enabled: true,
      mode: "server",
      name: "web_search",
      description: "",
      serverType: "web_search_preview",
      parameters: {},
      config: { search_context_size: "low" },
    },
  ]);
});

test("normalizeProviderTools filters disabled and invalid tools", () => {
  assert.deepEqual(
    normalizeProviderTools([
      { enabled: false, mode: "server", serverType: "web_search_preview" },
      { enabled: true, mode: "local", name: "", parameters: {} },
      { enabled: true, mode: "local", name: "lookup", parameters: { type: "object" } },
    ]),
    [
      {
        id: "tool-lookup",
        enabled: true,
        mode: "local",
        name: "lookup",
        description: "",
        serverType: "",
        parameters: { type: "object" },
        config: {},
      },
    ],
  );
});

test("parseHeaders accepts JSON objects and rejects non-object JSON", () => {
  assert.deepEqual(parseHeaders('{"X-Test":"1"}'), { "X-Test": "1" });
  assert.deepEqual(parseHeaders(""), {});
  assert.throws(() => parseHeaders("[]"), /JSON object/);
  assert.throws(() => parseHeaders("{bad"), /Invalid headers JSON/);
});

test("buildEndpoint removes trailing slashes and appends protocol paths", () => {
  assert.equal(
    buildEndpoint({ baseUrl: "https://api.openai.com/v1/" }, "chat/completions"),
    "https://api.openai.com/v1/chat/completions",
  );
  assert.equal(
    buildEndpoint({ baseUrl: "https://api.anthropic.com/v1" }, "/messages"),
    "https://api.anthropic.com/v1/messages",
  );
});

test("buildEndpoint accepts a full operation endpoint without duplicating the path", () => {
  assert.equal(
    buildEndpoint({ baseUrl: "http://localhost:8765/v1/responses" }, "responses"),
    "http://localhost:8765/v1/responses",
  );
});

test("buildEndpoint derives api root from a full operation endpoint for other paths", () => {
  assert.equal(
    buildEndpoint({ baseUrl: "http://localhost:8765/v1/responses" }, "images/generations"),
    "http://localhost:8765/v1/images/generations",
  );
  assert.equal(
    buildEndpoint({ baseUrl: "http://localhost:8765/v1/responses" }, "models"),
    "http://localhost:8765/v1/models",
  );
});

test("promptMessagesForChat omits historical images but keeps current attachments", () => {
  const currentImage = { id: "current", name: "current.png", dataUrl: "data:image/png;base64,CURRENT" };
  const historicalImage = { id: "old", name: "old.png", dataUrl: "data:image/png;base64,HUGE" };

  assert.deepEqual(
    promptMessagesForChat(
      [
        { role: "user", content: "edit this", images: [historicalImage] },
        { role: "assistant", content: "Edited via Images API.", images: [historicalImage] },
      ],
      "Be concise.",
      "what changed?",
      [currentImage],
    ),
    [
      { role: "system", content: "Be concise." },
      { role: "user", content: "edit this", images: [] },
      { role: "assistant", content: "Edited via Images API.", images: [] },
      { role: "user", content: "what changed?", images: [currentImage] },
    ],
  );
});

test("recentConversationImages returns newest conversation images without mutating prompt history", () => {
  const first = { id: "first", name: "first.png", dataUrl: "data:image/png;base64,FIRST" };
  const second = { id: "second", name: "second.png", dataUrl: "data:image/png;base64,SECOND" };
  const missingData = { id: "missing", name: "missing.png", artifactId: "artifact-only" };

  assert.deepEqual(
    recentConversationImages(
      [
        { role: "assistant", content: "first", images: [first] },
        { role: "user", content: "no image" },
        { role: "assistant", content: "second", images: [missingData, second] },
      ],
      2,
    ),
    [second, first],
  );
});

test("buildImageReferenceIndex resolves image ids and artifact ids", () => {
  const image = {
    id: "img-visible",
    artifactId: "artifact-visible",
    name: "visible.png",
    dataUrl: "data:image/png;base64,VISIBLE",
  };

  const index = buildImageReferenceIndex([
    { role: "assistant", content: "generated", images: [image] },
  ]);

  assert.equal(index.get("img-visible"), image);
  assert.equal(index.get("artifact-visible"), image);
});

test("persistedState strips image data from chat history for localStorage", () => {
  const state = {
    selectedProviderId: "p1",
    providers: [{ id: "p1", apiKey: "secret" }],
    chatMessages: [
      {
        role: "assistant",
        content: "Generated image",
        images: [{ id: "img1", artifactId: "artifact-1", name: "image.png", type: "image/png", dataUrl: "data:image/png;base64,HUGE" }],
      },
    ],
    results: [{ status: "chat" }],
  };

  assert.deepEqual(persistedState(state), {
    selectedProviderId: "p1",
    providers: [{ id: "p1", apiKey: "secret" }],
    chatMessages: [
      {
        role: "assistant",
        content: "Generated image",
        images: [{ id: "img1", artifactId: "artifact-1", name: "image.png", type: "image/png", omitted: true }],
      },
    ],
    results: [{ status: "chat" }],
  });
});

test("parseEventStream extracts JSON payloads from Responses SSE output", () => {
  const events = parseEventStream(`event: response.output_text.delta
data: {"type":"response.output_text.delta","delta":"Hi"}

event: response.completed
data: {"type":"response.completed","response":{"usage":{"total_tokens":20}}}

`);

  assert.equal(events.length, 2);
  assert.equal(events[0].type, "response.output_text.delta");
  assert.equal(events[0].delta, "Hi");
  assert.equal(events[1].response.usage.total_tokens, 20);
  assert.equal(extractResponsesText(events), "Hi");
});

test("createEventStreamParser emits events across arbitrary chunks", () => {
  const events = [];
  const parser = createEventStreamParser((event) => events.push(event));

  parser.push('event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"He"}\n');
  parser.push('\nevent: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"llo"}\n\n');
  parser.flush();

  assert.equal(events.length, 2);
  assert.equal(extractResponsesText(events), "Hello");
});

test("buildResponsesPayload omits optional generation parameters by default", () => {
  assert.deepEqual(
    buildResponsesPayload("gpt-5.5", [{ role: "user", content: "hi" }]),
    {
      model: "gpt-5.5",
      input: [{ role: "user", content: "hi" }],
    },
  );
});

test("buildResponsesPayload can request streaming output", () => {
  assert.deepEqual(
    buildResponsesPayload("gpt-5.5", [{ role: "user", content: "hi" }], { stream: true }),
    {
      model: "gpt-5.5",
      input: [{ role: "user", content: "hi" }],
      stream: true,
    },
  );
});

test("streamEventText normalizes text deltas across supported protocols", () => {
  assert.equal(streamEventText({ type: "response.output_text.delta", delta: "Re" }), "Re");
  assert.equal(streamEventText({ choices: [{ delta: { content: "Ch" } }] }), "Ch");
  assert.equal(streamEventText({ type: "content_block_delta", delta: { type: "text_delta", text: "An" } }), "An");
});

test("stream extractors rebuild text from SSE events", () => {
  assert.equal(extractChatCompletionsText([{ choices: [{ delta: { content: "Hel" } }] }, { choices: [{ delta: { content: "lo" } }] }]), "Hello");
  assert.equal(extractAnthropicText([{ type: "content_block_delta", delta: { type: "text_delta", text: "Hi" } }]), "Hi");
});

test("classifyBrowserPolicy detects mixed content before fetch", () => {
  assert.equal(
    classifyBrowserPolicy("https://example.github.io", "http://api.example.com/v1").category,
    "mixed_content_blocked",
  );
  assert.equal(classifyBrowserPolicy("https://example.github.io", "https://api.example.com/v1").category, "ok");
  assert.equal(classifyBrowserPolicy("http://localhost:8080", "http://localhost:11434/v1").category, "ok");
});

test("normalizeError produces stable categories", () => {
  assert.equal(normalizeError(new TypeError("Failed to fetch")).category, "cors_blocked");
  assert.equal(normalizeError(new Error("401: bad key")).category, "auth_failed");
  assert.equal(normalizeError(new Error("429: slow down")).category, "rate_limited");
  assert.equal(normalizeError(new Error("model not found")).category, "model_not_found");
});

test("aggregateResults summarizes run records", () => {
  const summary = aggregateResults([
    { status: "ok", latencyMs: 100, tokens: 10 },
    { status: "ok", latencyMs: 300, tokens: 30 },
    { status: "error", latencyMs: 50, tokens: null },
  ]);

  assert.equal(summary.total, 3);
  assert.equal(summary.successes, 2);
  assert.equal(summary.errors, 1);
  assert.equal(summary.successRate, 0.667);
  assert.equal(summary.latencyP50, 100);
  assert.equal(summary.latencyP95, 300);
  assert.equal(summary.totalTokens, 40);
});
