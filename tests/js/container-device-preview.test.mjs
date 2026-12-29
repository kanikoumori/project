import test from 'node:test';
import assert from 'node:assert/strict';
import { bindContainerDevicePreview } from '../../resources/js/editor/services/ContainerDevicePreview.js';

function input() {
    const listeners = new Map();
    return {
        value: '',
        get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); },
        validity: { valid: true },
        disabled: false,
        addEventListener(name, fn) { listeners.set(name, fn); },
        fire(name = 'change') { listeners.get(name)?.(); }
    };
}

function fixture() {
    const wrapper = { dataset: { deviceView: 'mobile' } };
    const vars = new Map();
    const attrs = new Set();
    const content = {
        classList: { contains: name => name === 'container-content' },
        style: {
            flexDirection: 'row', gap: '16px',
            setProperty: (k, v) => vars.set(k, v),
            removeProperty: k => vars.delete(k)
        },
        setAttribute: k => attrs.add(k),
        removeAttribute: k => attrs.delete(k)
    };
    const block = {
        children: [content], dataset: { direction: 'row', gap: '16' },
        closest: name => name === '.canvas-wrapper' ? wrapper : null
    };
    let active = true;
    const mount = () => {
        const direction = input();
        const gap = input();
        const reset = input();
        const elements = {
            '#container-mobile-preview-direction': direction,
            '#container-mobile-preview-gap': gap,
            '#container-mobile-preview-reset': reset
        };
        bindContainerDevicePreview({
            block, panel: { querySelector: key => elements[key] },
            canEdit: el => active && Object.values(elements).includes(el)
        });
        return { direction, gap, reset };
    };
    return { wrapper, content, block, vars, attrs, mount, deactivate: () => { active = false; } };
}
const dirVar = '--saiton-mobile-preview-direction';
const gapVar = '--saiton-mobile-preview-gap';
const dirAttr = 'data-saiton-mobile-preview-direction';
const gapAttr = 'data-saiton-mobile-preview-gap';

test('inherits by default; explicit equal direction and zero gap only change the preview layer', () => {
    const f = fixture();
    const { direction, gap, reset } = f.mount();
    assert.equal(direction.value, '');
    assert.equal(gap.value, '');
    assert.equal(reset.disabled, true);
    direction.value = 'row';
    direction.fire();
    gap.value = '0';
    gap.fire();
    assert.deepEqual([...f.vars], [[dirVar, 'row'], [gapVar, '0px']]);
    assert.deepEqual([...f.attrs], [dirAttr, gapAttr]);
    assert.deepEqual(f.block.dataset, { direction: 'row', gap: '16' });
    assert.equal(f.content.style.flexDirection, 'row');
    assert.equal(f.content.style.gap, '16px');
    assert.equal(reset.disabled, false);
});

test('individual reset and all reset preserve original CSS and remove only preview declarations', () => {
    const f = fixture();
    const { direction, gap, reset } = f.mount();
    direction.value = 'column';
    direction.fire();
    gap.value = '15.5';
    gap.fire();
    direction.value = '';
    direction.fire();
    assert.equal(f.vars.has(dirVar), false);
    assert.equal(f.vars.get(gapVar), '15.5px');
    assert.equal(f.attrs.has(dirAttr), false);
    gap.value = '';
    gap.fire();
    assert.equal(f.vars.size, 0);
    assert.equal(reset.disabled, true);
    gap.value = '0';
    gap.fire();
    reset.fire('click');
    assert.equal(f.vars.size, 0);
    assert.equal(f.attrs.size, 0);
    assert.equal(gap.value, '');
});

test('invalid values, invalid blank input and wrong device cannot change the preview', () => {
    const f = fixture();
    const { direction, gap, reset } = f.mount();
    gap.value = '0';
    gap.fire();
    for (const invalid of ['-1', '201', 'Infinity', '20px']) {
        gap.value = invalid;
        gap.fire();
        assert.equal(gap.value, '0');
        assert.equal(f.vars.get(gapVar), '0px');
    }
    gap.value = '';
    gap.validity.valid = false;
    gap.fire();
    assert.equal(gap.value, '0');
    direction.value = 'rotate';
    direction.fire();
    assert.equal(direction.value, '');
    f.wrapper.dataset.deviceView = 'desktop';
    direction.value = 'column';
    direction.fire();
    reset.fire('click');
    assert.equal(f.vars.size, 1);
    assert.equal(f.vars.get(gapVar), '0px');
});

