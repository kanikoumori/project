import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePagePublishContext, preparePagePublishSelection,
    classifyPagePublishResponse, confirmPagePublishWarnings } from '../../resources/js/editor/services/PagePublishValidator.js';

const context = () => ({
    siteId: 1, currentPageId: 10,
    pages: [
        { id: 10, site_id: 1, title: '  トップ\nページ  ', revision: 8,
            publicationStatus: 'published', hasUnpublishedChanges: true },
        { id: 11, site_id: 1, title: '<img src=x>', revision: 0, publicationStatus: 'never_published' },
        { id: 12, site_id: 1, title: '公開停止', revision: 4, publicationStatus: 'unpublished' },
        { id: 13, site_id: 1, title: '旧状態のみ', revision: 3, status: 'published' },
    ],
});
const select = (selected = [10, 12], ctx = context()) => preparePagePublishSelection(ctx, selected);
const candidate = () => select().candidate;
const warning = () => ({ code: 'UNPUBLISHED_INTERNAL_LINK', block_id: 7,
    target_page_id: 11, target_page_title: '<img src=x>' });
const confirmation = () => ({ status: 409, body: {
    success: false, code: 'PUBLISH_CONFIRMATION_REQUIRED', warnings: [warning()],
} });
const success = (c = candidate()) => ({ status: 200, body: {
    success: true, published_count: c.request.pages.length, warnings: [],
    pages: c.request.pages.map(p => ({ page_id: p.page_id, status: 'published',
        source_revision: p.revision, public_url: `/s/${c.siteId}/page-${p.page_id}` })),
} });
function rejected(result, error) {
    assert.equal(result.ok, false);
    assert.equal(result.error, error);
    assert.equal(result.candidate, null);
}
function failure(result, error) {
    assert.equal(result.outcome, 'failed');
    assert.equal(result.error, error);
    assert.deepEqual(result.pages, []);
    assert.deepEqual(result.warnings, []);
}

