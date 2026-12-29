import { createButtonLinkControls } from './ButtonLinkControls.js';
import { validateButtonLink } from './ButtonLinkValidator.js';

function positiveId(value) {
    if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) value = Number(value);
    if (!Number.isSafeInteger(value) || value <= 0) throw new TypeError('Invalid page or site ID');
    return value;
}

// P-01 is an authenticated read only. Do not infer publication from legacy
// status, slugs or URLs. Retain only fields needed for the link candidate.
export function normalizeButtonLinkPageContext(payload, siteId, currentPageId) {
    const site = positiveId(siteId);
    const current = positiveId(currentPageId);
    if (!Array.isArray(payload)) throw new TypeError('Invalid page list');

    const seen = new Set();
    const pages = Array.from(payload, page => {
        if (!page || typeof page !== 'object' || Array.isArray(page) ||
            !Object.hasOwn(page, 'id') || !Object.hasOwn(page, 'site_id') ||
            !Object.hasOwn(page, 'title') || !Object.hasOwn(page, 'is_home') ||
            positiveId(page.site_id) !== site || typeof page.title !== 'string' ||
            !page.title.trim() || typeof page.is_home !== 'boolean') {
            throw new TypeError('Invalid page');
        }
        const id = positiveId(page.id);
        if (seen.has(id)) throw new TypeError('Duplicate page');
        seen.add(id);

        const status = Object.hasOwn(page, 'publication') &&
            page.publication && typeof page.publication === 'object' &&
            Object.hasOwn(page.publication, 'status') ? page.publication.status : null;
        return {
            id,
            site_id: site,
            title: page.title,
            ...(['published', 'never_published', 'unpublished'].includes(status)
                ? { publication: { status } } : {}),
        };
    });
    if (!seen.has(current)) throw new TypeError('Current page not found');
    return { siteId: site, pages };
}

export async function fetchButtonLinkPageContext(siteId, currentPageId, {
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
    return normalizeButtonLinkPageContext(await response.json(), site, current);
}

function sameIdentity(a, b) {
    return a !== null && b !== null && a.siteId === b.siteId && a.currentPageId === b.currentPageId;
}

// Read the server-rendered identifiers and cross-check the actual canvas.
function readIdentity(document) {
    try {
        const menu = document.getElementById('editor-page-menu');
        const canvas = document.getElementById('canvas');
        const siteId = positiveId(menu?.dataset.siteId);
        const currentPageId = positiveId(menu?.dataset.currentPageId);
        if (positiveId(canvas?.dataset.pageId) !== currentPageId) return null;
        return { siteId, currentPageId };
    } catch {
        return null;
    }
}

/**
 * Connect the approved controls to a selected button's property panel.
 * This is a candidate review, not a new URL editor or storage format.
 * Never write to the block, href, history, dirty state, or a change API.
 */
export function mountButtonLinkReview(host, {
    readLegacyUrl, isCurrent, fetchImpl = globalThis.fetch,
}) {
    const document = host.ownerDocument;
    const make = (tag, text) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        return el;
    };

    let disposed = false;
    let generation = 0;
    let pending = null;
    const cancel = () => {
        pending?.abort();
        pending = null;
    };

    function reset() {
        cancel();
        if (disposed || !isCurrent()) return;

        const version = ++generation;
        const legacy = readLegacyUrl();
        // A legacy URL is only a literal review input. It might be invalid;
        // do not rewrite it or guess an internal page ID.
        const initialLink = typeof legacy === 'string' && legacy !== ''
            ? { type: 'external', url: legacy } : { type: 'none' };
        const notice = make('p', '新リンク設定は確認のみです。下の候補は保存・履歴・公開に反映されません。ブロックの選び直し・従来URL変更・再読み込みで解除されます。');
        notice.className = 'button-link-review-notice';
        const load = make('button', 'サイト内ページ一覧を取得');
        load.type = 'button';
        const listStatus = make('p', 'サイト内ページを選ぶ場合は一覧を取得してください。');
        listStatus.setAttribute('role', 'status');
        const result = make('p', '候補未確認');
        result.setAttribute('role', 'status');
        let context = null;
        let contextIdentity = null;

        const clearResult = () => {
            result.textContent = '候補未確認';
        };
        // After a history restore or removal the old panel may briefly remain.
        // Never allow that detached selection to confirm or start a request.
        const current = () => {
            if (disposed || generation !== version) return false;
            if (isCurrent()) return true;
            cancel();
            clearResult();
            controls.root.disabled = true;
            load.disabled = true;
            listStatus.textContent = 'ボタンを選び直してください。';
            return false;
        };
        const controls = createButtonLinkControls({
            document, initialLink, onApply(link) {
                if (!current()) return;
                if (link.type === 'internal' &&
                    !sameIdentity(contextIdentity, readIdentity(document))) {
                    context = null;
                    contextIdentity = null;
                    controls.setPageContext(null);
                    clearResult();
                    listStatus.textContent = 'ページ情報が変わりました。一覧を取得し直してください。';
                    return;
                }
                const checked = validateButtonLink(link, context);
                if (!checked.ok) {
                    clearResult();
                    return;
                }
                const candidate = checked.link;
                const description = candidate.type === 'none' ? 'リンクなし'
                    : candidate.type === 'external' ? '外部URL：' + candidate.url
                        : 'サイト内ページ：' + context.pages.find(page => page.id === candidate.page_id).title +
                            ' (ID: ' + candidate.page_id + ')';
                result.textContent = '確認済み候補（未保存）：' + description;
            },
        });
        controls.root.querySelector('button').textContent = '候補を確認';
        for (const event of ['input', 'change']) {
            controls.root.addEventListener(event, () => {
                if (current()) clearResult();
            });
        }

        if (readIdentity(document) === null) {
            load.disabled = true;
            listStatus.textContent = 'ページ情報を確認できないため、サイト内ページを取得できません。';
        }
        load.addEventListener('click', async () => {
            if (!current() || pending) return;
            const identity = readIdentity(document);
            cancel();
            context = null;
            contextIdentity = null;
            controls.setPageContext(null);
            clearResult();
            if (identity === null) {
                listStatus.textContent = 'ページ情報を確認できません。';
                return;
            }

            const controller = new AbortController();
            pending = controller;
            load.disabled = true;
            listStatus.textContent = 'ページ一覧を読み込み中…';
            try {
                const next = await fetchButtonLinkPageContext(identity.siteId, identity.currentPageId, {
                    fetchImpl, signal: controller.signal,
                });
                if (!current() || pending !== controller || controller.signal.aborted) return;
                if (!sameIdentity(identity, readIdentity(document))) {
                    listStatus.textContent = 'ページ情報が変わりました。一覧を取得し直してください。';
                    return;
                }
                context = next;
                contextIdentity = identity;
                controls.setPageContext(context);
                listStatus.textContent = `${context.pages.length}ページを取得しました。`;
            } catch {
                if (!current() || pending !== controller || controller.signal.aborted) return;
                context = null;
                contextIdentity = null;
                controls.setPageContext(null);
                listStatus.textContent = 'ページ一覧を取得できませんでした。再取得してください。';
            } finally {
                if (pending === controller) {
                    pending = null;
                    if (current()) {
                        load.disabled = false;
                        load.textContent = 'サイト内ページ一覧を再取得';
                    }
                }
            }
        });
        host.replaceChildren(notice, load, listStatus, controls.root, result);
    }

    reset();
    return {
        reset,
        dispose() {
            if (disposed) return;
            disposed = true;
            cancel();
            host.replaceChildren();
        },
    };
}
