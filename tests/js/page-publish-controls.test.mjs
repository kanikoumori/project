import test from 'node:test';
import assert from 'node:assert/strict';
import { createPagePublishControls } from '../../resources/js/editor/services/PagePublishControls.js';

class Element {
    constructor(tag) {
        this.tagName = tag;
        this.children = [];
        this.listeners = new Map();
        this.attributes = new Map();
        this.textContent = '';
        this.checked = false;
        this.indeterminate = false;
        this.disabled = false;
        this.hidden = false;
        this.focused = false;
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this.attributes.set(key, String(value)); }
    addEventListener(type, fn) { this.listeners.set(type, fn); }
    dispatch(type) { this.listeners.get(type)?.(); }
    focus() { this.focused = true; }
    set innerHTML(_) { throw new Error('HTML injection'); }
}
const document = { createElement: tag => new Element(tag) };
const context = () => ({
    siteId: 1, currentPageId: 10,
    pages: [
        { id: 10, site_id: 1, title: 'トップ', revision: 8,
            publicationStatus: 'published', hasUnpublishedChanges: true },
        { id: 11, site_id: 1, title: '<img src=x>', revision: 0, publicationStatus: 'never_published' },
        { id: 12, site_id: 1, title: '停止中', revision: 4, publicationStatus: 'unpublished' },
        { id: 13, site_id: 1, title: '旧状態', revision: 3, status: 'published' },
    ],
});
function mount(ctx = context()) {
    const view = createPagePublishControls({ document, context: ctx });
    const [, explanation, targets, count, warning, consentLabel, prepare, cancel, status] = view.root.children;
    const [, allLabel, list] = targets.children;
    const [all] = allLabel.children;
    const [consent] = consentLabel.children;
    const change = (input, checked = true) => { input.checked = checked; input.dispatch('change'); };
    return { ...view, explanation, targets, count, warning, consentLabel, consent, prepare, cancel, status,
        all, allLabel, list, change, target: i => list.children[i].children[0],
        click() { prepare.dispatch('click'); },
        request() { prepare.dispatch('click'); return view.takeCandidate(); } };
}
const warning = () => ({ status: 409, body: { success: false, code: 'PUBLISH_CONFIRMATION_REQUIRED',
    warnings: [{ code: 'UNPUBLISHED_INTERNAL_LINK', block_id: 7, target_page_id: 11, target_page_title: '<img src=x>' }] } });
const success = request => ({ status: 200, body: {
    success: true, published_count: request.pages.length, warnings: [],
    pages: request.pages.map(p => ({ page_id: p.page_id, status: 'published',
        source_revision: p.revision, public_url: `/s/1/page-${p.page_id}` })),
} });
const labels = f => f.list.children.map(label => label.textContent);
const ids = c => c.request.pages.map(p => p.page_id);
const warn = f => { const request = f.request(); assert.ok(request);
    assert.equal(f.applyMockResponse(request.token, warning()), true); return request; };

