import test from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizePageMenuPages, fetchPageMenuPages, initializePageMenu,
} from '../../resources/js/editor/page-menu.js';

const fixtures = () => [
    { id: 2, site_id: 7, title: 'ホーム', is_home: true,
        publication: { status: 'published', has_unpublished_changes: true } },
    { id: 3, site_id: 7, title: '<img src=x onerror=alert(1)>', is_home: false,
        publication: { status: 'never_published' } },
    { id: 4, site_id: 7, title: '旧ページ', is_home: false, status: 'published' },
    { id: 5, site_id: 7, title: '停止済み', is_home: false,
        publication: { status: 'unpublished' } },
];

test('preserves API order, literal title, top/current markers and explicit publication status', () => {
    const data = fixtures();
    const snapshot = structuredClone(data);
    const pages = normalizePageMenuPages(data, '7', 3);
    assert.deepEqual(pages.map(p => p.id), ['2', '3', '4', '5']);
    assert.deepEqual(pages.map(p => p.isHome), [true, false, false, false]);
    assert.deepEqual(pages.map(p => p.isCurrent), [false, true, false, false]);
    assert.equal(pages[1].title, data[1].title);
    assert.deepEqual(pages.map(p => p.publicationLabel),
        ['公開中・変更あり', '未公開', '公開状態不明', '公開停止中']);
    assert.deepEqual(data, snapshot);
});

test('rejects foreign sites, duplicate IDs, missing current page and malformed payloads', () => {
    for (const data of [
        null, { data: fixtures() }, [],
        [...fixtures(), { ...fixtures()[1], id: '3' }],
        fixtures().filter(p => p.id !== 3),
        fixtures().map(p => ({ ...p, site_id: 8 })),
        fixtures().map(p => ({ ...p, is_home: 1 })),
        fixtures().map(p => ({ ...p, title: ' ' })),
    ]) assert.throws(() => normalizePageMenuPages(data, 7, 3));
    for (const invalid of ['../7', '7/8', '07', '-7', 0, 1.2, Number.MAX_SAFE_INTEGER + 1]) {
        assert.throws(() => normalizePageMenuPages(fixtures(), invalid, 3));
    }
});

test('uses only same-origin GET with JSON accept header and abort signal', async () => {
    const calls = [];
    const signal = new AbortController().signal;
    const pages = await fetchPageMenuPages(7, 3, { signal, fetchImpl: async (...args) => {
        calls.push(args);
        return { ok: true, status: 200, json: async () => fixtures() };
    } });
    assert.deepEqual(calls, [['/sites/7/pages', {
        method: 'GET', headers: { Accept: 'application/json' },
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    }]]);
    assert.equal(pages[1].isCurrent, true);
});

test('HTTP errors, bad JSON and malformed data fail closed without another request', async () => {
    for (const response of [
        { ok: false, status: 403, json: async () => fixtures() },
        { ok: true, status: 204, json: async () => fixtures() },
        { ok: true, status: 200, json: async () => { throw new Error('HTML response'); } },
        { ok: true, status: 200, json: async () => [{ id: 3 }] },
    ]) {
        let calls = 0;
        await assert.rejects(fetchPageMenuPages(7, 3, {
            fetchImpl: async () => { calls++; return response; },
        }));
        assert.equal(calls, 1);
    }
    let calls = 0;
    await assert.rejects(fetchPageMenuPages('7/8', 3, {
        fetchImpl: async () => { calls++; },
    }));
    assert.equal(calls, 0);
});

