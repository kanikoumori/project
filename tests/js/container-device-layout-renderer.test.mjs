import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContainerBlock } from '../../resources/js/editor/blocks/ContainerBlock.js';
import { createContainerDeviceLayoutRenderer } from '../../resources/js/editor/services/ContainerDeviceLayoutRenderer.js';

// Minimal CSS/DOM doubles for actual ContainerBlock.create; actual CSS geometry
// and shorthand behavior require a real browser, not this unit suite.
class Style {
    constructor() {
        this.map = new Map();
        this.failures = new Map();
    }
    setProperty(key, value, priority = '') {
        let remaining = this.failures.get(key) ?? 0;
        if (remaining > 0) {
            this.failures.set(key, remaining - 1);
            throw new Error('CSS test failure');
        }
        this.map.set(key, [String(value), priority]);
    }
    getPropertyValue(key) { return this.map.get(key)?.[0] ?? ''; }
    getPropertyPriority(key) { return this.map.get(key)?.[1] ?? ''; }
    removeProperty(key) { this.map.delete(key); }
    set display(value) { this.setProperty('display', value); }
    set flexDirection(value) { this.setProperty('flex-direction', value); }
    set gap(value) { this.setProperty('row-gap', value); this.setProperty('column-gap', value); }
    set width(value) { this.setProperty('width', value); }
    set minHeight(value) { this.setProperty('min-height', value); }
    set boxSizing(value) { this.setProperty('box-sizing', value); }
    set outline(value) { this.setProperty('outline', value); }
    set outlineOffset(value) { this.setProperty('outline-offset', value); }
}
class Element {
    constructor() {
        this.children = [];
        this.dataset = {};
        this.className = '';
        this.classList = { contains: name => this.className.split(/\s+/).includes(name) };
        this.style = new Style();
        this.textContent = '';
    }
    appendChild(child) { this.children.push(child); return child; }
}
globalThis.document = { createElement: () => new Element() };

function fixture(mode = 'editor') {
    const block = ContainerBlock.create({ settings: { direction: 'row', gap: 16 } }, { mode });
    const content = block.children[0];
    const leaf = new Element();
    leaf.textContent = '  Alpha\n\nBeta  ';
    leaf.dataset.blockId = '22';
    content.appendChild(leaf);
    block.dataset.blockId = '21';
    const inner = ContainerBlock.create({ settings: { direction: 'column', gap: 8 } });
    content.appendChild(inner);
    return {block, content, leaf, inner, style: content.style};
}
const mount = block => createContainerDeviceLayoutRenderer(block, 0, 200);
const value = (fixture, key) => fixture.style.getPropertyValue(key);
const state = fixture => [...fixture.style.map].sort(([a], [b]) => a.localeCompare(b));

test('actual ContainerBlock baseline is restored when a mobile-only field disappears', () => {
    const f = fixture();
    const original = state(f);
    const renderer = mount(f.block);
    assert.equal(renderer.render({}, {direction: 'column', gap: 0, padding: {top: 12}}, 'mobile'), true);
    assert.equal(value(f, 'flex-direction'), 'column');
    assert.equal(value(f, 'row-gap'), '0px');
    assert.equal(value(f, 'column-gap'), '0px');
    assert.equal(value(f, 'padding-top'), '12px');
    assert.equal(renderer.render({}, {direction: 'column', gap: 0, padding: {top: 12}}, 'desktop'), true);
    assert.deepEqual(state(f), original);
    assert.equal(renderer.restore(), false);
    renderer.dispose();
});

test('nested containers and shared content, identity, order and legacy fields remain unchanged', () => {
    const f = fixture();
    const data = structuredClone(f.block.dataset);
    const innerState = [...f.inner.children[0].style.map];
    const renderer = mount(f.block);
    renderer.render({direction: 'column', gap: 10, padding: {left: 20}}, {alignItems: 'end'}, 'mobile');
    assert.deepEqual(f.block.dataset, data);
    assert.deepEqual(f.content.children, [f.leaf, f.inner]);
    assert.equal(f.leaf.textContent, '  Alpha\n\nBeta  ');
    assert.equal(f.leaf.dataset.blockId, '22');
    assert.deepEqual([...f.inner.children[0].style.map], innerState);
    assert.equal(value(f, 'align-items'), 'flex-end');
    assert.equal(value(f, 'display'), 'flex');
    assert.equal(value(f, 'outline'), '1px dashed #94a3b8');
    renderer.dispose();
});

