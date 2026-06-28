export const BUILT_IN_TOOL_TEMPLATES = [
  {
    id: "openai-responses-image-generation",
    label: "OpenAI Responses image_generation",
    description: "Hosted Responses API image generation tool. The provider executes image generation inside the response request.",
    protocols: ["openai-responses"],
    tool: {
      kind: "server-tool",
      mode: "server",
      name: "image_generation",
      serverType: "image_generation",
      config: { output_format: "png" },
    },
  },
  {
    id: "openai-images-api-generation",
    label: "OpenAI Images API generation",
    description: "Standalone Images API request using /images/generations with the selected provider and image model.",
    protocols: ["openai-responses", "openai-chat-completions"],
    tool: {
      kind: "image-api",
      mode: "local",
      name: "images_api_generation",
      serverType: "",
      config: { model: "gpt-image-2", background: "auto", quality: "auto", size: "auto" },
    },
  },
  {
    id: "openai-images-api-edit",
    label: "OpenAI Images API edit",
    description: "Standalone Images API edit request using /images/edits. Source images can be explicit referenced_image_ids, current attachments, or recent conversation images.",
    protocols: ["openai-responses", "openai-chat-completions"],
    tool: {
      kind: "image-edit-api",
      mode: "local",
      name: "images_api_edit",
      serverType: "",
      config: { model: "gpt-image-2", background: "auto", quality: "auto", size: "auto" },
    },
  },
];

export function toolTemplateById(templateId) {
  return BUILT_IN_TOOL_TEMPLATES.find((item) => item.id === templateId);
}

export function createToolFromTemplate(templateId) {
  const template = toolTemplateById(templateId);
  if (!template) throw new Error(`Unknown tool template: ${templateId}`);

  return {
    id: `tool-${template.id}`,
    enabled: true,
    templateId: template.id,
    ...structuredClone(template.tool),
    description: template.description,
    parameters: {},
  };
}

export function toolTemplateOptionsForProtocol(protocol) {
  return BUILT_IN_TOOL_TEMPLATES.filter((template) => template.protocols.includes(protocol)).map((template) => ({
    value: template.id,
    label: template.label,
  }));
}
