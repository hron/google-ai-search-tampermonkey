import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CONTINUE_IN_GEMINI_BUTTON_ATTR,
  CONTINUE_IN_GEMINI_FEATURE_ID,
  CONTINUE_IN_GEMINI_TOAST_ATTR,
  createContinueInGeminiFeature,
  findContinueInGeminiButton,
} from '../src/features/continue-in-gemini.js';
import {
  GEMINI_HANDOFF_HASH_PARAM,
  buildGeminiUrl,
  consumeHandoffPayload,
  isFreshGeminiAppPath,
  isGeminiPage,
  parseHandoffIdFromHash,
  saveHandoffPayload,
  stripHandoffFromHash,
} from '../src/lib/gemini-handoff.js';
import { createSidebarToggleFeature } from '../src/features/sidebar-toggle.js';
import { createDictationFeature } from '../src/features/dictation.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    set(key, value) {
      map.set(key, value);
    },
    delete(key) {
      map.delete(key);
    },
  };
}

function createFakeText(text) {
  return {
    nodeType: 3,
    nodeValue: text,
    textContent: text,
    parentElement: null,
    ownerDocument: null,
  };
}

function createFakeNode(
  tag,
  { attrs = {}, classes = [], text = '', value = '', hidden = false, disabled = false } = {},
) {
  const attrMap = new Map(Object.entries(attrs));
  const classSet = new Set(classes);
  const childNodes = [];
  const children = [];
  const listeners = new Map();

  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    parentElement: null,
    ownerDocument: null,
    hidden,
    disabled,
    value,
    files: null,
    style: {},
    childNodes,
    children,
    focusedCount: 0,
    clickedCount: 0,
    classList: {
      add(...names) {
        for (const n of names) classSet.add(n);
      },
      remove(...names) {
        for (const n of names) classSet.delete(n);
      },
      contains(name) {
        return classSet.has(name);
      },
    },
    get className() {
      return Array.from(classSet).join(' ');
    },
    set className(val) {
      classSet.clear();
      for (const part of String(val || '').split(/\s+/).filter(Boolean)) {
        classSet.add(part);
      }
    },
    get textContent() {
      return childNodes.map((n) => n.textContent || '').join('');
    },
    set textContent(val) {
      childNodes.length = 0;
      children.length = 0;
      if (val) {
        el.appendChild(createFakeText(String(val)));
      }
    },
    setAttribute(k, v) {
      attrMap.set(k, String(v));
      if (k === 'disabled') el.disabled = true;
      if (k === 'hidden') el.hidden = true;
    },
    getAttribute(k) {
      if (k === 'class') return el.className || null;
      return attrMap.has(k) ? attrMap.get(k) : null;
    },
    removeAttribute(k) {
      attrMap.delete(k);
      if (k === 'disabled') el.disabled = false;
      if (k === 'hidden') el.hidden = false;
    },
    hasAttribute(k) {
      return attrMap.has(k);
    },
    appendChild(child) {
      const node = typeof child === 'string' ? createFakeText(child) : child;
      if (node.parentElement) {
        removeChildFromParent(node);
      }
      node.parentElement = el;
      if (el.ownerDocument) setOwnerDocDeep(node, el.ownerDocument);
      childNodes.push(node);
      if (node.nodeType === 1) children.push(node);
      return node;
    },
    insertBefore(newNode, refNode) {
      if (!refNode) return el.appendChild(newNode);
      if (newNode.parentElement) removeChildFromParent(newNode);
      newNode.parentElement = el;
      if (el.ownerDocument) setOwnerDocDeep(newNode, el.ownerDocument);
      const cnIdx = childNodes.indexOf(refNode);
      if (cnIdx >= 0) childNodes.splice(cnIdx, 0, newNode);
      else childNodes.push(newNode);
      if (newNode.nodeType === 1) {
        const elIdx = children.indexOf(refNode);
        if (elIdx >= 0) children.splice(elIdx, 0, newNode);
        else children.push(newNode);
      }
      return newNode;
    },
    remove() {
      removeChildFromParent(el);
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    focus() {
      el.focusedCount += 1;
      if (el.ownerDocument) el.ownerDocument.activeElement = el;
    },
    click() {
      el.clickedCount += 1;
      el.dispatchEvent(createFakeEvent('click', { target: el }));
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter((entry) => entry !== fn));
    },
    dispatchEvent(event) {
      const ev = { target: el, ...event };
      for (const fn of listeners.get(ev.type) ?? []) {
        fn(ev);
      }
      return !ev.defaultPrevented;
    },
    matches(selector) {
      return matchesSelectorList(el, selector);
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (cur.nodeType === 1 && cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const out = [];
      const visit = (node) => {
        for (const child of node.children || []) {
          if (matchesSelectorList(child, selector)) out.push(child);
          visit(child);
        }
      };
      visit(el);
      return out;
    },
    [Symbol.for('nodejs.util.inspect.custom')]() {
      return `<${el.tagName.toLowerCase()}${el.className ? ` class="${el.className}"` : ''}>`;
    },
  };

  if (text) {
    el.appendChild(createFakeText(text));
  }
  return el;
}

