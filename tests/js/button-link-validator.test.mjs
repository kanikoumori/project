import test from 'node:test';
import assert from 'node:assert/strict';
import {
    validateButtonLink, validateExternalButtonUrl,
} from '../../resources/js/editor/services/ButtonLinkValidator.js';

const sameSite = () => ({
    siteId: 42,
    pages: [
        { id: 101, site_id: 42, title: '公開済み',
            publication: { status: 'published', public_url: '/s/42/old-slug',
                has_unpublished_changes: true } },
        { id: 102, site_id: 42, title: '初回未公開',
            publication: { status: 'never_published' } },
        { id: 103, site_id: 42, title: '公開停止',
            publication: { status: 'unpublished' } },
        { id: 104, site_id: 42, title: '旧API', status: 'published', slug: 'legacy' },
    ],
});
const internal = page_id => ({ type: 'internal', page_id });
const external = url => ({ type: 'external', url });
const expectRejected = (candidate, context, error) =>
    assert.deepEqual(validateButtonLink(candidate, context),
        { ok: false, link: null, warning: null, error });

test('none has no target and needs no page list', () => {
    assert.deepEqual(validateButtonLink({ type: 'none' }),
        { ok: true, link: { type: 'none' }, warning: null, error: null });
});

test('only documented link kinds and exact fields are accepted', () => {
    for (const value of [null, false, [], 'https://example.com', {}, { url: 'https://example.com' }]) {
        expectRejected(value, undefined, 'INVALID_LINK');
    }
    expectRejected({ type: 'email' }, undefined, 'INVALID_LINK_TYPE');
    expectRejected({ type: 'none', url: 'https://example.com' }, undefined, 'INVALID_LINK');
    expectRejected({ type: 'external', url: 'https://example.com', page_id: 101 }, undefined, 'INVALID_LINK');
    expectRejected({ type: 'internal', page_id: 101, url: '/s/42/old-slug' }, sameSite(), 'INVALID_LINK');
    expectRejected({ type: 'internal', page_id: 101, public_url: '/s/42/old-slug' }, sameSite(), 'INVALID_LINK');
    expectRejected(Object.create({ type: 'none' }), undefined, 'INVALID_LINK');
});

test('absolute HTTP(S) link preserves the trimmed user URL without rewriting', () => {
    for (const url of [
        'http://example.com',
        'https://example.com/a%20b?q=1#section',
        'HTTPS://Example.COM:443/日本語',
        'https://例え.test/path',
        'http://[::1]:8080/',
        'https://example.com/path?email=a@example.com',
    ]) {
        assert.equal(validateExternalButtonUrl(url), url);
        assert.deepEqual(validateButtonLink(external('  ' + url + '  ')),
            { ok: true, link: external(url), warning: null, error: null });
    }
});

test('rejects non-HTTP(S) schemes, image data and relative or protocol-relative URLs', () => {
    for (const url of [
        'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,test',
        'data:image/png;base64,AAAA', 'vbscript:msgbox(1)', 'file:///tmp/a',
        'blob:https://example.com/id', 'mailto:a@example.com', 'ftp://example.com',
        '/about', '../about', '#top', '//example.com', 'example.com',
    ]) {
        assert.equal(validateExternalButtonUrl(url), null, url);
        expectRejected(external(url), undefined, 'INVALID_EXTERNAL_URL');
    }
});

test('rejects controls, whitespace within URLs, backslashes, and malformed authorities', () => {
    for (const url of [
        '', '   ', null, 123, {}, 'https://', 'https:///example.com',
        'https:example.com', 'https://?example.com', 'https://#example.com',
        'https://exa mple.com', 'https://example.com/a b',
        'https://example.com\\path', 'https://exa\tmple.com',
        ' https://example.com\n', 'https://example.com\u0000',
        'https://example.com:99999', 'https://[::1', 'https://%zz',
    ]) assert.equal(validateExternalButtonUrl(url), null, String(url));
});

test('rejects userinfo and credential-like authority confusion', () => {
    for (const url of [
        'https://user:password@example.com', 'https://trusted.example@other.example/',
        'https://@example.com', 'https://:@example.com',
    ]) assert.equal(validateExternalButtonUrl(url), null, url);
});

