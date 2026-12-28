/**
 * Kvell on one computer, without Salesforce (D141). It starts a small server on this computer alone
 * (DESK-1), keeps the records in SQLite in the person's own folder (DESK-4, store.ts), answers the
 * screens' calls through the one door (host.ts over core/door/memoryDoor.js) and writes every change
 * to the file before it answers (DESK-2), then opens the person's own browser at Kvell.
 *
 * Run: node windows/server.ts (after npm run windows:build). KVELL_DATA names another folder;
 * KVELL_NO_BROWSER=1 starts it without opening a browser.
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { memoryDoor } from '../core/door/memoryDoor.js';
import { kvellHost, problemIn } from '../core/door/host.ts';
import { openStore } from './store.ts';
import type { Problem } from 'kvell/door';

/** Node's one-file program's own files, where this is that program (`node:sea`). */
interface Sea {
    isSea(): boolean;
    getAsset(name: string): ArrayBuffer;
    getAsset(name: string, encoding: 'utf8'): string;
}
/** What a failure carries here: the screens' refusals have a `body` (`apply` below throws them), Node's own errors a `code`. */
interface Thrown {
    body?: { message?: string };
    code?: string;
    message?: string;
}
/** What the door answers to a change, read for the two things said here. */
interface Answered {
    ok?: boolean;
    said?: string;
}

const PORT = 47110; // one port, so the browser keeps what it remembers (the location last shown) between days
const LIMIT = 50 * 1024 * 1024; // a Kvell file's largest part comes in one call

/** DESK-4: the person's own folder for programs' data, never the program's own. */
export function dataFolder(env = process.env, platform = process.platform, home = os.homedir()) {
    if (env.KVELL_DATA) return env.KVELL_DATA;
    if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Kvell');
    if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Kvell');
    return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'kvell');
}

/** The screens: from inside the program when it is one file, else from windows/dist. Text, or bytes for the rules and the icon. */
export function asset(name: 'kvellRules.wasm' | 'kvell.ico', from?: string): Buffer;
export function asset(name: string, from?: string): string;
export function asset(name: string, from = path.dirname(fileURLToPath(import.meta.url))): string | Buffer {
    const binary = name.endsWith('.wasm') || name.endsWith('.ico');
    try {
        const sea = typeof require === 'function' ? (require('node:sea') as Sea) : null; // a cast: Node's own module, there only in the one-file program
        if (sea?.isSea()) return binary ? Buffer.from(sea.getAsset(name)) : sea.getAsset(name, 'utf8');
    } catch {
        // Not the one-file program: read from the folder below.
    }
    const here = from; // windows/, or windows/dist/ once built into one file (`from` is only for the tests)
    // From source before a build, the page is the one every browser part shares (core/build/page.html).
    // Unbuilt, app.js is nowhere (the screens' own source is TypeScript, which a browser can't run, and is never handed over
    // as if it were the app): Kvell says so in words and asks for the build.
    // The rules are the static resource every part shares (core/screens/staticresources); the logo's files, core/brand's (D173).
    const shared = ({
        'index.html': [path.join(here, '..', 'core', 'build', 'page.html')],
        'kvellRules.wasm': [path.join(here, '..', 'core', 'screens', 'staticresources', 'kvellRules.resource')],
        'kvell-mark.svg': [path.join(here, '..', 'core', 'brand', 'kvell-mark.svg')],
        'kvell.ico': [path.join(here, '..', 'core', 'brand', 'kvell.ico')]
    } as Record<string, string[] | undefined>)[name] ?? [];
    const found = [path.join(here, 'dist', name), path.join(here, name), ...shared].find((f) => fs.existsSync(f));
    if (!found) throw new Error(`${name} is missing: run npm run windows:build first.`);
    return binary ? fs.readFileSync(found) : fs.readFileSync(found, 'utf8');
}

/** The admin on this computer: whoever is signed in to it. */
function person() {
    const name = os.userInfo().username.replace(/[^\p{L}\p{N}._-]/gu, '') || 'admin';
    return { id: `here-${name.toLowerCase()}`, name: name.charAt(0).toUpperCase() + name.slice(1) };
}