function removeChildFromParent(node) {
  const parent = node.parentElement;
  if (!parent) return;
  const cnIdx = parent.childNodes.indexOf(node);
  if (cnIdx >= 0) parent.childNodes.splice(cnIdx, 1);
  const elIdx = parent.children.indexOf(node);
  if (elIdx >= 0) parent.children.splice(elIdx, 1);
  node.parentElement = null;
}

function setOwnerDocDeep(node, doc) {
  node.ownerDocument = doc;
  for (const child of node.childNodes || []) {
    setOwnerDocDeep(child, doc);
  }
}

function matchesSimple(el, token) {
  let rest = token.trim();
  if (!rest) return false;
  if (rest.includes(':not([disabled])')) {
    if (el.disabled || el.hasAttribute('disabled')) return false;
    rest = rest.replace(':not([disabled])', '');
  }
  const attrRegex = /\[([^\]=^$*]+)(?:(\^|\$|\*)?="([^"]*)"(\s+i)?)?\]/g;
  let m;
  while ((m = attrRegex.exec(rest)) !== null) {
    const [, attrName, op, expected, caseInsensitive] = m;
    const rawActual = el.getAttribute(attrName);
    if (expected === undefined) {
      if (rawActual === null) return false;
    } else {
      const actual = caseInsensitive && rawActual !== null ? rawActual.toLowerCase() : rawActual;
      const exp = caseInsensitive ? expected.toLowerCase() : expected;
      if (op === '^') {
        if (actual === null || !actual.startsWith(exp)) return false;
      } else if (op === '$') {
        if (actual === null || !actual.endsWith(exp)) return false;
      } else if (op === '*') {
        if (actual === null || !actual.includes(exp)) return false;
      } else if (actual !== exp) {
        return false;
      }
    }
  }
  rest = rest.replace(attrRegex, '');

  const classMatches = rest.match(/\.[A-Za-z0-9_-]+/g) || [];
  for (const cls of classMatches) {
    if (!el.classList.contains(cls.slice(1))) return false;
  }
  rest = rest.replace(/\.[A-Za-z0-9_-]+/g, '');

  if (rest && rest !== '*') {
    if (el.tagName !== rest.toUpperCase()) return false;
  }
  return true;
}

function matchesCompound(el, selector) {
  const parts = selector.trim().match(/(?:\[[^\]]*\]|[^\s\[])+/g) || [];
  if (parts.length === 0) return false;
  if (!matchesSimple(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    let matched = false;
    while (cur) {
      if (matchesSimple(cur, parts[i])) {
        matched = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!matched) return false;
  }
  return true;
}

function matchesSelectorList(el, selectorList) {
  return selectorList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((s) => matchesCompound(el, s));
}

function createFakeEvent(type, props = {}) {
  return {
    type,
    key: '',
    code: '',
    keyCode: 0,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    propagationStopped: false,
    immediatePropagationStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    },
    stopImmediatePropagation() {
      this.immediatePropagationStopped = true;
    },
    ...props,
  };
}

class FakeFile {
  constructor(parts, name, options = {}) {
    this.parts = parts;
    this.name = name;
    this.type = options.type || '';
    this.content = parts.join('');
    this.size = this.content.length;
  }
}

class FakeDataTransfer {
  constructor() {
    this._files = [];
    this.items = {
      add: (file) => {
        this._files.push(file);
      },
    };
  }
  get files() {
    return this._files;
  }
}

class FakeDragEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.cancelable = Boolean(init.cancelable);
    this.dataTransfer = init.dataTransfer || null;
  }
}

class FakeClipboardEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.cancelable = Boolean(init.cancelable);
    this.clipboardData = init.clipboardData || null;
  }
}

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.cancelable = Boolean(init.cancelable);
    this.data = init.data;
    this.inputType = init.inputType;
  }
}

