import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchButtonLinkPageContext, normalizeButtonLinkPageContext, mountButtonLinkReview } from '../../resources/js/editor/services/ButtonLinkReview.js';
import { PropertyManager } from '../../resources/js/editor/managers/PropertyManager.js';
import { BlockSerializer } from '../../resources/js/editor/serializers/BlockSerializer.js';

const pages = () => [
    { id: 11, site_id: 7, title: '<tag>現在', is_home: true, status: 'published' },
    { id: '12', site_id: '7', title: '公開済み', is_home: false, publication: { status: 'published', url: 'https://example.test/' } },
    { id: 13, site_id: 7, title: '未公開ページ', is_home: false, publication: { status: 'never_published' } },
];
const response = (payload = pages()) => ({ ok: true, status: 200, json: async () => payload });
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element {
    constructor(tagName, document) {
        this.tagName = tagName.toUpperCase();
        this.ownerDocument = document;
        this.children = [];
        this.childNodes = this.children;
        this.listeners = new Map();
        this.attributes = {};
        this.dataset = {};
        this.style = {};
        this.textContent = '';
        this.value = '';
        this.hidden = false;
        this.disabled = false;
        this.parentElement = null;
        this.selected = false;
        this.classList = { contains: name => name === 'selected' && this.selected };
    }
    get isConnected() { return this === this.ownerDocument.root || !!this.parentElement?.isConnected; }
    append(...children) {
        for (const child of children) {
            child.parentElement = this;
            this.children.push(child);
        }
    }
    replaceChildren(...children) {
        for (const child of this.children) child.parentElement = null;
        this.children.length = 0;
        this.append(...children);
    }
    contains(node) {
        return this === node || this.children.some(c => c.contains?.(node));
    }
    matches(selector) {
        return selector.startsWith('#') ? this.id === selector.slice(1)
            : selector.startsWith('.') ? (this.className || '').split(' ').includes(selector.slice(1))
                : selector.toUpperCase() === this.tagName;
    }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
    querySelectorAll(selector) {
        return this.children.flatMap(child => [
            ...(child.matches?.(selector) ? [child] : []),
            ...(child.querySelectorAll?.(selector) ?? []),
        ]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    setAttribute(key, value) { this.attributes[key] = value; }
    addEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        list.push(fn);
        this.listeners.set(type, list);
    }
    fire(type) {
        const event = { type, target: this, preventDefault() { this.defaultPrevented = true; } };
        for (let el = this; el; el = el.parentElement) {
            for (const fn of el.listeners.get(type) || []) fn(event);
        }
        return event;
    }
    set innerHTML(markup) {
        // Only the real PropertyManager's static panel template is parsed here.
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
    const doc = {
        createElement(tag) { return new Element(tag, this); },
        getElementById(id) { return this.root.querySelector('#' + id); },
    };
    doc.root = doc.createElement('body');
    for (const id of ['canvas', 'element-settings', 'block-settings', 'editor-page-menu']) {
        const el = doc.createElement('div');
        el.id = id;
        doc.root.append(el);
    }
    doc.getElementById('canvas').dataset.pageId = '11';
    doc.getElementById('editor-page-menu').dataset = { siteId: '7', currentPageId: '11' };
    return doc;
}

function view(host) {
    const [notice, load, listStatus, controls, result] = host.children;
    const [, typeLabel, urlLabel, pageLabel, status, apply] = controls.children;
    const [type] = typeLabel.children;
    const [url] = urlLabel.children;
    const [page] = pageLabel.children;
    return {
        notice, load, listStatus, controls, result, type, url, page, status, apply,
        kind(value) { type.value = value; type.fire('change'); },
        edit(value) { url.value = value; url.fire('input'); },
        target(value) { page.value = String(value); page.fire('change'); },
        confirm() { apply.fire('click'); },
        async getPages() { load.fire('click'); await tick(); },
    };
}

function mount({ fetchImpl = async () => response(), legacy = 'https://legacy.test/' } = {}) {
    const doc = makeDocument();
    const host = doc.createElement('div');
    doc.getElementById('element-settings').append(host);
    let current = true;
    let old = legacy;
    const binding = mountButtonLinkReview(host, {
        readLegacyUrl: () => old, isCurrent: () => current, fetchImpl,
    });
    return { doc, host, binding, ui: () => view(host), select: value => { current = value; }, legacy: value => { old = value; } };
}

test('P-01 context keeps literal titles, numeric IDs, order and explicit status only', () => {
    const raw = pages();
    const before = structuredClone(raw);
    const context = normalizeButtonLinkPageContext(raw, '7', '11');
    assert.equal(context.siteId, 7);
    assert.deepEqual(context.pages, [
        { id: 11, site_id: 7, title: '<tag>現在' },
        { id: 12, site_id: 7, title: '公開済み', publication: { status: 'published' } },
        { id: 13, site_id: 7, title: '未公開ページ', publication: { status: 'never_published' } },
    ]);
    assert.deepEqual(raw, before);
});

test('P-01 rejects malformed, duplicate, wrong-site and missing-current lists', () => {
    for (const invalid of [
        null, {}, [], [pages()[1]], [...pages(), pages()[0]],
        [{ ...pages()[0], site_id: 3 }], [{ ...pages()[0], id: '011' }],
        [{ ...pages()[0], title: '' }], [{ ...pages()[0], is_home: 'true' }],
        [pages()[0], , pages()[2]],
    ]) {
        assert.throws(() => normalizeButtonLinkPageContext(invalid, 7, 11), TypeError);
    }
});

test('only an explicit same-origin read with an abort signal is issued', async () => {
    const requests = [];
    const signal = new AbortController().signal;
    const ctx = await fetchButtonLinkPageContext('7', '11', {
        signal, fetchImpl: async (...args) => { requests.push(args); return response(); },
    });
    assert.equal(ctx.pages.length, 3);
    assert.deepEqual(requests, [['/sites/7/pages', {
        method: 'GET', headers: { Accept: 'application/json' }, credentials: 'same-origin',
        cache: 'no-store', redirect: 'error', signal,
    }]]);
    for (const site of ['../7', '0', null, '1e2']) {
        await assert.rejects(fetchButtonLinkPageContext(site, 11, {
            fetchImpl: () => assert.fail('must not request'),
        }));
    }
});

test('HTTP errors, JSON errors and invalid context reject with no automatic retry', async () => {
    for (const reply of [
        { ok: false, status: 403 }, { ok: true, status: 201 },
        { ...response(), json: async () => { throw new SyntaxError(); } },
        response([{ ...pages()[0], site_id: 8 }]),
    ]) {
        let calls = 0;
        await assert.rejects(fetchButtonLinkPageContext(7, 11, {
            fetchImpl: async () => { calls++; return reply; },
        }));
        assert.equal(calls, 1);
    }
});

test('mount performs no request; legacy URL is only literal initial input', () => {
    let calls = 0;
    const f = mount({ legacy: 'javascript:alert(1)', fetchImpl: () => { calls++; } });
    const h = f.ui();
    assert.match(h.notice.textContent, /保存・履歴・公開に反映されません/);
    assert.equal(h.type.value, 'external');
    assert.equal(h.url.value, 'javascript:alert(1)');
    assert.equal(h.apply.disabled, true);
    h.confirm();
    assert.equal(h.result.textContent, '候補未確認');
    assert.equal(calls, 0);
});

test('none and validated external candidate are literal, never a link; edits clear confirmation', () => {
    const f = mount({ legacy: '' });
    const h = f.ui();
    assert.equal(h.type.value, 'none');
    h.confirm();
    assert.match(h.result.textContent, /未保存.*リンクなし/);
    h.kind('external');
    assert.equal(h.result.textContent, '候補未確認');
    h.edit(' https://example.test/a ');
    h.confirm();
    assert.match(h.result.textContent, /未保存.*https:\/\/example.test\/a$/);
    h.edit('data:text/html,hello');
    h.confirm();
    assert.equal(h.result.textContent, '候補未確認');
    assert.equal(f.host.querySelectorAll('a').length, 0);
});

test('only the valid current site list enables internal review, with literal titles and warnings', async () => {
    const h = mount().ui();
    h.kind('internal');
    h.target(12);
    h.confirm();
    assert.equal(h.result.textContent, '候補未確認');
    await h.getPages();
    assert.deepEqual(h.page.children.map(x => x.value), ['', '11', '12', '13']);
    assert.equal(h.page.children[1].textContent, '<tag>現在');
    h.target(11);
    assert.match(h.status.textContent, /公開状態を確認できません/);
    h.confirm();
    assert.match(h.result.textContent, /<tag>現在 \(ID: 11\)/);
    h.target(12);
    assert.equal(h.status.textContent, '');
    h.confirm();
    assert.match(h.result.textContent, /公開済み/);
    h.target(13);
    assert.match(h.status.textContent, /未公開/);
    h.confirm();
    assert.match(h.result.textContent, /未公開ページ/);
    h.target(999);
    h.confirm();
    assert.equal(h.result.textContent, '候補未確認');
});

test('a failed refresh removes old targets and consent; explicit retry recovers', async () => {
    let calls = 0;
    const f = mount({ fetchImpl: async () => ++calls === 2 ? { ok: false, status: 500 } : response() });
    const h = f.ui();
    h.kind('internal');
    await h.getPages();
    h.target(12);
    h.confirm();
    assert.match(h.result.textContent, /ID: 12/);
    await h.getPages();
    assert.match(h.listStatus.textContent, /取得できません/);
    assert.equal(h.apply.disabled, true);
    h.confirm();
    assert.equal(h.result.textContent, '候補未確認');
    await h.getPages();
    assert.equal(calls, 3);
    h.target(11);
    h.confirm();
    assert.match(h.result.textContent, /ID: 11/);
});

test('missing or mismatched canvas identity blocks requests but not independent external review', async () => {
    let calls = 0;
    const f = mount({ fetchImpl: () => { calls++; } });
    const h = f.ui();
    f.doc.getElementById('canvas').dataset.pageId = '14';
    await h.getPages();
    assert.equal(calls, 0);
    h.kind('external');
    h.edit('https://example.test');
    h.confirm();
    assert.match(h.result.textContent, /未保存.*example.test/);
});

test('changed page identity invalidates the previously obtained internal candidate', async () => {
    const f = mount();
    const h = f.ui();
    h.kind('internal');
    await h.getPages();
    h.target(12);
    f.doc.getElementById('canvas').dataset.pageId = '13';
    h.confirm();
    assert.equal(h.result.textContent, '候補未確認');
    assert.equal(h.apply.disabled, true);
});

test('page identity changing during a request prevents its response from authorizing targets', async () => {
    let finish;
    const f = mount({ fetchImpl: () => new Promise(resolve => { finish = resolve; }) });
    const h = f.ui();
    h.kind('internal');
    h.load.fire('click');
    f.doc.getElementById('canvas').dataset.pageId = '12';
    finish(response());
    await tick();
    assert.equal(h.page.children.length, 1);
    assert.match(h.listStatus.textContent, /ページ情報が変わりました/);
    h.target(12);
    h.confirm();
    assert.equal(h.result.textContent, '候補未確認');
});

test('duplicate in-flight action is ignored; reset aborts, invalidates old view and ignores late replies', async () => {
    let finish, requestSignal, calls = 0;
    const f = mount({ fetchImpl: async (url, opts) => {
        calls++;
        requestSignal = opts.signal;
        return new Promise(resolve => { finish = resolve; });
    } });
    const h = f.ui();
    h.load.fire('click');
    h.load.fire('click');
    assert.equal(calls, 1);
    f.legacy('https://changed.test');
    f.binding.reset();
    const h2 = f.ui();
    assert.equal(requestSignal.aborted, true);
    finish(response());
    await tick();
    assert.equal(h2.url.value, 'https://changed.test');
    assert.equal(h2.page.children.length, 1);
    h.confirm();
    h.load.fire('click');
    assert.equal(calls, 1);
    assert.equal(h2.result.textContent, '候補未確認');
});

test('stale selection and disposal reject late callbacks and requests', async () => {
    let resolve, calls = 0;
    const f = mount({ fetchImpl: async () => {
        calls++;
        return new Promise(r => { resolve = r; });
    } });
    const h = f.ui();
    h.load.fire('click');
    f.select(false);
    resolve(response());
    await tick();
    h.confirm();
    h.load.fire('click');
    assert.equal(h.page.children.length, 1);
    assert.equal(h.result.textContent, '候補未確認');
    assert.equal(calls, 1);
    f.binding.dispose();
    f.select(true);
    h.confirm();
    h.load.fire('click');
    assert.equal(f.host.children.length, 0);
    assert.equal(calls, 1);
});

function addBlock(doc, key, url) {
    const block = doc.createElement('div');
    block.className = 'block';
    block.dataset = { type: 'button', clientKey: key, url, buttonSizeMode: 'auto',
        buttonColor: '#5B9DFF', buttonTextColor: '#ffffff', buttonRadius: '12',
        buttonBorderWidth: '0', buttonBorderColor: '#000000', buttonBorderStyle: 'solid' };
    const button = doc.createElement('a');
    button.className = 'editor-button';
    button.childNodes = [{ nodeType: 3, nodeValue: key }];
    block.append(button);
    doc.getElementById('canvas').append(block);
    return block;
}

test('actual PropertyManager mounts only for selected button; candidate leaves serializer and history unchanged', async () => {
    const doc = makeDocument();
    const a = addBlock(doc, 'a', 'https://old.test/');
    const b = addBlock(doc, 'b', '');
    const previousDoc = globalThis.document;
    const previousNode = globalThis.Node;
    const previousFetch = globalThis.fetch;
    const history = { isRestoring: false, saves: 0, save() { this.saves++; } };
    let dirty = 0;
    try {
        globalThis.document = doc;
        globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
        globalThis.fetch = async () => response();
        const manager = new PropertyManager(history, { markDirty: () => dirty++ });
        const serializer = new BlockSerializer();
        const baseline = serializer.serialize();
        a.selected = true;
        manager.show(a);
        const host = doc.getElementById('button-link-review');
        const h = view(host);
        assert.equal(h.url.value, 'https://old.test/');
        h.edit('https://candidate.test/');
        h.confirm();
        h.kind('internal');
        await h.getPages();
        h.target(13);
        h.confirm();
        assert.match(h.result.textContent, /ID: 13/);
        assert.deepEqual(serializer.serialize(), baseline);
        assert.equal(history.saves, 0);
        assert.equal(dirty, 0);
        a.selected = false;
        b.selected = true;
        manager.show(b);
        h.confirm();
        const next = view(doc.getElementById('button-link-review'));
        assert.equal(next.type.value, 'none');
        assert.equal(next.result.textContent, '候補未確認');
        assert.equal(host.children.length, 0);
        assert.deepEqual(serializer.serialize(), baseline);

        // Existing legacy external URL editor remains the owner of that data.
        const legacy = doc.getElementById('button-url');
        legacy.value = 'https://legacy-change.test/';
        legacy.fire('change');
        assert.equal(serializer.serialize()[1].data.url, 'https://legacy-change.test/');
        assert.equal(serializer.serialize()[0].data.url, 'https://old.test/');
        assert.equal(history.saves, 1);
        assert.equal(dirty, 1);
        const reset = view(doc.getElementById('button-link-review'));
        assert.equal(reset.url.value, 'https://legacy-change.test/');
        assert.equal(reset.result.textContent, '候補未確認');
        assert.equal(b.querySelector('.editor-button').fire('click').defaultPrevented, true);
        history.isRestoring = true;
        reset.edit('https://stale.test');
        reset.confirm();
        assert.equal(reset.result.textContent, '候補未確認');
        assert.equal(history.saves, 1);
        assert.equal(dirty, 1);
    } finally {
        globalThis.document = previousDoc;
        globalThis.Node = previousNode;
        globalThis.fetch = previousFetch;
    }
});
