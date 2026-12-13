// A throwaway headless Chrome for the skills that drive Kvell's preview (visual-design/shoot.mjs,
// morning-test/morning.mjs): started on its own debugging port and profile, spoken to over the
// DevTools protocol, and removed with its profile when closed.
/* global process, setTimeout, clearTimeout, fetch, WebSocket */
import { spawn } from 'node:child_process';
import { rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// KVELL_CHROME names another Chrome to start, such as the pinned Chrome for Testing the screen check uses on GitHub.
const CHROME = process.env.KVELL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Finds an element through every shadow root: the preview's screens are Lightning components.
/**
 * Removes a Chrome profile, trying again while Chrome's helpers let go of it. Never throws: a profile
 * that can't be removed is left in the temporary folder, and the words returned say so ('' when gone),
 * so a cleanup never fails or hides the result of the run that used it.
 */
export function removeProfile(profile, { retries = 10 } = {}) {
    try {
        rmSync(profile, { recursive: true, force: true, maxRetries: retries, retryDelay: 200 });
        return '';
    } catch (e) {
        return `Chrome's profile was left at ${profile} (${e.code ?? e.message}).`;
    }
}

export const DEEP = `function deep(root, sel, out=[]) { root.querySelectorAll('*').forEach(e => { if (e.matches(sel)) out.push(e); if (e.shadowRoot) deep(e.shadowRoot, sel, out); }); return out; }`;

/**
 * Starts Chrome and connects to its page. `prelude` is script text put before every `js` expression
 * (DEEP is always included); `args` are more Chrome switches. Port 0 lets Chrome pick a free one.
 * Returns { send, js, on, close }: `send` is one DevTools call, `js` runs an async expression in the
 * page and returns its value, `on(method, fn)` hears DevTools events, `close` stops Chrome and removes
 * its profile. A call not answered within `timeout` ms fails, and every pending call fails if Chrome's
 * connection closes, so nothing waits forever.
 */
export async function startChrome({ width, height, port, profile, prelude = '', args = [], timeout = 30000 }) {
    const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run',
        '--disable-extensions', `--window-size=${width},${height}`, ...args, 'about:blank'], { stdio: 'ignore' });
    const giveUp = (e) => {
        chrome.kill();
        removeProfile(profile);
        throw e;
    };
    let url;
    for (let i = 0; i < 50 && !url; i++) {
        try {
            // With port 0, Chrome writes the one it took into the profile.
            const at = port || Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
            const list = await (await fetch(`http://127.0.0.1:${at}/json`)).json();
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
    const listeners = new Map();
    let closed = null;
    ws.addEventListener('message', (m) => {
        const d = JSON.parse(m.data);
        if (d.method) (listeners.get(d.method) ?? []).forEach((fn) => fn(d.params));
        if (!d.id || !waiting.has(d.id)) return;
        const w = waiting.get(d.id);
        waiting.delete(d.id);
        clearTimeout(w.timer);
        if (d.error) w.rej(new Error(d.error.message));
        else w.res(d.result);
    });
    ws.addEventListener('close', () => {
        closed = new Error('Chrome closed its connection');
        for (const w of waiting.values()) {
            clearTimeout(w.timer);
            w.rej(closed);
        }
        waiting.clear();
    });
    const send = (method, params = {}) => {
        if (closed) return Promise.reject(closed);
        const n = ++id;
        return new Promise((res, rej) => {
            const timer = setTimeout(() => {
                waiting.delete(n);
                rej(new Error(`Chrome didn't answer ${method} within ${timeout / 1000}s`));
            }, timeout);
            waiting.set(n, { res, rej, timer });
            ws.send(JSON.stringify({ id: n, method, params }));
        });
    };
    const on = (method, fn) => listeners.set(method, [...(listeners.get(method) ?? []), fn]);
    const js = async (expr) => {
        const r = await send('Runtime.evaluate', { expression: `(async()=>{${DEEP}\n${prelude}; ${expr}})()`, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'js error');
        return r.result.value;
    };
    // Waits for Chrome to be gone (forced after 5s) before removing its profile, which it writes to until
    // then; its helpers may hold on a moment longer (removeProfile tries again, and leaves it if it must).
    // Returns what removeProfile says.
    const close = async () => {
        if (chrome.exitCode === null && chrome.signalCode === null) {
            const gone = new Promise((r) => chrome.once('exit', r));
            chrome.kill();
            if (await Promise.race([gone.then(() => true), sleep(5000).then(() => false)]) === false) {
                chrome.kill('SIGKILL');
                await gone;
            }
        }
        return removeProfile(profile);
    };
    return { send, js, on, close };
}
