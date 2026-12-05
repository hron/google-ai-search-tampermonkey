import {
  MICROPHONE_BUTTON_SELECTOR,
  findPromptInput,
  focusElement,
  injectStyles,
  isAiModePage,
  isElementHidden,
  toPageOptions,
} from '../lib/dom.js';
import {
  buildConversationFilename,
  extractConversation,
  formatConversationMarkdown,
} from '../lib/conversation-markdown.js';
import {
  buildGeminiUrl,
  consumeHandoffPayload,
  createDefaultHandoffStorage,
  isGeminiPage,
  parseHandoffIdFromHash,
  saveHandoffPayload,
  stripHandoffFromHash,
} from '../lib/gemini-handoff.js';

export const CONTINUE_IN_GEMINI_FEATURE_ID = 'continue-in-gemini';
export const CONTINUE_IN_GEMINI_BUTTON_ATTR = 'data-gaism-continue-gemini';
export const CONTINUE_IN_GEMINI_TOAST_ATTR = 'data-gaism-gemini-toast';

const ACTIVE_INPUT_PLATE_SELECTOR = 'div[data-xid="aim-mars-input-plate"]';
const GEMINI_PROMPT_INPUT_SELECTORS = [
  'rich-textarea .ql-editor[contenteditable="true"]',
  '.ql-editor[contenteditable="true"][role="textbox"]',
  '.ql-editor[contenteditable="true"]',
  '[role="textbox"][contenteditable="true"]',
  'div[contenteditable="true"][aria-label*="prompt" i]',
  'textarea[aria-label*="prompt" i]',
];
const GEMINI_COMPOSER_SELECTORS = [
  'input-area-v2',
  'input-container',
  '.input-area-container',
  '[xapfileselectordropzone]',
  '[file-drop-zone]',
  '.text-input-field',
  'form',
];
const GEMINI_PREVIEW_SELECTOR =
  'uploader-file-preview, uploader-file-preview-container, file-preview, [data-test-id*="file-preview" i], [data-test-id*="upload-preview" i], [data-test-id*="attachment" i], [class*="file-preview" i], [aria-label*="Remove file" i], [aria-label*="Remove attachment" i], [aria-label*="Cancel upload" i]';

const DEFAULT_ATTACH_WAIT_MS = 900;
const DEFAULT_COMPOSER_TIMEOUT_MS = 15000;
const SVG_NS = 'http://www.w3.org/2000/svg';
const GEMINI_SPARKLE_PATH =
  'M12 2C12.3 7.1 16.9 11.7 22 12C16.9 12.3 12.3 16.9 12 22C11.7 16.9 7.1 12.3 2 12C7.1 11.7 11.7 7.1 12 2Z';

export const CONTINUE_IN_GEMINI_STYLES = `
button[${CONTINUE_IN_GEMINI_BUTTON_ATTR}="true"] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  align-self: center;
  width: 36px;
  height: 36px;
  padding: 0;
  margin: 0 2px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 120ms ease, opacity 120ms ease;
}
button[${CONTINUE_IN_GEMINI_BUTTON_ATTR}="true"]:hover {
  background: color-mix(in srgb, currentColor 10%, transparent);
}
button[${CONTINUE_IN_GEMINI_BUTTON_ATTR}="true"]:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
button[${CONTINUE_IN_GEMINI_BUTTON_ATTR}="true"] svg {
  width: 20px;
  height: 20px;
  display: block;
  pointer-events: none;
}
div[${CONTINUE_IN_GEMINI_TOAST_ATTR}="true"] {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 2147483647;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: 420px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #202124;
  color: #e8eaed;
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  font-family: "Google Sans", Roboto, Arial, sans-serif;
  font-size: 13px;
  line-height: 1.4;
}
div[${CONTINUE_IN_GEMINI_TOAST_ATTR}="true"] button[data-gaism-toast-action="copy"] {
  padding: 6px 12px;
  border-radius: 9999px;
  border: none;
  background: #8ab4f8;
  color: #202124;
  font-weight: 500;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
div[${CONTINUE_IN_GEMINI_TOAST_ATTR}="true"] button[data-gaism-toast-action="dismiss"] {
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 9999px;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 15px;
  flex-shrink: 0;
}
`;

