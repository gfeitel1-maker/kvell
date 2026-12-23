/**
 * Reading and writing spreadsheets in the browser, with no outside library (spec 7, D24, D44).
 * Plain JavaScript with no Salesforce import, so the Windows version can reuse it.
 *
 * - fileBytes(file) reads a file the admin chose or dropped, as bytes.
 * - readSpreadsheet(fileName, bytes) reads an Excel workbook (.xlsx: a zip of XML parts, unzipped
 *   with the browser's own DecompressionStream) or a .csv file, into sheets of rows of cells. It is
 *   the one place a file becomes rows: the import and the school calendar both read through it.
 * - writeWorkbook(sheets) writes a small .xlsx (stored, uncompressed), for the import template.
 *
 * A cell is a string, a number, a boolean or null (empty). Dates and times Excel stores as numbers
 * come out as text: a date as "2026-12-07", a time as "07:30" (always two digits for the hour, so
 * it reads as a 24-hour time), both as "2026-12-07 07:30". Merged cells give every cell they cover
 * the value of their first cell, so a header merged over two columns names both. Row n of a sheet
 * is rows[n - 1], blank rows included, so a problem can name the row the admin sees. A workbook saved
 * with Excel's 1904 date system gives each sheet `date1904: true`, so a reader taking a plain number
 * as a date (one in a cell with no date format) counts it from 1904 (kvellDateTime's readDate).
 */

/** a cell as read: text, a number, a boolean, or null (empty) */
export type Cell = string | number | boolean | null;
export type Row = Cell[];
/** a sheet as read */
export type Sheet = { name: string, rows: Row[], date1904?: boolean };
/** a file as read */
export type Spreadsheet = { fileName: string, sheets: Sheet[] };
/** a zip's files, by name, each unzipped when asked for */
export type Files = Map<string, () => Promise<Uint8Array>>;
/** how raw deflate is unzipped */
export type ReadOptions = { inflate?: (data: Uint8Array) => Promise<Uint8Array> };
/** an XML element's attributes (those a workbook's parts are read by named) */
export type Attrs = { Id?: string, Target?: string, Type?: string, date1904?: string, name?: string, 'r:id'?: string, r?: string,
  t?: string, s?: string, numFmtId?: string, formatCode?: string, ref?: string, [name: string]: string | undefined };
export type XmlElement = { attrs: Attrs, body: string | null };
export type FormatKind = 'date' | 'time' | 'datetime';
/** a cell to write */
export type WriteCell = string | number | { time: string } | { minutes: number } | null | undefined;
/** a sheet to write */
export type WriteSheet = { name: string, columns: { header: WriteCell, width?: number }[], rows: WriteCell[][] };
export type ZipFile = { name: string, data: string | Uint8Array };

/** Something about the file itself, said in words an admin can act on. */
export class SheetError extends Error {}

const MAX_FILE = 5 * 1024 * 1024; // a center's workbook is far smaller; anything bigger is not one
const MAX_PART = 40 * 1024 * 1024; // one part unzipped: stops a file built to swell when unzipped
const MAX_ROWS = 5000;

const NOT_READABLE = "This workbook couldn't be read. Try saving it again in Excel as .xlsx.";
const OLD_EXCEL = 'This is an older Excel file. Save it as .xlsx and try again.';
const LOCKED = 'This workbook has a password. Save a copy without one and try again.';
const NO_UNZIP = "This browser can't open .xlsx files. Save each sheet as .csv instead.";
const OTHER_APP = 'Save this file as .xlsx or .csv and try again.';
const TOO_MANY_ROWS = `has more than ${MAX_ROWS} rows. Check that it's the right file.`;

// ---------- text ----------

// Kvell decodes by hand: the browser's TextDecoder isn't everywhere Kvell runs its tests, and one
// way of decoding everywhere gives the same answer everywhere.

/**
 * One UTF-8 character at `i`: [code point, bytes used], or null when the bytes there aren't UTF-8
 * (a stray continuation byte, a cut-short or overlong sequence, a surrogate, past U+10FFFF).
 */
