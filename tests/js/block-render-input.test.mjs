import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK_RENDER_TYPES, deviceForViewport, prepareBlockRenderInput } from
    '../../resources/js/editor/services/BlockRenderInput.js';

// Review-design examples, NOT the approved complete V03 schema. Each fixture
// injects its own narrow data policy and style allowlist, never a save payload.
const str = v => typeof v === 'string';
const num = v => typeof v === 'number' && Number.isFinite(v);
const bool = v => typeof v === 'boolean';
const oneOf = (...values) => v => values.includes(v);
const exact = (data, keys) => Object.keys(data).length === keys.length &&
    keys.every(k => Object.hasOwn(data, k));

const samples = {
    heading: [{ content: '  見出し\n', tag: 'h2' }, { fontSize: 32 }, { fontSize: 20 }, { fontSize: num }],
    text: [{ content: ' Alpha\n\nBeta  ' }, { bold: true, fontSize: 18 }, { bold: false }, { bold: bool, fontSize: num }],
    list: [{ items: ['  A\n', '', 'B  '] }, { listBold: true, listFontSize: 16 }, { listBold: false }, { listBold: bool, listFontSize: num }],
    image: [{ image_id: 7, alt: '  画像  ' }, { imageOpacity: 100, imageWidth: 80 }, { imageOpacity: 0 }, { imageOpacity: num, imageWidth: num }],
    button: [{ label: '外部', link: { type: 'none' } }, { buttonRadius: 4 }, { buttonRadius: 0 }, { buttonRadius: num }],
    divider: [{}, { dividerMargin: 16 }, { dividerMargin: 0 }, { dividerMargin: num }],
    table: [{ rows: [[{ text: '  セル  ', textColor: '#123456', colspan: 1, rowspan: 1 }]] },
        { tableColumnWidths: [120, 140] }, { tableColumnWidths: [] }, { tableColumnWidths: [num] }],
    embed: [{ embedType: 'youtube', url: 'https://www.youtube.com/embed/example' },
        { embedWidth: 80 }, { embedWidth: 100 }, { embedWidth: num }],
    form: [{ form_key: 'example-form', name: '問い合わせ', submitLabel: '送信', successMessage: '完了',
        fields: [{ id: 'f1', type: 'text', label: '名前', required: false }, { id: 'f2', type: 'email', label: 'メール', required: true }] },
        { fieldSpans: { f1: 1, f2: 1 } }, { fieldSpans: { f2: 2 } }, { fieldSpans: { f1: oneOf(1, 2), f2: oneOf(1, 2) } }],
    container: [{}, { direction: 'row', gap: 16, padding: { top: 8, right: 10 } },
        { gap: 0, padding: { right: 0 } }, { direction: oneOf('row', 'column'), gap: num, padding: { top: num, right: num } }]
};

const contracts = Object.fromEntries(Object.entries(samples).map(([type, [data,,,rules]]) => [
    type, {
        validateData: candidate => exact(candidate, Object.keys(data)) &&
            JSON.stringify(candidate) === JSON.stringify(data),
        styleRulesForData: candidate => type === 'form'
            ? { fieldSpans: Object.fromEntries(candidate.fields.map(f => [f.id, oneOf(1, 2)])) }
            : rules
    }
]));

const fixture = type => {
    const [data, desktop, mobile] = samples[type];
    return structuredClone({ id: 100, page_id: 10, parent_id: null, sort_order: 2,
        clientKey: 'draft-key', type, data, settings: { schemaVersion: 1, desktop, mobile } });
};
const render = (block, device = 'desktop', rules = contracts) => prepareBlockRenderInput(block, device, rules);
const reject = (block, device = 'desktop', rules = contracts) => assert.throws(() => render(block, device, rules), TypeError);
function freeze(v) {
    if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); }
    return v;
}

