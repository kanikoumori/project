import { resolveDeviceStyles } from './DeviceStyleResolver.js';
import { readDeviceStyle, setDeviceStyle, resetMobileStyle } from './DeviceStyleEditor.js';

// Isolated edit-session model only. Not the persisted block JSON or a submission contract.
// The host supplies stable IDs. V07 limits/UUID format and public validation remain separate.
export const FORM_FIELD_TYPES = Object.freeze([
    'text', 'email', 'textarea', 'radio', 'checkbox', 'select', 'tel', 'number'
]);
export const MAX_FORM_FIELDS = 30;
const textTypes = new Set(['text', 'email', 'textarea', 'tel']);
const choiceTypes = new Set(['radio', 'checkbox', 'select']);
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
const metadata = ['name', 'submitLabel', 'successMessage'];
const common = ['id', 'type', 'label', 'required'];

function invalid(message) { throw new TypeError('Invalid form draft: ' + message); }
function record(value, keys) {
    if (value === null || typeof value !== 'object' ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(value))) invalid('record');
    const copy = {};
    for (const key of Reflect.ownKeys(value)) {
        const d = Object.getOwnPropertyDescriptor(value, key);
        if (typeof key !== 'string' || forbidden.has(key) || !keys.includes(key) ||
            !d.enumerable || !Object.hasOwn(d, 'value')) invalid('unexpected property');
        copy[key] = d.value;
    }
    return copy;
}
function array(value, limit = Infinity) {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
        value.length > limit || Reflect.ownKeys(value).length !== value.length + 1) invalid('array');
    return Array.from({ length: value.length }, (_, i) => {
        const d = Object.getOwnPropertyDescriptor(value, String(i));
        if (!d?.enumerable || !Object.hasOwn(d, 'value')) invalid('array item');
        return d.value;
    });
}
function string(value) {
    if (typeof value !== 'string') invalid('text');
    return value;
}
function identifier(value) {
    if (typeof value !== 'string' || !value || value.trim() !== value ||
        forbidden.has(value) || /[\u0000-\u001f\u007f]/u.test(value)) invalid('ID');
    return value;
}
function unique(value, seen) {
    const id = identifier(value);
    if (seen.has(id)) invalid('duplicate ID');
    seen.add(id);
    return id;
}
function attributes(type) {
    if (textTypes.has(type)) return ['placeholder', 'maxLength'];
    if (choiceTypes.has(type)) return ['options'];
    if (type === 'number') return ['min', 'max'];
    invalid('field type');
}
function option(value, seen) {
    const o = record(value, ['id', 'label']);
    return { id: unique(o.id, seen), label: string(o.label) };
}
function field(value, seen) {
    // Inspect type as a data descriptor, without executing a supplied accessor.
    const type = value && Object.getOwnPropertyDescriptor(value, 'type')?.value;
    const f = record(value, [...common, ...attributes(type)]);
    const result = { id: unique(f.id, seen), type, label: string(f.label), required: f.required };
    if (typeof f.required !== 'boolean') invalid('required');
    if (textTypes.has(type)) {
        if (Object.hasOwn(f, 'placeholder')) result.placeholder = string(f.placeholder);
        if (Object.hasOwn(f, 'maxLength')) {
            if (!Number.isSafeInteger(f.maxLength) || f.maxLength < 0) invalid('maxLength');
            result.maxLength = f.maxLength;
        }
    } else if (choiceTypes.has(type)) {
        result.options = array(f.options).map(o => option(o, seen)); // empty allowed while editing
    } else {
        for (const key of ['min', 'max']) {
            if (Object.hasOwn(f, key)) {
                if (!Number.isFinite(f[key])) invalid(key);
                result[key] = f[key];
            }
        }
        if (Object.hasOwn(result, 'min') && Object.hasOwn(result, 'max') &&
            result.min > result.max) invalid('number range');
    }
    return result;
}
function spanRules(fields) {
    const span = value => value === 1 || value === 2;
    return { fieldSpans: Object.fromEntries(fields.map(f => [f.id, span])) };
}
function normalize(value) {
    const v = record(value, ['formId', ...metadata, 'fields', 'desktop', 'mobile']);
    const seen = new Set();
    const result = { formId: unique(v.formId, seen) };
    for (const key of metadata) result[key] = string(v[key]);
    result.fields = array(v.fields, MAX_FORM_FIELDS).map(f => field(f, seen));
    const rules = spanRules(result.fields);
    result.desktop = resolveDeviceStyles(v.desktop, {}, 'desktop', rules);
    result.mobile = resolveDeviceStyles(v.mobile, {}, 'desktop', rules);
    return { result, seen };
}
function at(items, id) {
    const i = items.findIndex(f => f.id === id);
    if (i === -1) invalid('unknown ID');
    return i;
}
function move(items, id, index) {
    const from = at(items, id);
    if (!Number.isInteger(index) || index < 0 || index >= items.length) invalid('index');
    const [item] = items.splice(from, 1);
    items.splice(index, 0, item);
}
function choices(draft, fieldId) {
    const f = draft.fields[at(draft.fields, fieldId)];
    if (!choiceTypes.has(f.type)) invalid('not a choice field');
    return f.options;
}

