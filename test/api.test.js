import test from "node:test";
import assert from "node:assert/strict";

import {
  buildToolOptionsForProtocol,
  callProvider,
  editImage,
  extractGeneratedImages,
  formatMessagesForProtocol,
  generateHostedImage,
  generateImage,
  normalizeResponseMetrics,
} from "../src/api.js";
import { BUILT_IN_TOOL_TEMPLATES, createToolFromTemplate } from "../src/tools.js";

const image = {
  name: "diagram.png",
  type: "image/png",
  dataUrl: "data:image/png;base64,QUJD",
};

test("formats image messages for OpenAI Chat Completions", () => {
  assert.deepEqual(
    formatMessagesForProtocol("openai-chat-completions", [{ role: "user", content: "Describe it", images: [image] }]),
    [
      {
        role: "user",
        content: [
          { type: "text", text: "Describe it" },
          { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } },
        ],
      },
    ],
  );
});

test("formats image messages for OpenAI Responses", () => {
  assert.deepEqual(
    formatMessagesForProtocol("openai-responses", [{ role: "user", content: "Describe it", images: [image] }]),
    [
      {
        role: "user",
        content: [
          { type: "input_text", text: "Describe it" },
          { type: "input_image", image_url: "data:image/png;base64,QUJD" },
        ],
      },
    ],
  );
});

test("formats assistant history for OpenAI Responses with output_text", () => {
  assert.deepEqual(
    formatMessagesForProtocol("openai-responses", [{ role: "assistant", content: "Previous answer" }]),
    [
      {
        role: "assistant",
        content: [{ type: "output_text", text: "Previous answer" }],
      },
    ],
  );
});

test("formats image messages for Anthropic Messages", () => {
  assert.deepEqual(
    formatMessagesForProtocol("anthropic-messages", [{ role: "user", content: "Describe it", images: [image] }]),
    [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: "image/png",
              data: "QUJD",
            },
          },
          { type: "text", text: "Describe it" },
        ],
      },
    ],
  );
});

test("extracts generated image outputs from Responses payloads", () => {
  assert.deepEqual(
    extractGeneratedImages({
      output: [{ type: "image_generation_call", result: "QUJD" }],
    }),
    [
      {
        id: "generated-0",
        name: "generated-image-1.png",
        type: "image/png",
        dataUrl: "data:image/png;base64,QUJD",
      },
    ],
  );
});

test("extracts generated image outputs from streamed Responses item events", () => {
  assert.deepEqual(
    extractGeneratedImages({
      events: [
        {
          type: "response.output_item.added",
          item: { id: "ig_123", type: "image_generation_call", status: "in_progress" },
        },
        {
          type: "response.image_generation_call.partial_image",
          item_id: "ig_123",
          partial_image_b64: "PARTIAL",
        },
        {
          type: "response.output_item.done",
          item: {
            id: "ig_123",
            type: "image_generation_call",
            status: "completed",
            result: "FINAL",
          },
        },
      ],
    }),
    [
      {
        id: "ig_123",
        name: "generated-image-1.png",
        type: "image/png",
        dataUrl: "data:image/png;base64,FINAL",
      },
    ],
  );
});

test("normalizes response metrics from usage and timing", () => {
  assert.deepEqual(
    normalizeResponseMetrics({
      usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
      latencyMs: 900,
      ttftMs: 180,
    }),
    {
      latencyMs: 900,
      ttftMs: 180,
      tpotMs: 90,
      inputTokens: 12,
      outputTokens: 8,
      totalTokens: 20,
    },
  );
});

test("formats local and server tools for OpenAI Chat Completions compatible APIs", () => {
  assert.deepEqual(
    buildToolOptionsForProtocol("openai-chat-completions", [
      {
        enabled: true,
        mode: "local",
        name: "lookup_order",
        description: "Look up an order",
        parameters: { type: "object", properties: { id: { type: "string" } } },
      },
      {
        enabled: true,
        mode: "server",
        serverType: "web_search_preview",
        config: { search_context_size: "low" },
      },
    ]),
    {
      tools: [
        {
          type: "function",
          function: {
            name: "lookup_order",
            description: "Look up an order",
            parameters: { type: "object", properties: { id: { type: "string" } } },
          },
        },
        { type: "web_search_preview", search_context_size: "low" },
      ],
    },
  );
});

