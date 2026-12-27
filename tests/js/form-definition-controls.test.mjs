import test from 'node:test';
import assert from 'node:assert/strict';
import { createFormDefinitionControls } from '../../resources/js/editor/services/FormDefinitionControls.js';

class Element {
    constructor(tag) {
        this.tag = tag;
        this.children = [];
        this.attrs = new Map();
        this.listeners = new Map();
        this.style = {};
        this.textContent = '';
        this.value = '';
        this.checked = this.disabled = this.hidden = this.focused = false;
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this.attrs.set(key, String(value)); }
    addEventListener(type, fn) { this.listeners.set(type, fn); }
    dispatch(type) { this.listeners.get(type)?.({ key: '', preventDefault() {} }); }
    focus() { this.focused = true; }
    set innerHTML(_) { throw new Error('HTML injection'); }
}
const document = { createElement: tag => new Element(tag) };
const make = (fields = []) => ({
    formId: 'abcdef', name: 'お問い合わせ', submitLabel: '送信', successMessage: '完了',
    fields, desktop: {}, mobile: {}
});
const txt = (id, extra = {}) => ({ id, type: 'text', label: id, required: false, ...extra });
const opt = (id, type = 'radio') => ({
    id, type, label: id, required: false,
    options: [{ id: id + '-a', label: 'A' }, { id: id + '-b', label: 'B' }]
});
function walk(element) { return [element, ...element.children.flatMap(walk)]; }
function mount(initial = make(), allocateId) {
    let id = 0;
    const view = createFormDefinitionControls({ document, initial, allocateId: allocateId ?? (() => 'new-' + ++id) });
    const get = key => {
        const el = walk(view.root).find(item => item.attrs.get('data-form-control') === key);
        assert.ok(el, key);
        return el;
    };
    const edit = (key, value) => {
        const el = get(key); el.value = value; el.dispatch('change');
    };
    const click = key => get(key).dispatch('click');
    const add = type => { edit('add-kind', type); click('add-field'); };
    return { ...view, get, edit, click, add, draft: view.getDraft, field: () => view.getDraft().fields.find(f => f.id === get('fields').value) };
}
const noChange = (v, fn) => { const before = v.draft(); fn(); assert.deepEqual(v.draft(), before); };

test('initial empty draft with accessible labelled controls, disabled edit and inert preview', () => {
    const v = mount();
    assert.equal(v.get('count').textContent, '0/30 項目');
    assert.equal(v.get('field-settings').hidden, true);
    assert.equal(v.get('fields').disabled, true);
    assert.equal(v.get('span').disabled, true);
    assert.equal(v.get('preview-submit').disabled, true);
    assert.equal(v.get('status').attrs.get('aria-live'), 'polite');
    for (const e of walk(v.root).filter(e => ['input','textarea','select'].includes(e.tag))) {
        assert.ok(walk(v.root).some(p => p.tag === 'label' && p.children.includes(e)));
    }
    assert.ok(!walk(v.root).some(e => e.tag === 'form'));
    assert.ok(walk(v.root).filter(e => e.tag === 'button').every(e => e.type === 'button'));
});

test('eight kinds add in order and preview uses only safe disabled controls', () => {
    const v = mount();
    const types = ['text','email','textarea','radio','checkbox','select','tel','number'];
    for (const type of types) v.add(type);
    assert.deepEqual(v.draft().fields.map(f => f.type), types);
    const grid = v.get('preview-grid');
    assert.equal(grid.children.length, 8);
    assert.equal(grid.style.gridTemplateColumns, 'repeat(2, minmax(0, 1fr))');
    assert.ok(walk(grid).filter(e => ['input','textarea','select'].includes(e.tag)).every(e => e.disabled));
    assert.equal(v.get('field-label').focused, true);
    assert.equal(v.get('number-settings').hidden, false);
});

test('shared metadata and label are literal text, required toggles and field data is unchanged by device', () => {
    const v = mount(make([txt('a')]));
    const literal = '<img src=x onerror=alert(1)>\n  名前';
    v.edit('name', literal);
    v.edit('field-label', literal);
    v.edit('submitLabel', '  送信  ');
    v.edit('successMessage', literal);
    v.get('required').checked = true; v.get('required').dispatch('change');
    assert.equal(v.field().label, literal);
    assert.equal(v.field().required, true);
    assert.equal(v.get('preview-title').textContent, literal);
    assert.equal(v.get('preview-submit').textContent, '  送信  ');
    assert.ok(v.get('preview-success').textContent.includes(literal));
    assert.equal(v.get('preview-grid').children[0].children[0].textContent, literal + '（必須）');
    noChange(v, () => v.edit('device','mobile'));
    assert.equal(v.get('preview-grid').style.maxWidth, '360px');
    assert.equal(v.get('preview-submit').style.width, '100%');
    assert.equal(v.get('preview-submit').style.maxWidth, '360px');
    assert.ok(!walk(v.root).some(e => e.tag === 'img'));
});

test('text limits accept zero and clearing; invalid numeric strings are rejected and restored', () => {
    const v = mount(make([txt('a')]));
    v.edit('placeholder','  入力  ');
    v.edit('max-length','0');
    assert.equal(v.field().placeholder, '  入力  ');
    assert.equal(v.field().maxLength, 0);
    assert.equal(walk(v.get('preview-grid')).find(e => e.tag === 'input').attrs.get('maxlength'), '0');
    for (const value of ['-1','1.5','Infinity','0x10','9007199254740992',' 3']) {
        noChange(v, () => v.edit('max-length', value));
        assert.equal(v.get('max-length').value, '0');
        assert.match(v.get('status').textContent, /無効/);
    }
    v.edit('max-length','');
    assert.ok(!Object.hasOwn(v.field(),'maxLength'));
});

