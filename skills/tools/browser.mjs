// A throwaway headless Chrome for the skills that drive Kvell's preview (visual-design/shoot.mjs,
// morning-test/morning.mjs): started on its own debugging port and profile, spoken to over the
// DevTools protocol, and removed with its profile when closed.
/* global setTimeout, fetch, WebSocket */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Finds an element through every shadow root: the preview's screens are Lightning components.
export const DEEP = `function deep(root, sel, out=[]) { root.querySelectorAll('*').forEach(e => { if (e.matches(sel)) out.push(e); if (e.shadowRoot) deep(e.shadowRoot, sel, out); }); return out; }`;

/**
 * Starts Chrome and connects to its page. `prelude` is script text put before every `js` expression
 * (DEEP is always included); `args` are more Chrome switches. Returns { send, js, close }: `send` is one DevTools call, `js` runs an
 * async expression in the page and returns its value, `close` stops Chrome and removes its profile.
 */
export async function startChrome({ width, height, port, profile, prelude = '', args = [] }) {
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run',
        '--disable-extensions', `--window-size=${width},${height}`, ...args, 'about:blank'], { stdio: 'ignore' });
    const giveUp = (e) => {
        chrome.kill();
        rmSync(profile, { recursive: true, force: true });
        throw e;
    };
    let url;
    for (let i = 0; i < 50 && !url; i++) {
        try {
            const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
            url = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
        } catch { /* not up yet */ }
        if (!url) await sleep(200);
    }
    if (!url) giveUp(new Error('Chrome did not start'));
    let ws;
    try {
        ws = new WebSocket(url);
        await new Promise((r, rej) => {
            ws.addEventListener('open', r);
            ws.addEventListener('error', () => rej(new Error("Couldn't connect to Chrome")));
        });
    } catch (e) {
        giveUp(e);
    }
    let id = 0;
    const waiting = new Map();
    ws.addEventListener('message', (m) => {
        const d = JSON.parse(m.data);
        if (!d.id || !waiting.has(d.id)) return;
        const w = waiting.get(d.id);
        waiting.delete(d.id);
        if (d.error) w.rej(new Error(d.error.message));
        else w.res(d.result);
    });
    const send = (method, params = {}) => {
        const n = ++id;
        ws.send(JSON.stringify({ id: n, method, params }));
        return new Promise((res, rej) => waiting.set(n, { res, rej }));
    };
    const js = async (expr) => {
        const r = await send('Runtime.evaluate', { expression: `(async()=>{${DEEP}\n${prelude}; ${expr}})()`, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'js error');
        return r.result.value;
    };
    const close = async () => {
        chrome.kill();
        await sleep(500);
        rmSync(profile, { recursive: true, force: true });
    };
    return { send, js, close };
}