test('internal published target stores only the same-site numeric page ID', () => {
    const ctx = sameSite();
    assert.deepEqual(validateButtonLink(internal(101), ctx),
        { ok: true, link: internal(101), warning: null, error: null });
    // A changed public URL/slug is not reflected into the stored link.
    ctx.pages[0].publication.public_url = '/s/42/new-slug';
    assert.deepEqual(validateButtonLink(internal(101), ctx).link, internal(101));
});

test('never-published and stopped targets are selectable with a warning', () => {
    for (const id of [102, 103]) {
        assert.deepEqual(validateButtonLink(internal(id), sameSite()),
            { ok: true, link: internal(id), warning: 'UNPUBLISHED_TARGET', error: null });
    }
});

test('missing or unrecognized formal publication is unknown, not unpublished or published', () => {
    for (const publication of [undefined, null, {}, { status: 'draft' },
        { status: 'PUBLISHED' }, { public_url: '/s/42/published' }]) {
        const ctx = sameSite();
        ctx.pages[3].publication = publication;
        assert.deepEqual(validateButtonLink(internal(104), ctx),
            { ok: true, link: internal(104), warning: 'PUBLICATION_STATUS_UNKNOWN', error: null });
    }
});

test('invalid or string candidate page IDs cannot become JSON internal links', () => {
    for (const id of [undefined, null, 0, -1, 1.2, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1,
        '101', '001', '1e2', true, {}]) {
        expectRejected(internal(id), sameSite(), 'INVALID_PAGE_ID');
    }
});

test('accepts canonical numeric string IDs from page-list context only', () => {
    const ctx = { siteId: '42', pages: [{ id: '101', site_id: '42',
        publication: { status: 'published' } }] };
    assert.deepEqual(validateButtonLink(internal(101), ctx).link, internal(101));
});

test('missing page-list context fails closed but none/external remain usable', () => {
    for (const ctx of [undefined, null, {}, { siteId: 42 }, { siteId: '042', pages: [] },
        { siteId: true, pages: [] }, { siteId: 42, pages: { data: [] } }]) {
        expectRejected(internal(101), ctx, 'PAGE_LIST_UNAVAILABLE');
    }
    assert.equal(validateButtonLink(external('https://example.com')).ok, true);
});

test('foreign-site target or mixed-site page list is rejected', () => {
    let ctx = sameSite();
    ctx.pages[0].site_id = 43;
    expectRejected(internal(101), ctx, 'FOREIGN_SITE_PAGE');
    expectRejected(internal(102), ctx, 'FOREIGN_SITE_PAGE');
});

test('missing or deleted target cannot be newly selected', () => {
    expectRejected(internal(105), sameSite(), 'PAGE_NOT_FOUND');
    expectRejected(internal(101), { siteId: 42, pages: [] }, 'PAGE_NOT_FOUND');
});

test('duplicate, malformed, or inherited IDs invalidate the page list', () => {
    for (const page of [null, [], { id: 101, site_id: 42 }, { id: '101', site_id: 42 },
        { id: 0, site_id: 42 }, { id: '0105', site_id: 42 },
        { id: 105 }, { id: 105, site_id: '42.0' }, { id: 105, site_id: false },
        Object.create({ id: 105, site_id: 42 })]) {
        const ctx = sameSite();
        ctx.pages.push(page);
        expectRejected(internal(101), ctx, 'INVALID_PAGE_LIST');
    }
});

test('successful and rejected validation never modify the candidate or page data', () => {
    const ctx = sameSite();
    const candidate = internal(101);
    const before = structuredClone(ctx);
    for (const page of ctx.pages) {
        if (page.publication) Object.freeze(page.publication);
        Object.freeze(page);
    }
    Object.freeze(ctx.pages);
    Object.freeze(ctx);
    Object.freeze(candidate);
    const result = validateButtonLink(candidate, ctx);
    assert.notEqual(result.link, candidate);
    result.link.page_id = 999;
    expectRejected(internal(999), ctx, 'PAGE_NOT_FOUND');
    assert.deepEqual(candidate, internal(101));
    assert.deepEqual(ctx, before);
});
