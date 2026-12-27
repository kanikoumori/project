import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createFormDefinitionEditor, FORM_FIELD_TYPES, MAX_FORM_FIELDS
} from '../../resources/js/editor/services/FormDefinitionEditor.js';

const make = (overrides = {}) => ({
    formId: 'form-A', name: 'お問い合わせ', submitLabel: '送信する', successMessage: '送信しました。',
    fields: [], desktop: {}, mobile: {}, ...overrides
});
const textField = (id, overrides = {}) => ({ id, type: 'text', label: id, required: false, ...overrides });
const choiceField = (id, type = 'radio') => ({
    id, type, label: '選択', required: true,
    options: [{ id: id + '-1', label: '一' }, { id: id + '-2', label: '二' }]
});
const allocator = (prefix = 'id') => { let n = 0; return () => prefix + '-' + ++n; };
const open = (initial = make(), allocate = allocator()) => createFormDefinitionEditor(initial, allocate);
const fields = e => e.getState().fields;
const ids = e => fields(e).map(f => f.id);
const deepFreeze = value => {
    if (value && typeof value === 'object') {
        Object.values(value).forEach(deepFreeze);
        Object.freeze(value);
    }
    return value;
};
function failsUnchanged(e, operation) {
    const before = e.getState();
    assert.throws(operation, TypeError);
    assert.deepEqual(e.getState(), before);
}

test('all eight confirmed kinds; empty draft can be edited without publishing', () => {
    const e = open();
    assert.deepEqual(fields(e), []);
    for (const type of FORM_FIELD_TYPES) e.addField(type);
    assert.deepEqual(fields(e).map(f => f.type), ['text', 'email', 'textarea', 'radio', 'checkbox', 'select', 'tel', 'number']);
    assert.equal(new Set(ids(e)).size, 8);
    for (const f of fields(e)) {
        assert.equal(f.label, '');
        assert.equal(f.required, false);
        if (['radio', 'checkbox', 'select'].includes(f.type)) assert.deepEqual(f.options, []);
    }
    assert.equal(e.getState().formId, 'form-A');
});

test('exactly 30 items allowed; 31st refused and deleted slot can be reused with new ID', () => {
    const e = open();
    assert.equal(MAX_FORM_FIELDS, 30);
    for (let i = 0; i < 30; i++) e.addField('text');
    const before = ids(e);
    failsUnchanged(e, () => e.addField('text'));
    e.removeField(before[4]);
    e.addField('text');
    assert.equal(fields(e).length, 30);
    assert.ok(!ids(e).includes(before[4]));
    assert.notEqual(ids(e).at(-1), before[4]);
    assert.throws(() => open(make({ fields: Array.from({ length: 31 }, (_, i) => textField('x' + i)) })), TypeError);
});

test('literal shared metadata and labels, required false and text constraints retained', () => {
    const e = open(make({ fields: [textField('f')] }));
    const literal = '  <img src=x>\n名前  ';
    e.updateForm({ name: literal, submitLabel: '', successMessage: '完了\n' });
    e.updateField('f', { label: literal, required: true, placeholder: '  値  ', maxLength: 0 });
    e.updateField('f', { required: false });
    assert.deepEqual(fields(e)[0], textField('f', { label: literal, required: false, placeholder: '  値  ', maxLength: 0 }));
    assert.equal(e.getState().name, literal);
    assert.equal(e.getState().submitLabel, '');
    assert.equal(e.getState().successMessage, '完了\n');
    e.updateField('f', { maxLength: undefined, placeholder: undefined });
    assert.deepEqual(fields(e)[0], textField('f', { label: literal, required: false }));
});

test('text, email, textarea and tel accept typed draft constraints without unapproved production caps', () => {
    const e = open();
    for (const type of ['text', 'email', 'textarea', 'tel']) {
        e.addField(type);
        const id = ids(e).at(-1);
        e.updateField(id, { placeholder: 'sample', maxLength: 5000 });
        assert.equal(fields(e).at(-1).maxLength, 5000);
        failsUnchanged(e, () => e.updateField(id, { maxLength: '10' }));
        failsUnchanged(e, () => e.updateField(id, { maxLength: -1 }));
        failsUnchanged(e, () => e.updateField(id, { min: 0 }));
    }
});

