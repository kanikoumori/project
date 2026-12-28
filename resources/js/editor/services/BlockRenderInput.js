import { resolveDeviceStyles } from './DeviceStyleResolver.js';

// Pure input preparation for a future shared renderer. It neither migrates
// legacy blocks nor writes the save/public JSON. Type-specific data and style
// contracts must be supplied by trusted callers after V03 is agreed.
export const BLOCK_RENDER_TYPES = Object.freeze([
    'heading', 'text', 'list', 'image', 'button', 'divider',
    'table', 'embed', 'form', 'container'
]);

const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
const roles = new Set(['normal', 'header', 'footer']);
const settingsKeys = new Set(['schemaVersion', 'desktop', 'mobile', 'role']);
const isRecord = value => value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));

function invalid(path) {
    throw new TypeError('Invalid block render input: ' + path);
}

// Reject non-JSON properties without ever invoking a getter. In particular,
// never copy inherited properties or keys that can poison an ordinary object.
function ownFields(value, path) {
    if (!isRecord(value)) invalid(path);
    const fields = {};
    for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== 'string' || forbidden.has(key)) invalid(path);
        const d = Object.getOwnPropertyDescriptor(value, key);
        if (!d.enumerable || !Object.hasOwn(d, 'value')) invalid(path + '.' + key);
        fields[key] = d.value;
    }
    return fields;
}

function cloneJSON(value, path, ancestors = new Set()) {
    if (value === null || typeof value === 'string' ||
        typeof value === 'boolean' || Number.isFinite(value)) return value;
    if (typeof value !== 'object' || ancestors.has(value)) invalid(path);
    ancestors.add(value);
    try {
        if (Array.isArray(value)) {
            if (Object.getPrototypeOf(value) !== Array.prototype ||
                Reflect.ownKeys(value).length !== value.length + 1) invalid(path);
            const copy = [];
            for (let i = 0; i < value.length; i++) {
                const d = Object.getOwnPropertyDescriptor(value, String(i));
                if (!d?.enumerable || !Object.hasOwn(d, 'value')) invalid(path + '[' + i + ']');
                copy.push(cloneJSON(d.value, path + '[' + i + ']', ancestors));
            }
            return copy;
        }
        const copy = {};
        for (const [key, item] of Object.entries(ownFields(value, path))) {
            copy[key] = cloneJSON(item, path + '.' + key, ancestors);
        }
        return copy;
    } finally {
        ancestors.delete(value);
    }
}

/** Only for a real CSS viewport width; editor/preview use their selected mode. */
export function deviceForViewport(width) {
    if (typeof width !== 'number' || !Number.isFinite(width) || width < 0) invalid('viewport');
    return width < 768 ? 'mobile' : 'desktop';
}

/**
 * Project a new-format block to detached, device-specific render input.
 * contracts[type] is trusted code:
 * - validateData(data) returns true for the type's agreed shared content.
 * - styleRulesForData(data) returns rules for DeviceStyleResolver.
 * No type-specific defaults/migration rules are invented here.
 * Identity, parent/order and request metadata remain owned by the caller.
 * Output is not a save payload, public snapshot, HTML or CSS.
 */
export function prepareBlockRenderInput(block, device, contracts) {
    if (device !== 'desktop' && device !== 'mobile') invalid('device');
    const source = ownFields(block, 'block');
    const type = source.type;
    if (!BLOCK_RENDER_TYPES.includes(type)) invalid('block.type');
    if (!Object.hasOwn(source, 'data') || !Object.hasOwn(source, 'settings')) invalid('block.structure');

    const settings = ownFields(source.settings, 'settings');
    if (Object.keys(settings).some(key => !settingsKeys.has(key))) invalid('settings.keys');
    if (settings.schemaVersion !== 1 ||
        !Object.hasOwn(settings, 'desktop') || !Object.hasOwn(settings, 'mobile')) {
        invalid('settings.version/profiles');
    }
    const hasRole = Object.hasOwn(settings, 'role');
    if (hasRole && (type !== 'container' || !roles.has(settings.role))) invalid('settings.role');

    if (!isRecord(source.data)) invalid('data');
    const data = cloneJSON(source.data, 'data');
    if (Object.hasOwn(data, 'style') ||
        (type === 'image' && Object.hasOwn(data, 'src')) ||
        (type === 'button' && Object.hasOwn(data, 'url')) ||
        (type === 'form' && Object.hasOwn(data, 'value'))) invalid('data.legacy');

    const typeContracts = ownFields(contracts, 'contracts');
    if (!Object.hasOwn(typeContracts, type)) invalid('contract.' + type);
    const contract = ownFields(typeContracts[type], 'contract.' + type);
    if (typeof contract.validateData !== 'function' ||
        typeof contract.styleRulesForData !== 'function') invalid('contract.functions');

    // Validators and rule factories receive detached data, not the block to be
    // rendered. A caller's accidental mutation cannot alter the projected data.
    if (contract.validateData(cloneJSON(data, 'validation')) !== true) invalid('data.contract');
    const rules = contract.styleRulesForData(cloneJSON(data, 'rules'));
    const style = resolveDeviceStyles(settings.desktop, settings.mobile, device, rules);
    return { type, data, style, ...(hasRole ? { role: settings.role } : {}) };
}
