export const GEMINI_HOST = 'gemini.google.com';
export const GEMINI_HANDOFF_HASH_PARAM = 'gaism-handoff';
export const GEMINI_HANDOFF_STORAGE_PREFIX = 'gaism_gemini_handoff_';
export const GEMINI_HANDOFF_LATEST_KEY = 'gaism_gemini_handoff_latest';
export const GEMINI_HANDOFF_TTL_MS = 2 * 60 * 1000;
export const GEMINI_HANDOFF_FALLBACK_TTL_MS = 30 * 1000;

export function isGeminiPage(doc = document) {
  if (!doc) return false;
  const loc = doc.defaultView?.location ?? doc.location;
  const pathname = loc?.pathname ?? '';
  if (pathname.startsWith('/_/')) return false;
  if (doc.defaultView && doc.defaultView.top && doc.defaultView.top !== doc.defaultView) {
    return false;
  }
  const hostname = (loc?.hostname ?? '').toLowerCase();
  if (hostname === GEMINI_HOST) return true;
  if (typeof doc.querySelector === 'function') {
    return Boolean(doc.querySelector('[data-gaism-gemini-page="true"]'));
  }
  return false;
}

export function isFreshGeminiAppPath(pathname) {
  if (!pathname || typeof pathname !== 'string') return false;
  return (
    /^\/(?:u\/\d+\/)?app\/?$/i.test(pathname) ||
    /^\/gemini\/?$/i.test(pathname)
  );
}

export function buildGeminiUrl({
  search = '',
  handoffId,
  baseOrigin = `https://${GEMINI_HOST}`,
} = {}) {
  let authuser = '';
  if (search) {
    try {
      authuser = (new URLSearchParams(search).get('authuser') || '').trim();
    } catch {
      authuser = '';
    }
  }

  let pathAndQuery = '/app';
  if (authuser) {
    if (/^\d+$/.test(authuser)) {
      pathAndQuery = `/u/${authuser}/app`;
    } else {
      pathAndQuery = `/app?authuser=${encodeURIComponent(authuser)}`;
    }
  }

  const hash = handoffId ? `#${GEMINI_HANDOFF_HASH_PARAM}=${encodeURIComponent(handoffId)}` : '';
  return `${baseOrigin}${pathAndQuery}${hash}`;
}

export function parseHandoffIdFromHash(hash) {
  if (!hash || typeof hash !== 'string') return null;
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;
  for (const part of raw.split('&')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq);
    if (key === GEMINI_HANDOFF_HASH_PARAM) {
      try {
        const value = decodeURIComponent(part.slice(eq + 1));
        return value || null;
      } catch {
        return part.slice(eq + 1) || null;
      }
    }
  }
  return null;
}

export function stripHandoffFromHash(hash) {
  if (!hash || typeof hash !== 'string') return '';
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return '';
  const remaining = raw.split('&').filter((part) => {
    const eq = part.indexOf('=');
    const key = eq >= 0 ? part.slice(0, eq) : part;
    return key !== GEMINI_HANDOFF_HASH_PARAM;
  });
  return remaining.length > 0 ? `#${remaining.join('&')}` : '';
}

export function createDefaultHandoffStorage(doc = document) {
  if (
    typeof GM_getValue === 'function' &&
    typeof GM_setValue === 'function' &&
    typeof GM_deleteValue === 'function'
  ) {
    return {
      get(key) {
        try {
          return GM_getValue(key, null);
        } catch {
          return null;
        }
      },
      set(key, value) {
        try {
          GM_setValue(key, value);
        } catch {
          // Ignore storage write errors
        }
      },
      delete(key) {
        try {
          GM_deleteValue(key);
        } catch {
          // Ignore storage delete errors
        }
      },
    };
  }

  let ls = null;
  try {
    ls = doc?.defaultView?.localStorage || null;
  } catch {
    ls = null;
  }
  if (ls) {
    return {
      get(key) {
        try {
          return ls.getItem(key);
        } catch {
          return null;
        }
      },
      set(key, value) {
        try {
          ls.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        } catch {
          // Ignore storage errors
        }
      },
      delete(key) {
        try {
          ls.removeItem(key);
        } catch {
          // Ignore storage errors
        }
      },
    };
  }

  const mem = new Map();
  return {
    get: (k) => (mem.has(k) ? mem.get(k) : null),
    set: (k, v) => mem.set(k, v),
    delete: (k) => mem.delete(k),
  };
}

function handoffDecode(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function createHandoffId(now = Date.now()) {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${Number(now).toString(36)}_${rand}`;
}

export function saveHandoffPayload(
  payload,
  { storage = createDefaultHandoffStorage(), now = Date.now() } = {},
) {
  const id = createHandoffId(now);
  const record = {
    id,
    createdAt: now,
    filename: payload.filename || 'google-ai-mode-conversation.md',
    markdown: payload.markdown || '',
    draft: payload.draft || '',
    sourceUrl: payload.sourceUrl || '',
  };
  const encoded = JSON.stringify(record);
  storage.set(`${GEMINI_HANDOFF_STORAGE_PREFIX}${id}`, encoded);
  storage.set(GEMINI_HANDOFF_LATEST_KEY, JSON.stringify({ id, createdAt: now }));
  return id;
}

export function consumeHandoffPayload({
  handoffId = null,
  pathname = '',
  storage = createDefaultHandoffStorage(),
  now = Date.now(),
  ttlMs = GEMINI_HANDOFF_TTL_MS,
  fallbackTtlMs = GEMINI_HANDOFF_FALLBACK_TTL_MS,
} = {}) {
  const clearLatestIfMatches = (id) => {
    const latest = handoffDecode(storage.get(GEMINI_HANDOFF_LATEST_KEY));
    if (latest && latest.id === id) {
      storage.delete(GEMINI_HANDOFF_LATEST_KEY);
    }
  };

  if (handoffId) {
    const key = `${GEMINI_HANDOFF_STORAGE_PREFIX}${handoffId}`;
    const record = handoffDecode(storage.get(key));
    storage.delete(key);
    clearLatestIfMatches(handoffId);
    if (!record || !record.markdown) return null;
    if (typeof record.createdAt === 'number' && now - record.createdAt > ttlMs) {
      return null;
    }
    return record;
  }

  if (isFreshGeminiAppPath(pathname)) {
    const latest = handoffDecode(storage.get(GEMINI_HANDOFF_LATEST_KEY));
    if (!latest || !latest.id) return null;
    if (typeof latest.createdAt === 'number' && now - latest.createdAt > fallbackTtlMs) {
      storage.delete(GEMINI_HANDOFF_LATEST_KEY);
      storage.delete(`${GEMINI_HANDOFF_STORAGE_PREFIX}${latest.id}`);
      return null;
    }
    const key = `${GEMINI_HANDOFF_STORAGE_PREFIX}${latest.id}`;
    const record = handoffDecode(storage.get(key));
    storage.delete(key);
    storage.delete(GEMINI_HANDOFF_LATEST_KEY);
    if (!record || !record.markdown) return null;
    return record;
  }

  return null;
}
