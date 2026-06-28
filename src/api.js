import {
  buildEndpoint,
  buildResponsesPayload,
  classifyBrowserPolicy,
  createEventStreamParser,
  extractAnthropicText,
  extractChatCompletionsText,
  extractResponsesText,
  normalizeError,
  parseEventStream,
  parseHeaders,
  streamEventText,
} from "./core.js";
import { cleanObject } from "./objectUtils.js";
import { buildToolOptionsForProtocol } from "./toolSpecs.js";
import { runOpenAIResponsesToolLoop, uniqueImages } from "./toolRuntime.js";
import { createImageApiToolExecutors } from "./tools/imageApiTool.js";

export { buildToolOptionsForProtocol } from "./toolSpecs.js";
export { cleanObject } from "./objectUtils.js";

export const STORAGE_KEY = "llm-api-arena-state-v2";

export const adapters = {
  "openai-chat-completions": {
    async chat(provider, messages, options = {}) {
      const formattedMessages = formatMessagesForProtocol(provider.protocol, messages);
      const toolOptions = buildToolOptionsForProtocol(provider.protocol, provider.tools);
      const payload = await fetchJson(provider, "chat/completions", {
        model: provider.model,
        messages: formattedMessages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 512,
        stream: shouldStream(options),
        response_format: options.json ? { type: "json_object" } : undefined,
        stream_options: shouldStream(options) ? { include_usage: true } : undefined,
        ...toolOptions,
      }, {
        onEvent: streamTextHandler(options),
      });
      return {
        text: extractChatCompletionsText(payload.events || payload),
        usage: payload.usage || extractChatUsage(payload.events) || {},
        raw: payload,
      };
    },
    async listModels(provider) {
      const payload = await fetchJson(provider, "models", null, { method: "GET" });
      return (payload.data || []).map((item) => item.id).filter(Boolean);
    },
  },
  "openai-responses": {
    async chat(provider, messages, options = {}) {
      const input = formatMessagesForProtocol(provider.protocol, messages);
      const toolOptions = buildToolOptionsForProtocol(provider.protocol, provider.tools);
      const payload = await runOpenAIResponsesTurn(provider, input, toolOptions.tools || [], options);
      return {
        text: extractResponsesText(payload.events || payload),
        usage: normalizeResponsesUsage(payload.usage),
        images: uniqueImages([...(payload.images || []), ...extractGeneratedImages(payload)]),
        toolEvents: payload.toolEvents || [],
        raw: payload,
      };
    },
    async listModels(provider) {
      const payload = await fetchJson(provider, "models", null, { method: "GET" });
      return (payload.data || []).map((item) => item.id).filter(Boolean);
    },
  },
  "anthropic-messages": {
    async chat(provider, messages, options = {}) {
      const system = messages.find((message) => message.role === "system")?.content || "";
      const userMessages = formatMessagesForProtocol(
        provider.protocol,
        messages.filter((message) => message.role !== "system"),
      );
      const toolOptions = buildToolOptionsForProtocol(provider.protocol, provider.tools);
      const payload = await fetchJson(
        provider,
        "messages",
        {
          model: provider.model,
          system,
          messages: userMessages,
          temperature: options.temperature ?? 0.7,
          max_tokens: options.maxTokens ?? 512,
          stream: shouldStream(options),
          ...toolOptions,
        },
        {
          headers: { "anthropic-version": "2023-06-01" },
          onEvent: streamTextHandler(options),
        },
      );
      return {
        text: extractAnthropicText(payload.events || payload),
        usage: extractAnthropicUsage(payload.events) || {
          prompt_tokens: payload.usage?.input_tokens,
          completion_tokens: payload.usage?.output_tokens,
          total_tokens: (payload.usage?.input_tokens || 0) + (payload.usage?.output_tokens || 0),
        },
        raw: payload,
      };
    },
    async listModels(provider) {
      const payload = await fetchJson(provider, "models", null, {
        method: "GET",
        headers: { "anthropic-version": "2023-06-01" },
      });
      return (payload.data || []).map((item) => item.id).filter(Boolean);
    },
  },
};