function utf8At(bytes: Uint8Array, i: number): [number, number] | null {
    const b = bytes[i];
    if (b < 0x80) return [b, 1];
    let extra;
    let min;
    let code;
    if (b >= 0xc2 && b <= 0xdf) [extra, min, code] = [1, 0x80, b & 0x1f];
    else if (b >= 0xe0 && b <= 0xef) [extra, min, code] = [2, 0x800, b & 0x0f];
    else if (b >= 0xf0 && b <= 0xf4) [extra, min, code] = [3, 0x10000, b & 0x07];
    else return null;
    for (let k = 1; k <= extra; k++) {
        const c = bytes[i + k];
        if (c === undefined || (c & 0xc0) !== 0x80) return null;
        code = (code << 6) | (c & 0x3f);
    }
    if (code < min || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
    return [code, extra + 1];
}

/**
 * UTF-8 bytes to text. A byte that isn't part of a UTF-8 character becomes U+FFFD on its own, so the
 * bytes after it (a comma, a line break) are never swallowed. With `strict`, null instead.
 */
export function utf8Decode(bytes: Uint8Array, options?: { strict?: false }): string;
export function utf8Decode(bytes: Uint8Array, options: { strict: boolean }): string | null;
export function utf8Decode(bytes: Uint8Array, { strict = false }: { strict?: boolean } = {}): string | null {
    const out: string[] = [];
    for (let i = 0; i < bytes.length; ) {
        const ch = utf8At(bytes, i);
        if (!ch && strict) return null;
        out.push(ch ? String.fromCodePoint(ch[0]) : '�');
        i += ch ? ch[1] : 1;
    }
    return out.join('');
}

// Windows-1252 (what Excel and Notepad on Windows write when not told otherwise) differs from
// Latin-1 only in 0x80 to 0x9F; the five bytes it leaves unused stay as their Latin-1 code.
const CP1252 = [
    0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
    0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178
];

function cp1252Decode(bytes: Uint8Array): string {
    const out: string[] = [];
    for (const b of bytes) out.push(String.fromCharCode(b >= 0x80 && b < 0xa0 ? CP1252[b - 0x80] : b));
    return out.join('');
}

function utf16Decode(bytes: Uint8Array, littleEndian: boolean): string {
    const out: string[] = [];
    for (let i = 0; i + 1 < bytes.length; i += 2) out.push(String.fromCharCode(littleEndian ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]));
    return out.join('');
}

/**
 * A text file's bytes as text, however a Windows or Mac app saved it: UTF-16 (little- or big-endian,
 * by its byte-order mark, as Notepad's "Unicode" writes it), UTF-8 (with or without a byte-order
 * mark), else Windows-1252 (an older Excel's "CSV" or Notepad's "ANSI"). The byte-order mark is not
 * part of the text.
 */
export function decodeText(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return utf16Decode(bytes.subarray(2), true);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return utf16Decode(bytes.subarray(2), false);
    const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
    return utf8Decode(body, { strict: true }) ?? cp1252Decode(body);
}

/** Text to UTF-8 bytes. */
export function utf8Encode(text: string): Uint8Array {
    const out: number[] = [];
    for (const ch of text) {
        const c = ch.codePointAt(0) as number; // a character always has one
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return Uint8Array.from(out);
}

/** Bytes as base64, for a download link. */
export function toBase64(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
}

/** A chosen or dropped file's bytes (FileReader, which every browser Kvell runs in has). */
export function fileBytes(file: Blob): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        // Read as an ArrayBuffer (readAsArrayBuffer, below).
        reader.onload = () => resolve(new Uint8Array((reader.result as ArrayBuffer | null) ?? new ArrayBuffer(0)));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });
}

// ---------- zip ----------

/** Unzips raw deflate with the browser's DecompressionStream. */
export async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
    if (typeof DecompressionStream === 'undefined') throw new SheetError(NO_UNZIP);
    const stream = new DecompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    // A broken part fails the read below, which says so; the writer's own failure adds nothing.
    // The cast only narrows TypeScript's byte-array types: write() is declared to take bytes over a plain
    // ArrayBuffer, and Uint8Array's type also allows a shared one.
    Promise.all([writer.write(data as Uint8Array<ArrayBuffer>), writer.close()]).catch(ignore);
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
         
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_PART) throw new SheetError(NOT_READABLE);
        chunks.push(value);
    }
    return join(chunks, total);
}

function ignore() {}