test('desktop and mobile partial styles can be projected repeatedly with no stale overrides', () => {
    const f = fixture('preview');
    const renderer = mount(f.block);
    const pc = {direction: 'row', gap: 30, padding: {top: 3, right: 24}, justifyContent: 'space-between'};
    const sp = {gap: 0, padding: {right: 0}, alignItems: 'center'};
    assert.equal(renderer.render(pc, sp, 'mobile'), true);
    assert.equal(value(f, 'padding-top'), '3px');
    assert.equal(value(f, 'padding-right'), '0px');
    assert.equal(value(f, 'align-items'), 'center');
    assert.equal(value(f, 'justify-content'), 'space-between');
    assert.equal(renderer.render(pc, sp, 'mobile'), false);
    renderer.render(pc, sp, 'desktop');
    assert.equal(value(f, 'row-gap'), '30px');
    assert.equal(value(f, 'padding-right'), '24px');
    assert.equal(value(f, 'align-items'), '');
    renderer.dispose();
    assert.equal(value(f, 'outline'), '');
});

test('asymmetric inline gap and original property priority are fully restored', () => {
    const f = fixture();
    f.style.setProperty('row-gap', '7px', 'important');
    f.style.setProperty('column-gap', '9px');
    f.style.setProperty('padding-left', '11px', 'important');
    const original = state(f);
    const renderer = mount(f.block);
    renderer.render({gap: 12, padding: {left: 0}}, {}, 'desktop');
    assert.equal(value(f, 'row-gap'), '12px');
    assert.equal(value(f, 'column-gap'), '12px');
    assert.equal(f.style.getPropertyPriority('row-gap'), 'important');
    assert.equal(f.style.getPropertyPriority('padding-left'), 'important');
    renderer.restore();
    assert.deepEqual(state(f), original);
    renderer.dispose();
});

test('invalid profile fails before drawing any property', () => {
    const f = fixture();
    const original = state(f);
    const renderer = mount(f.block);
    assert.throws(() => renderer.render({gap: 0}, {padding: {top: 'bad'}}, 'mobile'), TypeError);
    assert.deepEqual(state(f), original);
    renderer.dispose();
});

test('failed drawing rolls back all controlled declarations and allows a valid retry', () => {
    const f = fixture();
    const renderer = mount(f.block);
    renderer.render({gap: 18}, {}, 'desktop');
    const previous = state(f);
    f.style.failures.set('padding-right', 1);
    assert.throws(() => renderer.render({direction: 'column', gap: 0, padding: {right: 2}}, {}, 'desktop'));
    assert.deepEqual(state(f), previous);
    assert.equal(renderer.render({gap: 2}, {}, 'desktop'), true);
    renderer.dispose();
});

test('a failed rollback makes the binding inactive rather than reporting success', () => {
    const f = fixture();
    const renderer = mount(f.block);
    // Cause one write to fail, then the restoration of a changed declaration to fail.
    const originalSet = f.style.setProperty.bind(f.style);
    let rollback = false;
    f.style.setProperty = (key, value, priority) => {
        if (key === 'padding-right') { rollback = true; throw new Error('draw failure'); }
        if (rollback && key === 'flex-direction') throw new Error('rollback failure');
        originalSet(key, value, priority);
    };
    assert.throws(() => renderer.render({direction: 'column', padding: {right: 2}}, {}, 'desktop'), AggregateError);
    assert.throws(() => renderer.restore(), /inactive/);
});

test('no takeover of an externally changed controlled declaration', () => {
    const f = fixture();
    const renderer = mount(f.block);
    renderer.render({gap: 40}, {}, 'desktop');
    f.style.setProperty('row-gap', '99px');
    const previous = state(f);
    assert.throws(() => renderer.restore(), /outside/);
    assert.throws(() => renderer.render({gap: 0}, {}, 'desktop'), /outside/);
    assert.deepEqual(state(f), previous);
});

test('unrelated external declaration changes survive restore', () => {
    const f = fixture();
    const renderer = mount(f.block);
    renderer.render({gap: 12}, {}, 'desktop');
    f.style.setProperty('width', '80%');
    renderer.dispose();
    assert.equal(value(f, 'width'), '80%');
    assert.equal(value(f, 'row-gap'), '16px');
});

test('missing, duplicate or replaced direct content cannot be targeted', () => {
    const f = fixture();
    const renderer = mount(f.block);
    const replacement = new Element();
    replacement.className = 'container-content';
    f.block.children = [replacement];
    assert.throws(() => renderer.render({gap: 0}, {}, 'desktop'), /replaced/);
    assert.equal(replacement.style.getPropertyValue('row-gap'), '');
    f.block.children = [f.content, replacement];
    assert.throws(() => mount(f.block), /direct/);
    assert.throws(() => mount(new Element()), /container/);
});

test('duplicate ownership rejected and disposal permits a fresh binding', () => {
    const f = fixture();
    const renderer = mount(f.block);
    assert.throws(() => mount(f.block), /already/);
    renderer.render({gap: 1}, {}, 'desktop');
    renderer.dispose();
    renderer.dispose();
    assert.throws(() => renderer.render({}, {}, 'desktop'), /inactive/);
    const next = mount(f.block);
    assert.equal(next.render({gap: 2}, {}, 'desktop'), true);
    next.dispose();
});
