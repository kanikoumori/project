import test from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizeCommonCopyPages, fetchCommonCopyPages, initializeCommonCopyDialog,
} from '../../resources/js/editor/services/CommonCopyDialog.js';

const raw = () => [
    { id: 4, site_id: 2, title: '<tag>', revision: 0, roles: ['header'] },
    { id: 6, site_id: 2, title: '別ページ' },
];
const response = (payload = raw()) => ({ ok: true, status: 200, json: async () => payload });
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element {
    constructor(tag) {
        this.tagName = tag;
        this.children = [];
        this.listeners = new Map();
        this.attributes = new Map();
        this.textContent = '';
        this.hidden = false;
        this.disabled = false;
        this.open = false;
        this.dataset = {};
        this.ownerDocument = document;
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this.attributes.set(key, String(value)); }
    addEventListener(type, fn) { this.listeners.set(type, fn); }
    dispatch(type, event = {}) { this.listeners.get(type)?.(event); }
    focus() { document.activeElement = this; }
    set innerHTML(_) { throw new Error('HTML injection'); }
    showModal() { this.open = true; }
    close() { this.open = false; }
}
const document = { createElement: tag => new Element(tag), activeElement: null };
function mount(fetchPages, { site = '2', current = '4', broken = false } = {}) {
    const dialog = new Element('dialog');
    const trigger = new Element('button');
    trigger.hidden = true;
    dialog.dataset = { siteId: site, currentPageId: current };
    const parts = Object.fromEntries(['title', 'status', 'pages', 'controls', 'retry', 'close']
        .map(name => [name, new Element(name)]));
    dialog.querySelector = selector => parts[selector.slice(11, -1)];
    if (broken) delete parts.close;
    const initialized = initializeCommonCopyDialog(dialog, trigger, { fetchPages });
    return { dialog, trigger, initialized, ...parts };
}
const getPages = async () => normalizeCommonCopyPages(raw(), 2, 4);

test('P-01 opens no authority to infer roles or revision; titles and order remain literal', () => {
    const input = raw();
    const before = structuredClone(input);
    assert.deepEqual(normalizeCommonCopyPages(input, '2', '4'), [
        { id: 4, title: '<tag>', isCurrent: true },
        { id: 6, title: '別ページ', isCurrent: false },
    ]);
    assert.deepEqual(input, before);
});

test('invalid or foreign page data and malformed IDs fail closed', () => {
    for (const payload of [null, {}, [], [...raw(), raw()[0]],
        [raw()[0], { ...raw()[1], site_id: 9 }],
        [{ ...raw()[0], title: '' }], [{ ...raw()[0], id: '04' }],
        [raw()[1]], [null], [{ ...raw()[0], id: Number.MAX_SAFE_INTEGER + 1 }]]) {
        assert.throws(() => normalizeCommonCopyPages(payload, 2, 4), TypeError);
    }
    for (const id of ['', '2/../3', '02', 0, true, null, 2.5]) {
        assert.throws(() => normalizeCommonCopyPages(raw(), id, 4), TypeError);
    }
});

test('same-origin P-01 GET only; no write, redirect or request body', async () => {
    const calls = [];
    const signal = new AbortController().signal;
    const result = await fetchCommonCopyPages('2', '4', {
        signal, fetchImpl: async (...args) => { calls.push(args); return response(); },
    });
    assert.equal(result.length, 2);
    assert.deepEqual(calls, [['/sites/2/pages', {
        method: 'GET', headers: { Accept: 'application/json' },
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    }]]);
});

test('HTTP failure, bad JSON and invalid context never retry automatically', async () => {
    for (const bad of [{ ok: false, status: 403 }, { ok: true, status: 201 },
        { ok: true, status: 200, json: async () => { throw Error(); } }, response([])]) {
        let calls = 0;
        await assert.rejects(fetchCommonCopyPages(2, 4, { fetchImpl: async () => {
            calls++; return bad;
        } }));
        assert.equal(calls, 1);
    }
});

