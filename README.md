# Sunderkand Saathi

Version 2.1.0. A free Sunderkand reader using the browser’s built-in Hindi speech recognition, a compact floating transcript, and pronunciation-tolerant line highlighting. No model downloads, API keys, package installation, backend, or build step.

## Run

Run `npm start` (or `python3 -m http.server 5173 --bind 127.0.0.1`) and open http://localhost:5173 in Chrome. Click **Start listening**, allow microphone access, and recite from any line. Click the same button to stop.

The floating field shows words actually returned by the browser, including partial results. The tracker searches the complete text for your starting position and follows nearby lines as you continue. You can tap a line to select your position manually.

Microphone recognition requires HTTPS or localhost and a supported browser. Browser speech may send audio to the browser vendor and generally needs internet access. This site does not save audio. Recognition availability and accuracy depend on the browser service.

## Features

- Complete 712-line traditional Sunderkand text, including introductory verses, invocation, and 60 numbered doha/soratha sections.
- Hindi (`hi-IN`) continuous browser recognition, interim results, automatic reconnection, and microphone/connection error messages.
- Hindi/Awadhi normalization, approximate phrase matching, full-text starting-position detection, distant forward/backward recovery, and repeat/skip handling.
- Auto-jump to the highlighted line, manual selection, section navigation, search, and locally saved reading position.
- Compact floating live transcript, mobile microphone controls, adjustable text size, dark theme, keyboard access, and reduced-motion support.
- UTF-8 text import for your exact edition and a typed matching test. Imported text stays in your browser.
- Optional Google Fonts with system-font fallbacks.

## Limitations

Fast chanting, several voices, music, room echo, and recordings played through another phone may not produce usable browser transcripts. If the floating field stays empty, the browser has not returned words and the matcher has nothing to follow. Test direct speech first. Accuracy on the user’s YouTube recording remains unverified.

Weak or ambiguous matches hold the current position until a clearer phrase confirms it. Text match strength is a similarity assessment, not a calibrated recognition probability.

## Verification

`npm test` runs 19 tests for speech controls, result-to-highlight routing, permission errors, unsupported browsers, pronunciation differences, unrelated speech, distant recovery, repeats/skips, starting anywhere, and text completeness. Application tests simulate browser speech events; they do not measure actual microphone recognition.

`npm run check` checks JavaScript syntax. Node 22+ is recommended for the test runner. Live microphone accuracy needs a supported-browser test on the user’s device.

## Files

- `index.html`, `styles.css`: reader, controls, floating transcript, and responsive layout.
- `app.js`: browser recognition, UI, navigation, persistence, and text imports.
- `matcher.js`: Hindi/Awadhi normalization and line tracking.
- `text-data.js`: public-domain verses by Goswami Tulsidas.
- `matcher.test.js`, `app.test.js`: automated verification.

Traditional transcription: https://www.shriramayanmandir.org/sundarkand/ . Only the traditional verses are included, not modern explanations. Editions/spellings vary; import your preferred text when needed.

For public hosting, serve the project files over HTTPS. No deployment has been performed.
