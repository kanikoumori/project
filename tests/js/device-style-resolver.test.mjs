import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDeviceStyles } from '../../resources/js/editor/services/DeviceStyleResolver.js';

// Isolated rules/fixtures, not a new agreed storage schema or padding limit.
const px = v => Number.isFinite(v) && v >= 0 && v <= 200;
const rules = {
    direction: v => ['row', 'column'].includes(v),
    gap: px,
    padding: { top: px, right: px, bottom: px, left: px },
    bold: v => typeof v === 'boolean',
    samples: [px],
    rows: [{ width: px }]
};
const resolve = (pc, mobile, mode = 'mobile') =>
    resolveDeviceStyles(pc, mobile, mode, rules);

test('desktop ignores mobile overrides; empty mobile inherits desktop', () => {
    const pc = { direction: 'row', gap: 16 };
    assert.deepEqual(resolve(pc, { gap: 0 }, 'desktop'), pc);
    assert.deepEqual(resolve(pc, {}), pc);
});

test('mobile preserves explicit zero and false; nested sides inherit', () => {
    const pc = { direction: 'row', gap: 16, bold: true,
        padding: { top: 12, right: 24, bottom: 20, left: 24 } };
    assert.deepEqual(resolve(pc, { direction: 'column', gap: 0, bold: false,
        padding: { right: 0, left: 8 } }), {
        direction: 'column', gap: 0, bold: false,
        padding: { top: 12, right: 0, bottom: 20, left: 8 }
    });
});

test('arrays replace as a whole, including the empty array', () => {
    assert.deepEqual(resolve({ samples: [1, 2], rows: [{ width: 10 }] },
        { samples: [], rows: [{ width: 20 }] }), {
        samples: [], rows: [{ width: 20 }]
    });
});

test('deleting a mobile override restores inheritance, including nested keys', () => {
    const pc = { gap: 16, padding: { top: 12, right: 24 } };
    const mobile = { gap: 0, padding: { right: 0 } };
    delete mobile.gap;
    delete mobile.padding.right;
    assert.deepEqual(resolve(pc, mobile), pc);
});

test('values absent in both profiles stay absent; mobile-only fields allowed', () => {
    assert.deepEqual(resolve({}, { gap: 0 }), { gap: 0 });
    assert.deepEqual(resolve({}, {}, 'desktop'), {});
});

test('frozen inputs and returned objects/arrays do not share mutable state', () => {
    const pc = Object.freeze({ padding: Object.freeze({ top: 12 }),
        rows: Object.freeze([Object.freeze({ width: 10 })]) });
    const mobile = Object.freeze({ padding: Object.freeze({ left: 0 }) });
    const a = resolve(pc, mobile);
    a.padding.top = 99;
    a.rows[0].width = 99;
    assert.deepEqual(resolve(pc, mobile), {
        padding: { top: 12, left: 0 }, rows: [{ width: 10 }]
    });
    assert.deepEqual(resolve(pc, mobile, 'desktop'), pc);
});

test('unknown styles, invalid values, and wrong modes are rejected', () => {
    for (const v of [{ margin: 1 }, { direction: 'row-reverse' }, { gap: -1 },
        { gap: 201 }, { gap: '0' }, { gap: null }, { gap: NaN }, { gap: Infinity },
        { gap: undefined }, { bold: 0 }, { padding: { all: 1 } },
        { padding: [] }, { rows: [{ width: 1, unknown: 2 }] }]) {
        assert.throws(() => resolve({}, v), TypeError);
    }
    assert.throws(() => resolve({}, { gap: '0' }, 'desktop'), TypeError);
    assert.throws(() => resolve({}, {}, 'tablet'), TypeError);
    assert.throws(() => resolve({}, null), TypeError);
});

test('dangerous keys are rejected at root, nested object and array item', () => {
    for (const json of ['{"__proto__":{"polluted":true}}',
        '{"padding":{"constructor":0}}',
        '{"rows":[{"prototype":{}}]}']) {
        assert.throws(() => resolve({}, JSON.parse(json)), TypeError);
    }
    assert.equal({}.polluted, undefined);
});

test('inherited fields, accessors, holes and array extra keys are rejected', () => {
    let called = false;
    const obj = Object.defineProperty({}, 'gap', { enumerable: true,
        get() { called = true; return 0; } });
    const array = Object.defineProperty([0], '0', { enumerable: true,
        get() { called = true; return 0; } });
    const extra = Object.assign([1], { unknown: 2 });
    for (const v of [Object.create({ gap: 0 }), obj, { samples: array },
        { samples: [, 2] }, { samples: extra }]) {
        assert.throws(() => resolve({}, v), TypeError);
    }
    assert.equal(called, false);
});

test('null is rejected unless explicitly permitted by a trusted rule', () => {
    assert.throws(() => resolve({ gap: 16 }, { gap: null }), TypeError);
    // Generic behavior only; no nullable Saiton field is approved by this test.
    assert.deepEqual(resolveDeviceStyles({ x: 1 }, { x: null }, 'mobile',
        { x: v => v === null || Number.isFinite(v) }), { x: null });
});
