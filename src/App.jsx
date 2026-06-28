import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ActionIcon,
  AppShell,
  Badge,
  Box,
  Button,
  Card,
  Checkbox,
  FileButton,
  Grid,
  Group,
  Image,
  JsonInput,
  Menu,
  Modal,
  MultiSelect,
  NativeSelect,
  NumberInput,
  PasswordInput,
  Progress,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Textarea,
  ThemeIcon,
  Title,
  Tooltip,
  rem,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import IconActivity from "@tabler/icons-react/dist/esm/icons/IconActivity.mjs";
import IconBolt from "@tabler/icons-react/dist/esm/icons/IconBolt.mjs";
import IconChartBar from "@tabler/icons-react/dist/esm/icons/IconChartBar.mjs";
import IconCheck from "@tabler/icons-react/dist/esm/icons/IconCheck.mjs";
import IconCopy from "@tabler/icons-react/dist/esm/icons/IconCopy.mjs";
import IconDatabase from "@tabler/icons-react/dist/esm/icons/IconDatabase.mjs";
import IconDownload from "@tabler/icons-react/dist/esm/icons/IconDownload.mjs";
import IconEdit from "@tabler/icons-react/dist/esm/icons/IconEdit.mjs";
import IconFlask from "@tabler/icons-react/dist/esm/icons/IconFlask.mjs";
import IconMessageCircle from "@tabler/icons-react/dist/esm/icons/IconMessageCircle.mjs";
import IconPhoto from "@tabler/icons-react/dist/esm/icons/IconPhoto.mjs";
import IconPlayerStop from "@tabler/icons-react/dist/esm/icons/IconPlayerStop.mjs";
import IconPlus from "@tabler/icons-react/dist/esm/icons/IconPlus.mjs";
import IconRefresh from "@tabler/icons-react/dist/esm/icons/IconRefresh.mjs";
import IconSend from "@tabler/icons-react/dist/esm/icons/IconSend.mjs";
import IconSettings from "@tabler/icons-react/dist/esm/icons/IconSettings.mjs";
import IconTool from "@tabler/icons-react/dist/esm/icons/IconTool.mjs";
import IconTrash from "@tabler/icons-react/dist/esm/icons/IconTrash.mjs";
import IconUpload from "@tabler/icons-react/dist/esm/icons/IconUpload.mjs";
import IconX from "@tabler/icons-react/dist/esm/icons/IconX.mjs";
import IconZoomIn from "@tabler/icons-react/dist/esm/icons/IconZoomIn.mjs";
import IconZoomOut from "@tabler/icons-react/dist/esm/icons/IconZoomOut.mjs";
import {
  CAPABILITIES,
  PROTOCOLS,
  aggregateResults,
  buildImageReferenceIndex,
  createProvider,
  parseHeaders,
  persistedState,
  promptMessagesForChat,
  recentConversationImages,
  redactedState,
} from "./core.js";
import {
  STORAGE_KEY,
  browserPolicy,
  callProvider,
  downloadJson,
  downloadText,
  editImage,
  extractJson,
  generateHostedImage,
  generateImage,
  labelForStatus,
  listModels,
  modelOptions,
  normalizeResponseMetrics,
  normalizeProviderError,
  statusColor,
  testProvider,
  toCsv,
} from "./api.js";
import { hydrateStateArtifacts, saveImageArtifacts } from "./storage.js";
import { createToolFromTemplate, toolTemplateById, toolTemplateOptionsForProtocol } from "./tools.js";

const defaultState = {
  selectedProviderId: "provider-openai",
  activeTab: "playground",
  providers: [
    createProvider({
      id: "provider-openai",
      name: "OpenAI",
      protocol: "openai-chat-completions",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4.1-mini",
    }),
    createProvider({
      id: "provider-openrouter",
      name: "OpenRouter",
      protocol: "openai-chat-completions",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "openai/gpt-4.1-mini",
    }),
    createProvider({
      id: "provider-local-responses",
      name: "Local Responses",
      protocol: "openai-responses",
      baseUrl: "http://localhost:8765/v1",
      model: "gpt-5.5",
    }),
  ],
  chatMessages: [],
  probeResults: [],
  results: [],
};

const navItems = [
  { value: "playground", label: "Playground", icon: IconMessageCircle },
  { value: "providers", label: "Providers", icon: IconDatabase },
  { value: "probes", label: "Capabilities", icon: IconFlask },
  { value: "benchmarks", label: "Benchmarks", icon: IconActivity },
  { value: "results", label: "Results", icon: IconChartBar },
];

const protocolOptions = Object.entries(PROTOCOLS).map(([value, protocol]) => ({
  value,
  label: protocol.label,
}));

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("llm-api-arena-state-v1");
    if (!raw) return structuredClone(defaultState);
    return normalizeState(JSON.parse(raw));
  } catch {
    return structuredClone(defaultState);
  }
}

function normalizeState(input) {
  const providers = (input.providers || defaultState.providers).map((provider) =>
    createProvider({
      ...provider,
      protocol: normalizeProtocol(provider.protocol || provider.adapter),
      model: provider.model || provider.modelId,
    }),
  );
  return {
    ...structuredClone(defaultState),
    ...input,
    providers,
    selectedProviderId: providers.some((provider) => provider.id === input.selectedProviderId)
      ? input.selectedProviderId
      : providers[0]?.id || "",
    probeResults: input.probeResults || [],
    results: input.results || [],
  };
}

function normalizeProtocol(protocol) {
  if (protocol === "openai-chat") return "openai-chat-completions";
  if (PROTOCOLS[protocol]) return protocol;
  return "openai-chat-completions";
}

function persistAppState(state) {
  const lightState = persistedState(state);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(lightState));
    return;
  } catch (error) {
    if (!isQuotaError(error)) throw error;
  }

  const compactState = {
    ...lightState,
    chatMessages: (lightState.chatMessages || []).slice(-12),
    results: (lightState.results || []).slice(-100),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(compactState));
  } catch (error) {
    if (!isQuotaError(error)) throw error;
  }
}

function isQuotaError(error) {
  return error?.name === "QuotaExceededError" || String(error?.message || error).toLowerCase().includes("quota");
}

function createPendingAssistantMessage() {
  return { role: "assistant", content: "", pending: true, pendingStartedAt: Date.now() };
}