async function runOpenAIResponsesTurn(provider, initialInput, tools, options = {}) {
  return runOpenAIResponsesToolLoop({
    initialInput,
    executors: createImageApiToolExecutors(provider, { generateImage, editImage }, {
      imageHistory: options.imageHistory || [],
      imageIndex: options.imageIndex || new Map(),
    }),
    extractImages: extractGeneratedImages,
    normalizeUsage: normalizeAnyUsage,
    addUsage,
    requestResponse(input) {
      return fetchJson(provider, "responses", buildResponsesPayload(provider.model, input, {
        ...options,
        stream: shouldStream(options),
        tools,
      }), {
        forceEventStream: true,
        onEvent: streamTextHandler(options),
      });
    },
  });
}

export async function callProvider(provider, messages, options = {}) {
  const adapter = adapters[provider.protocol];
  if (!adapter) throw new Error(`Unsupported protocol: ${provider.protocol}`);
  return adapter.chat(provider, messages, options);
}

export function formatMessagesForProtocol(protocol, messages) {
  if (protocol === "openai-responses") {
    return messages.map((message) => ({
      role: message.role === "assistant" ? "assistant" : "user",
      content: openaiResponsesContent(message),
    }));
  }

  if (protocol === "anthropic-messages") {
    return messages.map((message) => ({
      role: message.role === "assistant" ? "assistant" : "user",
      content: anthropicContent(message),
    }));
  }

  return messages.map((message) => ({
    role: message.role,
    content: openaiChatContent(message),
  }));
}

export function extractGeneratedImages(payload) {
  const output = [
    ...(payload?.output || []),
    ...(payload?.rawCompleted?.output || []),
    ...(payload?.events || []).map((event) => event?.item).filter(Boolean),
  ];
  const uniqueImages = new Map();
  for (const item of output) {
    if (item?.type === "image_generation_call" && item.result) {
      uniqueImages.set(item.id || `generated-${uniqueImages.size}`, item);
    }
  }
  return Array.from(uniqueImages.entries())
    .map((item, index) => ({
      id: item[0],
      name: `generated-image-${index + 1}.png`,
      type: "image/png",
      dataUrl: item[1].result.startsWith("data:") ? item[1].result : `data:image/png;base64,${item[1].result}`,
    }));
}

export async function generateImage(provider, options = {}) {
  const prompt = String(options.prompt || "").trim();
  if (!prompt) throw new Error("Image prompt is required.");

  const payload = await fetchJson(provider, "images/generations", {
    model: options.model || provider.model,
    prompt,
    background: options.background || undefined,
    n: options.n || undefined,
    quality: options.quality || undefined,
    size: options.size || undefined,
  });

  return {
    images: extractImagesApiImages(payload),
    usage: payload.usage || {},
    raw: payload,
  };
}

export async function editImage(provider, options = {}) {
  const prompt = String(options.prompt || "").trim();
  if (!prompt) throw new Error("Image edit prompt is required.");
  const images = Array.isArray(options.images) ? options.images.filter((image) => image?.dataUrl) : [];
  if (!images.length) throw new Error("Image edit requires at least one source image.");

  const payload = await fetchJson(provider, "images/edits", {
    images: images.map((image) => ({ image_url: image.dataUrl })),
    model: options.model || provider.model,
    prompt,
    background: options.background || undefined,
    n: options.n || undefined,
    quality: options.quality || undefined,
    size: options.size || undefined,
  });

  return {
    images: extractImagesApiImages(payload),
    usage: payload.usage || {},
    raw: payload,
  };
}

export async function generateHostedImage(provider, prompt) {
  const text = String(prompt || "").trim();
  if (!text) throw new Error("Image prompt is required.");
  if (provider.protocol !== "openai-responses") {
    throw new Error("Hosted image_generation is only available for OpenAI Responses providers.");
  }

  const response = await callProvider(provider, [{ role: "user", content: `Generate an image: ${text}` }], {
    temperature: 0,
    maxTokens: 128,
    stream: false,
  });

  if (!response.images?.length) {
    throw new Error("Responses API did not return an image_generation_call result.");
  }

  return response;
}

