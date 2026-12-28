export const esc = (v: string) =>
    v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export const row = (a: string, b = '') => `<div class="kv-row row kv-small-muted"><strong>${a}</strong>${b}</div>`;
export const select = (label: string, key: string, opts: string[], value: number, allowed?: (option:number)=>boolean) =>
    `<label class="kv-field">${label}<select class="kv-select" name="${key}">${opts.map((s, i) => `<option value="${i}" ${allowed && !allowed(i) ? 'disabled' : ''} ${i === value ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>`;
export const field = (label: string, key: string, value = '', type = 'text', required = true) =>
    `<label class="kv-field">${label}<input class="kv-input" ${required ? 'required' : ''} maxlength="75" type="${type}" name="${key}" value="${esc(value)}"></label>`;
export const form = (a: string, body: string, label = 'Save') =>
    `<form class="kv-actions" data-action="${a}">${body}<button class="kv-button">${label}</button></form>`;
export const expand = (title: string, detail: string, body: string) =>
    `<details class="kv-fold"><summary class="kv-fold-head"><b>${title}</b><span>${detail}</span></summary>${body}</details>`;
