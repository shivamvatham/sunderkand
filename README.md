# Sunderkand Saathi

A free, static Sunderkand reader with browser microphone recognition and conservative line highlighting. Built in the current directory with vanilla HTML, CSS and JavaScript; no API keys, backend, build step, or package installation.

## Run

Run `npm start` (or `python3 -m http.server 5173 --bind 127.0.0.1`), then open http://localhost:5173 in Chrome. Click **Start listening** and allow microphone access. Begin reciting anywhere: every listening session searches the full text to discover the starting line. You can also tap a line to choose where to start. Stop listening with the same button.

Microphone recognition needs HTTPS or localhost and a supported browser. Browser recognition generally requires internet access and may send audio to the browser vendor. The site itself does not record, store, or upload audio. Recognition availability, quotas, and Hindi accuracy depend on the browser/provider; there is no paid speech API integrated here.

## Microphone troubleshooting

If LAST HEARD stays empty, no transcript has reached the matcher. Use **Check microphone · 10 seconds** to measure local input volume. This pauses speech recognition and does not record or upload audio. A detected level only confirms input sound, not recognition of words. Check the reported input device, then try speaking a plain Hindi sentence using Start listening. If direct speech works but recorded chanting does not, try clearer voice-focused playback at moderate volume with less music. This build cannot guarantee browser transcription of sung or recorded chanting.

## Features

- Complete 712-line traditional text, including introductory verses, invocation, and the 60 numbered doha/soratha sections.
- Hindi (`hi-IN`) continuous recognition, interim results, bounded retries, permission and connection error messages.
- Hindi/Awadhi normalization, fuzzy phrase matching, nearby position tracking, full-text recovery during interim and final speech, and confidence gating. Silence and unrelated speech keep the current line.
- Manual line selection, section navigation, auto-follow toggle, search, text sizing, dark theme, and locally saved progress.
- Typed speech test and UTF-8 text import for matching the exact edition being chanted. Imported text is local to your browser.
- Responsive layout, keyboard-accessible controls, reduced-motion support, and no required external runtime libraries. Optional Google Fonts fall back to system fonts.

## Verify

`npm test` runs fifteen tests for matching, pronunciation differences, unrelated audio, distant recovery, repeats/skips, distant forward/backward jumps, ambiguous phrases, and text completeness. `npm run check` checks JavaScript syntax. Tests use Node 22+ with test isolation disabled to accommodate restricted execution environments.

Live recognition and microphone permissions must be tested manually in a supported browser. Start at a selected line and try normal chanting, fast chanting, pauses, repeated lines, and nearby background conversation. Accuracy is not guaranteed for fast or unclear recitation. The displayed match strength is a text-similarity assessment, not a calibrated speech-recognition probability.

## Files

- `index.html`, `styles.css`: reader interface.
- `app.js`: recognition lifecycle, controls, persistence, imports.
- `matcher.js`: standalone pronunciation-tolerant line tracker.
- `text-data.js`: traditional verses, public-domain composition by Goswami Tulsidas.
- `matcher.test.js`: matching and completeness checks.

Traditional verse transcription sourced from https://www.shriramayanmandir.org/sundarkand/ . Only the original verses are included, not the modern explanations. Text editions and spelling vary; use the import control for your preferred version.

For public hosting, serve these files over HTTPS. No deployment has been performed.
