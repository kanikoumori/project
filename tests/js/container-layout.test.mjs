import test from 'node:test';
import assert from 'node:assert/strict';
import { PropertyManager } from '../../resources/js/editor/managers/PropertyManager.js';
import { HistoryManager } from '../../resources/js/editor/managers/HistoryManager.js';
import { BlockRenderer } from '../../resources/js/editor/renderers/BlockRenderer.js';

// DOMの最小テストダブル。実ブラウザでのHTML/CSS・操作検証とは区別する。
class Element {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase();
        this.nodeType = 1;
        this.dataset = {};
        this.style = {};
        this.className = '';
        this.children = [];
        this.parentElement = null;
        this.classList = {
            contains: name => this.className.split(/\s+/).includes(name)
        };
    }

    get childNodes() { return this.children; }
    get isConnected() { return this === document.canvas || !!this.parentElement?.isConnected; }
    appendChild(child) {
        child.parentElement = this;
        this.children.push(child);
    }
    closest(selector) {
        return this.classList.contains(selector.slice(1))
            ? this : this.parentElement?.closest(selector) ?? null;
    }
    querySelectorAll(selector) {
        return this.children.flatMap(child => child.nodeType !== 1 ? [] :
            [...(child.classList.contains(selector.slice(1)) ? [child] : []),
                ...child.querySelectorAll(selector)]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

class Control {
    constructor(value) {
        this.value = value;
        this.validity = { valid: true };
        this.listeners = [];
    }
    get valueAsNumber() { return this.value.trim() === '' ? NaN : Number(this.value); }
    addEventListener(type, listener) {
        assert.equal(type, 'change');
        this.listeners.push(listener);
    }
    change(value) {
        this.value = value;
        for (const listener of this.listeners) listener();
    }
}

class Panel {
    set innerHTML(html) {
        this.html = html;
        this.controls = {};
        if (!html.includes('id="container-direction"')) return;
        const direction = html.match(/<option value="(row|column)" selected>/);
        const gap = html.match(/step="any" value="([^"]*)"/);
        assert.ok(direction && gap, 'container settings markup');
        this.controls['#container-direction'] = new Control(direction[1]);
        this.controls['#container-gap'] = new Control(gap[1]);
    }
    querySelector(selector) { return this.controls[selector]; }
    contains(control) { return Object.values(this.controls).includes(control); }
}

function fixture(settings = { direction: 'column', gap: 16 }) {
    const canvas = new Element();
    const panel = new Panel();
    globalThis.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
    globalThis.document = {
        canvas,
        createElement: tag => new Element(tag),
        getElementById: id => ({
            canvas, 'element-settings': panel, 'block-settings': {}
        })[id]
    };
    const render = (id, key, settings) => {
        const block = BlockRenderer.create({ type: 'container', settings }, { mode: 'editor' });
        Object.assign(block.dataset, { blockId: String(id), clientKey: key });
        return block;
    };
    const root = render(1, 'root', settings);
    const own = root.children[0];
    const inner = render(2, 'inner', { direction: 'row', gap: 7 });
    const leaf = new Element();
    leaf.className = 'block';
    Object.assign(leaf.dataset, { type: 'text', blockId: '3', clientKey: 'leaf' });
    const editable = new Element();
    editable.className = 'editor-text';
    editable.appendChild({ nodeType: 3, nodeValue: '  Alpha\n\nBeta  ' });
    leaf.appendChild(editable);
    own.appendChild(inner);
    own.appendChild(leaf);
    canvas.appendChild(root);
    let dirty = 0;
    const history = new HistoryManager();
    const property = new PropertyManager(history, { markDirty() { dirty++; } });
    const select = block => {
        for (const item of canvas.querySelectorAll('.block')) {
            item.className = item.className.replace(/\sselected\b/g, '');
        }
        block.className += ' selected';
        property.show(block);
    };
    select(root);
    history.save();
    return {
        root, own, inner, leaf, canvas, panel, history, property, select,
        direction: () => panel.querySelector('#container-direction'),
        gap: () => panel.querySelector('#container-gap'),
        snapshot: () => history.serializer.serialize(),
        dirty: () => dirty
    };
}

test('container panel exposes only existing direction and gap fields', () => {
    const f = fixture();
    assert.equal(f.direction().value, 'column');
    assert.equal(f.gap().value, '16');
    assert.match(f.panel.html, /min="0" max="200"/);
    assert.equal(f.direction().listeners.length, 1);
    assert.equal(f.gap().listeners.length, 1);
    assert.equal(f.history.history.length, 1);
    assert.equal(f.dirty(), 0);
});

test('horizontal direction writes DOM and actual serializer, once', () => {
    const f = fixture();
    f.direction().change('row');
    assert.equal(f.own.style.flexDirection, 'row');
    assert.deepEqual(f.snapshot()[0].settings, { direction: 'row', gap: 16 });
    assert.deepEqual(f.history.history[1], f.snapshot());
    assert.equal(f.history.history.length, 2);
    assert.equal(f.dirty(), 1);
});

test('restore vertical direction after horizontal change', () => {
    const f = fixture({ direction: 'row', gap: 16 });
    f.direction().change('column');
    assert.equal(f.own.style.flexDirection, 'column');
    assert.equal(f.snapshot()[0].settings.direction, 'column');
    assert.equal(f.dirty(), 1);
});

for (const gap of [0, 200, 12.5]) {
    test('valid gap ' + gap + ' preserves direction and serializes as number', () => {
        const f = fixture();
        f.gap().change(String(gap));
        assert.equal(f.own.style.gap, gap + 'px');
        assert.deepEqual(f.snapshot()[0].settings, { direction: 'column', gap });
        assert.equal(f.history.history.length, 2);
        assert.equal(f.dirty(), 1);
    });
}

for (const gap of ['', '-1', '201', 'NaN', 'Infinity', '1px']) {
    test('invalid gap ' + JSON.stringify(gap) + ' does not modify content or notify', () => {
        const f = fixture();
        const before = f.snapshot();
        f.gap().change(gap);
        assert.equal(f.gap().value, '16');
        assert.deepEqual(f.snapshot(), before);
        assert.equal(f.own.style.gap, '16px');
        assert.equal(f.history.history.length, 1);
        assert.equal(f.dirty(), 0);
    });
}

test('native validity failure does not apply even if a number is available', () => {
    const f = fixture();
    f.gap().validity.valid = false;
    f.gap().change('20');
    assert.equal(f.gap().value, '16');
    assert.equal(f.dirty(), 0);
});

test('invalid direction is rejected', () => {
    const f = fixture();
    f.direction().change('url(unsafe)');
    assert.equal(f.direction().value, 'column');
    assert.equal(f.own.style.flexDirection, 'column');
    assert.equal(f.dirty(), 0);
});

test('same value does not add history, dirty notification or discard redo', () => {
    const f = fixture();
    f.history.history.push(structuredClone(f.snapshot()));
    const future = f.history.history[1];
    f.direction().change('column');
    f.gap().change('16.0');
    assert.equal(f.history.currentIndex, 0);
    assert.equal(f.history.history[1], future);
    assert.equal(f.dirty(), 0);
});

test('outer and inner containers have independent settings and preserved children', () => {
    const f = fixture();
    const before = f.snapshot();
    const children = [...f.own.children];
    f.direction().change('row');
    f.gap().change('0');
    const afterOuter = f.snapshot();
    assert.deepEqual(afterOuter.slice(1), before.slice(1));
    assert.deepEqual(f.own.children, children);
    assert.equal(f.own.children[0], f.inner);
    assert.equal(f.own.children[1], f.leaf);
    f.select(f.inner);
    assert.equal(f.gap().value, '7');
    f.gap().change('20');
    const afterInner = f.snapshot();
    assert.deepEqual(afterInner[0], afterOuter[0]);
    assert.deepEqual(afterInner[2], before[2]);
    assert.equal(afterInner[2].data.content, '  Alpha\n\nBeta  ');
    assert.equal(afterInner[1].parentClientKey, 'root');
    assert.equal(afterInner[1].id, 2);
    assert.equal(afterInner[1].settings.gap, 20);
    assert.equal(f.dirty(), 3);
});

test('old controls from a prior selection have no effect', () => {
    const f = fixture();
    const old = f.gap();
    f.select(f.inner);
    old.change('40');
    assert.equal(f.root.dataset.gap, '16');
    assert.equal(f.inner.dataset.gap, '7');
    assert.equal(f.dirty(), 0);
});

test('reselecting a container binds only its new controls', () => {
    const f = fixture();
    const old = f.direction();
    f.select(f.root);
    old.change('row');
    f.direction().change('row');
    assert.equal(f.history.history.length, 2);
    assert.equal(f.dirty(), 1);
});

test('detached blocks and restoring state are ignored', () => {
    const f = fixture();
    f.history.isRestoring = true;
    f.gap().change('10');
    assert.equal(f.root.dataset.gap, '16');
    f.history.isRestoring = false;
    f.canvas.children = [];
    f.root.parentElement = null;
    f.direction().change('row');
    assert.equal(f.root.dataset.direction, 'column');
    assert.equal(f.dirty(), 0);
});

test('missing own content never falls through to nested content', () => {
    const f = fixture();
    f.root.children = [f.inner];
    f.inner.parentElement = f.root;
    f.gap().change('100');
    assert.equal(f.inner.children[0].style.gap, '7px');
    assert.equal(f.root.dataset.gap, '16');
    assert.equal(f.dirty(), 0);
});

test('snapshot failure rolls back the affected setting and avoids marking dirty', () => {
    const f = fixture();
    const before = f.snapshot();
    f.history.serializer.serialize = () => { throw new Error('invalid unrelated DOM'); };
    assert.throws(() => f.gap().change('30'), /invalid unrelated DOM/);
    assert.equal(f.root.dataset.gap, '16');
    assert.equal(f.own.style.gap, '16px');
    assert.equal(f.gap().value, '16');
    assert.deepEqual(f.history.history[0], before);
    assert.equal(f.dirty(), 0);
});

test('actual saved snapshot can be rendered in editor and preview with gap zero', () => {
    const f = fixture();
    f.direction().change('row');
    f.gap().change('0');
    const saved = f.snapshot()[0];
    for (const mode of ['editor', 'preview']) {
        const restored = BlockRenderer.create(saved, { mode });
        const content = restored.children[0];
        assert.equal(content.style.flexDirection, 'row');
        assert.equal(content.style.gap, '0px');
        assert.equal(restored.dataset.direction, 'row');
        assert.equal(restored.dataset.gap, '0');
    }
});
