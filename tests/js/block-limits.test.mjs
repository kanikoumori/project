import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import {
    canAddBlock, canMoveBlock, MAX_PAGE_BLOCKS, MAX_CONTAINER_DEPTH
} from '../../resources/js/editor/services/BlockLimits.js';
import { BlockManager } from '../../resources/js/editor/managers/BlockManager.js';
import { BlockRenderer } from '../../resources/js/editor/renderers/BlockRenderer.js';
import { HeadingBlock } from '../../resources/js/editor/blocks/HeadingBlock.js';
import { TextBlock } from '../../resources/js/editor/blocks/TextBlock.js';
import { ListBlock } from '../../resources/js/editor/blocks/ListBlock.js';
import { ButtonBlock } from '../../resources/js/editor/blocks/ButtonBlock.js';
import { ImageBlock } from '../../resources/js/editor/blocks/ImageBlock.js';
import { FormBlock } from '../../resources/js/editor/blocks/FormBlock.js';
import { DividerBlock } from '../../resources/js/editor/blocks/DividerBlock.js';
import { TableBlock } from '../../resources/js/editor/blocks/TableBlock.js';
import { EmbedBlock } from '../../resources/js/editor/blocks/EmbedBlock.js';

// Node 24のモジュールフックでSortableのコールバックだけを試験する。
// 本番のSortableJSやブラウザのドラッグ操作を実行するテストではない。
const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'sortablejs') {
            return {
                url: 'data:text/javascript,export default {create(target, options){return options;}}',
                shortCircuit: true
            };
        }
        return nextResolve(specifier, context);
    }
});
let DragDrop;
try {
    ({ DragDrop } = await import('../../resources/js/editor/drag-drop.js'));
} finally {
    hook.deregister();
}

// 最小DOMダブル。実ブラウザ試験とは区別する。
class Element {
    constructor(classes = [], type) {
        const set = new Set(classes);
        this.classList = { contains: name => set.has(name), has: name => set.has(name) };
        this.dataset = type ? { type } : {};
        this.children = [];
        this.parentElement = null;
    }
    appendChild(child) {
        if (child.parentElement) {
            const siblings = child.parentElement.children;
            siblings.splice(siblings.indexOf(child), 1);
        }
        this.children.push(child);
        child.parentElement = this;
        return child;
    }
    get lastElementChild() { return this.children.at(-1); }
    contains(other) {
        for (let current = other; current; current = current.parentElement) {
            if (current === this) return true;
        }
        return false;
    }
    querySelectorAll(selector) {
        assert.equal(selector, '.block');
        return this.children.flatMap(child => [
            ...(child.classList.has('block') ? [child] : []),
            ...child.querySelectorAll(selector)
        ]);
    }
}

function block(type = 'text') {
    const el = new Element(['block'], type);
    if (type === 'container') {
        el.appendChild(new Element(['container-content']));
    }
    return el;
}
function fill(canvas, count) {
    for (let i = 0; i < count; i++) canvas.appendChild(block());
}
function nest(canvas, depth) {
    const chain = [];
    let target = canvas;
    for (let i = 0; i < depth; i++) {
        const el = target.appendChild(block('container'));
        target = el.children[0];
        chain.push({ el, content: target });
    }
    return chain;
}
function manager(canvas) {
    const calls = { setup: 0, history: 0, dirty: 0, refresh: 0 };
    const context = Object.assign(Object.create(BlockManager.prototype), {
        canvas,
        setupBlock() { calls.setup++; },
        historyManager: { save() { calls.history++; } },
        editor: {
            markDirty() { calls.dirty++; },
            dragDrop: { refreshContainers() { calls.refresh++; } }
        }
    });
    return { context, calls };
}

test('R04/R05/D07 constants', () => {
    assert.equal(MAX_PAGE_BLOCKS, 200);
    assert.equal(MAX_CONTAINER_DEPTH, 5);
});
test('page count includes nested blocks and containers', () => {
    const canvas = new Element();
    const chain = nest(canvas, 5);
    fill(chain.at(-1).content, 194);
    assert.equal(canAddBlock(canvas), true);
    fill(canvas, 1);
    assert.equal(canvas.querySelectorAll('.block').length, 200);
    assert.equal(canAddBlock(canvas), false);
    fill(canvas, 1);
    assert.equal(canAddBlock(canvas), false);
    assert.equal(canAddBlock(null), false);
});