/**
 * Starts Kvell: { url, port, key, folder, door(), stop() }. `port` 0 takes any free one, and `open` another
 * store, for the tests.
 */
/** DESK-8: said with an erasure the file couldn't finish clearing. */
export const STILL_CLEARING = "Kvell couldn't finish clearing the old copy of this file, because another program is using it. Close that program; Kvell will try again the next time it saves or opens.";

export async function startKvell({ folder = dataFolder(), port = PORT, me = person(), clock = Date.now, open = openStore }: { folder?: string; port?: number; me?: { id: string; name: string }; clock?: () => number; open?: typeof openStore } = {}) {
    fs.mkdirSync(folder, { recursive: true });
    const store = open(path.join(folder, 'kvell.db'));
    const doorFromFile = () => {
        const kept = store.read();
        return memoryDoor(kept.records, { start: Math.floor(clock() / 1000) * 1000, clock, me: me.id, users: { [me.id]: me.name }, overseers: [me.id], saved: kept.state ? { ...kept.state, history: kept.history } : { history: kept.history } });
    };
    let door = doorFromFile();
    // HIST-10 (D233): a problem is kept for support in the file, under the code the admin is shown.
    const keep = (problem: Problem) => store.note(problem);
    let host = kvellHost(door, { me: me.id, keep });
    const key = crypto.randomBytes(24).toString('hex');
    const page = asset('index.html').replace('<!--KVELL-->', `<script>window.KVELL_ME = ${JSON.stringify(me.id)};</script>`);
    const app = asset('app.js');
    const rules = asset('kvellRules.wasm');
    // The browser's tab and window show Kvell's mark (D173).
    const mark = asset('kvell-mark.svg');
    const icon = asset('kvell.ico');

    let lost = false;
    async function answer(name: string, params: unknown) {
        if (lost) throw Object.assign(new Error('lost'), { body: { message: "Kvell couldn't read its file. Close Kvell and open it again." } });
        const value = (await host.call(name, params)) as Answered | null | undefined; // a cast: what the door answers a change, read for ok and said only
        if (host.changes(name)) {
            try {
                store.write(door);
            } catch {
                // DESK-2: never said saved when it isn't: the door goes back to what the file holds,
                // and when even that can't be read, Kvell answers nothing more until it is opened again.
                try {
                    door = doorFromFile();
                    host = kvellHost(door, { me: me.id, keep });
                } catch {
                    lost = true;
                }
                const message = "That wasn't saved: Kvell couldn't write to this computer. Nothing was changed.";
                if (name === 'KvellController.applyChange' || name === 'KvellPeople.change' || name === 'KvellOnePerson.save') return { ok: false, kind: 'refused', message };
                throw Object.assign(new Error(message), { body: { message } });
            }
            // DESK-8: an erasure is saved, but the file's old bytes are only cleared once no other program holds the
            // file; until then the answer says so, and Kvell tries again at the next change and the next open.
            if (name === 'KvellController.applyChange' && value?.ok && store.unfinished?.()) {
                return { ...value, said: `${value.said ? `${value.said} ` : ''}${STILL_CLEARING}` };
            }
        }
        return value;
    }

    const server = http.createServer((req, res) => {
        const send = (status: number, type: string, body: string | Uint8Array) => {
            res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
            res.end(body);
        };
        // DESK-1: only this computer's own name for it, so another site can't reach it by a name of its own.
        const { port: at } = server.address() as { port: number }; // a cast: it is listening (below) before any request comes
        if (![`127.0.0.1:${at}`, `localhost:${at}`].includes(req.headers.host as string)) return send(403, 'text/plain', 'Not here.');
        const url = new URL(req.url as string, `http://127.0.0.1:${at}`);
        if (req.method === 'GET' && url.pathname === '/') return send(200, 'text/html; charset=utf-8', page);
        if (req.method === 'GET' && url.pathname === '/app.js') return send(200, 'text/javascript; charset=utf-8', app);
        if (req.method === 'GET' && url.pathname === '/kvellRules.wasm') return send(200, 'application/wasm', rules);
        if (req.method === 'GET' && url.pathname === '/kvell-mark.svg') return send(200, 'image/svg+xml', mark);
        if (req.method === 'GET' && url.pathname === '/favicon.ico') return send(200, 'image/x-icon', icon);
        if (req.method === 'GET' && url.pathname === '/alive') return send(200, 'text/plain', 'Kvell');
        const call = /^\/apex\/([A-Za-z]+\.[A-Za-z]+)$/.exec(url.pathname);
        if (req.method !== 'POST' || !call) return send(404, 'text/plain', 'Not here.');
        // DESK-1: only the page this start opened holds the key; any other page or program is refused.
        const given = String(req.headers['x-kvell-key'] ?? '');
        if (given.length !== key.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key))) return send(403, 'text/plain', 'Open Kvell from its own icon.');
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size <= LIMIT) chunks.push(chunk);
        });
        const reply = async () => {
            if (size > LIMIT) return send(413, 'application/json', JSON.stringify({ ok: false, error: { message: 'That is more than Kvell can take in one go. Nothing was saved.' } }));
            let params;
            try {
                // Joined before reading, so a letter split between two pieces stays whole.
                params = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            } catch {
                return send(400, 'application/json', JSON.stringify({ ok: false, error: { message: "That didn't go through. Please reload the page and try again." } }));
            }
            try {
                const value = await answer(call[1], params);
                send(200, 'application/json', JSON.stringify({ ok: true, value: value ?? null }));
            } catch (e) {
                send(200, 'application/json', JSON.stringify({ ok: false, error: { message: (e as Thrown).body?.message ?? problemIn(call[1], e, { keep, by: me.id }).message } }));
            }
        };
        req.on('end', () => void reply());
    });

    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
    });
    const { port: listening } = server.address() as { port: number }; // a cast: it is listening
    const url = `http://127.0.0.1:${listening}/#key=${key}`;
    fs.writeFileSync(path.join(folder, 'running.json'), JSON.stringify({ url, pid: process.pid }), { mode: 0o600 });
    return {
        url,
        port: listening,
        key,
        folder,
        door: () => door,
        stop: () => new Promise<void>((resolve) => {
            server.close(() => {
                store.close();
                fs.rmSync(path.join(folder, 'running.json'), { force: true });
                resolve();
            });
            server.closeAllConnections();
        })
    };
}

