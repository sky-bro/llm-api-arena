import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const api = readFileSync(new URL("../src/api.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const styles = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const toolRuntime = readFileSync(new URL("../src/toolRuntime.js", import.meta.url), "utf8");
const toolSpecs = readFileSync(new URL("../src/toolSpecs.js", import.meta.url), "utf8");
const imageApiTool = readFileSync(new URL("../src/tools/imageApiTool.js", import.meta.url), "utf8");
const viteConfig = readFileSync(new URL("../vite.config.js", import.meta.url), "utf8");

test("vite entrypoint mounts the React app", () => {
  assert.match(index, /<div id="root"><\/div>/);
  assert.match(index, /src="\/src\/main\.jsx"/);
});

test("vite uses the GitHub Pages project base path", () => {
  assert.match(viteConfig, /base:\s*"\/llm-api-arena\/"/);
});

test("model management is owned by the providers page, not the playground", () => {
  const playgroundBody = app.match(/function Playground\([\s\S]*?\n\}/)?.[0] || "";
  const providersBody = app.match(/function ProvidersPage\([\s\S]*?\n\}/)?.[0] || "";

  assert.doesNotMatch(playgroundBody, /Add model|Manual model id|Fetch models/);
  assert.match(providersBody, /Add model/);
  assert.match(providersBody, /Manual model id/);
  assert.match(providersBody, /Fetch models/);
});

test("tool management is owned by the providers page, not the playground", () => {
  const playgroundBody = app.match(/function Playground\([\s\S]*?\n\}/)?.[0] || "";
  const providersBody = app.match(/function ProvidersPage\([\s\S]*?\n\}/)?.[0] || "";

  assert.doesNotMatch(playgroundBody, /Add tool|Tool type|Server tool|Local function/);
  assert.match(providersBody, /Add custom tool/);
  assert.match(providersBody, /Tool type/);
  assert.match(providersBody, /Server tool/);
  assert.match(providersBody, /Local function/);
});

test("built-in tool templates are separated from custom tool creation", () => {
  assert.match(app, /Tool templates/);
  assert.match(app, /Template config JSON/);
  assert.match(app, /Custom tool/);
  assert.doesNotMatch(app, /<Divider label="Custom tool" labelPosition="left" \/>/);
  assert.match(styles, /\.tool-builder-grid/);
});

test("playground streaming uses normalized text deltas", () => {
  assert.match(app, /onText\(delta\)/);
  assert.match(api, /stream:\s*shouldStream\(options\)/);
  assert.match(api, /streamTextHandler\(options\)/);
});

test("playground accepts pasted images as attachments", () => {
  assert.match(app, /onPaste=\{props\.handlePaste\}/);
  assert.match(app, /event\.clipboardData\.items/);
  assert.match(app, /readAndStoreImageFiles\(imageFiles\)/);
});

test("playground supports keyboard submit with modifier enter", () => {
  assert.match(app, /handleChatKeyDown/);
  assert.match(app, /event\.key === "Enter"/);
  assert.match(app, /event\.ctrlKey \|\| event\.metaKey/);
});

test("playground scrolls chat to the latest message", () => {
  assert.match(app, /chatEndRef/);
  assert.match(app, /scrollIntoView/);
  assert.match(app, /shouldStickToBottomRef/);
  assert.match(app, /onScrollPositionChange/);
  assert.match(app, /isNearBottom/);
});

test("assistant messages render markdown with a mature renderer", () => {
  assert.match(app, /ReactMarkdown/);
  assert.match(app, /remarkGfm/);
  assert.match(app, /MarkdownMessage/);
});

test("chat messages expose one-click copy actions", () => {
  assert.match(app, /copyText/);
  assert.match(app, /copyMessage/);
  assert.match(app, /Copy message/);
});

test("markdown code blocks expose their own copy action", () => {
  assert.match(app, /MarkdownCode/);
  assert.match(app, /Copy code/);
});

test("user messages can be edited and rerun from that point", () => {
  assert.match(app, /editingMessageIndex/);
  assert.match(app, /saveEditedMessage/);
  assert.match(app, /rerunFromMessage/);
});

test("streaming text deltas are coalesced before rendering", () => {
  assert.match(app, /pendingStreamText/);
  assert.match(app, /scheduleStreamFlush/);
  assert.match(app, /requestAnimationFrame/);
  assert.doesNotMatch(app, /onText\(delta\)\s*\{[\s\S]*?assistantMessage\.content \+= delta;[\s\S]*?updateState/);
});

test("pending assistant messages show elapsed waiting time", () => {
  assert.match(app, /pendingStartedAt/);
  assert.match(app, /setInterval/);
  assert.match(app, /formatElapsedSeconds/);
});

test("image lightbox zoom uses natural image dimensions above 100 percent", () => {
  assert.match(app, /naturalWidth/);
  assert.match(app, /setLightboxNaturalWidth/);
  assert.match(app, /lightboxImageWidth/);
  assert.match(styles, /\.image-lightbox-stage\s*\{[\s\S]*width:\s*max-content;/);
  assert.match(styles, /\.image-lightbox-img\s*\{[\s\S]*max-width:\s*none;/);
});

test("tool calling architecture separates specs, runtime, and image executors", () => {
  assert.match(api, /runOpenAIResponsesToolLoop/);
  assert.match(api, /createImageApiToolExecutors/);
  assert.match(toolSpecs, /buildToolOptionsForProtocol/);
  assert.match(toolRuntime, /runOpenAIResponsesToolLoop/);
  assert.match(toolRuntime, /extractResponsesFunctionCalls/);
  assert.match(imageApiTool, /createImageApiToolExecutors/);
  assert.doesNotMatch(api, /function imageClientToolParameters/);
  assert.doesNotMatch(api, /function recentInputImages/);
});

test("assistant messages render visible tool activity", () => {
  assert.match(app, /ToolActivityTimeline/);
  assert.match(app, /message\.toolEvents/);
  assert.match(app, /Tool call/);
  assert.match(styles, /\.tool-activity/);
});

test("playground keeps non-chat controls compact", () => {
  assert.match(app, /playground-toolbar/);
  assert.match(app, /Image tools/);
  assert.match(app, /<Menu\.Dropdown p="sm">[\s\S]*Images API prompt/);
  assert.doesNotMatch(styles, /height:\s*calc\(100vh - 250px\)/);
  assert.match(styles, /\.playground-card\s*\{[\s\S]*grid-template-rows:\s*auto minmax\(0, 1fr\);/);
});

test("provider management uses settings-style sections", () => {
  assert.match(app, /provider-settings-grid/);
  assert.match(app, /<Tabs\.Tab value="overview"/);
  assert.match(app, /<Tabs\.Tab value="models"/);
  assert.match(app, /<Tabs\.Tab value="tools"/);
});

test("probe suite selects a model API and shows capability descriptions", () => {
  const probesBody = app.slice(app.indexOf("function ProbesPage"), app.indexOf("function BenchmarksPage"));

  assert.match(probesBody, /label="Model API"/);
  assert.match(probesBody, /label="Model"/);
  assert.match(probesBody, /probeProviderId/);
  assert.match(probesBody, /probeModel/);
  assert.match(app, /model:\s*probeModel/);
  assert.match(probesBody, /capability\.description/);
  assert.match(probesBody, /Run probes/);
});
