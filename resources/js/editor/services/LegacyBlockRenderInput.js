import { prepareBlockRenderInput } from './BlockRenderInput.js';

// P1-02: review-only legacy -> schemaVersion 1 render candidates.
// Do not use this module as a persisted migration or a B-02 payload builder.
// Unconfirmed mappings fail closed. Existing IDs/order stay with the caller.
const supported = new Set(['heading', 'text', 'list', 'divider', 'embed', 'container']);
const unsafe = new Set(['__proto__', 'constructor', 'prototype']);
const metadata = new Set([
    'id', 'page_id', 'parent_id', 'sort_order', 'created_at', 'updated_at',
    'clientKey', 'parentClientKey', 'sortOrder'
]);
const booleanKeys = new Set([
    'bold', 'italic', 'underline', 'strike', 'hrEnabled',
    'listBold', 'listItalic', 'listUnderline', 'listStrike'
]);
const numericKeys = new Set([
    'fontSize', 'lineHeight', 'hrThickness', 'hrMargin', 'listFontSize',
    'dividerThickness', 'dividerMargin', 'embedWidth', 'embedHeight', 'gap'
]);
const record = value => value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));
const own = (value, key) => Object.hasOwn(value, key);
const invalid = path => { throw new TypeError('Legacy render conversion requires review: ' + path); };

// Clone JSON without reading accessors, coercing types or losing unknown fields.
function clone(value, path, active = new Set()) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
        Number.isFinite(value)) return value;
    if (typeof value !== 'object' || active.has(value)) invalid(path);
    active.add(value);
    try {
        const array = Array.isArray(value);
        if (array ? Object.getPrototypeOf(value) !== Array.prototype ||
            Reflect.ownKeys(value).length !== value.length + 1 : !record(value)) invalid(path);
        const result = array ? [] : {};
        const keys = array ? Array.from({ length: value.length }, (_, i) => String(i)) :
            Reflect.ownKeys(value);
        for (const key of keys) {
            if (typeof key !== 'string' || unsafe.has(key)) invalid(path);
            const d = Object.getOwnPropertyDescriptor(value, key);
            if (!d?.enumerable || !own(d, 'value')) invalid(path + '.' + key);
            result[key] = clone(d.value, path + '.' + key, active);
        }
        return result;
    } finally {
        active.delete(value);
    }
}

function decimal(value, path) {
    if (typeof value === 'string') {
        // Old controls save plain decimal strings, not arbitrary CSS or JS numbers.
        if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) invalid(path);
        const n = Number(value);
        if (n === 0 && /[1-9]/.test(value)) invalid(path);
        value = n;
    }
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) invalid(path);
    return value;
}

function scalarStyle(style) {
    if (!record(style)) invalid('data.style');
    const desktop = {};
    for (const [key, value] of Object.entries(style)) {
        let typed = value;
        if (booleanKeys.has(key)) {
            if (value === 'true' || value === 'false') typed = value === 'true';
            else if (typeof value !== 'boolean') invalid('data.style.' + key);
        } else if (numericKeys.has(key)) {
            typed = decimal(value, 'data.style.' + key);
        } else if (key === 'letterSpacing') {
            if (typeof value !== 'string' || !value.endsWith('px')) invalid('data.style.letterSpacing');
            typed = decimal(value.slice(0, -2), 'data.style.letterSpacing');
        }
        // The existing type-specific contract rejects unsupported fields (including
        // height and unapproved ranges). No key is deleted or replaced by a default.
        desktop[key] = typed;
    }
    return desktop;
}

function emptyLegacy(value) {
    // PHP Eloquent array casts may return [] for an empty JSON object.
    // This is only a legacy read-boundary representation, not a new save format.
    return value === null || (Array.isArray(value) && value.length === 0) ||
        (record(value) && Object.keys(value).length === 0);
}

function confirmMetadata(block) {
    for (const key of Object.keys(block)) {
        if (['type', 'data', 'settings'].includes(key)) continue;
        if (!metadata.has(key)) invalid('block.' + key);
        const value = block[key];
        if (['id', 'page_id', 'parent_id'].includes(key)) {
            if (key === 'parent_id' && value === null) continue;
            if (!Number.isSafeInteger(value) || value <= 0) invalid('block.' + key);
        } else if (['sort_order', 'sortOrder'].includes(key)) {
            if (!Number.isSafeInteger(value) || value < 0) invalid('block.' + key);
        } else if (['clientKey', 'parentClientKey'].includes(key)) {
            if (key === 'parentClientKey' && value === null) continue;
            if (typeof value !== 'string' || !value.trim()) invalid('block.' + key);
        } else if (value !== null && typeof value !== 'string') invalid('block.' + key);
    }
}

function convert(block, contracts) {
    if (!record(block) || !supported.has(block.type) || !own(block, 'data')) invalid('block.type/data');
    confirmMetadata(block);

    let data = block.data;
    let desktop, role;
    const legacySettings = own(block, 'settings') ? block.settings : null;
    if (block.type === 'container') {
        if (!emptyLegacy(data) || data === null) invalid('container.data');
        data = {};
        if (emptyLegacy(legacySettings)) desktop = {};
        else {
            if (!record(legacySettings)) invalid('container.settings');
            desktop = {};
            for (const [key, value] of Object.entries(legacySettings)) {
                switch (key) {
                    case 'direction': desktop.direction = value; break;
                    case 'gap': desktop.gap = decimal(value, 'container.gap'); break;
                    case 'role': role = value; break;
                    default: invalid('container.settings.' + key);
                }
            }
        }
    } else {
        if (!record(data) || !emptyLegacy(legacySettings)) invalid('block.data/settings');
        const { style = {}, ...shared } = data;
        data = shared;
        desktop = scalarStyle(style);
    }
    const candidate = {
        ...block, data, settings: {
            schemaVersion: 1, desktop, mobile: {},
            ...(role === undefined ? {} : { role })
        }
    };
    // Validate through the already integrated render input and caller-provided
    // type policy. The empty mobile profile inherits the desktop profile.
    prepareBlockRenderInput(candidate, 'desktop', contracts);
    return candidate;
}

export function convertLegacyBlockForRender(input, contracts) {
    return convert(clone(input, 'block'), contracts);
}

// Atomic *candidate preparation*, not a DB operation or hierarchy validator.
// Preserve source ordering; any unsupported block rejects the whole candidate.
export function convertLegacyBlocksForRender(input, contracts) {
    const blocks = clone(input, 'blocks');
    if (!Array.isArray(blocks)) invalid('blocks');
    return blocks.map((block, index) => {
        try {
            return convert(block, contracts);
        } catch (error) {
            if (!(error instanceof TypeError)) throw error;
            throw new TypeError('blocks[' + index + ']: ' + error.message, { cause: error });
        }
    });
}
