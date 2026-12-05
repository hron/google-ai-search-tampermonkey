import { USER_PROMPT_SELECTOR, isElementHidden } from './dom.js';

export const USER_PROMPT_EXTRACT_SELECTOR =
  `${USER_PROMPT_SELECTOR}, .user-bubble, [data-gaism-role="user"]`;

const CONV_IGNORED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'TEMPLATE',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'OPTION',
  'CANVAS',
  'AUDIO',
  'VIDEO',
  'IFRAME',
]);

const CONV_IGNORED_SELECTOR =
  '[data-xid$="-input-plate"], [role="navigation"], nav, [role="dialog"], [role="menu"], [role="toolbar"], [role="status"], [data-gaism-continue-gemini="true"], [data-gaism-gemini-toast="true"]';

const CONV_CHIP_BUTTON_SELECTOR = 'button[data-amic="true"]';
const CONV_BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'SECTION',
  'ARTICLE',
  'MAIN',
  'HEADER',
  'FOOTER',
  'ASIDE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'LI',
  'PRE',
  'BLOCKQUOTE',
  'TABLE',
  'HR',
  'DL',
  'DT',
  'DD',
  'FIGURE',
]);

const CONV_DEFAULT_FILENAME = 'google-ai-mode-conversation.md';
const CONV_MAX_SLUG_LENGTH = 50;

export function unwrapGoogleRedirectUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (
    (host === 'www.google.com' || host === 'google.com') &&
    parsed.pathname === '/url'
  ) {
    const nested = parsed.searchParams.get('q') || parsed.searchParams.get('url');
    if (nested) {
      return unwrapGoogleRedirectUrl(nested);
    }
  }

  return parsed.href;
}

export function buildConversationFilename(turns) {
  if (!Array.isArray(turns) || turns.length === 0) {
    return CONV_DEFAULT_FILENAME;
  }
  const firstUser = turns.find((t) => t && t.role === 'user' && t.content);
  const raw = (firstUser?.content || turns[0]?.content || '').trim();
  if (!raw) return CONV_DEFAULT_FILENAME;

  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, CONV_MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');

  return slug ? `${slug}.md` : CONV_DEFAULT_FILENAME;
}

function convMatches(el, selector) {
  return Boolean(el && typeof el.matches === 'function' && el.matches(selector));
}

function convIsIgnoredElement(el, root) {
  if (!el || el.nodeType !== 1) return false;
  if (CONV_IGNORED_TAGS.has(el.tagName)) return true;
  if (isElementHidden(el, root)) return true;
  if (convMatches(el, CONV_IGNORED_SELECTOR)) return true;
  return false;
}

function convRecordSource(sourcesMap, rawUrl, rawTitle) {
  const url = unwrapGoogleRedirectUrl(rawUrl);
  if (!url) return null;

  const cleanTitle = String(rawTitle || '')
    .replace(/\s+/g, ' ')
    .replace(/\s*\+\d+\s*$/, '')
    .trim();

  if (!sourcesMap.has(url)) {
    sourcesMap.set(url, { title: cleanTitle || url, url });
  } else if (cleanTitle && sourcesMap.get(url).title === url) {
    sourcesMap.get(url).title = cleanTitle;
  }
  return url;
}

function convHarvestCitationChip(el, sourcesMap) {
  if (!el || el.nodeType !== 1) return;
  const chipBtn = convMatches(el, CONV_CHIP_BUTTON_SELECTOR)
    ? el
    : el.querySelector?.(CONV_CHIP_BUTTON_SELECTOR) || null;
  const chipLabel = (chipBtn?.getAttribute?.('aria-label') || chipBtn?.textContent || '').trim();

  const anchors = [];
  if (el.tagName === 'A') anchors.push(el);
  if (typeof el.querySelectorAll === 'function') {
    for (const a of el.querySelectorAll('a[href]')) {
      anchors.push(a);
    }
  }

  for (const a of anchors) {
    const href = a.getAttribute?.('href') || a.href || '';
    const title =
      (a.getAttribute?.('aria-label') || '').trim() ||
      (a.textContent || '').trim() ||
      chipLabel;
    convRecordSource(sourcesMap, href, title);
  }
}