test('init once; lazy read; genuine old controls stay disabled even if P-01 has role-like values', async () => {
    let calls = 0;
    const f = mount(async () => { calls++; return getPages(); });
    assert.equal(f.initialized, true);
    assert.equal(f.trigger.hidden, false);
    assert.equal(initializeCommonCopyDialog(f.dialog, f.trigger), false);
    assert.equal(calls, 0);
    f.trigger.dispatch('click');
    f.trigger.dispatch('click');
    assert.equal(document.activeElement, f.title);
    await tick();
    assert.equal(calls, 1);
    assert.equal(f.pages.children[0].textContent, '<tag>（ID: 4） ／ 編集中');
    assert.equal(f.pages.children[0].attributes.get('aria-current'), 'page');
    assert.equal(f.pages.hidden, false);
    const root = f.controls.children[0];
    assert.equal(root.disabled, true);
    assert.equal(root.children[1].children[0].disabled, true);
    assert.equal(root.children[2].children[1].children[0].disabled, true);
    assert.equal(root.children[2].children[2].children[0].disabled, true);
    assert.equal(root.children[6].disabled, true);
    assert.equal(root.children[7].disabled, true);
    assert.match(f.status.textContent, /2ページ/);
    f.close.dispatch('click');
    assert.equal(f.dialog.open, false);
    assert.equal(f.controls.children.length, 0);
    assert.equal(f.pages.children.length, 0);
    assert.equal(document.activeElement, f.trigger);
});

test('close aborts pending read; reopening discards stale responses and old control instance', async () => {
    const pending = [];
    const f = mount((_site, _current, { signal }) => new Promise(resolve => pending.push({ signal, resolve })));
    f.trigger.dispatch('click');
    const old = f.controls.children[0];
    let canceled = false;
    f.dialog.dispatch('cancel', { preventDefault() { canceled = true; } });
    assert.equal(canceled, true);
    assert.equal(pending[0].signal.aborted, true);
    assert.equal(document.activeElement, f.trigger);
    f.trigger.dispatch('click');
    f.dialog.dispatch('close'); // old native event after reopening
    assert.equal(f.dialog.open, true);
    assert.notEqual(f.controls.children[0], old);
    pending[1].resolve([{ id: 4, title: '新', isCurrent: true }]);
    await tick();
    pending[0].resolve([{ id: 4, title: '旧', isCurrent: true }]);
    await tick();
    assert.match(f.pages.children[0].textContent, /^新/);
});

test('failure offers explicit retry; closes and external close clear all state', async () => {
    let calls = 0;
    const f = mount(async () => { if (++calls === 1) throw Error(); return getPages(); });
    f.trigger.dispatch('click');
    await tick();
    assert.equal(f.retry.hidden, false);
    assert.equal(f.pages.hidden, true);
    assert.equal(f.pages.children.length, 0);
    f.retry.dispatch('click');
    await tick();
    assert.equal(calls, 2);
    assert.equal(f.retry.hidden, true);
    assert.equal(f.pages.hidden, false);
    f.dialog.close();
    f.dialog.dispatch('close');
    assert.equal(f.controls.children.length, 0);
    assert.equal(f.pages.children.length, 0);
    assert.equal(document.activeElement, f.trigger);
});

test('invalid root or IDs cause no reads and keep trigger hidden', () => {
    let calls = 0;
    for (const opts of [{ site: 'bad' }, { current: '0' }, { broken: true }]) {
        const f = mount(async () => { calls++; return getPages(); }, opts);
        assert.equal(f.initialized, false);
        assert.equal(f.trigger.hidden, true);
        f.trigger.dispatch('click');
    }
    assert.equal(calls, 0);
});

test('dialog keydown isolates editor bubbling without canceling native keyboard handling', () => {
    const f = mount(getPages);
    let stopped = false;
    f.dialog.dispatch('keydown', { stopPropagation() { stopped = true; } });
    assert.equal(stopped, true);
});