test('all ten block kinds project both devices without modifying shared data or identity', () => {
    assert.deepEqual(BLOCK_RENDER_TYPES, Object.keys(samples));
    const expectedMobile = {
        heading: { fontSize: 20 },
        text: { bold: false, fontSize: 18 },
        list: { listBold: false, listFontSize: 16 },
        image: { imageOpacity: 0, imageWidth: 80 },
        button: { buttonRadius: 0 },
        divider: { dividerMargin: 0 },
        table: { tableColumnWidths: [] },
        embed: { embedWidth: 100 },
        form: { fieldSpans: { f1: 1, f2: 2 } },
        container: { direction: 'row', gap: 0, padding: { top: 8, right: 0 } }
    };
    for (const type of BLOCK_RENDER_TYPES) {
        const block = freeze(fixture(type));
        const before = structuredClone(block);
        const desktop = render(block), mobile = render(block, 'mobile');
        for (const result of [desktop, mobile]) {
            assert.deepEqual(Object.keys(result), ['type','data','style']);
            assert.equal(result.type, type);
            assert.deepEqual(result.data, before.data);
            assert.notEqual(result.data, block.data);
        }
        assert.deepEqual(desktop.style, before.settings.desktop);
        assert.deepEqual(mobile.style, expectedMobile[type]);
        assert.deepEqual(block, before);
    }
});

test('768 CSS px boundary only; reject invalid viewport widths and modes', () => {
    assert.equal(deviceForViewport(0), 'mobile');
    assert.equal(deviceForViewport(767.999), 'mobile');
    assert.equal(deviceForViewport(768), 'desktop');
    assert.equal(deviceForViewport(1280), 'desktop');
    for (const bad of [-1, NaN, Infinity, '768', null, undefined]) assert.throws(() => deviceForViewport(bad), TypeError);
    reject(fixture('text'), 'tablet');
});

test('mobile omissions inherit recursively, zero and false are explicit, arrays replace', () => {
    assert.deepEqual(render(fixture('container'), 'mobile').style,
        { direction: 'row', gap: 0, padding: { top: 8, right: 0 } });
    assert.deepEqual(render(fixture('text'), 'mobile').style, { bold: false, fontSize: 18 });
    assert.deepEqual(render(fixture('table'), 'mobile').style.tableColumnWidths, []);
    assert.equal(render(fixture('image'), 'mobile').style.imageOpacity, 0);
    assert.deepEqual(render(fixture('form'), 'mobile').style.fieldSpans, { f1: 1, f2: 2 });
});

test('text and list content, shared table cell decoration, image/link data and form fields stay literal', () => {
    for (const type of ['heading','text','list','table','image','button','form']) {
        const b = fixture(type);
        assert.deepEqual(render(b, 'mobile').data, b.data);
        assert.deepEqual(render(b).data, render(b, 'mobile').data);
    }
    const data = { content: '<img src=x>\n  文字列  ' };
    const b = fixture('text'); b.data = data;
    const c = { text: { ...contracts.text, validateData: d => exact(d, ['content']) && str(d.content) } };
    assert.deepEqual(render(b, 'desktop', c).data, data);
});

test('all empty profiles stay empty, no defaults or explicit role are invented', () => {
    for (const type of BLOCK_RENDER_TYPES) {
        const b = fixture(type); b.settings.desktop = {}; b.settings.mobile = {};
        assert.deepEqual(render(b).style, {});
        assert.deepEqual(render(b,'mobile').style, {});
        assert.equal(Object.hasOwn(render(b),'role'), false);
    }
});

test('role is shared, only explicit valid role on container is accepted', () => {
    for (const role of ['normal','header','footer']) {
        const b = fixture('container'); b.settings.role = role;
        assert.equal(render(b).role, role);
        assert.equal(render(b,'mobile').role, role);
    }
    for (const role of [null,'', 'fixed', 1]) {
        const b = fixture('container'); b.settings.role = role; reject(b);
    }
    const nonContainer = fixture('text'); nonContainer.settings.role = 'header'; reject(nonContainer);
    const profile = fixture('container'); profile.settings.mobile.role = 'footer'; reject(profile);
});

test('reject legacy/mixed formats instead of migrating or dropping data', () => {
    reject({ type: 'text', data: { content: 'a', style: {} } });
    reject({ type: 'container', data: {}, settings: { direction: 'row', gap: 8 } });
    for (const [type,key,value] of [
        ['text','style',{}], ['image','src','legacy'], ['button','url','https://example.com'],
        ['form','value','answer']
    ]) {
        const b = fixture(type); b.data[key] = value; reject(b);
    }
});

