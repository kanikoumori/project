// P1-07: client-side validation for a proposed button link.
// No requests, navigation, DOM updates or persistence are performed here.
const rejected = error => ({ ok: false, link: null, warning: null, error });
const accepted = (link, warning = null) => ({ ok: true, link, warning, error: null });

function isRecord(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

function hasExactKeys(value, keys) {
    return Reflect.ownKeys(value).length === keys.length &&
        keys.every(key => Object.hasOwn(value, key));
}

function positiveId(value) {
    if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
        value = Number(value);
    }
    return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * Accept absolute HTTP(S) destinations only. Keep the trimmed input, not
 * a rewritten URL. Image/data URLs and relative routes are not button URLs.
 */
export function validateExternalButtonUrl(value) {
    if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) return null;
    const url = value.trim();
    if (!/^https?:\/\/[^/?#\s\\]/i.test(url) || /[\s\\]/u.test(url)) return null;

    try {
        const parsed = new URL(url);
        if (!['http:', 'https:'].includes(parsed.protocol) ||
            !parsed.hostname || parsed.username || parsed.password) {
            return null;
        }
        // Reject even an empty userinfo part, which URL may normalize away.
        const authority = url.slice(url.indexOf('://') + 3).split(/[/?#]/u, 1)[0];
        if (authority.includes('@')) return null;
        return url;
    } catch {
        return null;
    }
}

/**
 * The context must contain the raw authenticated same-site page list
 * from P-01. A missing or inconsistent list cannot authorize a new link.
 */
function validateInternalTarget(pageId, context) {
    if (!isRecord(context)) return rejected('PAGE_LIST_UNAVAILABLE');
    const siteId = positiveId(context.siteId);
    if (siteId === null || !Array.isArray(context.pages)) {
        return rejected('PAGE_LIST_UNAVAILABLE');
    }

    const seen = new Set();
    let target = null;
    for (const page of context.pages) {
        if (!isRecord(page) || !Object.hasOwn(page, 'id') ||
            !Object.hasOwn(page, 'site_id')) {
            return rejected('INVALID_PAGE_LIST');
        }
        const id = positiveId(page.id);
        const owner = positiveId(page.site_id);
        if (id === null || owner === null || seen.has(id)) {
            return rejected('INVALID_PAGE_LIST');
        }
        if (owner !== siteId) return rejected('FOREIGN_SITE_PAGE');
        seen.add(id);
        if (id === pageId) target = page;
    }

    if (!target) return rejected('PAGE_NOT_FOUND');

    // Only formal publication.status is authoritative. Never infer it from
    // legacy status, slug or a URL. Never put a public URL into the link data.
    const publication = Object.hasOwn(target, 'publication') ? target.publication : null;
    const status = isRecord(publication) && Object.hasOwn(publication, 'status')
        ? publication.status : null;
    const warning = status === 'published' ? null
        : ['never_published', 'unpublished'].includes(status)
            ? 'UNPUBLISHED_TARGET' : 'PUBLICATION_STATUS_UNKNOWN';

    return accepted({ type: 'internal', page_id: pageId }, warning);
}

/**
 * Validate a new candidate against the documented link shape. This returns
 * a fresh object for UI use only; the save/API contract is not modified.
 * Warnings are client-side status codes, not server API response codes.
 */
export function validateButtonLink(candidate, context) {
    if (!isRecord(candidate) || !Object.hasOwn(candidate, 'type')) {
        return rejected('INVALID_LINK');
    }

    switch (candidate.type) {
        case 'none':
            return hasExactKeys(candidate, ['type'])
                ? accepted({ type: 'none' }) : rejected('INVALID_LINK');

        case 'external': {
            if (!hasExactKeys(candidate, ['type', 'url'])) return rejected('INVALID_LINK');
            const url = validateExternalButtonUrl(candidate.url);
            return url === null
                ? rejected('INVALID_EXTERNAL_URL') : accepted({ type: 'external', url });
        }

        case 'internal': {
            if (!hasExactKeys(candidate, ['type', 'page_id'])) return rejected('INVALID_LINK');
            // The proposed JSON stores a numeric ID, not the string from a select element.
            const id = candidate.page_id;
            if (!Number.isSafeInteger(id) || id <= 0) return rejected('INVALID_PAGE_ID');
            return validateInternalTarget(id, context);
        }

        default:
            return rejected('INVALID_LINK_TYPE');
    }
}