test('number bounds are optional finite numbers and zero, reject inverted ranges atomically', () => {
    const e = open();
    e.addField('number');
    const id = ids(e)[0];
    e.updateField(id, { min: -1.5, max: 0 });
    failsUnchanged(e, () => e.updateField(id, { min: 1, label: 'must not apply' }));
    failsUnchanged(e, () => e.updateField(id, { max: Infinity }));
    failsUnchanged(e, () => e.updateField(id, { max: '0' }));
    e.updateField(id, { min: undefined, max: 0 });
    assert.deepEqual(fields(e)[0], { id, type: 'number', label: '', required: false, max: 0 });
    e.updateField(id, { max: undefined });
    assert.ok(!Object.hasOwn(fields(e)[0], 'max'));
});

test('choice editing uses stable option IDs for all three choice kinds; preserves literal label and order', () => {
    const e = open();
    for (const type of ['radio', 'checkbox', 'select']) {
        e.addField(type);
        const id = ids(e).at(-1);
        e.addOption(id, ' A ');
        e.addOption(id, '<b>B</b>');
        const [first, second] = fields(e).at(-1).options;
        e.renameOption(id, first.id, ' changed ');
        e.moveOption(id, second.id, 0);
        assert.deepEqual(fields(e).at(-1).options, [second, { id: first.id, label: ' changed ' }]);
        e.removeOption(id, first.id);
        assert.deepEqual(fields(e).at(-1).options, [second]);
        e.removeOption(id, second.id);
        assert.deepEqual(fields(e).at(-1).options, []);
    }
});

test('order and labels change without changing field IDs, option IDs, or spans', () => {
    const e = open(make({ fields: [textField('a'), choiceField('b'), textField('c')] }));
    e.setSpan('desktop', 'b', 1);
    e.updateField('b', { label: 'ใหม่' });
    e.moveField('b', 0);
    assert.deepEqual(ids(e), ['b', 'a', 'c']);
    assert.deepEqual(fields(e)[0].options.map(o => o.id), ['b-1', 'b-2']);
    assert.deepEqual(e.readSpan('desktop', 'b'), { source: 'desktop', span: 1 });
});

test('two-column layout fills two halves, keeps a gap before full width, preserves field order', () => {
    const e = open(make({ fields: ['a','b','c','d','e'].map(id => textField(id)) }));
    for (const id of ['a', 'b', 'c']) e.setSpan('desktop', id, 1);
    assert.deepEqual(e.layout('desktop'), [
        { id: 'a', row: 1, column: 1, span: 1 }, { id: 'b', row: 1, column: 2, span: 1 },
        { id: 'c', row: 2, column: 1, span: 1 }, { id: 'd', row: 3, column: 1, span: 2 },
        { id: 'e', row: 4, column: 1, span: 2 }
    ]);
    assert.deepEqual(e.readSpan('desktop', 'd'), { source: 'default', span: 2 });
    assert.deepEqual(e.layout('mobile'), e.layout('desktop'));
});

test('mobile per-field override, equal-value explicit override, later PC edits and reset', () => {
    const e = open(make({ fields: ['a','b'].map(id => textField(id)) }));
    e.setSpan('desktop', 'a', 1);
    e.setSpan('desktop', 'b', 1);
    e.setSpan('mobile', 'a', 1);
    assert.equal(e.readSpan('mobile', 'a').source, 'mobile');
    e.setSpan('desktop', 'a', 2);
    assert.deepEqual(e.readSpan('mobile', 'a'), { source: 'mobile', span: 1 });
    e.setSpan('mobile', 'b', 2);
    assert.deepEqual(e.layout('mobile'), [
        { id: 'a', row: 1, column: 1, span: 1 }, { id: 'b', row: 2, column: 1, span: 2 }
    ]);
    e.resetMobileSpan('a');
    assert.deepEqual(e.readSpan('mobile', 'a'), { source: 'desktop', span: 2 });
    assert.deepEqual(e.getState().mobile, { fieldSpans: { b: 2 } });
    e.resetMobileSpan('b');
    assert.deepEqual(e.getState().mobile, {});
    assert.deepEqual(e.layout('mobile'), e.layout('desktop'));
});

test('field deletion removes both span entries only for the deleted ID and never reuses IDs', () => {
    const e = open(make({
        fields: [textField('a'), textField('b')],
        desktop: { fieldSpans: { a: 1, b: 1 } }, mobile: { fieldSpans: { a: 2, b: 2 } }
    }), () => 'a');
    e.removeField('a');
    assert.deepEqual(e.getState().desktop, { fieldSpans: { b: 1 } });
    assert.deepEqual(e.getState().mobile, { fieldSpans: { b: 2 } });
    failsUnchanged(e, () => e.addField('text'));
    e.removeField('b');
    assert.deepEqual(e.getState().desktop, {});
    assert.deepEqual(e.getState().mobile, {});
});