function extractImagesApiImages(payload) {
  return (payload?.data || [])
    .map((item, index) => {
      const dataUrl = item.b64_json
        ? `data:image/png;base64,${item.b64_json}`
        : item.url;
      if (!dataUrl) return null;
      return {
        id: `image-api-${index}`,
        name: `image-api-${index + 1}.png`,
        type: "image/png",
        dataUrl,
      };
    })
    .filter(Boolean);
}

export function normalizeResponseMetrics({ usage = {}, latencyMs = null, ttftMs = null } = {}) {
  const inputTokens = usage.prompt_tokens ?? usage.input_tokens ?? null;
  const outputTokens = usage.completion_tokens ?? usage.output_tokens ?? null;
  const totalTokens = usage.total_tokens ?? tokenSum(inputTokens, outputTokens);
  const generationMs = Number.isFinite(latencyMs) && Number.isFinite(ttftMs) ? Math.max(0, latencyMs - ttftMs) : null;
  const tpotMs = Number.isFinite(generationMs) && Number(outputTokens) > 0 ? Math.round(generationMs / Number(outputTokens)) : null;

  return {
    latencyMs: Number.isFinite(latencyMs) ? latencyMs : null,
    ttftMs: Number.isFinite(ttftMs) ? ttftMs : null,
    tpotMs,
    inputTokens,
    outputTokens,
    totalTokens,
  };
}

export async function testProvider(provider) {
  const started = performance.now();
  const response = await callProvider(provider, [{ role: "user", content: "hi" }], {
    temperature: 0,
    maxTokens: 24,
  });
  return {
    response,
    latencyMs: Math.round(performance.now() - started),
  };
}

export async function listModels(provider) {
  const adapter = adapters[provider.protocol];
  if (!adapter?.listModels) throw new Error(`Model listing is unsupported for ${provider.protocol}`);
  return adapter.listModels(provider);
}

export function modelIds(provider) {
  if (!provider) return [];
  return Array.from(new Set([provider.model, ...(provider.fetchedModels || []), ...(provider.manualModels || [])].filter(Boolean)));
}

export function modelOptions(provider) {
  return modelIds(provider).map((model) => ({ value: model, label: model }));
}

export function statusColor(status) {
  if (["ok", "pass", "chat"].includes(status)) return "green";
  if (["running", "unknown"].includes(status)) return "gray";
  if (["unsupported", "blocked"].includes(status)) return "yellow";
  return "red";
}

export function labelForStatus(status) {
  return String(status || "unknown").replaceAll("_", " ");
}

export function normalizeProviderError(error) {
  return normalizeError(error);
}

export function browserPolicy(provider) {
  return classifyBrowserPolicy(currentOrigin(), provider.baseUrl);
}

export function extractJson(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) return trimmed;
  const match = trimmed.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("No JSON object found in response");
  return match[0];
}

export function toCsv(rows) {
  const fields = ["time", "provider", "model", "latencyMs", "tokens", "status", "prompt", "error"];
  return [
    fields.join(","),
    ...rows.map((row) => fields.map((field) => csvCell(row[field] ?? "")).join(",")),
  ].join("\n");
}

export function downloadJson(filename, data) {
  downloadText(filename, JSON.stringify(data, null, 2), "application/json");
}

export function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function fetchJson(provider, path, body, options = {}) {
  if (!provider.apiKey) throw new Error(`Missing API key for ${provider.name}`);

  const endpoint = buildEndpoint(provider, path);
  const policy = classifyBrowserPolicy(currentOrigin(), endpoint);
  if (policy.category !== "ok") throw policy;

  const extraHeaders = parseHeaders(provider.headers);
  const response = await fetch(endpoint, {
    method: options.method || "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
      ...options.headers,
      ...extraHeaders,
    },
    body: body ? JSON.stringify(cleanObject(body)) : undefined,
  });

  const payload = await parseProviderResponse(response, options);
  if (!response.ok) {
    const message = payload.error?.message || payload.message || response.statusText;
    throw new Error(`${response.status}: ${message}`);
  }
  return payload;
}

function currentOrigin() {
  const origin = globalThis.location?.origin || "http://localhost";
  return origin === "null" ? "http://localhost" : origin;
}

