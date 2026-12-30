// Management UI only. No fetch, mutation requests, or implicit fixture data.
const statuses = new Set(['never_published', 'published', 'unpublished']);
const positive = value => Number.isSafeInteger(value) && value > 0;
const revision = value => Number.isSafeInteger(value) && value >= 0;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function invalid(message) {
    throw new Error(message);
}

export function publicationLabel(page) {
    if (page.status === 'never_published') return '初回未公開';
    if (page.status === 'unpublished') return '停止中';
    if (page.status === 'published') {
        return page.has_unpublished_changes ? '公開中・変更あり' : '公開中';
    }
    return '状態不明';
}

export function publicationUrl(path, siteId, origin) {
    if (!positive(siteId) || typeof path !== 'string' ||
        !path.startsWith('/s/' + siteId + '/') || /[\\?#\s]/.test(path)) {
        invalid('公開URLが不正です。');
    }
    // Validate the parsed path too: reject traversal, another site or subpath.
    const base = new URL(origin);
    if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password) {
        invalid('公開URLのオリジンが不正です。');
    }
    const url = new URL(path, base.origin);
    const prefix = '/s/' + siteId + '/';
    const segment = url.pathname.slice(prefix.length);
    let decoded;
    try { decoded = decodeURIComponent(segment); } catch { invalid('公開URLが不正です。'); }
    if (url.origin !== base.origin || !url.pathname.startsWith(prefix) ||
        !segment || segment.includes('/') || /[/\\?#\s]/.test(decoded) ||
        decoded === '.' || decoded === '..' || url.search || url.hash) {
        invalid('公開URLが不正です。');
    }
    return url.href;
}

// Provisional PUB-01 response contract; revisit once PG② provides the final API.
export function validatePublicationSummary(raw, expectedSiteId, origin) {
    if (!record(raw) || !positive(expectedSiteId) || raw.site_id !== expectedSiteId ||
        !Number.isSafeInteger(raw.page_count) || raw.page_count < 0 ||
        !Number.isSafeInteger(raw.published_page_count) || raw.published_page_count < 0 ||
        !Array.isArray(raw.pages) || raw.pages.length !== raw.page_count ||
        raw.root_url !== '/s/' + expectedSiteId || typeof raw.root_available !== 'boolean') {
        invalid('公開一覧の基本情報が不正です。');
    }
    const ids = new Set();
    const pages = raw.pages.map(page => {
        if (!record(page) || !positive(page.page_id) || ids.has(page.page_id) ||
            typeof page.title !== 'string' || !page.title.trim() ||
            typeof page.is_home !== 'boolean' || !revision(page.revision) ||
            !statuses.has(page.status) || typeof page.has_unpublished_changes !== 'boolean') {
            invalid('ページの公開情報が不正です。');
        }
        ids.add(page.page_id);
        const published = page.status === 'published';
        const historical = page.status !== 'never_published';
        if (historical) {
            if (!revision(page.source_revision) || page.source_revision > page.revision ||
                page.has_unpublished_changes !== (page.source_revision !== page.revision)) {
                invalid('公開revisionの整合性が不正です。');
            }
        } else if (page.source_revision !== null || page.has_unpublished_changes) {
            invalid('初回未公開の公開情報が不正です。');
        }
        if (!published && page.public_url !== null) invalid('非公開ページに公開URLがあります。');
        return {
            page_id: page.page_id, title: page.title, is_home: page.is_home,
            revision: page.revision, status: page.status,
            source_revision: page.source_revision,
            has_unpublished_changes: page.has_unpublished_changes,
            absolute_url: published ? publicationUrl(page.public_url, expectedSiteId, origin) : null,
        };
    });
    const homes = pages.filter(page => page.is_home);
    if (homes.length !== (pages.length ? 1 : 0) ||
        raw.published_page_count !== pages.filter(page => page.status === 'published').length ||
        raw.root_available !== Boolean(homes[0]?.status === 'published')) {
        invalid('ページ数またはTOPページの公開状態が一致しません。');
    }
    const absoluteRoot = new URL(raw.root_url, new URL(origin).origin);
    if (!['https:', 'http:'].includes(absoluteRoot.protocol)) invalid('サイトURLが不正です。');
    return {
        site_id: expectedSiteId, page_count: pages.length,
        published_page_count: raw.published_page_count,
        root_available: raw.root_available, absolute_root_url: absoluteRoot.href,
        pages,
    };
}

export function selectedPublicationPages(pages, selectedIds) {
    // Caller must pass the latest validated summary rather than cached row data.
    if (!Array.isArray(pages) || !(selectedIds instanceof Set)) invalid('選択情報が不正です。');
    const byId = new Map(pages.map(page => [page.page_id, page]));
    if ([...selectedIds].some(id => !byId.has(id))) invalid('最新一覧に存在しないページが選択されています。');
    return pages.filter(page => selectedIds.has(page.page_id))
        .map(page => ({ page_id: page.page_id, revision: page.revision }));
}

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}
function button(text, className, action) {
    const node = element('button', text, className);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
}

