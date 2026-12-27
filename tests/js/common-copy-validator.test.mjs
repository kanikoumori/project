import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCommonCopyContext, prepareCommonCopySelection }
    from '../../resources/js/editor/services/CommonCopyValidator.js';

const fixture = () => ({
    siteId: 1,
    pages: [
        { id: 10, site_id: 1, title: '  元\nページ  ', revision: 8, roles: ['header', 'footer'] },
        { id: 11, site_id: 1, title: '<対象>', revision: 0, roles: [] },
        { id: 12, site_id: 1, title: '既存あり', revision: 4, roles: ['header'] },
        { id: 13, site_id: 1, title: 'フッターのみ', revision: 3, roles: ['footer'] },
    ],
});
const selection = overrides => ({
    sourcePageId: 10, roles: ['header'], targetPageIds: [11], overwrite: false,
    ...overrides,
});
const prepare = (overrides, ctx = fixture()) => prepareCommonCopySelection(ctx, selection(overrides));
const rejected = (result, error) => {
    assert.equal(result.ok, false);
    assert.equal(result.error, error);
    assert.equal(result.candidate, null);
};

test('context preserves literal titles, order and explicit zero revision', () => {
    const ctx = fixture();
    const copy = normalizeCommonCopyContext(ctx);
    assert.deepEqual(copy, ctx);
    assert.notEqual(copy.pages, ctx.pages);
    assert.notEqual(copy.pages[0].roles, ctx.pages[0].roles);
});
test('non-overlapping targets produce only the documented candidate fields', () => {
    assert.deepEqual(prepare({ targetPageIds: [13, 11] }), {
        ok: true, error: null, conflicts: [],
        candidate: { source_page_id: 10, source_revision: 8, roles: ['header'],
            targets: [{ page_id: 13, revision: 3 }, { page_id: 11, revision: 0 }],
            overwrite: false },
    });
});
test('empty roles and targets are not actionable', () => {
    rejected(prepare({ roles: [] }), 'NO_ROLES');
    rejected(prepare({ targetPageIds: [] }), 'NO_TARGETS');
});
test('copying to source or unknown target and missing source are rejected', () => {
    rejected(prepare({ targetPageIds: [10] }), 'INVALID_TARGET');
    rejected(prepare({ targetPageIds: [999] }), 'INVALID_TARGET');
    rejected(prepare({ sourcePageId: 999 }), 'SOURCE_NOT_FOUND');
});
test('only roles already present in source may be copied', () => {
    rejected(prepare({ sourcePageId: 12, roles: ['footer'] }), 'SOURCE_ROLE_MISSING');
    rejected(prepare({ sourcePageId: 11 }), 'SOURCE_ROLE_MISSING');
});
test('one matching role on one target blocks the whole candidate until confirmed', () => {
    const result = prepare({ roles: ['footer', 'header'], targetPageIds: [11, 12, 13] });
    rejected(result, 'OVERWRITE_CONFIRMATION_REQUIRED');
    assert.deepEqual(result.conflicts, [
        { pageId: 12, roles: ['header'] }, { pageId: 13, roles: ['footer'] },
    ]);
});
test('explicit overwrite yields a complete candidate and does not omit non-conflicting targets', () => {
    const result = prepare({ roles: ['footer', 'header'], targetPageIds: [11, 12, 13], overwrite: true });
    assert.equal(result.ok, true);
    assert.equal(result.candidate.overwrite, true);
    assert.deepEqual(result.candidate.roles, ['footer', 'header']);
    assert.deepEqual(result.candidate.targets, [
        { page_id: 11, revision: 0 }, { page_id: 12, revision: 4 }, { page_id: 13, revision: 3 },
    ]);
});
test('irrelevant existing role does not require overwrite; unused flag is suppressed', () => {
    const result = prepare({ targetPageIds: [13], overwrite: true });
    assert.equal(result.ok, true);
    assert.equal(result.candidate.overwrite, false);
    assert.deepEqual(result.conflicts, []);
});
test('foreign-site entry, duplicate IDs and malformed context fail closed', () => {
    for (const mutate of [
        c => { c.pages[2].site_id = 2; },
        c => { c.pages[2].id = c.pages[1].id; },
        c => { c.siteId = '1'; },
        c => { c.pages[2].id = 0; },
        c => { c.pages[2].title = 12; },
        c => { c.pages = null; },
        c => { c.pages.push(null); },
    ]) {
        const ctx = fixture();
        mutate(ctx);
        rejected(prepare({}, ctx), 'INVALID_CONTEXT');
    }
});
test('missing, invalid or inherited role and revision metadata never mean empty or zero', () => {
    for (const mutate of [
        c => { delete c.pages[2].roles; },
        c => { c.pages[2].roles = null; },
        c => { c.pages[2].roles = ['normal']; },
        c => { c.pages[2].roles = ['header', 'header']; },
        c => { c.pages[2].roles = Array(1); },
        c => { delete c.pages[2].revision; },
        c => { c.pages[2].revision = -1; },
        c => { c.pages[2].revision = '4'; },
        c => { c.pages[2].revision = Infinity; },
        c => { const p = c.pages[2]; c.pages[2] = Object.create(p); },
    ]) {
        const ctx = fixture();
        mutate(ctx);
        rejected(prepare({}, ctx), 'INVALID_CONTEXT');
    }
});
test('only numeric safe IDs, distinct supported roles, distinct targets and boolean consent', () => {
    for (const overrides of [
        { sourcePageId: '10' }, { targetPageIds: ['11'] }, { targetPageIds: [11, 11] },
        { targetPageIds: [Number.MAX_SAFE_INTEGER + 1] }, { targetPageIds: Array(1) },
        { roles: ['normal'] }, { roles: ['header', 'header'] }, { roles: Array(1) },
        { overwrite: 'true' }, { overwrite: 1 }, { overwrite: undefined },
    ]) rejected(prepare(overrides), 'INVALID_SELECTION');
});
test('a refreshed context requires reevaluation and uses its latest revisions', () => {
    const ctx = fixture();
    const first = prepare({}, ctx);
    ctx.pages[0].revision = 9;
    ctx.pages[1].revision = 1;
    ctx.pages[1].roles.push('header');
    rejected(prepare({}, ctx), 'OVERWRITE_CONFIRMATION_REQUIRED');
    const latest = prepare({ overwrite: true }, ctx);
    assert.equal(latest.candidate.source_revision, 9);
    assert.equal(latest.candidate.targets[0].revision, 1);
    assert.equal(first.candidate.source_revision, 8);
    assert.equal(first.candidate.targets[0].revision, 0);
});
test('input context and selections remain intact after accepted and rejected operations', () => {
    const ctx = fixture();
    const input = selection({ targetPageIds: [11, 12], overwrite: true });
    for (const page of ctx.pages) {
        Object.freeze(page.roles);
        Object.freeze(page);
    }
    Object.freeze(ctx.pages);
    Object.freeze(ctx);
    Object.freeze(input.roles);
    Object.freeze(input.targetPageIds);
    Object.freeze(input);
    const output = prepareCommonCopySelection(ctx, input);
    assert.equal(output.ok, true);
    output.candidate.roles.push('footer');
    output.candidate.targets[0].revision = 99;
    output.conflicts[0].roles.length = 0;
    assert.deepEqual(ctx, fixture());
    assert.deepEqual(input, selection({ targetPageIds: [11, 12], overwrite: true }));
    rejected(prepareCommonCopySelection(ctx, { ...input, overwrite: false }),
        'OVERWRITE_CONFIRMATION_REQUIRED');
});