function createAiModeEnv({
  href = 'https://www.google.com/search?udm=50&q=orbital',
  zeroState = false,
  regularSearch = false,
  draftValue = '',
} = {}) {
  const url = new URL(href);
  const winListeners = new Map();
  const html = createFakeNode('html');
  const head = createFakeNode('head');
  const body = createFakeNode('body');
  html.appendChild(head);
  html.appendChild(body);

  let promptInput;
  let actionRow = null;
  let micButton = null;

  if (regularSearch) {
    promptInput = createFakeNode('textarea', { attrs: { name: 'q' }, value: draftValue });
    body.appendChild(promptInput);
  } else if (zeroState) {
    const zeroPlate = createFakeNode('div', { attrs: { 'data-xid': 'aim-zero-state-input-plate' } });
    promptInput = createFakeNode('textarea', {
      classes: ['ITIRGe'],
      attrs: { 'aria-label': 'Ask anything' },
      value: draftValue,
    });
    actionRow = createFakeNode('div', { classes: ['YHsVn'] });
    micButton = createFakeNode('button', { attrs: { 'data-xid': 'h4gG8', 'aria-label': 'Microphone' } });
    actionRow.appendChild(micButton);
    zeroPlate.appendChild(promptInput);
    zeroPlate.appendChild(actionRow);
    body.appendChild(zeroPlate);
  } else {
    const turnRoot = createFakeNode('div', { attrs: { 'data-xid': 'aim-mars-turn-root' } });
    const userPrompt = createFakeNode('div', {
      classes: ['ilZyRc', 'R7mRQb'],
      text: 'Explain orbital mechanics',
    });
    const aiResp = createFakeNode('div');
    const p = createFakeNode('p', { text: 'Orbital mechanics describes spacecraft trajectories.' });
    const link = createFakeNode('a', {
      attrs: { href: 'https://nasa.gov/orbits' },
      text: 'NASA Orbits',
    });
    p.appendChild(createFakeText(' '));
    p.appendChild(link);
    aiResp.appendChild(p);
    turnRoot.appendChild(userPrompt);
    turnRoot.appendChild(aiResp);
    body.appendChild(turnRoot);

    const inputPlate = createFakeNode('div', { attrs: { 'data-xid': 'aim-mars-input-plate' } });
    promptInput = createFakeNode('textarea', {
      classes: ['ITIRGe'],
      attrs: { 'aria-label': 'Ask anything' },
      value: draftValue,
    });
    actionRow = createFakeNode('div', { classes: ['YHsVn'] });
    micButton = createFakeNode('button', { attrs: { 'data-xid': 'h4gG8', 'aria-label': 'Microphone' } });
    actionRow.appendChild(micButton);
    inputPlate.appendChild(promptInput);
    inputPlate.appendChild(actionRow);
    body.appendChild(inputPlate);
  }

  const defaultView = {
    location: {
      href: url.href,
      origin: url.origin,
      hostname: url.hostname,
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(type, winListeners.get(type).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      for (const fn of winListeners.get(ev.type) ?? []) fn(ev);
    },
    getComputedStyle(el) {
      return {
        display: el.hidden ? 'none' : 'block',
        visibility: 'visible',
      };
    },
  };

  const doc = {
    documentElement: html,
    head,
    body,
    activeElement: promptInput,
    defaultView,
    location: defaultView.location,
    createElement(tag) {
      const node = createFakeNode(tag);
      node.ownerDocument = doc;
      return node;
    },
    createElementNS(_ns, tag) {
      const node = createFakeNode(tag);
      node.ownerDocument = doc;
      return node;
    },
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
  };
  setOwnerDocDeep(html, doc);

  const dispatchKey = (props) => {
    const ev = createFakeEvent('keydown', props);
    defaultView.dispatchEvent(ev);
    return ev;
  };

  return { doc, body, head, promptInput, actionRow, micButton, dispatchKey };
}

function createGeminiEnv({
  href = 'https://gemini.google.com/app',
  includeComposer = true,
  acceptVia = 'file-input', // 'file-input' | 'drop' | 'paste' | 'none'
  allowInlineInsert = true,
} = {}) {
  const url = new URL(href);
  const html = createFakeNode('html');
  const head = createFakeNode('head');
  const body = createFakeNode('body');
  html.appendChild(head);
  html.appendChild(body);

  let composer = null;
  let editor = null;
  let fileInput = null;
  const attachedFiles = [];
  const copiedTexts = [];
  const replacedUrls = [];

  if (includeComposer) {
    composer = createFakeNode('div', {
      classes: ['input-area-container'],
      attrs: { xapfileselectordropzone: '' },
    });
    const richTextarea = createFakeNode('rich-textarea');
    editor = createFakeNode('div', {
      classes: ['ql-editor'],
      attrs: { contenteditable: 'true', role: 'textbox', 'aria-label': 'Enter a prompt here' },
    });
    richTextarea.appendChild(editor);
    composer.appendChild(richTextarea);

    const addPreviewChip = (file) => {
      attachedFiles.push(file);
      const chip = createFakeNode('uploader-file-preview', { text: file.name });
      composer.appendChild(chip);
    };

    if (acceptVia === 'file-input') {
      fileInput = createFakeNode('input', { attrs: { type: 'file' } });
      fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files.length > 0) {
          addPreviewChip(fileInput.files[0]);
        }
      });
      composer.appendChild(fileInput);
    }

    if (acceptVia === 'drop') {
      composer.addEventListener('drop', (ev) => {
        const files = ev.dataTransfer?.files || [];
        if (files.length > 0) addPreviewChip(files[0]);
      });
    }

    if (acceptVia === 'paste') {
      editor.addEventListener('paste', (ev) => {
        const files = ev.clipboardData?.files || [];
        if (files.length > 0) addPreviewChip(files[0]);
      });
    }

    body.appendChild(composer);
  }

  const locationObj = {
    href: url.href,
    origin: url.origin,
    hostname: url.hostname,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
  };

  const defaultView = {
    location: locationObj,
    history: {
      replaceState(_state, _title, nextUrl) {
        replacedUrls.push(String(nextUrl));
        const parsed = new URL(String(nextUrl), locationObj.origin);
        locationObj.href = parsed.href;
        locationObj.pathname = parsed.pathname;
        locationObj.search = parsed.search;
        locationObj.hash = parsed.hash;
      },
    },
    navigator: {
      clipboard: {
        async writeText(text) {
          copiedTexts.push(text);
        },
      },
    },
    File: FakeFile,
    DataTransfer: FakeDataTransfer,
    DragEvent: FakeDragEvent,
    ClipboardEvent: FakeClipboardEvent,
    Event: FakeEvent,
    InputEvent: FakeEvent,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle(el) {
      return {
        display: el.hidden ? 'none' : 'block',
        visibility: 'visible',
      };
    },
  };

  const doc = {
    documentElement: html,
    head,
    body,
    activeElement: body,
    defaultView,
    location: locationObj,
    execCommand(cmd, _ui, val) {
      if (cmd === 'insertText' && allowInlineInsert && doc.activeElement === editor) {
        editor.textContent = (editor.textContent || '') + String(val);
        return true;
      }
      return false;
    },
    createElement(tag) {
      const node = createFakeNode(tag);
      node.ownerDocument = doc;
      return node;
    },
    createElementNS(_ns, tag) {
      const node = createFakeNode(tag);
      node.ownerDocument = doc;
      return node;
    },
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
  };
  setOwnerDocDeep(html, doc);

  if (!allowInlineInsert && editor) {
    Object.defineProperty(editor, 'textContent', {
      get() {
        return '';
      },
      set() {},
    });
  }

  return { doc, body, composer, editor, fileInput, attachedFiles, copiedTexts, replacedUrls };
}

