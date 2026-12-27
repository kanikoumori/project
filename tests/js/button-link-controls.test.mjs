import test from 'node:test';
import assert from 'node:assert/strict';
import { createButtonLinkControls } from '../../resources/js/editor/services/ButtonLinkControls.js';

class Element {
    constructor(tagName) {
        this.tagName = tagName;
        this.children = [];
        this.listeners = {};
        this.attributes = {};
        this.value = '';
        this.textContent = '';
        this.hidden = false;
        this.disabled = false;
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this.attributes[key] = value; }
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
    dispatch(type) {
        for (const listener of this.listeners[type] || []) listener({ type, target: this });
    }
    set innerHTML(_) { throw new Error('Unsafe HTML write'); }
}
const document = { createElement: tag => new Element(tag) };
const context = () => ({
    siteId: 7,
    pages: [
        { id: '11', site_id: 7, title: '<img src=x onerror=alert(1)>', publication: { status: 'published' } },
        { id: 12, site_id: '7', title: '未公開', publication: { status: 'never_published' } },
        { id: 13, site_id: 7, title: '公開停止', publication: { status: 'unpublished' } },
        { id: 14, site_id: 7, title: '不明', status: 'published' },
    ],
});
function setup(options = {}) {
    const calls = [];
    const binding = createButtonLinkControls({
        document, context: context(), onApply: (...args) => calls.push(args), ...options,
    });
    const [, typeLabel, urlLabel, pageLabel, status, apply] = binding.root.children;
    const [type] = typeLabel.children;
    const [url] = urlLabel.children;
    const [page] = pageLabel.children;
    return {
        ...binding, typeLabel, urlLabel, pageLabel, status, apply, type, url, page, calls,
        selectType(value) { type.value = value; type.dispatch('change'); },
        editUrl(value) { url.value = value; url.dispatch('input'); },
        selectPage(value) { page.value = String(value); page.dispatch('change'); },
        click() { apply.dispatch('click'); },
    };
}

test('default is none with accessible labels and no initialization callback', () => {
    const f = setup();
    assert.equal(f.root.tagName, 'fieldset');
    assert.equal(f.type.value, 'none');
    assert.equal(f.typeLabel.tagName, 'label');
    assert.equal(f.urlLabel.hidden, true);
    assert.equal(f.pageLabel.hidden, true);
    assert.equal(f.url.disabled, true);
    assert.equal(f.page.disabled, true);
    assert.equal(f.apply.type, 'button');
    assert.equal(f.status.attributes['aria-live'], 'polite');
    assert.deepEqual(f.calls, []);
    f.click();
    assert.deepEqual(f.calls, [[{ type: 'none' }, null]]);
});

test('external input becomes visible and applies only a validated trimmed URL', () => {
    const f = setup();
    f.selectType('external');
    assert.equal(f.urlLabel.hidden, false);
    assert.equal(f.pageLabel.hidden, true);
    assert.equal(f.apply.disabled, true);
    f.editUrl('  https://example.test/a?x=1  ');
    assert.equal(f.apply.disabled, false);
    assert.deepEqual(f.calls, []);
    f.click();
    assert.deepEqual(f.calls, [[{ type: 'external', url: 'https://example.test/a?x=1' }, null]]);
});

test('invalid URL is rejected even on a synthetic direct click', () => {
    const f = setup();
    f.selectType('external');
    for (const value of ['javascript:alert(1)', 'data:image/png;base64,AA', '//example.test', 'https://u:p@example.test']) {
        f.editUrl(value);
        assert.equal(f.apply.disabled, true);
        assert.match(f.status.textContent, /URL/);
        f.click();
    }
    assert.deepEqual(f.calls, []);
    f.editUrl('https://example.test');
    f.url.value = 'javascript:alert(1)';
    f.click();
    assert.deepEqual(f.calls, []);
});

test('same-site internal options use literal titles and numeric IDs', () => {
    const f = setup();
    f.selectType('internal');
    assert.equal(f.pageLabel.hidden, false);
    assert.equal(f.urlLabel.hidden, true);
    assert.equal(f.page.children[1].textContent, '<img src=x onerror=alert(1)>');
    assert.deepEqual(f.page.children.map(el => el.value), ['', '11', '12', '13', '14']);
    assert.equal(f.apply.disabled, true);
    f.selectPage(11);
    assert.equal(f.status.textContent, '');
    assert.deepEqual(f.calls, []);
    f.click();
    assert.deepEqual(f.calls, [[{ type: 'internal', page_id: 11 }, null]]);
});

