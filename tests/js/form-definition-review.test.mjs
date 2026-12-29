import test from 'node:test';
import assert from 'node:assert/strict';
import { PropertyManager } from '../../resources/js/editor/managers/PropertyManager.js';
import { HistoryManager } from '../../resources/js/editor/managers/HistoryManager.js';
import { SelectionManager } from '../../resources/js/editor/managers/SelectionManager.js';
import { FormBlock } from '../../resources/js/editor/blocks/FormBlock.js';
import { mountFormDefinitionReview } from '../../resources/js/editor/services/FormDefinitionReview.js';
import { BlockSerializer } from '../../resources/js/editor/serializers/BlockSerializer.js';

// Small DOM double: real PropertyManager's static form template, actual
// controls/editor, legacy FormBlock and Serializer. Not a browser engine.
class Element {
    constructor(tag, doc) {
        this.tagName = tag.toUpperCase();
        this.ownerDocument = doc;
        this.children = [];
        this.parentElement = null;
        this.attrs = new Map();
        this.listeners = [];
        this.dataset = {};
        this.style = {};
        this.className = '';
        this.value = this.textContent = '';
        this.disabled = this.checked = this.hidden = false;
        this.classList = {
            contains: name => this.className.split(/\s+/).includes(name),
            add: name => { if (!this.classList.contains(name)) this.className += ' ' + name; },
            remove: name => { this.className = this.className.split(/\s+/).filter(c => c !== name).join(' '); }
        };
    }
    get isConnected() { return this === this.ownerDocument.root || !!this.parentElement?.isConnected; }
    appendChild(child) { this.append(child); return child; }
    append(...children) {
        for (const child of children) {
            child.remove();
            child.parentElement = this;
            this.children.push(child);
        }
    }
    remove() {
        if (!this.parentElement) return;
        const list = this.parentElement.children;
        list.splice(list.indexOf(this), 1);
        this.parentElement = null;
    }
    replaceChildren(...children) {
        for (const child of [...this.children]) child.remove();
        this.append(...children);
    }
    contains(node) { return this === node || this.children.some(c => c.contains(node)); }
    matches(selector) {
        if (selector.startsWith('#')) return this.id === selector.slice(1);
        if (selector.startsWith('.')) return selector.slice(1).split('.').every(c => this.classList.contains(c));
        return this.tagName === selector.toUpperCase();
    }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
    querySelectorAll(selector) { return this.children.flatMap(c => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    setAttribute(key, value) { this.attrs.set(key, String(value)); }
    removeAttribute(key) { this.attrs.delete(key); }
    addEventListener(type, handler, capture = false) { this.listeners.push({ type, handler, capture }); }
    removeEventListener(type, handler, capture = false) {
        this.listeners = this.listeners.filter(l => l.type !== type || l.handler !== handler || l.capture !== capture);
    }
    fire(type, key = '') {
        const event = {
            type, key, target: this, stopped: false, defaultPrevented: false,
            stopImmediatePropagation() { this.stopped = true; },
            preventDefault() { this.defaultPrevented = true; }
        };
        const path = [];
        for (let el = this; el; el = el.parentElement) path.push(el);
        for (const [order, capture] of [[path.slice().reverse(), true], [path, false]]) {
            for (const el of order) {
                for (const l of [...el.listeners]) {
                    if (event.stopped) return event;
                    if (l.type === type && l.capture === capture) l.handler(event);
                }
            }
        }
        return event;
    }
    focus() { this.ownerDocument.activeElement = this; }
    set innerHTML(markup) {
        // Only trusted static PropertyManager templates are parsed in this double.
        assert.equal(this.id, 'element-settings');
        this.replaceChildren();
        for (const match of markup.matchAll(/<(input|select|div)\b[^>]*\bid="([^"]+)"/g)) {
            const el = this.ownerDocument.createElement(match[1]);
            el.id = match[2];
            this.append(el);
        }
    }
}
function makeDocument() {
    const observers = new Set();
    const doc = {
        createElement(tag) { return new Element(tag, this); },
        getElementById(id) { return this.root.querySelector('#' + id); },
        querySelectorAll(selector) { return this.root.querySelectorAll(selector); },
        flushMutations() { for (const o of [...observers]) o.callback([]); },
        observers,
        defaultView: {
            MutationObserver: class {
                constructor(callback) { this.callback = callback; }
                observe() { observers.add(this); }
                disconnect() { observers.delete(this); }
            }
        }
    };
    doc.root = doc.createElement('body');
    for (const id of ['canvas', 'element-settings', 'block-settings']) {
        const el = doc.createElement('div');
        el.id = id;
        doc.root.append(el);
    }
    doc.getElementById('canvas').dataset.pageId = '1';
    return doc;
}
function walk(node) { return [node, ...node.children.flatMap(walk)]; }
function harness(t) {
    const doc = makeDocument();
    const old = globalThis.document;
    const previousFetch = globalThis.fetch;
    const previousXhr = globalThis.XMLHttpRequest;
    globalThis.document = doc;
    globalThis.fetch = () => assert.fail('must not fetch');
    globalThis.XMLHttpRequest = class { constructor() { assert.fail('must not make XHR'); } };
    t.after(() => {
        globalThis.document = old;
        globalThis.fetch = previousFetch;
        if (previousXhr === undefined) delete globalThis.XMLHttpRequest;
        else globalThis.XMLHttpRequest = previousXhr;
    });
    const canvas = doc.getElementById('canvas');
    const history = new HistoryManager();
    const serializer = new BlockSerializer();
    let dirty = 0;
    const pm = new PropertyManager(history, { markDirty() { dirty++; } });
    const selection = new SelectionManager();
    let i = 0;
    const addLegacy = (data = {}) => {
        const block = FormBlock.create({ label: '既存', placeholder: '旧設定', value: '既存値', ...data });
        block.dataset.clientKey = 'legacy-' + ++i;
        block.dataset.blockId = String(i);
        canvas.append(block);
        return block;
    };
    const select = block => { selection.select(block); pm.show(block); doc.flushMutations(); };
    const snapshot = () => structuredClone(serializer.serialize());
    const host = () => doc.getElementById('form-definition-review');
    const main = addLegacy();
    history.save();
    select(main);
    return { doc, canvas, history, main, pm, selection, snapshot, addLegacy, select, host, dirty: () => dirty };
}
const toggle = host => host.children[2];
const status = host => host.children[3];
const content = host => host.children[4];
function ui(host) {
    const get = id => {
        const el = walk(host).find(e => e.attrs.get('data-form-control') === id);
        assert.ok(el, id);
        return el;
    };
    const edit = (id, value) => { const e = get(id); e.value = value; e.fire('change'); };
    const click = id => get(id).fire('click');
    const add = type => { edit('add-kind', type); click('add-field'); };
    return { get, edit, click, add, ids: () => get('preview-grid').children.map(c => c.attrs.get('data-field-id')) };
}
function open(h) { toggle(h.host()).fire('click'); return ui(h.host()); }

test('actual PropertyManager mounts behind existing controls only for a selected form; explicit open', t => {
    const h = harness(t);
    const host = h.host();
    assert.equal(host.parentElement.id, 'element-settings');
    assert.ok(!h.canvas.contains(host));
    assert.match(host.children[1].textContent, /保存・履歴・公開に反映されません/);
    assert.equal(toggle(host).attrs.get('aria-expanded'), 'false');
    assert.equal(content(host).hidden, true);
    assert.equal(h.doc.getElementById('form-label').value, '既存');
    const v = open(h);
    assert.equal(toggle(host).attrs.get('aria-expanded'), 'true');
    assert.equal(v.get('count').textContent, '0/30 項目');
    assert.equal(v.get('name').value, '');
    assert.equal(v.get('placeholder').value, '');
    assert.ok(!walk(host).some(e => e.textContent.includes('既存値')));
    assert.equal(h.dirty(), 0);
});

test('eight kinds, options, field order and deletion are connected to actual approved controls', t => {
    const h = harness(t);
    const v = open(h);
    for (const type of ['text','email','textarea','radio','checkbox','select','tel','number']) v.add(type);
    const original = v.ids();
    assert.equal(original.length, 8);
    v.click('field-up');
    assert.deepEqual(v.ids().slice(-2), [original[7], original[6]]);
    v.edit('fields', original[3]);
    v.click('add-option');
    v.edit('option-label', 'A');
    v.click('add-option');
    v.edit('option-label', 'B');
    v.click('option-up');
    assert.match(v.get('options').children[0].textContent, /B/);
    v.click('remove-option');
    v.click('remove-field');
    assert.ok(!v.ids().includes(original[3]));
    assert.equal(v.get('count').textContent, '7/30 項目');
});

test('actual candidate edits and inert preview leave old data, history index/redo and dirty unchanged', t => {
    const h = harness(t);
    const baseline = h.snapshot();
    const oldDataset = structuredClone(h.main.dataset);
    h.history.history.push([{ future: true }]); // redo branch must survive review actions
    const oldHistory = structuredClone(h.history.history);
    const index = h.history.currentIndex;
    const v = open(h);
    v.edit('name', '<tag>フォーム');
    v.edit('submitLabel', '送信');
    v.edit('successMessage', '完了');
    v.add('text'); v.edit('field-label', '<img> 氏名');
    v.get('required').checked = true; v.get('required').fire('change');
    v.edit('placeholder', '入力例'); v.edit('max-length', '0');
    v.edit('span', '1'); v.edit('device', 'mobile'); v.edit('span', '2');
    assert.equal(v.get('preview-title').textContent, '<tag>フォーム');
    assert.equal(v.get('preview-grid').children[0].children[0].textContent, '<img> 氏名（必須）');
    assert.equal(v.get('preview-submit').disabled, true);
    assert.equal(v.get('preview-grid').children[0].children[0].children[0].attrs.get('maxlength'), '0');
    assert.ok(walk(v.get('preview-grid')).filter(e => ['INPUT','SELECT','TEXTAREA'].includes(e.tagName)).every(e => e.disabled));
    assert.ok(walk(h.host()).filter(e => e.tagName === 'BUTTON').every(e => e.type === 'button'));
    assert.ok(!walk(h.host()).some(e => e.tagName === 'FORM'));
    assert.deepEqual(h.snapshot(), baseline);
    assert.deepEqual(h.main.dataset, oldDataset);
    assert.deepEqual(h.history.history, oldHistory);
    assert.equal(h.history.currentIndex, index);
    assert.equal(h.dirty(), 0);
});

test('30 fields maximum and stable IDs, explicit device inheritance/reset', t => {
    const h = harness(t);
    const v = open(h);
    for (let i = 0; i < 30; i++) v.add('text');
    const ids = v.ids();
    assert.equal(new Set(ids).size, 30);
    assert.equal(v.get('add-field').disabled, true);
    v.click('add-field');
    assert.equal(v.ids().length, 30);
    v.edit('span', '1'); v.edit('device', 'mobile');
    assert.equal(v.get('span').value, '1');
    v.edit('span', '2');
    assert.equal(v.get('span').value, '2');
    v.click('reset-span');
    assert.equal(v.get('span').value, '1');
    assert.deepEqual(v.ids(), ids);
});

test('legacy label, input type, placeholder and numeric limits still save by their existing paths', t => {
    const h = harness(t);
    const v = open(h);
    v.add('email');
    const oldLabel = h.doc.getElementById('form-label');
    oldLabel.value = '変更'; oldLabel.fire('input');
    const oldType = h.doc.getElementById('form-input-type');
    oldType.value = 'number'; oldType.fire('change');
    const oldPlaceholder = h.doc.getElementById('form-placeholder');
    oldPlaceholder.value = '数値'; oldPlaceholder.fire('input');
    const oldMin = h.doc.getElementById('form-min');
    oldMin.value = '0'; oldMin.fire('change');
    const oldMax = h.doc.getElementById('form-max');
    oldMax.value = '10'; oldMax.fire('change');
    assert.equal(h.dirty(), 5);
    assert.equal(h.history.currentIndex, 5);
    assert.deepEqual(h.snapshot()[0].data, {
        value: '既存値', label: '変更', style: { placeholder: '数値', inputType: 'number', min: '0', max: '10' }
    });
    assert.equal(v.ids().length, 1);
});

test('explicit close clears controls, reopening starts an independent blank draft', t => {
    const h = harness(t);
    const v = open(h);
    v.add('text');
    const oldId = v.ids()[0], oldAdd = v.get('add-field');
    toggle(h.host()).fire('click');
    assert.equal(oldAdd.disabled, true);
    assert.equal(content(h.host()).children.length, 0);
    assert.match(status(h.host()).textContent, /破棄/);
    const next = open(h);
    assert.equal(next.ids().length, 0);
    next.add('text');
    assert.notEqual(next.ids()[0], oldId);
});

test('reselecting another or the same legacy form discards the old review; no cross-block leak', t => {
    const h = harness(t);
    const v = open(h);
    v.add('radio'); const oldAdd = v.get('add-field'), firstId = v.ids()[0];
    const second = h.addLegacy({ inputType: 'password', value: 'old-secret' });
    h.select(second);
    assert.equal(oldAdd.disabled, true);
    const secondUI = open(h);
    assert.equal(secondUI.ids().length, 0);
    assert.ok(!walk(h.host()).some(e => e.textContent.includes('old-secret')));
    secondUI.add('text');
    assert.notEqual(secondUI.ids()[0], firstId);
    h.select(second); assert.equal(open(h).ids().length, 0);
    h.select(h.main); assert.equal(open(h).ids().length, 0);
    assert.equal(h.doc.observers.size, 1);
});

test('selecting an existing non-form block clears the review without mounting on it', t => {
    const h = harness(t), v = open(h);
    const other = h.doc.createElement('div');
    other.className = 'block'; other.dataset.type = 'unsupported';
    h.canvas.append(other);
    const oldAdd = v.get('add-field');
    h.select(other);
    assert.equal(h.host(), null);
    assert.equal(oldAdd.disabled, true);
    assert.equal(h.doc.observers.size, 0);
});

test('deletion or history replacement invalidates selection even without PropertyManager.show', t => {
    const h = harness(t), v = open(h);
    v.add('text');
    const add = v.get('add-field');
    h.main.remove();
    const e = add.fire('click'); // before the observer callback
    assert.equal(e.defaultPrevented, true);
    assert.equal(add.disabled, true);
    assert.equal(content(h.host()).children.length, 0);
    assert.equal(toggle(h.host()).disabled, true);
    assert.equal(h.doc.observers.size, 0);
    const replacement = h.addLegacy();
    replacement.dataset.clientKey = h.main.dataset.clientKey;
    h.select(replacement);
    const fresh = open(h); assert.equal(fresh.ids().length, 0);
    const secondAdd = fresh.get('add-field');
    h.canvas.replaceChildren(h.doc.createElement('div'));
    h.doc.flushMutations();
    assert.equal(secondAdd.disabled, true);
});

test('ambiguous or unselected form, changed page and replaced property host fail closed', t => {
    const h = harness(t);
    open(h);
    const second = h.addLegacy();
    second.classList.add('selected');
    h.doc.flushMutations();
    assert.equal(toggle(h.host()).disabled, true);
    h.select(h.main); open(h);
    h.canvas.dataset.pageId = '2';
    h.doc.flushMutations();
    assert.equal(toggle(h.host()).disabled, true);
    h.select(h.main); const v = open(h), add = v.get('add-field');
    h.host().remove();
    h.doc.flushMutations();
    assert.equal(add.disabled, true);
    assert.equal(h.doc.observers.size, 0);
});

test('service refuses invalid target or missing observer, leaves legacy DOM untouched', t => {
    const h = harness(t);
    const old = h.snapshot();
    const panel = h.doc.getElementById('element-settings');
    const host = h.doc.createElement('div');
    panel.append(host);
    const other = h.addLegacy();
    const b = mountFormDefinitionReview(host, other, h.canvas);
    assert.equal(toggle(host).disabled, true);
    b.dispose(); b.dispose();
    h.doc.defaultView.MutationObserver = undefined;
    h.select(h.main);
    assert.equal(toggle(h.host()).disabled, true);
    assert.deepEqual(h.snapshot()[0], old[0]);
    assert.equal(h.dirty(), 0);
});

test('typed invalid edit stays local and Enter in range controls cannot submit', t => {
    const h = harness(t), v = open(h);
    v.add('number');
    v.edit('min', '5'); v.edit('max', '1');
    v.click('apply-range');
    assert.match(v.get('status').textContent, /無効/);
    assert.equal(v.get('min').value, '');
    assert.equal(v.get('max').value, '');
    assert.equal(v.get('min').fire('keydown', 'Enter').defaultPrevented, true);
    assert.equal(h.dirty(), 0);
});