const types = [
    ['Heading', HeadingBlock, 'heading'], ['Text', TextBlock, 'text'],
    ['List', ListBlock, 'list'], ['Button', ButtonBlock, 'button'],
    ['Image', ImageBlock, 'image'], ['Form', FormBlock, 'form'],
    ['Divider', DividerBlock, 'divider'], ['Table', TableBlock, 'table'],
    ['Embed', EmbedBlock, 'embed'], ['Container', BlockRenderer, 'container']
];
for (const [name, factory, type] of types) {
    test(`add${name}: allow 200th and reject 201st without side effects`, t => {
        const canvas = new Element();
        fill(canvas, 199);
        const { context, calls } = manager(canvas);
        const create = t.mock.method(factory, 'create', () => block(type));
        const alerts = [];
        const previous = globalThis.alert;
        globalThis.alert = message => alerts.push(message);
        try {
            context[`add${name}`]();
            assert.equal(canvas.querySelectorAll('.block').length, 200);
            assert.equal(create.mock.callCount(), 1);
            assert.equal(calls.setup, 1);
            assert.equal(calls.history, 1);
            assert.equal(calls.dirty, 1);
            const before = { ...calls };
            const previousChildren = [...canvas.children];
            context[`add${name}`]();
            assert.deepEqual(canvas.children, previousChildren);
            assert.deepEqual(calls, before);
            assert.equal(create.mock.callCount(), 1);
            assert.equal(alerts.length, 1);
            assert.match(alerts[0], /200/);
            // 削除後は再度追加できる。
            const removed = canvas.children.pop();
            removed.parentElement = null;
            context[`add${name}`]();
            assert.equal(canvas.querySelectorAll('.block').length, 200);
            assert.equal(calls.history, 2);
            assert.equal(calls.dirty, 2);
        } finally {
            if (previous === undefined) delete globalThis.alert;
            else globalThis.alert = previous;
        }
    });
}
test('restore existing block even when at the addition limit', t => {
    const canvas = new Element();
    fill(canvas, 200);
    const { context, calls } = manager(canvas);
    t.mock.method(BlockRenderer, 'create', () => block('heading'));
    const el = context.createFromData({ type: 'heading', id: 42, clientKey: 'existing' });
    assert.equal(canvas.querySelectorAll('.block').length, 201);
    assert.equal(el.dataset.blockId, '42');
    assert.equal(el.dataset.clientKey, 'existing');
    assert.equal(calls.history, 0);
    assert.equal(calls.dirty, 0);
});

test('single container: 5th level allowed; 6th denied', () => {
    const canvas = new Element();
    const chain = nest(canvas, 5);
    const moving = canvas.appendChild(block('container'));
    assert.equal(canMoveBlock(canvas, moving, chain[3].content), true);
    assert.equal(canMoveBlock(canvas, moving, chain[4].content), false);
    assert.equal(canMoveBlock(canvas, moving, canvas), true);
});
test('normal block can be inside the 5th container', () => {
    const canvas = new Element();
    const chain = nest(canvas, 5);
    const moving = canvas.appendChild(block());
    assert.equal(canMoveBlock(canvas, moving, chain[4].content), true);
});
test('moving subtree: deepest child determines the resulting depth', () => {
    const canvas = new Element();
    const chain = nest(canvas, 5);
    const moving = canvas.appendChild(block('container'));
    const nested = nest(moving.children[0], 2);
    nested.at(-1).content.appendChild(block());
    assert.equal(canMoveBlock(canvas, moving, chain[1].content), true);
    assert.equal(canMoveBlock(canvas, moving, chain[2].content), false);
});
test('self / descendant destinations are denied', () => {
    const canvas = new Element();
    const chain = nest(canvas, 4);
    assert.equal(canMoveBlock(canvas, chain[0].el, chain[0].content), false);
    assert.equal(canMoveBlock(canvas, chain[0].el, chain[3].content), false);
});
test('within-page rearrangement remains possible at 200 blocks', () => {
    const canvas = new Element();
    const chain = nest(canvas, 5);
    fill(canvas, 195);
    const moving = canvas.lastElementChild;
    assert.equal(canAddBlock(canvas), false);
    assert.equal(canMoveBlock(canvas, moving, chain[4].content), true);
    chain[4].content.appendChild(moving);
    assert.equal(canvas.querySelectorAll('.block').length, 200);
    assert.equal(canMoveBlock(canvas, moving, canvas), true);
});
test('existing excessive depth can be reduced without truncating data', () => {
    const canvas = new Element();
    const chain = nest(canvas, 6);
    const moving = chain[5].el;
    assert.equal(canMoveBlock(canvas, moving, canvas), true);
    canvas.appendChild(moving);
    assert.equal(canMoveBlock(canvas, moving, chain[4].content), false);
    assert.equal(canvas.querySelectorAll('.block').length, 6);
});
test('invalid and foreign destinations are rejected', () => {
    const canvas = new Element();
    const moving = canvas.appendChild(block());
    const invalid = canvas.appendChild(new Element(['container-content']));
    const otherCanvas = new Element();
    assert.equal(canMoveBlock(canvas, moving, invalid), false);
    assert.equal(canMoveBlock(canvas, moving, otherCanvas), false);
    assert.equal(canMoveBlock(canvas, otherCanvas, canvas), false);
    assert.equal(canMoveBlock(null, moving, canvas), false);
});
test('DragDrop callbacks preserve rejection and unchanged-history controls', () => {
    const canvas = new Element();
    const chain = nest(canvas, 5);
    const moving = canvas.appendChild(block('container'));
    const previous = globalThis.document;
    globalThis.document = { getElementById: id => id === 'canvas' ? canvas : null };
    const calls = { history: 0, dirty: 0 };
    try {
        const dragDrop = new DragDrop(
            { save() { calls.history++; } },
            { markDirty() { calls.dirty++; } }
        );
        const callbacks = dragDrop.createSortable(canvas);
        assert.equal(callbacks.onMove({ dragged: moving, to: chain[4].content }), false);
        assert.equal(moving.parentElement, canvas);
        assert.deepEqual(calls, { history: 0, dirty: 0 });
        callbacks.onEnd({ from: canvas, to: canvas, oldIndex: 5, newIndex: 5 });
        assert.deepEqual(calls, { history: 0, dirty: 0 });
        assert.equal(callbacks.onMove({ dragged: moving, to: chain[3].content }), true);
        chain[3].content.appendChild(moving);
        callbacks.onEnd({ from: canvas, to: chain[3].content, oldIndex: 5, newIndex: 1 });
        assert.deepEqual(calls, { history: 1, dirty: 1 });
    } finally {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    }
});
