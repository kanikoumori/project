// P1-09: 独立した公開候補の検証。保存・通信・公開状態の変更は行わない。
// context は確定済みの同一サイト情報をホストが投影するUI専用形式。
// PUB-01/P-01の応答そのものではない。実送信前の最新保存・再取得は後続結合。
const positiveId = value => Number.isSafeInteger(value) && value > 0;
const revision = value => Number.isSafeInteger(value) && value >= 0;
const record = value => value !== null && typeof value === 'object'
    && (Object.getPrototypeOf(value) === Object.prototype
        || Object.getPrototypeOf(value) === null);
const owns = (value, keys) => keys.every(key => Object.hasOwn(value, key));
const ids = value => Array.isArray(value) && Array.from(value).every(positiveId)
    && new Set(value).size === value.length;
const statuses = ['never_published', 'published', 'unpublished'];
const reject = error => ({ ok: false, error, candidate: null });

export function normalizePagePublishContext(context) {
    if (!record(context) || !owns(context, ['siteId', 'currentPageId', 'pages'])
        || !positiveId(context.siteId) || !positiveId(context.currentPageId)
        || !Array.isArray(context.pages)) return null;

    const seen = new Set();
    const pages = [];
    for (const page of context.pages) {
        if (!record(page) || !owns(page, ['id', 'site_id', 'title', 'revision'])
            || !positiveId(page.id) || page.site_id !== context.siteId || seen.has(page.id)
            || typeof page.title !== 'string' || !revision(page.revision)) return null;
        seen.add(page.id);
        // 旧statusやタイトルから公開状態を推測しない。
        const status = Object.hasOwn(page, 'publicationStatus')
            && statuses.includes(page.publicationStatus) ? page.publicationStatus : 'unknown';
        const changed = status === 'published' && Object.hasOwn(page, 'hasUnpublishedChanges')
            && typeof page.hasUnpublishedChanges === 'boolean' ? page.hasUnpublishedChanges : null;
        pages.push({ id: page.id, site_id: page.site_id, title: page.title,
            revision: page.revision, publicationStatus: status, hasUnpublishedChanges: changed });
    }
    if (!seen.has(context.currentPageId)) return null;
    return { siteId: context.siteId, currentPageId: context.currentPageId, pages };
}

// 候補は常に未確認のallow_broken_links=falseで開始する。
export function preparePagePublishSelection(context, selectedPageIds) {
    const data = normalizePagePublishContext(context);
    if (!data) return reject('INVALID_CONTEXT');
    if (!ids(selectedPageIds)) return reject('INVALID_SELECTION');
    if (!selectedPageIds.length) return reject('NO_TARGETS');
    if (!selectedPageIds.every(id => data.pages.some(page => page.id === id))) {
        return reject('INVALID_TARGET');
    }
    return {
        ok: true, error: null,
        candidate: {
            siteId: data.siteId,
            request: {
                pages: data.pages.filter(page => selectedPageIds.includes(page.id))
                    .map(page => ({ page_id: page.id, revision: page.revision })),
                allow_broken_links: false,
            },
        },
    };
}

function validCandidate(candidate) {
    if (!record(candidate) || !owns(candidate, ['siteId', 'request'])
        || !positiveId(candidate.siteId) || !record(candidate.request)) return false;
    const request = candidate.request;
    return owns(request, ['pages', 'allow_broken_links']) && typeof request.allow_broken_links === 'boolean'
        && Array.isArray(request.pages) && request.pages.length > 0
        && Array.from(request.pages).every(page => record(page)
            && owns(page, ['page_id', 'revision']) && positiveId(page.page_id) && revision(page.revision))
        && ids(request.pages.map(page => page.page_id));
}

function matchingSelection(first, second) {
    return first.siteId === second.siteId
        && first.request.pages.length === second.request.pages.length
        && first.request.pages.every((page, i) => page.page_id === second.request.pages[i].page_id
            && page.revision === second.request.pages[i].revision);
}

