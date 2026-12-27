import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommonCopyControls } from '../../resources/js/editor/services/CommonCopyControls.js';

class Element {
    constructor(tag) {
        this.tagName = tag;
        this.children = [];
        this.listeners = new Map();
        this.attributes = new Map();
        this.textContent = '';
        this.value = '';
        this.hidden = false;
        this.disabled = false;
        this.checked = false;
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
    siteId: 1,
    pages: [
        { id: 10, site_id: 1, title: '  元\nページ  ', revision: 8, roles: ['header', 'footer'] },
        { id: 11, site_id: 1, title: '<img src=x>', revision: 0, roles: [] },
        { id: 12, site_id: 1, title: '既存あり', revision: 4, roles: ['header'] },
        { id: 13, site_id: 1, title: 'フッター', revision: 3, roles: ['footer'] },
    ],
});
function mount(ctx = context(), initialSourcePageId = 10) {
    const view = createCommonCopyControls({ document, context: ctx, initialSourcePageId });
    const [legend, sourceLabel, roles, targets, warning, consentLabel, prepare, cancel, status] = view.root.children;
    const [source] = sourceLabel.children;
    const [header] = roles.children[1].children;
    const [footer] = roles.children[2].children;
    const [consent] = consentLabel.children;
    const change = (input, checked = true) => { input.checked = checked; input.dispatch('change'); };
    return {
        ...view, legend, sourceLabel, source, roles, targets, warning, consentLabel, prepare, cancel,
        status, header, footer, consent, change,
        target: index => targets.children[index + 1].children[0],
        select(id) { source.value = String(id); source.dispatch('change'); },
        submit() { prepare.dispatch('click'); },
    };
}
const selectHeader = f => f.change(f.header);
const selectFirst = f => { selectHeader(f); f.change(f.target(0)); };

