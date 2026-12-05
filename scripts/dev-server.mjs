import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const BUILD_MODULE_URL = pathToFileURL(path.join(import.meta.dirname, 'build.mjs')).href;
const HARNESS_FILE = path.join(ROOT_DIR, 'test/fixture/ai-search-harness.html');
const PORT = Number(process.env.PORT || 4174);

async function loadFreshBuildUserscript() {
  const mod = await import(`${BUILD_MODULE_URL}?t=${Date.now()}`);
  return mod.buildUserscript;
}

export function createDevLoaderScript({ port = PORT } = {}) {
  const bundleUrl = `http://127.0.0.1:${port}/dist/google-ai-search-shortcuts.user.js`;
  return `// ==UserScript==
// @name         Google AI Search Keyboard Shortcuts (Local Dev)
// @namespace    https://github.com/hron/google-ai-search-tampermonkey#dev
// @version      0.1.0-dev
// @description  Live local dev loader for Google AI Search Keyboard Shortcuts (loads the freshly built bundle via @require so strict CSP and Trusted Types on gemini.google.com are respected).
// @author       Aleksei Gusev
// @match        https://www.google.com/search*
// @match        https://google.com/search*
// @match        https://gemini.google.com/*
// @require      ${bundleUrl}
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_openInTab
// @noframes
// @icon         https://www.google.com/s2/favicons?sz=64&domain=google.com
// @run-at       document-idle
// ==/UserScript==

// Loaded via @require above (CSP + Trusted Types safe on both google.com and gemini.google.com).
// In Tampermonkey Settings -> Externals -> Update Interval, set "Always" so F5 reloads pick up edits immediately.
`;
}

function startServer() {
  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/') {
      if (!fs.existsSync(HARNESS_FILE)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      fs.createReadStream(HARNESS_FILE).pipe(res);
      return;
    }

    if (urlPath === '/dev-loader.user.js') {
      const loader = createDevLoaderScript({ port: PORT });
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      });
      res.end(loader);
      return;
    }

    if (urlPath === '/dist/google-ai-search-shortcuts.user.js') {
      try {
        const buildUserscript = await loadFreshBuildUserscript();
        const { bundle } = buildUserscript({ write: true, log: false });
        const hash = crypto.createHash('sha256').update(bundle).digest('hex').slice(0, 8);
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Access-Control-Allow-Origin': '*',
          'X-Gaism-Build-Hash': hash,
        });
        res.end(bundle);
        console.log(`[dev] Served fresh build (${hash}, ${bundle.length} bytes)`);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Build failed: ${err.message}`);
        console.error('[dev] Build failed:', err);
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Google AI Search dev server listening at http://127.0.0.1:${PORT}/`);
    console.log(`  1-click Tampermonkey dev loader: http://127.0.0.1:${PORT}/dev-loader.user.js`);
    console.log(`  Live-rebuilt userscript bundle:  http://127.0.0.1:${PORT}/dist/google-ai-search-shortcuts.user.js`);
    console.log(`  Local DOM test harness:          http://127.0.0.1:${PORT}/`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