test('UI context preserves literal title, revision zero, explicit status and unknown fallback', () => {
    const result = normalizePagePublishContext(context());
    assert.equal(result.currentPageId, 10);
    assert.equal(result.pages[0].title, '  トップ\nページ  ');
    assert.equal(result.pages[0].hasUnpublishedChanges, true);
    assert.equal(result.pages[1].revision, 0);
    assert.equal(result.pages[1].publicationStatus, 'never_published');
    assert.equal(result.pages[2].publicationStatus, 'unpublished');
    assert.equal(result.pages[3].publicationStatus, 'unknown');
    assert.equal(result.pages[3].hasUnpublishedChanges, null);
});
test('single and multiple target candidates use canonical page order and initially false consent', () => {
    assert.deepEqual(select([11]).candidate, { siteId: 1,
        request: { pages: [{ page_id: 11, revision: 0 }], allow_broken_links: false } });
    assert.deepEqual(select([12, 10, 11]).candidate, { siteId: 1,
        request: { pages: [{ page_id: 10, revision: 8 }, { page_id: 11, revision: 0 },
            { page_id: 12, revision: 4 }], allow_broken_links: false } });
    assert.equal(select([13]).ok, true); // unknown UI status is not inferred
});
test('empty, missing, duplicate or non-numeric target IDs never build a candidate', () => {
    rejected(select([]), 'NO_TARGETS');
    rejected(select([999]), 'INVALID_TARGET');
    for (const value of [[10, 10], ['10'], [0], [Number.MAX_SAFE_INTEGER + 1], Array(1), null]) {
        rejected(select(value), 'INVALID_SELECTION');
    }
});
test('foreign, duplicate, missing current page or invalid revision fails the entire context', () => {
    for (const mutate of [
        c => { c.pages[1].site_id = 2; },
        c => { c.pages[1].id = c.pages[0].id; },
        c => { c.currentPageId = 999; },
        c => { c.siteId = '1'; },
        c => { delete c.pages[1].revision; },
        c => { c.pages[1].revision = '0'; },
        c => { c.pages[1].revision = -1; },
        c => { c.pages[1].revision = Infinity; },
        c => { c.pages[1] = Object.create(c.pages[1]); },
        c => { c.pages[1].title = null; },
        c => { c.pages = []; },
    ]) {
        const ctx = context();
        mutate(ctx);
        rejected(select([10], ctx), 'INVALID_CONTEXT');
    }
});
test('unrecognized publication state and missing change flag are never guessed', () => {
    const ctx = context();
    ctx.pages[0].publicationStatus = 'draft';
    ctx.pages[1].publicationStatus = 'published';
    ctx.pages[1].hasUnpublishedChanges = 'false';
    const result = normalizePagePublishContext(ctx);
    assert.equal(result.pages[0].publicationStatus, 'unknown');
    assert.equal(result.pages[0].hasUnpublishedChanges, null);
    assert.equal(result.pages[1].publicationStatus, 'published');
    assert.equal(result.pages[1].hasUnpublishedChanges, null);
});
test('only a documented 409 warning classifies as confirmation, without claiming success', () => {
    assert.deepEqual(classifyPagePublishResponse(candidate(), confirmation()), {
        outcome: 'confirmation_required', error: null, warnings: [warning()], pages: [],
    });
});
test('non-warning errors, unknown warning codes and malformed warnings cannot be overridden', () => {
    for (const response of [
        { status: 409, body: { success: false, code: 'REVISION_CONFLICT' } },
        { status: 422, body: { success: false, code: 'VALIDATION_ERROR' } },
        { status: 403, body: { success: false } },
    ]) {
        const result = classifyPagePublishResponse(candidate(), response);
        failure(result, response.status === 409 ? 'CONFLICT' : 'PUBLISH_FAILED');
        rejected(confirmPagePublishWarnings(context(), [10, 12], candidate(), response, true),
            'INVALID_CONFIRMATION');
    }
    for (const warnings of [[], null, [null], [{ ...warning(), code: 'UNRECOGNIZED' }],
        [{ ...warning(), block_id: '7' }], [{ ...warning(), target_page_id: 10 }],
        [{ ...warning(), target_page_title: null }]]) {
        const r = confirmation();
        r.body.warnings = warnings;
        failure(classifyPagePublishResponse(candidate(), r), 'INVALID_CONFIRMATION');
    }
});
test('explicit warning consent with identical targets/revisions yields a retry candidate only', () => {
    const old = candidate();
    rejected(confirmPagePublishWarnings(context(), [10, 12], old, confirmation(), false),
        'CONFIRMATION_REQUIRED');
    rejected(confirmPagePublishWarnings(context(), [10, 12], old, confirmation(), 'true'),
        'CONFIRMATION_REQUIRED');
    const next = confirmPagePublishWarnings(context(), [12, 10], old, confirmation(), true);
    assert.equal(next.ok, true);
    assert.equal(next.candidate.request.allow_broken_links, true);
    assert.deepEqual(next.candidate.request.pages, old.request.pages);
    assert.equal(old.request.allow_broken_links, false);
});
test('changed revision, selected IDs or site invalidates prior warning consent', () => {
    const ctx = context();
    ctx.pages[0].revision = 9;
    rejected(confirmPagePublishWarnings(ctx, [10, 12], candidate(), confirmation(), true), 'SELECTION_CHANGED');
    rejected(confirmPagePublishWarnings(context(), [10], candidate(), confirmation(), true), 'SELECTION_CHANGED');
    const other = context();
    other.siteId = 2;
    other.pages.forEach(page => { page.site_id = 2; });
    rejected(confirmPagePublishWarnings(other, [10, 12], candidate(), confirmation(), true), 'SELECTION_CHANGED');
});
test('repeated warning after consent cannot authorize another retry automatically', () => {
    const next = confirmPagePublishWarnings(context(), [10, 12], candidate(), confirmation(), true).candidate;
    failure(classifyPagePublishResponse(next, confirmation()), 'INVALID_CONFIRMATION');
    rejected(confirmPagePublishWarnings(context(), [10, 12], next, confirmation(), true), 'INVALID_CONFIRMATION');
});
test('complete success response with exact targets/revisions classifies without returning URLs', () => {
    const c = candidate();
    assert.deepEqual(classifyPagePublishResponse(c, success(c)), {
        outcome: 'published', error: null, warnings: [],
        pages: [{ page_id: 10, source_revision: 8 }, { page_id: 12, source_revision: 4 }],
    });
    const r = success(c);
    r.body.pages.reverse();
    assert.equal(classifyPagePublishResponse(c, r).outcome, 'published');
});
test('partial, duplicated, foreign or stale result never claims successful publication', () => {
    for (const mutate of [
        r => { r.body.published_count = 1; r.body.pages.pop(); },
        r => { r.body.pages.pop(); },
        r => { r.body.pages[1].page_id = r.body.pages[0].page_id; },
        r => { r.body.pages[1].page_id = 999; },
        r => { r.body.pages[0].source_revision += 1; },
        r => { r.body.pages[0].status = 'unpublished'; },
        r => { r.body.pages[0].public_url = '/s/2/other'; },
        r => { r.body.pages[0].public_url = 'https://example.invalid/'; },
        r => { r.body.pages[0].public_url = '/s/1/'; },
        r => { r.body.success = false; },
        r => { r.body.published_count = '2'; },
        r => { delete r.body.warnings; },
    ]) {
        const r = success();
        mutate(r);
        failure(classifyPagePublishResponse(candidate(), r), 'INVALID_RESPONSE');
    }
});
test('success with warnings requires explicit prior warning confirmation', () => {
    const first = candidate();
    const r = success(first);
    r.body.warnings = [warning()];
    failure(classifyPagePublishResponse(first, r), 'INVALID_RESPONSE');
    const next = confirmPagePublishWarnings(context(), [10, 12], first, confirmation(), true).candidate;
    assert.equal(classifyPagePublishResponse(next, r).outcome, 'published');
});
test('malformed HTTP wrapper and candidate fail closed', () => {
    for (const response of [null, {}, { status: '200', body: {} }, { status: 200, body: null }]) {
        failure(classifyPagePublishResponse(candidate(), response), 'INVALID_RESPONSE');
    }
    failure(classifyPagePublishResponse(null, success()), 'INVALID_RESPONSE');
    const bad = candidate();
    bad.request.pages.push(bad.request.pages[0]);
    failure(classifyPagePublishResponse(bad, success()), 'INVALID_RESPONSE');
});
test('contexts, prior request and warning responses remain unchanged and outputs are independent', () => {
    const ctx = context();
    const old = candidate();
    const r = confirmation();
    for (const page of ctx.pages) Object.freeze(page);
    Object.freeze(ctx.pages);
    Object.freeze(ctx);
    old.request.pages.forEach(Object.freeze);
    Object.freeze(old.request.pages);
    Object.freeze(old.request);
    Object.freeze(old);
    Object.freeze(r.body.warnings[0]);
    Object.freeze(r.body.warnings);
    Object.freeze(r.body);
    Object.freeze(r);
    const reviewed = classifyPagePublishResponse(old, r);
    reviewed.warnings[0].target_page_title = 'other';
    const next = confirmPagePublishWarnings(ctx, [10, 12], old, r, true);
    next.candidate.request.pages[0].revision = 99;
    assert.deepEqual(ctx, context());
    assert.deepEqual(old, candidate());
    assert.deepEqual(r, confirmation());
});
