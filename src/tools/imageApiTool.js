import { normalizeProviderTools } from "../core.js";
import { isImageClientTool } from "../toolSpecs.js";

export function createImageApiToolExecutors(provider, operations, context = {}) {
  return new Map(
    normalizeProviderTools(provider.tools)
      .filter(isImageClientTool)
      .map((tool) => [tool.name || tool.serverType, createImageApiToolExecutor(provider, tool, operations, context)]),
  );
}

function createImageApiToolExecutor(provider, tool, operations, context) {
  return {
    tool,
    async execute(call, input) {
      const args = parseToolArguments(call.arguments);
      const config = tool.config || {};
      const common = {
        prompt: args.prompt,
        model: config.model || provider.model,
        quality: config.quality,
        size: config.size,
        background: config.background,
      };
      const response = tool.kind === "image-edit-api"
        ? await operations.editImage(provider, {
          ...common,
          images: sourceImagesForEdit(input, context, args),
        })
        : await operations.generateImage(provider, common);
      const images = response.images || [];
      return {
        images,
        usage: response.usage,
        outputItem: {
          type: "function_call_output",
          call_id: call.call_id,
          output: images.map((image) => ({
            type: "input_image",
            image_url: image.dataUrl,
            detail: "auto",
          })),
        },
      };
    },
  };
}

function parseToolArguments(value) {
  const args = JSON.parse(String(value || "{}"));
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Image tool arguments must be a JSON object.");
  }
  return args;
}

function boundedImageCount(value) {
  const count = Number(value);
  if (!Number.isFinite(count)) return 1;
  return Math.max(1, Math.min(5, Math.floor(count)));
}

function referencedImageIds(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((id) => String(id || "").trim())
    .filter(Boolean)
    .slice(0, 5);
}

function recentInputImages(input, count) {
  const images = [];
  for (const item of input || []) {
    for (const image of inputImagesFromItem(item)) {
      images.push(image);
    }
  }
  return images.slice(-count).reverse();
}

function sourceImagesForEdit(input, context = {}, args = {}) {
  const explicitImages = referencedImages(context.imageIndex, referencedImageIds(args.referenced_image_ids));
  if (explicitImages.length) return explicitImages;

  const count = boundedImageCount(args.num_last_images_to_include);
  const currentImages = recentInputImages(input, count);
  if (currentImages.length) return currentImages;

  const imageHistory = context.imageHistory || [];
  const recentHistoryImages = (Array.isArray(imageHistory) ? imageHistory : [])
    .filter((image) => image?.dataUrl)
    .slice(0, count);
  if (recentHistoryImages.length) return recentHistoryImages;

  throw new Error("Image edit requires at least one source image in the current turn or recent conversation.");
}

function referencedImages(imageIndex, ids) {
  if (!ids.length) return [];
  const index = imageIndex instanceof Map ? imageIndex : new Map(Object.entries(imageIndex || {}));
  const images = ids.map((id) => index.get(id));
  const missing = ids.filter((id, index) => !images[index]?.dataUrl);
  if (missing.length) {
    throw new Error(`Image edit source image not found: ${missing.join(", ")}`);
  }
  return images;
}

function inputImagesFromItem(item) {
  if (!item || typeof item !== "object") return [];
  if (Array.isArray(item.content)) {
    return item.content
      .filter((part) => part?.type === "input_image" && part.image_url)
      .map((part, index) => imageFromDataUrl(part.image_url, `input-image-${index + 1}.png`));
  }
  if (item.type === "function_call_output" && Array.isArray(item.output)) {
    return item.output
      .filter((part) => part?.type === "input_image" && part.image_url)
      .map((part, index) => imageFromDataUrl(part.image_url, `tool-image-${index + 1}.png`));
  }
  return [];
}

function imageFromDataUrl(dataUrl, name) {
  const type = String(dataUrl).match(/^data:([^;,]+)/)?.[1] || "image/png";
  return { id: `${name}-${dataUrl.slice(-16)}`, name, type, dataUrl };
}
