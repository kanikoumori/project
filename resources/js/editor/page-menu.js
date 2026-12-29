// P1-05: ページ一覧・現在ページ設定の読取のみ。保存、切替、更新は別工程。
const initialized = new WeakSet();

function canonicalId(value) {
    if (typeof value !== 'number' &&
        (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) {
        throw new Error('Invalid page or site ID');
    }
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number <= 0) {
        throw new Error('Invalid page or site ID');
    }
    return String(number);
}

function publicationLabel(publication) {
    // 旧一覧APIのstatusは公開状態の確定値として使用しない。
    switch (publication?.status) {
        case 'never_published': return '未公開';
        case 'unpublished': return '公開停止中';
        case 'published':
            return publication.has_unpublished_changes === true
                ? '公開中・変更あり'
                : '公開中';
        default: return '公開状態不明';
    }
}

export function normalizePageMenuPages(payload, siteId, currentPageId) {
    const site = canonicalId(siteId);
    const current = canonicalId(currentPageId);
    if (!Array.isArray(payload)) throw new Error('Invalid page list');

    const seen = new Set();
    const pages = payload.map(page => {
        if (!page || typeof page !== 'object' || Array.isArray(page) ||
            canonicalId(page.site_id) !== site ||
            typeof page.title !== 'string' ||
            !page.title.trim() ||
            typeof page.is_home !== 'boolean') {
            throw new Error('Invalid page');
        }
        const id = canonicalId(page.id);
        if (seen.has(id)) throw new Error('Duplicate page ID');
        seen.add(id);
        return {
            id,
            title: page.title,
            isHome: page.is_home,
            isCurrent: id === current,
            publicationLabel: publicationLabel(page.publication),
        };
    });
    if (!seen.has(current)) throw new Error('Current page not found');
    return pages;
}

export async function fetchPageMenuPages(siteId, currentPageId, {
    fetchImpl = globalThis.fetch,
    signal,
} = {}) {
    const site = canonicalId(siteId);
    const current = canonicalId(currentPageId);
    const response = await fetchImpl(`/sites/${site}/pages`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal,
    });
    if (!response.ok || response.status !== 200) {
        throw new Error('Page list request failed');
    }
    return normalizePageMenuPages(await response.json(), site, current);
}

// P-03: 共通の所属・ID・公開情報判定を再利用し、slugは文字列としてのみ扱う。
export function normalizePageMenuDetails(payload, siteId, currentPageId) {
    const [page] = normalizePageMenuPages([payload], siteId, currentPageId);
    if (typeof payload.slug !== 'string' || !payload.slug.trim()) {
        throw new Error('Invalid page slug');
    }
    return { ...page, slug: payload.slug };
}

