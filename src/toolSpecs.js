import { normalizeProviderTools } from "./core.js";
import { cleanObject } from "./objectUtils.js";

export function buildToolOptionsForProtocol(protocol, tools = []) {
  const enabledTools = normalizeProviderTools(tools).filter((tool) => isConversationTool(protocol, tool));
  if (!enabledTools.length) return {};

  if (protocol === "anthropic-messages") {
    return { tools: enabledTools.map(anthropicTool) };
  }

  if (protocol === "openai-responses") {
    return { tools: enabledTools.map(openaiResponsesTool) };
  }

  return { tools: enabledTools.map(openaiChatTool) };
}

export function isImageClientTool(tool) {
  return ["image-api", "image-edit-api"].includes(tool?.kind);
}

function isConversationTool(protocol, tool) {
  if (isImageClientTool(tool)) return protocol === "openai-responses";
  return true;
}

function openaiChatTool(tool) {
  if (tool.mode === "server") {
    return cleanObject({ type: tool.serverType, ...tool.config });
  }

  return cleanObject({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description || undefined,
      parameters: tool.parameters,
    },
  });
}

function openaiResponsesTool(tool) {
  if (isImageClientTool(tool)) return imageClientResponsesTool(tool);

  if (tool.mode === "server") {
    return cleanObject({ type: tool.serverType, ...tool.config });
  }

  return cleanObject({
    type: "function",
    name: tool.name,
    description: tool.description || undefined,
    parameters: tool.parameters,
  });
}

function imageClientResponsesTool(tool) {
  return cleanObject({
    type: "function",
    name: tool.name || tool.serverType,
    description: tool.description || undefined,
    parameters: imageClientToolParameters(tool),
  });
}

function imageClientToolParameters(tool) {
  if (tool.kind === "image-edit-api") {
    return {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Edit instruction for the image model." },
        referenced_image_ids: {
          type: "array",
          items: { type: "string" },
          maxItems: 5,
          description: "Explicit source image ids or artifact ids selected by the app. Use this instead of num_last_images_to_include when ids are available.",
        },
        num_last_images_to_include: {
          type: "integer",
          minimum: 1,
          maximum: 5,
          description: "Number of recent source images to include. Defaults to 1. Use more when the user asks to edit or combine multiple images.",
        },
      },
      required: ["prompt"],
      additionalProperties: false,
    };
  }

  return {
    type: "object",
    properties: {
      prompt: { type: "string" },
    },
    required: ["prompt"],
    additionalProperties: false,
  };
}

function anthropicTool(tool) {
  if (tool.mode === "server") {
    return cleanObject({
      type: tool.serverType,
      name: tool.name || undefined,
      ...tool.config,
    });
  }

  return cleanObject({
    name: tool.name,
    description: tool.description || undefined,
    input_schema: tool.parameters,
  });
}