function join(chunks: readonly Uint8Array[], total: number): Uint8Array {
    const out = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
        out.set(c, at);
        at += c.length;
    }
    return out;
}

/**
 * The files in a zip, by name: each a function giving its bytes (unzipped only when asked for).
 * `inflate` unzips raw deflate; the browser's DecompressionStream by default.
 */
export function readZip(bytes: Uint8Array, { inflate = inflateRaw }: ReadOptions = {}): Files {
    const b = bytes;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let end = -1;
    for (let i = b.length - 22; i >= 0 && i >= b.length - 22 - 65535; i--) {
        if (dv.getUint32(i, true) === 0x06054b50) {
            end = i;
            break;
        }
    }
    if (end < 0) throw new SheetError(NOT_READABLE);
    const count = dv.getUint16(end + 10, true);
    let at = dv.getUint32(end + 16, true);
    const files: Files = new Map();
    for (let n = 0; n < count; n++) {
        if (at + 46 > b.length || dv.getUint32(at, true) !== 0x02014b50) throw new SheetError(NOT_READABLE);
        const flags = dv.getUint16(at + 8, true);
        const method = dv.getUint16(at + 10, true);
        const size = dv.getUint32(at + 20, true);
        const nameLength = dv.getUint16(at + 28, true);
        const local = dv.getUint32(at + 42, true);
        const name = utf8Decode(b.subarray(at + 46, at + 46 + nameLength));
        at += 46 + nameLength + dv.getUint16(at + 30, true) + dv.getUint16(at + 32, true);
        if (name.endsWith('/')) continue;
        if (flags & 1) throw new SheetError(LOCKED);
        if (local + 30 > b.length || dv.getUint32(local, true) !== 0x04034b50) throw new SheetError(NOT_READABLE);
        const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const data = b.subarray(start, start + size);
        if (data.length < size) throw new SheetError(NOT_READABLE);
        if (method === 0) files.set(name, () => Promise.resolve(data));
        else if (method === 8) files.set(name, () => inflate(data));
        else files.set(name, () => Promise.reject(new SheetError(NOT_READABLE)));
    }
    return files;
}

// ---------- XML (only the little a workbook needs) ----------

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function unescapeXml(text: string): string {
    return text
        .replace(/_x([0-9A-Fa-f]{4})_/g, (m, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&(#[xX][0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => {
            // Only XML's five named characters; any other name (constructor, toString) stays as written.
            if (e[0] !== '#') return Object.hasOwn(ENTITIES, e) ? (ENTITIES as Record<string, string>)[e] : m;
            return String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
        });
}

function attributes(tag: string): Attrs {
    const out: Attrs = {};
    for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1].replace(/^\w+:/, (p) => (p === 'r:' ? 'r:' : ''))] = unescapeXml(m[2] ?? m[3]);
    return out;
}

/** Every element named `name` (with any namespace prefix): [{ attrs, body }]; body is null when self-closing. */
function elements(xml: string, name: string): XmlElement[] {
    const out: XmlElement[] = [];
    const re = new RegExp(`<(?:[\\w.-]+:)?${name}(?=[\\s/>])([^>]*?)(/?)>`, 'g');
    let m;
    while ((m = re.exec(xml))) {
        if (m[2] === '/') {
            out.push({ attrs: attributes(m[1]), body: null });
            continue;
        }
        const close = new RegExp(`</(?:[\\w.-]+:)?${name}>`, 'g');
        close.lastIndex = re.lastIndex;
        const c = close.exec(xml);
        const body = c ? xml.slice(re.lastIndex, c.index) : '';
        out.push({ attrs: attributes(m[1]), body });
        if (c) re.lastIndex = c.index + c[0].length;
    }
    return out;
}

/** The words of a string item or inline string: every <t>, leaving out phonetic guides. */
function textOf(body: string | null | undefined): string {
    const plain = (body ?? '').replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
    return elements(plain, 't').map((t) => unescapeXml(t.body ?? '')).join('');
}

// ---------- dates, times and number formats ----------

const DATE_FORMATS = new Set([14, 15, 16, 17, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58]);
const TIME_FORMATS = new Set([18, 19, 20, 21, 45, 46, 47]);

