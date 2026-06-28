export const PROTOCOLS = {
  "openai-chat-completions": {
    label: "OpenAI Chat Completions",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1-mini",
    capabilities: ["text", "streaming"],
  },
  "openai-responses": {
    label: "OpenAI Responses",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1-mini",
    capabilities: ["text", "visionInput", "reasoning", "structuredOutput", "serverTools", "streaming"],
  },
  "anthropic-messages": {
    label: "Anthropic Messages",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-20250514",
    capabilities: ["text", "visionInput", "clientTools", "streaming"],
  },
};

export const CAPABILITIES = [
  { id: "text", label: "Text", description: "Sends a minimal text request and verifies the API key, endpoint, model id, and response parser." },
  { id: "visionInput", label: "Vision", description: "Checks whether the selected model API can accept image inputs in the current protocol format." },
  { id: "imageGeneration", label: "Image Gen", description: "Checks whether this model API exposes a supported image generation path or configured image tool." },
  { id: "audioInput", label: "Audio", description: "Tracks whether the selected model API can accept audio inputs through the configured protocol." },
  { id: "videoInput", label: "Video", description: "Tracks whether the selected model API can accept video inputs through the configured protocol." },
  { id: "reasoning", label: "Reasoning", description: "Checks whether the model API declares reasoning controls or requires manual verification for reasoning behavior." },
  { id: "serverTools", label: "Server Tools", description: "Checks provider-executed tools such as hosted search or hosted image generation declared on the API." },
  { id: "clientTools", label: "Client Tools", description: "Checks browser-executed function tools where the model calls a function and Arena runs the executor." },
  { id: "structuredOutput", label: "JSON", description: "Requests a small JSON object and validates that the returned text parses as structured output." },
  { id: "streaming", label: "Streaming", description: "Tracks whether this model API supports incremental response streaming through the selected protocol." },
];

export function createProvider(input = {}) {
  const protocol = input.protocol || "openai-chat-completions";
  const spec = PROTOCOLS[protocol] || PROTOCOLS["openai-chat-completions"];
  const now = new Date().toISOString();

  const hasModel = Object.prototype.hasOwnProperty.call(input, "model");

  return {
    id: input.id || `provider-${randomId()}`,
    name: input.name || spec.label,
    protocol,
    baseUrl: input.baseUrl || spec.defaultBaseUrl,
    model: hasModel ? input.model : spec.defaultModel,
    fetchedModels: input.fetchedModels || [],
    manualModels: input.manualModels || [],
    tools: normalizeProviderToolCatalog(input.tools || []),
    apiKey: input.apiKey || "",
    headers: input.headers || "{}",
    declaredCapabilities: input.declaredCapabilities || [...spec.capabilities],
    observedCapabilities: input.observedCapabilities || {},
    corsStatus: input.corsStatus || "unknown",
    authStatus: input.authStatus || "unknown",
    modelFetchStatus: input.modelFetchStatus || "unknown",
    lastSmoke: input.lastSmoke || null,
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
  };
}

export function normalizeProviderTools(tools = []) {
  return normalizeProviderToolCatalog(tools).filter((tool) => {
    if (!tool.enabled) return false;
    if (tool.mode === "server") return Boolean(tool.serverType);
    return Boolean(tool.name);
  });
}

function normalizeProviderToolCatalog(tools = []) {
  return (Array.isArray(tools) ? tools : [])
    .map((tool) => {
      const mode = tool?.mode === "server" ? "server" : "local";
      const name = String(tool?.name || "").trim();
      const serverType = String(tool?.serverType || "").trim();
      const idBase = name || serverType || randomId();
      const normalized = {
        id: tool?.id || `tool-${slugId(idBase)}`,
        enabled: tool?.enabled !== false,
        mode,
        name,
        description: String(tool?.description || "").trim(),
        serverType,
        parameters: plainObject(tool?.parameters) ? tool.parameters : {},
        config: plainObject(tool?.config) ? tool.config : {},
      };
      const kind = String(tool?.kind || "").trim();
      const templateId = String(tool?.templateId || "").trim();
      if (kind) normalized.kind = kind;
      if (templateId) normalized.templateId = templateId;
      return normalized;
    })
    .filter((tool) => (tool.mode === "server" ? tool.serverType : tool.name));
}

