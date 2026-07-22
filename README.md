# Marginalia

A reusable, single-file annotated-reading template for any classroom text — built for teachers to fork and adapt without writing any code.

Paste in a story, poem, article, or chapter. Set up (or keep the defaults for) a handful of literary lenses. Students read section by section, tag passages against those lenses, write or record a reflection, and export a formatted report you can grade. Everything runs in the browser and saves to `localStorage` — nothing is uploaded anywhere, except the optional live-transcription feature, which uses the student's own browser speech service.

This project is a generic template inspired by [*As I Lay Dying: An Immersive Reading Experience*](https://github.com/mwatkins03-netizen/As-I-Lay-Dying-Immersive-Reader-Fable-5) and its parent, the [Reading Friction Tracker](https://github.com/mwatkins03-netizen/Reading-Friction-Tracker) — reworked so any teacher can drop in their own text instead of one hard-coded novel.

## Quick start (no coding required)

1. Open `index.html` in a browser (double-click it, or host it — see below).
2. Fill in the title/author, paste your text, and (optionally) edit the eight default lenses.
3. To split the text into sections (chapters, scenes, poems), put a line containing only `---` between each one. Leave a blank line between paragraphs.
4. If you don't add any `---` markers, the tool auto-splits the text every few paragraphs — you control how many with the number field.
5. Click **Start reading**. That's it — the tool is now configured for your text.

Click **Load a short sample text** on the setup screen if you want to try the tool end-to-end before using your own material.

## Hosting on GitHub Pages

1. Create a new GitHub repository and upload `index.html`, `app.js`, and this `README.md`.
2. In the repo, go to **Settings → Pages**, set the source to the `main` branch, root folder.
3. GitHub will publish it at `https://<your-username>.github.io/<repo-name>/`.
4. Share that link with your class. Each student's browser stores its own copy of the text, lenses, and journal — there's no shared server or account system, so every student needs to visit the link and paste in the text themselves, or you can pre-fill it and have them just open the link (see "Sharing a pre-loaded reading" below).

## Sharing a pre-loaded reading (so students don't have to paste text)

The simplest classroom workflow: after you've set up a text and lenses in your own browser, this is currently a per-browser setup — each student who opens a fresh copy of the page will see the setup screen. To save students that step, either:

- **Read it together as a class** — set the text up once and demo it on a projector, then export/print anything the class annotates together, or
- **Give students the exact paste-in text and lens list** — e.g., in a shared doc — so setup takes them 30 seconds, or
- **Fork the repo per-assignment** — duplicate the repo, and edit the `SAMPLE_TEXT` constant and `defaultLenses()` function near the top of `app.js` with your actual text and lenses, then have students click "Load a short sample text" (you may want to rename that button) or simply ship it pre-populated by changing the boot logic. This is the most reliable option if you want every student to land on the same, ready-to-read text with zero setup.

If this is something you'll do often, the cleanest upgrade is to swap the per-browser `localStorage` setup step for a small config file (e.g., `reading.json`) that `app.js` fetches on load — happy to help build that version if it'd be useful.

## What's inside

- **`index.html`** — page structure and all styling (self-contained, no build step).
- **`app.js`** — all application logic: text parsing, section rendering, tagging, journal, export, and the lens editor.
- Both are plain HTML/CSS/JavaScript — no framework, no dependencies, no server. Fonts load from Google Fonts via CDN; everything else works offline once the page has loaded once.

## Features

- **Section-by-section reading** with a contents drawer, previous/next navigation, and adjustable text size (A− / A+).
- **Tagging by selection or by paragraph** — select any passage, or use the ¶ button beside a paragraph (always keyboard-reachable).
- **Custom literary lenses** — eight defaults included; rename, recolor, rewrite prompts, add, or remove lenses from the setup screen or from **Lenses** inside the reader. Changes apply everywhere, including exports.
- **Margin annotation marks** — once a paragraph is tagged, a small colored tick appears in the margin in that lens's color, so the page itself becomes a visible record of a student's reading.
- **Written or spoken reflections** — record up to a 2-minute audio reflection, with optional live transcription using the browser's built-in speech recognition (Chrome/Edge support this; it degrades gracefully elsewhere).
- **A running journal** of every annotation, browsable and individually deletable.
- **Export as a report** — a printable page (Print → Save as PDF) or a downloadable, self-contained HTML file, either way showing every annotation by section/paragraph/lens plus a visual summary of lens usage. Audio can be embedded in the HTML version.
- **Accessible by design** — full keyboard support (Tab to a ¶ button, Enter to tag, arrow keys to move between sections), visible focus outlines, `prefers-reduced-motion` respected, and screen-reader announcements on section change and save.
- **Private by default** — everything lives in the browser's `localStorage`. The only network activity is loading the page's fonts and, if a student opts in, the browser's own speech-to-text service for live transcription.

## Known limitations / good next steps

- Setup is per-browser/per-device — there's no built-in way to push one pre-loaded text to a whole class without students each pasting it in (see workarounds above).
- Audio reflections are stored as base64 in `localStorage`, which has a size limit (usually 5–10MB per site depending on browser). A class doing heavy audio annotation may want to clear old readings between units, or export often.
- There's no batch "class view" for a teacher to see every student's journal in one place — each student's data stays in their own browser, so collection currently happens through the exported report.

## License

No license is applied yet — add one (e.g., MIT or CC0) before distributing widely if you want to make reuse terms explicit for other teachers.
