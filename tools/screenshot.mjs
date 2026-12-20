// The README's picture, from the Demo: node tools/screenshot.mjs docs/editor.png (needs Edge or Chrome; BROWSER=path to pick one).

import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

if (!isMainThread) {   // the server: in a thread of its own, as the browser below blocks this one
  const server = createServer((req, res) => {
    const path = normalize(join(workerData, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    const file = path.endsWith('\\') || path.endsWith('/') ? join(path, 'index.html') : path;
    if (!file.startsWith(normalize(workerData)) || !existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  server.listen(0, '127.0.0.1', () => parentPort.postMessage(server.address().port));
} else {
  const out = resolve(process.argv[2] ?? 'editor.png');
  const browser = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));
  if (!browser) throw new Error('no Edge or Chrome found: set BROWSER');
  const worker = new Worker(fileURLToPath(import.meta.url), { workerData: ROOT });
  const port = await new Promise((r) => worker.once('message', r));
  const profile = mkdtempSync(join(tmpdir(), 'roto-shot-'));
  try {
    execFileSync(browser, ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--window-size=1500,900',
      '--virtual-time-budget=15000', `--screenshot=${out}`, `http://127.0.0.1:${port}/?demo`], { stdio: 'ignore', timeout: 60000 });
  } finally {
    await worker.terminate();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(out);
}