/**
 * Draft initial state: {formId, name, submitLabel, successMessage, fields, desktop, mobile}.
 * Profiles contain only the per-field span map. ID lifetime is local to this session;
 * the host must ensure new IDs are not reused across sessions/forms/copies.
 * All edits are atomic, and all returned state is detached from internal state.
 */
export function createFormDefinitionEditor(initial, allocateId) {
    if (typeof allocateId !== 'function') invalid('ID allocator');
    const normalized = normalize(initial);
    let state = normalized.result;
    const issued = normalized.seen;
    function freshId() {
        const id = identifier(allocateId());
        if (issued.has(id)) invalid('ID already issued');
        issued.add(id);
        return id;
    }
    function edit(operation) {
        const draft = structuredClone(state);
        operation(draft);
        state = normalize(draft).result;
        return structuredClone(state);
    }
    function withProfiles(draft, profiles) {
        draft.desktop = profiles.desktop;
        draft.mobile = profiles.mobile;
    }
    function spanOf(device, id) {
        at(state.fields, id);
        const { source, value } = readDeviceStyle(state.desktop, state.mobile, device,
            ['fieldSpans', id], spanRules(state.fields));
        return { source: source === 'unset' ? 'default' : source, span: value ?? 2 };
    }
    return Object.freeze({
        getState: () => structuredClone(state),
        updateForm: patch => edit(d => {
            for (const [key, value] of Object.entries(record(patch, metadata))) d[key] = string(value);
        }),
        addField: type => edit(d => {
            attributes(type);
            if (d.fields.length >= MAX_FORM_FIELDS) invalid('field limit');
            const f = { id: freshId(), type, label: '', required: false };
            if (choiceTypes.has(type)) f.options = [];
            d.fields.push(f);
        }),
        // Kind/ID are fixed: create a new field for a different input kind.
        // Passing undefined removes an optional constraint, not common metadata.
        updateField: (id, patch) => edit(d => {
            const f = d.fields[at(d.fields, id)];
            const optional = attributes(f.type).filter(key => key !== 'options');
            for (const [key, value] of Object.entries(record(patch, ['label', 'required', ...optional]))) {
                if (value === undefined && optional.includes(key)) delete f[key];
                else f[key] = value;
            }
        }),
        removeField: id => edit(d => {
            d.fields.splice(at(d.fields, id), 1);
            for (const profile of [d.desktop, d.mobile]) {
                if (!profile.fieldSpans) continue;
                delete profile.fieldSpans[id];
                if (!Object.keys(profile.fieldSpans).length) delete profile.fieldSpans;
            }
        }),
        moveField: (id, index) => edit(d => move(d.fields, id, index)),
        addOption: (fieldId, label) => edit(d => {
            const options = choices(d, fieldId);
            options.push({ id: freshId(), label: string(label) });
        }),
        renameOption: (fieldId, id, label) => edit(d => {
            const options = choices(d, fieldId);
            options[at(options, id)].label = string(label);
        }),
        removeOption: (fieldId, id) => edit(d => {
            const options = choices(d, fieldId);
            options.splice(at(options, id), 1);
        }),
        moveOption: (fieldId, id, index) => edit(d => move(choices(d, fieldId), id, index)),
        readSpan: spanOf,
        setSpan: (device, id, span) => edit(d => {
            at(d.fields, id);
            withProfiles(d, setDeviceStyle(d.desktop, d.mobile, device,
                ['fieldSpans', id], span, spanRules(d.fields)));
        }),
        resetMobileSpan: id => edit(d => {
            at(d.fields, id);
            withProfiles(d, resetMobileStyle(d.desktop, d.mobile,
                ['fieldSpans', id], spanRules(d.fields)));
        }),
        layout: device => {
            const resolved = resolveDeviceStyles(state.desktop, state.mobile, device, spanRules(state.fields));
            let row = 1;
            let column = 1;
            return state.fields.map(f => {
                const span = resolved.fieldSpans?.[f.id] ?? 2;
                if (span === 2 && column === 2) { row++; column = 1; }
                const cell = { id: f.id, row, column, span };
                if (span === 2 || column === 2) { row++; column = 1; }
                else column = 2;
                return cell;
            });
        }
    });
}