export function parseHeaders(input) {
  const trimmed = String(input || "").trim();
  if (!trimmed) return {};

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    throw new Error(`Invalid headers JSON: ${error.message}`);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Extra headers must be a JSON object");
  }

  return parsed;
}

export function buildEndpoint(provider, path) {
  const suffix = String(path || "").replace(/^\/+/, "");
  const base = apiRootForPath(String(provider.baseUrl || "").replace(/\/+$/, ""), suffix);
  if (!suffix) return base;
  if (base.endsWith(`/${suffix}`)) return base;
  return `${base}/${suffix}`;
}

function apiRootForPath(base, suffix) {
  const operationPaths = ["chat/completions", "responses", "messages", "models", "images/generations", "images/edits"];
  const operation = operationPaths.find((item) => base.endsWith(`/${item}`));
  if (!operation || operation === suffix) return base;
  return base.slice(0, -operation.length).replace(/\/+$/, "");
}

export function parseEventStream(text) {
  return String(text || "")
    .split(/\n\n+/)
    .map((block) => {
      const dataLines = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .filter(Boolean);
      if (!dataLines.length) return null;
      const data = dataLines.join("\n");
      if (data === "[DONE]") return null;
      try {
        return JSON.parse(data);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export function createEventStreamParser(onEvent) {
  let buffer = "";

  return {
    push(chunk) {
      buffer += String(chunk || "");
      const parts = buffer.split(/\n\n+/);
      buffer = parts.pop() || "";
      for (const part of parts) {
        for (const event of parseEventStream(`${part}\n\n`)) {
          onEvent(event);
        }
      }
    },
    flush() {
      if (!buffer.trim()) return;
      for (const event of parseEventStream(`${buffer}\n\n`)) {
        onEvent(event);
      }
      buffer = "";
    },
  };
}

export function extractResponsesText(payloadOrEvents) {
  if (Array.isArray(payloadOrEvents)) {
    const doneText = payloadOrEvents
      .filter((event) => event.type === "response.output_text.done")
      .map((event) => event.text || "")
      .join("");
    if (doneText) return doneText;
    return payloadOrEvents
      .filter((event) => event.type === "response.output_text.delta")
      .map((event) => event.delta || "")
      .join("");
  }

  const payload = payloadOrEvents || {};
  if (payload.output_text) return payload.output_text;
  return (payload.output || [])
    .flatMap((item) => item.content || [])
    .map((part) => part.text || "")
    .join("");
}

export function buildResponsesPayload(model, input, options = {}) {
  const payload = { model, input };
  if (options.json) payload.text = { format: { type: "json_object" } };
  if (options.stream) payload.stream = true;
  if (Array.isArray(options.tools) && options.tools.length) payload.tools = options.tools;
  return payload;
}

export function promptMessagesForChat(chatMessages, systemPrompt, userMessage, images = []) {
  const messages = [];
  const system = systemPrompt.trim();
  if (system) messages.push({ role: "system", content: system });
  chatMessages.forEach((message) => {
    messages.push({
      role: message.role,
      content: message.content,
      images: [],
    });
  });
  messages.push({ role: "user", content: userMessage, images });
  return messages;
}

export function recentConversationImages(chatMessages = [], count = 5) {
  const limit = Math.max(1, Math.min(5, Math.floor(Number(count) || 1)));
  const images = [];
  for (let messageIndex = chatMessages.length - 1; messageIndex >= 0; messageIndex -= 1) {
    const messageImages = Array.isArray(chatMessages[messageIndex]?.images) ? chatMessages[messageIndex].images : [];
    for (let imageIndex = messageImages.length - 1; imageIndex >= 0; imageIndex -= 1) {
      const image = messageImages[imageIndex];
      if (!image?.dataUrl) continue;
      images.push(image);
      if (images.length >= limit) return images;
    }
  }
  return images;
}

export function buildImageReferenceIndex(chatMessages = []) {
  const index = new Map();
  for (const message of chatMessages || []) {
    for (const image of message?.images || []) {
      if (!image?.dataUrl) continue;
      for (const id of imageReferenceIds(image)) {
        if (!index.has(id)) index.set(id, image);
      }
    }
  }
  return index;
}

function imageReferenceIds(image) {
  return [image.id, image.artifactId].filter((id) => typeof id === "string" && id.trim());
}

export function extractChatCompletionsText(payloadOrEvents) {
  if (Array.isArray(payloadOrEvents)) {
    return payloadOrEvents.map(streamEventText).join("");
  }

  return payloadOrEvents?.choices?.[0]?.message?.content || "";
}

export function extractAnthropicText(payloadOrEvents) {
  if (Array.isArray(payloadOrEvents)) {
    return payloadOrEvents.map(streamEventText).join("");
  }

  return (payloadOrEvents?.content || []).map((part) => part.text || "").join("");
}

export function streamEventText(event) {
  if (!event || typeof event !== "object") return "";

  if (event.type === "response.output_text.delta") return event.delta || "";
  if (event.type === "response.output_text.done") return "";

  const chatDelta = event.choices?.[0]?.delta?.content;
  if (typeof chatDelta === "string") return chatDelta;

  if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
    return event.delta.text || "";
  }

  return "";
}

export function classifyBrowserPolicy(appOrigin, apiUrl) {
  let page;
  let api;
  try {
    page = new URL(appOrigin);
    api = new URL(apiUrl);
  } catch {
    return {
      category: "invalid_request",
      message: "The app origin or API URL is invalid.",
    };
  }

  if (page.protocol === "https:" && api.protocol === "http:" && !isPotentiallyTrustworthyLocal(api.hostname)) {
    return {
      category: "mixed_content_blocked",
      message: "HTTPS pages cannot call plain HTTP provider endpoints in most browsers.",
    };
  }

  return {
    category: "ok",
    message: "Browser policy check passed before request.",
  };
}

export function normalizeError(error) {
  const message = error?.message || String(error);
  const lower = message.toLowerCase();

  if (error?.category) return error;
  if (lower.includes("mixed content")) return categorized("mixed_content_blocked", message);
  if (lower.includes("failed to fetch") || lower.includes("cors")) return categorized("cors_blocked", message);
  if (lower.includes("401") || lower.includes("403") || lower.includes("unauthorized") || lower.includes("forbidden")) {
    return categorized("auth_failed", message);
  }
  if (lower.includes("429") || lower.includes("rate limit")) return categorized("rate_limited", message);
  if (lower.includes("model") && lower.includes("not found")) return categorized("model_not_found", message);
  if (lower.includes("unsupported")) return categorized("unsupported_capability", message);
  if (lower.includes("json") || lower.includes("parse")) return categorized("parse_error", message);
  if (lower.includes("timeout")) return categorized("timeout", message);
  if (lower.includes("network")) return categorized("network_error", message);

  return categorized("provider_error", message);
}

export function aggregateResults(results) {
  const total = results.length;
  const successes = results.filter((result) => result.status === "ok" || result.status === "chat").length;
  const errors = total - successes;
  const latencies = results
    .map((result) => result.latencyMs)
    .filter((latency) => Number.isFinite(latency))
    .sort((a, b) => a - b);
  const totalTokens = results.reduce((sum, result) => sum + (Number(result.tokens) || 0), 0);

  return {
    total,
    successes,
    errors,
    successRate: total ? round(successes / total, 3) : 0,
    latencyP50: percentile(latencies, 0.5),
    latencyP95: percentile(latencies, 0.95),
    totalTokens,
  };
}

export function redactedState(state) {
  return {
    ...state,
    providers: state.providers.map((provider) => ({ ...provider, apiKey: "" })),
  };
}

export function persistedState(state) {
  return {
    ...state,
    chatMessages: (state.chatMessages || []).map((message) => ({
      ...message,
      images: (message.images || []).map((image) => ({
        id: image.id,
        artifactId: image.artifactId,
        name: image.name,
        type: image.type,
        omitted: true,
      })),
    })),
  };
}

function categorized(category, message) {
  return { category, message };
}

function percentile(values, point) {
  if (!values.length) return null;
  const index = Math.ceil(values.length * point) - 1;
  return values[Math.max(0, Math.min(values.length - 1, index))];
}

function round(value, digits) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().slice(0, 8);
  return Math.random().toString(36).slice(2, 10);
}

function plainObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function slugId(value) {
  return String(value || "tool")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "tool";
}

function isPotentiallyTrustworthyLocal(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}
