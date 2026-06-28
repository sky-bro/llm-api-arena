import { cleanObject } from "./objectUtils.js";

export async function runOpenAIResponsesToolLoop({
  initialInput,
  requestResponse,
  executors = new Map(),
  extractImages = () => [],
  normalizeUsage = (usage) => usage || {},
  addUsage = defaultAddUsage,
  maxToolRounds = 3,
}) {
  let input = initialInput;
  let totalUsage = {};
  const generatedImages = [];
  const toolEvents = [];
  const maxRounds = executors.size ? maxToolRounds : 1;

  for (let round = 0; round < maxRounds; round += 1) {
    const payload = await requestResponse(input);
    totalUsage = addUsage(totalUsage, normalizeUsage(payload.usage));
    generatedImages.push(...extractImages(payload));

    const calls = extractResponsesFunctionCalls(payload).filter((call) => executors.has(call.name));
    if (!calls.length) {
      return {
        ...payload,
        usage: totalUsage,
        images: uniqueImages([...generatedImages, ...(payload.images || [])]),
        toolEvents,
      };
    }

    const outputs = [];
    for (const call of calls) {
      const result = await executors.get(call.name).execute(call, input);
      totalUsage = addUsage(totalUsage, normalizeUsage(result.usage));
      generatedImages.push(...(result.images || []));
      outputs.push(result.outputItem);
      toolEvents.push(formatToolEvent(call, result));
    }
    input = [...input, ...calls.map(responseFunctionCallInputItem), ...outputs];
  }

  throw new Error("Tool loop exceeded the maximum number of rounds.");
}

export function extractResponsesFunctionCalls(payload) {
  const output = [
    ...(payload?.output || []),
    ...(payload?.rawCompleted?.output || []),
    ...(payload?.events || []).map((event) => event?.item).filter(Boolean),
  ];
  const calls = new Map();
  for (const item of output) {
    if (item?.type !== "function_call" || !item.name || !item.call_id) continue;
    calls.set(item.call_id, {
      id: item.id,
      type: "function_call",
      name: item.name,
      call_id: item.call_id,
      arguments: item.arguments || "",
    });
  }
  return Array.from(calls.values());
}

export function responseFunctionCallInputItem(call) {
  return cleanObject({
    id: call.id,
    type: "function_call",
    name: call.name,
    call_id: call.call_id,
    arguments: call.arguments,
  });
}

export function uniqueImages(images = []) {
  const unique = new Map();
  for (const image of images) {
    if (!image?.dataUrl) continue;
    unique.set(image.dataUrl, image);
  }
  return Array.from(unique.values());
}

function formatToolEvent(call, result = {}) {
  return {
    status: "completed",
    name: call.name,
    callId: call.call_id,
    arguments: parseArguments(call.arguments),
    outputSummary: summarizeToolOutput(result),
  };
}

function parseArguments(value) {
  try {
    const parsed = JSON.parse(String(value || "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function summarizeToolOutput(result = {}) {
  const imageCount = Array.isArray(result.images) ? result.images.length : 0;
  if (imageCount) return `Returned ${imageCount} image${imageCount === 1 ? "" : "s"}`;
  if (result.outputItem?.output) return "Returned function output";
  return "Completed";
}

function defaultAddUsage(left = {}, right = {}) {
  return {
    prompt_tokens: (left.prompt_tokens || 0) + (right.prompt_tokens || 0),
    completion_tokens: (left.completion_tokens || 0) + (right.completion_tokens || 0),
    total_tokens: (left.total_tokens || 0) + (right.total_tokens || 0),
  };
}
