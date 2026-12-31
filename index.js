import { microphone, transcribe } from "./audio.js";

const consume = { consume: true };
const status = "codex-dictation";

export function attach(ctx, record = microphone, convert = transcribe) {
  const { ui } = ctx;
  let job, release, limit, pending, first, buffered = 0, paste = false;
  const clearTimers = () => {
    clearTimeout(release);
    clearTimeout(limit);
  };

  let draining = false;
  function drainRepeats() {
    draining = true;
    clearTimeout(release);
    release = setTimeout(() => { draining = false; }, 200);
  }

  function cancel() {
    clearTimers();
    if (job?.recording) drainRepeats();
    job?.controller.abort();
    job?.recorder?.cancel();
    job = undefined;
    ui.setStatus(status, undefined);
  }

  function stop() {
    if (!job?.recording) return;
    clearTimers();
    job.recording = false;
    ui.setStatus(status, "Transcribing… · Esc to cancel");
    job.recorder.stop();
  }

  async function start() {
    const current = job = { recording: true, controller: new AbortController() };
    try {
      current.recorder = record();
      ui.setStatus(status, "● Recording · Release Space to transcribe · Esc to cancel");
      limit = setTimeout(stop, 120000);
      const audio = await current.recorder.done;
      if (job !== current) return;
      if (current.recording) drainRepeats();
      current.recording = false;
      current.recorder = undefined;
      ui.setStatus(status, "Transcribing… · Esc to cancel");
      const text = await convert(ctx.modelRegistry, audio, current.controller.signal);
      if (job !== current) return;
      if (text) ui.pasteToEditor(text);
      else ui.notify("No speech detected.", "info");
    } catch (error) {
      if (job === current) ui.notify(error.message, "error");
    } finally {
      if (job === current) cancel();
    }
  }

  function flush() {
    clearTimeout(pending);
    if (buffered) ui.pasteToEditor(" ".repeat(buffered));
    buffered = 0;
    first = undefined;
  }

  const unsubscribe = ui.onTerminalInput(data => {
    if (paste || data.includes("\x1b[200~")) {
      paste = !data.includes("\x1b[201~");
      flush();
      return;
    }
    const key = data.match(/^\x1b\[32(?:;1(?::([123]))?)?u$/);
    const space = data === " " || key;
    if (key?.[1] === "3") {
      draining = false;
      flush();
      stop();
      return consume;
    }
    if (draining && space) {
      drainRepeats();
      return consume;
    }
    if (job && (data === "\x1b" || data === "\x1b[27u")) {
      cancel();
      return consume;
    }
    if (job?.recording && space) {
      clearTimeout(release);
      release = setTimeout(stop, 200);
      return consume;
    }
    if (!space || job) {
      flush();
      if (job?.recording && (data === "\r" || data === "\n" || data === "\x1b[13u")) return consume;
      return;
    }

    // Let a tap reach Pi immediately. Confirm an ordinary repeat stream
    // before removing that first space with a single editor backspace.
    const now = Date.now();
    const text = ui.getEditorText();
    if (!first || now - first.time > 1200 || text !== first.after) {
      flush();
      first = { time: now };
      const tap = first;
      queueMicrotask(() => {
        const after = ui.getEditorText();
        if (after.length === text.length + 1) tap.after = after;
      });
      return;
    }
    if (key?.[1] !== "2" && ++buffered < 3) {
      clearTimeout(pending);
      pending = setTimeout(flush, 115);
      return consume;
    }
    buffered = 0;
    flush();
    void start();
    if (job) release = setTimeout(stop, 200);
    return { data: "\x7f" };
  });
  return () => {
    unsubscribe();
    clearTimeout(pending);
    cancel();
    clearTimers();
  };
}

export default function dictation(pi) {
  let dispose;
  pi.on("session_start", (_, ctx) => {
    dispose?.();
    dispose = ctx.hasUI && ctx.mode === "tui" ? attach(ctx) : undefined;
  });
  pi.on("session_shutdown", () => {
    dispose?.();
    dispose = undefined;
  });
}
