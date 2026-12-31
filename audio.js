import { spawn } from "node:child_process";

export function microphone() {
  const input = process.platform === "darwin" ? ["avfoundation", ":default"]
    : process.platform === "linux" ? ["pulse", "default"] : null;
  if (!input) throw new Error("Dictation is only available on macOS and Linux.");
  const child = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-f", input[0], "-i", input[1],
    "-t", "120", "-ac", "1", "-ar", "16000", "-c:a", "aac", "-b:a", "64k",
    "-movflags", "frag_keyframe+empty_moov+default_base_moof",
    "-frag_duration", "500000", "-f", "mp4", "pipe:1",
  ], { stdio: ["pipe", "pipe", "ignore"] });
  const chunks = [];
  child.stdout.on("data", chunk => chunks.push(chunk));
  child.stdin.on("error", () => {}); // Recorder may have already exited.
  let timer;
  const done = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("Could not start FFmpeg. Make sure ffmpeg is installed and on your PATH.")));
    child.once("close", code => {
      clearTimeout(timer);
      const audio = Buffer.concat(chunks);
      if (code !== 0 || !audio.includes("mdat")) {
        reject(new Error("Recording failed. Check your default microphone, microphone permissions, and FFmpeg input devices."));
      } else resolve(audio);
    });
  });
  return {
    done,
    stop() {
      child.stdin.end("q");
      timer = setTimeout(() => child.kill("SIGKILL"), 3000);
    },
    cancel() { child.kill("SIGKILL"); },
  };
}

export async function transcribe(registry, audio, signal, request = fetch) {
  const token = await registry.getApiKeyForProvider("openai-codex");
  let account;
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    account = payload["https://api.openai.com/auth"]?.chatgpt_account_id;
  } catch { /* Invalid or missing OAuth token */ }
  if (!account) throw new Error("Use /login in Pi to sign in to OpenAI Codex.");
  signal.throwIfAborted();
  const body = new FormData();
  body.append("file", new Blob([audio], { type: "audio/mp4" }), "dictation.m4a");
  const response = await request("https://chatgpt.com/backend-api/transcribe", {
    method: "POST", redirect: "error",
    headers: { Authorization: `Bearer ${token}`, "ChatGPT-Account-Id": account },
    body, signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  });
  if (!response.ok) throw new Error(`Transcription failed (HTTP ${response.status}).` +
    (response.status === 401 ? " Use /login to sign in again." : ""));
  const result = await response.json().catch(() => null);
  if (typeof result?.text !== "string") throw new Error("The transcription response did not contain a valid text field.");
  return result.text.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "").trim();
}
