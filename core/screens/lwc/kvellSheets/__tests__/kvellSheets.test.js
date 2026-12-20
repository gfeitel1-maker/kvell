import { readSpreadsheet, fileBytes, decodeText, readXlsx, readZip, readCsv, writeWorkbook, writeZip, utf8Encode, utf8Decode, toBase64, inflateRaw, formatKind, serialToText, sheetName, SheetError } from 'c/kvellSheets';

const zlib = require('zlib');

const inflate = async (bytes) => new Uint8Array(zlib.inflateRawSync(Buffer.from(bytes)));

/**
 * A zip as Excel writes one: each part deflated (method 8), with a central directory. `stored`
 * names the parts left uncompressed (method 0), as some writers do.
 */
function zip(parts, { stored = [], flags = 0, method } = {}) {
    const files = Object.entries(parts).map(([name, text]) => ({ name, data: utf8Encode(text) }));
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
        const plain = stored.includes(f.name);
        const m = method ?? (plain ? 0 : 8);
        const body = m === 8 ? new Uint8Array(zlib.deflateRawSync(Buffer.from(f.data))) : f.data;
        const name = utf8Encode(f.name);
        const extra = new Uint8Array([0xfe, 0xca, 0, 0]); // an extra field, as Excel's "jar" marker
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(flags, 6);
        local.writeUInt16LE(m, 8);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(f.data.length, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(extra.length, 28);
        const cen = Buffer.alloc(46);
        cen.writeUInt32LE(0x02014b50, 0);
        cen.writeUInt16LE(flags, 8);
        cen.writeUInt16LE(m, 10);
        cen.writeUInt32LE(body.length, 20);
        cen.writeUInt32LE(f.data.length, 24);
        cen.writeUInt16LE(name.length, 28);
        cen.writeUInt32LE(offset, 42);
        chunks.push(local, name, extra, body);
        central.push(cen, name);
        offset += 30 + name.length + extra.length + body.length;
    }
    // a folder entry, which has no data
    const folder = utf8Encode('xl/');
    const fc = Buffer.alloc(46);
    fc.writeUInt32LE(0x02014b50, 0);
    fc.writeUInt16LE(folder.length, 28);
    central.push(fc, folder);
    const size = central.reduce((n, c) => n + c.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(files.length + 1, 8);
    end.writeUInt16LE(files.length + 1, 10);
    end.writeUInt32LE(size, 12);
    end.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...chunks, ...central, end]));
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/** A workbook shaped as Excel saves one: shared strings, styles with date and time formats, merged cells. */
function excelWorkbook({ sheets, strings = [], date1904 = false, extraParts = {} }) {
    return zip({
        '[Content_Types].xml': '<Types/>',
        '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="x"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        'xl/workbook.xml': `<?xml version="1.0"?><workbook ${NS}>${date1904 ? '<workbookPr date1904="1"/>' : '<workbookPr/>'}<sheets>${sheets
            .map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
            .join('')}</sheets></workbook>`,
        'xl/_rels/workbook.xml.rels': `<?xml version="1.0"?><Relationships xmlns="x">${sheets
            .map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.target ?? `worksheets/sheet${i + 1}.xml`}"/>`)
            .join('')}<Relationship Id="rId90" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId91" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="/xl/styles.xml"/></Relationships>`,
        'xl/sharedStrings.xml': `<sst ${NS} count="${strings.length}">${strings.map((s) => (s.startsWith('<') ? `<si>${s}</si>` : `<si><t>${s}</t></si>`)).join('')}</sst>`,
        // styles: 0 general, 1 a date (14), 2 a time (custom h:mm AM/PM), 3 date and time (22), 4 a custom date, 5 a number with text in quotes
        'xl/styles.xml': `<styleSheet ${NS}><numFmts count="3"><numFmt numFmtId="164" formatCode="h:mm\\ AM/PM"/><numFmt numFmtId="165" formatCode="[$-409]d\\-mmm\\-yy;@"/><numFmt numFmtId="166" formatCode="0&quot; days&quot;"/></numFmts><cellXfs count="6"><xf numFmtId="0" fontId="0"/><xf numFmtId="14" fontId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" applyNumberFormat="1"></xf><xf numFmtId="22"/><xf numFmtId="165"/><xf numFmtId="166"/></cellXfs></styleSheet>`,
        ...Object.fromEntries(sheets.filter((s) => s.xml).map((s, i) => [s.target ? `xl/${s.target}` : `xl/worksheets/sheet${i + 1}.xml`, s.xml])),
        ...extraParts
    });
}