test('accessible labeled controls and no default copy selections or candidate', () => {
    const f = mount();
    assert.equal(f.root.tagName, 'fieldset');
    assert.equal(f.legend.tagName, 'legend');
    assert.equal(f.sourceLabel.tagName, 'label');
    assert.equal(f.source.value, '10');
    assert.equal(f.header.checked, false);
    assert.equal(f.footer.checked, false);
    assert.equal(f.target(0).disabled, true);
    assert.equal(f.consentLabel.hidden, true);
    assert.equal(f.prepare.disabled, true);
    assert.equal(f.prepare.type, 'button');
    assert.equal(f.cancel.type, 'button');
    assert.equal(f.status.attributes.get('aria-live'), 'polite');
    f.submit();
    assert.equal(f.getCandidate(), null);
});
test('same-site targets exclude source, preserve order and display literal titles', () => {
    const f = mount();
    assert.equal(f.targets.children.length, 4);
    assert.match(f.targets.children[1].textContent, /<img src=x>（ID: 11）/);
    assert.match(f.targets.children[2].textContent, /既存：ヘッダー/);
    assert.match(f.targets.children[3].textContent, /既存：フッター/);
    assert.match(f.source.children[1].textContent, /  元\nページ  /);
});
test('no matching existing role needs no overwrite and yields only a confirmed candidate', () => {
    const f = mount();
    selectFirst(f);
    f.change(f.target(2));
    assert.equal(f.prepare.disabled, false);
    assert.equal(f.consentLabel.hidden, true);
    assert.equal(f.getCandidate(), null);
    f.submit();
    assert.deepEqual(f.getCandidate(), {
        source_page_id: 10, source_revision: 8, roles: ['header'],
        targets: [{ page_id: 11, revision: 0 }, { page_id: 13, revision: 3 }],
        overwrite: false,
    });
    assert.match(f.status.textContent, /実際のコピー・保存は行っていません/);
    assert.equal(f.prepare.disabled, true);
    f.submit();
    assert.equal(f.getCandidate().targets.length, 2);
});
test('matching roles list affected targets and block confirmation until consent', () => {
    const f = mount();
    selectFirst(f);
    f.change(f.footer);
    f.change(f.target(1));
    f.change(f.target(2));
    assert.match(f.warning.textContent, /既存あり（ID: 12）：ヘッダー/);
    assert.match(f.warning.textContent, /フッター（ID: 13）：フッター/);
    assert.equal(f.warning.hidden, false);
    assert.equal(f.consentLabel.hidden, false);
    assert.equal(f.prepare.disabled, true);
    f.submit();
    assert.equal(f.getCandidate(), null);
    f.change(f.consent);
    assert.equal(f.prepare.disabled, false);
    f.submit();
    assert.equal(f.getCandidate().overwrite, true);
    assert.equal(f.getCandidate().targets.length, 3);
});
test('role, target and consent changes invalidate prior confirmation', () => {
    const f = mount();
    selectFirst(f);
    f.change(f.target(1));
    f.change(f.consent);
    f.submit();
    assert.ok(f.getCandidate());
    f.change(f.footer);
    assert.equal(f.consent.checked, false);
    assert.equal(f.getCandidate(), null);
    assert.equal(f.prepare.disabled, true);
    f.change(f.consent);
    f.change(f.target(2));
    assert.equal(f.consent.checked, false);
    f.change(f.consent);
    f.submit();
    f.change(f.consent, false);
    assert.equal(f.getCandidate(), null);
    assert.equal(f.prepare.disabled, true);
});
test('changing source clears old choices and disables unavailable source roles', () => {
    const f = mount();
    selectFirst(f);
    f.submit();
    const stale = f.target(0);
    f.select(12);
    assert.equal(f.getCandidate(), null);
    assert.equal(f.header.checked, false);
    assert.equal(f.footer.disabled, true);
    assert.equal(f.target(0).checked, false);
    f.change(f.footer);
    f.change(stale);
    f.submit();
    assert.equal(f.getCandidate(), null);
    selectHeader(f);
    f.change(f.target(1));
    f.submit();
    assert.deepEqual(f.getCandidate().targets, [{ page_id: 11, revision: 0 }]);
    assert.equal(f.getCandidate().source_page_id, 12);
});
test('no source roles and invalid source values cannot yield candidate', () => {
    const f = mount();
    f.select(11);
    assert.equal(f.header.disabled, true);
    assert.equal(f.footer.disabled, true);
    f.change(f.header);
    f.change(f.target(0));
    f.submit();
    assert.equal(f.getCandidate(), null);
    f.select(99);
    assert.equal(f.source.value, '');
    assert.equal(f.targets.children.length, 1);
    assert.equal(f.prepare.disabled, true);
});
test('cancel clears selections, consent and candidate, then restores source focus', () => {
    const f = mount();
    selectFirst(f);
    f.change(f.target(1));
    f.change(f.consent);
    f.submit();
    f.cancel.dispatch('click');
    assert.equal(f.getCandidate(), null);
    assert.equal(f.header.checked, false);
    assert.equal(f.target(1).checked, false);
    assert.equal(f.consent.checked, false);
    assert.equal(f.source.focused, true);
    assert.match(f.status.textContent, /取り消しました/);
});
test('refresh revokes approval and uses latest role metadata and revisions', () => {
    const ctx = context();
    const f = mount(ctx);
    selectFirst(f);
    f.submit();
    ctx.pages[0].revision = 9;
    ctx.pages[1].revision = 1;
    ctx.pages[1].roles.push('header');
    assert.equal(f.getCandidate().source_revision, 8);
    assert.equal(f.updateContext(ctx), true);
    assert.equal(f.getCandidate(), null);
    selectFirst(f);
    assert.equal(f.prepare.disabled, true);
    f.change(f.consent);
    f.submit();
    assert.deepEqual(f.getCandidate().targets, [{ page_id: 11, revision: 1 }]);
    assert.equal(f.getCandidate().source_revision, 9);
});
test('invalid or foreign-site metadata fail closed and valid refresh recovers', () => {
    const ctx = context();
    const f = mount(ctx);
    selectFirst(f);
    f.submit();
    delete ctx.pages[1].roles;
    assert.equal(f.updateContext(ctx), false);
    assert.equal(f.source.disabled, true);
    assert.equal(f.targets.children.length, 1);
    assert.equal(f.getCandidate(), null);
    const foreign = context();
    foreign.pages[1].site_id = 3;
    assert.equal(f.updateContext(foreign), false);
    assert.equal(f.updateContext(context(), 10), true);
    selectFirst(f);
    f.submit();
    assert.ok(f.getCandidate());
});
test('contexts, returned candidates and independent instances do not share mutable state', () => {
    const ctx = context();
    const f = mount(ctx);
    const g = mount(ctx);
    selectFirst(f);
    f.submit();
    const candidate = f.getCandidate();
    candidate.roles.push('footer');
    candidate.targets[0].revision = 99;
    assert.deepEqual(f.getCandidate().roles, ['header']);
    assert.equal(f.getCandidate().targets[0].revision, 0);
    assert.equal(g.getCandidate(), null);
    assert.deepEqual(ctx, context());
});
test('disposed view and stale synthetic events cannot create or restore a candidate', () => {
    const f = mount();
    selectFirst(f);
    f.submit();
    f.dispose();
    f.change(f.consent);
    f.select(12);
    f.submit();
    f.cancel.dispatch('click');
    assert.equal(f.updateContext(context()), false);
    assert.equal(f.getCandidate(), null);
    assert.equal(f.prepare.disabled, true);
});
