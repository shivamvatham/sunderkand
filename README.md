# Sunderkand Saathi

A static Sunderkand reader with multilingual Whisper speech recognition through Transformers.js, a floating live transcript, and pronunciation-tolerant line highlighting. Version 2.0.1. No API key, paid speech API, Python backend, npm installation, or build step is needed.

## Run

Run `npm start` (or `python3 -m http.server 5173 --bind 127.0.0.1`), then open http://localhost:5173 in a current Chrome or Edge browser.

1. Leave **Recognition engine** set to **Whisper · On this device**.
2. Choose **Small**, **Base**, or **Tiny**. Small uses more memory and processing; Base and Tiny reduce download and processing requirements, with potential accuracy loss. All three are multilingual.
3. Click **Start listening** and allow microphone access. Wait for model loading to finish. The first download can be hundreds of MB and may take several minutes.
4. Begin reciting anywhere. The floating field shows actual recognized words. Highlighting follows accepted matches in the known text. Initial recognition needs at least four seconds of audio and additional processing time.
5. Click **Stop listening** to release the microphone, stop the worker, and cancel an in-progress download. The browser may cache completed model files, reducing downloads on later starts. The model still needs initialization after restarting.

Model processing runs in a module worker. CPU/WASM is the default for compatible startup. GPU/WebGPU is available through the Processor selector, with a CPU fallback if GPU setup fails. GPU failure may require downloading the CPU model variant as well. Slower devices should use Base or Tiny. A status message reports when inference is slower than incoming audio. Recent audio is bounded to 12 seconds rather than accumulating an ever-growing processing delay.

The engine/model/processor controls lock while recognition is active. Stop before switching. **Browser speech · Fallback** retains the previous Web Speech API implementation and its Hindi interim results and reconnection handling; it is selected explicitly, never silently.

## Privacy and network

Whisper downloads Transformers.js 3.8.1 from jsDelivr and model/runtime files from public model/CDN hosts. Whisper inference runs locally: this application does not upload microphone audio or save it to disk. External hosts still receive ordinary requests for library/model files. Initial loading requires internet access; subsequent offline use depends on what the browser has cached and is not guaranteed.

The Browser speech fallback may send audio to the browser vendor's service. Optional Google Fonts download with system-font fallback. Microphone capture and AudioWorklet require HTTPS or localhost. Hosting must allow the module worker and outbound model/CDN requests. The CPU runtime uses one WASM thread and does not require cross-origin isolation headers.

## Loading and input status

The same microphone stream used by Whisper starts before model loading and drives a live input meter under the controls. Capture time and input level are separate from model progress. Audio captured while the model loads is discarded; start reciting after **Whisper ready · Listening**.

The floating status distinguishes microphone permission, capture startup, model download, listening, quiet input, paused audio, and transcription. Quiet input is no longer incorrectly labelled “Preparing.” A **Resume microphone** button appears when capture is paused or no frames arrive. Model initialization stops with an explicit error after three minutes instead of staying on a preparation message indefinitely.

## Accuracy and recordings

Whisper is a different recognition engine, not an accuracy guarantee. Fast Awadhi chanting, Sanskrit invocation, several voices, instrumental music, room echo, and audio played from another phone all need real recording tests. The chosen recognition language is Hindi and the task is transcription. The app checks normalized approximate phrases against the known text instead of expecting perfect transcription.

Try your own voice first, then a clear recording at moderate volume near the microphone. Check the floating transcript: if it is empty, no text has been returned; if it is incorrect, inspect the audio/model choice. A weak text match holds the current highlight. A displayed match strength is text similarity, not a calibrated recognition probability.

## Features

- Complete 712-line traditional text, including introductory verses, invocation, and 60 numbered doha/soratha sections.
- Search the whole text to locate a starting line, with nearby tracking, repeat/skip handling, conservative distant recovery, and manual selection.
- Bounded overlapping audio windows, silence gating, serialized model inference, microphone cleanup, loading cancellation, and stale-result suppression.
- Auto-jump toggle, section navigation, search, text size controls, dark theme, and browser-local saved position.
- UTF-8 text import to follow an exact edition, plus typed matching tests.
- Compact floating transcript, mobile microphone controls, responsive layout, keyboard access, and reduced-motion support.

## Verify

`npm test` runs 31 tests covering the line matcher, application speech routing, browser fallback, Whisper errors, audio resampling, buffer limits/overlap, cancellation during microphone permission and model download, and resource cleanup. Audio/model dependencies are simulated in unit tests; they do not measure chanting accuracy.

`npm run check` checks the application, worker, worklet, matcher, audio helpers, and text data for syntax errors. Node 22+ is recommended for the test runner.

Browser smoke checks with an installed Chromium-based browser verified model download and CPU inference for Tiny and Base, and fake microphone capture through AudioWorklet. A follow-up 2.0.1 check verified capture-time updates and returned Tiny inference text through the updated capture-before-load flow. Both smaller models returned non-Devanagari text on the Hindi evaluation clip despite Hindi conditioning; the UI now explains that case rather than implying a successful text match. Small downloaded and initialized on CPU, but the browser session ended before its Hindi inference result was collected, so its accuracy remains unverified. Mobile layout was checked at 390 px without horizontal overflow. WebGPU acceleration, real microphone hardware, and the user's YouTube chanting still need device-specific validation. The Hindi clip was used only for evaluation and is not included in this project.

## Files

- `index.html`, `styles.css`: reader, engine/model controls, transcript, and layout.
- `app.js`: UI, engine routing, speech matching, persistence, and controls.
- `whisper-recognizer.js`: microphone, AudioContext, worker ownership, cancellation, and cleanup.
- `whisper-worker.js`: model loading, GPU/CPU selection, inference, and audio windows.
- `pcm-worklet.js`: microphone PCM capture off the UI thread.
- `audio-utils.js`: resampling, signal level, and bounded audio windows.
- `matcher.js`: Hindi/Awadhi normalization and line tracking.
- `text-data.js`: public-domain verses by Goswami Tulsidas.
- `matcher.test.js`, `app.test.js`, `audio.test.js`: automated verification.

## Sources

- Transformers.js: https://huggingface.co/docs/transformers.js/en/index
- Multilingual model: https://huggingface.co/onnx-community/whisper-small
- Traditional text transcription: https://www.shriramayanmandir.org/sundarkand/ — only the original verses, not modern explanations, are included. Editions/spellings vary; import your preferred text when needed.

For public hosting, serve the project files over HTTPS. No deployment has been performed.