/** 'date', 'time', 'datetime' or null, for a number format's id and code. */
export function formatKind(id: number, code?: string | null | undefined): FormatKind | null {
    if (DATE_FORMATS.has(id)) return 'date';
    if (TIME_FORMATS.has(id)) return 'time';
    if (id === 22) return 'datetime';
    if (!code) return null;
    // Quoted words, escaped characters and colours or conditions don't count; [h] (hours elapsed) does.
    const bare = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[(?![hms]+\])[^\]]*\]/gi, '').toLowerCase().split(';')[0];
    const hasTime = /[hs]/.test(bare);
    const hasDate = /[yd]/.test(bare) || (/m/.test(bare) && !hasTime);
    if (hasDate && hasTime) return 'datetime';
    if (hasDate) return 'date';
    return hasTime ? 'time' : null;
}

const pad: (n: number) => string = (n) => String(n).padStart(2, '0');

/** An Excel serial number as text, by the kind of format the cell has. */
export function serialToText(serial: number, kind: FormatKind, date1904: boolean = false): string {
    let days = Math.floor(serial);
    let minutes = Math.round((serial - days) * 1440);
    if (minutes === 1440) {
        days += 1;
        minutes = 0;
    }
    const time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    if (kind === 'time') return time;
    // Excel counts 1900 as a leap year, so serials before March 1, 1900 are a day off.
    const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const date = new Date(base + (date1904 || days >= 61 ? days : days + 1) * 86400000).toISOString().slice(0, 10);
    return kind === 'date' ? date : `${date} ${time}`;
}

// ---------- workbooks ----------

function columnIndex(ref: string): number {
    const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? '';
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}

function rowIndex(ref: string): number {
    return Number(/\d+$/.exec(ref)?.[0]) - 1;
}

function resolvePath(base: string, target: string): string {
    if (target.startsWith('/')) return target.slice(1);
    const parts = base.split('/').slice(0, -1);
    for (const p of target.split('/')) {
        if (p === '..') parts.pop();
        else if (p !== '.') parts.push(p);
    }
    return parts.join('/');
}

function relsPath(part: string): string {
    const i = part.lastIndexOf('/');
    return `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`;
}

async function text(files: Files, name: string): Promise<string | null> {
    const get = files.get(name);
    return get ? utf8Decode(await get()) : null;
}

async function relationships(files: Files, part: string): Promise<Record<string, { target: string, type: string }>> {
    const xml = (await text(files, relsPath(part))) ?? '';
    // A relationship without an Id is filed under "undefined"; only a sheet whose r:id is that very text would find it (readXlsx).
    return Object.fromEntries(elements(xml, 'Relationship').map((r) => [r.attrs.Id as string, { target: resolvePath(part, r.attrs.Target ?? ''), type: r.attrs.Type ?? '' }]));
}

/** An .xlsx workbook's sheets: [{ name, rows }], with `date1904: true` when it uses Excel's 1904 date system. */
export async function readXlsx(bytes: Uint8Array, options: ReadOptions = {}): Promise<Sheet[]> {
    const files = readZip(bytes, options);
    const top = await relationships(files, '');
    const workbookPath = Object.values(top).find((r) => r.type.endsWith('/officeDocument'))?.target ?? 'xl/workbook.xml';
    const workbook = await text(files, workbookPath);
    if (workbook === null) throw new SheetError(NOT_READABLE);
    const rels = await relationships(files, workbookPath);
    const date1904 = elements(workbook, 'workbookPr').some((p) => /^(1|true)$/.test(p.attrs.date1904 ?? ''));
    const find: (type: string) => string | undefined = (type) => Object.values(rels).find((r) => r.type.endsWith(type))?.target;
    const strings = elements((await text(files, find('/sharedStrings') ?? 'xl/sharedStrings.xml')) ?? '', 'si').map((si) => textOf(si.body));
    const kinds = styleKinds((await text(files, find('/styles') ?? 'xl/styles.xml')) ?? '');
    const sheets: Sheet[] = [];
    for (const sheet of elements(workbook, 'sheet')) {
        // A sheet without its link is not read, even beside a link without an Id.
        const target = sheet.attrs['r:id'] === undefined ? undefined : rels[sheet.attrs['r:id']]?.target;
         
        const xml = target ? await text(files, target) : null;
        if (xml === null) continue; // a chart sheet or a sheet that isn't there: nothing to read
        sheets.push({ name: sheet.attrs.name ?? '', rows: readSheet(xml, strings, kinds, date1904), ...(date1904 ? { date1904 } : {}) });
    }
    return sheets;
}

