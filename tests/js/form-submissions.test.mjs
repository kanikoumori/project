import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSubmissionList, validateSubmissionDetail, selectedSubmissionIds } from '../../resources/js/dashboard/form-submissions.js';
const query = {siteId:123,page:1,perPage:20,pageId:null,formKey:null};
const first = {
    id:808,site_id:123,page_id:103,page_title:'お問い合わせ',form_key:'form-contact',form_name:'お問い合わせ',
    submitted_at:'2026-12-29T03:45:00Z',
};
const second = {...first,id:807,page_id:null,page_title:'旧ページ',form_key:'form-old',form_name:'旧フォーム',submitted_at:'2026-12-28T03:45:00Z'};
function list() { return {data:[{...first},{...second}],current_page:1,per_page:20,total:2,last_page:1}; }
function detail() {
    return {...first,form_schema:{fields:[
        {id:'name',type:'text',label:'旧ラベル',required:true},
        {id:'email',type:'email',label:'メール',required:true},
        {id:'phone',type:'tel',label:'電話',required:false},
        {id:'radio',type:'radio',label:'種別',required:true,options:[{id:'a',label:'旧選択肢A'},{id:'b',label:'旧選択肢B'}]},
        {id:'multi',type:'checkbox',label:'複数',required:false,options:[{id:'x',label:'X'},{id:'y',label:'Y'}]},
        {id:'select',type:'select',label:'方法',required:false,options:[{id:'mail',label:'メール'}]},
        {id:'number',type:'number',label:'個数',required:false},
        {id:'long',type:'textarea',label:'内容',required:true},
        {id:'optional',type:'text',label:'備考',required:false},
    ]},answers:{name:'サンプル',email:'sample@example.test',phone:'00012345678',radio:'b',multi:['y','x'],select:'mail',number:0,long:'1行目\n2行目'}};
}