test('currently edited page initially selected; labels, state and saved-content explanation', () => {
    const f = mount();
    assert.equal(f.target(0).checked, true);
    assert.equal(f.target(1).checked, false);
    assert.equal(f.all.indeterminate, true);
    assert.equal(f.all.checked, false);
    assert.equal(f.allLabel.tagName, 'label');
    assert.equal(f.list.children[0].tagName, 'label');
    assert.deepEqual(labels(f), ['トップ（ID: 10） — 公開中・変更あり / 編集中',
        '<img src=x>（ID: 11） — 未公開', '停止中（ID: 12） — 公開停止中',
        '旧状態（ID: 13） — 公開状態不明']);
    assert.match(f.explanation.textContent, /別タブの未保存内容は公開できません/);
    assert.equal(f.status.attributes.get('aria-live'), 'polite');
    assert.equal(f.prepare.type, 'button');
    assert.equal(f.takeCandidate(), null);
});
test('all selection and deselection, count and empty selection guard', () => {
    const f = mount();
    f.change(f.all);
    assert.equal(f.count.textContent, '4/4ページ選択中');
    assert.equal(f.all.indeterminate, false);
    assert.ok(f.list.children.every(label => label.children[0].checked));
    f.change(f.all, false);
    assert.equal(f.count.textContent, '0/4ページ選択中');
    assert.equal(f.prepare.disabled, true);
    f.click();
    assert.equal(f.takeCandidate(), null);
    f.change(f.target(2));
    assert.equal(f.all.indeterminate, true);
    assert.deepEqual(ids(f.request().candidate), [12]);
});
test('multiple target candidate retains revisions, no automatic execution or repeat handoff', () => {
    const f = mount();
    f.change(f.target(1));
    f.change(f.target(2));
    assert.equal(f.takeCandidate(), null);
    const result = f.request();
    assert.deepEqual(result.candidate.request, {
        pages: [{ page_id: 10, revision: 8 }, { page_id: 11, revision: 0 }, { page_id: 12, revision: 4 }],
        allow_broken_links: false,
    });
    assert.equal(f.prepare.disabled, true);
    assert.equal(f.takeCandidate(), null);
    assert.equal(f.all.disabled, true);
    assert.equal(f.cancel.disabled, true);
    f.change(f.target(2), false);
    f.click();
    assert.equal(f.count.textContent, '3/4ページ選択中');
    assert.equal(f.takeCandidate(), null);
});
test('selection changed before handoff invalidates candidate, cancel restores initial selection and focus', () => {
    const f = mount();
    f.click();
    f.change(f.target(2));
    assert.equal(f.takeCandidate(), null);
    f.click();
    f.cancel.dispatch('click');
    assert.equal(f.takeCandidate(), null);
    assert.equal(f.count.textContent, '1/4ページ選択中');
    assert.equal(f.target(0).focused, true);
    assert.match(f.status.textContent, /取り消しました/);
});
test('warning is literal, blocked until explicit agreement, then same targets and revisions', () => {
    const f = mount();
    const prior = warn(f);
    assert.equal(f.warning.hidden, false);
    assert.match(f.warning.textContent, /<img src=x>/);
    assert.equal(f.consentLabel.hidden, false);
    assert.equal(f.prepare.disabled, true);
    f.click();
    assert.equal(f.takeCandidate(), null);
    f.change(f.consent);
    const retry = f.request();
    assert.deepEqual(retry.candidate.request.pages, prior.candidate.request.pages);
    assert.equal(retry.candidate.request.allow_broken_links, true);
    assert.equal(f.takeCandidate(), null);
    assert.equal(f.warning.hidden, true);
});
test('warning agreement can be revoked and selection changes clear it entirely', () => {
    const f = mount();
    warn(f);
    f.change(f.consent);
    f.change(f.consent, false);
    f.click();
    assert.equal(f.takeCandidate(), null);
    f.change(f.consent);
    f.change(f.target(2));
    assert.equal(f.consent.checked, false);
    assert.equal(f.warning.hidden, true);
    assert.equal(f.request().candidate.request.allow_broken_links, false);
});
test('refresh after warning invalidates approval and uses fresh revisions', () => {
    const ctx = context();
    const f = mount(ctx);
    warn(f);
    f.change(f.consent);
    ctx.pages[0].revision = 9;
    assert.equal(f.updateContext(ctx), true);
    assert.equal(f.warning.hidden, true);
    assert.equal(f.consent.checked, false);
    const next = f.request();
    assert.deepEqual(next.candidate.request.pages, [{ page_id: 10, revision: 9 }]);
    assert.equal(next.candidate.request.allow_broken_links, false);
});
test('refresh ignores stale token and obsolete target label listener', () => {
    const f = mount();
    const old = f.request();
    const stale = f.target(1);
    assert.equal(f.updateContext(context()), true);
    f.change(stale);
    const next = f.request();
    assert.deepEqual(ids(next.candidate), [10]);
    assert.equal(f.applyMockResponse(old.token, warning()), false);
    assert.equal(f.warning.hidden, true);
    assert.equal(f.applyMockResponse(next.token, warning()), true);
});
test('failure and conflict preserve published labels and selection, block retries until refresh', () => {
    for (const response of [{ status: 409, body: { success: false, code: 'REVISION_CONFLICT' } },
        { status: 422, body: { success: false } }]) {
        const f = mount();
        const before = labels(f);
        f.change(f.target(2));
        const result = f.request();
        assert.equal(f.applyMockResponse(result.token, response), true);
        assert.deepEqual(labels(f), before);
        assert.equal(f.count.textContent, '2/4ページ選択中');
        assert.match(f.status.textContent, /最新情報を取得/);
        assert.equal(f.prepare.disabled, true);
        f.change(f.target(1));
        f.click();
        assert.equal(f.takeCandidate(), null);
        f.updateContext(context());
        assert.equal(f.prepare.disabled, false);
    }
});
test('partial success rejected, true mock success reported only as mock, no state or URL rendered', () => {
    const f = mount();
    const before = labels(f);
    f.change(f.target(1));
    let request = f.request();
    const partial = success(request.candidate.request);
    partial.body.pages.pop();
    f.applyMockResponse(request.token, partial);
    assert.match(f.status.textContent, /公開結果を確認できません/);
    assert.deepEqual(labels(f), before);
    f.updateContext(context());
    f.change(f.target(1));
    request = f.request();
    assert.equal(f.applyMockResponse(request.token, success(request.candidate.request)), true);
    assert.match(f.status.textContent, /模擬公開応答：2ページ/);
    assert.match(f.status.textContent, /実際の公開・保存は行っていません/);
    assert.ok(!f.status.textContent.includes('/s/1/'));
    assert.deepEqual(labels(f), before);
    assert.equal(f.prepare.disabled, true);
    assert.equal(f.applyMockResponse(request.token, warning()), false);
});
test('repeat warning after approved retry fails closed, no third candidate', () => {
    const f = mount();
    warn(f);
    f.change(f.consent);
    const retry = f.request();
    f.applyMockResponse(retry.token, warning());
    assert.equal(f.warning.hidden, true);
    assert.equal(f.prepare.disabled, true);
    assert.equal(f.takeCandidate(), null);
});
test('invalid or foreign-site context disables actions, valid refresh recovers', () => {
    const ctx = context();
    const f = mount();
    ctx.pages[1].site_id = 2;
    assert.equal(f.updateContext(ctx), false);
    assert.equal(f.all.disabled, true);
    assert.equal(f.list.children.length, 0);
    f.click();
    assert.equal(f.takeCandidate(), null);
    assert.equal(f.updateContext(context()), true);
    assert.equal(f.prepare.disabled, false);
    assert.equal(f.count.textContent, '1/4ページ選択中');
});
test('private candidate, response copy, independent token and disposed view isolation', () => {
    const ctx = context();
    const f = mount(ctx);
    const g = mount(ctx);
    const first = f.request();
    const other = g.request();
    first.candidate.request.pages[0].revision = 99;
    assert.equal(f.applyMockResponse(other.token, warning()), false);
    const response = warning();
    assert.equal(f.applyMockResponse(first.token, response), true);
    response.body.warnings[0].target_page_title = 'CHANGED';
    assert.ok(!f.warning.textContent.includes('CHANGED'));
    f.change(f.consent);
    const retry = f.request();
    assert.equal(retry.candidate.request.pages[0].revision, 8);
    f.dispose();
    assert.equal(f.applyMockResponse(retry.token, success(retry.candidate.request)), false);
    assert.equal(f.takeCandidate(), null);
    assert.equal(f.updateContext(context()), false);
    assert.equal(g.applyMockResponse(other.token, warning()), true);
    assert.deepEqual(ctx, context());
});