/** For each cell style (by index), whether its number format is a date, a time or both. */
function styleKinds(xml: string): (FormatKind | null)[] {
    const codes = Object.fromEntries(elements(xml, 'numFmt').map((f) => [Number(f.attrs.numFmtId), f.attrs.formatCode]));
    const xfs = elements(xml, 'cellXfs')[0]?.body ?? '';
    return [...xfs.matchAll(/<(?:\w+:)?xf\b([^>]*)>/g)].map((m) => {
        const id = Number(attributes(m[1]).numFmtId ?? 0);
        return formatKind(id, codes[id]);
    });
}

function readSheet(xml: string, strings: readonly string[], kinds: readonly (FormatKind | null)[], date1904: boolean): Row[] {
    const rows: Row[] = [];
    let next = 0;
    for (const row of elements(xml, 'row')) {
        const r = row.attrs.r ? Number(row.attrs.r) - 1 : next;
        next = r + 1;
        if (r >= MAX_ROWS) throw new SheetError(`A sheet ${TOO_MANY_ROWS}`);
        const cells: (Cell | undefined)[] = [];
        let col = 0;
        for (const c of elements(row.body ?? '', 'c')) {
            col = c.attrs.r ? columnIndex(c.attrs.r) : col;
            cells[col] = cellValue(c, strings, kinds, date1904);
            col += 1;
        }
        rows[r] = trimEnd(cells);
    }
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    for (const m of elements(xml, 'mergeCell')) fillMerge(rows, m.attrs.ref ?? '');
    return rows;
}

function cellValue(c: XmlElement, strings: readonly string[], kinds: readonly (FormatKind | null)[], date1904: boolean): Cell {
    const type = c.attrs.t ?? 'n';
    const body = c.body ?? '';
    if (type === 'inlineStr') return textOf(elements(body, 'is')[0]?.body) || null;
    const v = elements(body, 'v')[0]?.body;
    if (v === undefined || v === null || v === '') return null;
    const raw = unescapeXml(v);
    if (type === 's') return strings[Number(raw)] ?? null;
    if (type === 'str') return raw;
    if (type === 'b') return raw === '1' || raw === 'true';
    if (type === 'e') return null;
    if (type === 'd') return isoText(raw);
    const n = Number(raw);
    if (!Number.isFinite(n)) return raw;
    const kind = kinds[Number(c.attrs.s ?? 0)];
    return kind ? serialToText(n, kind, date1904) : n;
}

/** A date cell written as ISO text ("2026-12-07T07:30:00"), as Kvell writes dates and times. */
function isoText(raw: string): string {
    const m = /^(\d{4}-\d{2}-\d{2})?T?(\d{2}:\d{2})?/.exec(raw);
    const date = m?.[1];
    const time = m?.[2];
    if (date && time && time !== '00:00') return `${date} ${time}`;
    return date ?? time ?? raw;
}

function trimEnd(cells: ArrayLike<Cell | undefined>): Row {
    const out = Array.from(cells, (c) => (c === undefined ? null : c));
    while (out.length && out[out.length - 1] === null) out.pop();
    return out;
}

/** Every cell a merged range covers takes its first cell's value. */
function fillMerge(rows: Row[], ref: string) {
    const [a, b = a] = ref.split(':');
    const [r1, c1, r2, c2] = [rowIndex(a), columnIndex(a), rowIndex(b), columnIndex(b)];
    if (!(r1 >= 0 && c1 >= 0 && r2 >= r1 && c2 >= c1) || r2 - r1 > MAX_ROWS || c2 - c1 > 200) return;
    const value = rows[r1]?.[c1] ?? null;
    if (value === null) return;
    for (let r = r1; r <= r2; r++) {
        rows[r] ??= [];
        for (let c = c1; c <= c2; c++) if (rows[r][c] === undefined || rows[r][c] === null) rows[r][c] = value;
        rows[r] = trimEnd(rows[r]);
    }
}

// ---------- CSV ----------

/**
 * A .csv file's rows. Commas, semicolons or tabs, whichever the first line with anything on it uses
 * most outside quotes; quotes as Excel writes them. Blank lines stay as empty rows, so row n is
 * rows[n - 1].
 */