test('F-02 list preserves historical names and never includes answer bodies', () => {
    const result = validateSubmissionList(list(),query);
    assert.equal(result.total,2);
    assert.equal(result.data[1].page_id,null);
    assert.equal(result.data[1].page_title,'旧ページ');
    assert.equal(result.data[1].form_name,'旧フォーム');
    assert.equal('answers' in result.data[0],false);
});
test('empty filter result with Laravel-style page 1 is valid', () => {
    assert.deepEqual(validateSubmissionList({data:[],current_page:1,per_page:20,total:0,last_page:1},query).data,[]);
});
test('second page validated with one remaining row', () => {
    const q={...query,page:2,perPage:1};
    const r=validateSubmissionList({data:[second],current_page:2,per_page:1,total:2,last_page:2},q);
    assert.equal(r.current_page,2);
    assert.equal(r.data[0].id,807);
});
test('page/form filters match all response rows', () => {
    const data=validateSubmissionList({data:[first],current_page:1,per_page:20,total:1,last_page:1},{...query,pageId:103,formKey:'form-contact'});
    assert.equal(data.data[0].id,808);
});
test('same timestamp is ordered by descending ID', () => {
    const raw=list(); raw.data[1].submitted_at=first.submitted_at;
    assert.equal(validateSubmissionList(raw,query).data[0].id,808);
    raw.data.reverse();
    assert.throws(()=>validateSubmissionList(raw,query));
});
for(const [label,modify] of [
    ['other site',d=>{d.data[0].site_id=999;}],
    ['duplicate IDs',d=>{d.data[1].id=d.data[0].id;}],
    ['unsafe integer',d=>{d.data[0].id=Number.MAX_SAFE_INTEGER+1;}],
    ['invalid date',d=>{d.data[0].submitted_at='not a date';}],
    ['invalid page ID',d=>{d.data[1].page_id=0;}],
    ['answer body in list',d=>{d.data[0].answers={name:'secret'};}],
    ['schema in list',d=>{d.data[0].form_schema={fields:[]};}],
    ['incorrect total',d=>{d.total=0;}],
    ['incorrect last page',d=>{d.last_page=2;}],
    ['incorrect per page',d=>{d.per_page=30;}],
    ['incorrect current page',d=>{d.current_page=2;}],
    ['unsorted date',d=>{d.data.reverse();}],
]) test('rejects F-02 '+label,()=>{const raw=list();modify(raw);assert.throws(()=>validateSubmissionList(raw,query));});
test('rejects mismatch with applied filter',()=>assert.throws(()=>validateSubmissionList(list(),{...query,pageId:103})));
test('selected IDs restricted to current page, preserving display order',()=>{
    assert.deepEqual(selectedSubmissionIds(list().data,new Set([807,808]),123),[808,807]);
    assert.deepEqual(selectedSubmissionIds(list().data,new Set(),123),[]);
    assert.throws(()=>selectedSubmissionIds([first],new Set([807]),123));
    assert.throws(()=>selectedSubmissionIds([first],new Set([808]),999));
});
test('all eight types: snapshot labels/order, zero, phone string, newlines and optional missing',()=>{
    const result=validateSubmissionDetail(detail(),first);
    assert.deepEqual(result.fields.map(f=>f.label),['旧ラベル','メール','電話','種別','複数','方法','個数','内容','備考']);
    assert.deepEqual(result.fields.map(f=>f.text),['サンプル','sample@example.test','00012345678','旧選択肢B','X、Y','メール','0','1行目\n2行目','未回答']);
    assert.equal('answers' in result,false);
    assert.equal('form_schema' in result,false);
});
test('historical deleted page and form names stay visible',()=>{
    const raw={...detail(),...second};
    const row=validateSubmissionDetail(raw,second);
    assert.equal(row.page_id,null);
    assert.equal(row.page_title,'旧ページ');
    assert.equal(row.form_name,'旧フォーム');
});
test('optional empty checkbox and null number remain unanswered',()=>{
    const raw=detail();raw.answers.multi=[];raw.answers.number=null;
    const result=validateSubmissionDetail(raw,first);
    assert.equal(result.fields[4].text,'未回答');
    assert.equal(result.fields[6].text,'未回答');
});
test('plain-text answers retain markup as text, not transformed',()=>{
    const raw=detail();raw.answers.name='<img src=x onerror=alert(1)>';
    assert.equal(validateSubmissionDetail(raw,first).fields[0].text,raw.answers.name);
});
for(const [label,modify] of [
    ['wrong site',d=>{d.site_id=999;}],
    ['wrong ID',d=>{d.id=999;}],
    ['wrong form identity',d=>{d.form_key='different';}],
    ['changed page metadata',d=>{d.page_title='other';}],
    ['missing schema',d=>{d.form_schema=null;}],
    ['duplicate field IDs',d=>{d.form_schema.fields[1].id='name';}],
    ['over thirty fields',d=>{d.form_schema.fields=Array.from({length:31},(_,i)=>({id:'f'+i,type:'text',label:'項目',required:false}));}],
    ['unknown field type',d=>{d.form_schema.fields[0].type='password';}],
    ['unknown answer key',d=>{d.answers.extra='hidden';}],
    ['required missing',d=>{delete d.answers.name;}],
    ['required blank',d=>{d.answers.name='   ';}],
    ['unknown option ID',d=>{d.answers.radio='bad';}],
    ['duplicate checkbox option',d=>{d.answers.multi=['x','x'];}],
    ['duplicate option definition',d=>{d.form_schema.fields[3].options[1].id='a';}],
    ['checkbox wrong type',d=>{d.answers.multi='x';}],
    ['number string',d=>{d.answers.number='0';}],
    ['number empty string',d=>{d.answers.number='';}],
    ['nonfinite number',d=>{d.answers.number=Infinity;}],
    ['numeric phone',d=>{d.answers.phone=12345678;}],
]) test('rejects F-03 '+label,()=>{const raw=detail();modify(raw);assert.throws(()=>validateSubmissionDetail(raw,first));});
