import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeDeviceView } from '../../resources/js/editor/services/DeviceView.js';

class Button {
    attributes = new Map();
    listeners = [];
    setAttribute(name, value) {
        this.attributes.set(name, value);
    }
    getAttribute(name) {
        return this.attributes.get(name);
    }
    addEventListener(name, handler) {
        assert.equal(name, 'click');
        this.listeners.push(handler);
    }
    click() {
        this.listeners.forEach(handler => handler());
    }
}

function fixture() {
    const blocks = [{ id: 1, clientKey: 'outer', type: 'container', children: [
        { id: 2, clientKey: 'text', content: '  Alpha\n\nBeta  ' }
    ] }];
    const canvas = { dataset: { pageId: '4' }, blocks };
    const wrapper = { dataset: { deviceView: 'desktop' }, canvas };
    const desktop = new Button();
    const mobile = new Button();
    const nodes = new Map([
        ['.canvas-wrapper', wrapper],
        ['button[data-editor-device="desktop"]', desktop],
        ['button[data-editor-device="mobile"]', mobile]
    ]);
    return { root: { querySelector: key => nodes.get(key) }, nodes,
        wrapper, canvas, blocks, desktop, mobile };
}

function checkMode(f, mode) {
    assert.equal(f.wrapper.dataset.deviceView, mode);
    assert.equal(f.desktop.getAttribute('aria-pressed'), String(mode === 'desktop'));
    assert.equal(f.mobile.getAttribute('aria-pressed'), String(mode === 'mobile'));
}

test('initial desktop view and accessible pressed states', () => {
    const f = fixture();
    assert.equal(initializeDeviceView(f.root), true);
    checkMode(f, 'desktop');
});

test('mobile and desktop switching is reversible', () => {
    const f = fixture();
    initializeDeviceView(f.root);
    f.mobile.click();
    checkMode(f, 'mobile');
    f.desktop.click();
    checkMode(f, 'desktop');
});

test('repeat clicks retain the same mode and canvas', () => {
    const f = fixture();
    initializeDeviceView(f.root);
    f.mobile.click();
    f.mobile.click();
    checkMode(f, 'mobile');
    assert.equal(f.wrapper.canvas, f.canvas);
});

test('no page ID, block identity, order, or content mutation', () => {
    const f = fixture();
    const snapshot = JSON.stringify(f.canvas);
    const block = f.blocks[0];
    const child = block.children[0];
    initializeDeviceView(f.root);
    f.mobile.click();
    f.desktop.click();
    assert.equal(JSON.stringify(f.canvas), snapshot);
    assert.equal(f.canvas.blocks, f.blocks);
    assert.equal(f.blocks[0], block);
    assert.equal(f.blocks[0].children[0], child);
});

test('duplicate initialization preserves the view and listeners', () => {
    const f = fixture();
    initializeDeviceView(f.root);
    f.mobile.click();
    assert.equal(initializeDeviceView(f.root), false);
    assert.equal(f.desktop.listeners.length, 1);
    assert.equal(f.mobile.listeners.length, 1);
    checkMode(f, 'mobile');
});

test('missing controls are ignored without partial registration', () => {
    for (const missing of ['.canvas-wrapper',
        'button[data-editor-device="desktop"]', 'button[data-editor-device="mobile"]']) {
        const f = fixture();
        f.nodes.delete(missing);
        assert.equal(initializeDeviceView(f.root), false);
        assert.equal(f.desktop.listeners.length, 0);
        assert.equal(f.mobile.listeners.length, 0);
    }
    assert.equal(initializeDeviceView(null), false);
});

test('independent editor roots do not affect each other', () => {
    const a = fixture();
    const b = fixture();
    initializeDeviceView(a.root);
    initializeDeviceView(b.root);
    a.mobile.click();
    checkMode(a, 'mobile');
    checkMode(b, 'desktop');
});