async function parseProviderResponse(response, options = {}) {
  const contentType = response.headers.get("content-type") || "";
  if (response.ok && (contentType.includes("text/event-stream") || (options.forceEventStream && !contentType.includes("application/json")))) {
    const events = await readEventStream(response, options.onEvent);
    const completed = [...events].reverse().find((event) => event.type === "response.completed");
    return {
      events,
      usage: completed?.response?.usage || null,
      rawCompleted: completed?.response || null,
    };
  }
  return response.json().catch(() => ({}));
}

async function readEventStream(response, onEvent) {
  if (!response.body) return parseEventStream(await response.text());
  const events = [];
  const decoder = new TextDecoder();
  const parser = createEventStreamParser((event) => {
    events.push(event);
    onEvent?.(event);
  });
  const reader = response.body.getReader();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }

  parser.push(decoder.decode());
  parser.flush();
  return events;
}

function normalizeResponsesUsage(usage = {}) {
  usage ||= {};
  const promptTokens = usage.input_tokens ?? usage.prompt_tokens;
  const completionTokens = usage.output_tokens ?? usage.completion_tokens;
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: usage.total_tokens || (promptTokens || 0) + (completionTokens || 0),
  };
}

function normalizeAnyUsage(usage = {}) {
  usage ||= {};
  const promptTokens = usage.prompt_tokens ?? usage.input_tokens;
  const completionTokens = usage.completion_tokens ?? usage.output_tokens;
  return {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: usage.total_tokens || (promptTokens || 0) + (completionTokens || 0),
  };
}

function addUsage(left = {}, right = {}) {
  const a = normalizeAnyUsage(left);
  const b = normalizeAnyUsage(right);
  return {
    prompt_tokens: (a.prompt_tokens || 0) + (b.prompt_tokens || 0),
    completion_tokens: (a.completion_tokens || 0) + (b.completion_tokens || 0),
    total_tokens: (a.total_tokens || 0) + (b.total_tokens || 0),
  };
}

function csvCell(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function tokenSum(inputTokens, outputTokens) {
  if (!Number.isFinite(Number(inputTokens)) && !Number.isFinite(Number(outputTokens))) return null;
  return (Number(inputTokens) || 0) + (Number(outputTokens) || 0);
}

function openaiChatContent(message) {
  const images = message.images || [];
  if (!images.length) return message.content;

  return [
    ...(message.content ? [{ type: "text", text: message.content }] : []),
    ...images.map((image) => ({
      type: "image_url",
      image_url: { url: image.dataUrl },
    })),
  ];
}

function openaiResponsesContent(message) {
  if (message.role === "assistant") {
    return message.content ? [{ type: "output_text", text: message.content }] : [];
  }

  return [
    ...(message.content ? [{ type: "input_text", text: message.content }] : []),
    ...(message.images || []).map((image) => ({
      type: "input_image",
      image_url: image.dataUrl,
    })),
  ];
}

function anthropicContent(message) {
  const images = (message.images || []).map((image) => ({
    type: "image",
    source: dataUrlToAnthropicSource(image.dataUrl, image.type),
  }));
  const text = message.content ? [{ type: "text", text: message.content }] : [];
  return [...images, ...text];
}

function dataUrlToAnthropicSource(dataUrl, fallbackType) {
  const match = String(dataUrl || "").match(/^data:([^;,]+);base64,(.*)$/);
  return {
    type: "base64",
    media_type: match?.[1] || fallbackType || "image/png",
    data: match?.[2] || "",
  };
}

function shouldStream(options = {}) {
  return Boolean(options.onText || options.onEvent);
}

function streamTextHandler(options = {}) {
  if (!shouldStream(options)) return options.onEvent;
  return (event) => {
    options.onEvent?.(event);
    const text = streamEventText(event);
    if (text) options.onText?.(text);
  };
}

function extractChatUsage(events = []) {
  const usage = [...(events || [])].reverse().find((event) => event.usage)?.usage;
  return usage || null;
}

function extractAnthropicUsage(events = []) {
  const usage = [...(events || [])].reverse().find((event) => event.usage)?.usage;
  if (!usage) return null;
  return {
    prompt_tokens: usage.input_tokens,
    completion_tokens: usage.output_tokens,
    total_tokens: (usage.input_tokens || 0) + (usage.output_tokens || 0),
  };
}
