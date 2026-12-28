import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareBlockRenderInput, BLOCK_RENDER_TYPES } from '../../resources/js/editor/services/BlockRenderInput.js';
import { createBlockRenderContracts } from '../../resources/js/editor/services/BlockRenderContracts.js';
import { createTableRenderContract, createFormRenderContract, createFormDraftValidator } from
    '../../resources/js/editor/services/AdvancedBlockRenderContracts.js';

const tablePolicy = { maxRows: 20, maxColumns: 10, columnWidth: [50, 500], rowHeight: [30, 300] };
const table = createTableRenderContract(tablePolicy);
const cell = (text, extras = {}) => ({ text, ...extras });
const block = (type, data, desktop = {}, mobile = {}) =>
    ({ id: 1, parent_id: null, sort_order: 0, type, data, settings: { schemaVersion: 1, desktop, mobile } });
const t = (rows, desktop = {}, mobile = {}) => block('table', { rows }, desktop, mobile);
const project = (b, mode, contract) => prepareBlockRenderInput(b, mode, { [b.type]: contract });
const fail = (b, contract = table) => assert.throws(() => project(b, 'desktop', contract), TypeError);
const field = (id, type, extras = {}) => ({ id, type, label: ' ラベル\n', required: false, ...extras });
const data = fields => ({ form_key: 'form-demo', name: ' 名称 ', submitLabel: '送信', successMessage: '完了', fields });
const f = (fields, desktop = {}, mobile = {}) => block('form', data(fields), desktop, mobile);

// Isolate the injection boundary on the older branch. Real #125 factory
// integration is tested separately against its verified integrated blob.
const draftValidator = createFormDraftValidator((draft, allocate) => {
    assert.equal(draft.formId, 'form-demo');
    assert.deepEqual(draft.desktop, {});
    assert.deepEqual(draft.mobile, {});
    assert.equal(typeof allocate, 'function');
    if (draft.fields.some(item => Object.hasOwn(item, 'value'))) throw new TypeError('not a definition');
});
const form = createFormRenderContract(draftValidator);

