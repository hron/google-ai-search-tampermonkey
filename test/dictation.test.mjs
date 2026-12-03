import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DICTATION_FEATURE_ID,
  createDictationFeature,
  findDictationButton,
} from '../src/features/dictation.js';

function createFakeNode(
  tag,
  { attrs = {}, classes = [], textContent = '', disabled = false, hidden = false } = {},
) {
  const children = [];
  const classSet = new Set(classes);
  const attrMap = new Map(Object.entries(attrs));
  const listeners = new Map();

  const el = {
    tagName: tag.toUpperCase(),
    children,
    parentElement: null,
    ownerDocument: null,
    textContent,
    disabled,
    hidden,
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
    setAttribute(k, v) {
      attrMap.set(k, String(v));
      if (k === 'disabled') el.disabled = true;
      if (k === 'hidden') el.hidden = true;
    },
    getAttribute(k) {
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
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = el;
      if (el.ownerDocument) setOwnerDocDeep(child, el.ownerDocument);
      children.push(child);
      return child;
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
      const targetEvent = { target: el, ...event };
      for (const fn of listeners.get(targetEvent.type) ?? []) {
        fn(targetEvent);
      }
      return targetEvent;
    },
    click() {
      el.clickedCount += 1;
      el.dispatchEvent(createFakeEvent('click', { target: el }));
    },
    matches(selector) {
      return matchesSelectorList(el, selector);
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (cur.matches && cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(selector) {
      return el.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        for (const child of node.children) {
          if (matchesSelectorList(child, selector)) {
            results.push(child);
          }
          visit(child);
        }
      };
      visit(el);
      return results;
    },
  };

  return el;
}

function setOwnerDocDeep(node, doc) {
  node.ownerDocument = doc;
  for (const child of node.children) {
    setOwnerDocDeep(child, doc);
  }
}

function matchesSimple(el, token) {
  if (!el) return false;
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

function matchesCompoundDescendant(el, selector) {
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
    .some((part) => matchesCompoundDescendant(el, part));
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

function createFakeDictationEnv({
  search = '?udm=50&q=test',
  aiModeDom = true,
  inputPlateXid = 'aim-mars-input-plate',
  includeMicButton = true,
  micDisabled = false,
  micHidden = false,
  locale = 'en',
  omitDataXid = false,
  scrambleObfuscated = false,
} = {}) {
  const cls = (names) =>
    scrambleObfuscated
      ? names.map((_, i) => `rnd_${i}_${Math.random().toString(36).slice(2, 6)}`)
      : names;

  const winListeners = new Map();
  const html = createFakeNode('html');
  const body = createFakeNode('body');
  html.appendChild(body);

  const inputPlate = createFakeNode('div', {
    attrs: aiModeDom ? { 'data-xid': inputPlateXid } : {},
  });
  const promptInput = createFakeNode('textarea', {
    classes: aiModeDom ? cls(['ITIRGe']) : ['gLFyf'],
    attrs: aiModeDom ? { 'aria-label': 'Ask anything' } : { name: 'q' },
  });
  inputPlate.appendChild(promptInput);

  const micAttrs = {
    'aria-label': locale === 'en' ? 'Microphone' : 'Микрофон',
  };
  if (!omitDataXid) {
    micAttrs['data-xid'] = 'h4gG8';
  }
  const micButton = createFakeNode('button', {
    classes: cls(['uMMzHc', 'vpw7Fc']),
    attrs: micAttrs,
    disabled: micDisabled,
    hidden: micHidden,
  });
  if (micDisabled) {
    micButton.setAttribute('disabled', '');
  }

  if (aiModeDom && includeMicButton) {
    const micWrapper = createFakeNode('div', { classes: cls(['YHsVn']) });
    micWrapper.appendChild(micButton);
    inputPlate.appendChild(micWrapper);
  }
  body.appendChild(inputPlate);

  const defaultView = {
    location: { search, pathname: '/search' },
    addEventListener(type, fn, options) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push({ fn, capture: Boolean(options?.capture ?? options) });
    },
    removeEventListener(type, fn) {
      if (!winListeners.has(type)) return;
      winListeners.set(
        type,
        winListeners.get(type).filter((entry) => entry.fn !== fn),
      );
    },
    dispatchEvent(event) {
      for (const { fn } of winListeners.get(event.type) ?? []) {
        fn(event);
      }
    },
    getComputedStyle(el) {
      return {
        display: el.hidden ? 'none' : 'block',
        visibility: 'visible',
      };
    },
  };

  const doc = {
    activeElement: promptInput,
    documentElement: html,
    body,
    defaultView,
    location: defaultView.location,
    querySelector(sel) {
      return html.querySelector(sel);
    },
    querySelectorAll(sel) {
      return html.querySelectorAll(sel);
    },
  };

  setOwnerDocDeep(html, doc);

  const dispatchKey = (type, props) => {
    const ev = createFakeEvent(type, props);
    defaultView.dispatchEvent(ev);
    return ev;
  };

  return {
    doc,
    body,
    inputPlate,
    promptInput,
    micButton,
    dispatchKey,
  };
}

describe('dictation feature (Ctrl+M)', () => {
  it('does nothing on Ctrl+M when not on an AI Mode page', () => {
    const env = createFakeDictationEnv({ search: '?q=weather', aiModeDom: false });
    const feature = createDictationFeature({ doc: env.doc });
    assert.equal(feature.id, DICTATION_FEATURE_ID);
    feature.init();

    const ev = env.dispatchKey('keydown', { key: 'm', code: 'KeyM', ctrlKey: true, target: env.promptInput });
    assert.equal(ev.defaultPrevented, false);
    assert.equal(env.micButton.clickedCount, 0);

    feature.destroy();
  });

  it('clicks the Microphone button on Ctrl+M in both zero-state and mars input plates', () => {
    for (const inputPlateXid of ['aim-zero-state-input-plate', 'aim-mars-input-plate']) {
      const env = createFakeDictationEnv({ inputPlateXid });
      const feature = createDictationFeature({ doc: env.doc });
      feature.init();

      const ev = env.dispatchKey('keydown', { key: 'm', code: 'KeyM', ctrlKey: true, target: env.promptInput });
      assert.equal(ev.defaultPrevented, true, `${inputPlateXid}: preventDefault`);
      assert.equal(ev.propagationStopped, true, `${inputPlateXid}: stopPropagation`);
      assert.equal(ev.immediatePropagationStopped, true, `${inputPlateXid}: stopImmediatePropagation`);
      assert.equal(env.micButton.clickedCount, 1, `${inputPlateXid}: mic button clicked`);

      feature.destroy();
    }
  });

  it('supports non-Latin keyboard layouts (code KeyM), uppercase M, non-English locales, and scrambled classes', () => {
    for (const locale of ['en', 'ru']) {
      const env = createFakeDictationEnv({ locale, scrambleObfuscated: true });
      const feature = createDictationFeature({ doc: env.doc });
      feature.init();

      // Cyrillic layout where key is 'ь' and physical code is 'KeyM'
      const layoutEv = env.dispatchKey('keydown', { key: 'ь', code: 'KeyM', ctrlKey: true, target: env.promptInput });
      assert.equal(layoutEv.defaultPrevented, true, `${locale}: Ctrl+KeyM triggers dictation`);
      assert.equal(env.micButton.clickedCount, 1);

      // CapsLock active (key: 'M', shiftKey: false)
      const capsEv = env.dispatchKey('keydown', { key: 'M', code: 'KeyM', ctrlKey: true, target: env.body });
      assert.equal(capsEv.defaultPrevented, true, `${locale}: Ctrl+M triggers dictation from body`);
      assert.equal(env.micButton.clickedCount, 2);

      feature.destroy();
    }
  });

  it('falls back to aria-label="Microphone" when data-xid is absent', () => {
    const env = createFakeDictationEnv({ omitDataXid: true, scrambleObfuscated: true });
    const feature = createDictationFeature({ doc: env.doc });
    feature.init();

    const ev = env.dispatchKey('keydown', { key: 'm', code: 'KeyM', ctrlKey: true, target: env.promptInput });
    assert.equal(ev.defaultPrevented, true);
    assert.equal(env.micButton.clickedCount, 1);

    feature.destroy();
  });

  it('ignores extra modifiers (Ctrl+Shift+M, Ctrl+Alt+M, Ctrl+Meta+M, Cmd+M), plain m, and IME composition', () => {
    const env = createFakeDictationEnv();
    const feature = createDictationFeature({ doc: env.doc });
    feature.init();

    for (const props of [
      { key: 'm', code: 'KeyM' },
      { key: 'M', code: 'KeyM', ctrlKey: true, shiftKey: true },
      { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true },
      { key: 'm', code: 'KeyM', ctrlKey: true, metaKey: true },
      { key: 'm', code: 'KeyM', metaKey: true },
      { key: 'm', code: 'KeyM', altKey: true },
      { key: 'm', code: 'KeyM', ctrlKey: true, isComposing: true },
      { key: 'm', code: 'KeyM', ctrlKey: true, keyCode: 229 },
    ]) {
      const ev = env.dispatchKey('keydown', { target: env.promptInput, ...props });
      assert.equal(ev.defaultPrevented, false, `must not intercept ${JSON.stringify(props)}`);
    }

    assert.equal(env.micButton.clickedCount, 0);
    feature.destroy();
  });

  it('consumes repeat keydowns while Ctrl+M is held without clicking again', () => {
    const env = createFakeDictationEnv();
    const feature = createDictationFeature({ doc: env.doc });
    feature.init();

    const first = env.dispatchKey('keydown', { key: 'm', code: 'KeyM', ctrlKey: true, repeat: false });
    assert.equal(first.defaultPrevented, true);
    assert.equal(env.micButton.clickedCount, 1);

    const repeated = env.dispatchKey('keydown', { key: 'm', code: 'KeyM', ctrlKey: true, repeat: true });
    assert.equal(repeated.defaultPrevented, true, 'repeat must still be prevented');
    assert.equal(env.micButton.clickedCount, 1, 'repeat must not click microphone again');

    feature.destroy();
  });

  it('does not intercept Ctrl+M when no visible enabled microphone button exists', () => {
    for (const opts of [
      { includeMicButton: false },
      { micDisabled: true },
      { micHidden: true },
    ]) {
      const env = createFakeDictationEnv(opts);
      const feature = createDictationFeature({ doc: env.doc });
      feature.init();

      assert.equal(findDictationButton(env.doc), null);
      const ev = env.dispatchKey('keydown', { key: 'm', code: 'KeyM', ctrlKey: true, target: env.promptInput });
      assert.equal(ev.defaultPrevented, false);

      feature.destroy();
    }
  });

  it('skips zero-size hidden microphone buttons in favor of the visible one', () => {
    const env = createFakeDictationEnv({ inputPlateXid: 'aim-mars-input-plate' });
    env.micButton.getBoundingClientRect = () => ({ width: 36, height: 36 });

    const zeroStatePlate = createFakeNode('div', {
      attrs: { 'data-xid': 'aim-zero-state-input-plate' },
    });
    const collapsedMic = createFakeNode('button', {
      attrs: { 'aria-label': 'Microphone', 'data-xid': 'h4gG8' },
    });
    collapsedMic.getBoundingClientRect = () => ({ width: 0, height: 0 });
    zeroStatePlate.appendChild(collapsedMic);
    env.body.children.unshift(zeroStatePlate);
    zeroStatePlate.parentElement = env.body;
    setOwnerDocDeep(zeroStatePlate, env.doc);

    assert.equal(findDictationButton(env.doc), env.micButton);
  });

  it('removes its keydown listener on destroy()', () => {
    const env = createFakeDictationEnv();
    const feature = createDictationFeature({ doc: env.doc });
    feature.init();
    feature.destroy();

    const ev = env.dispatchKey('keydown', { key: 'm', code: 'KeyM', ctrlKey: true, target: env.promptInput });
    assert.equal(ev.defaultPrevented, false);
    assert.equal(env.micButton.clickedCount, 0);
  });
});