const sheetXml = (rows, merges = '') => `<?xml version="1.0"?><worksheet ${NS}><dimension ref="A1"/><sheetData>${rows}</sheetData>${merges}</worksheet>`;

describe('IMPORT-1 Kvell reads an Excel workbook in the browser, with no outside library', () => {
    test('IMPORT-1 shared strings, inline strings, numbers, booleans, errors and formulas read as an admin sees them', async () => {
        const bytes = excelWorkbook({
            strings: ['Name', 'Children', '<r><t>Toddlers</t></r><r><t xml:space="preserve"> 1</t></r>', 'Pre-K &amp; Twos', '<t>Ok</t><rPh><t>phonetic</t></rPh>'],
            sheets: [
                {
                    name: 'Rooms',
                    xml: sheetXml(
                        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
                            '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>8</v></c><c r="C2" t="b"><v>1</v></c></row>' +
                            '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><f>4*3</f><v>12</v></c><c r="D4" t="e"><v>#DIV/0!</v></c><c r="E4" t="str"><v>made by a formula</v></c></row>' +
                            '<row r="5"><c r="A5" t="inlineStr"><is><t>Infants &lt;1&gt; _x0041_ &#67;&#x44;&nbsp;</t></is></c><c r="B5" t="s"><v>4</v></c><c r="C5" t="b"><v>0</v></c><c r="D5"/></row>'
                    )
                }
            ]
        });
        const [sheet] = await readXlsx(bytes, { inflate });
        expect(sheet.name).toBe('Rooms');
        expect(sheet.rows).toEqual([['Name', 'Children'], ['Toddlers 1', 8, true], [], ['Pre-K & Twos', 12, null, null, 'made by a formula'], ['Infants <1> A CD&nbsp;', 'Ok', false]]);
    });

    test('IMPORT-1 dates stored as numbers read as dates, times as fractions read as times, in both date systems', async () => {
        const rows =
            '<row r="1"><c r="A1" s="1"><v>46363</v></c><c r="B1" s="2"><v>0.3125</v></c><c r="C1" s="3"><v>46363.75</v></c><c r="D1" s="4"><v>46364</v></c><c r="E1" s="5"><v>3</v></c><c r="F1" s="2"><v>0.99999</v></c></row>' +
            '<row r="2"><c r="A2" s="1"><v>1</v></c><c r="B2" s="1"><v>61</v></c><c r="C2" t="d"><v>2026-12-07T07:30:00</v></c><c r="D2" t="d"><v>2026-12-07</v></c></row>';
        const [sheet] = await readXlsx(excelWorkbook({ sheets: [{ name: 'Dates', xml: sheetXml(rows) }] }), { inflate });
        expect(sheet.rows).toEqual([
            ['2026-12-07', '07:30', '2026-12-07 18:00', '2026-12-08', 3, '00:00'],
            ['1900-01-01', '1900-03-01', '2026-12-07 07:30', '2026-12-07']
        ]);
        const [later] = await readXlsx(excelWorkbook({ date1904: true, sheets: [{ name: 'Dates', xml: sheetXml('<row r="1"><c r="A1" s="1"><v>44901</v></c></row>') }] }), { inflate });
        expect(later.rows).toEqual([['2026-12-07']]);
    });

    test('IMPORT-1 empty cells keep their columns, and merged headers name every column they cover', async () => {
        const rows =
            '<row r="1"><c r="A1" t="inlineStr"><is><t>Teacher</t></is></c><c r="C1" t="inlineStr"><is><t>Hours</t></is></c></row>' +
            '<row r="2"><c r="C2" t="inlineStr"><is><t>Starts</t></is></c><c r="D2" t="inlineStr"><is><t>Ends</t></is></c></row>' +
            '<row r="3"><c r="A3" t="inlineStr"><is><t>Ana Example</t></is></c><c r="C3" s="2"><v>0.3125</v></c><c r="D3" s="2"><v>0.625</v></c></row>' +
            '<row r="4"><c r="C4" s="2"><v>0.5</v></c></row>';
        const [sheet] = await readXlsx(
            excelWorkbook({ sheets: [{ name: 'Usual week', xml: sheetXml(rows, '<mergeCells count="3"><mergeCell ref="C1:D1"/><mergeCell ref="A3:A4"/><mergeCell ref="F9:G9"/><mergeCell ref="bad"/></mergeCells>') }] }),
            { inflate }
        );
        expect(sheet.rows).toEqual([
            ['Teacher', null, 'Hours', 'Hours'],
            [null, null, 'Starts', 'Ends'],
            ['Ana Example', null, '07:30', '15:00'],
            ['Ana Example', null, '12:00']
        ]);
    });

    test('IMPORT-1 rows and cells without references, prefixed tags, stored parts and sheets in other folders still read', async () => {
        const xml = `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>A</x:t></x:is></x:c><x:c><x:v>2</x:v></x:c></x:row><x:row/><x:row><x:c><x:v>3</x:v></x:c></x:row></x:sheetData></x:worksheet>`;
        const bytes = excelWorkbook({ sheets: [{ name: 'Teachers', target: '../xl/other/one.xml', xml: null }, { name: 'Gone', target: 'worksheets/missing.xml' }], extraParts: { 'xl/other/one.xml': xml } });
        const sheets = await readXlsx(bytes, { inflate });
        expect(sheets).toEqual([{ name: 'Teachers', rows: [['A', 2], [], [3]] }]);
        // Every part stored uncompressed reads with no unzipping at all.
        const plain = zip({ 'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/s.xml"/></Relationships>', 'xl/worksheets/s.xml': sheetXml('<row r="1"><c r="A1"><v>1</v></c></row>') }, { stored: ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/s.xml'] });
        expect(await readXlsx(plain)).toEqual([{ name: 'S', rows: [[1]] }]);
    });

    test('IMPORT-1 only XML\'s five named characters are read as escapes: any other name stays as written', async () => {
        const rows = '<row r="1"><c r="A1" t="inlineStr"><is><t>&amp;constructor; &constructor; &toString; &__proto__; &hasOwnProperty; &lt;&gt;&quot;&apos;</t></is></c></row>';
        const [sheet] = await readXlsx(excelWorkbook({ sheets: [{ name: 'S', xml: sheetXml(rows) }] }), { inflate });
        expect(sheet.rows).toEqual([['&constructor; &constructor; &toString; &__proto__; &hasOwnProperty; <>"\'']]);
    });

    test('IMPORT-1 a sheet without its link (r:id) is not read, even beside a link without an Id', async () => {
        const plain = zip({
            'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="Linked" r:id="rId1"/><sheet name="Unlinked"/></sheets></workbook>`,
            'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/s.xml"/><Relationship Type="worksheet" Target="worksheets/t.xml"/></Relationships>',
            'xl/worksheets/s.xml': sheetXml('<row r="1"><c r="A1"><v>1</v></c></row>'),
            'xl/worksheets/t.xml': sheetXml('<row r="1"><c r="A1"><v>2</v></c></row>')
        }, { stored: ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/s.xml', 'xl/worksheets/t.xml'] });
        expect(await readXlsx(plain)).toEqual([{ name: 'Linked', rows: [[1]] }]);
    });

    test('IMPORT-1 the browser\'s DecompressionStream unzips by default', async () => {
        // jsdom has none, so stand one in with the same shape: write the bytes, read them unzipped.
        global.DecompressionStream = class {
            constructor(format) {
                expect(format).toBe('deflate-raw');
                const chunks = [];
                let done;
                const closed = new Promise((r) => {
                    done = r;
                });
                this.writable = { getWriter: () => ({ write: (c) => (chunks.push(c), Promise.resolve()), close: () => (done(), Promise.resolve()) }) };
                let given = false;
                this.readable = {
                    getReader: () => ({
                        read: async () => {
                            await closed;
                            if (given) return { done: true };
                            given = true;
                            return { done: false, value: new Uint8Array(zlib.inflateRawSync(Buffer.concat(chunks.map((c) => Buffer.from(c))))) };
                        }
                    })
                };
            }
        };
        try {
            const book = excelWorkbook({ sheets: [{ name: 'Rooms', xml: sheetXml('<row r="1"><c r="A1"><v>7</v></c></row>') }] });
            expect((await readSpreadsheet('Center.xlsx', book)).sheets[0].rows).toEqual([[7]]);
            expect(await inflateRaw(new Uint8Array(zlib.deflateRawSync(Buffer.from('hello'))))).toEqual(utf8Encode('hello'));
        } finally {
            delete global.DecompressionStream;
        }
        await expect(inflateRaw(new Uint8Array(1))).rejects.toThrow("This browser can't open .xlsx files");
    });

    test('IMPORT-1 a part that unzips to far more than a workbook holds is refused', async () => {
        global.DecompressionStream = class {
            constructor() {
                this.writable = { getWriter: () => ({ write: () => Promise.reject(new Error('broken')), close: () => Promise.resolve() }) };
                this.readable = { getReader: () => ({ read: async () => ({ done: false, value: new Uint8Array(41 * 1024 * 1024) }) }) };
            }
        };
        try {
            await expect(inflateRaw(new Uint8Array(1))).rejects.toThrow(SheetError);
        } finally {
            delete global.DecompressionStream;
        }
    });
});

describe('IMPORT-2 a file Kvell can\'t read is refused in words that say what to do', () => {
    test.each([
        ['an older .xls file', 'Old.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]), 'This is an older Excel file. Save it as .xlsx and try again.'],
        ['a PDF', 'Rooms.pdf', utf8Encode('%PDF-1.4'), 'Save this file as .xlsx or .csv and try again.'],
        ['a Numbers file', 'Rooms.numbers', new Uint8Array([0x50, 0x4b, 3, 4]), 'Save this file as .xlsx or .csv and try again.'],
        ['an OpenDocument sheet', 'Rooms.ods', new Uint8Array([0x50, 0x4b, 3, 4]), 'Save this file as .xlsx or .csv and try again.'],
        // A password-protected .xlsx: Excel's older container (as .xls) holding an "EncryptedPackage" part.
        ['a password-protected .xlsx', 'Locked.xlsx', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, ...Array.from('EncryptionInfo').flatMap((c) => [c.charCodeAt(0), 0]), 0, 0, ...Array.from('EncryptedPackage').flatMap((c) => [c.charCodeAt(0), 0]), 0, 0]), 'This workbook has a password. Save a copy without one and try again.'],
        ['a broken zip', 'Broken.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), "This workbook couldn't be read. Try saving it again in Excel as .xlsx."],
        ['a file over 5 MB', 'Huge.csv', new Uint8Array(5 * 1024 * 1024 + 1), 'larger than 5 MB']
    ])('IMPORT-2 %s', async (label, name, bytes, words) => {
        await expect(readSpreadsheet(name, bytes, { inflate })).rejects.toThrow(words);
    });

    test('IMPORT-2 a password-protected, oddly compressed or cut-short workbook is refused', async () => {
        await expect(readXlsx(zip({ 'xl/workbook.xml': '<workbook/>' }, { flags: 1 }), { inflate })).rejects.toThrow('This workbook has a password. Save a copy without one and try again.');
        await expect(readXlsx(zip({ 'xl/workbook.xml': '<workbook/>' }, { method: 12 }), { inflate })).rejects.toThrow("This workbook couldn't be read.");
        await expect(readXlsx(zip({ '_rels/.rels': '<Relationships/>' }), { inflate })).rejects.toThrow("This workbook couldn't be read.");
        const good = zip({ 'xl/workbook.xml': '<workbook/>' });
        const cut = good.slice();
        cut.set([0, 0, 0, 0], 0); // the local header gone
        await expect(readXlsx(cut, { inflate })).rejects.toThrow("This workbook couldn't be read.");
        const short = good.slice();
        new DataView(short.buffer).setUint32(short.length - 6, 9999, true); // the directory pointing past the end
        await expect(readXlsx(short, { inflate })).rejects.toThrow("This workbook couldn't be read.");
        const big = good.slice();
        const at = big.length - 22 - 46 - 3 - 46 - 'xl/workbook.xml'.length;
        new DataView(big.buffer).setUint32(at + 20, 99999, true); // a size longer than the file
        await expect(readXlsx(big, { inflate })).rejects.toThrow("This workbook couldn't be read.");
    });

    test('IMPORT-2 a sheet with more than 5000 rows is refused as not a center\'s list', async () => {
        const book = excelWorkbook({ sheets: [{ name: 'Big', xml: sheetXml('<row r="5001"><c r="A5001"><v>1</v></c></row>') }] });
        await expect(readXlsx(book, { inflate })).rejects.toThrow('more than 5000 rows');
        await expect(async () => readCsv('a\n'.repeat(5002))).rejects.toThrow("The file has more than 5000 rows. Check that it's the right file.");
    });
});

describe('IMPORT-3 Kvell reads a .csv file as one sheet named after the file', () => {
    test('IMPORT-3 quotes, commas inside quotes, doubled quotes, Windows line ends, a byte-order mark and blank cells', async () => {
        const csv = '﻿Name,Role,Notes\r\n"Example, Ana",Lead,"says ""hi"""\r\n\r\nBen Sample,,\r\n"Two\nlines",x';
        const read = await readSpreadsheet('Teachers.csv', utf8Encode(csv));
        expect(read).toEqual({ fileName: 'Teachers.csv', sheets: [{ name: 'Teachers', rows: [['Name', 'Role', 'Notes'], ['Example, Ana', 'Lead', 'says "hi"'], [], ['Ben Sample'], ['Two\nlines', 'x']] }] });
    });

    test('IMPORT-3 semicolons or tabs, as Excel writes them in some countries, are found from the first line', () => {
        expect(readCsv('Name;Children\nToddlers;8\n')).toEqual([['Name', 'Children'], ['Toddlers', '8']]);
        expect(readCsv('Name\tChildren\rPre-K\t12')).toEqual([['Name', 'Children'], ['Pre-K', '12']]);
        expect(readCsv('')).toEqual([]);
    });

    // The one CSV reader: the import's files and the school calendar's (SETUP-45) both read through it.
    test.each([
        ['commas', 'Date,Name\n9/7/2026,Labor Day', [['Date', 'Name'], ['9/7/2026', 'Labor Day']]],
        ['semicolons', 'Date;Name\n9/7/2026;Labor Day', [['Date', 'Name'], ['9/7/2026', 'Labor Day']]],
        ['tabs', 'Date\tName\n9/7/2026\tLabor Day', [['Date', 'Name'], ['9/7/2026', 'Labor Day']]],
        ['one column', 'Date\n9/7/2026', [['Date'], ['9/7/2026']]],
        ['the separator used most, not the first one seen', 'Date;Name;Notes, if any\n9/7/2026;Labor Day;x', [['Date', 'Name', 'Notes, if any'], ['9/7/2026', 'Labor Day', 'x']]],
        ['a separator inside quotes in the first line not counted', '"Date, day";Name\n9/7/2026;Labor Day', [['Date, day', 'Name'], ['9/7/2026', 'Labor Day']]],
        ['quotes holding a separator, a line break and doubled quotes', 'A,B\n"x, y","Say ""hi""\nthere"', [['A', 'B'], ['x, y', 'Say "hi"\nthere']]],
        ['a byte-order mark and Windows line ends', '﻿A,B\r\n1,2\r\n', [['A', 'B'], ['1', '2']]],
        ['old Mac line ends', 'A,B\r1,2', [['A', 'B'], ['1', '2']]],
        ['blank lines kept as empty rows, so row n is rows[n - 1]', 'A,B\n\n1,2\n , \n3,4', [['A', 'B'], [], ['1', '2'], [], ['3', '4']]],
        ['blank cells as null, trailing ones dropped', 'A,B,C\n,2,\n1,,', [['A', 'B', 'C'], [null, '2'], ['1']]],
        ['the separator found from the first line that isn\'t blank', '\nDate;Name\n9/7/2026;Labor Day', [[], ['Date', 'Name'], ['9/7/2026', 'Labor Day']]],
        ['nothing', '', []]
    ])('IMPORT-3 SETUP-45 the CSV grammar: %s', (label, csv, rows) => {
        expect(readCsv(csv)).toEqual(rows);
    });

    test('IMPORT-3 SETUP-45 a .tsv file is read as one sheet too', async () => {
        const read = await readSpreadsheet('Dates.tsv', utf8Encode('Date\tName\n9/7/2026\tLabor Day'));
        expect(read.sheets).toEqual([{ name: 'Dates', rows: [['Date', 'Name'], ['9/7/2026', 'Labor Day']] }]);
    });
});

describe('IMPORT-3 SETUP-45 a text file is read however a Windows or Mac app saved it', () => {
    const cp1252 = (text) => Uint8Array.from(Array.from(text, (ch) => ({ '\u20ac': 0x80, '\u2019': 0x92, '\u2013': 0x96 })[ch] ?? ch.charCodeAt(0)));
    const utf16 = (text, little) => Uint8Array.from([...(little ? [0xff, 0xfe] : [0xfe, 0xff]), ...Array.from(text).flatMap((ch) => (little ? [ch.charCodeAt(0) & 255, ch.charCodeAt(0) >> 8] : [ch.charCodeAt(0) >> 8, ch.charCodeAt(0) & 255]))]);

    test('IMPORT-3 SETUP-45 a Windows-1252 .csv (an older Excel\'s "CSV", Notepad\'s "ANSI") keeps every row and every letter', async () => {
        const read = await readSpreadsheet('Dates.csv', cp1252('Date,Name\n9/7/2026,Caf\u00e9 day\n9/8/2026,Fall break \u2013 no school\n9/9/2026,Teachers\u2019 day \u20ac'));
        expect(read.sheets[0].rows).toEqual([['Date', 'Name'], ['9/7/2026', 'Caf\u00e9 day'], ['9/8/2026', 'Fall break \u2013 no school'], ['9/9/2026', 'Teachers\u2019 day \u20ac']]);
    });

    test('IMPORT-3 SETUP-45 UTF-8 with or without a byte-order mark, and UTF-16 either way round by its byte-order mark', () => {
        expect(decodeText(utf8Encode('\uFEFFCaf\u00e9 \u2013 \u{1F600}'))).toBe('Caf\u00e9 \u2013 \u{1F600}');
        expect(decodeText(utf8Encode('Caf\u00e9'))).toBe('Caf\u00e9');
        expect(decodeText(utf16('Date,Name\r\n9/7/2026,Caf\u00e9', true))).toBe('Date,Name\r\n9/7/2026,Caf\u00e9');
        expect(decodeText(utf16('Caf\u00e9 \u2013', false))).toBe('Caf\u00e9 \u2013');
        expect(decodeText(new Uint8Array(0))).toBe('');
    });

    test('IMPORT-1 a byte that isn\'t UTF-8 is replaced on its own, never swallowing the comma or line break after it', () => {
        expect(utf8Decode(Uint8Array.from([0x61, 0xe9, 0x2c, 0x62, 0x0a, 0x63]))).toBe('a\uFFFD,b\nc');
        expect(utf8Decode(Uint8Array.from([0xc0, 0xaf, 0xed, 0xa0, 0x80, 0xf4, 0x90, 0x80, 0x80, 0x80, 0xe2, 0x82]))).toBe('\uFFFD'.repeat(12));
        expect(utf8Decode(Uint8Array.from([0x61, 0xe9]), { strict: true })).toBeNull();
    });
});

describe('SETUP-43 a chosen file is read as bytes, in the browser', () => {
    test('SETUP-43 fileBytes gives the file\'s bytes, and fails when the browser can\'t read it', async () => {
        expect(await fileBytes(new File([utf8Encode('Date,Name\n')], 'a.csv'))).toEqual(utf8Encode('Date,Name\n'));
        expect(await fileBytes(new File([], 'empty.csv'))).toEqual(new Uint8Array(0));
        await expect(fileBytes({ name: 'not a file' })).rejects.toThrow();
    });
});

describe('IMPORT-4 the template workbook is written by Kvell itself and reads back as written', () => {
    test('IMPORT-4 sheets, bold headers, widths, numbers, times and text survive a round trip through the reader', async () => {
        const bytes = writeWorkbook([
            { name: 'Rooms', columns: [{ header: 'Room', width: 20 }, { header: 'Children' }, { header: 'Nap starts' }], rows: [['Toddlers 1 & <2>', 8, { time: '12:30' }]] },
            { name: 'Age groups: [new]?', columns: [{ header: 'Age group' }], rows: [[null, '']] }
        ]);
        expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]);
        const book = await readSpreadsheet('template.xlsx', bytes);
        expect(book.sheets).toEqual([
            { name: 'Rooms', rows: [['Room', 'Children', 'Nap starts'], ['Toddlers 1 & <2>', 8, '12:30']] },
            { name: 'Age groups   new', rows: [['Age group'], []] }
        ]);
        const files = readZip(bytes);
        expect(utf8Decode(await files.get('xl/worksheets/sheet1.xml')())).toContain('<col min="1" max="1" width="20" customWidth="1"/>');
        expect(utf8Decode(await files.get('xl/styles.xml')())).toContain('numFmtId="18"');
    });

    test('LEAVE-501 a length of time is written exact to the minute, shown as hours and minutes past 24 hours', async () => {
        const bytes = writeWorkbook([{ name: 'Totals', columns: [{ header: 'Worked' }], rows: [[{ minutes: 425 }], [{ minutes: 1900 }]] }]);
        const files = readZip(bytes);
        const sheet = utf8Decode(await files.get('xl/worksheets/sheet1.xml')());
        expect(sheet).toContain(`<c r="A2" s="3"><v>${425 / 1440}</v></c>`);
        expect(sheet).toContain(`<c r="A3" s="3"><v>${1900 / 1440}</v></c>`);
        const styles = utf8Decode(await files.get('xl/styles.xml')());
        expect(styles).toContain('<numFmt numFmtId="164" formatCode="[h]:mm"/>');
        expect(styles).toMatch(/<cellXfs count="4">(<xf [^>]*\/>){3}<xf numFmtId="164"/);
    });

    test('IMPORT-4 the same workbook is the same bytes every time, and names in any language survive', async () => {
        const one = writeZip([{ name: 'ü.txt', data: 'Ünïcödé 😀' }]);
        expect(writeZip([{ name: 'ü.txt', data: 'Ünïcödé 😀' }])).toEqual(one);
        const files = readZip(one);
        expect(utf8Decode(await files.get('ü.txt')())).toBe('Ünïcödé 😀');
        expect(toBase64(utf8Encode('Kvell'))).toBe('S3ZlbGw=');
        expect(sheetName('')).toBe('Sheet');
        expect(sheetName('x'.repeat(40))).toHaveLength(31);
    });

    // Rust-plan follow-up 18: the cut never splits an emoji, and stays within Excel's 31 however it counts.
    test('SHOW-178 IMPORT-4 a sheet name is cut by whole characters, never half an emoji', () => {
        const SEED = '\u{1F331}';
        const cut = sheetName(`xy${SEED.repeat(20)}`);
        expect([cut, cut.length <= 31]).toEqual([`xy${SEED.repeat(14)}`, true]);
        expect(sheetName(SEED.repeat(10))).toBe(SEED.repeat(10));
    });

    test('IMPORT-4 number formats are told apart: dates, times, both, and plain numbers', () => {
        expect([formatKind(14), formatKind(20), formatKind(22), formatKind(0), formatKind(164, 'h:mm AM/PM'), formatKind(165, 'yyyy-mm-dd'), formatKind(166, '[h]:mm'), formatKind(167, 'mmm'), formatKind(168, 'd/m/yy h:mm'), formatKind(169, '0" hours"'), formatKind(170, '[Red]0.00'), formatKind(171)]).toEqual([
            'date', 'time', 'datetime', null, 'time', 'date', 'time', 'date', 'datetime', null, null, null
        ]);
        expect([serialToText(0.5, 'time'), serialToText(46363.5, 'datetime'), serialToText(0.999999, 'time')]).toEqual(['12:00', '2026-12-07 12:00', '00:00']);
    });
});
