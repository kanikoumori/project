import { resolveDeviceStyles } from './DeviceStyleResolver.js';

// Independent profile editing; the caller owns trusted field rules and persistence.
function checkedMode(device) {
    if (device !== 'desktop' && device !== 'mobile') throw new TypeError('Invalid device');
}

function checkedPath(path, rules) {
    if (!Array.isArray(path) || path.length === 0) throw new TypeError('Invalid style path');
    let rule = rules;
    const keys = [];
    for (let i = 0; i < path.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(path, String(i));
        const key = descriptor?.value;
        if (!descriptor?.enumerable || typeof key !== 'string' ||
            ['__proto__', 'constructor', 'prototype'].includes(key) ||
            !rule || typeof rule !== 'object' || Array.isArray(rule) ||
            !Object.hasOwn(rule, key)) throw new TypeError('Invalid style path');
        keys.push(key);
        rule = rule[key];
    }
    // Arrays are edited as a whole; nested objects are edited by individual leaf.
    if (typeof rule !== 'function' && !Array.isArray(rule)) {
        throw new TypeError('Style path must identify a leaf');
    }
    return keys;
}

function snapshot(desktop, mobile, rules) {
    return {
        desktop: resolveDeviceStyles(desktop, {}, 'desktop', rules),
        mobile: resolveDeviceStyles(mobile, {}, 'desktop', rules)
    };
}

function lookup(profile, keys) {
    let node = profile;
    for (const key of keys) {
        if (!Object.hasOwn(node, key)) return { present: false, value: undefined };
        node = node[key];
    }
    return { present: true, value: node };
}

/** Read a single field, distinguishing an explicit override from an inherited value. */
export function readDeviceStyle(desktop, mobile, device, path, rules) {
    checkedMode(device);
    const keys = checkedPath(path, rules);
    const profiles = snapshot(desktop, mobile, rules);
    if (device === 'mobile') {
        const entry = lookup(profiles.mobile, keys);
        if (entry.present) return { source: 'mobile', value: entry.value };
    }
    const entry = lookup(profiles.desktop, keys);
    return { source: entry.present ? 'desktop' : 'unset', value: entry.value };
}

/** Set a leaf in one profile only, validating before returning independent profiles. */
export function setDeviceStyle(desktop, mobile, device, path, value, rules) {
    checkedMode(device);
    const keys = checkedPath(path, rules);
    const profiles = snapshot(desktop, mobile, rules);
    let node = profiles[device];
    for (const key of keys.slice(0, -1)) {
        if (!Object.hasOwn(node, key)) node[key] = {};
        node = node[key];
    }
    node[keys.at(-1)] = value;
    profiles[device] = resolveDeviceStyles(profiles[device], {}, 'desktop', rules);
    return profiles;
}

/** Delete the mobile leaf only. Empty override ancestors created by deletion are pruned. */
export function resetMobileStyle(desktop, mobile, path, rules) {
    const keys = checkedPath(path, rules);
    const profiles = snapshot(desktop, mobile, rules);
    if (!lookup(profiles.mobile, keys).present) return profiles;

    let node = profiles.mobile;
    const ancestors = [];
    for (const key of keys.slice(0, -1)) {
        ancestors.push([node, key]);
        node = node[key];
    }
    delete node[keys.at(-1)];
    for (const [parent, key] of ancestors.reverse()) {
        if (Object.keys(parent[key]).length !== 0) break;
        delete parent[key];
    }
    return profiles;
}
