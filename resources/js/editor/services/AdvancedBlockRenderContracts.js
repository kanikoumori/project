// Limited review contracts for table and form; the persistence contract (V03,
// V07), merge backup representation, and CSS units/defaults are not decided here.
// Always use via prepareBlockRenderInput, which clones and checks raw JSON first.
const own = (o, k) => Object.hasOwn(o, k);
const record = o => o !== null && typeof o === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(o));
const exact = (o, keys) => record(o) && Reflect.ownKeys(o).length === keys.length &&
    keys.every(k => own(o, k));
const posInt = v => Number.isSafeInteger(v) && v > 0;
const str = v => typeof v === 'string';
const color = v => str(v) && v === v.trim() &&
    /^(?:#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8}|transparent)$/i.test(v);
const oneOf = (...values) => v => values.includes(v);
const safeId = v => str(v) && v.length > 0 && v === v.trim() &&
    !['__proto__', 'constructor', 'prototype'].includes(v) && !/[\u0000-\u001f\u007f]/u.test(v);

// Each interval is [start, end) in a logical row. The representation is
// packed visible cells, not the legacy "hidden" placeholders. Work scales
// with the cells and rows, not with arbitrary numeric colspan magnitudes.
function rectangular(rows, maxRows, maxColumns, validateCell) {
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > maxRows) return false;
    const occupied = rows.map(() => []);
    for (let r = 0; r < rows.length; r++) {
        if (!Array.isArray(rows[r])) return false;
        let c = 0;
        for (const cell of rows[r]) {
            if (!validateCell(cell)) return false;
            const width = own(cell, 'colspan') ? cell.colspan : 1;
            const height = own(cell, 'rowspan') ? cell.rowspan : 1;
            if (!posInt(width) || !posInt(height) || height > rows.length - r) return false;
            // Skip cells occupied by earlier rowspans. Never jump over
            // an occupied span that would overlap the current cell.
            for (const [start, end] of occupied[r]) {
                if (start <= c && c < end) c = end;
                else if (start > c) break;
            }
            if (width > maxColumns - c) return false;
            const end = c + width;
            for (let j = r; j < r + height; j++) {
                if (occupied[j].some(([a, b]) => a < end && c < b)) return false;
                occupied[j].push([c, end]);
                occupied[j].sort((a, b) => a[0] - b[0]);
            }
            c = end;
        }
    }
    let columns = null;
    for (const row of occupied) {
        let end = 0;
        for (const [a, b] of row) {
            if (a !== end) return false;
            end = b;
        }
        if (!end || (columns !== null && end !== columns)) return false;
        columns = end;
    }
    return true;
}

function bound(rule) {
    if (!Array.isArray(rule) || rule.length !== 2 ||
        !Number.isFinite(rule[0]) || !Number.isFinite(rule[1]) ||
        rule[0] <= 0 || rule[1] < rule[0]) throw new TypeError('Explicit positive table range required');
    const [min, max] = rule;
    return v => Number.isFinite(v) && min <= v && v <= max;
}

const cellKeys = ['text', 'textColor', 'backgroundColor', 'border', 'colspan', 'rowspan', 'mergedCells'];

/** Inject agreed policies. Non-null merge backups and non-empty border
 * strings are not accepted by default; only a later trusted policy may
 * validate them. Passed data is preserved, not normalized or stripped.
 */
export function createTableRenderContract({
    maxRows, maxColumns, columnWidth, rowHeight,
    validateMergedCells, validateCellBorder
}) {
    if (!posInt(maxRows) || !posInt(maxColumns) ||
        (validateMergedCells !== undefined && typeof validateMergedCells !== 'function') ||
        (validateCellBorder !== undefined && typeof validateCellBorder !== 'function')) {
        throw new TypeError('Explicit table policy required');
    }
    const width = bound(columnWidth), height = bound(rowHeight);
    const validCell = cell => record(cell) && own(cell, 'text') && str(cell.text) &&
        Object.keys(cell).every(key => cellKeys.includes(key)) &&
        ['textColor', 'backgroundColor'].every(key => !own(cell, key) || cell[key] === '' || color(cell[key])) &&
        (!own(cell, 'border') || cell.border === '' ||
            (str(cell.border) && validateCellBorder?.(cell.border) === true)) &&
        (!own(cell, 'mergedCells') || cell.mergedCells === null ||
            (cell.mergedCells !== 'hidden' && validateMergedCells?.(structuredClone(cell.mergedCells)) === true));
    const rules = Object.freeze({
        tableBorderStyle: oneOf('solid', 'dashed', 'dotted', 'double'),
        tableTextColor: color, tableBackgroundColor: color,
        // Array length/default policy is still V03. No fill, trim or coercion.
        tableColumnWidths: Object.freeze([width]), tableRowHeights: Object.freeze([height])
    });
    return Object.freeze({
        validateData: data => exact(data, ['rows']) &&
            rectangular(data.rows, maxRows, maxColumns, validCell),
        styleRulesForData: () => rules
    });
}

/** The real edit-session factory from P1-10 is injected by its later host.
 * The old P1-02 base need not import the not-yet-present integrated source.
 * No IDs are allocated, user callbacks/edits run, or answer values accepted.
 * form_key -> formId is a read-only review bridge; not a migration.
 */
export function createFormDraftValidator(createFormDefinitionEditor) {
    if (typeof createFormDefinitionEditor !== 'function') throw new TypeError('Trusted form editor factory required');
    return data => {
        const draft = {
            formId: data.form_key, name: data.name, submitLabel: data.submitLabel,
            successMessage: data.successMessage, fields: structuredClone(data.fields),
            desktop: {}, mobile: {}
        };
        try {
            createFormDefinitionEditor(draft, () => { throw new TypeError('ID allocation forbidden'); });
            return true;
        } catch (e) {
            if (e instanceof TypeError) return false;
            throw e;
        }
    };
}

const fieldTypes = ['text', 'email', 'textarea', 'radio', 'checkbox', 'select', 'tel', 'number'];
const span = oneOf(1, 2);

/** Uses a trusted validator for the form draft definition (not public answers).
 * The dynamic fieldSpans allowlist comes from existing field IDs; no default
 * field spans or unapproved font/spacing/UUID rules are invented here.
 */
export function createFormRenderContract(validateFormDefinition) {
    if (typeof validateFormDefinition !== 'function') throw new TypeError('Explicit form definition validator required');
    return Object.freeze({
        validateData(data) {
            if (!exact(data, ['form_key', 'name', 'submitLabel', 'successMessage', 'fields']) ||
                !safeId(data.form_key) || ![data.name, data.submitLabel, data.successMessage].every(str) ||
                !Array.isArray(data.fields) || data.fields.length > 30) return false;
            const ids = new Set([data.form_key]);
            for (const f of data.fields) {
                if (!record(f) || !safeId(f.id) || ids.has(f.id) ||
                    !fieldTypes.includes(f.type) || !str(f.label) || typeof f.required !== 'boolean') return false;
                ids.add(f.id);
            }
            return validateFormDefinition(structuredClone(data)) === true;
        },
        styleRulesForData(data) {
            return Object.freeze({ fieldSpans: Object.freeze(
                Object.fromEntries(data.fields.map(f => [f.id, span]))
            ) });
        }
    });
}