test("formats tools for OpenAI Responses", () => {
  assert.deepEqual(
    buildToolOptionsForProtocol("openai-responses", [
      {
        enabled: true,
        mode: "local",
        name: "lookup_order",
        description: "Look up an order",
        parameters: { type: "object", properties: { id: { type: "string" } } },
      },
      {
        enabled: true,
        mode: "server",
        serverType: "web_search_preview",
      },
    ]),
    {
      tools: [
        {
          type: "function",
          name: "lookup_order",
          description: "Look up an order",
          parameters: { type: "object", properties: { id: { type: "string" } } },
        },
        { type: "web_search_preview" },
      ],
    },
  );
});

test("formats Codex hosted image generation tool for OpenAI Responses", () => {
  const tool = createToolFromTemplate("openai-responses-image-generation");

  assert.equal(tool.mode, "server");
  assert.deepEqual(buildToolOptionsForProtocol("openai-responses", [tool]), {
    tools: [{ type: "image_generation", output_format: "png" }],
  });
});

test("standalone Images API templates are local client tools", () => {
  const generationTool = createToolFromTemplate("openai-images-api-generation");
  const editTool = createToolFromTemplate("openai-images-api-edit");

  assert.equal(generationTool.mode, "local");
  assert.equal(editTool.mode, "local");
  assert.equal(generationTool.serverType, "");
  assert.equal(editTool.serverType, "");
});

test("formats standalone Images API actions as Responses client tools", () => {
  assert.deepEqual(
    buildToolOptionsForProtocol("openai-responses", [
      createToolFromTemplate("openai-responses-image-generation"),
      createToolFromTemplate("openai-images-api-generation"),
      createToolFromTemplate("openai-images-api-edit"),
    ]),
    {
      tools: [
        { type: "image_generation", output_format: "png" },
        {
          type: "function",
          name: "images_api_generation",
          description: "Standalone Images API request using /images/generations with the selected provider and image model.",
          parameters: {
            type: "object",
            properties: {
              prompt: { type: "string" },
            },
            required: ["prompt"],
            additionalProperties: false,
          },
        },
        {
          type: "function",
          name: "images_api_edit",
          description: "Standalone Images API edit request using /images/edits. Source images can be explicit referenced_image_ids, current attachments, or recent conversation images.",
          parameters: {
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
          },
        },
      ],
    },
  );
});