class Element {
    constructor(tag = '') {
        this.tag = tag;
        this.dataset = {};
        this.children = [];
        this.attributes = new Map();
        this.listeners = new Map();
        this.textContent = '';
        this.hidden = false;
    }
    append(node) { this.children.push(node); }
    replaceChildren(...nodes) {
        this.children = nodes.flatMap(node => node.tag === '#fragment' ? node.children : [node]);
    }
    setAttribute(name, value) { this.attributes.set(name, value); }
    addEventListener(name, listener) {
        const listeners = this.listeners.get(name) ?? [];
        listeners.push(listener);
        this.listeners.set(name, listeners);
    }
    emit(name) { for (const listener of this.listeners.get(name) ?? []) listener(); }
    set innerHTML(_) { assert.fail('Page title must not be rendered as HTML'); }
}
function createMenu() {
    const root = new Element('details');
    const list = new Element('ul'), status = new Element('p');
    const retry = new Element('button'), currentTitle = new Element('span');
    root.dataset = { siteId: '7', currentPageId: '3' };
    root.open = false;
    const controls = new Map([
        ['[data-page-menu-list]', list], ['[data-page-menu-status]', status],
        ['[data-page-menu-retry]', retry], ['[data-page-menu-current-title]', currentTitle],
    ]);
    root.querySelector = selector => controls.get(selector);
    root.ownerDocument = {
        createElement: tag => new Element(tag),
        createDocumentFragment: () => new Element('#fragment'),
    };
    return { root, list, status, retry, currentTitle };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
function open(root) { root.open = true; root.emit('toggle'); }
function close(root) { root.open = false; root.emit('toggle'); }

test('initializes once, loads on open, renders read-only text and current marker', async () => {
    const { root, list, status, currentTitle } = createMenu();
    let calls = 0;
    const fetchPages = async () => {
        calls++;
        return normalizePageMenuPages(fixtures(), 7, 3);
    };
    assert.equal(initializePageMenu(root, { fetchPages }), true);
    assert.equal(initializePageMenu(root, { fetchPages }), false);
    assert.equal(calls, 0);
    open(root);
    assert.equal(list.attributes.get('aria-busy'), 'true');
    await tick();
    assert.equal(calls, 1);
    assert.equal(list.hidden, false);
    assert.equal(list.children.length, 4);
    const current = list.children[1];
    assert.equal(current.attributes.get('aria-current'), 'page');
    assert.equal(current.children[0].textContent, fixtures()[1].title);
    assert.equal(current.children[1].textContent, '編集中 / 未公開');
    assert.equal(list.children[0].children[1].textContent, 'トップ / 公開中・変更あり');
    assert.ok(list.children.every(item => item.tag === 'li' && item.children.every(c => c.tag === 'span')));
    assert.equal(currentTitle.textContent, fixtures()[1].title);
    assert.equal(status.textContent, '4ページ');
    assert.equal(list.attributes.get('aria-busy'), 'false');
});

test('failed fetch clears old list, exposes retry, then recovers', async () => {
    const { root, list, retry } = createMenu();
    let calls = 0;
    initializePageMenu(root, { fetchPages: async () => {
        if (++calls === 2) throw new Error('network error');
        return normalizePageMenuPages(fixtures(), 7, 3);
    } });
    open(root);
    await tick();
    close(root);
    open(root);
    await tick();
    assert.equal(list.hidden, true);
    assert.equal(list.children.length, 0);
    assert.equal(retry.hidden, false);
    retry.emit('click');
    await tick();
    assert.equal(retry.hidden, true);
    assert.equal(list.children.length, 4);
    assert.equal(list.hidden, false);
});

test('closing aborts the request; stale results cannot replace the reopened list', async () => {
    const { root, list, currentTitle } = createMenu();
    const pending = [];
    initializePageMenu(root, { fetchPages: (_site, _current, { signal }) =>
        new Promise(resolve => pending.push({ resolve, signal })) });
    open(root);
    close(root);
    assert.equal(pending[0].signal.aborted, true);
    open(root);
    const fresh = normalizePageMenuPages(fixtures(), 7, 3);
    fresh[1].title = '新しいタイトル';
    pending[1].resolve(fresh);
    await tick();
    pending[0].resolve(normalizePageMenuPages(fixtures(), 7, 3));
    await tick();
    assert.equal(currentTitle.textContent, '新しいタイトル');
    assert.equal(list.children[1].children[0].textContent, '新しいタイトル');
    assert.equal(list.attributes.get('aria-busy'), 'false');
});

test('missing fields and invalid root identifiers cause no requests', () => {
    const { root } = createMenu();
    const fetchPages = () => assert.fail('Unexpected request');
    assert.equal(initializePageMenu(null, { fetchPages }), false);
    root.dataset.siteId = '../7';
    assert.equal(initializePageMenu(root, { fetchPages }), false);
    open(root);
    root.querySelector = () => null;
    assert.equal(initializePageMenu(root, { fetchPages }), false);
});