test('unpublished, stopped and unknown are distinct from published and do not block', () => {
    const f = setup();
    f.selectType('internal');
    for (const [id, warning, message] of [
        [12, 'UNPUBLISHED_TARGET', /未公開/],
        [13, 'UNPUBLISHED_TARGET', /未公開/],
        [14, 'PUBLICATION_STATUS_UNKNOWN', /確認できません/],
    ]) {
        f.selectPage(id);
        assert.equal(f.apply.disabled, false);
        assert.match(f.status.textContent, message);
        f.click();
        assert.deepEqual(f.calls.at(-1), [{ type: 'internal', page_id: id }, warning]);
    }
});

test('no list, duplicate or foreign-site list exposes no selectable link targets', () => {
    for (const data of [
        null, { siteId: 7, pages: [] },
        { siteId: 7, pages: [{ id: 11, site_id: 8, title: 'foreign' }] },
        { siteId: 7, pages: [{ id: 11, site_id: 7 }, { id: '11', site_id: 7 }] },
        { siteId: 7, pages: [{ id: 11, site_id: 7 }, { id: 12, site_id: 8 }] },
    ]) {
        const f = setup({ context: data });
        f.selectType('internal');
        assert.equal(f.page.children.length, 1);
        assert.equal(f.apply.disabled, true);
        f.selectPage(11);
        f.click();
        assert.deepEqual(f.calls, []);
        f.selectType('external');
        f.editUrl('https://example.test');
        f.click();
        assert.equal(f.calls.length, 1);
    }
});

test('removed existing target is preserved as unavailable until changed or restored', () => {
    const initialLink = { type: 'internal', page_id: 11 };
    const f = setup({ initialLink });
    assert.equal(f.page.value, '11');
    f.setPageContext({ siteId: 7, pages: context().pages.slice(1) });
    assert.equal(f.page.value, '11');
    assert.equal(f.page.children.at(-1).disabled, true);
    assert.equal(f.apply.disabled, true);
    f.click();
    assert.deepEqual(f.calls, []);
    f.setPageContext(context());
    assert.equal(f.apply.disabled, false);
    assert.deepEqual(f.calls, []);
    f.click();
    assert.deepEqual(f.calls, [[initialLink, null]]);
});

test('refresh publication information updates warnings without applying a link', () => {
    const f = setup({ initialLink: { type: 'internal', page_id: 11 } });
    const next = context();
    next.pages[0].publication.status = 'unpublished';
    f.setPageContext(next);
    assert.match(f.status.textContent, /未公開/);
    assert.deepEqual(f.calls, []);
    f.click();
    assert.equal(f.calls[0][1], 'UNPUBLISHED_TARGET');
});

test('switching kinds retains draft inputs but applies only selected fields', () => {
    const f = setup({ initialLink: { type: 'external', url: 'https://example.test' } });
    f.selectType('internal');
    f.selectPage(12);
    f.selectType('none');
    f.click();
    f.selectType('external');
    assert.equal(f.url.value, 'https://example.test');
    f.click();
    f.selectType('internal');
    assert.equal(f.page.value, '12');
    f.click();
    assert.deepEqual(f.calls, [
        [{ type: 'none' }, null],
        [{ type: 'external', url: 'https://example.test' }, null],
        [{ type: 'internal', page_id: 12 }, 'UNPUBLISHED_TARGET'],
    ]);
});

test('malformed initial shapes are not silently converted; old invalid URL is editable', () => {
    for (const initialLink of [
        null, { type: 'unknown' }, { type: 'none', url: 'x' },
        { type: 'internal', page_id: null }, { type: 'internal', page_id: '11' },
        { type: 'external', url: null },
    ]) assert.throws(() => setup({ initialLink }), /Unsupported initial link/);
    const f = setup({ initialLink: { type: 'external', url: 'bad' } });
    assert.equal(f.url.value, 'bad');
    assert.equal(f.apply.disabled, true);
    f.editUrl('https://example.test');
    f.click();
    assert.equal(f.calls.length, 1);
});

test('contexts and initial data stay unchanged and instances remain independent', () => {
    const initialLink = Object.freeze({ type: 'internal', page_id: 11 });
    const data = context();
    const before = JSON.stringify(data);
    const a = setup({ initialLink, context: data });
    const b = setup({ initialLink, context: data });
    a.selectPage(12);
    a.click();
    assert.equal(b.page.value, '11');
    assert.deepEqual(b.calls, []);
    assert.equal(JSON.stringify(data), before);
    assert.equal(initialLink.page_id, 11);
    assert.notEqual(a.calls[0][0], initialLink);
});

test('host callback failure is reported without a saved claim', () => {
    const f = setup({ onApply: () => { throw new Error('host failed'); } });
    f.click();
    assert.match(f.status.textContent, /反映できません/);
});