function convIsCitationChipContainer(el) {
  if (!el || el.nodeType !== 1) return false;
  if (convMatches(el, CONV_CHIP_BUTTON_SELECTOR)) return true;
  if (el.tagName === 'SPAN' || el.tagName === 'DIV') {
    const hasChipBtn = Boolean(
      el.children &&
        Array.from(el.children).some((child) => convMatches(child, CONV_CHIP_BUTTON_SELECTOR)),
    );
    if (hasChipBtn) return true;
  }
  return false;
}

function convIsOverlayChipAnchor(el) {
  if (!el || el.tagName !== 'A') return false;
  const parent = el.parentElement;
  if (!parent || typeof parent.querySelector !== 'function') return false;
  const hasSiblingChip = Boolean(parent.querySelector(CONV_CHIP_BUTTON_SELECTOR));
  if (!hasSiblingChip) return false;
  return (el.textContent || '').trim().length === 0;
}

function convIsUiChromeButton(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.tagName === 'BUTTON') return true;
  if (el.getAttribute?.('role') === 'button') {
    const hasRichContent = Boolean(
      el.querySelector?.('p, h1, h2, h3, h4, h5, h6, ul, ol, pre, table'),
    );
    return !hasRichContent;
  }
  return false;
}

function convNormalizeInlineWhitespace(text) {
  return String(text || '').replace(/\s+/g, ' ');
}

