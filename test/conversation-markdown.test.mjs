import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildConversationFilename,
  extractConversation,
  formatConversationMarkdown,
  unwrapGoogleRedirectUrl,
} from '../src/lib/conversation-markdown.js';

function createFakeText(text) {
  return {
    nodeType: 3,
    nodeValue: text,
    textContent: text,
    parentElement: null,
    ownerDocument: null,
  };
}

function createFakeElement(
  tag,
  { attrs = {}, classes = [], children = [], hidden = false, style = {} } = {},
) {
  const attrMap = new Map(Object.entries(attrs));
  const classSet = new Set(classes);
  const childNodes = [];
  const elementChildren = [];

  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    parentElement: null,
    ownerDocument: null,
    hidden,
    style,
    childNodes,
    children: elementChildren,
    classList: {
      add(...names) {
        for (const n of names) classSet.add(n);
      },
      contains(name) {
        return classSet.has(name);
      },
      [Symbol.iterator]() {
        return classSet[Symbol.iterator]();
      },
    },
    get className() {
      return Array.from(classSet).join(' ');
    },
    get textContent() {
      return childNodes.map((n) => n.textContent || '').join('');
    },
    getAttribute(name) {
      if (name === 'class') return el.className || null;
      return attrMap.has(name) ? attrMap.get(name) : null;
    },
    setAttribute(name, value) {
      attrMap.set(name, String(value));
      if (name === 'hidden') el.hidden = true;
    },
    hasAttribute(name) {
      return attrMap.has(name);
    },
    appendChild(child) {
      const node = typeof child === 'string' ? createFakeText(child) : child;
      node.parentElement = el;
      if (el.ownerDocument) setOwnerDoc(node, el.ownerDocument);
      childNodes.push(node);
      if (node.nodeType === 1) elementChildren.push(node);
      return node;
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
  };

  for (const child of children) {
    el.appendChild(child);
  }
  return el;
}

function setOwnerDoc(node, doc) {
  node.ownerDocument = doc;
  for (const child of node.childNodes || []) {
    setOwnerDoc(child, doc);
  }
}

