import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockRenderer } from '../../resources/js/editor/renderers/BlockRenderer.js';
import { ContainerBlock } from '../../resources/js/editor/blocks/ContainerBlock.js';
import { resolveContainerDirectionGapCSS } from '../../resources/js/editor/services/ContainerDeviceLayout.js';
import { applyContainerPreviewLayout } from '../../resources/js/editor/services/ContainerPreviewLayout.js';

class Element {
    constructor(tag) {
        this.tagName = tag;
        this.dataset = {};
        this.children = [];
        this.style = { setProperty(name, value) { this[name] = value; } };
        this.classList = { add() {} };
    }
    appendChild(child) { this.children.push(child); return child; }
}
globalThis.document = { createElement: tag => new Element(tag) };

const fixture = (settings = { direction: 'row', gap: '16' }) => ({
    id: 9, page_id: 1, parent_id: null, sort_order: 0,
    type: 'container', data: {}, settings
});
const content = block => block.children[0];
const desktop = { direction: 'row', gap: 12 };
const mobile = { direction: 'column', gap: 0 };
const css = el => Object.fromEntries(Object.entries(el.style).filter(([, value]) => typeof value !== 'function'));

test('shared direction/gap projection inherits omissions and honors zero and explicit equal values', () => {
    assert.deepEqual(resolveContainerDirectionGapCSS(desktop, {}, 'mobile'), { direction: 'row', gap: '12px' });
    assert.deepEqual(resolveContainerDirectionGapCSS(desktop, mobile, 'desktop'), { direction: 'row', gap: '12px' });
    assert.deepEqual(resolveContainerDirectionGapCSS(desktop, mobile, 'mobile'), { direction: 'column', gap: '0px' });
    assert.deepEqual(resolveContainerDirectionGapCSS(desktop, { direction: 'row' }, 'mobile'), { direction: 'row', gap: '12px' });
    assert.deepEqual(resolveContainerDirectionGapCSS({}, {}, 'desktop'), { direction: null, gap: null });
});

test('shared projection rejects either invalid device, unknown/unconfirmed keys and malformed values', () => {
    for (const bad of [
        { gap: '0' }, { gap: -1 }, { gap: 201 }, { gap: NaN },
        { direction: 'reverse' }, { gap: null }, { padding: { top: 1 } },
        { height: 'auto' }, { alignItems: 'start' }, { backgroundColor: '#000' },
        JSON.parse('{"__proto__":{}}'), [], Object.create({ gap: 0 })
    ]) {
        assert.throws(() => resolveContainerDirectionGapCSS(desktop, bad, 'desktop'), TypeError);
        assert.throws(() => resolveContainerDirectionGapCSS(bad, mobile, 'mobile'), TypeError);
    }
    assert.throws(() => resolveContainerDirectionGapCSS(desktop, mobile, 'tablet'), TypeError);
});

test('existing BlockRenderer preview path preserves old defaults, string numbers, zero and DOM', () => {
    const cases = [
        [{ direction: 'row', gap: '16' }, 'row', '16px'],
        [{ direction: 'row', gap: 0 }, 'row', '0px'],
        [{ direction: 'unknown', gap: -3 }, 'column', '16px'],
        [{}, 'column', '16px'],
        [{ direction: 'row', gap: null }, 'row', '0px']
    ];
    for (const [settings, direction, gap] of cases) {
        const block = fixture(settings);
        const before = structuredClone(block);
        const node = BlockRenderer.create(block);
        const el = content(node);
        assert.equal(node.className, 'preview-block container-block');
        assert.equal(el.className, 'container-content');
        assert.equal(el.style.flexDirection, direction);
        assert.equal(el.style.gap, gap);
        assert.equal(node.dataset.direction, direction);
        assert.equal(node.dataset.gap, gap.slice(0, -2));
        assert.equal(el.dataset.previewDeviceLayout, undefined);
        assert.equal(el.style.display, 'flex');
        assert.deepEqual(block, before);
    }
});

