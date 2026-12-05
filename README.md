# Google AI Search Keyboard Shortcuts (Tampermonkey)

A modular Tampermonkey userscript that adds missing keyboard navigation and shortcuts to Google Search AI Mode (`https://www.google.com/search?udm=50`), while leaving regular Google Search untouched.

## Features

### `Ctrl+B` Sidebar Toggle
Toggle the AI Mode history sidebar from anywhere on the page by clicking the native `Open sidebar` / `Close sidebar` button:

- **`Ctrl+B`** (or **`Cmd+B`**): expands the collapsed sidebar or collapses it when open (works across keyboard layouts and locales; leaves `Ctrl+Shift+B` and regular Google Search untouched).

### `Ctrl+M` Start Dictation
Start voice dictation from anywhere on an AI Mode page by clicking the native Microphone button in the prompt input plate:

- **`Ctrl+M`**: triggers the Microphone button (works across keyboard layouts and locales; leaves extra modifiers, `Cmd+M`, and regular Google Search untouched).

### `Ctrl+Alt+G` Continue in Gemini
Hand off your active Google Search AI Mode conversation directly into a new conversation on `gemini.google.com`:

- **`Ctrl+Alt+G`** (or the compact Gemini sparkle icon button next to the Microphone button in the active prompt input plate): extracts all conversation turns as structured Markdown (headings, lists, code blocks, tables, inline links, plus a deduplicated `Sources` section with citation URLs) and opens `gemini.google.com` in a new foreground tab (preserving `authuser` if present in the Search URL).
- Automatically attaches the exported conversation as a `.md` file in Gemini's composer and leaves it as an unsent draft with focus in Gemini's prompt box.
- Carries over any unsent draft text from AI Mode's `"Ask anything"` input into Gemini's prompt box while leaving the original AI Mode input intact.
- **Resilient fallbacks**: if file upload cannot attach automatically, pastes the Markdown transcript (+ optional draft) directly into Gemini's prompt box; if Gemini's composer is unavailable (e.g., signed out), displays a dismissible toast with a **"Copy conversation"** button without touching your clipboard automatically.

### Keyboard-first `Ctrl+K` Thread Search
Adds a command-palette workflow for Google AI Mode's `"Search threads"` sidebar without stealing focus from the search input:

- **`Ctrl+K`** (or **`Cmd+K`**): opens the AI Mode history sidebar (if collapsed) and switches straight into `"Search threads"`, focusing the search input. Pressing **`Ctrl+K`** again while focused in search toggles it back closed.
- The top matching thread is automatically highlighted as soon as search results appear or update.
- **`ArrowUp`** / **`ArrowDown`** (and **`PageUp`** / **`PageDown`**): move selection through threads while keeping the active row scrolled into view.
- Keyboard focus stays strictly inside the search input so you can continue typing, editing, moving the text cursor (`ArrowLeft` / `ArrowRight`), or selecting text without interruption.
- **`Enter`**: opens the currently highlighted thread immediately (while leaving `Exit search` / `Clear text` / `Close sidebar` buttons working natively if tabbed to). If `Ctrl+K` opened the sidebar for you, it closes back out of the way after selecting a thread.
- **`Escape`**: exits thread search (and collapses the sidebar if opened via `Ctrl+K`) and returns focus to the `"Ask anything"` prompt input.
- Mouse hover stays in sync with keyboard selection without stationary cursors stealing focus during scrolling, and infinite scroll preserves your current selection.

### Smooth `PageUp` / `PageDown` & `ArrowUp` / `ArrowDown` scrolling while input is focused
Scroll the AI Mode conversation smoothly without leaving the `"Ask anything"` prompt textarea:

- Press **`PageUp`** / **`PageDown`** while focused in the prompt input (or anywhere in the main conversation) to smoothly scroll the thread by a page while keeping focus in the prompt box.
- Press **`ArrowUp`** / **`ArrowDown`** while focused in an empty prompt input to smoothly scroll the output line-by-line (as soon as you type text into the prompt box, `ArrowUp` / `ArrowDown` fall back to native text cursor navigation).
- Press **`Ctrl+Alt+[`** / **`Ctrl+Alt+]`** anywhere on an AI Mode page to smoothly scroll to the previous / next prompt in the conversation, aligning it with the top of the thread. Rapid presses step through several prompts; past the first / last prompt it scrolls to the very top / bottom.
- Works with both document-level scrolling (`document.scrollingElement`) and internal overflow containers (`aim-mars-turn-root` / zero-state `[role="main"]`).
- Rapid taps accumulate smoothly without losing distance, and holding **`PageUp`** / **`PageDown`** or **`ArrowUp`** / **`ArrowDown`** transitions into continuous smooth scrolling that coasts to a stop on release.
- Modifier combos like **`Shift+PageUp`** / **`Shift+PageDown`** / **`Shift+ArrowUp`** (text selection) and **`Ctrl+PageUp`** / **`Ctrl+PageDown`** (tab switching), as well as dialogs, menus, sidebar scrolling, and other editable fields, are left untouched.

