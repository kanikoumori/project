import test from 'node:test';
import assert from 'node:assert/strict';
import { convertLegacyBlockForRender, convertLegacyBlocksForRender } from
    '../../resources/js/editor/services/LegacyBlockRenderInput.js';
import { createBlockRenderContracts } from '../../resources/js/editor/services/BlockRenderContracts.js';
import { prepareBlockRenderInput } from '../../resources/js/editor/services/BlockRenderInput.js';

// Fixture policy only; no V03 persistence ranges are decided here.
const contracts = createBlockRenderContracts({
    padding: [0, 200], fontSize: [8, 128], lineHeight: [1, 3], letterSpacing: [-5, 20],
    hrThickness: [1, 20], hrMargin: [0, 100], listFontSize: [8, 128],
    dividerThickness: [1, 20], dividerMargin: [0, 100],
    embedWidth: [20, 100], embedHeight: [150, 800]
});
const legacy = (type, data, settings = null) => ({
    id: 7, page_id: 1, parent_id: null, sort_order: 0, type, data, settings,
    created_at: null, updated_at: '2026-12-29T00:00:00Z'
});
const convert = (b, c = contracts) => convertLegacyBlockForRender(b, c);
const project = (b, device) => prepareBlockRenderInput(b, device, contracts);
const reject = b => assert.throws(() => convert(b), TypeError);

test('heading migrates typed fields into desktop, inherits mobile; literal content and IDs survive', () => {
    const b = legacy('heading', { content: '  A\n\nB <b>  ', tag: 'h2',
        style: { bold: 'true', italic: false, lineHeight: '1.3', letterSpacing: '-0.5px', color: '#abc' } });
    const before = structuredClone(b);
    const c = convert(b);
    assert.deepEqual(c, { ...before, data: { content: b.data.content, tag: 'h2' },
        settings: { schemaVersion: 1, desktop: {
            bold: true, italic: false, lineHeight: 1.3, letterSpacing: -0.5, color: '#abc'
        }, mobile: {} } });
    assert.deepEqual(project(c, 'desktop'), project(c, 'mobile'));
    assert.deepEqual(b, before);
});

test('text supported fields and false/zero are not replaced by defaults', () => {
    const b = legacy('text', { content: '', style: {
        fontSize: '16', hrEnabled: 'false', hrThickness: '1', hrMargin: '0', letterSpacing: '0px'
    } });
    assert.deepEqual(convert(b).settings.desktop, {
        fontSize: 16, hrEnabled: false, hrThickness: 1, hrMargin: 0, letterSpacing: 0
    });
});

test('list retains literal order, empty items, empty arrays and bool strings', () => {
    for (const items of [[], ['', '  A\n ', '<x>']]) {
        const b = legacy('list', { items, style: { listBold: 'false', listItalic: 'true',
            listFontSize: '18', listStyle: 'disc', listPosition: 'outside' } });
        const c = convert(b);
        assert.deepEqual(c.data, { items });
        assert.deepEqual(c.settings.desktop, { listBold: false, listItalic: true,
            listFontSize: 18, listStyle: 'disc', listPosition: 'outside' });
        assert.notEqual(c.data.items, items);
    }
});

test('divider and safe embed map existing known typed fields without contact to URLs', () => {
    const d = convert(legacy('divider', { style: {
        dividerStyle: 'solid', dividerColor: '#123', dividerMargin: '0', dividerThickness: 2
    } }));
    assert.deepEqual(d.data, {});
    assert.equal(d.settings.desktop.dividerMargin, 0);
    const e = convert(legacy('embed', { embedType: 'youtube', url: 'https://youtu.be/abcdefghijk',
        style: { embedWidth: '100', embedHeight: '400' } }));
    assert.deepEqual(e.data, { embedType: 'youtube', url: 'https://youtu.be/abcdefghijk' });
    assert.deepEqual(e.settings.desktop, { embedWidth: 100, embedHeight: 400 });
    assert.deepEqual(convert(legacy('embed', { embedType: 'maps', url: '' })).settings.desktop, {});
    reject(legacy('embed', { embedType: 'maps', url: '<iframe>' }));
});

test('container uses only old direction/gap and explicit role; empty PHP casts are read-only compatible', () => {
    const b = legacy('container', [], { direction: 'row', gap: '0', role: 'header' });
    assert.deepEqual(convert(b).settings, {
        schemaVersion: 1, desktop: { direction: 'row', gap: 0 }, mobile: {}, role: 'header'
    });
    assert.deepEqual(convert(legacy('container', {}, { direction: 'column', gap: 10.5 })).settings.desktop,
        { direction: 'column', gap: 10.5 });
    for (const value of [null, [], {}]) {
        assert.deepEqual(convert(legacy('container', [], value)).settings,
            { schemaVersion: 1, desktop: {}, mobile: {} });
    }
    for (const value of [null, [], {}]) {
        assert.deepEqual(convert(legacy('text', { content: 'x' }, value)).settings.desktop, {});
    }
});