test('actual common BlockRenderer accepts explicit preview-only fixture layout without mutating legacy data or identity', () => {
    const block = fixture();
    const profiles = { desktop: { ...desktop }, mobile: { ...mobile } };
    Object.freeze(block.settings); Object.freeze(block.data); Object.freeze(block);
    Object.freeze(profiles.desktop); Object.freeze(profiles.mobile); Object.freeze(profiles);
    const node = BlockRenderer.create(block, { mode: 'preview', containerLayoutProfiles: profiles });
    const el = content(node);
    assert.equal(node.children.length, 1);
    assert.equal(node.dataset.direction, 'row');
    assert.equal(node.dataset.gap, '16');
    assert.equal(el.dataset.previewDeviceLayout, 'true');
    assert.equal(el.style.flexDirection, 'var(--saiton-preview-direction, row)');
    assert.equal(el.style.gap, 'var(--saiton-preview-gap, 12px)');
    assert.equal(el.style['--saiton-preview-mobile-direction'], 'column');
    assert.equal(el.style['--saiton-preview-mobile-gap'], '0px');
    assert.deepEqual(block.settings, { direction: 'row', gap: '16' });
    assert.deepEqual(profiles, { desktop, mobile });
});

test('partial explicit fixture profiles use original baseline only for omitted desktop fields', () => {
    const el = content(BlockRenderer.create(fixture(), {
        mode: 'preview', containerLayoutProfiles: { desktop: {}, mobile: { gap: 0 } }
    }));
    assert.equal(el.style.flexDirection, 'var(--saiton-preview-direction, row)');
    assert.equal(el.style.gap, 'var(--saiton-preview-gap, 16px)');
    assert.equal(el.style['--saiton-preview-mobile-direction'], 'row');
    assert.equal(el.style['--saiton-preview-mobile-gap'], '0px');
});

test('nested and independent preview nodes receive own profiles and do not share state', () => {
    const parent = BlockRenderer.create(fixture(), { containerLayoutProfiles: { desktop, mobile } });
    const child = BlockRenderer.create(fixture({ direction: 'column', gap: 4 }), {
        containerLayoutProfiles: { desktop: { direction: 'column' }, mobile: { direction: 'row' } }
    });
    content(parent).appendChild(child);
    assert.equal(content(parent).style['--saiton-preview-mobile-direction'], 'column');
    assert.equal(content(child).style['--saiton-preview-mobile-direction'], 'row');
    assert.equal(content(child).style['--saiton-preview-mobile-gap'], '4px');
    assert.equal(content(parent).children[0], child);
});

test('bad fixture profile fails before any declarations or marker are written', () => {
    const el = new Element('div');
    el.style.color = 'red';
    const before = css(el);
    for (const profiles of [
        null, { desktop }, { desktop, mobile, extra: {} },
        { desktop, mobile: { gap: -1 } }, { desktop: { width: '100%' }, mobile: {} },
        { desktop, get mobile() { assert.fail('getter must not run'); } }
    ]) {
        assert.throws(() => applyContainerPreviewLayout(el, desktop, profiles), TypeError);
        assert.deepEqual(css(el), before);
        assert.deepEqual(el.dataset, {});
    }
});

test('editor and public legacy renderer remain unchanged; explicit profile option fails outside preview', () => {
    const block = fixture();
    const profiles = { desktop, mobile };
    for (const mode of ['editor', 'public']) {
        const node = BlockRenderer.create(block, { mode });
        const el = content(node);
        assert.equal(el.style.flexDirection, 'row');
        assert.equal(el.style.gap, '16px');
        assert.equal(el.dataset.previewDeviceLayout, undefined);
        assert.equal(el.style.outline, mode === 'editor' ? '1px dashed #94a3b8' : undefined);
        assert.throws(() => BlockRenderer.create(block, { mode, containerLayoutProfiles: profiles }), TypeError);
        assert.throws(() => ContainerBlock.create(block, { mode, containerLayoutProfiles: profiles }), TypeError);
    }
    assert.throws(() => BlockRenderer.create({ type: 'text', data: { content: 'literal' } }, {
        containerLayoutProfiles: profiles
    }), TypeError);
});

test('no implicit new JSON conversion or mobile read from saved settings by legacy renderer', () => {
    // This intentionally exercises the old input shape with an unrelated
    // candidate field. The current loader provides no approved profile option.
    const block = fixture({ direction: 'row', gap: 16, mobile: { direction: 'column', gap: 0 } });
    const node = BlockRenderer.create(block, { mode: 'preview' });
    assert.equal(content(node).style.flexDirection, 'row');
    assert.equal(content(node).style.gap, '16px');
    assert.equal(content(node).dataset.previewDeviceLayout, undefined);
});