test('per-node state survives remount and does not leak to another container', () => {
    const f = fixture();
    const a = f.mount();
    a.gap.value = '0';
    a.gap.fire();
    const b = f.mount();
    assert.equal(b.gap.value, '0');
    const other = fixture();
    assert.equal(other.mount().gap.value, '');
    assert.equal(other.vars.size, 0);
    f.block.dataset.gap = '77';
    f.content.style.gap = '77px';
    b.reset.fire('click');
    assert.equal(f.content.style.gap, '77px');
    assert.equal(f.block.dataset.gap, '77');
});

test('stale selection, missing/duplicate/replaced direct content are not edited', () => {
    const f = fixture();
    const old = f.mount();
    f.deactivate();
    old.direction.value = 'column';
    old.direction.fire();
    assert.equal(f.vars.size, 0);
    const another = fixture();
    const control = another.mount();
    another.block.children.push(another.content);
    control.direction.value = 'column';
    control.direction.fire();
    assert.equal(another.vars.size, 0);
    assert.equal(another.mount().direction.disabled, true);
    another.block.children = [];
    assert.equal(another.mount().gap.disabled, true);
    const replaced = fixture();
    const stale = replaced.mount();
    replaced.block.children = [fixture().content];
    stale.gap.value = '0';
    stale.gap.fire();
    assert.equal(replaced.vars.size, 0);
});

test('actual PropertyManager separates mobile changes from legacy history and serialization', async () => {
    const { PropertyManager } = await import('../../resources/js/editor/managers/PropertyManager.js');
    const { BlockSerializer } = await import('../../resources/js/editor/serializers/BlockSerializer.js');
    const f = fixture();
    const { block, content, wrapper } = f;
    block.dataset.type = 'container';
    block.dataset.clientKey = 'outer';
    block.isConnected = true;
    block.classList = { contains: name => name === 'selected' };
    block.parentElement = { closest: () => null };
    const canvas = { querySelectorAll: selector => selector === '.block' ? [block] : [] };
    const elements = {};
    const panel = {
        set innerHTML(markup) {
            assert.match(markup, /container-device-mobile-preview/);
            assert.match(markup, /保存・履歴・公開には反映されません/);
            for (const match of markup.matchAll(/id="(container-[^"]+)"/g)) {
                elements['#' + match[1]] = input();
            }
        },
        querySelector: key => elements[key],
        contains: el => Object.values(elements).includes(el)
    };
    const previousDocument = globalThis.document;
    globalThis.document = {
        getElementById: id => ({ 'element-settings': panel, 'block-settings': {}, canvas })[id]
    };
    try {
        let saves = 0, dirty = 0;
        const history = { isRestoring: false, save: () => { saves++; } };
        const manager = new PropertyManager(history, { markDirty: () => { dirty++; } });
        const serializer = new BlockSerializer();
        const baseline = serializer.serialize();
        manager.show(block);
        const pcDir = elements['#container-direction'];
        const pcGap = elements['#container-gap'];
        const mobileDir = elements['#container-mobile-preview-direction'];
        const mobileGap = elements['#container-mobile-preview-gap'];
        mobileDir.value = 'column';
        mobileDir.fire();
        mobileGap.value = '0';
        mobileGap.fire();
        assert.deepEqual(serializer.serialize(), baseline);
        assert.equal(saves, 0);
        assert.equal(dirty, 0);
        pcDir.value = 'column';
        pcDir.fire();
        assert.deepEqual(serializer.serialize(), baseline);
        wrapper.dataset.deviceView = 'desktop';
        pcGap.value = '40';
        pcGap.fire();
        assert.equal(saves, 1);
        assert.equal(dirty, 1);
        assert.equal(content.style.gap, '40px');
        const updated = serializer.serialize();
        assert.deepEqual(updated[0].settings, { direction: 'row', gap: 40 });
        assert.equal(f.vars.get(gapVar), '0px');
        mobileGap.value = '100';
        mobileGap.fire();
        assert.equal(f.vars.get(gapVar), '0px');
        wrapper.dataset.deviceView = 'mobile';
        history.isRestoring = true;
        mobileDir.value = 'row';
        mobileDir.fire();
        assert.equal(f.vars.get(dirVar), 'column');
        history.isRestoring = false;
        elements['#container-mobile-preview-reset'].fire('click');
        assert.equal(f.vars.size, 0);
        assert.deepEqual(serializer.serialize(), updated);
        assert.equal(saves, 1);
        assert.equal(dirty, 1);
    } finally {
        if (previousDocument === undefined) delete globalThis.document;
        else globalThis.document = previousDocument;
    }
});