export function readCsv(source: string): Row[] {
    const csv = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source; // a byte-order mark, as Excel starts a UTF-8 .csv
    const first = (csv.split(/\r\n|\r|\n/).find((line) => line.trim()) ?? '').replace(/"[^"]*"/g, '');
    // Each a delimiter and its count (the cast).
    const delimiter = [',', ';', '\t'].map((d) => ([d, first.split(d).length] as [string, number])).sort((x, y) => y[1] - x[1])[0][0];
    const rows: Row[] = [];
    let row: Cell[] = [];
    let cell = '';
    let quoted = false;
    const endCell = () => {
        row.push(cell.trim() === '' ? null : cell);
        cell = '';
    };
    const endRow = () => {
        endCell();
        rows.push(trimEnd(row));
        row = [];
        if (rows.length > MAX_ROWS) throw new SheetError(`The file ${TOO_MANY_ROWS}`);
    };
    for (let i = 0; i < csv.length; i++) {
        const ch = csv[i];
        if (quoted) {
            if (ch === '"' && csv[i + 1] === '"') {
                cell += '"';
                i++;
            } else if (ch === '"') quoted = false;
            else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === delimiter) endCell();
        else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && csv[i + 1] === '\n') i++;
            endRow();
        } else cell += ch;
    }
    if (cell !== '' || row.length) endRow();
    return rows;
}

// ---------- any spreadsheet ----------

/**
 * A spreadsheet file the admin chose: { fileName, sheets: [{ name, rows }] }. A .csv (or .tsv)
 * file is one sheet, named after the file. Anything else is refused with what to do instead.
 */
export async function readSpreadsheet(fileName: string, bytes: Uint8Array, options: ReadOptions = {}): Promise<Spreadsheet> {
    if (bytes.length > MAX_FILE) throw new SheetError("This file is larger than 5 MB. Check that it's the right one.");
    const name = fileName.trim();
    if (/\.(numbers|ods)$/i.test(name)) throw new SheetError(OTHER_APP);
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { fileName: name, sheets: await readXlsx(bytes, options) };
    // Excel keeps a password-protected .xlsx inside the same container as an older .xls; only the
    // protected one holds an "EncryptedPackage" part.
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) throw new SheetError(holdsName(bytes, 'EncryptedPackage') ? LOCKED : OLD_EXCEL);
    if (/\.(csv|tsv|txt)$/i.test(name)) return { fileName: name, sheets: [{ name: name.replace(/\.[^.]+$/, ''), rows: readCsv(decodeText(bytes)) }] };
    throw new SheetError(OTHER_APP);
}

/** Whether a part named `name` (written in UTF-16, as an older Office container names its parts) is in the bytes. */
function holdsName(bytes: Uint8Array, name: string): boolean {
    const want = Array.from(name).flatMap((ch) => [ch.charCodeAt(0), 0]);
    outer: for (let i = 0; i + want.length <= bytes.length; i++) {
        for (let k = 0; k < want.length; k++) if (bytes[i + k] !== want[k]) continue outer;
        return true;
    }
    return false;
}

// ---------- writing ----------

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array): number {
    if (!crcTable) {
        crcTable = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            crcTable[n] = c >>> 0;
        }
    }
    let crc = 0xffffffff;
    for (const b of bytes) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