test('removed option IDs and option IDs from a deleted field cannot be reissued', () => {
    const e = open(make({ fields: [choiceField('c')] }), () => 'c-1');
    e.removeOption('c', 'c-1');
    failsUnchanged(e, () => e.addOption('c', 'replacement'));
    e.removeField('c');
    failsUnchanged(e, () => e.addField('text'));
});

test('unknown IDs, unsupported kinds, changes to kind/identity and invalid span values are rejected', () => {
    const e = open(make({ fields: [textField('t'), choiceField('c')] }));
    for (const op of [
        () => e.addField('password'), () => e.addField('file'), () => e.addField(''),
        () => e.updateField('t', { id: 'new' }), () => e.updateField('t', { type: 'number' }),
        () => e.updateField('t', { required: 1 }), () => e.updateField('t', { value: 'answer' }),
        () => e.updateForm({ formId: 'elsewhere' }), () => e.moveField('t', -1),
        () => e.removeField('missing'), () => e.addOption('t', 'A'), () => e.moveOption('c', 'c-2', 9),
        () => e.setSpan('mobile', 'missing', 1), () => e.setSpan('desktop', 't', 3),
        () => e.setSpan('mobile', 't', '1'), () => e.resetMobileSpan('missing'),
        () => e.setSpan('tablet', 't', 1), () => e.layout('tablet')
    ]) failsUnchanged(e, op);
});

test('malformed initial drafts, duplicate and unsafe identifiers, unknown span keys fail closed', () => {
    const cases = [
        make({ fields: [textField('a'), textField('a')] }),
        make({ fields: [textField('form-A')] }),
        make({ fields: [textField('__proto__')] }),
        make({ fields: [choiceField('a'), textField('a-1')] }),
        make({ fields: [choiceField('a'), choiceField('a')] }),
        make({ fields: [{ ...choiceField('a'), options: [{ id: 'o', label: 'A' }, { id: 'o', label: 'B' }] }] }),
        make({ fields: [textField('a', { value: 'response' })] }),
        make({ fields: [textField('a', { required: 'true' })] }),
        make({ fields: [textField('a')], mobile: { fieldSpans: { missing: 1 } } }),
        make({ fields: [textField('a')], mobile: { fieldSpans: { a: 0 } } }),
        make({ fields: [textField('a')], desktop: { fieldSpans: JSON.parse('{"__proto__":1}') } }),
        make({ fields: new Array(1) }), make({ fields: [textField('a')], desktop: null })
    ];
    for (const item of cases) assert.throws(() => open(item), TypeError);
});

test('own data only: reject accessors, inherited properties, array extras, and poisoned patches', () => {
    let accessed = false;
    const bad = textField('f');
    Object.defineProperty(bad, 'label', { enumerable: true, get() { accessed = true; return 'bad'; } });
    assert.throws(() => open(make({ fields: [bad] })), TypeError);
    assert.equal(accessed, false);
    const inherited = Object.create(textField('f'));
    assert.throws(() => open(make({ fields: [inherited] })), TypeError);
    const extra = [textField('f')]; extra.other = true;
    assert.throws(() => open(make({ fields: extra })), TypeError);
    const e = open(make({ fields: [textField('f')] }));
    failsUnchanged(e, () => e.updateField('f', JSON.parse('{"__proto__":{"bad":1}}')));
    failsUnchanged(e, () => e.updateForm(Object.create({ name: 'inherited' })));
    failsUnchanged(e, () => e.updateField('f', Object.defineProperty({}, 'label', { get() { accessed = true; return 'bad'; }, enumerable: true })));
    assert.equal(accessed, false);
    assert.equal({}.bad, undefined);
});

test('two independent forms, frozen inputs and returned draft/layout are detached', () => {
    const initial = deepFreeze(make({
        fields: [choiceField('x'), textField('y')],
        desktop: { fieldSpans: { x: 1, y: 1 } }, mobile: {}
    }));
    const a = open(initial, allocator('a'));
    const b = open(make({ ...structuredClone(initial), formId: 'form-B' }), allocator('b'));
    const snapshot = a.updateField('x', { label: 'changed' });
    snapshot.fields[0].options[0].label = 'tamper';
    snapshot.desktop.fieldSpans.x = 2;
    a.layout('desktop')[0].span = 9;
    a.setSpan('mobile', 'x', 2);
    assert.equal(fields(a)[0].options[0].label, '一');
    assert.equal(a.layout('desktop')[0].span, 1);
    assert.equal(b.layout('mobile')[0].span, 1);
    assert.equal(fields(b)[0].label, '選択');
    assert.equal(initial.fields[0].label, '選択');
    assert.equal(a.getState().formId, 'form-A');
    assert.equal(b.getState().formId, 'form-B');
});
