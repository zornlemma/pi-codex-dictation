import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { attach } from "./index.js";
import { transcribe } from "./audio.js";

function setup() {
  let listener;
  const state = { text: "draft", recordings: 0, calls: 0 };
  const ui = {
    onTerminalInput(fn) { listener = fn; return () => { listener = null; }; },
    getEditorText: () => state.text,
    pasteToEditor(text) { state.text += text; },
    setStatus() {},
    notify(message) { state.error = message; },
  };
  state.dispose = attach({ ui }, () => {
    state.recordings++;
    const { promise, resolve } = Promise.withResolvers();
    return { done: promise, stop: () => resolve("audio"), cancel: () => resolve(null) };
  }, async () => { state.calls++; return "中文 English 日本語"; });
  state.key = async data => {
    const event = listener(data);
    if (event?.data === "\x7f") state.text = state.text.slice(0, -1);
    else if (!event?.consume) state.text += data;
    await tick();
  };
  return state;
}

test("tap, multiple spaces and bracketed paste", async () => {
  const s = setup();
  for (const key of [" ", "a", " ", " ", " ", "b", "\x1b[200~", ..."    ", "\x1b[201~"]) await s.key(key);
  assert.equal(s.text, "draft a   b\x1b[200~    \x1b[201~");
  assert.equal(s.recordings, 0);
  s.dispose();
});

test("repeat and release insert once", async () => {
  const s = setup();
  for (const key of [" ", "\x1b[32;1:2u", " ", "\x1b[32;1:3u"]) await s.key(key);
  assert.equal(s.text, "draft中文 English 日本語");
  assert.equal(s.calls, 1);
  s.dispose();
});

test("plain repeats stop on timeout", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const s = setup();
  for (const key of "      ") await s.key(key);
  assert.equal(s.recordings, 1);
  t.mock.timers.tick(201);
  await tick();
  assert.equal(s.calls, 1);
  s.dispose();
});

test("escape and shutdown discard audio", async () => {
  const s = setup();
  for (const key of "    \x1b    ") await s.key(key);
  assert.equal(s.recordings, 1);
  await s.key("\x1b[32;1:3u");
  for (const key of "    ") await s.key(key);
  s.dispose();
  await tick();
  assert.equal(s.recordings, 2);
  assert.equal(s.calls, 0);
  assert.equal(s.text, "draft");
});

test("Codex credentials and multipart request, no language hint", async () => {
  const claims = { "https://api.openai.com/auth": { chatgpt_account_id: "test" } };
  const jwt = "a." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".b";
  const registry = { getApiKeyForProvider(id) { assert.equal(id, "openai-codex"); return jwt; } };
  const result = await transcribe(registry, Buffer.from("audio"), new AbortController().signal, async (url, opts) => {
    assert.equal(url, "https://chatgpt.com/backend-api/transcribe");
    assert.equal(opts.headers.Authorization, "Bearer " + jwt);
    assert.equal(opts.headers["ChatGPT-Account-Id"], "test");
    assert.deepEqual([...opts.body.keys()], ["file"]);
    assert.equal(await opts.body.get("file").text(), "audio");
    return Response.json({ text: " hello 世界\r" });
  });
  assert.equal(result, "hello 世界");
});