/** A zip of the given files ([{ name, data }], data as text or bytes), stored without compression. */
export function writeZip(files: readonly ZipFile[]): Uint8Array {
    const parts: Uint8Array[] = [];
    const central: Uint8Array[] = [];
    let offset = 0;
    for (const f of files) {
        const name = utf8Encode(f.name);
        const data = typeof f.data === 'string' ? utf8Encode(f.data) : f.data;
        const crc = crc32(data);
        const head = new Uint8Array(30 + name.length);
        const h = new DataView(head.buffer);
        h.setUint32(0, 0x04034b50, true);
        h.setUint16(4, 20, true);
        h.setUint16(6, 0x0800, true); // names in UTF-8
        h.setUint16(12, 0x21, true); // January 1, 1980: the same bytes every time
        h.setUint32(14, crc, true);
        h.setUint32(18, data.length, true);
        h.setUint32(22, data.length, true);
        h.setUint16(26, name.length, true);
        head.set(name, 30);
        const entry = new Uint8Array(46 + name.length);
        const e = new DataView(entry.buffer);
        e.setUint32(0, 0x02014b50, true);
        e.setUint16(4, 20, true);
        e.setUint16(6, 20, true);
        e.setUint16(8, 0x0800, true);
        e.setUint16(14, 0x21, true);
        e.setUint32(16, crc, true);
        e.setUint32(20, data.length, true);
        e.setUint32(24, data.length, true);
        e.setUint16(28, name.length, true);
        e.setUint32(42, offset, true);
        entry.set(name, 46);
        parts.push(head, data);
        central.push(entry);
        offset += head.length + data.length;
    }
    const size = central.reduce((n, c) => n + c.length, 0);
    const end = new Uint8Array(22);
    const d = new DataView(end.buffer);
    d.setUint32(0, 0x06054b50, true);
    d.setUint16(8, files.length, true);
    d.setUint16(10, files.length, true);
    d.setUint32(12, size, true);
    d.setUint32(16, offset, true);
    const all = [...parts, ...central, end];
    return join(all, all.reduce((n, p) => n + p.length, 0));
}

const escapeXml: (s: unknown) => string = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function columnName(index: number): string {
    let n = index + 1;
    let out = '';
    while (n > 0) {
        const r = (n - 1) % 26;
        out = String.fromCharCode(65 + r) + out;
        n = Math.floor((n - 1) / 26);
    }
    return out;
}

/**
 * A sheet's name as Excel allows: at most 31 characters, none of []:*?/\ . Cut by whole characters,
 * never half an emoji, and within 31 however Excel counts one (SHOW-178).
 */
export function sheetName(name: unknown): string {
    let fit = '';
    for (const c of String(name).replace(/[[\]:*?/\\]/g, ' ').trim()) {
        if (fit.length + c.length > 31) break;
        fit += c;
    }
    return fit.trim() || 'Sheet';
}

/**
 * An .xlsx workbook: sheets [{ name, columns: [{ header, width }], rows: [[cell]] }], with the
 * header row in bold and kept in view. A cell is text, a number, { time: "07:30" } (written as
 * Excel's own time, shown like 7:30 AM), or { minutes: 425 } (a length of time, exact to the minute,
 * shown as hours and minutes like 7:05 and past 24 hours like 31:40, so a sum of them is exact too).
 */
export function writeWorkbook(sheets: readonly WriteSheet[]): Uint8Array {
    const files = [
        {
            name: '[Content_Types].xml',
            data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
                .map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
                .join('')}</Types>`
        },
        {
            name: '_rels/.rels',
            data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
        },
        {
            name: 'xl/workbook.xml',
            data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
                .map((s, i) => `<sheet name="${escapeXml(sheetName(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
                .join('')}</sheets></workbook>`
        },
        {
            name: 'xl/_rels/workbook.xml.rels',
            data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
                .map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
                .join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
        },
        {
            name: 'xl/styles.xml',
            data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="[h]:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="18" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>'
        },
        ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) }))
    ];
    return writeZip(files);
}

function sheetXml(sheet: WriteSheet): string {
    const cell: (value: WriteCell, r: number, c: number, style: number) => string = (value, r, c, style) => {
        const ref = `${columnName(c)}${r}`;
        if (value === null || value === undefined || value === '') return '';
        if (typeof value === 'number') return `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${value}</v></c>`;
        if (typeof value === 'object' && 'minutes' in value) return `<c r="${ref}" s="3"><v>${value.minutes / 1440}</v></c>`;
        if (typeof value === 'object') {
            const [h, m] = value.time.split(':').map(Number);
            return `<c r="${ref}" s="2"><v>${(h * 60 + m) / 1440}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    };
    const header = `<row r="1">${sheet.columns.map((col, c) => cell(col.header, 1, c, 1)).join('')}</row>`;
    const body = sheet.rows.map((row, i) => `<row r="${i + 2}">${row.map((v, c) => cell(v, i + 2, c, 0)).join('')}</row>`).join('');
    const cols = sheet.columns.map((col, c) => `<col min="${c + 1}" max="${c + 1}" width="${col.width ?? 18}" customWidth="1"/>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${header}${body}</sheetData></worksheet>`;
}