function convNormalizeMarkdown(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function convDetectCodeLanguage(preEl, codeEl) {
  const candidates = [
    codeEl?.getAttribute?.('data-lang'),
    preEl?.getAttribute?.('data-lang'),
    codeEl?.className,
    preEl?.className,
  ];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'string') continue;
    const match = candidate.match(/\b(?:language|lang)-([a-z0-9_+#.-]+)/i);
    if (match) return match[1].toLowerCase();
    if (/^[a-z0-9_+#.-]{1,20}$/i.test(candidate.trim()) && !candidate.includes('-')) {
      return candidate.trim().toLowerCase();
    }
  }
  return '';
}

function convExtractCodeBlock(preEl) {
  const codeEl = preEl.querySelector?.('code') || null;
  const lang = convDetectCodeLanguage(preEl, codeEl);
  const raw = ((codeEl || preEl).textContent || '').replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!raw) return '';

  const tickMatches = raw.match(/`{3,}/g) || [];
  let fenceLen = 3;
  for (const m of tickMatches) {
    if (m.length >= fenceLen) fenceLen = m.length + 1;
  }
  const fence = '`'.repeat(fenceLen);
  return `${fence}${lang}\n${raw}\n${fence}`;
}

function convExtractTable(tableEl, sourcesMap, root) {
  const rows = [];
  const trList = tableEl.querySelectorAll?.('tr') || [];
  for (const tr of trList) {
    if (convIsIgnoredElement(tr, root)) continue;
    const cells = [];
    for (const cell of tr.children || []) {
      if (cell.tagName !== 'TH' && cell.tagName !== 'TD') continue;
      const cellText = convRenderChildren(cell, { sourcesMap, root, listDepth: 0 })
        .replace(/\n+/g, ' ')
        .replace(/\|/g, '\\|')
        .trim();
      cells.push(cellText);
    }
    if (cells.length > 0) rows.push(cells);
  }
  if (rows.length === 0) return '';

  const colCount = Math.max(...rows.map((r) => r.length));
  const padRow = (r) => {
    const padded = r.slice();
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  };

  const header = padRow(rows[0]);
  const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
  const body = rows.slice(1).map(padRow);
  return [header, sep, ...body].join('\n');
}

function convRenderList(listEl, { sourcesMap, root, listDepth }) {
  const ordered = listEl.tagName === 'OL';
  const indent = '  '.repeat(listDepth);
  const lines = [];
  let index = 1;

  for (const child of listEl.children || []) {
    if (child.tagName !== 'LI' || convIsIgnoredElement(child, root)) continue;
    const marker = ordered ? `${index}. ` : '- ';
    index += 1;

    const inlineParts = [];
    const nestedBlocks = [];

    for (const node of child.childNodes || []) {
      if (node.nodeType === 1 && (node.tagName === 'UL' || node.tagName === 'OL')) {
        const nested = convRenderList(node, { sourcesMap, root, listDepth: listDepth + 1 });
        if (nested) nestedBlocks.push(nested);
      } else {
        const rendered = convRenderNode(node, { sourcesMap, root, listDepth: listDepth + 1 });
        if (rendered) inlineParts.push(rendered);
      }
    }

    const itemText = inlineParts
      .join('')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n+/g, '\n' + indent + '  ')
      .trim();

    if (itemText) {
      lines.push(`${indent}${marker}${itemText}`);
    }
    for (const nested of nestedBlocks) {
      lines.push(nested);
    }
  }

  return lines.join('\n');
}

function convRenderChildren(el, ctx) {
  const parts = [];
  for (const node of el.childNodes || []) {
    const rendered = convRenderNode(node, ctx);
    if (!rendered) continue;
    parts.push(rendered);
  }
  return parts.join('');
}

function convRenderNode(node, ctx) {
  if (!node) return '';
  if (node.nodeType === 3) {
    return convNormalizeInlineWhitespace(node.nodeValue ?? node.textContent ?? '');
  }
  if (node.nodeType !== 1) return '';

  const { sourcesMap, root, listDepth } = ctx;
  if (convIsIgnoredElement(node, root)) return '';

  if (convIsCitationChipContainer(node)) {
    convHarvestCitationChip(node, sourcesMap);
    return '';
  }

  if (convIsOverlayChipAnchor(node)) {
    convHarvestCitationChip(node, sourcesMap);
    return '';
  }

  if (convIsUiChromeButton(node)) return '';

  const tag = node.tagName;

  if (tag === 'BR') return '\n';
  if (tag === 'HR') return '\n\n---\n\n';
  if (tag === 'IMG') return '';

  if (tag === 'PRE') {
    const block = convExtractCodeBlock(node);
    return block ? `\n\n${block}\n\n` : '';
  }

  if (tag === 'CODE') {
    const code = (node.textContent || '').trim();
    if (!code) return '';
    const fence = code.includes('`') ? '``' : '`';
    return `${fence}${code}${fence}`;
  }

  if (tag === 'STRONG' || tag === 'B') {
    const inner = convRenderChildren(node, ctx).trim();
    return inner ? `**${inner}**` : '';
  }

  if (tag === 'EM' || tag === 'I') {
    const inner = convRenderChildren(node, ctx).trim();
    return inner ? `*${inner}*` : '';
  }

  if (tag === 'DEL' || tag === 'S') {
    const inner = convRenderChildren(node, ctx).trim();
    return inner ? `~~${inner}~~` : '';
  }

  if (tag === 'A') {
    const rawHref = node.getAttribute?.('href') || node.href || '';
    const inner = convRenderChildren(node, ctx).trim();
    const aria = (node.getAttribute?.('aria-label') || '').trim();
    const url = convRecordSource(sourcesMap, rawHref, inner || aria);
    if (!inner) return '';
    return url ? `[${inner}](${url})` : inner;
  }

  if (/^H[1-6]$/.test(tag)) {
    const level = Math.min(6, Number(tag[1]) + 1);
    const headingLevel = Math.max(3, level);
    const inner = convRenderChildren(node, ctx).replace(/\s+/g, ' ').trim();
    return inner ? `\n\n${'#'.repeat(headingLevel)} ${inner}\n\n` : '';
  }

  if (tag === 'P') {
    const inner = convRenderChildren(node, ctx).replace(/[ \t]+/g, ' ').trim();
    return inner ? `\n\n${inner}\n\n` : '';
  }

  if (tag === 'UL' || tag === 'OL') {
    const listMd = convRenderList(node, { sourcesMap, root, listDepth });
    return listMd ? `\n\n${listMd}\n\n` : '';
  }

  if (tag === 'BLOCKQUOTE') {
    const inner = convNormalizeMarkdown(convRenderChildren(node, ctx));
    if (!inner) return '';
    const quoted = inner
      .split('\n')
      .map((line) => (line ? `> ${line}` : '>'))
      .join('\n');
    return `\n\n${quoted}\n\n`;
  }

  if (tag === 'TABLE') {
    const tableMd = convExtractTable(node, sourcesMap, root);
    return tableMd ? `\n\n${tableMd}\n\n` : '';
  }

  const inner = convRenderChildren(node, ctx);
  if (!inner.trim()) return '';
  if (CONV_BLOCK_TAGS.has(tag)) {
    return `\n\n${inner.trim()}\n\n`;
  }
  return inner;
}

function convFindOutermostUserPrompts(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const raw = Array.from(root.querySelectorAll(USER_PROMPT_EXTRACT_SELECTOR));
  const valid = raw.filter((el) => {
    if (convIsIgnoredElement(el, root)) return false;
    if (el.closest?.(CONV_IGNORED_SELECTOR)) return false;
    return (el.textContent || '').trim().length > 0;
  });
  const validSet = new Set(valid);
  return valid.filter((el) => {
    let cur = el.parentElement;
    while (cur && cur !== root) {
      if (validSet.has(cur)) return false;
      cur = cur.parentElement;
    }
    return true;
  });
}

function convFindConversationRoot(doc) {
  if (!doc || typeof doc.querySelector !== 'function') return null;
  const turnRoot = doc.querySelector('[data-xid="aim-mars-turn-root"]');
  if (turnRoot) return turnRoot;

  const main = doc.querySelector('[role="main"]');
  if (main && convFindOutermostUserPrompts(main).length > 0) {
    return main;
  }
  return null;
}

export function extractConversation(doc = document) {
  const root = convFindConversationRoot(doc);
  if (!root) return { turns: [], sources: [] };

  const userPrompts = convFindOutermostUserPrompts(root);
  if (userPrompts.length === 0) {
    return { turns: [], sources: [] };
  }

  const userPromptSet = new Set(userPrompts);
  const promptAncestors = new Set();
  for (const promptEl of userPrompts) {
    let cur = promptEl.parentElement;
    while (cur && cur !== root) {
      promptAncestors.add(cur);
      cur = cur.parentElement;
    }
  }

  const turns = [];
  const sourcesMap = new Map();
  let assistantChunks = [];

  const flushAssistant = () => {
    const content = convNormalizeMarkdown(assistantChunks.join(''));
    assistantChunks = [];
    if (content) {
      turns.push({ role: 'assistant', content });
    }
  };

  const walk = (node) => {
    for (const child of node.childNodes || []) {
      if (child.nodeType === 1) {
        if (convIsIgnoredElement(child, root)) continue;
        if (userPromptSet.has(child)) {
          flushAssistant();
          const userText = (child.textContent || '').replace(/\r\n?/g, '\n').trim();
          if (userText) {
            turns.push({ role: 'user', content: userText });
          }
          continue;
        }
        if (promptAncestors.has(child)) {
          walk(child);
          continue;
        }
      }

      if (turns.length > 0) {
        const md = convRenderNode(child, { sourcesMap, root, listDepth: 0 });
        if (md) assistantChunks.push(md);
      }
    }
  };

  walk(root);
  flushAssistant();

  return {
    turns,
    sources: Array.from(sourcesMap.values()),
  };
}

export function formatConversationMarkdown({
  turns = [],
  sources = [],
  sourceUrl = '',
  exportedAt = null,
} = {}) {
  if (!Array.isArray(turns) || turns.length === 0) return '';

  const sections = ['# Google Search AI Mode Conversation'];
  const metaLines = [];
  if (sourceUrl) metaLines.push(`- Source: ${sourceUrl}`);
  if (exportedAt) metaLines.push(`- Exported: ${exportedAt}`);
  if (metaLines.length > 0) {
    sections.push(metaLines.join('\n'));
  }
  sections.push('---');

  for (const turn of turns) {
    if (!turn || !turn.content) continue;
    const heading = turn.role === 'user' ? '## User' : '## Assistant';
    sections.push(`${heading}\n\n${turn.content.trim()}`);
  }

  if (Array.isArray(sources) && sources.length > 0) {
    const sourceLines = sources.map((s) => {
      const label = (s.title || s.url || '').replace(/[\[\]]/g, '');
      return `- [${label}](${s.url})`;
    });
    sections.push(`## Sources\n\n${sourceLines.join('\n')}`);
  }

  return `${sections.join('\n\n')}\n`;
}