test('strict envelope: supported type, schemaVersion 1, both object profiles and allowed keys', () => {
    for (const bad of [null, [], {}, { type: 'unknown' }]) reject(bad);
    for (const version of [0, 2, '1', null, undefined]) {
        const b = fixture('heading'); b.settings.schemaVersion = version; reject(b);
    }
    for (const profile of ['desktop','mobile']) {
        const missing = fixture('text'); delete missing.settings[profile]; reject(missing);
        for (const bad of [null, [], 1, '']) {
            const b = fixture('text'); b.settings[profile] = bad; reject(b);
        }
    }
    const extra = fixture('container'); extra.settings.gap = 0; reject(extra);
    for (const bad of [[],null, 'text']) { const b = fixture('text'); b.data = bad; reject(b); }
});

test('explicit per-type contract required; unknown or unrecognized data fails closed', () => {
    const b = fixture('image');
    reject(b, 'desktop', {});
    reject(b, 'desktop', { image: { validateData: () => true } });
    reject(b, 'desktop', { image: { validateData: () => 1, styleRulesForData: () => ({}) } });
    b.data.image_id = '7'; reject(b);
    const extra = fixture('heading'); extra.data.unknown = 1; reject(extra);
});

test('both profiles must satisfy the trusted type-specific style rules', () => {
    const b = fixture('text'); b.settings.mobile.fontSize = '18'; reject(b);
    const unknown = fixture('heading'); unknown.settings.desktop.background = 'url(x)'; reject(unknown);
    const nul = fixture('heading'); nul.settings.mobile.fontSize = null; reject(nul);
    const unsafe = fixture('form'); unsafe.settings.mobile.fieldSpans.unknown = 1; reject(unsafe);
    const crossed = fixture('image'); crossed.settings.desktop.listBold = true; reject(crossed);
});

test('reject poisoned keys, non-JSON values, getters, inherited objects and malformed arrays', () => {
    const values = [
        JSON.parse('{"__proto__":{"x":1}}'), { constructor: 'x' }, { prototype: 1 },
        { x: undefined }, { x: NaN }, { x: Infinity }, { x: 1n }, { x: new Date() },
        { x: new Array(1) }, { x: Object.assign([1], { extra: 1 }) },
        Object.create({ content: 'inherited' })
    ];
    const cycle = {}; cycle.self = cycle; values.push(cycle);
    let read = false;
    values.push(Object.defineProperty({}, 'x', { enumerable: true, get() { read = true; return 'bad'; } }));
    values.push(Object.defineProperty({}, 'hidden', { value: 1 }));
    for (const data of values) { const b = fixture('text'); b.data = data; reject(b); }
    const b = fixture('text'); Object.defineProperty(b,'data',{ get() { read = true; return {}; } }); reject(b);
    const polluted = fixture('container'); polluted.settings.mobile = JSON.parse('{"padding":{"__proto__":1}}'); reject(polluted);
    assert.equal(read, false); assert.equal({}.x, undefined);
});

test('frozen input, returned nested styles and data are independent across calls', () => {
    const b = freeze(fixture('form'));
    const first = render(b,'mobile'), second = render(b,'desktop');
    first.data.fields[0].label = 'modified'; first.style.fieldSpans.f1 = 2;
    assert.equal(b.data.fields[0].label,'名前');
    assert.equal(second.data.fields[0].label,'名前');
    assert.equal(second.style.fieldSpans.f1,1);
    assert.equal(render(b,'mobile').style.fieldSpans.f1,1);
});

test('validators and rule factories cannot accidentally modify shared render input', () => {
    const b = fixture('text');
    const c = { text: {
        validateData(data) { data.content = 'edited'; return true; },
        styleRulesForData(data) { assert.equal(data.content,b.data.content); data.extra = 1; return { bold: bool, fontSize: num }; }
    }};
    const result=render(b,'desktop',c);
    assert.deepEqual(result.data, b.data);
    assert.equal(Object.hasOwn(result.data, 'extra'),false);
});

test('a failed validation does not mutate inputs or affect a later valid projection', () => {
    const b = fixture('container'); const initial = structuredClone(b);
    b.settings.mobile.padding.right = 'bad';
    const broken = structuredClone(b);
    reject(b,'mobile'); assert.deepEqual(b,broken);
    b.settings.mobile.padding.right = 0;
    assert.deepEqual(b, initial);
    assert.equal(render(b,'mobile').style.padding.right,0);
});
