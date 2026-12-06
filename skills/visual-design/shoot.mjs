// Drives a throwaway headless Chrome through every Kvell preview screen and saves full-size screenshots.
/* global process, setTimeout, fetch, Buffer, console, WebSocket */
// Usage: node shoot.mjs <outDir> [width] [height]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
const W = Number(process.argv[3] || 1440), H = Number(process.argv[4] || 900);
mkdirSync(out, { recursive: true });
const profile = join(out, '..', `.chrome-profile-${W}`);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--no-first-run',
  '--disable-extensions', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const waiting = new Map();
async function connect() {
  for (let i = 0; i < 50; i++) {
    try { const list = await (await fetch('http://127.0.0.1:9333/json')).json(); const page = list.find((t) => t.type === 'page'); if (page) return page.webSocketDebuggerUrl; } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}
function send(method, params = {}) { const n = ++id; ws.send(JSON.stringify({ id: n, method, params })); return new Promise((res, rej) => waiting.set(n, { res, rej })); }
async function js(expr) { const r = await send('Runtime.evaluate', { expression: `(async()=>{${DEEP}; ${expr}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'js error'); return r.result.value; }
const DEEP = `function deep(root, sel, out=[]) { root.querySelectorAll('*').forEach(e => { if (e.matches(sel)) out.push(e); if (e.shadowRoot) deep(e.shadowRoot, sel, out); }); return out; }
function nav(name){ const b=[...deep(document,'c-kvell-nav')[0].shadowRoot.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(name)); b.click(); }
function clickText(host, re, n=0){ const root=deep(document,host)[0].shadowRoot; const b=[...root.querySelectorAll('button,[role=button],a')].filter(b=>re.test(b.textContent.trim())||re.test(b.getAttribute('aria-label')||''))[n]; if(!b) throw new Error('no '+re+' in '+host); b.click(); }
function view(key){ deep(document,'c-kvell-app')[0].shadowRoot.querySelector('[data-view='+key+']').click(); }
const wait=ms=>new Promise(r=>setTimeout(r,ms));`;
async function shot(name) {
  await sleep(700);
  const { cssContentSize } = await send('Page.getLayoutMetrics');
  const h = Math.min(Math.ceil(cssContentSize.height), 4000);
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: h, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  if (process.env.AX) await ax(name);
  console.log('saved', name);
}
// What a screen reader is told (role, name, state), and the first 60 stops of the Tab key.
async function ax(name) {
  const { nodes } = await send('Accessibility.getFullAXTree');
  const lines = nodes.filter((n) => !n.ignored && n.role && !['generic', 'none', 'StaticText', 'InlineTextBox', 'LineBreak'].includes(n.role.value))
    .map((n) => { const st = (n.properties || []).filter((p) => ['checked', 'pressed', 'expanded', 'disabled', 'selected', 'invalid', 'required'].includes(p.name) && p.value?.value && p.value.value !== 'false').map((p) => `${p.name}=${p.value.value}`); return `${n.role.value}: ${(n.name?.value || '').replace(/\s+/g, ' ').slice(0, 140)}${st.length ? ' [' + st.join(',') + ']' : ''}`; });
  const tabs = [];
  await js(`document.activeElement && document.activeElement.blur(); window.scrollTo(0,0)`);
  for (let i = 0; i < 60; i++) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    tabs.push(await js(`let e=document.activeElement; while(e&&e.shadowRoot&&e.shadowRoot.activeElement) e=e.shadowRoot.activeElement; if(!e) return '(none)'; const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); return (e.tagName.toLowerCase())+' "'+((e.getAttribute('aria-label')||e.textContent||e.value||'').replace(/\\s+/g,' ').trim().slice(0,60))+'" outline='+(cs.outlineStyle!=='none'||cs.boxShadow!=='none'?'yes':'NO')+(r.width===0?' INVISIBLE':'')`));
  }
  // Anything cut off or pushed sideways: a box whose content is wider than it (the cut-off teacher panel, round 3).
  // Screen-reader-only text, anything hidden by clip-path: inset(50%) or a 1px clip until focused (the grid's skip
  // button), words cut short with an ellipsis on purpose (a month cell, whole on hover) and the time grids
  // (which scroll sideways on purpose) are left out.
  const cut = await js(`const hidden=(e)=>{ for (let n=e; n; n=n.parentElement||n.getRootNode().host) { const c=getComputedStyle(n); if (/^inset\\(50%/.test(c.clipPath) || (c.position==='absolute' && c.clip!=='auto' && c.width==='1px')) return true; } return false; }; const out=[]; for (const e of deep(document,'*')) { const cs=getComputedStyle(e); if (!['hidden','clip','auto'].includes(cs.overflowX) || e.clientWidth===0 || e.classList.contains('sr') || e.classList.contains('skip') || hidden(e) || cs.textOverflow==='ellipsis' || e.closest('.kv-grid, .scroller, .kv-tabs, table')) continue; if (e.scrollWidth > e.clientWidth + 1) out.push((e.tagName.toLowerCase()+'.'+[...e.classList].join('.')+' "'+(e.textContent||'').replace(/\\s+/g,' ').trim().slice(0,50)+'" by '+(e.scrollWidth-e.clientWidth)+'px')); } return out.slice(0,30);`);
  if (cut.length) console.log(`CUT OFF on ${name}: ${cut.join('; ')}`);
  writeFileSync(join(out, `${name}.ax.txt`), `# Screen reader view\n${lines.join('\n')}\n\n# Tab order (first 60)\n${tabs.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\n# Cut off (content wider than its box, hidden)\n${cut.length ? cut.join('\n') : 'none'}\n`);
}
const STEPS = [
  ['01-today', `nav('Today')`],
  ['02-coverage-rooms', `nav('Coverage'); await wait(300); view('rooms')`],
  ['03-assign-cover', `const dv=deep(document,'c-kvell-daily-view')[0].shadowRoot; [...dv.querySelectorAll('button')].find(b=>/under/i.test(b.getAttribute('aria-label')||'')).click()`],
  ['04-coverage-teachers', `view('teachers')`],
  ['04b-coverage-week', `view('week')`],
  ['04c-coverage-month', `view('month')`],
  ['04d-calendar', `view('rooms'); nav('Calendar')`],
  ['05-rooms', `nav('Rooms')`],
  ['06-room-editor', `clickText('c-kvell-rooms', /^Infants 1/)`],
  ['07-room-week', `clickText('c-kvell-rooms', /Open its week/)`],
  ['08-age-group-editor', `nav('Rooms'); await wait(600); const r=deep(document,'c-kvell-rooms')[0].shadowRoot; r.querySelector('[data-list=ageGroups]').querySelectorAll('button:not([data-action])')[1].click()`],
  ['09-add-room', `clickText('c-kvell-rooms', /^Add room/)`],
  ['10-teachers', `nav('Teachers')`],
  ['11-teacher-editor', `clickText('c-kvell-teachers', /Avery Brookfield/)`],
  ['12-teacher-week', `clickText('c-kvell-teachers', /Open their week/)`],
  ['13-time-off', `nav('Time off')`],
  ['14-leave-request', `clickText('c-kvell-leave', /Lane Brookfield/)`],
  ['15-leave-add', `clickText('c-kvell-leave', /^Add request/)`],
  ['16-absence-records', `clickText('c-kvell-leave', /^Absence records/)`],
  ['17-setup-center', `nav('Setup')`],
  ['18-setup-words', `clickText('c-kvell-setup', /^Words/)`],
  ['19-setup-reasons', `clickText('c-kvell-setup', /^Absence reason/)`],
  ['20-setup-special', `clickText('c-kvell-setup', /^Special days/)`],
  ['22-to-send', `nav('To send')`],
  ['23-to-send-draft', `const r=deep(document,'c-kvell-to-send')[0].shadowRoot; r.querySelector('button.kv-row').click()`],
  ['24-history', `nav('History')`],
  ['21-print-plan', `window.print=()=>{}; nav('Today'); await wait(600); clickText('c-kvell-home', /Print the daily plan/); await wait(800)`, 'print'],
];
try {
  ws = new WebSocket(await connect());
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); } });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://localhost:5310/?shots=1' });
  await sleep(3000);
  for (const [name, step, media] of STEPS.filter(([n])=>!process.env.ONLY||process.env.ONLY.split(',').some(o=>n.startsWith(o)))) {
    try { await js(step); if (media) await send('Emulation.setEmulatedMedia', { media }); await shot(name); if (media) await send('Emulation.setEmulatedMedia', { media: '' }); } catch (e) { console.log('FAILED', name, e.message); }
  }
} finally {
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}
