// Pure style resolution. Callers supply trusted, type-specific validation rules.
// This module does not choose defaults, accept the full block JSON, or save data.
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
const isRecord = value => value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));

function invalid(path) {
    throw new TypeError('Invalid device style: ' + path);
}

function copyRecord(value, rules, path) {
    if (!isRecord(value) || !isRecord(rules)) invalid(path);
    const copy = {};
    for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== 'string' || forbidden.has(key) || !Object.hasOwn(rules, key)) {
            invalid(path);
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalid(path);
        copy[key] = copyValue(descriptor.value, rules[key], path + '.' + key);
    }
    return copy;
}

function copyValue(value, rule, path) {
    if (typeof rule === 'function') {
        // Leaf validators may explicitly allow null; never accept arbitrary objects.
        const scalar = value === null || typeof value === 'string' ||
            typeof value === 'boolean' || Number.isFinite(value);
        if (!scalar || !rule(value)) invalid(path);
        return value;
    }
    if (Array.isArray(rule)) {
        // One trusted item rule. Reject holes, accessors and extra properties.
        if (rule.length !== 1 || !Array.isArray(value) ||
            Object.getPrototypeOf(value) !== Array.prototype ||
            Reflect.ownKeys(value).length !== value.length + 1) invalid(path);
        const copy = [];
        for (let i = 0; i < value.length; i++) {
            const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
            if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) invalid(path);
            copy.push(copyValue(descriptor.value, rule[0], path + '[' + i + ']'));
        }
        return copy;
    }
    return copyRecord(value, rule, path);
}

function merge(base, override) {
    for (const [key, value] of Object.entries(override)) {
        base[key] = Object.hasOwn(base, key) && isRecord(base[key]) && isRecord(value)
            ? merge(base[key], value)
            : value;
    }
    return base;
}

/**
 * Resolve independent style profiles. Omitted mobile keys inherit desktop values;
 * objects merge recursively, arrays replace. Both inputs are validated and cloned.
 * Rules are trusted code: a predicate, nested record, or one-item array of rules.
 */
export function resolveDeviceStyles(desktop, mobile, device, rules) {
    if (device !== 'desktop' && device !== 'mobile') invalid('device');
    const base = copyRecord(desktop, rules, 'desktop');
    const override = copyRecord(mobile, rules, 'mobile');
    return device === 'mobile' ? merge(base, override) : base;
}