test("executes Responses Images API client tool calls and returns final answer", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let responsesSeen = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/responses")) {
      responsesSeen += 1;
    }
    if (url.endsWith("/responses") && responsesSeen === 1) {
      return new Response(
        JSON.stringify({
          output: [
            {
              id: "fc_1",
              type: "function_call",
              name: "images_api_generation",
              call_id: "call_1",
              arguments: JSON.stringify({ prompt: "a cute puppy" }),
            },
          ],
          usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.endsWith("/images/generations")) {
      return new Response(
        JSON.stringify({
          data: [{ b64_json: "UFVQUFk=" }],
          usage: { input_tokens: 11, output_tokens: 17, total_tokens: 28 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        output_text: "已生成图片。",
        usage: { input_tokens: 8, output_tokens: 4, total_tokens: 12 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const result = await callProvider(
      {
        name: "Codex proxy",
        protocol: "openai-responses",
        baseUrl: "http://localhost:8765/v1",
        apiKey: "test-key",
        headers: "{}",
        model: "gpt-5.5",
        tools: [
          createToolFromTemplate("openai-responses-image-generation"),
          createToolFromTemplate("openai-images-api-generation"),
        ],
      },
      [{ role: "user", content: "给我生成一个可爱小狗图片" }],
    );

    assert.equal(calls.length, 3);
    assert.deepEqual(JSON.parse(calls[0].options.body).tools, [
      { type: "image_generation", output_format: "png" },
      {
        type: "function",
        name: "images_api_generation",
        description: "Standalone Images API request using /images/generations with the selected provider and image model.",
        parameters: {
          type: "object",
          properties: { prompt: { type: "string" } },
          required: ["prompt"],
          additionalProperties: false,
        },
      },
    ]);
    assert.equal(calls[1].url, "http://localhost:8765/v1/images/generations");
    assert.deepEqual(JSON.parse(calls[1].options.body), {
      model: "gpt-image-2",
      prompt: "a cute puppy",
      background: "auto",
      quality: "auto",
      size: "auto",
    });
    assert.deepEqual(JSON.parse(calls[2].options.body).input.slice(-2), [
      {
        id: "fc_1",
        type: "function_call",
        name: "images_api_generation",
        call_id: "call_1",
        arguments: JSON.stringify({ prompt: "a cute puppy" }),
      },
      {
        type: "function_call_output",
        call_id: "call_1",
        output: [{ type: "input_image", image_url: "data:image/png;base64,UFVQUFk=", detail: "auto" }],
      },
    ]);
    assert.equal(result.text, "已生成图片。");
    assert.equal(result.images[0].dataUrl, "data:image/png;base64,UFVQUFk=");
    assert.deepEqual(result.usage, { prompt_tokens: 24, completion_tokens: 23, total_tokens: 47 });
    assert.deepEqual(result.toolEvents, [
      {
        status: "completed",
        name: "images_api_generation",
        callId: "call_1",
        arguments: { prompt: "a cute puppy" },
        outputSummary: "Returned 1 image",
      },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("executes Responses Images API edit tool calls with recent conversation images", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let responsesSeen = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/responses")) responsesSeen += 1;
    if (url.endsWith("/responses") && responsesSeen === 1) {
      return new Response(
        JSON.stringify({
          output: [
            {
              id: "fc_edit",
              type: "function_call",
              name: "images_api_edit",
              call_id: "call_edit",
              arguments: JSON.stringify({ prompt: "make it watercolor", num_last_images_to_include: 1 }),
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.endsWith("/images/edits")) {
      return new Response(
        JSON.stringify({
          data: [{ b64_json: "RURJVA==" }],
          usage: { input_tokens: 13, output_tokens: 21, total_tokens: 34 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        output_text: "已编辑图片。",
        usage: { input_tokens: 3, output_tokens: 4, total_tokens: 7 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const result = await callProvider(
      {
        name: "Codex proxy",
        protocol: "openai-responses",
        baseUrl: "http://localhost:8765/v1",
        apiKey: "test-key",
        headers: "{}",
        model: "gpt-5.5",
        tools: [createToolFromTemplate("openai-images-api-edit")],
      },
      [{ role: "user", content: "把这张图变成水彩", images: [image] }],
    );

    assert.equal(calls[1].url, "http://localhost:8765/v1/images/edits");
    assert.deepEqual(JSON.parse(calls[1].options.body), {
      images: [{ image_url: "data:image/png;base64,QUJD" }],
      model: "gpt-image-2",
      prompt: "make it watercolor",
      background: "auto",
      quality: "auto",
      size: "auto",
    });
    assert.deepEqual(JSON.parse(calls[2].options.body).input.at(-1), {
      type: "function_call_output",
      call_id: "call_edit",
      output: [{ type: "input_image", image_url: "data:image/png;base64,RURJVA==", detail: "auto" }],
    });
    assert.equal(result.text, "已编辑图片。");
    assert.equal(result.images[0].dataUrl, "data:image/png;base64,RURJVA==");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("falls back to image history when Images API edit has no current attachments", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let responsesSeen = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/responses")) responsesSeen += 1;
    if (url.endsWith("/responses") && responsesSeen === 1) {
      return new Response(
        JSON.stringify({
          output: [
            {
              id: "fc_edit_history",
              type: "function_call",
              name: "images_api_edit",
              call_id: "call_edit_history",
              arguments: JSON.stringify({ prompt: "add two kids" }),
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.endsWith("/images/edits")) {
      return new Response(
        JSON.stringify({ data: [{ b64_json: "S0lEUw==" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ output_text: "已编辑图片。" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const result = await callProvider(
      {
        name: "Codex proxy",
        protocol: "openai-responses",
        baseUrl: "http://localhost:8765/v1",
        apiKey: "test-key",
        headers: "{}",
        model: "gpt-5.5",
        tools: [createToolFromTemplate("openai-images-api-edit")],
      },
      [{ role: "user", content: "再添加两个小孩儿", images: [] }],
      {
        imageHistory: [
          { name: "previous.png", type: "image/png", dataUrl: "data:image/png;base64,UFJFVg==" },
        ],
      },
    );

    assert.equal(calls[1].url, "http://localhost:8765/v1/images/edits");
    assert.deepEqual(JSON.parse(calls[1].options.body).images, [
      { image_url: "data:image/png;base64,UFJFVg==" },
    ]);
    assert.equal(result.images[0].dataUrl, "data:image/png;base64,S0lEUw==");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Images API edit prefers explicit referenced image ids over recent history", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let responsesSeen = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/responses")) responsesSeen += 1;
    if (url.endsWith("/responses") && responsesSeen === 1) {
      return new Response(
        JSON.stringify({
          output: [
            {
              id: "fc_edit_ref",
              type: "function_call",
              name: "images_api_edit",
              call_id: "call_edit_ref",
              arguments: JSON.stringify({
                prompt: "add two kids",
                referenced_image_ids: ["artifact-target"],
              }),
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.endsWith("/images/edits")) {
      return new Response(JSON.stringify({ data: [{ b64_json: "UkVG" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ output_text: "done" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    await callProvider(
      {
        name: "Codex proxy",
        protocol: "openai-responses",
        baseUrl: "http://localhost:8765/v1",
        apiKey: "test-key",
        headers: "{}",
        model: "gpt-5.5",
        tools: [createToolFromTemplate("openai-images-api-edit")],
      },
      [{ role: "user", content: "再添加两个小孩儿" }],
      {
        imageHistory: [
          { id: "recent", dataUrl: "data:image/png;base64,UkVDRU5U" },
        ],
        imageIndex: new Map([
          ["artifact-target", { id: "target", artifactId: "artifact-target", dataUrl: "data:image/png;base64,VEFSR0VU" }],
        ]),
      },
    );

    assert.deepEqual(JSON.parse(calls[1].options.body).images, [
      { image_url: "data:image/png;base64,VEFSR0VU" },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Images API edit can include multiple recent history images", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let responsesSeen = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/responses")) responsesSeen += 1;
    if (url.endsWith("/responses") && responsesSeen === 1) {
      return new Response(
        JSON.stringify({
          output: [
            {
              id: "fc_edit_multi",
              type: "function_call",
              name: "images_api_edit",
              call_id: "call_edit_multi",
              arguments: JSON.stringify({ prompt: "combine these references", num_last_images_to_include: 2 }),
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.endsWith("/images/edits")) {
      return new Response(JSON.stringify({ data: [{ b64_json: "T1VU" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ output_text: "done" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    await callProvider(
      {
        name: "Codex proxy",
        protocol: "openai-responses",
        baseUrl: "http://localhost:8765/v1",
        apiKey: "test-key",
        headers: "{}",
        model: "gpt-5.5",
        tools: [createToolFromTemplate("openai-images-api-edit")],
      },
      [{ role: "user", content: "把这几张融合一下" }],
      {
        imageHistory: [
          { name: "newest.png", type: "image/png", dataUrl: "data:image/png;base64,TkVX" },
          { name: "older.png", type: "image/png", dataUrl: "data:image/png;base64,T0xE" },
        ],
      },
    );

    assert.deepEqual(JSON.parse(calls[1].options.body).images, [
      { image_url: "data:image/png;base64,TkVX" },
      { image_url: "data:image/png;base64,T0xE" },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provides Codex image tool templates", () => {
  assert.deepEqual(
    BUILT_IN_TOOL_TEMPLATES.map((tool) => tool.id),
    ["openai-responses-image-generation", "openai-images-api-generation", "openai-images-api-edit"],
  );

  assert.equal(createToolFromTemplate("openai-images-api-generation").kind, "image-api");
  assert.equal(createToolFromTemplate("openai-images-api-edit").kind, "image-edit-api");
});

test("calls Images API generation endpoint and returns generated images", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(
      JSON.stringify({
        created: 1778832973,
        data: [{ b64_json: "QUJD" }],
        usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const result = await generateImage(
      {
        name: "OpenAI",
        protocol: "openai-responses",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "test-key",
        headers: "{}",
        model: "gpt-image-1.5",
      },
      { prompt: "a compact dashboard UI", size: "1024x1024", quality: "medium" },
    );

    assert.equal(calls[0].url, "https://api.openai.com/v1/images/generations");
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      model: "gpt-image-1.5",
      prompt: "a compact dashboard UI",
      quality: "medium",
      size: "1024x1024",
    });
    assert.deepEqual(result.images, [
      {
        id: "image-api-0",
        name: "image-api-1.png",
        type: "image/png",
        dataUrl: "data:image/png;base64,QUJD",
      },
    ]);
    assert.deepEqual(result.usage, { input_tokens: 10, output_tokens: 20, total_tokens: 30 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("calls Images API edit endpoint with source images and returns generated images", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(
      JSON.stringify({
        created: 1778832974,
        data: [{ b64_json: "RURJVA==" }],
        usage: { input_tokens: 13, output_tokens: 21, total_tokens: 34 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const result = await editImage(
      {
        name: "OpenAI",
        protocol: "openai-responses",
        baseUrl: "https://api.openai.com/v1/responses",
        apiKey: "test-key",
        headers: "{}",
        model: "gpt-image-2",
      },
      {
        prompt: "make it watercolor",
        images: [{ dataUrl: "data:image/png;base64,QUJD" }],
        model: "gpt-image-2",
        size: "auto",
        quality: "auto",
        background: "auto",
      },
    );

    assert.equal(calls[0].url, "https://api.openai.com/v1/images/edits");
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      images: [{ image_url: "data:image/png;base64,QUJD" }],
      model: "gpt-image-2",
      prompt: "make it watercolor",
      background: "auto",
      quality: "auto",
      size: "auto",
    });
    assert.equal(result.images[0].dataUrl, "data:image/png;base64,RURJVA==");
    assert.deepEqual(result.usage, { input_tokens: 13, output_tokens: 21, total_tokens: 34 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("calls hosted Responses image_generation tool and requires image output", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(
      JSON.stringify({
        output: [{ type: "image_generation_call", result: "REDACTED" }],
        usage: { input_tokens: 11, output_tokens: 22, total_tokens: 33 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    const result = await generateHostedImage(
      {
        name: "OpenAI",
        protocol: "openai-responses",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "test-key",
        headers: "{}",
        model: "gpt-5.5",
        tools: [createToolFromTemplate("openai-responses-image-generation")],
      },
      "a cute puppy",
    );

    assert.equal(calls[0].url, "https://api.openai.com/v1/responses");
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      model: "gpt-5.5",
      input: [{ role: "user", content: [{ type: "input_text", text: "Generate an image: a cute puppy" }] }],
      tools: [{ type: "image_generation", output_format: "png" }],
    });
    assert.equal(result.images[0].dataUrl, "data:image/png;base64,REDACTED");
    assert.deepEqual(result.usage, { prompt_tokens: 11, completion_tokens: 22, total_tokens: 33 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("hosted image generation rejects text-only Responses output", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ output_text: "I generated an image." }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  try {
    await assert.rejects(
      () =>
        generateHostedImage(
          {
            name: "OpenAI",
            protocol: "openai-responses",
            baseUrl: "https://api.openai.com/v1",
            apiKey: "test-key",
            headers: "{}",
            model: "gpt-5.5",
            tools: [createToolFromTemplate("openai-responses-image-generation")],
          },
          "a cute puppy",
        ),
      /did not return an image_generation_call result/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("formats tools for Anthropic Messages", () => {
  assert.deepEqual(
    buildToolOptionsForProtocol("anthropic-messages", [
      {
        enabled: true,
        mode: "local",
        name: "lookup_order",
        description: "Look up an order",
        parameters: { type: "object", properties: { id: { type: "string" } } },
      },
      {
        enabled: true,
        mode: "server",
        name: "web_search",
        serverType: "web_search_20250305",
      },
    ]),
    {
      tools: [
        {
          name: "lookup_order",
          description: "Look up an order",
          input_schema: { type: "object", properties: { id: { type: "string" } } },
        },
        { type: "web_search_20250305", name: "web_search" },
      ],
    },
  );
});