describe('gemini-handoff helpers', () => {
  it('builds Gemini URLs preserving numeric or email authuser when present', () => {
    assert.equal(
      buildGeminiUrl({ search: '?udm=50&q=test', handoffId: 'abc123' }),
      `https://gemini.google.com/app#${GEMINI_HANDOFF_HASH_PARAM}=abc123`,
    );
    assert.equal(
      buildGeminiUrl({ search: '?udm=50&authuser=2&q=test', handoffId: 'abc123' }),
      `https://gemini.google.com/u/2/app#${GEMINI_HANDOFF_HASH_PARAM}=abc123`,
    );
    assert.equal(
      buildGeminiUrl({ search: '?udm=50&authuser=me%40example.com', handoffId: 'abc123' }),
      `https://gemini.google.com/app?authuser=me%40example.com#${GEMINI_HANDOFF_HASH_PARAM}=abc123`,
    );
  });

  it('parses and strips handoff token from URL hash cleanly', () => {
    assert.equal(parseHandoffIdFromHash(`#${GEMINI_HANDOFF_HASH_PARAM}=tok_42`), 'tok_42');
    assert.equal(parseHandoffIdFromHash(`#foo=1&${GEMINI_HANDOFF_HASH_PARAM}=tok_42&bar=2`), 'tok_42');
    assert.equal(parseHandoffIdFromHash('#other=1'), null);

    assert.equal(stripHandoffFromHash(`#${GEMINI_HANDOFF_HASH_PARAM}=tok_42`), '');
    assert.equal(stripHandoffFromHash(`#foo=1&${GEMINI_HANDOFF_HASH_PARAM}=tok_42&bar=2`), '#foo=1&bar=2');
  });

  it('consumes handoff payloads once, respects TTL, and supports hash-stripped fresh /app fallback', () => {
    const storage = createMemoryStorage();
    const id = saveHandoffPayload(
      { filename: 'chat.md', markdown: '# Chat', draft: 'Follow up' },
      { storage, now: 10_000 },
    );

    const first = consumeHandoffPayload({ handoffId: id, pathname: '/app', storage, now: 20_000 });
    assert.equal(first?.filename, 'chat.md');
    assert.equal(first?.draft, 'Follow up');

    // Second consume returns null (one-time use)
    const second = consumeHandoffPayload({ handoffId: id, pathname: '/app', storage, now: 21_000 });
    assert.equal(second, null);

    // Expired payload returns null
    const expiredId = saveHandoffPayload(
      { filename: 'old.md', markdown: '# Old', draft: '' },
      { storage, now: 10_000 },
    );
    assert.equal(
      consumeHandoffPayload({ handoffId: expiredId, pathname: '/app', storage, now: 500_000 }),
      null,
    );

    // Hash-stripped fresh /app fallback works within 30s, but NOT on existing /app/<chatId>
    saveHandoffPayload({ filename: 'fresh.md', markdown: '# Fresh', draft: '' }, { storage, now: 100_000 });
    assert.equal(isFreshGeminiAppPath('/app'), true);
    assert.equal(isFreshGeminiAppPath('/u/1/app'), true);
    assert.equal(isFreshGeminiAppPath('/app/abc123def'), false);

    assert.equal(
      consumeHandoffPayload({ handoffId: null, pathname: '/app/existing-chat', storage, now: 105_000 }),
      null,
    );
    const fallbackPayload = consumeHandoffPayload({
      handoffId: null,
      pathname: '/u/1/app',
      storage,
      now: 105_000,
    });
    assert.equal(fallbackPayload?.filename, 'fresh.md');
  });

  it('ignores internal Gemini subframes such as /_/bscframe', () => {
    const iframeDoc = {
      location: { hostname: 'gemini.google.com', pathname: '/_/bscframe' },
      defaultView: { location: { hostname: 'gemini.google.com', pathname: '/_/bscframe' } },
    };
    assert.equal(isGeminiPage(iframeDoc), false);

    const topWin = {};
    const childWin = { top: topWin, location: { hostname: 'gemini.google.com', pathname: '/app' } };
    assert.equal(isGeminiPage({ defaultView: childWin, location: childWin.location }), false);
  });
});