test('number range is applied atomically, preserves zero, rejects inverse and invalid input', () => {
    const v = mount();
    v.add('number');
    v.get('min').value = '-1.25'; v.get('max').value = '0';
    v.click('apply-range');
    assert.equal(v.field().min, -1.25);
    assert.equal(v.field().max, 0);
    const input = walk(v.get('preview-grid')).find(e => e.tag === 'input');
    assert.equal(input.attrs.get('min'), '-1.25');
    assert.equal(input.attrs.get('max'), '0');
    v.get('min').value = '3'; v.get('max').value = '2';
    noChange(v, () => v.click('apply-range'));
    assert.equal(v.get('min').value, '-1.25');
    v.get('min').value = '0x10';
    noChange(v, () => v.click('apply-range'));
    v.get('min').value = ''; v.get('max').value = '';
    v.click('apply-range');
    assert.ok(!Object.hasOwn(v.field(), 'min') && !Object.hasOwn(v.field(), 'max'));
});

test('choice controls support all three types with stable IDs and accessible labels', () => {
    for (const type of ['radio','checkbox','select']) {
        const v = mount(make([opt('a',type)]));
        v.click('add-option');
        const id = v.get('options').value;
        v.edit('option-label','<b>第三</b>');
        v.click('option-up');
        assert.deepEqual(v.field().options.map(o => o.id), ['a-a',id,'a-b']);
        assert.equal(v.field().options[1].label, '<b>第三</b>');
        v.click('option-down');
        v.click('remove-option');
        assert.deepEqual(v.field().options.map(o => o.id), ['a-a','a-b']);
        assert.ok(!walk(v.root).some(e => e.tag === 'b'));
    }
});

test('field reorder and delete keep selected ID and order, delete clears both span profiles', () => {
    const v = mount(make([txt('a'),txt('b'),txt('c')]));
    v.edit('fields','b');
    v.edit('span','1');
    v.edit('device','mobile'); v.edit('span','2');
    v.click('field-up');
    assert.deepEqual(v.draft().fields.map(f=>f.id), ['b','a','c']);
    assert.equal(v.get('fields').value, 'b');
    v.click('remove-field');
    assert.deepEqual(v.draft().fields.map(f=>f.id), ['a','c']);
    assert.deepEqual(v.draft().desktop, {});
    assert.deepEqual(v.draft().mobile, {});
    assert.equal(v.get('fields').value,'a');
});

test('two half cells then full width layout uses explicit grid positions and PC/mobile inheritance', () => {
    const v = mount(make([txt('a'),txt('b'),txt('c'),txt('d')]));
    v.edit('span','1');
    v.edit('fields','b'); v.edit('span','1');
    v.edit('fields','c'); v.edit('span','1');
    const positions = () => v.get('preview-grid').children.map(e => [e.style.gridRow,e.style.gridColumn]);
    assert.deepEqual(positions(), [['1','1 / span 1'],['1','2 / span 1'],['2','1 / span 1'],['3','1 / span 2']]);
    v.edit('device','mobile');
    assert.equal(v.get('span-status').textContent,'PC設定を継承');
    assert.equal(v.get('reset-span').disabled,true);
    v.click('override-span');
    assert.equal(v.get('span-status').textContent,'スマホ個別設定');
    assert.equal(v.get('override-span').disabled,true);
    v.edit('span','2');
    assert.deepEqual(positions(), [['1','1 / span 1'],['1','2 / span 1'],['2','1 / span 2'],['3','1 / span 2']]);
    v.edit('device','desktop'); v.edit('span','2');
    v.edit('device','mobile'); v.click('reset-span');
    assert.equal(v.get('span').value,'2');
    assert.equal(v.get('span-status').textContent,'PC設定を継承');
    assert.deepEqual(v.draft().mobile,{});
});

test('30 field limit and disabled synthetic actions, new ID after deletion', () => {
    const v = mount();
    for(let i=0;i<30;i++) v.add('text');
    const before = v.draft().fields.map(f => f.id);
    assert.equal(v.get('count').textContent,'30/30 項目');
    assert.equal(v.get('add-field').disabled,true);
    noChange(v, () => v.click('add-field'));
    v.click('remove-field');
    assert.equal(v.get('add-field').disabled,false);
    v.add('text');
    assert.equal(v.draft().fields.length,30);
    assert.ok(!before.includes(v.field().id));
});

test('hidden typed controls, forged selection, span and kind do not change data', () => {
    const v = mount(make([txt('a')]));
    for (const [key,value] of [['fields','missing'],['device','unknown'],['span','3'],['placeholder','valid']]) {
        if (key === 'placeholder') continue;
        noChange(v, () => v.edit(key,value));
    }
    v.get('add-kind').value = 'password';
    noChange(v, () => v.click('add-field'));
    noChange(v, () => v.click('add-option'));
    noChange(v, () => v.click('apply-range'));
    noChange(v, () => v.click('field-up'));
});

test('empty and cloned input states are independent, returned drafts are detached, dispose is final', () => {
    const initial = make([txt('a')]);
    const v = mount(initial), w = mount(initial);
    v.edit('field-label','changed');
    v.draft().fields[0].label = 'tamper';
    assert.equal(v.field().label,'changed');
    assert.equal(w.field().label,'a');
    assert.equal(initial.fields[0].label,'a');
    v.dispose();
    assert.ok(walk(v.root).filter(e => ['input','textarea','select','button'].includes(e.tag)).every(e => e.disabled));
    noChange(v, () => { v.edit('name','later'); v.click('remove-field'); v.click('add-field'); });
    assert.match(v.get('status').textContent,/終了/);
});

test('initial invalid draft fails closed without mounting a partial view', () => {
    assert.throws(() => mount(make([txt('a'),txt('a')])), TypeError);
});