export function isCtrlAltG(event) {
  if (!event || !event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey) return false;
  if (event.isComposing || event.keyCode === 229) return false;
  const keyMatch = typeof event.key === 'string' && event.key.toLowerCase() === 'g';
  const codeMatch = event.code === 'KeyG';
  return keyMatch || codeMatch;
}

export function findContinueInGeminiButton(doc = document) {
  if (!doc || typeof doc.querySelector !== 'function') return null;
  return doc.querySelector(`button[${CONTINUE_IN_GEMINI_BUTTON_ATTR}="true"]`);
}

export function findActiveAiModeInputPlate(doc = document) {
  if (!doc || typeof doc.querySelectorAll !== 'function') return null;
  for (const plate of doc.querySelectorAll(ACTIVE_INPUT_PLATE_SELECTOR)) {
    if (!isElementHidden(plate)) return plate;
  }
  return null;
}

export function findGeminiPromptInput(doc = document) {
  if (!doc || typeof doc.querySelectorAll !== 'function') return null;
  for (const selector of GEMINI_PROMPT_INPUT_SELECTORS) {
    for (const el of doc.querySelectorAll(selector)) {
      if (!isElementHidden(el)) return el;
    }
  }
  return null;
}

function readPromptDraft(doc) {
  const promptEl = findPromptInput(doc);
  if (!promptEl) return '';
  if (promptEl.tagName === 'TEXTAREA' || promptEl.tagName === 'INPUT') {
    return typeof promptEl.value === 'string' ? promptEl.value.trim() : '';
  }
  return (promptEl.textContent || '').replace(/\u200B/g, '').trim();
}

