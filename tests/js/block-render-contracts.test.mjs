import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareBlockRenderInput } from '../../resources/js/editor/services/BlockRenderInput.js';
import { CANDIDATE_RENDER_TYPES, createBlockRenderContracts } from
    '../../resources/js/editor/services/BlockRenderContracts.js';

// Example policy for this isolated review, not an approved persistence limit.
const policy = {
    fontSize: [8, 128], lineHeight: [0.5, 3], letterSpacing: [-5, 20],
    hrThickness: [1, 20], hrMargin: [0, 100], listFontSize: [8, 128],
    imageWidth: [1, 100], imageRadius: [0, 50], imageOpacity: [0, 100],
    buttonRadius: [0, 50], buttonBorderWidth: [0, 20],
    dividerThickness: [1, 20], dividerMargin: [0, 100],
    embedWidth: [20, 100], embedHeight: [150, 800], padding: [0, 200]
};
const contracts = createBlockRenderContracts(policy);
const block = (type, data, desktop = {}, mobile = {}) => ({
    id: 123, parent_id: 14, sort_order: 7, type, data,
    settings: { schemaVersion: 1, desktop, mobile }
});
const render = (b, device = 'desktop', c = contracts) => prepareBlockRenderInput(b, device, c);
const fails = (b, c = contracts) => assert.throws(() => render(b, 'desktop', c), TypeError);