export async function fetchPageMenuDetails(siteId, currentPageId, {
    fetchImpl = globalThis.fetch,
    signal,
} = {}) {
    const site = canonicalId(siteId);
    const current = canonicalId(currentPageId);
    const response = await fetchImpl(`/pages/${current}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal,
    });
    if (!response.ok || response.status !== 200) {
        throw new Error('Page detail request failed');
    }
    return normalizePageMenuDetails(await response.json(), site, current);
}

function renderPageDetails(root, fields, page) {
    const doc = root.ownerDocument;
    const fragment = doc.createDocumentFragment();
    for (const [label, value] of [
        ['ページ名', page.title],
        ['スラッグ', page.slug],
        ['トップページ', page.isHome ? 'はい' : 'いいえ'],
        ['公開状態', page.publicationLabel],
    ]) {
        const term = doc.createElement('dt');
        term.textContent = label;
        const description = doc.createElement('dd');
        description.textContent = value;
        fragment.append(term);
        fragment.append(description);
    }
    fields.replaceChildren(fragment);
}

function renderPages(root, list, pages) {
    const doc = root.ownerDocument;
    const fragment = doc.createDocumentFragment();
    for (const page of pages) {
        const item = doc.createElement('li');
        item.className = 'editor-page-menu-item';
        item.dataset.pageId = page.id;
        if (page.isCurrent) item.setAttribute('aria-current', 'page');

        const title = doc.createElement('span');
        title.className = 'editor-page-menu-title';
        title.textContent = page.title;
        item.append(title);

        const meta = doc.createElement('span');
        meta.className = 'editor-page-menu-meta';
        meta.textContent = [
            page.isHome ? 'トップ' : '',
            page.isCurrent ? '編集中' : '',
            page.publicationLabel,
        ].filter(Boolean).join(' / ');
        item.append(meta);
        fragment.append(item);
    }
    list.replaceChildren(fragment);
}

export function initializePageMenu(root, {
    fetchPages = fetchPageMenuPages,
    fetchDetails = fetchPageMenuDetails,
} = {}) {
    if (!root || initialized.has(root)) return false;
    const list = root.querySelector('[data-page-menu-list]');
    const status = root.querySelector('[data-page-menu-status]');
    const retry = root.querySelector('[data-page-menu-retry]');
    const currentTitle = root.querySelector('[data-page-menu-current-title]');
    if (!list || !status || !retry || !currentTitle) return false;

    let site, current;
    try {
        site = canonicalId(root.dataset.siteId);
        current = canonicalId(root.dataset.currentPageId);
    } catch {
        status.textContent = 'ページ情報を確認できません。';
        return false;
    }

    const detailButton = root.querySelector('[data-page-menu-detail-button]');
    const detailPanel = root.querySelector('[data-page-menu-detail-panel]');
    const detailStatus = root.querySelector('[data-page-menu-detail-status]');
    const detailFields = root.querySelector('[data-page-menu-detail-fields]');
    const hasDetailControls = detailButton && detailPanel && detailStatus && detailFields;
    let detailActive = null;

    function resetDetails() {
        detailActive?.abort();
        detailActive = null;
        if (!hasDetailControls) return;
        detailButton.hidden = true;
        detailButton.disabled = false;
        detailButton.setAttribute('aria-expanded', 'false');
        detailPanel.hidden = true;
        detailFields.replaceChildren();
        detailFields.hidden = true;
        detailStatus.textContent = '';
        detailPanel.setAttribute('aria-busy', 'false');
    }

    let active = null;
    let listReady = false;

    async function showDetails() {
        if (!hasDetailControls || !root.open || !listReady || detailActive ||
            detailButton.hidden || detailButton.disabled) return;

        const controller = new AbortController();
        detailActive = controller;
        detailButton.disabled = true;
        detailButton.setAttribute('aria-expanded', 'true');
        detailPanel.hidden = false;
        detailFields.replaceChildren();
        detailFields.hidden = true;
        detailStatus.textContent = '設定を読み込み中…';
        detailPanel.setAttribute('aria-busy', 'true');

        try {
            const page = await fetchDetails(site, current, { signal: controller.signal });
            if (detailActive !== controller || !root.open || !listReady) return;
            renderPageDetails(root, detailFields, page);
            detailFields.hidden = false;
            detailStatus.textContent = 'サーバーに保存されたページ設定（確認のみ）';
        } catch {
            if (detailActive !== controller || !root.open || !listReady || controller.signal.aborted) return;
            detailFields.replaceChildren();
            detailFields.hidden = true;
            detailStatus.textContent = 'ページ設定を取得できませんでした。再度お試しください。';
        } finally {
            if (detailActive === controller) {
                detailActive = null;
                detailButton.disabled = false;
                detailPanel.setAttribute('aria-busy', 'false');
            }
        }
    }

    async function refresh() {
        if (!root.open) return;
        listReady = false;
        resetDetails();
        active?.abort();
        const controller = new AbortController();
        active = controller;
        list.replaceChildren();
        list.hidden = true;
        retry.hidden = true;
        status.textContent = 'ページ一覧を読み込み中…';
        list.setAttribute('aria-busy', 'true');

        try {
            const pages = await fetchPages(site, current, { signal: controller.signal });
            if (active !== controller || !root.open) return;
            renderPages(root, list, pages);
            currentTitle.textContent = pages.find(page => page.isCurrent).title;
            list.hidden = false;
            listReady = true;
            if (hasDetailControls) detailButton.hidden = false;
            status.textContent = `${pages.length}ページ`;
        } catch {
            if (active !== controller || !root.open || controller.signal.aborted) return;
            list.replaceChildren();
            list.hidden = true;
            status.textContent = 'ページ一覧を取得できませんでした。';
            retry.hidden = false;
        } finally {
            if (active === controller) {
                active = null;
                list.setAttribute('aria-busy', 'false');
            }
        }
    }
    root.addEventListener('toggle', () => {
        if (root.open) {
            void refresh();
        } else {
            listReady = false;
            resetDetails();
            active?.abort();
            active = null;
            list.setAttribute('aria-busy', 'false');
        }
    });
    retry.addEventListener('click', () => { void refresh(); });
    if (hasDetailControls) {
        resetDetails();
        detailButton.addEventListener('click', () => { void showDetails(); });
    }
    initialized.add(root);
    if (root.open) void refresh();
    return true;
}

if (typeof document !== 'undefined') {
    const boot = () => initializePageMenu(document.getElementById('editor-page-menu'));
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
}
