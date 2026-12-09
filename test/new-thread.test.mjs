import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  NEW_THREAD_FEATURE_ID,
  createNewThreadFeature,
  findNewThreadButton,
} from '../src/features/new-thread.js';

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
    focusedCount: 0,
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
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) {
        children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    },
    remove() {
      if (el.parentElement) {
        el.parentElement.removeChild(el);
      }
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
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
    focus() {
      el.focusedCount += 1;
      if (el.ownerDocument) {
        el.ownerDocument.activeElement = el;
      }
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
  if (rest.includes(':not([type="hidden"])')) {
    if (el.getAttribute('type') === 'hidden') return false;
    rest = rest.replace(':not([type="hidden"])', '');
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

function createFakeNewThreadEnv({
  search = '?udm=50&q=test',
  aiModeDom = true,
  includeRail = true,
  includeOpenSidebarBtn = true,
  includeCollapsedNewThreadBtn = true,
  newThreadDisabled = false,
  newThreadAriaDisabled = false,
  locale = 'en',
  scrambleObfuscated = false,
  asyncSidebarMount = false,
  asyncExitSearch = false,
} = {}) {
  const cls = (names) =>
    scrambleObfuscated
      ? names.map((_, i) => `rnd_${i}_${Math.random().toString(36).slice(2, 6)}`)
      : names;

  const winListeners = new Map();
  const observers = [];

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.connected = false;
    }
    observe() {
      this.connected = true;
      if (!observers.includes(this)) observers.push(this);
    }
    disconnect() {
      this.connected = false;
    }
  }

  function notifyMutations() {
    for (const obs of [...observers]) {
      if (obs.connected) {
        obs.cb([]);
      }
    }
  }

  const html = createFakeNode('html');
  const body = createFakeNode('body');
  html.appendChild(body);

  const inputPlate = createFakeNode('div', {
    attrs: aiModeDom ? { 'data-xid': 'aim-mars-input-plate' } : {},
  });
  const promptInput = createFakeNode('textarea', {
    classes: aiModeDom ? cls(['ITIRGe']) : ['gLFyf'],
    attrs: aiModeDom ? { 'aria-label': 'Ask anything' } : { name: 'q' },
  });
  inputPlate.appendChild(promptInput);
  body.appendChild(inputPlate);

  const rail = createFakeNode('div', { classes: ['collapsed-rail'] });
  const openAttrs = {
    'aria-label': locale === 'en' ? 'Open sidebar' : 'Открыть боковую панель',
  };
  if (!scrambleObfuscated || locale !== 'en') {
    openAttrs.jsname = 'JIu0P';
  }
  const openSidebarBtn = createFakeNode('button', {
    classes: cls(['ONx74b']),
    attrs: openAttrs,
  });

  const collapsedNewAttrs = {
    'aria-label': locale === 'en' ? 'New thread' : 'Новая ветка',
    title: locale === 'en' ? 'New thread' : 'Новая ветка',
  };
  if (!scrambleObfuscated) {
    collapsedNewAttrs.jsname = 'gGP3ve';
  }
  if (newThreadAriaDisabled) {
    collapsedNewAttrs['aria-disabled'] = 'true';
  }
  const collapsedNewThreadBtn = createFakeNode('button', {
    classes: cls(['UTNPFf']),
    attrs: collapsedNewAttrs,
    disabled: newThreadDisabled,
  });
  if (newThreadDisabled) {
    collapsedNewThreadBtn.setAttribute('disabled', '');
  }

  if (aiModeDom && includeRail) {
    if (includeOpenSidebarBtn) rail.appendChild(openSidebarBtn);
    if (includeCollapsedNewThreadBtn) rail.appendChild(collapsedNewThreadBtn);
    body.appendChild(rail);
  }

  let sidebarState = null;

  const defaultView = {
    location: { search, pathname: '/search' },
    MutationObserver: FakeMutationObserver,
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

  function closeSidebar() {
    if (sidebarState) {
      sidebarState.nav.remove();
      sidebarState = null;
    }
    rail.hidden = false;
    if (aiModeDom && includeRail && includeOpenSidebarBtn && !rail.children.includes(openSidebarBtn)) {
      rail.children.unshift(openSidebarBtn);
      openSidebarBtn.parentElement = rail;
      openSidebarBtn.ownerDocument = doc;
    }
    notifyMutations();
  }

  function mountSidebar({ inSearchMode = false, sidebarNewDisabled = newThreadDisabled } = {}) {
    if (sidebarState) closeSidebar();
    openSidebarBtn.remove();
    rail.hidden = true;

    const nav = createFakeNode('div', {
      classes: cls(['ho072b', 'j2vKLc']),
      attrs: {
        role: 'navigation',
        'data-xid': scrambleObfuscated ? 'SCRAMBLED' : 'BVEPif',
        'aria-label': locale === 'en' ? 'AI Mode history' : 'История режима ИИ',
      },
    });

    const closeSidebarBtn = createFakeNode('button', {
      classes: cls(['OxKcRe']),
      attrs: {
        'aria-label': locale === 'en' ? 'Close sidebar' : 'Закрыть боковую панель',
      },
      textContent: '✕',
    });
    closeSidebarBtn.addEventListener('click', closeSidebar);
    nav.appendChild(closeSidebarBtn);

    const headerSlot = createFakeNode('div');
    nav.appendChild(headerSlot);

    const listRoot = createFakeNode('div', {
      attrs: { 'data-xid': 'threads-list-root', role: 'list' },
    });
    const threadBtn = createFakeNode('button', {
      attrs: { 'data-thread-id': 'thread-1', 'aria-label': 'New thread tips, 1 of 1' },
      textContent: 'New thread tips',
    });
    listRoot.appendChild(threadBtn);
    nav.appendChild(listRoot);
    body.appendChild(nav);

    const state = {
      nav,
      closeSidebarBtn,
      headerSlot,
      newThreadBtn: null,
      searchThreadsBtn: null,
      exitSearchBtn: null,
      searchInput: null,
      clearBtn: null,
      threadBtn,
      showDefaultHeader,
      showSearchHeader,
    };

    function showDefaultHeader() {
      headerSlot.children.length = 0;
      state.exitSearchBtn = null;
      state.searchInput = null;
      state.clearBtn = null;

      const actionBar = createFakeNode('div', { classes: cls(['FBq0Sd']) });
      const newAttrs = {
        jsaction: scrambleObfuscated ? 'click:new_scrambled' : 'click:&KJJZid_b|WIC9ce',
      };
      if (newThreadAriaDisabled) {
        newAttrs['aria-disabled'] = 'true';
      }
      const newBtn = createFakeNode('button', {
        classes: cls(['L9tyXb']),
        attrs: newAttrs,
        textContent: locale === 'en' ? 'New thread' : 'Новая ветка',
        disabled: sidebarNewDisabled,
      });
      if (sidebarNewDisabled) {
        newBtn.setAttribute('disabled', '');
      }

      const searchBtn = createFakeNode('button', {
        classes: cls(['L9tyXb']),
        attrs: { jsaction: scrambleObfuscated ? 'click:search_scrambled' : 'click:&KJJZid_b|MR4M8b' },
        textContent: locale === 'en' ? 'Search threads' : 'Поиск веток',
      });
      searchBtn.addEventListener('click', showSearchHeader);

      actionBar.appendChild(newBtn);
      actionBar.appendChild(searchBtn);
      headerSlot.appendChild(actionBar);

      state.newThreadBtn = newBtn;
      state.searchThreadsBtn = searchBtn;
      notifyMutations();
    }

    function showSearchHeader() {
      headerSlot.children.length = 0;
      state.newThreadBtn = null;
      state.searchThreadsBtn = null;

      const searchBar = createFakeNode('div', { classes: cls(['uTGOrc']) });
      const exitBtn = createFakeNode('button', {
        classes: cls(['Amkkpc']),
        attrs: { 'aria-label': locale === 'en' ? 'Exit search' : 'Выйти из поиска' },
        textContent: '←',
      });
      exitBtn.addEventListener('click', () => {
        if (asyncExitSearch) {
          setTimeout(showDefaultHeader, 10);
        } else {
          showDefaultHeader();
        }
      });

      const searchInput = createFakeNode('input', {
        classes: cls(['LudIE']),
        attrs: { type: 'text', placeholder: locale === 'en' ? 'Search threads' : 'Поиск веток' },
      });
      const clearBtn = createFakeNode('button', {
        classes: cls(['Amkkpc']),
        attrs: { 'aria-label': locale === 'en' ? 'Clear text' : 'Очистить' },
        textContent: '✕',
      });

      searchBar.appendChild(exitBtn);
      searchBar.appendChild(searchInput);
      searchBar.appendChild(clearBtn);
      headerSlot.appendChild(searchBar);

      state.exitSearchBtn = exitBtn;
      state.searchInput = searchInput;
      state.clearBtn = clearBtn;
      notifyMutations();
    }

    if (inSearchMode) {
      showSearchHeader();
    } else {
      showDefaultHeader();
    }

    sidebarState = state;
    notifyMutations();
    return state;
  }

  openSidebarBtn.addEventListener('click', () => {
    if (asyncSidebarMount) {
      setTimeout(() => mountSidebar({ inSearchMode: false }), 10);
    } else {
      mountSidebar({ inSearchMode: false });
    }
  });

  const dispatchKey = (type, props) => {
    const ev = createFakeEvent(type, props);
    defaultView.dispatchEvent(ev);
    return ev;
  };

  return {
    doc,
    body,
    rail,
    promptInput,
    openSidebarBtn,
    collapsedNewThreadBtn,
    mountSidebar,
    closeSidebar,
    getSidebar: () => sidebarState,
    dispatchKey,
    observers,
  };
}

describe('new-thread feature (Ctrl+Shift+O)', () => {
  it('does nothing on Ctrl+Shift+O when not on an AI Mode page', () => {
    const env = createFakeNewThreadEnv({ search: '?q=weather', aiModeDom: false });
    const feature = createNewThreadFeature({ doc: env.doc });
    assert.equal(feature.id, NEW_THREAD_FEATURE_ID);
    feature.init();

    const ev = env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      target: env.promptInput,
    });
    assert.equal(ev.defaultPrevented, false);
    assert.equal(env.collapsedNewThreadBtn.clickedCount, 0);

    feature.destroy();
  });

  it('clicks the collapsed rail New thread button on Ctrl+Shift+O and Cmd+Shift+O while prompt input is focused', () => {
    const env = createFakeNewThreadEnv();
    const feature = createNewThreadFeature({ doc: env.doc });
    feature.init();

    const ctrlEv = env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      target: env.promptInput,
    });
    assert.equal(ctrlEv.defaultPrevented, true);
    assert.equal(ctrlEv.propagationStopped, true);
    assert.equal(ctrlEv.immediatePropagationStopped, true);
    assert.equal(env.collapsedNewThreadBtn.clickedCount, 1);

    // Works from body as well, and supports Cmd+Shift+O
    env.doc.activeElement = env.body;
    const cmdEv = env.dispatchKey('keydown', {
      key: 'o',
      code: 'KeyO',
      metaKey: true,
      shiftKey: true,
      target: env.body,
    });
    assert.equal(cmdEv.defaultPrevented, true);
    assert.equal(env.collapsedNewThreadBtn.clickedCount, 2);

    feature.destroy();
  });

  it('clicks the expanded sidebar New thread button when sidebar is open (ignoring hidden collapsed rail button and thread list)', () => {
    const env = createFakeNewThreadEnv();
    const sidebar = env.mountSidebar({ inSearchMode: false });
    const feature = createNewThreadFeature({ doc: env.doc });
    feature.init();

    assert.equal(findNewThreadButton(env.doc), sidebar.newThreadBtn);
    const ev = env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      target: env.promptInput,
    });
    assert.equal(ev.defaultPrevented, true);
    assert.equal(sidebar.newThreadBtn.clickedCount, 1);
    assert.equal(env.collapsedNewThreadBtn.clickedCount, 0);
    assert.equal(sidebar.threadBtn.clickedCount, 0);

    feature.destroy();
  });

  it('works while sidebar is in Search threads mode (both sync and async exit)', async () => {
    for (const asyncExitSearch of [false, true]) {
      const env = createFakeNewThreadEnv({ asyncExitSearch });
      const sidebar = env.mountSidebar({ inSearchMode: true });
      env.doc.activeElement = sidebar.searchInput;
      const feature = createNewThreadFeature({ doc: env.doc });
      feature.init();

      const exitBtn = sidebar.exitSearchBtn;
      const ev = env.dispatchKey('keydown', {
        key: 'O',
        code: 'KeyO',
        ctrlKey: true,
        shiftKey: true,
        target: sidebar.searchInput,
      });
      assert.equal(ev.defaultPrevented, true, `async=${asyncExitSearch}: must prevent default`);
      assert.equal(exitBtn.clickedCount, 1, `async=${asyncExitSearch}: must click Exit search`);

      if (asyncExitSearch) {
        await new Promise((r) => setTimeout(r, 30));
      }

      assert.ok(sidebar.newThreadBtn, `async=${asyncExitSearch}: default header mounted`);
      assert.equal(sidebar.newThreadBtn.clickedCount, 1, `async=${asyncExitSearch}: New thread clicked`);
      assert.equal(
        env.observers.some((o) => o.connected),
        false,
        `async=${asyncExitSearch}: observer disconnected after completion`,
      );

      feature.destroy();
    }
  });

  it('falls back to opening sidebar and clicking New thread when collapsed rail omits New thread button (narrow viewport)', async () => {
    const env = createFakeNewThreadEnv({
      includeCollapsedNewThreadBtn: false,
      asyncSidebarMount: true,
    });
    const feature = createNewThreadFeature({ doc: env.doc });
    feature.init();

    const ev = env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      target: env.promptInput,
    });
    assert.equal(ev.defaultPrevented, true);
    assert.equal(env.openSidebarBtn.clickedCount, 1);

    await new Promise((r) => setTimeout(r, 30));
    const sidebar = env.getSidebar();
    assert.ok(sidebar);
    assert.equal(sidebar.newThreadBtn.clickedCount, 1);

    feature.destroy();
  });

  it('supports non-Latin keyboard layouts (code KeyO), non-English locales, and scrambled classes/jsaction/jsname', () => {
    for (const locale of ['en', 'ru']) {
      // Collapsed rail
      const env = createFakeNewThreadEnv({ locale, scrambleObfuscated: true });
      const feature = createNewThreadFeature({ doc: env.doc });
      feature.init();

      const railEv = env.dispatchKey('keydown', {
        key: 'Щ',
        code: 'KeyO',
        ctrlKey: true,
        shiftKey: true,
        target: env.promptInput,
      });
      assert.equal(railEv.defaultPrevented, true, `${locale} collapsed: Ctrl+Shift+KeyO triggers New thread`);
      assert.equal(env.collapsedNewThreadBtn.clickedCount, 1);

      // Expanded sidebar
      const sidebar = env.mountSidebar({ inSearchMode: false });
      const sidebarEv = env.dispatchKey('keydown', {
        key: 'Щ',
        code: 'KeyO',
        ctrlKey: true,
        shiftKey: true,
        target: env.promptInput,
      });
      assert.equal(sidebarEv.defaultPrevented, true, `${locale} expanded: Ctrl+Shift+KeyO triggers New thread`);
      assert.equal(sidebar.newThreadBtn.clickedCount, 1);

      feature.destroy();
    }
  });

  it('ignores non-matching modifiers (Ctrl+O, Cmd+O, Shift+O, Ctrl+Alt+Shift+O, Ctrl+Meta+Shift+O), plain o, and IME composition', () => {
    const env = createFakeNewThreadEnv();
    const feature = createNewThreadFeature({ doc: env.doc });
    feature.init();

    for (const props of [
      { key: 'o', code: 'KeyO' },
      { key: 'O', code: 'KeyO', shiftKey: true },
      { key: 'o', code: 'KeyO', ctrlKey: true },
      { key: 'o', code: 'KeyO', metaKey: true },
      { key: 'O', code: 'KeyO', ctrlKey: true, shiftKey: true, altKey: true },
      { key: 'O', code: 'KeyO', ctrlKey: true, shiftKey: true, metaKey: true },
      { key: 'O', code: 'KeyO', altKey: true, shiftKey: true },
      { key: 'O', code: 'KeyO', ctrlKey: true, shiftKey: true, isComposing: true },
      { key: 'O', code: 'KeyO', ctrlKey: true, shiftKey: true, keyCode: 229 },
    ]) {
      const ev = env.dispatchKey('keydown', { target: env.promptInput, ...props });
      assert.equal(ev.defaultPrevented, false, `must not intercept ${JSON.stringify(props)}`);
    }

    assert.equal(env.collapsedNewThreadBtn.clickedCount, 0);
    feature.destroy();
  });

  it('consumes repeat keydowns while Ctrl+Shift+O is held without clicking again', () => {
    const env = createFakeNewThreadEnv();
    const feature = createNewThreadFeature({ doc: env.doc });
    feature.init();

    const first = env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      repeat: false,
    });
    assert.equal(first.defaultPrevented, true);
    assert.equal(env.collapsedNewThreadBtn.clickedCount, 1);

    const repeated = env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      repeat: true,
    });
    assert.equal(repeated.defaultPrevented, true, 'repeat must still be prevented so browser shortcut does not fire');
    assert.equal(env.collapsedNewThreadBtn.clickedCount, 1, 'repeat must not click New thread again');

    feature.destroy();
  });

  it('prevents Firefox bookmark shortcut and focuses prompt without clicking when visible New thread button is disabled (zero-state)', () => {
    for (const opts of [{ newThreadDisabled: true }, { newThreadAriaDisabled: true }]) {
      const env = createFakeNewThreadEnv(opts);
      env.doc.activeElement = env.body;
      const feature = createNewThreadFeature({ doc: env.doc });
      feature.init();

      assert.equal(findNewThreadButton(env.doc), null);
      const ev = env.dispatchKey('keydown', {
        key: 'O',
        code: 'KeyO',
        ctrlKey: true,
        shiftKey: true,
        target: env.body,
      });
      assert.equal(ev.defaultPrevented, true, 'must prevent Firefox bookmark shortcut on zero-state');
      assert.equal(env.collapsedNewThreadBtn.clickedCount, 0, 'must not click disabled button');
      assert.equal(env.openSidebarBtn.clickedCount, 0, 'must not open sidebar when New thread button is disabled');
      assert.equal(env.doc.activeElement, env.promptInput, 'should focus prompt input');

      feature.destroy();
    }
  });

  it('does not intercept Ctrl+Shift+O when no New thread button or sidebar trigger exists', () => {
    const env = createFakeNewThreadEnv({ includeRail: false });
    const feature = createNewThreadFeature({ doc: env.doc });
    feature.init();

    assert.equal(findNewThreadButton(env.doc), null);
    const ev = env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      target: env.promptInput,
    });
    assert.equal(ev.defaultPrevented, false);

    feature.destroy();
  });

  it('skips zero-size hidden New thread buttons in favor of the visible one', () => {
    const env = createFakeNewThreadEnv();
    env.collapsedNewThreadBtn.getBoundingClientRect = () => ({ width: 36, height: 36 });

    const ghostBtn = createFakeNode('button', {
      attrs: { 'aria-label': 'New thread', jsname: 'gGP3ve' },
    });
    ghostBtn.getBoundingClientRect = () => ({ width: 0, height: 0 });
    env.body.children.unshift(ghostBtn);
    ghostBtn.parentElement = env.body;
    ghostBtn.ownerDocument = env.doc;

    assert.equal(findNewThreadButton(env.doc), env.collapsedNewThreadBtn);
  });

  it('removes its keydown listener and disconnects observer on destroy()', () => {
    const env = createFakeNewThreadEnv({ asyncExitSearch: true });
    const sidebar = env.mountSidebar({ inSearchMode: true });
    const feature = createNewThreadFeature({ doc: env.doc });
    feature.init();

    // Trigger pending async flow, then destroy before it resolves
    env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      target: sidebar.searchInput,
    });
    assert.equal(env.observers.some((o) => o.connected), true);

    feature.destroy();
    assert.equal(env.observers.some((o) => o.connected), false);

    env.closeSidebar();
    const ev = env.dispatchKey('keydown', {
      key: 'O',
      code: 'KeyO',
      ctrlKey: true,
      shiftKey: true,
      target: env.promptInput,
    });
    assert.equal(ev.defaultPrevented, false);
    assert.equal(env.collapsedNewThreadBtn.clickedCount, 0);
  });
});