function matchesSimple(el, token) {
  let rest = token.trim();
  if (!rest) return false;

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

function createFakeDoc(rootChildren, { href = 'https://www.google.com/search?udm=50&q=orbital' } = {}) {
  const html = createFakeElement('html');
  const body = createFakeElement('body', { children: rootChildren });
  html.appendChild(body);
  const url = new URL(href);
  const defaultView = {
    location: {
      href: url.href,
      search: url.search,
      pathname: url.pathname,
      hostname: url.hostname,
      hash: url.hash,
    },
    getComputedStyle(el) {
      return {
        display: el.hidden || el.style?.display === 'none' ? 'none' : 'block',
        visibility: el.style?.visibility === 'hidden' ? 'hidden' : 'visible',
      };
    },
  };
  const doc = {
    documentElement: html,
    body,
    defaultView,
    location: defaultView.location,
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
  };
  setOwnerDoc(html, doc);
  return doc;
}

describe('unwrapGoogleRedirectUrl', () => {
  it('unwraps google.com/url redirect links and keeps regular http(s) URLs', () => {
    assert.equal(
      unwrapGoogleRedirectUrl('https://www.google.com/url?q=https%3A%2F%2Fnasa.gov%2Forbits&sa=U'),
      'https://nasa.gov/orbits',
    );
    assert.equal(
      unwrapGoogleRedirectUrl('https://www.google.com/url?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1'),
      'https://example.com/a?b=1',
    );
    assert.equal(unwrapGoogleRedirectUrl('https://en.wikipedia.org/wiki/Orbit'), 'https://en.wikipedia.org/wiki/Orbit');
  });

  it('rejects non-http(s) and malformed URLs', () => {
    assert.equal(unwrapGoogleRedirectUrl('javascript:alert(1)'), null);
    assert.equal(unwrapGoogleRedirectUrl('data:text/html,hi'), null);
    assert.equal(unwrapGoogleRedirectUrl(''), null);
    assert.equal(unwrapGoogleRedirectUrl('#section'), null);
  });
});

describe('buildConversationFilename', () => {
  it('slugifies the first user prompt into a readable .md filename', () => {
    assert.equal(
      buildConversationFilename([
        { role: 'user', content: 'Explain Orbital Mechanics & Deep-Space Trajectories!' },
        { role: 'assistant', content: 'Sure...' },
      ]),
      'explain-orbital-mechanics-deep-space-trajectories.md',
    );
  });

  it('truncates overly long prompts cleanly and falls back when empty or non-ASCII', () => {
    const longSlug = buildConversationFilename([
      {
        role: 'user',
        content: 'A very long prompt that should be trimmed cleanly to a sensible filename length without trailing dashes',
      },
    ]);
    assert.ok(longSlug.endsWith('.md'));
    assert.ok(longSlug.length <= 54, `expected <= 54 chars, got ${longSlug.length}: ${longSlug}`);
    assert.ok(!longSlug.includes('-.md'));

    assert.equal(buildConversationFilename([]), 'google-ai-mode-conversation.md');
    assert.equal(
      buildConversationFilename([{ role: 'user', content: '??? !!!' }]),
      'google-ai-mode-conversation.md',
    );
  });
});

describe('extractConversation & formatConversationMarkdown', () => {
  it('extracts multi-turn AI Mode conversations with rich Markdown formatting and strips UI chrome', () => {
    const turnRoot = createFakeElement('div', {
      attrs: { 'data-xid': 'aim-mars-turn-root' },
      children: [
        // Turn 1
        createFakeElement('div', {
          classes: ['turn-wrapper'],
          children: [
            createFakeElement('div', {
              classes: ['ilZyRc', 'R7mRQb'],
              children: [
                createFakeElement('span', { classes: ['Ax52xb'], children: ['Explain Hohmann transfers'] }),
              ],
            }),
            createFakeElement('div', {
              classes: ['ai-response'],
              children: [
                createFakeElement('h2', { children: ['Overview'] }),
                createFakeElement('p', {
                  children: [
                    'A ',
                    createFakeElement('strong', { children: ['Hohmann transfer'] }),
                    ' uses ',
                    createFakeElement('em', { children: ['two impulses'] }),
                    ' and ',
                    createFakeElement('code', { children: ['delta_v'] }),
                    '. ',
                    // Inline citation chip: overlay link + button[data-amic="true"]
                    createFakeElement('span', {
                      classes: ['chip-wrap'],
                      children: [
                        createFakeElement('a', {
                          attrs: {
                            href: 'https://www.google.com/url?q=https%3A%2F%2Fnasa.gov%2Fhohmann',
                            'aria-label': 'NASA Hohmann Guide',
                          },
                        }),
                        createFakeElement('button', {
                          attrs: { 'data-amic': 'true' },
                          children: ['NASA +2'],
                        }),
                      ],
                    }),
                  ],
                }),
                createFakeElement('ul', {
                  children: [
                    createFakeElement('li', { children: ['First burn enters ellipse'] }),
                    createFakeElement('li', {
                      children: [
                        'Second burn circularizes',
                        createFakeElement('ul', {
                          children: [createFakeElement('li', { children: ['At apoapsis'] })],
                        }),
                      ],
                    }),
                  ],
                }),
                createFakeElement('pre', {
                  children: [
                    createFakeElement('code', {
                      classes: ['language-python'],
                      children: ['dv = v2 - v1\nprint(dv)'],
                    }),
                  ],
                }),
                createFakeElement('table', {
                  children: [
                    createFakeElement('thead', {
                      children: [
                        createFakeElement('tr', {
                          children: [
                            createFakeElement('th', { children: ['Burn'] }),
                            createFakeElement('th', { children: ['Location'] }),
                          ],
                        }),
                      ],
                    }),
                    createFakeElement('tbody', {
                      children: [
                        createFakeElement('tr', {
                          children: [
                            createFakeElement('td', { children: ['1st'] }),
                            createFakeElement('td', { children: ['Periapsis'] }),
                          ],
                        }),
                      ],
                    }),
                  ],
                }),
                // UI chrome toolbar that must be stripped
                createFakeElement('div', {
                  attrs: { role: 'toolbar' },
                  children: [
                    createFakeElement('button', { children: ['Copy'] }),
                    createFakeElement('button', { children: ['Share'] }),
                  ],
                }),
                createFakeElement('button', { children: ['Good response'] }),
                createFakeElement('div', { hidden: true, children: ['Hidden accessibility note'] }),
              ],
            }),
          ],
        }),
        // Turn 2
        createFakeElement('div', {
          classes: ['turn-wrapper'],
          children: [
            createFakeElement('div', {
              classes: ['ilZyRc', 'R7mRQb'],
              children: ['Give me a reference link'],
            }),
            createFakeElement('div', {
              children: [
                createFakeElement('p', {
                  children: [
                    'See ',
                    createFakeElement('a', {
                      attrs: { href: 'https://en.wikipedia.org/wiki/Hohmann_transfer_orbit' },
                      children: ['Wikipedia'],
                    }),
                    ' for full derivations.',
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });

    const inputPlate = createFakeElement('div', {
      attrs: { 'data-xid': 'aim-mars-input-plate' },
      children: [createFakeElement('textarea', { children: ['Unsent draft must not be in turns'] })],
    });

    const doc = createFakeDoc([turnRoot, inputPlate]);
    const extracted = extractConversation(doc);

    assert.equal(extracted.turns.length, 4);
    assert.deepEqual(extracted.turns[0], { role: 'user', content: 'Explain Hohmann transfers' });
    assert.equal(extracted.turns[1].role, 'assistant');
    assert.match(extracted.turns[1].content, /### Overview/);
    assert.match(extracted.turns[1].content, /A \*\*Hohmann transfer\*\* uses \*two impulses\* and `delta_v`\./);
    assert.doesNotMatch(extracted.turns[1].content, /NASA \+2/);
    assert.doesNotMatch(extracted.turns[1].content, /Good response/);
    assert.doesNotMatch(extracted.turns[1].content, /Hidden accessibility note/);
    assert.doesNotMatch(extracted.turns[1].content, /Copy/);
    assert.match(extracted.turns[1].content, /- First burn enters ellipse\n- Second burn circularizes\n  - At apoapsis/);
    assert.match(extracted.turns[1].content, /```python\ndv = v2 - v1\nprint\(dv\)\n```/);
    assert.match(extracted.turns[1].content, /\| Burn \| Location \|\n\| --- \| --- \|\n\| 1st \| Periapsis \|/);

    assert.deepEqual(extracted.turns[2], { role: 'user', content: 'Give me a reference link' });
    assert.equal(
      extracted.turns[3].content,
      'See [Wikipedia](https://en.wikipedia.org/wiki/Hohmann_transfer_orbit) for full derivations.',
    );

    // Sources should include both unwrapped citation overlay URL and prose link, deduplicated
    assert.deepEqual(extracted.sources, [
      { title: 'NASA Hohmann Guide', url: 'https://nasa.gov/hohmann' },
      { title: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Hohmann_transfer_orbit' },
    ]);

    const md = formatConversationMarkdown({
      ...extracted,
      sourceUrl: 'https://www.google.com/search?udm=50&q=orbital',
      exportedAt: '2026-12-05T16:10:00.000Z',
    });

    assert.match(md, /^# Google Search AI Mode Conversation\n/);
    assert.match(md, /- Source: https:\/\/www\.google\.com\/search\?udm=50&q=orbital/);
    assert.match(md, /- Exported: 2026-12-05T16:10:00\.000Z/);
    assert.match(md, /## User\n\nExplain Hohmann transfers/);
    assert.match(md, /## Assistant\n\n### Overview/);
    assert.match(md, /## Sources\n\n- \[NASA Hohmann Guide\]\(https:\/\/nasa\.gov\/hohmann\)\n- \[Wikipedia\]\(https:\/\/en\.wikipedia\.org\/wiki\/Hohmann_transfer_orbit\)/);
  });

  it('returns empty turns on zero-state pages with no conversation', () => {
    const zeroState = createFakeElement('div', {
      attrs: { 'data-xid': 'aim-zero-state' },
      children: [
        createFakeElement('div', {
          attrs: { 'data-xid': 'aim-zero-state-input-plate' },
          children: [createFakeElement('textarea')],
        }),
      ],
    });
    const doc = createFakeDoc([zeroState]);
    const extracted = extractConversation(doc);
    assert.deepEqual(extracted.turns, []);
    assert.equal(formatConversationMarkdown(extracted), '');
  });

  it('handles code blocks containing triple backticks using longer fences', () => {
    const turnRoot = createFakeElement('div', {
      attrs: { 'data-xid': 'aim-mars-turn-root' },
      children: [
        createFakeElement('div', { classes: ['user-bubble'], children: ['Show markdown example'] }),
        createFakeElement('div', {
          classes: ['ai-turn'],
          children: [
            createFakeElement('pre', {
              children: [
                createFakeElement('code', {
                  classes: ['language-markdown'],
                  children: ['```js\nconsole.log(1)\n```'],
                }),
              ],
            }),
          ],
        }),
      ],
    });
    const doc = createFakeDoc([turnRoot]);
    const extracted = extractConversation(doc);
    assert.match(extracted.turns[1].content, /````markdown\n```js\nconsole\.log\(1\)\n```\n````/);
  });
});