function createSparkleButton(doc, onClick) {
  const btn = doc.createElement('button');
  btn.setAttribute('type', 'button');
  btn.setAttribute(CONTINUE_IN_GEMINI_BUTTON_ATTR, 'true');
  btn.setAttribute('aria-label', 'Continue in Gemini');
  btn.setAttribute('title', 'Continue in Gemini (Ctrl+Alt+G)');

  const createSvgEl =
    typeof doc.createElementNS === 'function'
      ? (tag) => doc.createElementNS(SVG_NS, tag)
      : (tag) => doc.createElement(tag);

  const svg = createSvgEl('svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const path = createSvgEl('path');
  path.setAttribute('d', GEMINI_SPARKLE_PATH);
  path.setAttribute('fill', 'currentColor');
  svg.appendChild(path);
  btn.appendChild(svg);

  for (const type of ['pointerdown', 'mousedown']) {
    btn.addEventListener(type, (event) => {
      event.stopPropagation?.();
    });
  }

  btn.addEventListener('click', (event) => {
    event.preventDefault?.();
    event.stopPropagation?.();
    onClick();
  });

  return btn;
}

function isHorizontalFlexContainer(el, view) {
  if (!el || !view || typeof view.getComputedStyle !== 'function') return false;
  try {
    const cs = view.getComputedStyle(el);
    if (!cs) return false;
    const display = cs.display || '';
    if (display !== 'flex' && display !== 'inline-flex') return false;
    const dir = cs.flexDirection || 'row';
    if (dir.startsWith('column')) return false;
    if (cs.flexWrap === 'wrap' && typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.width <= 56) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function findButtonInsertionTarget(plate, micBtn, doc) {
  const view = doc?.defaultView || null;
  if (micBtn) {
    let anchor = micBtn;
    let cur = micBtn.parentElement;
    while (cur && cur !== plate.parentElement) {
      if (isHorizontalFlexContainer(cur, view)) {
        return { parent: cur, before: anchor };
      }
      if (cur === plate) break;
      anchor = cur;
      cur = cur.parentElement;
    }
    if (micBtn.parentElement) {
      return { parent: micBtn.parentElement, before: micBtn };
    }
  }
  return { parent: plate.querySelector?.('.YHsVn') || plate, before: null };
}

function isAlreadyPositionedBefore(existing, parent, before) {
  if (!existing || existing.parentElement !== parent) return false;
  if (!before) return true;
  if (existing.nextElementSibling !== undefined) {
    return existing.nextElementSibling === before;
  }
  const kids = parent.children ? Array.from(parent.children) : [];
  const idx = kids.indexOf(existing);
  return idx >= 0 && kids[idx + 1] === before;
}

function openGeminiUrlInForegroundTab(url, doc, customOpenTab) {
  if (typeof customOpenTab === 'function') {
    customOpenTab(url);
    return;
  }
  if (typeof GM_openInTab === 'function') {
    try {
      GM_openInTab(url, { active: true, insert: true, setParent: true });
      return;
    } catch {
      // Fall through to window.open
    }
  }
  const view = doc?.defaultView;
  if (view && typeof view.open === 'function') {
    view.open(url, '_blank');
  }
}

function delayMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildCombinedInlineText(markdown, draft) {
  const cleanMd = (markdown || '').trim();
  const cleanDraft = (draft || '').trim();
  if (cleanMd && cleanDraft) return `${cleanMd}\n\n${cleanDraft}`;
  return cleanMd || cleanDraft;
}

function getPageWindow(doc) {
  const view = doc?.defaultView || null;
  if (view && view.wrappedJSObject) return view.wrappedJSObject;
  if (typeof unsafeWindow !== 'undefined' && unsafeWindow) return unsafeWindow;
  return view || globalThis;
}

function cloneForPage(value, pageWin) {
  if (typeof cloneInto === 'function' && pageWin) {
    try {
      return cloneInto(value, pageWin);
    } catch {
      return value;
    }
  }
  return value;
}

function unwrapDomNode(node) {
  return node && node.wrappedJSObject ? node.wrappedJSObject : node;
}

function createMarkdownFileObject(filename, markdown, doc) {
  const pageWin = getPageWindow(doc);
  const FileCtor = pageWin.File || doc?.defaultView?.File || globalThis.File;
  if (typeof FileCtor !== 'function') return null;
  try {
    return new FileCtor(
      cloneForPage([markdown], pageWin),
      filename,
      cloneForPage({ type: 'text/markdown' }, pageWin),
    );
  } catch {
    try {
      return new FileCtor([markdown], filename, { type: 'text/markdown' });
    } catch {
      return null;
    }
  }
}

function createDataTransferWithFile(file, doc) {
  const pageWin = getPageWindow(doc);
  const DTCtor = pageWin.DataTransfer || doc?.defaultView?.DataTransfer || globalThis.DataTransfer;
  if (typeof DTCtor !== 'function' || !file) return null;
  try {
    const dt = new DTCtor();
    dt.items.add(file);
    return dt;
  } catch {
    return null;
  }
}

function findGeminiComposerContainer(promptInput, doc) {
  if (promptInput && typeof promptInput.closest === 'function') {
    for (const selector of GEMINI_COMPOSER_SELECTORS) {
      const found = promptInput.closest(selector);
      if (found) return found;
    }
  }
  if (doc && typeof doc.querySelector === 'function') {
    for (const selector of GEMINI_COMPOSER_SELECTORS) {
      const found = doc.querySelector(selector);
      if (found) return found;
    }
  }
  return promptInput?.parentElement || doc?.body || null;
}

function countGeminiPreviews(composer, promptInput, filename, doc) {
  const scope = composer || doc;
  if (!scope) return { previewCount: 0, hasFilename: false };

  const previewSet = new Set();
  for (const root of [composer, doc]) {
    if (!root || typeof root.querySelectorAll !== 'function') continue;
    for (const el of root.querySelectorAll(GEMINI_PREVIEW_SELECTOR)) {
      if (!isElementHidden(el, root)) previewSet.add(el);
    }
  }

  let hasFilename = false;
  if (filename && composer) {
    const stem = filename.replace(/\.md$/i, '');
    const composerText = composer.textContent || '';
    const promptText = promptInput?.textContent || '';
    if (composerText.length > promptText.length) {
      const outside = composerText.replace(promptText, '');
      if (outside.includes(filename) || (stem.length >= 6 && outside.includes(stem))) {
        hasFilename = true;
      }
    }
  }

  return { previewCount: previewSet.size, hasFilename };
}

async function waitForPreviewAppearance(composer, promptInput, filename, baseline, waitMs, doc) {
  const deadline = Date.now() + Math.max(0, waitMs);
  while (true) {
    const current = countGeminiPreviews(composer, promptInput, filename, doc);
    if (
      current.previewCount > baseline.previewCount ||
      (!baseline.hasFilename && current.hasFilename)
    ) {
      return true;
    }
    if (Date.now() >= deadline) return false;
    await delayMs(Math.min(25, Math.max(5, deadline - Date.now())));
  }
}

function dispatchSimpleEvent(target, type, doc) {
  const pageWin = getPageWindow(doc);
  const EventCtor = pageWin.Event || doc?.defaultView?.Event || globalThis.Event;
  const rawTarget = unwrapDomNode(target);
  if (typeof EventCtor === 'function') {
    try {
      rawTarget.dispatchEvent(
        new EventCtor(type, cloneForPage({ bubbles: true, cancelable: true }, pageWin)),
      );
      return;
    } catch {
      // Fall through to plain object for unit mocks
    }
  }
  target.dispatchEvent?.({ type, bubbles: true, cancelable: true });
}

function dispatchTransferEvent(target, ctorName, type, propName, dt, doc) {
  const pageWin = getPageWindow(doc);
  const Ctor = pageWin[ctorName] || doc?.defaultView?.[ctorName] || globalThis[ctorName];
  const rawTarget = unwrapDomNode(target);
  if (typeof Ctor === 'function') {
    let ev = null;
    const isWrappedPage = Boolean(doc?.defaultView?.wrappedJSObject || typeof cloneInto === 'function');
    try {
      if (isWrappedPage) {
        ev = new Ctor(type, cloneForPage({ bubbles: true, cancelable: true }, pageWin));
        Object.defineProperty(ev, propName, { value: dt, configurable: true });
      } else {
        ev = new Ctor(type, { bubbles: true, cancelable: true, [propName]: dt });
        if (!ev[propName]?.files?.length) {
          Object.defineProperty(ev, propName, { value: dt, configurable: true });
        }
      }
    } catch {
      ev = null;
    }
    if (ev) {
      rawTarget.dispatchEvent(ev);
      return;
    }
  }
  target.dispatchEvent?.({ type, bubbles: true, cancelable: true, [propName]: dt });
}

async function tryAttachViaFileInput(file, composer, promptInput, doc, waitMs) {
  const input =
    composer?.querySelector?.('input[type="file"]') ||
    doc.querySelector?.('input[type="file"]') ||
    null;
  if (!input) return false;

  const dt = createDataTransferWithFile(file, doc);
  if (!dt) return false;

  const baseline = countGeminiPreviews(composer, promptInput, file.name, doc);
  const rawInput = unwrapDomNode(input);
  try {
    try {
      rawInput.files = dt.files;
    } catch {
      Object.defineProperty(rawInput, 'files', { value: dt.files, configurable: true });
    }
    dispatchSimpleEvent(input, 'input', doc);
    dispatchSimpleEvent(input, 'change', doc);
  } catch {
    return false;
  }

  return waitForPreviewAppearance(composer, promptInput, file.name, baseline, waitMs, doc);
}

async function tryAttachViaDrop(file, composer, promptInput, doc, waitMs) {
  const dt = createDataTransferWithFile(file, doc);
  if (!dt) return false;

  const targets = [];
  const pushUnique = (el) => {
    if (el && typeof el.dispatchEvent === 'function' && !targets.includes(el)) {
      targets.push(el);
    }
  };

  pushUnique(composer?.querySelector?.('[xapfileselectordropzone]'));
  pushUnique(doc?.querySelector?.('[xapfileselectordropzone]'));
  pushUnique(doc?.querySelector?.('[file-drop-zone]'));
  pushUnique(composer);
  pushUnique(promptInput);

  for (const target of targets) {
    const baseline = countGeminiPreviews(composer, promptInput, file.name, doc);
    for (const type of ['dragenter', 'dragover', 'drop']) {
      try {
        dispatchTransferEvent(target, 'DragEvent', type, 'dataTransfer', dt, doc);
      } catch {
        // Ignore individual dispatch errors and check if preview appeared
      }
    }
    if (await waitForPreviewAppearance(composer, promptInput, file.name, baseline, waitMs, doc)) {
      return true;
    }
  }
  return false;
}

async function tryAttachViaPaste(file, composer, promptInput, doc, waitMs) {
  if (!promptInput || typeof promptInput.dispatchEvent !== 'function') return false;
  const dt = createDataTransferWithFile(file, doc);
  if (!dt) return false;

  const baseline = countGeminiPreviews(composer, promptInput, file.name, doc);
  focusElement(promptInput, doc);
  try {
    dispatchTransferEvent(promptInput, 'ClipboardEvent', 'paste', 'clipboardData', dt, doc);
  } catch {
    return false;
  }

  return waitForPreviewAppearance(composer, promptInput, file.name, baseline, waitMs, doc);
}

function moveCaretToEnd(el, doc) {
  if (!el) return;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
    const len = typeof el.value === 'string' ? el.value.length : 0;
    try {
      el.setSelectionRange?.(len, len);
    } catch {
      // Ignore selection errors
    }
    return;
  }
  const view = doc?.defaultView;
  if (!view || typeof view.getSelection !== 'function' || typeof doc.createRange !== 'function') {
    return;
  }
  try {
    const range = doc.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = view.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  } catch {
    // Ignore range errors
  }
}

function insertTextIntoGeminiInput(promptInput, text, doc) {
  if (!promptInput || !text) return true;
  const view = doc?.defaultView || globalThis;
  focusElement(promptInput, doc);

  if (promptInput.tagName === 'TEXTAREA' || promptInput.tagName === 'INPUT') {
    const proto =
      promptInput.tagName === 'TEXTAREA'
        ? view.HTMLTextAreaElement?.prototype
        : view.HTMLInputElement?.prototype;
    const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
    try {
      if (setter) setter.call(promptInput, text);
      else promptInput.value = text;
    } catch {
      promptInput.value = text;
    }
    dispatchSimpleEvent(promptInput, 'input', doc);
    dispatchSimpleEvent(promptInput, 'change', doc);
    moveCaretToEnd(promptInput, doc);
    return promptInput.value === text;
  }

  let inserted = false;
  if (typeof doc.execCommand === 'function') {
    try {
      inserted = Boolean(doc.execCommand('insertText', false, text));
    } catch {
      inserted = false;
    }
  }

  const probe = text.trim().slice(0, 32);
  if (!inserted || (probe && !(promptInput.textContent || '').includes(probe))) {
    try {
      promptInput.textContent = '';
      const lines = text.split('\n');
      if (lines.length > 1 && typeof doc.createElement === 'function') {
        for (const line of lines) {
          const p = doc.createElement('p');
          p.textContent = line || '\u00A0';
          promptInput.appendChild(p);
        }
      } else {
        promptInput.textContent = text;
      }
      const InputEventCtor = view.InputEvent || globalThis.InputEvent;
      if (typeof InputEventCtor === 'function') {
        promptInput.dispatchEvent?.(
          new InputEventCtor('input', { bubbles: true, inputType: 'insertText', data: text }),
        );
      } else {
        dispatchSimpleEvent(promptInput, 'input', doc);
      }
    } catch {
      return false;
    }
  }

  moveCaretToEnd(promptInput, doc);
  return !probe || (promptInput.textContent || '').includes(probe);
}

async function copyTextOnUserClick(text, doc) {
  const view = doc?.defaultView || globalThis;
  const clipboard = view?.navigator?.clipboard;
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (doc?.body && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function') {
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    if (ta.style) {
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
    }
    doc.body.appendChild(ta);
    focusElement(ta, doc, { select: true });
    let ok = false;
    try {
      ok = Boolean(doc.execCommand('copy'));
    } catch {
      ok = false;
    }
    ta.remove?.();
    return ok;
  }

  return false;
}

function showGeminiFallbackToast(doc, copyText) {
  if (!doc || !doc.body || typeof doc.createElement !== 'function') return null;
  const existing = doc.querySelector?.(`div[${CONTINUE_IN_GEMINI_TOAST_ATTR}="true"]`);
  if (existing) existing.remove?.();

  const toast = doc.createElement('div');
  toast.setAttribute(CONTINUE_IN_GEMINI_TOAST_ATTR, 'true');
  toast.setAttribute('role', 'status');

  const msg = doc.createElement('span');
  msg.textContent = "Couldn't attach Google AI Mode conversation automatically.";

  const copyBtn = doc.createElement('button');
  copyBtn.setAttribute('type', 'button');
  copyBtn.setAttribute('data-gaism-toast-action', 'copy');
  copyBtn.textContent = 'Copy conversation';
  copyBtn.addEventListener('click', () => {
    Promise.resolve(copyTextOnUserClick(copyText, doc)).then((ok) => {
      if (ok) copyBtn.textContent = 'Copied!';
    });
  });

  const dismissBtn = doc.createElement('button');
  dismissBtn.setAttribute('type', 'button');
  dismissBtn.setAttribute('data-gaism-toast-action', 'dismiss');
  dismissBtn.setAttribute('aria-label', 'Dismiss');
  dismissBtn.textContent = '✕';
  dismissBtn.addEventListener('click', () => {
    toast.remove?.();
  });

  toast.appendChild(msg);
  toast.appendChild(copyBtn);
  toast.appendChild(dismissBtn);
  doc.body.appendChild(toast);
  return toast;
}

function stripHandoffHashFromUrl(doc) {
  const view = doc?.defaultView;
  const loc = view?.location || doc?.location;
  if (!loc || !loc.hash) return;
  const nextHash = stripHandoffFromHash(loc.hash);
  if (nextHash === loc.hash) return;
  const nextUrl = `${loc.pathname || ''}${loc.search || ''}${nextHash}`;
  if (view?.history && typeof view.history.replaceState === 'function') {
    try {
      view.history.replaceState(null, '', nextUrl);
    } catch {
      // Ignore History API errors
    }
  }
}

export function createContinueInGeminiFeature({
  doc = document,
  observe = true,
  storage = null,
  openTab = null,
  now = () => Date.now(),
  attachWaitMs = DEFAULT_ATTACH_WAIT_MS,
  composerTimeoutMs = DEFAULT_COMPOSER_TIMEOUT_MS,
} = {}) {
  const view = doc.defaultView || null;
  const keyTarget = view || doc;
  const resolvedStorage = storage || createDefaultHandoffStorage(doc);

  let observer = null;
  let syncScheduled = false;
  let stylesInjected = false;
  let destroyed = false;
  let readyPromise = Promise.resolve();

  function ensureStylesInjected() {
    if (stylesInjected) return;
    injectStyles(CONTINUE_IN_GEMINI_STYLES, CONTINUE_IN_GEMINI_FEATURE_ID, doc);
    stylesInjected = true;
  }

  function triggerHandoff() {
    if (!isAiModePage(doc)) return false;
    const { turns, sources } = extractConversation(doc);
    if (turns.length === 0) return false;

    const currentTime = now();
    const loc = view?.location || doc.location || {};
    const markdown = formatConversationMarkdown({
      turns,
      sources,
      sourceUrl: loc.href || '',
      exportedAt: new Date(currentTime).toISOString(),
    });
    if (!markdown) return false;

    const filename = buildConversationFilename(turns);
    const draft = readPromptDraft(doc);

    if (!storage && typeof GM_setValue !== 'function' && typeof console !== 'undefined') {
      console.warn(
        '[GAISM] GM_setValue is unavailable. Reinstall the userscript (or dev-loader.user.js) so cross-origin handoff to gemini.google.com is enabled.',
      );
    }

    const handoffId = saveHandoffPayload(
      {
        filename,
        markdown,
        draft,
        sourceUrl: loc.href || '',
      },
      { storage: resolvedStorage, now: currentTime },
    );

    const geminiUrl = buildGeminiUrl({
      search: loc.search || '',
      handoffId,
    });
    openGeminiUrlInForegroundTab(geminiUrl, doc, openTab);
    return true;
  }

  function syncAiModeButton() {
    if (destroyed) return;
    if (!isAiModePage(doc)) {
      const stale = findContinueInGeminiButton(doc);
      if (stale) stale.remove?.();
      return;
    }

    const plate = findActiveAiModeInputPlate(doc);
    const hasConversation = Boolean(plate && extractConversation(doc).turns.length > 0);
    const existing = findContinueInGeminiButton(doc);

    if (!hasConversation) {
      if (existing) existing.remove?.();
      return;
    }

    ensureStylesInjected();

    const micBtn = plate.querySelector?.(MICROPHONE_BUTTON_SELECTOR) || null;
    const { parent: targetParent, before: anchorChild } = findButtonInsertionTarget(plate, micBtn, doc);

    if (existing) {
      if (isAlreadyPositionedBefore(existing, targetParent, anchorChild)) return;
      existing.remove?.();
    }

    const button = createSparkleButton(doc, triggerHandoff);
    if (anchorChild && anchorChild.parentElement === targetParent && typeof targetParent.insertBefore === 'function') {
      targetParent.insertBefore(button, anchorChild);
    } else if (typeof targetParent.appendChild === 'function') {
      targetParent.appendChild(button);
    }
  }

  function scheduleSync() {
    if (syncScheduled || destroyed) return;
    syncScheduled = true;
    const run = () => {
      syncScheduled = false;
      syncAiModeButton();
    };
    if (view && typeof view.requestAnimationFrame === 'function') {
      view.requestAnimationFrame(run);
    } else if (typeof queueMicrotask === 'function') {
      queueMicrotask(run);
    } else {
      setTimeout(run, 0);
    }
  }

  function handleKeyDown(event) {
    if (!isCtrlAltG(event)) return;
    if (!isAiModePage(doc)) return;
    if (extractConversation(doc).turns.length === 0) return;

    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation();
    }

    if (!event.repeat) {
      triggerHandoff();
    }
  }

  async function waitForGeminiComposer(timeoutMs) {
    const immediate = findGeminiPromptInput(doc);
    if (immediate) return immediate;
    const deadline = Date.now() + Math.max(0, timeoutMs);
    while (!destroyed && Date.now() < deadline) {
      await delayMs(Math.min(50, Math.max(5, deadline - Date.now())));
      const found = findGeminiPromptInput(doc);
      if (found) return found;
    }
    return null;
  }

  async function handleGeminiReceiver() {
    const loc = view?.location || doc.location || {};
    const handoffId = parseHandoffIdFromHash(loc.hash || '');
    if (handoffId) {
      stripHandoffHashFromUrl(doc);
    }

    const payload = consumeHandoffPayload({
      handoffId,
      pathname: loc.pathname || '',
      storage: resolvedStorage,
      now: now(),
    });
    if (!payload) return;

    ensureStylesInjected();

    const promptInput = await waitForGeminiComposer(composerTimeoutMs);
    if (destroyed) return;

    const combinedText = buildCombinedInlineText(payload.markdown, payload.draft);

    if (!promptInput) {
      showGeminiFallbackToast(doc, combinedText);
      return;
    }

    const composer = findGeminiComposerContainer(promptInput, doc);
    const file = createMarkdownFileObject(payload.filename, payload.markdown, doc);

    let attached = false;
    if (file) {
      attached =
        (await tryAttachViaFileInput(file, composer, promptInput, doc, attachWaitMs)) ||
        (await tryAttachViaDrop(file, composer, promptInput, doc, attachWaitMs)) ||
        (await tryAttachViaPaste(file, composer, promptInput, doc, attachWaitMs));
    }

    if (destroyed) return;

    if (attached) {
      if (payload.draft) {
        insertTextIntoGeminiInput(promptInput, payload.draft, doc);
      } else {
        focusElement(promptInput, doc);
      }
      return;
    }

    // Fallback 1: paste Markdown transcript (+ optional draft) into Gemini's prompt box
    const inserted = insertTextIntoGeminiInput(promptInput, combinedText, doc);
    if (!inserted) {
      // Fallback 2: show dismissible toast with manual Copy button
      showGeminiFallbackToast(doc, combinedText);
    }
  }

  function init() {
    destroyed = false;

    if (isGeminiPage(doc)) {
      readyPromise = handleGeminiReceiver();
      return;
    }

    keyTarget.addEventListener('keydown', handleKeyDown, true);
    syncAiModeButton();

    const observeRoot = doc.body || doc.documentElement;
    if (observe && typeof MutationObserver === 'function' && observeRoot) {
      observer = new MutationObserver(scheduleSync);
      const opts = { childList: true, subtree: true };
      try {
        observer.observe(observeRoot, toPageOptions(opts, doc));
      } catch {
        observer.observe(observeRoot, opts);
      }
    }
  }

  function destroy() {
    destroyed = true;
    keyTarget.removeEventListener('keydown', handleKeyDown, true);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    const btn = findContinueInGeminiButton(doc);
    if (btn) btn.remove?.();
    const toast = doc.querySelector?.(`div[${CONTINUE_IN_GEMINI_TOAST_ATTR}="true"]`);
    if (toast) toast.remove?.();
  }

  return {
    id: CONTINUE_IN_GEMINI_FEATURE_ID,
    init,
    sync: syncAiModeButton,
    triggerHandoff,
    get ready() {
      return readyPromise;
    },
    destroy,
  };
}
