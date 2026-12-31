# pi-codex-dictation

Dictate into Pi’s interactive editor using your existing OpenAI Codex login. Pi inserts the transcript at the cursor and leaves it there for you to review and send.

## Setup

The extension targets Pi 1.12.0 and requires Node.js 22 or later and `ffmpeg` on your `PATH`.

- **macOS** — Allow your terminal to access the microphone. FFmpeg uses the default AVFoundation audio input.
- **Linux** — Use an FFmpeg build with `pulse` input support and PulseAudio or a compatible service.

Run `/login` in Pi to sign in to OpenAI Codex. To try the extension for one session, run this command from the repository root.

```sh
pi -e ./index.js
```

To install it permanently, run `pi install "$PWD"` from the repository root and restart Pi.

## Dictation

1. Hold **Space** in the editor. Wait for **● Recording** before speaking.
2. Release **Space** to transcribe. You can mix languages in one recording. The service detects the language automatically.
3. Review the inserted text and send it when ready.

Press **Esc** to cancel recording or transcription. Canceling cannot recall audio already sent to OpenAI. Each recording is limited to 120 seconds.

## How Space works

Tap **Space** to type a normal space. Enable key repeat in your operating system so Pi can detect a hold. Recording starts on a Space repeat event and stops on release.

Some terminals send only plain spaces. In these terminals, three more spaces within 1.2 seconds of the first trigger recording if the last two gaps are each under 115 ms. Recording stops about 200 ms after the repeats end. **Typing several spaces quickly can accidentally start recording.** Bracketed paste does not trigger recording.

## Audio and privacy

FFmpeg encodes mono AAC at 16 kHz. The extension buffers audio in memory and uses Pi’s `openai-codex` credentials to upload it directly to `https://chatgpt.com/backend-api/transcribe`. It sends no language hint. Mixed-language accuracy depends on the transcription service.

This internal ChatGPT endpoint is separate from model inference and may change. The request format follows [codex-transcribe](https://github.com/grimich/codex-transcribe).

## Tests

Run `npm test` offline. The tests require neither a microphone nor an OpenAI account.
