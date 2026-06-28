# LLM API Arena Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first usable browser-only LLM API Arena with provider setup, model smoke tests, capability probes, chat, lightweight benchmarks, result history, and polished static UI.

**Architecture:** Keep GitHub Pages deployment simple with static HTML/CSS and browser ES modules. Move protocol-independent behavior into a small tested core module; keep DOM wiring in `app.js`; keep visual system in `styles.css`.

**Tech Stack:** Native browser ES modules, Fetch API, localStorage, Indexed browser APIs, Node built-in test runner for pure logic.

---

### Task 1: Core Protocol and Validation

**Files:**
- Create: `src/core.js`
- Create: `test/core.test.js`
- Create: `package.json`

- [ ] Write failing tests for URL policy classification, header parsing, model/provider defaults, and result summarization.
- [ ] Run `npm test` and verify tests fail because `src/core.js` does not exist.
- [ ] Implement core helpers: provider factory, header parser, endpoint builder, browser policy classifier, error normalizer, result aggregation.
- [ ] Run `npm test` and verify the core tests pass.

### Task 2: Rich Static UI

**Files:**
- Modify: `index.html`
- Modify: `styles.css`
- Modify: `app.js`

- [ ] Replace the basic tab shell with a denser workbench: providers sidebar, setup health strip, tabs for Playground, Probes, Benchmarks, Results, and an activity rail.
- [ ] Add controls for protocol, base URL, API key, model, extra headers, import/export, test `hi`, fetch models, and manual model add.
- [ ] Add real visual feedback: health badges, toasts, loading states, disabled states, progress, latency and token metrics, empty states, and error panels.
- [ ] Use icon buttons where appropriate with inline accessible labels, while keeping the app dependency-free and static.

### Task 3: Runtime Features

**Files:**
- Modify: `app.js`
- Modify: `README.md`

- [ ] Wire OpenAI Chat Completions, OpenAI Responses, and Anthropic Messages request builders behind a protocol registry.
- [ ] Implement `hi` smoke test and best-effort model listing for supported protocols.
- [ ] Implement capability probes for text, JSON/structured output, streaming smoke, and configured multimodal/manual flags.
- [ ] Implement benchmark runner with stop control, progress, run records, aggregate summary, and JSON/CSV export.
- [ ] Update README with local run, deployment, browser CORS/mixed-content notes, and privacy guidance.

### Task 4: Verification

**Files:**
- All touched files.

- [ ] Run `npm test`.
- [ ] Start a static server on an available port.
- [ ] Use the browser to inspect desktop and mobile viewports.
- [ ] Confirm no text overlaps, core controls trigger real actions, and the UI can run without a backend.
