// P1-08: コピーUI用の独立処理。API呼出し・保存・ブロック変更は行わない。
// context はホストが確定済み情報から組み立てるUI専用の形式であり、
// P-01/B-01 のレスポンス形式ではない。roles の欠落は「なし」と扱わない。
const allowedRoles = ['header', 'footer'];
const positiveId = value => Number.isSafeInteger(value) && value > 0;
const revision = value => Number.isSafeInteger(value) && value >= 0;
const record = value => value !== null && typeof value === 'object'
    && (Object.getPrototypeOf(value) === Object.prototype
        || Object.getPrototypeOf(value) === null);
const owns = (value, keys) => keys.every(key => Object.hasOwn(value, key));
const uniqueArray = (value, predicate) => Array.isArray(value)
    && Array.from(value).every(predicate)
    && new Set(value).size === value.length;
const validRoles = value => uniqueArray(value, role => allowedRoles.includes(role));

const reject = error => ({ ok: false, error, conflicts: [], candidate: null });

export function normalizeCommonCopyContext(context) {
    if (!record(context) || !owns(context, ['siteId', 'pages'])
        || !positiveId(context.siteId) || !Array.isArray(context.pages)) {
        return null;
    }
    const pages = [];
    const ids = new Set();

    for (const page of context.pages) {
        if (!record(page) || !owns(page, ['id', 'site_id', 'title', 'revision', 'roles'])
            || !positiveId(page.id) || page.site_id !== context.siteId
            || ids.has(page.id) || typeof page.title !== 'string'
            || !revision(page.revision) || !validRoles(page.roles)) {
            return null;
        }
        ids.add(page.id);
        pages.push({ id: page.id, site_id: page.site_id, title: page.title,
            revision: page.revision, roles: [...page.roles] });
    }

    return { siteId: context.siteId, pages };
}

// 確認済みのコピー候補を作るのみ。実送信直前には保存完了と
// 最新のrevision・role情報を確認し、選択と上書き確認を再評価すること。
export function prepareCommonCopySelection(context, selection) {
    const normalized = normalizeCommonCopyContext(context);
    if (!normalized) return reject('INVALID_CONTEXT');
    if (!record(selection)
        || !owns(selection, ['sourcePageId', 'roles', 'targetPageIds', 'overwrite'])
        || !positiveId(selection.sourcePageId)
        || !validRoles(selection.roles)
        || !uniqueArray(selection.targetPageIds, positiveId)
        || typeof selection.overwrite !== 'boolean') {
        return reject('INVALID_SELECTION');
    }

    const pages = new Map(normalized.pages.map(page => [page.id, page]));
    const source = pages.get(selection.sourcePageId);
    if (!source) return reject('SOURCE_NOT_FOUND');
    if (selection.roles.length === 0) return reject('NO_ROLES');
    if (!selection.roles.every(role => source.roles.includes(role))) {
        return reject('SOURCE_ROLE_MISSING');
    }
    if (selection.targetPageIds.length === 0) return reject('NO_TARGETS');
    if (selection.targetPageIds.includes(source.id)
        || !selection.targetPageIds.every(id => pages.has(id))) {
        return reject('INVALID_TARGET');
    }

    const targets = selection.targetPageIds.map(id => pages.get(id));
    const conflicts = targets.flatMap(page => {
        const roles = selection.roles.filter(role => page.roles.includes(role));
        return roles.length ? [{ pageId: page.id, roles }] : [];
    });

    if (conflicts.length && !selection.overwrite) {
        return { ok: false, error: 'OVERWRITE_CONFIRMATION_REQUIRED', conflicts, candidate: null };
    }

    // B-03設計と同名のフィールドだが、この候補をそのまま送信してはならない。
    // 不要なoverwrite指定は送信候補へ持ち込まない。
    return {
        ok: true, error: null, conflicts,
        candidate: {
            source_page_id: source.id,
            source_revision: source.revision,
            roles: [...selection.roles],
            targets: targets.map(page => ({ page_id: page.id, revision: page.revision })),
            overwrite: conflicts.length > 0 && selection.overwrite,
        },
    };
}
