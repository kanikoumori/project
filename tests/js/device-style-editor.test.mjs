import test from 'node:test';
import assert from 'node:assert/strict';
import { readDeviceStyle, setDeviceStyle, resetMobileStyle }
    from '../../resources/js/editor/services/DeviceStyleEditor.js';
import { resolveDeviceStyles }
    from '../../resources/js/editor/services/DeviceStyleResolver.js';

// Independent fixture rules; not a production persistence contract.
const px = v => Number.isFinite(v) && v >= 0 && v <= 200;
const rules = {
    direction: v => ['row', 'column'].includes(v),
    gap: px, padding: { top: px, right: px, bottom: px, left: px },
    bold: v => typeof v === 'boolean', samples: [px]
};
const read = (p, mode, path) => readDeviceStyle(p.desktop, p.mobile, mode, path, rules);
const set = (p, mode, path, value) => setDeviceStyle(p.desktop, p.mobile, mode, path, value, rules);
const reset = (p, path) => resetMobileStyle(p.desktop, p.mobile, path, rules);
const resolved = p => resolveDeviceStyles(p.desktop, p.mobile, 'mobile', rules);
const fixture = () => ({ desktop: { direction: 'row', gap: 16, bold: true,
    padding: { top: 12, right: 24 }, samples: [1, 2] }, mobile: {} });

test('desktop edits alone and unoverridden mobile follows the new value', () => {
    const p = set(fixture(), 'desktop', ['gap'], 24);
    assert.deepEqual(p.mobile, {});
    assert.deepEqual(read(p, 'mobile', ['gap']), { source: 'desktop', value: 24 });
});

test('mobile edits never change desktop; later desktop changes keep override', () => {
    const p = set(fixture(), 'mobile', ['direction'], 'column');
    assert.equal(p.desktop.direction, 'row');
    const q = set(p, 'desktop', ['direction'], 'column');
    assert.deepEqual(read(q, 'mobile', ['direction']), { source: 'mobile', value: 'column' });
    assert.equal(read(set(q, 'desktop', ['direction'], 'row'), 'mobile', ['direction']).value, 'column');
});

test('explicit zero, false and empty arrays are distinguished from inheritance', () => {
    let p = fixture();
    for (const [key, value] of [['gap', 0], ['bold', false], ['samples', []]]) {
        p = set(p, 'mobile', [key], value);
        assert.deepEqual(read(p, 'mobile', [key]), { source: 'mobile', value });
    }
    assert.deepEqual(p.desktop, fixture().desktop);
});

test('equal-value mobile edits remain explicit overrides until reset', () => {
    let p = set(fixture(), 'mobile', ['gap'], 16);
    p = set(p, 'desktop', ['gap'], 32);
    assert.deepEqual(read(p, 'mobile', ['gap']), { source: 'mobile', value: 16 });
    assert.deepEqual(read(reset(p, ['gap']), 'mobile', ['gap']), { source: 'desktop', value: 32 });
});

test('nested mobile edits create only the edited leaf; sibling inheritance remains', () => {
    const p = set(fixture(), 'mobile', ['padding', 'right'], 0);
    assert.deepEqual(p.mobile, { padding: { right: 0 } });
    assert.deepEqual(resolved(p).padding, { top: 12, right: 0 });
    assert.deepEqual(read(p, 'mobile', ['padding', 'top']), { source: 'desktop', value: 12 });
});

test('nested reset retains siblings and prunes only the emptied ancestor', () => {
    let p = set(fixture(), 'mobile', ['padding', 'right'], 0);
    p = set(p, 'mobile', ['padding', 'top'], 8);
    p = reset(p, ['padding', 'right']);
    assert.deepEqual(p.mobile, { padding: { top: 8 } });
    assert.deepEqual(resolved(p).padding, { top: 8, right: 24 });
    assert.deepEqual(reset(p, ['padding', 'top']).mobile, {});
});

test('reset missing field is a no-op, and mobile-only fields become unset', () => {
    const p = set(fixture(), 'mobile', ['padding', 'left'], 0);
    assert.deepEqual(reset(p, ['padding', 'bottom']), p);
    const q = reset(p, ['padding', 'left']);
    assert.deepEqual(read(q, 'mobile', ['padding', 'left']), { source: 'unset', value: undefined });
    assert.deepEqual(q.mobile, {});
});

test('arrays are replaced and cloned; reset restores the desktop array', () => {
    const value = [3];
    const p = set(fixture(), 'mobile', ['samples'], value);
    value.push(4);
    const displayed = read(p, 'mobile', ['samples']).value;
    displayed.push(5);
    assert.deepEqual(p.mobile.samples, [3]);
    assert.deepEqual(read(reset(p, ['samples']), 'mobile', ['samples']), { source: 'desktop', value: [1, 2] });
});

test('invalid values and modes fail without modifying either input profile', () => {
    const p = fixture();
    const expected = structuredClone(p);
    for (const v of [-1, 201, '0', null, undefined, NaN]) {
        assert.throws(() => set(p, 'mobile', ['gap'], v), TypeError);
    }
    assert.throws(() => set(p, 'tablet', ['gap'], 0), TypeError);
    assert.throws(() => read(p, 'tablet', ['gap']), TypeError);
    assert.deepEqual(p, expected);
});

test('unknown, unsafe, non-leaf and array-index paths are rejected', () => {
    const p = fixture();
    for (const path of [[], ['__proto__'], ['padding', 'constructor'],
        ['padding', 'unknown'], ['padding'], ['samples', '0'], ['gap', 'x'], [0]]) {
        assert.throws(() => set(p, 'mobile', path, 0), TypeError);
        assert.throws(() => reset(p, path), TypeError);
        assert.throws(() => read(p, 'mobile', path), TypeError);
    }
    assert.equal({}.polluted, undefined);
});

test('frozen profiles, failed edits and returned values keep original state intact', () => {
    const desktop = Object.freeze({ gap: 16, padding: Object.freeze({ top: 12 }) });
    const mobile = Object.freeze({ gap: 0 });
    const p = { desktop, mobile };
    const q = set(p, 'mobile', ['padding', 'top'], 8);
    q.desktop.padding.top = 99;
    q.mobile.gap = 4;
    assert.deepEqual(p, { desktop: { gap: 16, padding: { top: 12 } }, mobile: { gap: 0 } });
    assert.throws(() => set(p, 'desktop', ['gap'], 'bad'), TypeError);
    assert.equal(resolved(p).gap, 0);
});

test('changing style profiles does not touch shared content or block structure', () => {
    const block = { id: 1, clientKey: 'container', type: 'container',
        data: { content: '  Alpha\n\nBeta  ', image_id: 501, link: '/page' },
        children: [{ id: 2 }], settings: fixture() };
    const before = structuredClone(block);
    const p = set(block.settings, 'mobile', ['gap'], 0);
    const q = reset(p, ['gap']);
    assert.deepEqual(block, before);
    assert.deepEqual(q, fixture());
});