function App() {
  const [state, setState] = useState(loadState);
  const [busy, setBusy] = useState(false);
  const [providerModalOpen, setProviderModalOpen] = useState(false);
  const [providerForm, setProviderForm] = useState(() => providerToForm(state.providers[0]));
  const [manualModel, setManualModel] = useState("");
  const [toolForm, setToolForm] = useState(defaultToolForm);
  const [toolTemplateId, setToolTemplateId] = useState("");
  const [toolTemplateConfig, setToolTemplateConfig] = useState("{}");
  const [chatInput, setChatInput] = useState("");
  const [chatImages, setChatImages] = useState([]);
  const [imagePrompt, setImagePrompt] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("You are a concise and helpful assistant.");
  const [chatTemperature, setChatTemperature] = useState(0.7);
  const [chatMaxTokens, setChatMaxTokens] = useState(512);
  const [probeProviderId, setProbeProviderId] = useState(state.selectedProviderId || state.providers[0]?.id || "");
  const [probeModel, setProbeModel] = useState(state.providers.find((provider) => provider.id === state.selectedProviderId)?.model || state.providers[0]?.model || "");
  const [probeSelection, setProbeSelection] = useState(CAPABILITIES.map((capability) => capability.id));
  const [benchmarkProviderIds, setBenchmarkProviderIds] = useState([]);
  const [benchmarkPrompts, setBenchmarkPrompts] = useState(
    "Summarize the benefits and risks of browser-only LLM API testing in five bullets.\nWrite a JavaScript function that debounces user input.\nCompare KV cache and prompt caching for LLM serving.",
  );
  const [benchmarkIterations, setBenchmarkIterations] = useState(1);
  const [benchmarkMaxTokens, setBenchmarkMaxTokens] = useState(256);
  const [benchmarkTemperature, setBenchmarkTemperature] = useState(0);
  const [benchmarkStatus, setBenchmarkStatus] = useState("Idle");
  const [benchmarkProgress, setBenchmarkProgress] = useState(0);
  const benchmarkAbortRef = useRef(false);

  const selectedProvider = useMemo(
    () => state.providers.find((provider) => provider.id === state.selectedProviderId) || state.providers[0] || null,
    [state.providers, state.selectedProviderId],
  );

  const providerOptions = state.providers.map((provider) => ({ value: provider.id, label: provider.name }));
  const selectedModels = modelOptions(selectedProvider);
  const selectedProbeProvider = state.providers.find((provider) => provider.id === probeProviderId) || selectedProvider;
  const selectedProbeModels = modelOptions(selectedProbeProvider);

  useEffect(() => {
    if (!selectedProbeProvider) return;
    const availableModels = selectedProbeModels.map((model) => model.value);
    if (probeModel && availableModels.includes(probeModel)) return;
    setProbeModel(selectedProbeProvider.model || availableModels[0] || "");
  }, [probeModel, selectedProbeProvider, selectedProbeModels]);
  const resultSummary = aggregateResults(state.results);
  const selectedPolicy = selectedProvider ? browserPolicy(selectedProvider) : null;
  const lastRun = [...state.results].reverse().find((result) => result.providerId === selectedProvider?.id || result.provider === selectedProvider?.name);
  const selectedImageApiTool = (selectedProvider?.tools || []).find((tool) => tool.enabled && tool.kind === "image-api");
  const selectedImageEditTool = (selectedProvider?.tools || []).find((tool) => tool.enabled && tool.kind === "image-edit-api");
  const selectedHostedImageTool = (selectedProvider?.tools || []).find((tool) => tool.enabled && tool.serverType === "image_generation");

  useEffect(() => {
    persistAppState(state);
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    hydrateStateArtifacts(state).then((hydrated) => {
      if (cancelled) return;
      if (JSON.stringify(hydrated.chatMessages) !== JSON.stringify(state.chatMessages)) {
        setState((current) => ({ ...current, chatMessages: hydrated.chatMessages }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function updateState(updater) {
    setState((current) => {
      const next = typeof updater === "function" ? updater(current) : updater;
      return next;
    });
  }

  function updateProvider(providerId, updater) {
    updateState((current) => ({
      ...current,
      providers: current.providers.map((provider) => (provider.id === providerId ? updater({ ...provider }) : provider)),
    }));
  }

  function addResult(result) {
    updateState((current) => ({
      ...current,
      results: [
        ...current.results,
        {
          time: new Date().toISOString(),
          providerId: result.providerId,
          provider: result.provider,
          model: result.model,
          latencyMs: result.latencyMs,
          tokens: result.tokens ?? null,
          metrics: result.metrics || null,
          status: result.status,
          prompt: result.prompt,
          error: result.error || null,
        },
      ],
    }));
  }

  async function copyMessage(message) {
    const text = messageTextForCopy(message);
    if (!text) return;
    await copyText(text, "Message copied");
  }

  function openProviderModal(provider = null) {
    setProviderForm(providerToForm(provider || createProvider({ name: "Local Responses", protocol: "openai-responses", model: "" })));
    setProviderModalOpen(true);
  }

  function saveProviderForm() {
    try {
      parseHeaders(providerForm.headers);
      const provider = createProvider({
        ...providerForm,
        name: providerForm.name.trim(),
        baseUrl: providerForm.baseUrl.trim(),
        headers: providerForm.headers.trim() || "{}",
        declaredCapabilities: [...(PROTOCOLS[providerForm.protocol]?.capabilities || [])],
        updatedAt: new Date().toISOString(),
      });
      updateState((current) => {
        const exists = current.providers.some((item) => item.id === provider.id);
        return {
          ...current,
          selectedProviderId: provider.id,
          providers: exists ? current.providers.map((item) => (item.id === provider.id ? provider : item)) : [...current.providers, provider],
        };
      });
      setProviderModalOpen(false);
      notifications.show({ color: "green", title: "Provider saved", message: provider.name });
    } catch (error) {
      notifications.show({ color: "red", title: "Invalid provider", message: error.message });
    }
  }

  async function runSmoke(provider = selectedProvider) {
    if (!provider) return;
    setBusy(true);
    try {
      const result = await testProvider(provider);
      updateProvider(provider.id, (item) => ({
        ...item,
        authStatus: "pass",
        corsStatus: "pass",
        lastSmoke: { latencyMs: result.latencyMs, at: new Date().toISOString() },
      }));
      addResult({
        providerId: provider.id,
        provider: provider.name,
        model: provider.model,
        latencyMs: result.latencyMs,
        tokens: result.response.usage.total_tokens,
        status: "ok",
        prompt: "hi",
      });
      notifications.show({ color: "green", title: "Smoke test passed", message: `${result.latencyMs} ms` });
    } catch (error) {
      const normalized = normalizeProviderError(error);
      updateProvider(provider.id, (item) => ({
        ...item,
        authStatus: normalized.category === "auth_failed" ? "fail" : item.authStatus,
        corsStatus: normalized.category.includes("cors") || normalized.category.includes("mixed") ? "fail" : item.corsStatus,
      }));
      addResult({
        providerId: provider.id,
        provider: provider.name,
        model: provider.model,
        latencyMs: null,
        tokens: null,
        status: normalized.category,
        prompt: "hi",
        error: normalized.message,
      });
      notifications.show({ color: "red", title: labelForStatus(normalized.category), message: normalized.message });
    } finally {
      setBusy(false);
    }
  }

  async function fetchProviderModels(provider = selectedProvider) {
    if (!provider) return;
    setBusy(true);
    try {
      const models = await listModels(provider);
      updateProvider(provider.id, (item) => ({
        ...item,
        fetchedModels: models,
        modelFetchStatus: "pass",
        model: !models.includes(item.model) && models[0] ? models[0] : item.model,
      }));
      notifications.show({ color: "green", title: "Models fetched", message: `${models.length} models` });
    } catch (error) {
      const normalized = normalizeProviderError(error);
      updateProvider(provider.id, (item) => ({ ...item, modelFetchStatus: "fail" }));
      notifications.show({ color: "red", title: "Model fetch failed", message: normalized.message });
    } finally {
      setBusy(false);
    }
  }

  function addManualModel() {
    const model = manualModel.trim();
    if (!selectedProvider || !model) return;
    updateProvider(selectedProvider.id, (provider) => ({
      ...provider,
      manualModels: Array.from(new Set([...(provider.manualModels || []), model])),
      model,
    }));
    setManualModel("");
  }

  function handlePaste(event) {
    const imageFiles = Array.from(event.clipboardData.items || [])
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (!imageFiles.length) return;

    event.preventDefault();
    readAndStoreImageFiles(imageFiles).then((images) => setChatImages((current) => [...current, ...images]));
  }

  function handleChatKeyDown(event) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function deleteModel(model) {
    if (!selectedProvider || !model) return;
    const remaining = selectedModels.map((item) => item.value).filter((item) => item !== model);
    updateProvider(selectedProvider.id, (provider) => ({
      ...provider,
      fetchedModels: (provider.fetchedModels || []).filter((item) => item !== model),
      manualModels: (provider.manualModels || []).filter((item) => item !== model),
      model: provider.model === model ? remaining[0] || "" : provider.model,
    }));
  }

  function addProviderTool() {
    if (!selectedProvider) return;

    try {
      const tool = {
        id: `tool-${Date.now()}`,
        enabled: true,
        mode: toolForm.mode,
        name: toolForm.name.trim(),
        description: toolForm.description.trim(),
        serverType: toolForm.serverType.trim(),
        parameters: parseJsonObject(toolForm.parameters, "Tool parameters"),
        config: parseJsonObject(toolForm.config, "Tool config"),
      };

      if (tool.mode === "local" && !tool.name) throw new Error("Local function tools need a function name.");
      if (tool.mode === "server" && !tool.serverType) throw new Error("Server tools need a server tool type.");

      updateProvider(selectedProvider.id, (provider) => ({
        ...provider,
        tools: [...(provider.tools || []), tool],
        updatedAt: new Date().toISOString(),
      }));
      setToolForm(defaultToolForm());
    } catch (error) {
      notifications.show({ color: "red", title: "Invalid tool", message: error.message });
    }
  }

  function addProviderToolTemplate() {
    if (!selectedProvider || !toolTemplateId) return;

    try {
      const tool = {
        ...createToolFromTemplate(toolTemplateId),
        config: parseJsonObject(toolTemplateConfig, "Template config"),
        id: `tool-${toolTemplateId}-${Date.now()}`,
      };
      updateProvider(selectedProvider.id, (provider) => ({
        ...provider,
        tools: [...(provider.tools || []), tool],
        updatedAt: new Date().toISOString(),
      }));
      setToolTemplateId("");
      setToolTemplateConfig("{}");
    } catch (error) {
      notifications.show({ color: "red", title: "Invalid tool template", message: error.message });
    }
  }

  function toggleProviderTool(toolId, enabled) {
    if (!selectedProvider) return;
    updateProvider(selectedProvider.id, (provider) => ({
      ...provider,
      tools: (provider.tools || []).map((tool) => (tool.id === toolId ? { ...tool, enabled } : tool)),
      updatedAt: new Date().toISOString(),
    }));
  }

  function deleteProviderTool(toolId) {
    if (!selectedProvider) return;
    updateProvider(selectedProvider.id, (provider) => ({
      ...provider,
      tools: (provider.tools || []).filter((tool) => tool.id !== toolId),
      updatedAt: new Date().toISOString(),
    }));
  }

  async function runChatCompletion({ historyMessages, userMessage, nextMessages }) {
    if (!selectedProvider) return;
    const requestMessages = promptMessagesForChat(historyMessages, systemPrompt, userMessage.content, userMessage.images || []);
    const assistantMessage = createPendingAssistantMessage();
    updateState((current) => ({
      ...current,
      chatMessages: [...nextMessages, assistantMessage],
    }));
    setBusy(true);

    const started = performance.now();
    let firstTokenMs = null;
    let pendingStreamText = "";
    let streamFlushHandle = null;
    let streamFlushKind = null;

    function renderAssistantMessage() {
      updateState((current) => ({ ...current, chatMessages: [...current.chatMessages] }));
    }

    function flushStreamText() {
      streamFlushHandle = null;
      streamFlushKind = null;
      if (!pendingStreamText) return;
      assistantMessage.pending = false;
      assistantMessage.content += pendingStreamText;
      pendingStreamText = "";
      renderAssistantMessage();
    }

    function scheduleStreamFlush() {
      if (streamFlushHandle !== null) return;
      if (typeof requestAnimationFrame === "function") {
        streamFlushKind = "animation-frame";
        streamFlushHandle = requestAnimationFrame(flushStreamText);
      } else {
        streamFlushKind = "timeout";
        streamFlushHandle = setTimeout(flushStreamText, 16);
      }
    }

    function cancelScheduledStreamFlush() {
      if (streamFlushHandle === null) return;
      if (streamFlushKind === "animation-frame") {
        cancelAnimationFrame(streamFlushHandle);
      } else {
        clearTimeout(streamFlushHandle);
      }
      streamFlushHandle = null;
      streamFlushKind = null;
    }

    try {
      const response = await callProvider(selectedProvider, requestMessages, {
        temperature: Number(chatTemperature),
        maxTokens: Number(chatMaxTokens),
        imageHistory: recentConversationImages(historyMessages, 5),
        imageIndex: buildImageReferenceIndex(historyMessages),
        onText(delta) {
          if (firstTokenMs === null) firstTokenMs = Math.round(performance.now() - started);
          pendingStreamText += delta;
          scheduleStreamFlush();
        },
      });
      cancelScheduledStreamFlush();
      flushStreamText();
      const latencyMs = Math.round(performance.now() - started);
      assistantMessage.pending = false;
      assistantMessage.content = assistantMessage.content || response.text || "(empty response)";
      assistantMessage.images = await saveImageArtifacts(response.images || []);
      assistantMessage.toolEvents = response.toolEvents || [];
      assistantMessage.metrics = normalizeResponseMetrics({
        usage: response.usage,
        latencyMs,
        ttftMs: firstTokenMs ?? (response.text ? latencyMs : null),
      });
      renderAssistantMessage();
      addResult({
        providerId: selectedProvider.id,
        provider: selectedProvider.name,
        model: selectedProvider.model,
        latencyMs,
        tokens: assistantMessage.metrics.totalTokens,
        metrics: assistantMessage.metrics,
        status: "chat",
        prompt: userMessage.content,
      });
    } catch (error) {
      cancelScheduledStreamFlush();
      flushStreamText();
      const normalized = normalizeProviderError(error);
      assistantMessage.pending = false;
      assistantMessage.content = `Error [${normalized.category}]: ${normalized.message}`;
      renderAssistantMessage();
    } finally {
      setBusy(false);
    }
  }

  async function runImagesApiGeneration() {
    const prompt = imagePrompt.trim();
    if (!selectedProvider || !selectedImageApiTool || !prompt) return;

    const started = performance.now();
    const userMessage = { role: "user", content: prompt };
    const assistantMessage = createPendingAssistantMessage();
    updateState((current) => ({
      ...current,
      chatMessages: [...current.chatMessages, userMessage, assistantMessage],
    }));
    setBusy(true);
    try {
      const config = selectedImageApiTool.config || {};
      const response = await generateImage(selectedProvider, {
        prompt,
        model: config.model,
        quality: config.quality,
        size: config.size,
        background: config.background,
      });
      const latencyMs = Math.round(performance.now() - started);
      assistantMessage.pending = false;
      assistantMessage.content = "Generated via Images API.";
      assistantMessage.images = await saveImageArtifacts(response.images);
      assistantMessage.metrics = normalizeResponseMetrics({ usage: response.usage, latencyMs });
      updateState((current) => ({ ...current, chatMessages: [...current.chatMessages] }));
      addResult({
        providerId: selectedProvider.id,
        provider: selectedProvider.name,
        model: selectedProvider.model,
        latencyMs,
        tokens: assistantMessage.metrics.totalTokens,
        metrics: assistantMessage.metrics,
        status: "image_generation",
        prompt,
      });
      setImagePrompt("");
    } catch (error) {
      const normalized = normalizeProviderError(error);
      assistantMessage.pending = false;
      assistantMessage.content = `Error [${normalized.category}]: ${normalized.message}`;
      updateState((current) => ({ ...current, chatMessages: [...current.chatMessages] }));
    } finally {
      setBusy(false);
    }
  }

  async function runImagesApiEdit() {
    const prompt = imagePrompt.trim();
    if (!selectedProvider || !selectedImageEditTool || !prompt || !chatImages.length) return;

    const started = performance.now();
    const sourceImages = chatImages;
    const userMessage = { role: "user", content: prompt, images: sourceImages };
    const assistantMessage = createPendingAssistantMessage();
    updateState((current) => ({
      ...current,
      chatMessages: [...current.chatMessages, userMessage, assistantMessage],
    }));
    setBusy(true);
    try {
      const config = selectedImageEditTool.config || {};
      const response = await editImage(selectedProvider, {
        prompt,
        images: sourceImages,
        model: config.model,
        quality: config.quality,
        size: config.size,
        background: config.background,
      });
      const latencyMs = Math.round(performance.now() - started);
      assistantMessage.pending = false;
      assistantMessage.content = "Edited via Images API.";
      assistantMessage.images = await saveImageArtifacts(response.images);
      assistantMessage.metrics = normalizeResponseMetrics({ usage: response.usage, latencyMs });
      updateState((current) => ({ ...current, chatMessages: [...current.chatMessages] }));
      addResult({
        providerId: selectedProvider.id,
        provider: selectedProvider.name,
        model: config.model || selectedProvider.model,
        latencyMs,
        tokens: assistantMessage.metrics.totalTokens,
        metrics: assistantMessage.metrics,
        status: "image_edit",
        prompt,
      });
      setImagePrompt("");
      setChatImages([]);
    } catch (error) {
      const normalized = normalizeProviderError(error);
      assistantMessage.pending = false;
      assistantMessage.content = `Error [${normalized.category}]: ${normalized.message}`;
      updateState((current) => ({ ...current, chatMessages: [...current.chatMessages] }));
    } finally {
      setBusy(false);
    }
  }

  async function runHostedImageGeneration() {
    const prompt = imagePrompt.trim();
    if (!selectedProvider || !selectedHostedImageTool || !prompt) return;

    const started = performance.now();
    const userMessage = { role: "user", content: prompt };
    const assistantMessage = createPendingAssistantMessage();
    updateState((current) => ({
      ...current,
      chatMessages: [...current.chatMessages, userMessage, assistantMessage],
    }));
    setBusy(true);
    try {
      const response = await generateHostedImage(selectedProvider, prompt);
      const latencyMs = Math.round(performance.now() - started);
      assistantMessage.pending = false;
      assistantMessage.content = "Generated via Responses image_generation.";
      assistantMessage.images = await saveImageArtifacts(response.images);
      assistantMessage.metrics = normalizeResponseMetrics({ usage: response.usage, latencyMs });
      updateState((current) => ({ ...current, chatMessages: [...current.chatMessages] }));
      addResult({
        providerId: selectedProvider.id,
        provider: selectedProvider.name,
        model: selectedProvider.model,
        latencyMs,
        tokens: assistantMessage.metrics.totalTokens,
        metrics: assistantMessage.metrics,
        status: "hosted_image_generation",
        prompt,
      });
      setImagePrompt("");
    } catch (error) {
      const normalized = normalizeProviderError(error);
      assistantMessage.pending = false;
      assistantMessage.content = `Error [${normalized.category}]: ${normalized.message}`;
      updateState((current) => ({ ...current, chatMessages: [...current.chatMessages] }));
    } finally {
      setBusy(false);
    }
  }

  async function sendChat(event) {
    event.preventDefault();
    const content = chatInput.trim();
    if (!selectedProvider || (!content && !chatImages.length)) return;

    const userMessage = { role: "user", content, images: chatImages };
    const historyMessages = state.chatMessages;
    setChatInput("");
    setChatImages([]);
    await runChatCompletion({
      historyMessages,
      userMessage,
      nextMessages: [...historyMessages, userMessage],
    });
  }

  function saveEditedMessage(index, content) {
    updateState((current) => ({
      ...current,
      chatMessages: current.chatMessages.map((message, messageIndex) =>
        messageIndex === index && message.role === "user" ? { ...message, content: content.trim() } : message,
      ),
    }));
  }

  async function rerunFromMessage(index, overrideContent = null) {
    const sourceMessage = state.chatMessages[index];
    if (busy || !selectedProvider || sourceMessage?.role !== "user") return;

    const content = (overrideContent ?? sourceMessage.content).trim();
    const userMessage = { ...sourceMessage, content, images: sourceMessage.images || [] };
    if (!userMessage.content && !userMessage.images.length) return;

    const historyMessages = state.chatMessages.slice(0, index);
    await runChatCompletion({
      historyMessages,
      userMessage,
      nextMessages: [...historyMessages, userMessage],
    });
  }

  async function runProbes() {
    if (!selectedProbeProvider) return;
    const probeProvider = {
      ...selectedProbeProvider,
      model: probeModel || selectedProbeProvider.model,
    };
    setBusy(true);
    for (const capability of probeSelection) {
      updateProvider(selectedProbeProvider.id, (provider) => ({
        ...provider,
        observedCapabilities: {
          ...provider.observedCapabilities,
          [capability]: { status: "running", message: "Running..." },
        },
      }));
      try {
        const result = await runCapabilityProbe(probeProvider, capability);
        updateProvider(selectedProbeProvider.id, (provider) => ({
          ...provider,
          observedCapabilities: { ...provider.observedCapabilities, [capability]: result },
        }));
      } catch (error) {
        const normalized = normalizeProviderError(error);
        updateProvider(selectedProbeProvider.id, (provider) => ({
          ...provider,
          observedCapabilities: {
            ...provider.observedCapabilities,
            [capability]: { status: "fail", message: normalized.message },
          },
        }));
      }
    }
    setBusy(false);
    notifications.show({ color: "green", title: "Probe suite finished", message: selectedProbeProvider.name });
  }

  async function runCapabilityProbe(provider, capability) {
    if (capability === "text") {
      const result = await testProvider(provider);
      return { status: "pass", message: `${result.latencyMs} ms` };
    }
    if (capability === "structuredOutput") {
      const result = await callProvider(provider, [{ role: "user", content: 'Return {"ok":true} as JSON only.' }], {
        temperature: 0,
        maxTokens: 80,
        json: provider.protocol !== "anthropic-messages",
      });
      JSON.parse(extractJson(result.text));
      return { status: "pass", message: "JSON parsed" };
    }
    if (capability === "streaming") {
      return { status: "unsupported", message: "Streaming request probe is queued after non-streaming adapters." };
    }
    if (provider.declaredCapabilities.includes(capability)) {
      return { status: "unsupported", message: "Declared by protocol; manual verification required." };
    }
    return { status: "unsupported", message: "Not declared for this protocol." };
  }

  async function runBenchmark() {
    const providers = state.providers.filter((provider) => benchmarkProviderIds.includes(provider.id));
    const prompts = benchmarkPrompts
      .split("\n")
      .map((prompt) => prompt.trim())
      .filter(Boolean);

    if (!providers.length || !prompts.length) {
      setBenchmarkStatus("Select at least one provider and add at least one prompt.");
      return;
    }

    benchmarkAbortRef.current = false;
    setBusy(true);
    let completed = 0;
    const total = providers.length * prompts.length * Number(benchmarkIterations || 1);

    for (const provider of providers) {
      for (const prompt of prompts) {
        for (let iteration = 0; iteration < Number(benchmarkIterations || 1); iteration += 1) {
          if (benchmarkAbortRef.current) break;
          setBenchmarkStatus(`Running ${completed + 1}/${total}: ${provider.name}`);
          setBenchmarkProgress(completed / total);
          const started = performance.now();
          try {
            const response = await callProvider(provider, [{ role: "user", content: prompt }], {
              temperature: Number(benchmarkTemperature),
              maxTokens: Number(benchmarkMaxTokens),
            });
            addResult({
              providerId: provider.id,
              provider: provider.name,
              model: provider.model,
              latencyMs: Math.round(performance.now() - started),
              tokens: response.usage.total_tokens,
              status: "ok",
              prompt,
            });
          } catch (error) {
            const normalized = normalizeProviderError(error);
            addResult({
              providerId: provider.id,
              provider: provider.name,
              model: provider.model,
              latencyMs: Math.round(performance.now() - started),
              tokens: null,
              status: normalized.category,
              prompt,
              error: normalized.message,
            });
          }
          completed += 1;
        }
      }
    }

    setBenchmarkStatus(benchmarkAbortRef.current ? `Stopped after ${completed}/${total}.` : `Completed ${completed}/${total}.`);
    setBenchmarkProgress(total ? completed / total : 0);
    setBusy(false);
  }

  function importState(file) {
    if (!file) return;
    file
      .text()
      .then((text) => {
        setState(normalizeState(JSON.parse(text)));
        notifications.show({ color: "green", title: "Config imported", message: file.name });
      })
      .catch((error) => notifications.show({ color: "red", title: "Import failed", message: error.message }));
  }

  const activeTitle = navItems.find((item) => item.value === state.activeTab)?.label || "Playground";

  return (
    <AppShell
      navbar={{ width: 232, breakpoint: "sm", collapsed: { mobile: false } }}
      header={{ height: 68 }}
      padding="md"
      className="arena-shell"
    >
      <AppShell.Navbar className="arena-nav" p="sm">
        <Group gap="sm" className="brand-row">
          <ThemeIcon size={42} radius="md" color="yellow" variant="filled">
            <Text fw={900} c="dark" size="sm">LA</Text>
          </ThemeIcon>
          <Box>
            <Text fw={800} c="gray.0" lh={1}>LLM API</Text>
            <Text size="xs" c="gray.5" fw={700}>Arena</Text>
          </Box>
        </Group>

        <Stack gap={4} mt="lg">
          {navItems.map((item) => (
            <Button
              key={item.value}
              leftSection={<item.icon size={18} />}
              justify="flex-start"
              variant={state.activeTab === item.value ? "filled" : "subtle"}
              color={state.activeTab === item.value ? "cyan" : "gray"}
              className="nav-button"
              onClick={() => updateState((current) => ({ ...current, activeTab: item.value }))}
            >
              {item.label}
            </Button>
          ))}
        </Stack>
      </AppShell.Navbar>

      <AppShell.Header className="arena-header">
        <Group justify="space-between" h="100%" px="md">
          <Box>
            <Text size="xs" fw={800} tt="uppercase" c="cyan.8">Browser-only protocol lab</Text>
            <Title order={3}>{activeTitle}</Title>
          </Box>
          <Group gap="xs">
            <Button variant="light" leftSection={<IconDownload size={16} />} onClick={() => downloadJson("llm-api-arena-config.json", redactedState(state))}>
              Export config
            </Button>
            <FileButton onChange={importState} accept="application/json">
              {(props) => (
                <Button {...props} variant="default" leftSection={<IconUpload size={16} />}>
                  Import
                </Button>
              )}
            </FileButton>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Main className="arena-main">
        <Stack gap="md" h="calc(100vh - 96px)">
          {state.activeTab !== "playground" && (
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="xs">
              <Metric label="Browser policy" value={labelForStatus(selectedPolicy?.category)} color={statusColor(selectedPolicy?.category)} />
              <Metric label="Auth" value={labelForStatus(selectedProvider?.authStatus)} color={statusColor(selectedProvider?.authStatus)} />
              <Metric label="Last latency" value={lastRun?.latencyMs ? `${lastRun.latencyMs} ms` : "-"} />
              <Metric label="Run success" value={`${Math.round(resultSummary.successRate * 100)}%`} />
            </SimpleGrid>
          )}

          {state.activeTab === "playground" && (
            <Playground
              busy={busy}
              providerOptions={providerOptions}
              selectedProvider={selectedProvider}
              selectedProviderId={state.selectedProviderId}
              selectedModels={selectedModels}
              setSelectedProvider={(value) => updateState((current) => ({ ...current, selectedProviderId: value || "" }))}
              setSelectedModel={(model) => updateProvider(selectedProvider.id, (provider) => ({ ...provider, model: model || "", updatedAt: new Date().toISOString() }))}
              runSmoke={() => runSmoke()}
              chatMessages={state.chatMessages}
              chatInput={chatInput}
              setChatInput={setChatInput}
              chatImages={chatImages}
              setChatImages={setChatImages}
              imagePrompt={imagePrompt}
              setImagePrompt={setImagePrompt}
              hostedImageTool={selectedHostedImageTool}
              imageApiTool={selectedImageApiTool}
              imageEditTool={selectedImageEditTool}
              runHostedImageGeneration={runHostedImageGeneration}
              runImagesApiGeneration={runImagesApiGeneration}
              runImagesApiEdit={runImagesApiEdit}
              handlePaste={handlePaste}
              handleChatKeyDown={handleChatKeyDown}
              sendChat={sendChat}
              copyMessage={copyMessage}
              saveEditedMessage={saveEditedMessage}
              rerunFromMessage={rerunFromMessage}
              clearChat={() => updateState((current) => ({ ...current, chatMessages: [] }))}
              systemPrompt={systemPrompt}
              setSystemPrompt={setSystemPrompt}
              chatTemperature={chatTemperature}
              setChatTemperature={setChatTemperature}
              chatMaxTokens={chatMaxTokens}
              setChatMaxTokens={setChatMaxTokens}
            />
          )}

          {state.activeTab === "providers" && (
            <ProvidersPage
              busy={busy}
              providers={state.providers}
              selectedProvider={selectedProvider}
              selectedProviderId={state.selectedProviderId}
              selectedModels={selectedModels}
              manualModel={manualModel}
              setManualModel={setManualModel}
              toolForm={toolForm}
              setToolForm={setToolForm}
              toolTemplateId={toolTemplateId}
              setToolTemplateId={(templateId) => {
                setToolTemplateId(templateId || "");
                setToolTemplateConfig(defaultToolTemplateConfig(templateId));
              }}
              toolTemplateConfig={toolTemplateConfig}
              setToolTemplateConfig={setToolTemplateConfig}
              selectProvider={(id) => updateState((current) => ({ ...current, selectedProviderId: id }))}
              openProviderModal={openProviderModal}
              deleteProvider={() =>
                updateState((current) => ({
                  ...current,
                  providers: current.providers.filter((provider) => provider.id !== selectedProvider?.id),
                  selectedProviderId: current.providers.find((provider) => provider.id !== selectedProvider?.id)?.id || "",
                }))
              }
              runSmoke={() => runSmoke()}
              fetchModels={() => fetchProviderModels()}
              addManualModel={addManualModel}
              deleteModel={deleteModel}
              addProviderTool={addProviderTool}
              addProviderToolTemplate={addProviderToolTemplate}
              toggleProviderTool={toggleProviderTool}
              deleteProviderTool={deleteProviderTool}
              setSelectedModel={(model) => updateProvider(selectedProvider.id, (provider) => ({ ...provider, model: model || "" }))}
            />
          )}

          {state.activeTab === "probes" && (
            <ProbesPage
              busy={busy}
              providerOptions={providerOptions}
              selectedProvider={selectedProbeProvider}
              selectedModels={selectedProbeModels}
              probeProviderId={selectedProbeProvider?.id || ""}
              setProbeProviderId={(providerId) => {
                const nextProvider = state.providers.find((provider) => provider.id === providerId);
                setProbeProviderId(providerId || "");
                setProbeModel(nextProvider?.model || modelOptions(nextProvider)[0]?.value || "");
              }}
              probeModel={probeModel}
              setProbeModel={setProbeModel}
              probeSelection={probeSelection}
              setProbeSelection={setProbeSelection}
              runProbes={runProbes}
            />
          )}

          {state.activeTab === "benchmarks" && (
            <BenchmarksPage
              busy={busy}
              providerOptions={providerOptions}
              benchmarkProviderIds={benchmarkProviderIds}
              setBenchmarkProviderIds={setBenchmarkProviderIds}
              benchmarkPrompts={benchmarkPrompts}
              setBenchmarkPrompts={setBenchmarkPrompts}
              benchmarkIterations={benchmarkIterations}
              setBenchmarkIterations={setBenchmarkIterations}
              benchmarkMaxTokens={benchmarkMaxTokens}
              setBenchmarkMaxTokens={setBenchmarkMaxTokens}
              benchmarkTemperature={benchmarkTemperature}
              setBenchmarkTemperature={setBenchmarkTemperature}
              benchmarkStatus={benchmarkStatus}
              benchmarkProgress={benchmarkProgress}
              runBenchmark={runBenchmark}
              stopBenchmark={() => {
                benchmarkAbortRef.current = true;
                setBenchmarkStatus("Stopping after the current request...");
              }}
            />
          )}

          {state.activeTab === "results" && (
            <ResultsPage
              results={state.results}
              summary={resultSummary}
              clearResults={() => updateState((current) => ({ ...current, results: [] }))}
            />
          )}
        </Stack>
      </AppShell.Main>

      <ProviderModal
        opened={providerModalOpen}
        onClose={() => setProviderModalOpen(false)}
        form={providerForm}
        setForm={setProviderForm}
        onSave={saveProviderForm}
      />
    </AppShell>
  );
}

function Playground(props) {
  const chatEndRef = useRef(null);
  const chatViewportRef = useRef(null);
  const shouldStickToBottomRef = useRef(true);
  const [editingMessageIndex, setEditingMessageIndex] = useState(null);
  const [editingMessageText, setEditingMessageText] = useState("");
  const [lightboxImage, setLightboxImage] = useState(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxNaturalWidth, setLightboxNaturalWidth] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    if (shouldStickToBottomRef.current) {
      chatEndRef.current?.scrollIntoView({ block: "end" });
    }
  }, [props.chatMessages]);

  useEffect(() => {
    if (!props.chatMessages.some((message) => message.pending)) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [props.chatMessages]);

  function startEditingMessage(index, content) {
    setEditingMessageIndex(index);
    setEditingMessageText(content || "");
  }

  function cancelEditingMessage() {
    setEditingMessageIndex(null);
    setEditingMessageText("");
  }

  function saveEditedMessage() {
    if (editingMessageIndex === null) return;
    props.saveEditedMessage(editingMessageIndex, editingMessageText);
    cancelEditingMessage();
  }

  function saveAndRerunEditedMessage() {
    if (editingMessageIndex === null) return;
    props.saveEditedMessage(editingMessageIndex, editingMessageText);
    props.rerunFromMessage(editingMessageIndex, editingMessageText);
    cancelEditingMessage();
  }

  function openLightbox(image) {
    setLightboxImage(image);
    setLightboxZoom(1);
    setLightboxNaturalWidth(0);
  }

  async function useImageAsEditSource(image) {
    const [storedImage] = await saveImageArtifacts([image]);
    props.setChatImages((images) => [
      ...images,
      { ...storedImage, id: `source-${Date.now()}-${images.length}` },
    ]);
    notifications.show({ color: "green", title: "Image attached", message: "Ready for image editing" });
  }

  return (
    <Card withBorder radius="md" className="workbench-card playground-card">
      <Group justify="space-between" align="center" gap="xs" className="playground-toolbar">
        <Group gap="xs" className="playground-targets">
          <Box className="playground-provider-select">
            <Select
              label="Provider"
              data={props.providerOptions}
              value={props.selectedProviderId}
              onChange={props.setSelectedProvider}
              disabled={props.busy}
              size="xs"
            />
          </Box>
          <Box className="playground-model-select">
          <Select
            label="Model"
            data={props.selectedModels}
            value={props.selectedProvider?.model || ""}
            onChange={props.setSelectedModel}
            disabled={props.busy || !props.selectedProvider}
            searchable
            size="xs"
          />
          </Box>
        </Group>

        <Group gap="xs" wrap="nowrap">
          <Badge variant="light" color={statusColor(props.selectedProvider?.authStatus)}>
            {labelForStatus(props.selectedProvider?.authStatus)}
          </Badge>
          <Tooltip label="Send a smoke-test prompt">
            <ActionIcon variant="light" onClick={props.runSmoke} disabled={props.busy || !props.selectedProvider} aria-label="Test provider">
              <IconBolt size={16} />
            </ActionIcon>
          </Tooltip>
          <Menu shadow="md" width={320} position="bottom-end">
            <Menu.Target>
              <ActionIcon variant="default" aria-label="Request settings">
                <IconSettings size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown p="sm">
              <Stack gap="sm">
                <NumberInput label="Temperature" min={0} max={2} step={0.1} value={props.chatTemperature} onChange={props.setChatTemperature} />
                <NumberInput label="Max tokens" min={1} max={8192} value={props.chatMaxTokens} onChange={props.setChatMaxTokens} />
                <Textarea label="System prompt" minRows={4} value={props.systemPrompt} onChange={(event) => props.setSystemPrompt(event.currentTarget.value)} />
              </Stack>
            </Menu.Dropdown>
          </Menu>

          {(props.hostedImageTool || props.imageApiTool || props.imageEditTool) && (
            <Menu shadow="md" width={380} position="bottom-end">
              <Menu.Target>
                <Button size="xs" variant="light" leftSection={<IconPhoto size={14} />}>
                  Image tools
                </Button>
              </Menu.Target>
              <Menu.Dropdown p="sm">
                <Stack gap="xs">
              <Textarea
                label="Images API prompt"
                placeholder="Describe the image to generate..."
                value={props.imagePrompt}
                onChange={(event) => props.setImagePrompt(event.currentTarget.value)}
                autosize
                minRows={1}
                maxRows={4}
                disabled={props.busy || !props.selectedProvider}
              />
                  <Group gap="xs" grow>
              {props.hostedImageTool && (
                <Button
                        size="xs"
                  variant="light"
                  leftSection={<IconPhoto size={16} />}
                  onClick={props.runHostedImageGeneration}
                  disabled={props.busy || !props.imagePrompt.trim()}
                >
                        Responses
                </Button>
              )}
              {props.imageApiTool && (
                <Button
                        size="xs"
                  leftSection={<IconPhoto size={16} />}
                  onClick={props.runImagesApiGeneration}
                  disabled={props.busy || !props.imagePrompt.trim()}
                >
                        Generate
                </Button>
              )}
              {props.imageEditTool && (
                <Button
                        size="xs"
                  variant="default"
                  leftSection={<IconEdit size={16} />}
                  onClick={props.runImagesApiEdit}
                  disabled={props.busy || !props.imagePrompt.trim() || !props.chatImages.length}
                >
                        Edit
                </Button>
              )}
                  </Group>
                </Stack>
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>

      <Box className="chat-panel">
        <ScrollArea
          className="chat-scroll"
          viewportRef={chatViewportRef}
          onScrollPositionChange={() => {
            shouldStickToBottomRef.current = isNearBottom(chatViewportRef.current);
          }}
        >
          <Stack gap="sm" p="sm">
            {!props.chatMessages.length && (
              <Card withBorder radius="md" p="md" className="empty-card">
                <Text size="sm" c="dimmed">Select a provider and model, run a smoke test, then send a prompt.</Text>
              </Card>
            )}
            {props.chatMessages.map((message, index) => (
              <Card key={`${message.role}-${index}`} withBorder radius="md" p="sm" className={message.role === "user" ? "message-card user-message" : "message-card"}>
                <Group justify="space-between" align="center" mb={4} wrap="nowrap">
                  <Text size="xs" tt="uppercase" fw={800} c="dimmed">{message.role}</Text>
                  <Group gap={4} wrap="nowrap" className="message-actions">
                    <Tooltip label="Copy message">
                      <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => props.copyMessage(message)} aria-label="Copy message">
                        <IconCopy size={14} />
                      </ActionIcon>
                    </Tooltip>
                    {message.role === "user" && editingMessageIndex !== index && (
                      <>
                        <Tooltip label="Edit message">
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="sm"
                            disabled={props.busy}
                            onClick={() => startEditingMessage(index, message.content)}
                            aria-label="Edit message"
                          >
                            <IconEdit size={14} />
                          </ActionIcon>
                        </Tooltip>
                        <Tooltip label="Rerun from message">
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="sm"
                            disabled={props.busy}
                            onClick={() => props.rerunFromMessage(index)}
                            aria-label="Rerun from message"
                          >
                            <IconRefresh size={14} />
                          </ActionIcon>
                        </Tooltip>
                      </>
                    )}
                  </Group>
                </Group>
                {Boolean(message.images?.length) && (
                  <ImageStrip images={message.images} onOpen={openLightbox} onUse={useImageAsEditSource} />
                )}
                {message.role === "assistant" && Boolean(message.toolEvents?.length) && (
                  <ToolActivityTimeline events={message.toolEvents} />
                )}
                {message.role === "user" && editingMessageIndex === index ? (
                  <Stack gap="xs">
                    <Textarea
                      value={editingMessageText}
                      onChange={(event) => setEditingMessageText(event.currentTarget.value)}
                      autosize
                      minRows={2}
                      maxRows={8}
                      disabled={props.busy}
                      autoFocus
                    />
                    <Group justify="flex-end" gap="xs">
                      <Button variant="default" size="xs" onClick={cancelEditingMessage}>Cancel</Button>
                      <Button variant="light" size="xs" leftSection={<IconCheck size={14} />} onClick={saveEditedMessage} disabled={props.busy}>
                        Save
                      </Button>
                      <Button size="xs" leftSection={<IconRefresh size={14} />} onClick={saveAndRerunEditedMessage} disabled={props.busy}>
                        Save & rerun
                      </Button>
                    </Group>
                  </Stack>
                ) : (
                  message.pending ? (
                    <Group gap="xs" className="pending-message">
                      <Progress value={100} size="xs" animated className="pending-progress" />
                      <Text size="sm" c="dimmed">Waiting for response... {formatElapsedSeconds(message.pendingStartedAt, nowMs)}</Text>
                    </Group>
                  ) : message.content && (
                    message.role === "assistant" ? (
                      <MarkdownMessage content={message.content} />
                    ) : (
                      <Text size="sm" className="message-text">{message.content}</Text>
                    )
                  )
                )}
                {message.role === "assistant" && message.metrics && <ResponseMetrics metrics={message.metrics} />}
              </Card>
            ))}
            <div ref={chatEndRef} />
          </Stack>
        </ScrollArea>

        <form onSubmit={props.sendChat} onPaste={props.handlePaste} className="chat-form-react">
          {Boolean(props.chatImages.length) && (
            <ImageStrip
              images={props.chatImages}
              onOpen={openLightbox}
              onRemove={(id) => props.setChatImages((images) => images.filter((image) => image.id !== id))}
            />
          )}
          <Textarea
            value={props.chatInput}
            onChange={(event) => props.setChatInput(event.currentTarget.value)}
            onKeyDown={props.handleChatKeyDown}
            placeholder="Ask a question, paste a test prompt, or attach images..."
            autosize
            minRows={2}
            maxRows={6}
            disabled={props.busy || !props.selectedProvider}
          />
          <Group justify="space-between" mt="xs">
            <Group gap="xs">
              <Button variant="subtle" color="gray" onClick={props.clearChat} disabled={props.busy}>Clear chat</Button>
              <FileButton
                onChange={(files) => readAndStoreImageFiles(files).then((images) => props.setChatImages((current) => [...current, ...images]))}
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
              >
                {(fileProps) => (
                  <Button {...fileProps} variant="default" leftSection={<IconPhoto size={16} />} disabled={props.busy || !props.selectedProvider}>
                    Attach images
                  </Button>
                )}
              </FileButton>
            </Group>
            <Button type="submit" leftSection={<IconSend size={16} />} disabled={props.busy || (!props.chatInput.trim() && !props.chatImages.length)}>
              Send
            </Button>
          </Group>
        </form>
      </Box>
      <ImageLightbox
        image={lightboxImage}
        zoom={lightboxZoom}
        setZoom={setLightboxZoom}
        naturalWidth={lightboxNaturalWidth}
        setNaturalWidth={setLightboxNaturalWidth}
        onClose={() => setLightboxImage(null)}
        onUse={useImageAsEditSource}
      />
    </Card>
  );
}

function ProvidersPage(props) {
  return (
    <Grid gutter="md" className="fill-grid provider-settings-grid">
      <Grid.Col span={{ base: 12, md: 4 }}>
        <Card withBorder radius="md" h="100%" className="provider-list-panel">
          <Group justify="space-between" mb="sm">
            <Box>
              <Title order={4}>Providers</Title>
              <Text size="sm" c="dimmed">Endpoint profiles and credentials.</Text>
            </Box>
            <Tooltip label="Add provider">
              <ActionIcon size="lg" onClick={() => props.openProviderModal()}>
                <IconPlus size={18} />
              </ActionIcon>
            </Tooltip>
          </Group>
          <Stack gap="xs">
            {props.providers.map((provider) => (
              <Card
                key={provider.id}
                withBorder
                radius="md"
                p="sm"
                className={provider.id === props.selectedProviderId ? "selected-provider" : ""}
                onClick={() => props.selectProvider(provider.id)}
              >
                <Group justify="space-between" wrap="nowrap">
                  <Box maw="80%">
                    <Text fw={700} truncate>{provider.name}</Text>
                    <Text size="xs" c="dimmed" truncate>{PROTOCOLS[provider.protocol]?.label || provider.protocol}</Text>
                  </Box>
                  <Badge size="xs" color={statusColor(provider.authStatus)} variant="light">{labelForStatus(provider.authStatus)}</Badge>
                </Group>
              </Card>
            ))}
          </Stack>
        </Card>
      </Grid.Col>

      <Grid.Col span={{ base: 12, md: 8 }}>
        <Card withBorder radius="md" h="100%" className="provider-detail-panel">
          {!props.selectedProvider ? (
            <Text c="dimmed">Add a provider to start testing.</Text>
          ) : (
            <Stack gap="md">
              <Group justify="space-between" align="flex-start">
                <Box>
                  <Title order={4}>{props.selectedProvider.name}</Title>
                  <Text size="sm" c="dimmed" className="mono-text">{props.selectedProvider.baseUrl}</Text>
                </Box>
                <Group gap="xs">
                  <Button variant="light" leftSection={<IconEdit size={16} />} onClick={() => props.openProviderModal(props.selectedProvider)}>Edit</Button>
                  <Button variant="default" leftSection={<IconBolt size={16} />} onClick={props.runSmoke} disabled={props.busy}>Test hi</Button>
                  <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={props.deleteProvider}>Delete</Button>
                </Group>
              </Group>

              <Tabs defaultValue="overview" className="provider-tabs" keepMounted={false}>
                <Tabs.List>
                  <Tabs.Tab value="overview" leftSection={<IconActivity size={14} />}>Overview</Tabs.Tab>
                  <Tabs.Tab value="models" leftSection={<IconDatabase size={14} />}>Models</Tabs.Tab>
                  <Tabs.Tab value="tools" leftSection={<IconTool size={14} />}>Tools</Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel value="overview" pt="md">
                  <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
                    <Metric label="Protocol" value={PROTOCOLS[props.selectedProvider.protocol]?.label || props.selectedProvider.protocol} />
                    <Metric label="Auth" value={labelForStatus(props.selectedProvider.authStatus)} color={statusColor(props.selectedProvider.authStatus)} />
                    <Metric label="Model fetch" value={labelForStatus(props.selectedProvider.modelFetchStatus)} color={statusColor(props.selectedProvider.modelFetchStatus)} />
                  </SimpleGrid>
                  <Stack gap={6} mt="md">
                    <Text size="xs" fw={800} c="dimmed" tt="uppercase">Endpoint</Text>
                    <Text size="sm" className="mono-text provider-endpoint">{props.selectedProvider.baseUrl}</Text>
                    <Text size="xs" fw={800} c="dimmed" tt="uppercase" mt="xs">Default model</Text>
                    <Text size="sm" className="mono-text">{props.selectedProvider.model || "No model selected"}</Text>
                  </Stack>
                </Tabs.Panel>

                <Tabs.Panel value="models" pt="md">
                  <Group justify="space-between" mb="sm">
                    <Box>
                      <Title order={5}>Models</Title>
                      <Text size="sm" c="dimmed">Fetch remote catalogs, add manual IDs, and set the provider default.</Text>
                    </Box>
                    <Button variant="light" leftSection={<IconRefresh size={16} />} onClick={props.fetchModels} disabled={props.busy}>Fetch models</Button>
                  </Group>

                  <Group align="end" gap="xs" mb="sm">
                    <TextInput
                      label="Manual model id"
                      placeholder="gpt-4.1-mini"
                      value={props.manualModel}
                      onChange={(event) => props.setManualModel(event.currentTarget.value)}
                      className="grow mono-input"
                    />
                    <Button onClick={props.addManualModel} leftSection={<IconPlus size={16} />}>Add model</Button>
                  </Group>

                  <Select
                    label="Default model for this provider"
                    data={props.selectedModels}
                    value={props.selectedProvider.model}
                    onChange={props.setSelectedModel}
                    searchable
                    className="mono-input"
                  />

                  <ScrollArea h="min(42vh, 360px)" mt="sm">
                    <Stack gap={6} pr="xs">
                      {props.selectedModels.map((model) => (
                        <Group key={model.value} justify="space-between" className="model-row">
                          <Text size="sm" className="mono-text">{model.label}</Text>
                          <ActionIcon variant="subtle" color="red" onClick={() => props.deleteModel(model.value)} disabled={props.selectedModels.length <= 1}>
                            <IconTrash size={16} />
                          </ActionIcon>
                        </Group>
                      ))}
                    </Stack>
                  </ScrollArea>
                </Tabs.Panel>

                <Tabs.Panel value="tools" pt="md">
                  <Group justify="space-between" mb="sm">
                    <Box>
                      <Title order={5}>Tools</Title>
                      <Text size="sm" c="dimmed">Templates and custom tools exposed through this provider.</Text>
                    </Box>
                    <Badge variant="light" color="gray">{props.selectedProvider.tools?.filter((tool) => tool.enabled).length || 0} enabled</Badge>
                  </Group>

                  <Grid gutter="md" className="tool-builder-grid">
                    <Grid.Col span={{ base: 12, md: 5 }}>
                      <Stack gap="xs" className="tool-builder-section">
                        <Group justify="space-between" align="center">
                          <Title order={6}>Tool templates</Title>
                          <Badge size="xs" variant="light">Built-in</Badge>
                        </Group>
                        <Select
                          label="Built-in tool template"
                          placeholder="Choose a Codex/OpenAI tool template"
                          data={toolTemplateOptionsForProtocol(props.selectedProvider.protocol)}
                          value={props.toolTemplateId}
                          onChange={props.setToolTemplateId}
                        />
                        {props.toolTemplateId && (
                          <Text size="xs" c="dimmed">
                            {toolTemplateById(props.toolTemplateId)?.description}
                          </Text>
                        )}
                        <JsonInput
                          label="Template config JSON"
                          value={props.toolTemplateConfig}
                          onChange={props.setToolTemplateConfig}
                          minRows={5}
                          autosize
                          formatOnBlur
                          disabled={!props.toolTemplateId}
                        />
                        <Button variant="light" leftSection={<IconPlus size={16} />} onClick={props.addProviderToolTemplate} disabled={!props.toolTemplateId}>
                          Add template
                        </Button>
                      </Stack>
                    </Grid.Col>

                    <Grid.Col span={{ base: 12, md: 7 }}>
                      <Stack gap="xs" className="tool-builder-section">
                        <Group justify="space-between" align="center">
                          <Title order={6}>Custom tool</Title>
                          <Badge size="xs" variant="light" color="gray">Manual</Badge>
                        </Group>
                        <Grid gutter="xs" align="end">
                          <Grid.Col span={{ base: 12, sm: 3 }}>
                            <NativeSelect
                              label="Tool type"
                              data={[
                                { value: "local", label: "Local function" },
                                { value: "server", label: "Server tool" },
                              ]}
                              value={props.toolForm.mode}
                              onChange={(event) => props.setToolForm({ ...props.toolForm, mode: event.currentTarget.value })}
                            />
                          </Grid.Col>
                          <Grid.Col span={{ base: 12, sm: 5 }}>
                            <TextInput
                              label={props.toolForm.mode === "server" ? "Tool name" : "Function name"}
                              placeholder={props.toolForm.mode === "server" ? "web_search" : "lookup_order"}
                              value={props.toolForm.name}
                              onChange={(event) => props.setToolForm({ ...props.toolForm, name: event.currentTarget.value })}
                              className="mono-input"
                            />
                          </Grid.Col>
                          <Grid.Col span={{ base: 12, sm: 4 }}>
                            <TextInput
                              label="Server tool"
                              placeholder="web_search_preview"
                              value={props.toolForm.serverType}
                              onChange={(event) => props.setToolForm({ ...props.toolForm, serverType: event.currentTarget.value })}
                              disabled={props.toolForm.mode !== "server"}
                              className="mono-input"
                            />
                          </Grid.Col>
                          <Grid.Col span={12}>
                            <Textarea
                              label="Description"
                              value={props.toolForm.description}
                              onChange={(event) => props.setToolForm({ ...props.toolForm, description: event.currentTarget.value })}
                              autosize
                              minRows={2}
                              maxRows={3}
                            />
                          </Grid.Col>
                          <Grid.Col span={{ base: 12, md: 6 }}>
                            <JsonInput
                              label="Parameters JSON schema"
                              value={props.toolForm.parameters}
                              onChange={(value) => props.setToolForm({ ...props.toolForm, parameters: value })}
                              minRows={4}
                              autosize
                              formatOnBlur
                            />
                          </Grid.Col>
                          <Grid.Col span={{ base: 12, md: 6 }}>
                            <JsonInput
                              label="Server config JSON"
                              value={props.toolForm.config}
                              onChange={(value) => props.setToolForm({ ...props.toolForm, config: value })}
                              minRows={4}
                              autosize
                              formatOnBlur
                              disabled={props.toolForm.mode !== "server"}
                            />
                          </Grid.Col>
                        </Grid>
                        <Group justify="flex-end">
                          <Button onClick={props.addProviderTool} leftSection={<IconTool size={16} />}>Add custom tool</Button>
                        </Group>
                      </Stack>
                    </Grid.Col>
                  </Grid>

                  <ScrollArea h="min(32vh, 280px)" mt="sm">
                    <Stack gap={6} pr="xs">
                      {!(props.selectedProvider.tools || []).length && (
                        <Text size="sm" c="dimmed">No tools configured for this provider.</Text>
                      )}
                      {(props.selectedProvider.tools || []).map((tool) => (
                        <Group key={tool.id} justify="space-between" className="model-row" wrap="nowrap">
                          <Group gap="xs" wrap="nowrap">
                            <Checkbox checked={tool.enabled} onChange={(event) => props.toggleProviderTool(tool.id, event.currentTarget.checked)} />
                            <Box>
                              <Group gap={6}>
                                <Text size="sm" fw={700} className="mono-text">{tool.name || tool.serverType}</Text>
                                <Badge size="xs" variant="light" color={tool.mode === "server" ? "cyan" : "gray"}>
                                  {tool.mode === "server" ? "Server tool" : "Local function"}
                                </Badge>
                              </Group>
                              <Text size="xs" c="dimmed" lineClamp={1}>{tool.serverType || tool.description || "No description"}</Text>
                            </Box>
                          </Group>
                          <ActionIcon variant="subtle" color="red" onClick={() => props.deleteProviderTool(tool.id)} aria-label={`Delete ${tool.name || tool.serverType}`}>
                            <IconTrash size={16} />
                          </ActionIcon>
                        </Group>
                      ))}
                    </Stack>
                  </ScrollArea>
                </Tabs.Panel>
              </Tabs>
            </Stack>
          )}
        </Card>
      </Grid.Col>
    </Grid>
  );
}

function ProbesPage({
  busy,
  providerOptions,
  selectedProvider,
  selectedModels,
  probeProviderId,
  setProbeProviderId,
  probeModel,
  setProbeModel,
  probeSelection,
  setProbeSelection,
  runProbes,
}) {
  return (
    <Grid gutter="md" className="fill-grid">
      <Grid.Col span={{ base: 12, md: 4 }}>
        <Card withBorder radius="md" h="100%">
          <Title order={4}>Probe suite</Title>
          <Text size="sm" c="dimmed" mb="md">Run small protocol-aware checks against a specific model API.</Text>
          <Select
            label="Model API"
            data={providerOptions}
            value={probeProviderId}
            onChange={(value) => setProbeProviderId(value || "")}
            searchable
            mb="xs"
          />
          <Select
            label="Model"
            data={selectedModels}
            value={probeModel}
            onChange={(value) => setProbeModel(value || "")}
            searchable
            mb="md"
          />
          <Checkbox.Group value={probeSelection} onChange={setProbeSelection}>
            <Stack gap="xs">
              {CAPABILITIES.map((capability) => (
                <Checkbox
                  key={capability.id}
                  value={capability.id}
                  label={(
                    <Box>
                      <Text size="sm" fw={700}>{capability.label}</Text>
                      <Text size="xs" c="dimmed">{capability.description}</Text>
                    </Box>
                  )}
                />
              ))}
            </Stack>
          </Checkbox.Group>
          <Button fullWidth mt="md" onClick={runProbes} disabled={busy || !selectedProvider}>
            Run probes
          </Button>
        </Card>
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 8 }}>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
          {CAPABILITIES.map((capability) => {
            const result = selectedProvider?.observedCapabilities?.[capability.id];
            return (
              <Card key={capability.id} withBorder radius="md" p="sm">
                <Group justify="space-between">
                  <Text fw={700}>{capability.label}</Text>
                  <Badge color={statusColor(result?.status || "unknown")} variant="light">{labelForStatus(result?.status || "unknown")}</Badge>
                </Group>
                <Text size="xs" c="dimmed" mt={4}>{capability.description}</Text>
                <Text size="sm" c="dimmed" mt="xs">{result?.message || "Not tested"}</Text>
              </Card>
            );
          })}
        </SimpleGrid>
      </Grid.Col>
    </Grid>
  );
}

function BenchmarksPage(props) {
  return (
    <Grid gutter="md" className="fill-grid">
      <Grid.Col span={{ base: 12, md: 4 }}>
        <Card withBorder radius="md" h="100%">
          <Stack gap="sm">
            <MultiSelect label="Providers" data={props.providerOptions} value={props.benchmarkProviderIds} onChange={props.setBenchmarkProviderIds} searchable />
            <NumberInput label="Iterations" min={1} max={10} value={props.benchmarkIterations} onChange={props.setBenchmarkIterations} />
            <NumberInput label="Max tokens" min={1} max={8192} value={props.benchmarkMaxTokens} onChange={props.setBenchmarkMaxTokens} />
            <NumberInput label="Temperature" min={0} max={2} step={0.1} value={props.benchmarkTemperature} onChange={props.setBenchmarkTemperature} />
            <Group grow>
              <Button onClick={props.runBenchmark} disabled={props.busy}>Run</Button>
              <Button variant="default" leftSection={<IconPlayerStop size={16} />} onClick={props.stopBenchmark} disabled={!props.busy}>Stop</Button>
            </Group>
          </Stack>
        </Card>
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 8 }}>
        <Card withBorder radius="md" h="100%">
          <Textarea label="Benchmark prompts" value={props.benchmarkPrompts} onChange={(event) => props.setBenchmarkPrompts(event.currentTarget.value)} minRows={13} />
          <Text size="sm" c="dimmed" mt="sm">{props.benchmarkStatus}</Text>
          <Progress value={Math.round(props.benchmarkProgress * 100)} mt="xs" />
        </Card>
      </Grid.Col>
    </Grid>
  );
}

function ResultsPage({ results, summary, clearResults }) {
  return (
    <Card withBorder radius="md" className="results-card">
      <Group justify="space-between" mb="sm">
        <Box>
          <Title order={4}>Run history</Title>
          <Text size="sm" c="dimmed">
            {summary.total
              ? `${summary.total} runs, ${Math.round(summary.successRate * 100)}% success, p50 ${summary.latencyP50 ?? "-"} ms, p95 ${summary.latencyP95 ?? "-"} ms`
              : "No runs yet."}
          </Text>
        </Box>
        <Group gap="xs">
          <Button variant="default" onClick={() => downloadJson("llm-api-arena-results.json", results)}>JSON</Button>
          <Button variant="default" onClick={() => downloadText("llm-api-arena-results.csv", toCsv(results), "text/csv")}>CSV</Button>
          <Button variant="subtle" color="red" onClick={clearResults}>Clear</Button>
        </Group>
      </Group>
      <ScrollArea className="table-scroll">
        <Table striped highlightOnHover withTableBorder>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Time</Table.Th>
              <Table.Th>Provider</Table.Th>
              <Table.Th>Model</Table.Th>
              <Table.Th>Latency</Table.Th>
              <Table.Th>Tokens</Table.Th>
              <Table.Th>Status</Table.Th>
              <Table.Th>Prompt</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {!results.length && (
              <Table.Tr>
                <Table.Td colSpan={7}>
                  <Text ta="center" c="dimmed" py="md">No run records yet.</Text>
                </Table.Td>
              </Table.Tr>
            )}
            {[...results].reverse().map((result) => (
              <Table.Tr key={`${result.time}-${result.provider}-${result.prompt}`}>
                <Table.Td>{new Date(result.time).toLocaleString()}</Table.Td>
                <Table.Td>{result.provider}</Table.Td>
                <Table.Td className="mono-text">{result.model}</Table.Td>
                <Table.Td>{Number.isFinite(result.latencyMs) ? `${result.latencyMs} ms` : "-"}</Table.Td>
                <Table.Td>{result.tokens ?? "-"}</Table.Td>
                <Table.Td><Badge color={statusColor(result.status)} variant="light">{result.status}</Badge></Table.Td>
                <Table.Td>{(result.prompt || "").slice(0, 150)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </ScrollArea>
    </Card>
  );
}

function ProviderModal({ opened, onClose, form, setForm, onSave }) {
  const spec = PROTOCOLS[form.protocol] || PROTOCOLS["openai-chat-completions"];
  return (
    <Modal opened={opened} onClose={onClose} title="Provider setup" size="lg">
      <Stack gap="sm">
        <TextInput label="Provider" value={form.name} onChange={(event) => setForm({ ...form, name: event.currentTarget.value })} />
        <NativeSelect
          label="API shape"
          data={protocolOptions}
          value={form.protocol}
          onChange={(event) => {
            const protocol = event.currentTarget.value;
            const nextSpec = PROTOCOLS[protocol];
            setForm({
              ...form,
              protocol,
              baseUrl: form.baseUrl || nextSpec.defaultBaseUrl,
            });
          }}
        />
        <TextInput label="API endpoint" value={form.baseUrl} onChange={(event) => setForm({ ...form, baseUrl: event.currentTarget.value })} className="mono-input" />
        <TextInput
          label="Default model"
          description="Optional. You can fetch or add models after saving the provider."
          value={form.model}
          onChange={(event) => setForm({ ...form, model: event.currentTarget.value })}
          className="mono-input"
        />
        <PasswordInput label="API key" value={form.apiKey} onChange={(event) => setForm({ ...form, apiKey: event.currentTarget.value })} />
        <JsonInput
          label="Extra headers JSON"
          value={form.headers}
          onChange={(value) => setForm({ ...form, headers: value })}
          minRows={4}
          formatOnBlur
          autosize
        />
        <Text size="xs" c="dimmed">Default capability declaration: {spec.capabilities.join(", ")}</Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button onClick={onSave}>Save provider</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function Metric({ label, value, color = "gray" }) {
  return (
    <Card withBorder radius="md" p="sm" className="metric-card-react">
      <Text size="xs" fw={800} tt="uppercase" c="dimmed">{label}</Text>
      <Text fw={800} c={color} className="metric-value">{value || "-"}</Text>
    </Card>
  );
}

function messageTextForCopy(message) {
  const parts = [];
  if (message.content?.trim()) parts.push(message.content.trim());
  if (message.images?.length) parts.push(`Images: ${message.images.map((image) => image.name).join(", ")}`);
  return parts.join("\n\n");
}

async function copyText(text, title = "Copied") {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopyText(text);
    }
    notifications.show({ color: "green", title, message: "Copied to clipboard" });
  } catch (error) {
    fallbackCopyText(text);
    notifications.show({ color: "green", title, message: "Copied to clipboard" });
  }
}

function downloadDataUrl(image) {
  const link = document.createElement("a");
  link.href = image.dataUrl;
  link.download = image.name || "image.png";
  link.click();
}

function lightboxImageWidth(zoom, naturalWidth) {
  if (zoom <= 1) return `${Math.round(zoom * 100)}%`;
  return `${Math.round((naturalWidth || 1200) * zoom)}px`;
}

function formatElapsedSeconds(startedAt, nowMs) {
  const elapsed = Math.max(0, Math.floor(((nowMs || Date.now()) - (startedAt || nowMs || Date.now())) / 1000));
  return `${elapsed}s`;
}

function fallbackCopyText(text) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

function ImageStrip({ images, onRemove, onOpen, onUse }) {
  return (
    <Group gap="xs" mb="xs" className="image-strip">
      {images.map((image, index) => (
        <Box key={image.artifactId || image.id || `${image.name}-${index}`} className="image-chip">
          {image.dataUrl ? (
            <button type="button" className="image-thumb-button" onClick={() => onOpen?.(image)}>
              <Image src={image.dataUrl} alt={image.name} className="image-thumb" />
            </button>
          ) : (
            <Box className="image-thumb-placeholder">
              <Text size="xs" c="dimmed">Stored image</Text>
            </Box>
          )}
          <Text size="xs" truncate className="image-name">{image.name}</Text>
          {onUse && (
            <Tooltip label="Use as edit source">
              <ActionIcon size="sm" variant="filled" color="blue" className="image-use" onClick={() => onUse(image)} aria-label={`Use ${image.name} as edit source`}>
                <IconPlus size={14} />
              </ActionIcon>
            </Tooltip>
          )}
          {onRemove && (
            <ActionIcon size="sm" variant="filled" color="dark" className="image-remove" onClick={() => onRemove(image.id)} aria-label={`Remove ${image.name}`}>
              <IconX size={14} />
            </ActionIcon>
          )}
        </Box>
      ))}
    </Group>
  );
}

function ImageLightbox({ image, zoom, setZoom, naturalWidth, setNaturalWidth, onClose, onUse }) {
  const opened = Boolean(image);
  const nextZoom = (delta) => setZoom((value) => Math.max(0.5, Math.min(3, Number((value + delta).toFixed(2)))));
  const imageWidth = lightboxImageWidth(zoom, naturalWidth);

  return (
    <Modal opened={opened} onClose={onClose} size="90vw" title={image?.name || "Image preview"} centered>
      {image && (
        <Stack gap="sm">
          <Group justify="space-between" gap="xs">
            <Group gap="xs">
              <Tooltip label="Zoom out">
                <ActionIcon variant="default" onClick={() => nextZoom(-0.25)} aria-label="Zoom out">
                  <IconZoomOut size={16} />
                </ActionIcon>
              </Tooltip>
              <Text size="sm" className="mono-text">{Math.round(zoom * 100)}%</Text>
              <Tooltip label="Zoom in">
                <ActionIcon variant="default" onClick={() => nextZoom(0.25)} aria-label="Zoom in">
                  <IconZoomIn size={16} />
                </ActionIcon>
              </Tooltip>
            </Group>
            <Group gap="xs">
              <Button variant="default" size="xs" leftSection={<IconPlus size={14} />} onClick={() => onUse?.(image)}>
                Use as edit source
              </Button>
              <Button variant="default" size="xs" leftSection={<IconCopy size={14} />} onClick={() => copyText(image.dataUrl, "Image data URL copied")}>
                Copy URL
              </Button>
              <Button size="xs" leftSection={<IconDownload size={14} />} onClick={() => downloadDataUrl(image)}>
                Download
              </Button>
            </Group>
          </Group>
          <ScrollArea className="image-lightbox-scroll">
            <Box className="image-lightbox-stage">
              <img
                src={image.dataUrl}
                alt={image.name}
                className="image-lightbox-img"
                onLoad={(event) => setNaturalWidth(event.currentTarget.naturalWidth || 0)}
                style={{ width: imageWidth }}
              />
            </Box>
          </ScrollArea>
        </Stack>
      )}
    </Modal>
  );
}

function MarkdownMessage({ content }) {
  return (
    <div className="markdown-message">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ pre: MarkdownCode }}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

function MarkdownCode({ children }) {
  const codeText = textFromMarkdownNode(children).replace(/\n$/, "");
  const language = languageFromMarkdownNode(children);

  return (
    <Box className="markdown-code-block">
      <Group justify="space-between" className="markdown-code-header">
        <Text size="xs" c="dimmed" fw={700}>{language || "code"}</Text>
        <Tooltip label="Copy code">
          <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => copyText(codeText, "Code copied")} aria-label="Copy code">
            <IconCopy size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <pre>
        <code>{codeText}</code>
      </pre>
    </Box>
  );
}

function textFromMarkdownNode(node) {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textFromMarkdownNode).join("");
  return textFromMarkdownNode(node?.props?.children || "");
}

function languageFromMarkdownNode(node) {
  const child = Array.isArray(node) ? node[0] : node;
  const className = child?.props?.className || "";
  return className.match(/language-([^\s]+)/)?.[1] || "";
}

function ToolActivityTimeline({ events = [] }) {
  if (!events.length) return null;
  return (
    <Stack gap={6} className="tool-activity">
      {events.map((event, index) => (
        <Box key={`${event.callId || event.name}-${index}`} className="tool-activity-row">
          <Group justify="space-between" gap="xs" wrap="nowrap">
            <Group gap={6} wrap="nowrap">
              <Badge size="xs" variant="light" color="cyan">Tool call</Badge>
              <Text size="sm" fw={700} className="mono-text" truncate>{event.name || "tool"}</Text>
            </Group>
            <Badge size="xs" variant="light" color={event.status === "completed" ? "green" : "gray"}>
              {event.status || "completed"}
            </Badge>
          </Group>
          {Object.keys(event.arguments || {}).length > 0 && (
            <Text size="xs" c="dimmed" className="tool-activity-detail">
              Args: {formatToolArguments(event.arguments)}
            </Text>
          )}
          <Text size="xs" c="dimmed" className="tool-activity-detail">
            {event.outputSummary || "Completed"}
          </Text>
        </Box>
      ))}
    </Stack>
  );
}

function formatToolArguments(args = {}) {
  const text = JSON.stringify(args);
  return text.length > 180 ? `${text.slice(0, 177)}...` : text;
}

function ResponseMetrics({ metrics }) {
  const items = [
    ["Latency", formatMs(metrics.latencyMs)],
    ["TTFT", formatMs(metrics.ttftMs)],
    ["TPOT", formatMs(metrics.tpotMs)],
    ["Input", formatCount(metrics.inputTokens)],
    ["Output", formatCount(metrics.outputTokens)],
    ["Total", formatCount(metrics.totalTokens)],
  ];

  return (
    <Group gap={6} mt="sm" className="response-metrics">
      {items.map(([label, value]) => (
        <Badge key={label} variant="light" color="gray" radius="sm">
          {label}: {value}
        </Badge>
      ))}
    </Group>
  );
}

function formatMs(value) {
  return Number.isFinite(value) ? `${value} ms` : "-";
}

function formatCount(value) {
  return Number.isFinite(Number(value)) ? String(value) : "-";
}

function isNearBottom(element, threshold = 72) {
  if (!element) return true;
  return element.scrollHeight - element.scrollTop - element.clientHeight <= threshold;
}

async function readImageFiles(files) {
  return Promise.all(Array.from(files || []).map(readImageFile));
}

async function readAndStoreImageFiles(files) {
  return saveImageArtifacts(await readImageFiles(files));
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      resolve({
        id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`,
        name: file.name,
        type: file.type || "image/png",
        size: file.size,
        dataUrl: String(reader.result || ""),
      });
    });
    reader.addEventListener("error", () => reject(reader.error || new Error(`Failed to read ${file.name}`)));
    reader.readAsDataURL(file);
  });
}

function providerToForm(provider) {
  return {
    id: provider?.id || "",
    name: provider?.name || "",
    protocol: provider?.protocol || "openai-chat-completions",
    baseUrl: provider?.baseUrl || "",
    model: provider?.model || "",
    apiKey: provider?.apiKey || "",
    headers: provider?.headers || "{}",
    fetchedModels: provider?.fetchedModels || [],
    manualModels: provider?.manualModels || [],
    tools: provider?.tools || [],
    declaredCapabilities: provider?.declaredCapabilities,
    observedCapabilities: provider?.observedCapabilities || {},
    corsStatus: provider?.corsStatus || "unknown",
    authStatus: provider?.authStatus || "unknown",
    modelFetchStatus: provider?.modelFetchStatus || "unknown",
    lastSmoke: provider?.lastSmoke || null,
    createdAt: provider?.createdAt,
  };
}

function defaultToolForm() {
  return {
    mode: "local",
    name: "",
    description: "",
    serverType: "",
    parameters: '{\n  "type": "object",\n  "properties": {}\n}',
    config: "{}",
  };
}

function defaultToolTemplateConfig(templateId) {
  const config = toolTemplateById(templateId)?.tool?.config || {};
  return JSON.stringify(config, null, 2);
}

function parseJsonObject(input, label) {
  const text = String(input || "").trim();
  if (!text) return {};
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} must be valid JSON: ${error.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed;
}

export default App;