// 設計書に名前が明示された警告だけを扱う。他のコード/契約は確定後に追加する。
function normalizeWarnings(warnings, candidate) {
    if (!Array.isArray(warnings)) return null;
    const result = [];
    for (const warning of warnings) {
        if (!record(warning) || !owns(warning, ['code', 'block_id', 'target_page_id', 'target_page_title'])
            || warning.code !== 'UNPUBLISHED_INTERNAL_LINK'
            || !positiveId(warning.block_id) || !positiveId(warning.target_page_id)
            || typeof warning.target_page_title !== 'string'
            || candidate.request.pages.some(page => page.page_id === warning.target_page_id)) return null;
        result.push({ code: warning.code, block_id: warning.block_id,
            target_page_id: warning.target_page_id, target_page_title: warning.target_page_title });
    }
    return result;
}

const failed = error => ({ outcome: 'failed', error, warnings: [], pages: [] });

// response はHTTP状態とJSON本文をホストが渡す独立検証用の形式。
// 完全で一致した成功応答のみを分類し、UIの公開状態を直接書き換えない。
export function classifyPagePublishResponse(candidate, response) {
    if (!validCandidate(candidate) || !record(response) || !owns(response, ['status', 'body'])
        || !Number.isInteger(response.status) || !record(response.body)) return failed('INVALID_RESPONSE');
    const { status, body } = response;

    if (status === 409 && body.success === false && body.code === 'PUBLISH_CONFIRMATION_REQUIRED') {
        const warnings = normalizeWarnings(body.warnings, candidate);
        if (!owns(body, ['success', 'code', 'warnings']) || !warnings?.length
            || candidate.request.allow_broken_links) return failed('INVALID_CONFIRMATION');
        return { outcome: 'confirmation_required', error: null, warnings, pages: [] };
    }
    if (status !== 200) return failed(status === 409 ? 'CONFLICT' : 'PUBLISH_FAILED');

    if (!owns(body, ['success', 'published_count', 'pages', 'warnings'])
        || body.success !== true || body.published_count !== candidate.request.pages.length
        || !Array.isArray(body.pages) || body.pages.length !== body.published_count) {
        return failed('INVALID_RESPONSE');
    }
    const warnings = normalizeWarnings(body.warnings, candidate);
    if (!warnings || (warnings.length && !candidate.request.allow_broken_links)) return failed('INVALID_RESPONSE');

    const expected = new Map(candidate.request.pages.map(page => [page.page_id, page.revision]));
    const seen = new Set();
    const pages = [];
    const prefix = `/s/${candidate.siteId}/`;
    for (const page of body.pages) {
        if (!record(page) || !owns(page, ['page_id', 'status', 'source_revision', 'public_url'])
            || !expected.has(page.page_id) || seen.has(page.page_id)
            || page.status !== 'published' || page.source_revision !== expected.get(page.page_id)
            || typeof page.public_url !== 'string' || !page.public_url.startsWith(prefix)
            || !page.public_url.slice(prefix.length)
            || /[\\/?#\s]/.test(page.public_url.slice(prefix.length))) return failed('INVALID_RESPONSE');
        seen.add(page.page_id);
        // URL表示・遷移はこの処理の対象外。
        pages.push({ page_id: page.page_id, source_revision: page.source_revision });
    }
    return { outcome: 'published', error: null, warnings, pages };
}

// 明確な同意、409警告、同一の最新対象/revisionが揃ったときのみ再確認候補を返す。
// 実送信時には保存済み状態の保証、最新情報の取得とサーバーの全検証が別途必要。
export function confirmPagePublishWarnings(context, selectedPageIds, previous, response, accepted) {
    if (accepted !== true) return reject('CONFIRMATION_REQUIRED');
    if (classifyPagePublishResponse(previous, response).outcome !== 'confirmation_required') {
        return reject('INVALID_CONFIRMATION');
    }
    const next = preparePagePublishSelection(context, selectedPageIds);
    if (!next.ok) return next;
    if (!matchingSelection(previous, next.candidate)) return reject('SELECTION_CHANGED');
    return { ok: true, error: null,
        candidate: { ...next.candidate, request: { ...next.candidate.request, allow_broken_links: true } } };
}