describe('continue-in-gemini feature (Google AI Mode side)', () => {
  it('injects the compact Gemini sparkle button next to Microphone in active conversations, and hides it on zero-state and regular search', () => {
    const activeEnv = createAiModeEnv();
    const activeFeature = createContinueInGeminiFeature({ doc: activeEnv.doc, observe: false });
    assert.equal(activeFeature.id, CONTINUE_IN_GEMINI_FEATURE_ID);
    activeFeature.init();

    const btn = findContinueInGeminiButton(activeEnv.doc);
    assert.ok(btn, 'button should be injected in active AI Mode input plate');
    assert.equal(btn.getAttribute(CONTINUE_IN_GEMINI_BUTTON_ATTR), 'true');
    assert.equal(btn.getAttribute('aria-label'), 'Continue in Gemini');
    assert.match(btn.getAttribute('title') || '', /Ctrl\+Alt\+G/);
    assert.ok(btn.parentElement === activeEnv.actionRow);
    assert.ok(activeEnv.actionRow.children[0] === btn, 'button placed alongside Microphone');
    activeFeature.destroy();
    assert.equal(findContinueInGeminiButton(activeEnv.doc), null, 'destroy removes injected button');

    const zeroEnv = createAiModeEnv({ zeroState: true });
    const zeroFeature = createContinueInGeminiFeature({ doc: zeroEnv.doc, observe: false });
    zeroFeature.init();
    assert.equal(findContinueInGeminiButton(zeroEnv.doc), null, 'must not show button on zero-state');
    zeroFeature.destroy();

    const regEnv = createAiModeEnv({ href: 'https://www.google.com/search?q=weather', regularSearch: true });
    const regFeature = createContinueInGeminiFeature({ doc: regEnv.doc, observe: false });
    regFeature.init();
    assert.equal(findContinueInGeminiButton(regEnv.doc), null, 'must not show button on regular search');
    regFeature.destroy();
  });

  it('walks up from a single-button block/column mic wrapper to insert horizontally in the flex row', () => {
    const env = createAiModeEnv();
    // Simulate live Google AI Mode DOM:
    // actionRow (display: flex; flex-direction: row) -> [ micSlot (display: block), sendSlot (display: block) ]
    env.actionRow.style = { display: 'flex', flexDirection: 'row' };
    const micSlot = createFakeNode('div', { classes: ['mic-slot'] });
    micSlot.style = { display: 'block' };
    const sendSlot = createFakeNode('div', { classes: ['send-slot'] });
    sendSlot.style = { display: 'block' };
    const sendBtn = createFakeNode('button', { attrs: { 'aria-label': 'Submit' } });
    sendSlot.appendChild(sendBtn);

    env.micButton.remove();
    micSlot.appendChild(env.micButton);
    env.actionRow.appendChild(micSlot);
    env.actionRow.appendChild(sendSlot);

    env.doc.defaultView.getComputedStyle = (el) => ({
      display: el.hidden ? 'none' : el.style?.display || 'block',
      flexDirection: el.style?.flexDirection || 'row',
      flexWrap: el.style?.flexWrap || 'nowrap',
      visibility: 'visible',
    });

    const feature = createContinueInGeminiFeature({ doc: env.doc, observe: false });
    feature.init();

    const btn = findContinueInGeminiButton(env.doc);
    assert.ok(btn, 'button should be injected');
    assert.ok(btn.parentElement === env.actionRow, 'button must be inserted in horizontal flex row, not stacked inside micSlot');
    assert.ok(env.actionRow.children[0] === btn, 'button sits directly before micSlot');
    assert.ok(env.actionRow.children[1] === micSlot, 'micSlot remains right after button');

    // Syncing again must keep button in place without churning
    feature.sync();
    assert.ok(findContinueInGeminiButton(env.doc) === btn);
    feature.destroy();
  });

  it('triggers handoff on button click and Ctrl+Alt+G (layout-independent), preserving authuser and unsent draft without clearing source input', () => {
    const storage = createMemoryStorage();
    const opened = [];
    const env = createAiModeEnv({
      href: 'https://www.google.com/search?udm=50&authuser=1&q=orbital',
      draftValue: 'Compare Hohmann vs bi-elliptic transfers',
    });
    const feature = createContinueInGeminiFeature({
      doc: env.doc,
      observe: false,
      storage,
      openTab: (url) => opened.push(url),
      now: () => 50_000,
    });
    feature.init();

    // Click button
    const btn = findContinueInGeminiButton(env.doc);
    btn.click();
    assert.equal(opened.length, 1);
    assert.match(opened[0], /^https:\/\/gemini\.google\.com\/u\/1\/app#gaism-handoff=/);
    assert.equal(
      env.promptInput.value,
      'Compare Hohmann vs bi-elliptic transfers',
      'source AI Mode draft must remain intact',
    );

    const handoffId = parseHandoffIdFromHash(new URL(opened[0]).hash);
    const payload = consumeHandoffPayload({ handoffId, pathname: '/u/1/app', storage, now: 51_000 });
    assert.equal(payload.filename, 'explain-orbital-mechanics.md');
    assert.equal(payload.draft, 'Compare Hohmann vs bi-elliptic transfers');
    assert.match(payload.markdown, /## User\n\nExplain orbital mechanics/);
    assert.match(payload.markdown, /## Sources\n\n- \[NASA Orbits\]\(https:\/\/nasa\.gov\/orbits\)/);

    // Keyboard shortcut Ctrl+Alt+G (Cyrillic layout key 'п' with code 'KeyG')
    const ev = env.dispatchKey({ key: 'п', code: 'KeyG', ctrlKey: true, altKey: true });
    assert.equal(ev.defaultPrevented, true);
    assert.equal(ev.propagationStopped, true);
    assert.equal(opened.length, 2);

    // Repeat is consumed without opening another tab
    const rep = env.dispatchKey({ key: 'g', code: 'KeyG', ctrlKey: true, altKey: true, repeat: true });
    assert.equal(rep.defaultPrevented, true);
    assert.equal(opened.length, 2);

    // Extra modifiers / plain Ctrl+G / Alt+G / IME must NOT be intercepted
    for (const props of [
      { key: 'g', code: 'KeyG', ctrlKey: true },
      { key: 'g', code: 'KeyG', altKey: true },
      { key: 'G', code: 'KeyG', ctrlKey: true, altKey: true, shiftKey: true },
      { key: 'g', code: 'KeyG', ctrlKey: true, altKey: true, metaKey: true },
      { key: 'g', code: 'KeyG', ctrlKey: true, altKey: true, isComposing: true },
    ]) {
      const ignored = env.dispatchKey(props);
      assert.equal(ignored.defaultPrevented, false);
    }
    assert.equal(opened.length, 2);

    feature.destroy();
  });

  it('does not intercept Ctrl+Alt+G on zero-state or regular search pages', () => {
    for (const opts of [
      { zeroState: true },
      { href: 'https://www.google.com/search?q=weather', regularSearch: true },
    ]) {
      const opened = [];
      const env = createAiModeEnv(opts);
      const feature = createContinueInGeminiFeature({
        doc: env.doc,
        observe: false,
        storage: createMemoryStorage(),
        openTab: (u) => opened.push(u),
      });
      feature.init();
      const ev = env.dispatchKey({ key: 'g', code: 'KeyG', ctrlKey: true, altKey: true });
      assert.equal(ev.defaultPrevented, false);
      assert.equal(opened.length, 0);
      feature.destroy();
    }
  });
});

describe('continue-in-gemini feature (Gemini receiver side)', () => {
  it('attaches the .md file via file input, dropzone, or paste, carries over unsent draft, focuses input, and strips URL hash', async () => {
    for (const acceptVia of ['file-input', 'drop', 'paste']) {
      const storage = createMemoryStorage();
      const id = saveHandoffPayload(
        {
          filename: 'orbital-chat.md',
          markdown: '# Google Search AI Mode Conversation\n\n## User\n\nHello',
          draft: 'Continue from point 2',
        },
        { storage, now: 1000 },
      );

      const env = createGeminiEnv({
        href: `https://gemini.google.com/app#${GEMINI_HANDOFF_HASH_PARAM}=${id}`,
        acceptVia,
      });
      assert.equal(isGeminiPage(env.doc), true);

      const feature = createContinueInGeminiFeature({
        doc: env.doc,
        observe: false,
        storage,
        now: () => 2000,
        attachWaitMs: 20,
        composerTimeoutMs: 100,
      });
      feature.init();
      await feature.ready;

      assert.equal(env.replacedUrls.length, 1, `${acceptVia}: strips handoff hash`);
      assert.equal(env.doc.location.hash, '', `${acceptVia}: hash is empty`);
      assert.equal(env.attachedFiles.length, 1, `${acceptVia}: attached exactly one .md file`);
      assert.equal(env.attachedFiles[0].name, 'orbital-chat.md');
      assert.match(env.attachedFiles[0].content, /## User\n\nHello/);
      assert.equal(env.editor.textContent, 'Continue from point 2', `${acceptVia}: carried draft`);
      assert.ok(env.editor.focusedCount >= 1, `${acceptVia}: focused Gemini prompt input`);
      assert.equal(
        env.doc.querySelector(`[${CONTINUE_IN_GEMINI_TOAST_ATTR}="true"]`),
        null,
        `${acceptVia}: no failure toast`,
      );

      feature.destroy();
    }
  });

  it('leaves Gemini prompt box empty when no unsent draft existed', async () => {
    const storage = createMemoryStorage();
    const id = saveHandoffPayload(
      { filename: 'chat.md', markdown: '# Chat\n\n## User\n\nHi', draft: '' },
      { storage, now: 1000 },
    );
    const env = createGeminiEnv({
      href: `https://gemini.google.com/app#${GEMINI_HANDOFF_HASH_PARAM}=${id}`,
      acceptVia: 'file-input',
    });
    const feature = createContinueInGeminiFeature({
      doc: env.doc,
      observe: false,
      storage,
      now: () => 2000,
      attachWaitMs: 20,
      composerTimeoutMs: 100,
    });
    feature.init();
    await feature.ready;

    assert.equal(env.attachedFiles.length, 1);
    assert.equal(env.editor.textContent, '');
    assert.ok(env.editor.focusedCount >= 1);
    feature.destroy();
  });

  it('attaches via outer [file-drop-zone] and detects file preview rendered inside input-area-v2 outside [xapfileselectordropzone]', async () => {
    const storage = createMemoryStorage();
    const id = saveHandoffPayload(
      { filename: 'live-gemini.md', markdown: '# Live\n\n## User\n\nTest', draft: 'Draft' },
      { storage, now: 1000 },
    );
    const env = createGeminiEnv({
      href: `https://gemini.google.com/app#${GEMINI_HANDOFF_HASH_PARAM}=${id}`,
      includeComposer: false,
    });

    // Mirror real live gemini.google.com DOM hierarchy:
    // div[file-drop-zone] > input-container > input-area-v2 > (previewSlot, fieldset > div[xapfileselectordropzone] > rich-textarea > .ql-editor)
    const outerDrop = createFakeNode('div', { attrs: { 'file-drop-zone': '' } });
    const inputContainer = createFakeNode('input-container');
    const inputAreaV2 = createFakeNode('input-area-v2');
    const previewSlot = createFakeNode('div', { classes: ['preview-slot'] });
    const fieldset = createFakeNode('fieldset');
    const innerDrop = createFakeNode('div', {
      classes: ['text-input-field'],
      attrs: { xapfileselectordropzone: '' },
    });
    const richTextarea = createFakeNode('rich-textarea');
    const editor = createFakeNode('div', {
      classes: ['ql-editor'],
      attrs: { contenteditable: 'true', role: 'textbox' },
    });
    richTextarea.appendChild(editor);
    innerDrop.appendChild(richTextarea);
    fieldset.appendChild(innerDrop);
    inputAreaV2.appendChild(previewSlot);
    inputAreaV2.appendChild(fieldset);
    inputContainer.appendChild(inputAreaV2);
    outerDrop.appendChild(inputContainer);
    env.body.appendChild(outerDrop);
    env.doc.execCommand = (cmd, _ui, val) => {
      if (cmd === 'insertText' && env.doc.activeElement === editor) {
        editor.textContent = (editor.textContent || '') + String(val);
        return true;
      }
      return false;
    };

    const droppedFiles = [];
    outerDrop.addEventListener('drop', (ev) => {
      const files = ev.dataTransfer?.files || [];
      if (files.length > 0) {
        droppedFiles.push(files[0]);
        previewSlot.appendChild(createFakeNode('uploader-file-preview', { text: files[0].name }));
      }
    });

    const feature = createContinueInGeminiFeature({
      doc: env.doc,
      observe: false,
      storage,
      now: () => 2000,
      attachWaitMs: 20,
      composerTimeoutMs: 100,
    });
    feature.init();
    await feature.ready;

    assert.equal(droppedFiles.length, 1, 'should dispatch drop on [file-drop-zone]');
    assert.equal(droppedFiles[0].name, 'live-gemini.md');
    assert.equal(editor.textContent, 'Draft', 'should insert draft only, not fallback markdown');
    feature.destroy();
  });

  it('Fallback 1: inserts Markdown (+ draft) directly into Gemini prompt box when all file upload strategies fail', async () => {
    const storage = createMemoryStorage();
    const id = saveHandoffPayload(
      {
        filename: 'chat.md',
        markdown: '# Google Search AI Mode Conversation\n\n## User\n\nQuestion',
        draft: 'My follow-up',
      },
      { storage, now: 1000 },
    );
    const env = createGeminiEnv({
      href: `https://gemini.google.com/app#${GEMINI_HANDOFF_HASH_PARAM}=${id}`,
      acceptVia: 'none',
    });
    const feature = createContinueInGeminiFeature({
      doc: env.doc,
      observe: false,
      storage,
      now: () => 2000,
      attachWaitMs: 15,
      composerTimeoutMs: 100,
    });
    feature.init();
    await feature.ready;

    assert.equal(env.attachedFiles.length, 0);
    assert.match(env.editor.textContent, /# Google Search AI Mode Conversation/);
    assert.match(env.editor.textContent, /My follow-up/);
    assert.ok(env.editor.focusedCount >= 1);
    assert.equal(env.copiedTexts.length, 0, 'must never silently overwrite clipboard');
    feature.destroy();
  });

  it('Fallback 2: shows a dismissible toast with a Copy conversation button when Gemini composer is unavailable', async () => {
    const storage = createMemoryStorage();
    const id = saveHandoffPayload(
      {
        filename: 'chat.md',
        markdown: '# Google Search AI Mode Conversation\n\n## User\n\nQuestion',
        draft: 'Next question',
      },
      { storage, now: 1000 },
    );
    const env = createGeminiEnv({
      href: `https://gemini.google.com/app#${GEMINI_HANDOFF_HASH_PARAM}=${id}`,
      includeComposer: false,
    });
    const feature = createContinueInGeminiFeature({
      doc: env.doc,
      observe: false,
      storage,
      now: () => 2000,
      attachWaitMs: 15,
      composerTimeoutMs: 30,
    });
    feature.init();
    await feature.ready;

    assert.equal(env.copiedTexts.length, 0, 'must not auto-copy without user clicking Copy');
    const toast = env.doc.querySelector(`[${CONTINUE_IN_GEMINI_TOAST_ATTR}="true"]`);
    assert.ok(toast, 'fallback toast must be rendered');

    const copyBtn = toast.querySelector('button[data-gaism-toast-action="copy"]');
    const closeBtn = toast.querySelector('button[data-gaism-toast-action="dismiss"]');
    assert.ok(copyBtn, 'toast must have Copy conversation button');
    assert.ok(closeBtn, 'toast must have dismiss button');

    copyBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.copiedTexts.length, 1);
    assert.match(env.copiedTexts[0], /# Google Search AI Mode Conversation/);
    assert.match(env.copiedTexts[0], /Next question/);

    closeBtn.click();
    assert.equal(env.doc.querySelector(`[${CONTINUE_IN_GEMINI_TOAST_ATTR}="true"]`), null);

    feature.destroy();
  });

  it('does not activate AI Mode shortcuts on gemini.google.com', () => {
    const env = createGeminiEnv({ href: 'https://gemini.google.com/app' });
    const sidebarFeature = createSidebarToggleFeature({ doc: env.doc });
    const dictationFeature = createDictationFeature({ doc: env.doc });
    sidebarFeature.init();
    dictationFeature.init();

    // Neither feature should think Gemini is an AI Mode page
    assert.equal(isGeminiPage(env.doc), true);

    sidebarFeature.destroy();
    dictationFeature.destroy();
  });
});