/** The person's own browser, at Kvell. */
function openBrowser(url: string) {
    const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

/** Kvell already running here: its browser page is opened again, and nothing else starts. */
async function already(folder: string) {
    try {
        const { url } = JSON.parse(fs.readFileSync(path.join(folder, 'running.json'), 'utf8'));
        const alive = await fetch(new URL('/alive', url), { signal: AbortSignal.timeout(2000) });
        return alive.ok && (await alive.text()) === 'Kvell' ? url : null;
    } catch {
        return null;
    }
}

async function main() {
    const folder = dataFolder();
    const running = await already(folder);
    if (running) {
        if (!process.env.KVELL_NO_BROWSER) openBrowser(running);
        console.log(process.env.KVELL_NO_BROWSER ? `Kvell is already open, at ${running.split('#')[0]}.` : 'Kvell is already open. Its page was opened in your browser again.');
        return;
    }
    let kvell;
    try {
        kvell = await startKvell({ folder });
    } catch (e) {
        console.log((e as Thrown).code === 'EADDRINUSE' ? `Kvell couldn't start: something else on this computer is using port ${PORT}.` : `Kvell couldn't start: ${(e as Thrown).message}`);
        process.exitCode = 1;
        // Opened by a double-click, the window would close before this could be read.
        if (process.stdin.isTTY) {
            console.log('Press Enter to close.');
            process.stdin.once('data', () => process.exit(1));
        }
        return;
    }
    console.log(`Kvell is open in your browser. Keep this window open while you use Kvell; close it to stop.\nYour Kvell is kept in ${folder}`);
    if (!process.env.KVELL_NO_BROWSER) openBrowser(kvell.url);
    const stop = () => void kvell.stop().then(() => process.exit(0));
    // Ctrl+C, a stop, or the window closed (SIGHUP, also on Windows): the file is closed cleanly.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
}

const ranDirectly = (() => {
    try {
        if (typeof require === 'function' && (require('node:sea') as Sea).isSea()) return true;
    } catch {
        // Not the one-file program.
    }
    return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
})();
if (ranDirectly) void main();