const examples = [
    ['heading', { content: '  題名\n', tag: 'h2' }, { fontSize: 32, bold: true }, { fontSize: 20 }],
    ['text', { content: '  A\n\nB  ' }, { color: '#aabbcc', hrEnabled: true, hrMargin: 10 }, { hrEnabled: false, hrMargin: 0 }],
    ['list', { items: ['  A\n', '', 'B  '] }, { listStyle: 'square', listFontSize: 16 }, { listStyle: 'none' }],
    ['image', { image_id: 17, alt: '  ALT  ' }, { imageWidth: 80, imageOpacity: 100 }, { imageOpacity: 0 }],
    ['button', { label: 'リンク', link: { type: 'internal', page_id: 77 } }, { buttonRadius: 12, buttonColor: '#ffffff' }, { buttonRadius: 0 }],
    ['divider', {}, { dividerStyle: 'double', dividerMargin: 16 }, { dividerMargin: 0 }],
    ['embed', { embedType: 'youtube', url: 'https://www.youtube.com/watch?v=abcdefghijk' }, { embedWidth: 80, embedHeight: 400 }, { embedWidth: 100 }],
    ['container', {}, { direction: 'row', gap: 16, padding: { right: 10, top: 8 } }, { direction: 'column', gap: 0, padding: { right: 0 } }]
];
test('eight review contracts use actual JSON-01 projection without content/identity mutation', () => {
    assert.deepEqual(CANDIDATE_RENDER_TYPES, examples.map(e => e[0]));
    for (const [type, data, desktop, mobile] of examples) {
        const b = block(type, data, desktop, mobile);
        const before = structuredClone(b);
        assert.deepEqual(render(b), { type, data, style: desktop });
        const expected = { ...desktop, ...mobile };
        if (type === 'container') expected.padding = { ...desktop.padding, ...mobile.padding };
        assert.deepEqual(render(b, 'mobile'), { type, data, style: expected });
        assert.deepEqual(b, before);
    }
});
test('empty text/list, null image, empty embed draft and absent styles remain explicit', () => {
    for (const [type, data] of [
        ['text', { content: '' }], ['list', { items: [] }],
        ['image', { image_id: null, alt: '' }], ['embed', { embedType: 'maps', url: '' }]
    ]) assert.deepEqual(render(block(type, data)), { type, data, style: {} });
});
test('wrong type, missing/extra fields, legacy shapes and numeric string IDs fail closed', () => {
    for (const [type, data] of [
        ['heading', { content: 'x', tag: 'script' }], ['heading', {content:'x'}], ['heading', {content:'x',tag:'h1\n'}],
        ['text', { content: 0 }], ['text', {content:'x',style:{}}],
        ['list', { items: [null] }], ['image', {image_id:'7',alt:''}],
        ['image', {image_id:0,alt:''}], ['image', {image_id:null,alt:'',src:'x'}],
        ['divider', {content:''}], ['container', {children:[]}],
        ['button', {label:'x',link:{type:'none',url:'x'}}]
    ]) fails(block(type, data));
});
test('literal markup-like text is preserved as data only, not interpreted', () => {
    const value = '<img src=x onerror=alert(1)>\n  ';
    assert.equal(render(block('text',{content:value})).data.content, value);
    assert.deepEqual(render(block('list',{items:[value]})).data.items, [value]);
});
test('button link shape, trusted external validator and numeric internal ID', () => {
    for (const link of [{type:'none'}, {type:'external',url:'https://example.com/a?q=1'},
        {type:'internal',page_id:42}]) {
        const b = block('button', {label:'x',link});
        assert.deepEqual(render(b).data.link, link);
    }
    for (const link of [{type:'internal',page_id:'42'}, {type:'internal',page_id:42,url:'https://example.com'},
        {type:'external',url:'javascript:alert(1)'},{type:'external',url:'//example.com'},
        {type:'external',url:'https://user@example.com'}, {type:'external',url:' https://example.com '},
        {type:'external',url:'https://example.com\\x'}]) fails(block('button',{label:'x',link}));
});
test('embed uses actual service-specific URL rules, without DOM, network or HTML', () => {
    const accepted = [
        ['youtube','https://youtu.be/abcdefghijk'],
        ['maps','https://www.google.com/maps/embed?pb=example'],
        ['instagram','https://www.instagram.com/p/Example/'],
        ['x','https://x.com/example/status/123']
    ];
    for (const [embedType,url] of accepted) assert.equal(render(block('embed',{embedType,url})).data.url,url);
    for (const [embedType,url] of [
        ['youtube','https://example.com/watch?v=abcdefghijk'],
        ['maps','<iframe src="https://www.google.com/maps/embed"></iframe>'],
        ['maps','http://www.google.com/maps/embed'], ['maps','https://user@www.google.com/maps/embed'],
        ['instagram','https://instagram.com/accounts/login'], ['x','https://x.com/example/status/notNumeric'],
        ['unknown','https://example.com'], ['youtube','javascript:alert(1)']
    ]) fails(block('embed',{embedType,url}));
    fails(block('embed',{embedType:['youtube'],url:''}));
});
test('style allowlists and safe scalar types reject arbitrary CSS, cross-type and wrong-device keys', () => {
    for (const style of [{color:'url(https://example.com)'}, {color:'red; display:none'}, {color:'#abc\n'},
        {fontSize:'16'}, {bold:'false'}, {fontSize:Infinity}, {align:'justify'},
        {listColor:'#ffffff'}, {hrEnabled:null}]) fails(block('text',{content:''},{},style));
    assert.deepEqual(render(block('text',{content:''},{color:'transparent',bold:false,letterSpacing:-2})).style,
        {color:'transparent',bold:false,letterSpacing:-2});
});
test('explicit custom bounds only, no implicit defaults, missing numeric policy rejects the key', () => {
    const custom = createBlockRenderContracts({fontSize:[10,20],padding:[0,5]});
    assert.deepEqual(render(block('text',{content:''},{fontSize:10}), 'desktop', custom).style,{fontSize:10});
    fails(block('text',{content:''},{fontSize:21}),custom);
    fails(block('image',{image_id:null,alt:''},{imageWidth:50}),custom);
    fails(block('container',{}, {padding:{left:6}}),custom);
    assert.deepEqual(render(block('container',{}, {padding:{left:5}}, {padding:{left:0}}),'mobile',custom).style,{padding:{left:0}});
});
test('policy is copied and invalid bounds/accessors/unknown keys are not accepted', () => {
    const p = {fontSize:[8,40],padding:[0,10]};
    const c = createBlockRenderContracts(p);
    p.fontSize[1] = 100; p.padding[1] = 200;
    fails(block('heading',{content:'x',tag:'h1'},{fontSize:41}),c);
    fails(block('container',{}, {padding:{bottom:11}}),c);
    for (const bad of [null,{}, {padding:[5,1]}, {padding:[0,'2']}, {padding:[-1,10]},
        {padding:[0,5],foo:[0,1]}, {padding:[0,5],fontSize:[0,40]}, {padding:[0,5],imageOpacity:[0,101]},
        {padding:Object.defineProperty([0,5],'0',{get(){throw Error('getter called');}})}]) {
        assert.throws(() => createBlockRenderContracts(bad), TypeError);
    }
});
test('existing container direction, gap, padding and alignment contracts reused, shared role maintained', () => {
    const b = block('container',{}, {direction:'row',gap:200,padding:{top:1.5,right:10},
        alignItems:'stretch',justifyContent:'space-between'}, {gap:0,padding:{right:0},alignItems:'end'});
    b.settings.role='footer';
    const r=render(b,'mobile');
    assert.equal(r.role,'footer');
    assert.deepEqual(r.style,{direction:'row',gap:0,padding:{top:1.5,right:0},alignItems:'end',justifyContent:'space-between'});
    for (const style of [{gap:201},{direction:'row-reverse'},{alignItems:'baseline'},
        {padding:{horizontal:2}},{justifyContent:'unsafe center'}]) fails(block('container',{},style));
});
test('unresolved table/form and size fields are rejected, not stripped or misclassified as valid', () => {
    fails(block('table',{rows:[]}));
    fails(block('form',{fields:[]}));
    fails(block('button',{label:'x',link:{type:'none'}},{buttonSizeMode:'auto'}));
    fails(block('button',{label:'x',link:{type:'none'}},{buttonWidth:150}));
    fails(block('text',{content:'x'},{height:40}));
    fails(block('container',{}, {width:'100%'}));
});
test('mobile and desktop validate independently and returned data/styles are detached', () => {
    const b = block('list',{items:['a']},{listBold:true},{listBold:false});
    const mobile = render(b,'mobile');
    mobile.data.items[0]='changed'; mobile.style.listBold=true;
    assert.equal(render(b,'mobile').style.listBold,false);
    assert.deepEqual(b.data.items,['a']);
    b.settings.mobile.listBold='false';
    fails(b);
});