test('real renderer contracts reject unknown, unapproved, mixed and invalid fields; no stripping', () => {
    for (const data of [
        { content: 'x', style: { height: '' } },
        { content: 'x', style: { height: 100 } },
        { content: 'x', style: { unknown: 1 } },
        { content: 'x', style: { fontSize: '10000' } },
        { content: 'x', style: { color: 'url(https://example.com)' } },
        { content: 'x', unexpected: 'do not drop' },
        { content: 1 }, { content: 'x', style: null }
    ]) reject(legacy('text', data));
    reject(legacy('text', { content: 'x' }, { schemaVersion: 1, desktop: {}, mobile: {} }));
    reject(legacy('container', {}, { direction: 'row', gap: '201' }));
    reject(legacy('container', {}, { direction: 'row', role: 'other' }));
    reject(legacy('container', { children: [] }, { direction: 'row' }));
});

test('ambiguous numeric coercions, invalid booleans and wrong units require review', () => {
    for (const value of ['', ' ', '1e1', '0x10', '16px', ' 16', true, null, Infinity, '16\n']) {
        reject(legacy('text', { content: 'x', style: { fontSize: value } }));
    }
    for (const value of ['false ', '1', 0, null]) {
        reject(legacy('text', { content: 'x', style: { bold: value } }));
    }
    for (const value of ['1em', '1', 1, '1px\n', ' 1px']) {
        reject(legacy('text', { content: 'x', style: { letterSpacing: value } }));
    }
});

test('unsupported image, button, table, form require review rather than losing data', () => {
    for (const type of ['image', 'button', 'table', 'form', 'unknown']) {
        reject(legacy(type, { payload: 'preserve' }));
    }
});

test('page candidate is all or nothing, order and parent IDs stay unchanged', () => {
    const root = legacy('container', {}, { direction: 'row', gap: 8 });
    const leaf = { ...legacy('heading', { content: 'A', tag: 'h1' }), id: 8, parent_id: 7,
        sort_order: 2, clientKey: 'leaf', parentClientKey: 'outer' };
    const inputs = [leaf, root];
    const before = structuredClone(inputs);
    const outputs = convertLegacyBlocksForRender(inputs, contracts);
    assert.deepEqual(outputs.map(b => [b.id, b.parent_id, b.sort_order, b.clientKey]),
        [[8, 7, 2, 'leaf'], [7, null, 0, undefined]]);
    assert.deepEqual(inputs, before);
    inputs.push(legacy('image', { src: 'must retain' }));
    assert.throws(() => convertLegacyBlocksForRender(inputs, contracts), /blocks\[2\]/);
    assert.equal(inputs[2].data.src, 'must retain');
    assert.deepEqual(convertLegacyBlocksForRender([], contracts), []);
});

test('malformed metadata, poison keys, accessors, holes, and cycles fail without executing getters', () => {
    reject({ ...legacy('text', { content: 'x' }), id: '7' });
    reject({ ...legacy('text', { content: 'x' }), sort_order: -1 });
    reject({ ...legacy('text', { content: 'x' }), unrecognized: true });
    const poisoned = JSON.parse('{"content":"x","style":{"__proto__":{"x":1}}}');
    reject(legacy('text', poisoned));
    let reads = 0;
    const b = legacy('text', { content: 'x' });
    Object.defineProperty(b.data, 'style', { enumerable: true, get() { reads++; return {}; } });
    reject(b);
    assert.equal(reads, 0);
    reject(legacy('list', { items: [, 'x'] }));
    const circular = legacy('text', { content: 'x' });
    circular.data.style = circular;
    reject(circular);
});

test('frozen input stays intact and each candidate is detached; absent policy fields fail closed', () => {
    const b = legacy('list', { items: ['x'], style: { listFontSize: '16' } });
    Object.freeze(b.data.items); Object.freeze(b.data.style); Object.freeze(b.data); Object.freeze(b);
    const a = convert(b), c = convert(b);
    a.data.items.push('y'); a.settings.desktop.listFontSize = 22;
    assert.deepEqual(c.data.items, ['x']);
    assert.equal(c.settings.desktop.listFontSize, 16);
    assert.throws(() => convert(b, createBlockRenderContracts({ padding: [0, 200] })), TypeError);
});
