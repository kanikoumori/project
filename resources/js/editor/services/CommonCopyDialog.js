import { createCommonCopyControls } from './CommonCopyControls.js';

// MD-10 の読取専用接続。P-01 はページの存在確認に限って使用する。
// role/revision と保存完了の正式結合前にコピー候補を生成しない。
const initialized = new WeakSet();

function positiveId(value) {
    if (typeof value !== 'number' &&
        (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) {
        throw new TypeError('Invalid ID');
    }
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) throw new TypeError('Invalid ID');
    return id;
}

export function normalizeCommonCopyPages(payload, siteId, currentPageId) {
    const site = positiveId(siteId);
    const current = positiveId(currentPageId);
    if (!Array.isArray(payload)) throw new TypeError('Invalid page list');
    const ids = new Set();
    const pages = payload.map(page => {
        if (!page || typeof page !== 'object' || Array.isArray(page) ||
            positiveId(page.site_id) !== site || typeof page.title !== 'string' ||
            !page.title.trim()) throw new TypeError('Invalid page');
        const id = positiveId(page.id);
        if (ids.has(id)) throw new TypeError('Duplicate page ID');
        ids.add(id);
        return { id, title: page.title, isCurrent: id === current };
    });
    if (!ids.has(current)) throw new TypeError('Current page not found');
    return pages;
}

export async function fetchCommonCopyPages(siteId, currentPageId, {
    fetchImpl = globalThis.fetch, signal,
} = {}) {
    const site = positiveId(siteId);
    const current = positiveId(currentPageId);
    const response = await fetchImpl(`/sites/${site}/pages`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal,
    });
    if (!response.ok || response.status !== 200) throw new Error('Page list request failed');
    return normalizeCommonCopyPages(await response.json(), site, current);
}

export function initializeCommonCopyDialog(dialog, trigger, {
    fetchPages = fetchCommonCopyPages,
} = {}) {
    if (!dialog || !trigger || initialized.has(dialog) ||
        typeof dialog.showModal !== 'function' || typeof dialog.close !== 'function') return false;
    const doc = dialog.ownerDocument;
    const title = dialog.querySelector('[data-copy-title]');
    const status = dialog.querySelector('[data-copy-status]');
    const list = dialog.querySelector('[data-copy-pages]');
    const controls = dialog.querySelector('[data-copy-controls]');
    const retry = dialog.querySelector('[data-copy-retry]');
    const close = dialog.querySelector('[data-copy-close]');
    if (!title || !status || !list || !controls || !retry || !close || !doc) return false;

    let site, current;
    try {
        site = positiveId(dialog.dataset.siteId);
        current = positiveId(dialog.dataset.currentPageId);
    } catch { return false; }

    let active = null;
    let view = null;
    function clear() {
        active?.abort();
        active = null;
        view?.dispose();
        view = null;
        controls.replaceChildren();
        list.replaceChildren();
        list.hidden = true;
        list.setAttribute('aria-busy', 'false');
        retry.hidden = true;
        status.textContent = '';
    }
    async function refresh() {
        if (!dialog.open) return;
        active?.abort();
        const request = new AbortController();
        active = request;
        list.replaceChildren();
        list.hidden = true;
        retry.hidden = true;
        list.setAttribute('aria-busy', 'true');
        status.textContent = 'サイト内ページを読み込み中…';
        try {
            const pages = await fetchPages(site, current, { signal: request.signal });
            if (active !== request || !dialog.open) return;
            const items = pages.map(page => {
                const li = doc.createElement('li');
                li.textContent = `${page.title}（ID: ${page.id}）${page.isCurrent ? ' ／ 編集中' : ''}`;
                if (page.isCurrent) li.setAttribute('aria-current', 'page');
                return li;
            });
            list.replaceChildren(...items);
            list.hidden = false;
            status.textContent = `${pages.length}ページを取得しました（確認のみ）。`;
        } catch {
            if (active !== request || !dialog.open || request.signal.aborted) return;
            list.replaceChildren();
            list.hidden = true;
            status.textContent = 'サイト内ページを取得できませんでした。';
            retry.hidden = false;
        } finally {
            if (active === request) {
                active = null;
                list.setAttribute('aria-busy', 'false');
            }
        }
    }
    function finish() {
        clear();
        trigger.focus();
    }
    function dismiss() {
        if (!dialog.open) return;
        dialog.close();
        finish();
    }
    trigger.addEventListener('click', () => {
        if (dialog.open) return;
        clear();
        // P-01 の一覧を役割・revision付きの文脈へ偽変換しない。
        view = createCommonCopyControls({ document: doc, context: null });
        view.root.disabled = true;
        controls.append(view.root);
        try { dialog.showModal(); }
        catch { clear(); return; }
        title.focus();
        void refresh();
    });
    retry.addEventListener('click', () => { void refresh(); });
    close.addEventListener('click', dismiss);
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        dismiss();
    });
    dialog.addEventListener('close', () => {
        // close イベントが遅延して再オープン後に届いても新しい状態は破棄しない。
        if (!dialog.open && (view || active)) finish();
    });
    // ダイアログ内のキー操作を既存エディタの document-level 編集操作に伝えない。
    // preventDefault は行わず、ネイティブの Tab/Escape 等を維持する。
    dialog.addEventListener('keydown', event => event.stopPropagation());
    initialized.add(dialog);
    trigger.hidden = false;
    return true;
}