### Vimium-friendly citation chips & full-height links popover
Inline source chips (e.g. `Google Antigravity +3`) are an empty overlay link stacked above the real "related results" button. Vimium hints the overlay and its synthetic click used to open the first source in a new tab immediately. The script redirects only synthetic (non-trusted) clicks on the overlay to the button, so Vimium opens the list of sources while real mouse clicks remain untouched. It also expands the "Related links" popover to full height (up to the viewport height, clamping its vertical position inside the viewport) so all sources are visible without awkward keyboard scrolling.

## Development

Requirements: Node.js (zero external npm dependencies).

```bash
# Build dist/google-ai-search-shortcuts.user.js
npm run build

# Run unit tests
npm test

# Build and test together
npm run check

# Run automated real-Firefox E2E tests (WebDriver BiDi + WebExtension CSP sandbox)
npm run test:firefox

# Run local interactive Google AI Mode DOM verification harness (http://127.0.0.1:4174/)
npm run dev
```

## Installing in Tampermonkey

### Option 1: 1-Click Install from GitHub Releases (Recommended)
1. Install [Tampermonkey](https://www.tampermonkey.net/) in your browser.
2. Open the latest release userscript:
   **[Install Google AI Search Keyboard Shortcuts](https://github.com/hron/google-ai-search-tampermonkey/releases/latest/download/google-ai-search-shortcuts.user.js)**
3. Click **Install** in the Tampermonkey prompt. Future releases update automatically via `@updateURL` / `@downloadURL`.

### Option 2: Direct copy/paste (Firefox, Brave, Chrome)
1. Run `npm run build`.
2. Open Tampermonkey Dashboard → **Create a new script**.
3. Paste the contents of `dist/google-ai-search-shortcuts.user.js` and save.

### Option 3: Live local development (Firefox & Chromium, CSP / Trusted Types safe)
`npm run dev` serves a separate **`(Local Dev)`** loader userscript that loads a freshly rebuilt bundle from `127.0.0.1:4174` via `@require` (which complies with `gemini.google.com`'s strict CSP and `require-trusted-types-for 'script'`, where `new Function()` is blocked):

1. Start the dev server (rebuilds from `src/` automatically on every request):
   ```bash
   npm run dev
   ```
2. Open **`http://127.0.0.1:4174/dev-loader.user.js`** in your browser and click **Install** in Tampermonkey.
3. In Tampermonkey **Settings → Externals → Update Interval**, select **Always** so every page reload (`F5`) fetches the latest local build immediately.
4. In the Tampermonkey Dashboard, disable the stable **Google AI Search Keyboard Shortcuts** script and enable **Google AI Search Keyboard Shortcuts (Local Dev)** while testing.
5. Edit files in `src/` and reload `google.com/search?udm=50` or `gemini.google.com/app`.

## Releasing

Releases are built, verified (unit + Firefox E2E tests), and published automatically by GitHub Actions when a `v*.*.*` tag is pushed:

```bash
npm version patch   # or minor / major (updates package.json and creates a vX.Y.Z tag)
git push origin main --follow-tags
```

## Project Structure

- `src/meta.js` — Tampermonkey metadata header generator (reads version from `package.json`).
- `src/lib/dom.js` — Google AI Mode detection, DOM selectors, and helpers.
- `src/lib/scrolling.js` — Pure spring-based smooth scrolling calculations.
- `src/lib/conversation-markdown.js` — Google AI Mode conversation DOM-to-Markdown extractor, citation/source URL harvester, and `.md` filename generator.
- `src/lib/gemini-handoff.js` — Cross-tab handoff storage (`GM_*Value`), URL hash token helpers, and `authuser`-preserving Gemini URL builder.
- `src/features/page-scroll.js` — Smooth `PageUp` / `PageDown` and `ArrowUp` / `ArrowDown` scrolling while the prompt input is focused, plus global `Ctrl+Alt+[` / `Ctrl+Alt+]` (previous / next prompt) navigation.
- `src/features/search-threads.js` — Keyboard-first `Ctrl+K` thread search & sidebar navigation.
- `src/features/sidebar-toggle.js` — `Ctrl+B` / `Cmd+B` shortcut that toggles the sidebar via its native open/close buttons.
- `src/features/dictation.js` — `Ctrl+M` shortcut that starts dictation via the native Microphone button.
- `src/features/citation-chips.js` — Redirects synthetic (Vimium) clicks on citation chip overlay links to the chip button.
- `src/features/continue-in-gemini.js` — `Ctrl+Alt+G` shortcut, input-plate Gemini button, and `gemini.google.com` file-attachment receiver with inline and toast fallbacks.
- `src/main.js` — Feature bootstrapper.
- `scripts/build.mjs` — Zero-dependency bundler generating `dist/google-ai-search-shortcuts.user.js` and `dist/google-ai-search-shortcuts.meta.js`.
- `test/` — Unit tests (`node --test`).

## License

[MIT](LICENSE)