test('both advanced contracts compose with the eight prior contracts', () => {
    const all = { ...createBlockRenderContracts({ padding: [0, 200] }), table, form };
    assert.deepEqual(Object.keys(all).sort(), [...BLOCK_RENDER_TYPES].sort());
    assert.deepEqual(prepareBlockRenderInput(t([[cell('A')]]), 'desktop', all).data, {rows:[[cell('A')]]});
    assert.equal(prepareBlockRenderInput(f([]), 'mobile', all).data.form_key, 'form-demo');
});
test('table preserves exact cells, literal content and per-cell decoration; no mutation or defaults', () => {
    const b = t([[cell('  A\n\n', {textColor:'#ffffff', backgroundColor:'transparent', border:'', mergedCells:null}), cell(' <b>B</b> ')]],
        {tableColumnWidths:[100,120], tableRowHeights:[60]}, {tableColumnWidths:[]});
    const before = structuredClone(b);
    const m = project(b, 'mobile', table);
    assert.deepEqual(m.data,b.data);
    assert.deepEqual(m.style,{tableColumnWidths:[],tableRowHeights:[60]});
    m.data.rows[0][0].text='changed';
    assert.deepEqual(b,before);
    assert.deepEqual(project(t([[cell('')]]),'desktop',table).style,{});
});
test('packed rowspan/colspan layout accepts valid rectangle and fully covered row', () => {
    const rows = [[cell('A',{colspan:2,rowspan:2}),cell('B')],[cell('C')]];
    assert.deepEqual(project(t(rows),'desktop',table).data.rows,rows);
    const covered = [[cell('D',{rowspan:2,colspan:3})],[]];
    assert.deepEqual(project(t(covered),'desktop',table).data.rows,covered);
    const split = [[cell('a'),cell('b',{rowspan:2}),cell('c')],[cell('d'),cell('e')]];
    assert.deepEqual(project(t(split),'desktop',table).data.rows,split);
});
test('holes, overlaps, invalid spans, out-of-bounds and malformed rows rejected', () => {
    for (const rows of [[], [[]], [[cell('a'),cell('b')],[cell('c')]],
        [[cell('a'),cell('b',{rowspan:2})],[cell('c',{colspan:2})]],
        [[cell('a',{rowspan:3})],[cell('b')]], [[cell('a',{colspan:0})]],
        [[cell('a',{rowspan:'1'})]], [[cell('a',{colspan:11})]],
        [[cell('a',{colspan:Number.MAX_SAFE_INTEGER})]], [['legacy']], [null],
        Array.from({length:21},()=>[cell('a')])]) fail(t(rows));
});
test('unconfirmed merge backup and raw cell border reject; optional trusted policies preserve accepted data', () => {
    const backup = [{row:0,col:0,text:'A'}];
    const rows = [[cell('A',{mergedCells:backup,border:'1px solid #000000'})]];
    fail(t(rows));
    const withPolicy = createTableRenderContract({...tablePolicy,
        validateMergedCells: candidate => { const ok=Array.isArray(candidate) && candidate[0].text==='A'; candidate[0].text='changed'; return ok; },
        validateCellBorder: value => value==='1px solid #000000'});
    assert.deepEqual(project(t(rows),'mobile',withPolicy).data.rows,rows);
    assert.equal(backup[0].text,'A');
    fail(t([[cell('x',{mergedCells:'hidden'})]]),withPolicy);
    fail(t([[cell('x',{border:'url(https://example.com)'})]]),withPolicy);
});
test('table numeric policies explicit; wrong types, unknown styles and cross-device invalid values reject', () => {
    for(const p of [{...tablePolicy,maxRows:0},{...tablePolicy,maxColumns:1.5},
        {...tablePolicy,columnWidth:[0,3]},{...tablePolicy,rowHeight:[30,20]}])
        assert.throws(()=>createTableRenderContract(p),TypeError);
    for(const s of [{tableColumnWidths:['100']},{tableRowHeights:[29]},{tableBorderStyle:'url(x)'},
        {tableTextColor:'red;display:none'},{fieldSpans:{x:1}}]) fail(t([[cell('x')]],{},s));
    fail(t([[cell('x',{backgroundColor:'url(x)'})]]));
    fail(t([[cell('x',{html:'<b>x</b>'})]]));
});
test('eight field kinds and 30-field boundary, shared order and stable IDs', () => {
    const kinds=['text','email','textarea','radio','checkbox','select','tel','number'];
    const fields = Array.from({length:30},(_,i)=>field('f'+i,kinds[i%8]));
    const b=f(fields,{fieldSpans:{f0:1,f1:1}},{fieldSpans:{f1:2}});
    const result=project(b,'mobile',form);
    assert.deepEqual(result.data.fields,fields);
    assert.deepEqual(result.style,{fieldSpans:{f0:1,f1:2}});
    fail(f([...fields,field('f30','text')]),form);
    result.data.fields[0].label='changed';
    assert.deepEqual(b.data.fields,fields);
});
test('duplicate or unknown IDs and unsupported field types/spans rejected; no field defaults', () => {
    for (const fields of [[field('same','text'),field('same','email')], [field('form-demo','text')],
        [field('__proto__','text')], [field('a','password')], [field('a','file')],
        [field('a','text',{required:'false'})]]) fail(f(fields),form);
    for (const s of [{fieldSpans:{missing:1}},{fieldSpans:{a:0}},{fieldSpans:{a:'1'}},{fontSize:16}])
        fail(f([field('a','text')],{},s),form);
    assert.deepEqual(project(f([field('a','number')]),'mobile',form).style,{});
});
test('form callback is mandatory and rejects rather than stripping unvalidated definitions', () => {
    assert.throws(()=>createFormRenderContract(),TypeError);
    assert.throws(()=>createFormDraftValidator(),TypeError);
    fail(f([field('a','text',{value:'answer'})]),form);
    fail(f([]),createFormRenderContract(()=>1));
    fail(f([]),createFormRenderContract(()=>false));
    const b=f([field('a','text')]); b.data.value='answer'; fail(b,form);
});
test('adapter uses a detached definition and forbids allocation; propagates unexpected errors', () => {
    const b=f([field('a','text')]);
    const c=createFormRenderContract(createFormDraftValidator(draft=>{ draft.fields[0].label='mutated'; }));
    assert.equal(project(b,'desktop',c).data.fields[0].label,b.data.fields[0].label);
    const allocation=createFormRenderContract(createFormDraftValidator((draft,allocate)=>allocate()));
    fail(b,allocation);
    const unexpected=createFormRenderContract(createFormDraftValidator(()=>{throw new Error('unexpected');}));
    assert.throws(()=>project(b,'desktop',unexpected),/unexpected/);
});