/**
 * Fixture/connection-preparation UI. Actions display confirmation only.
 * API operations must be implemented separately after the final contract is agreed.
 */
export function mountPublicationManagement(root, { snapshot, siteId, origin, sample = false }) {
    root.replaceChildren();
    root.classList.add('pg03-publications');
    const heading = element('h2', '公開管理');
    const description = element('p', sample
        ? 'サンプルデータでの画面確認です。公開・停止は実行されません。'
        : 'API接続準備中です。公開・停止は実行されません。', 'pg03-notice');
    const notice = element('p', '', 'pg03-feedback');
    notice.setAttribute('role', 'status');
    root.append(heading, description, notice);
    let summary;
    try {
        summary = validatePublicationSummary(snapshot, siteId, origin);
    } catch (error) {
        notice.textContent = '公開情報を確認できません。操作を停止しました。' + error.message;
        notice.classList.add('pg03-error');
        return;
    }

    const metrics = element('div', undefined, 'pg03-metrics');
    for (const [label, value] of [
        ['全ページ数', summary.page_count + '件'],
        ['公開中', summary.published_page_count + '件'],
        ['TOPの公開URL', summary.root_available ? '閲覧可能' : '閲覧不可'],
    ]) {
        const metric = element('div', undefined, 'pg03-metric');
        metric.append(element('span', label), element('strong', value));
        metrics.append(metric);
    }
    const rootInfo = element('p', summary.root_available
        ? 'TOP公開URL：' + summary.absolute_root_url
        : 'TOPページが未公開または停止中のため、ルートURLは閲覧できません。', 'pg03-root-info');
    root.append(metrics, rootInfo);

    const dialog = element('dialog', undefined, 'pg03-dialog');
    dialog.setAttribute('aria-labelledby', 'pg03-publication-dialog-title');
    const dialogTitle = element('h3');
    dialogTitle.id = 'pg03-publication-dialog-title';
    const dialogDetails = element('ul', undefined, 'pg03-dialog-details');
    const dialogNotice = element('p', 'API未接続のため、実際の操作はできません。', 'pg03-notice');
    const dialogFoot = element('div', undefined, 'pg03-actions');
    const blocked = element('button', '実行不可（API未接続）', 'pg03-primary');
    blocked.type = 'button';
    blocked.disabled = true;
    dialogFoot.append(button('閉じる', '', () => dialog.close()), blocked);
    dialog.append(dialogTitle, dialogDetails, dialogNotice, dialogFoot);

    const showConfirmation = (action, pages) => {
        dialogTitle.textContent = action + 'の確認';
        dialogDetails.replaceChildren();
        pages.forEach(page => dialogDetails.append(element('li', page.title + '（revision ' + page.revision + '）')));
        if (!dialog.open) dialog.showModal();
    };

    const selection = new Set();
    const checkboxes = new Map();
    const toolbar = element('div', undefined, 'pg03-toolbar');
    const selectionLabel = element('span', '0件選択中');
    selectionLabel.setAttribute('aria-live', 'polite');
    const bulk = button('選択ページを一括公開', 'pg03-primary', () => {
        const targets = selectedPublicationPages(summary.pages, selection);
        showConfirmation('一括公開', targets.map(target => summary.pages.find(p => p.page_id === target.page_id)));
    });
    toolbar.append(selectionLabel, bulk);
    root.append(toolbar);

    const tableWrap = element('div', undefined, 'pg03-table-wrap');
    const table = element('table');
    table.setAttribute('aria-label', 'ページ別公開状態');
    const thead = element('thead');
    const header = element('tr');
    const selectAll = element('input');
    selectAll.type = 'checkbox';
    selectAll.setAttribute('aria-label', '一覧の全ページを選択');
    const selectCell = element('th');
    selectCell.append(selectAll);
    header.append(selectCell);
    ['ページ名', '公開状態', '公開URL', '操作'].forEach(label => {
        const th = element('th', label);
        th.scope = 'col';
        header.append(th);
    });
    thead.append(header);
    const body = element('tbody');

    function updateSelection() {
        selectionLabel.textContent = selection.size + '件選択中';
        bulk.disabled = selection.size === 0;
        selectAll.disabled = summary.pages.length === 0;
        selectAll.checked = summary.pages.length > 0 && selection.size === summary.pages.length;
        selectAll.indeterminate = selection.size > 0 && selection.size < summary.pages.length;
        checkboxes.forEach((input, id) => { input.checked = selection.has(id); });
    }
    selectAll.addEventListener('change', () => {
        selection.clear();
        if (selectAll.checked) summary.pages.forEach(page => selection.add(page.page_id));
        updateSelection();
    });

    for (const page of summary.pages) {
        const row = element('tr');
        const checkCell = element('td');
        const check = element('input');
        check.type = 'checkbox';
        check.setAttribute('aria-label', page.title + 'を選択');
        check.addEventListener('change', () => {
            if (check.checked) selection.add(page.page_id); else selection.delete(page.page_id);
            updateSelection();
        });
        checkboxes.set(page.page_id, check);
        checkCell.append(check);
        const titleCell = element('td');
        titleCell.append(element('strong', page.title));
        if (page.is_home) titleCell.append(element('span', 'TOP', 'pg03-top'));
        const state = element('td');
        const tone = page.status === 'published' ? (page.has_unpublished_changes ? 'changed' : 'published') : 'inactive';
        state.append(element('span', publicationLabel(page), 'pg03-status pg03-' + tone));
        const urlCell = element('td');
        if (page.absolute_url) {
            urlCell.append(element('span', page.absolute_url, 'pg03-url'));
            urlCell.append(button('コピー', 'pg03-copy', async () => {
                try {
                    await navigator.clipboard.writeText(page.absolute_url);
                    notice.textContent = '公開URLをコピーしました。';
                } catch {
                    notice.textContent = 'コピーできませんでした。表示されたURLを選択してコピーしてください。';
                }
            }));
        } else urlCell.textContent = '—';
        const actions = element('td');
        const actionGroup = element('div', undefined, 'pg03-actions');
        const verb = page.status === 'published' ? '再公開' : '公開';
        actionGroup.append(button(verb, 'pg03-primary', () => showConfirmation(verb, [page])));
        if (page.status === 'published') {
            actionGroup.append(button('公開停止', 'pg03-danger', () => showConfirmation('公開停止', [page])));
        }
        actions.append(actionGroup);
        row.append(checkCell, titleCell, state, urlCell, actions);
        body.append(row);
    }
    if (!summary.pages.length) {
        const cell = element('td', 'ページがありません。', 'pg03-empty');
        cell.colSpan = 5;
        const row = element('tr');
        row.append(cell);
        body.append(row);
    }
    table.append(thead, body);
    tableWrap.append(table);
    root.append(tableWrap, dialog);
    updateSelection();
}
