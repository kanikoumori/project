import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    createContainerDeviceLayoutRules,
    resolveContainerDeviceLayoutCSS
} from '../../resources/js/editor/services/ContainerDeviceLayout.js';
import {
    readDeviceStyle, setDeviceStyle, resetMobileStyle
} from '../../resources/js/editor/services/DeviceStyleEditor.js';

// 0..200 is an explicit local test policy, not a saved JSON contract.
const rules = createContainerDeviceLayoutRules(0, 200);
const css = (desktop, mobile = {}, device = 'desktop') =>
    resolveContainerDeviceLayoutCSS(desktop, mobile, device, 0, 200);

test('container rule set is limited to layout fields and four padding sides', () => {
    assert.deepEqual(Object.keys(rules), ['direction', 'gap', 'padding', 'alignItems', 'justifyContent']);
    assert.deepEqual(Object.keys(rules.padding), ['top', 'right', 'bottom', 'left']);
    assert.ok(Object.isFrozen(rules) && Object.isFrozen(rules.padding));
    for (const field of ['content', 'image_id', 'link', 'role', 'width', 'height', 'backgroundColor']) {
        assert.throws(() => css({ [field]: 1 }), TypeError);
    }
    assert.throws(() => css({ padding: { inline: 1 } }), TypeError);
});

test('padding policy must be explicit and is separate from gap validation', () => {
    for (const args of [[], [-1, 200], [10, 9], [0, Infinity], ['0', 200]]) {
        assert.throws(() => createContainerDeviceLayoutRules(...args), TypeError);
    }
    const projected = resolveContainerDeviceLayoutCSS({ gap: 200, padding: { top: 10 } }, {}, 'desktop', 5, 10);
    assert.equal(projected.gap, '200px');
    assert.equal(projected['padding-top'], '10px');
    assert.throws(() => resolveContainerDeviceLayoutCSS({ padding: { top: 0 } }, {}, 'desktop', 5, 10), TypeError);
});

test('existing direction and gap limits, including zero and decimals', () => {
    assert.equal(css({direction: 'row', gap: 0})['flex-direction'], 'row');
    assert.equal(css({gap: 0}).gap, '0px');
    assert.equal(css({direction: 'column', gap: 12.5}).gap, '12.5px');
    assert.equal(css({gap: 200}).gap, '200px');
    for (const gap of [-1, 201, '16', '16px', Infinity, NaN, false, null]) {
        assert.throws(() => css({gap}), TypeError);
    }
    for (const direction of ['row-reverse', 'ROW', 'grid', null]) {
        assert.throws(() => css({direction}), TypeError);
    }
});

test('alignment allowlists project CSS keywords without arbitrary values', () => {
    for (const [value, mapped] of [['start', 'flex-start'], ['center', 'center'], ['end', 'flex-end'], ['stretch', 'stretch']]) {
        assert.equal(css({alignItems: value})['align-items'], mapped);
    }
    for (const [value, mapped] of [['start', 'flex-start'], ['center', 'center'], ['end', 'flex-end'],
        ['space-between', 'space-between'], ['space-around', 'space-around']]) {
        assert.equal(css({justifyContent: value})['justify-content'], mapped);
    }
    assert.throws(() => css({alignItems: 'space-between'}), TypeError);
    assert.throws(() => css({justifyContent: 'stretch'}), TypeError);
    assert.throws(() => css({alignItems: 'center; display:none'}), TypeError);
});

test('each padding side projects typed finite values, no raw CSS', () => {
    const padding = {top: 0, right: 12.5, bottom: 200, left: 7};
    const p = css({padding});
    for (const [side, value] of Object.entries(padding)) assert.equal(p['padding-' + side], value + 'px');
    for (const top of [-1, 201, '0', 'calc(1px)', Infinity, false, null]) {
        assert.throws(() => css({padding: {top}}), TypeError);
    }
});

test('desktop and mobile projection respects inherited siblings and explicit zero', () => {
    const desktop = Object.freeze({direction: 'row', gap: 16,
        padding: Object.freeze({top: 10, right: 24, bottom: 8, left: 12}), alignItems: 'center'});
    const mobile = Object.freeze({direction: 'column', gap: 0, padding: Object.freeze({right: 0})});
    const pc = css(desktop, mobile);
    const sp = css(desktop, mobile, 'mobile');
    assert.equal(pc['flex-direction'], 'row');
    assert.equal(pc.gap, '16px');
    assert.equal(pc['padding-right'], '24px');
    assert.equal(sp['flex-direction'], 'column');
    assert.equal(sp.gap, '0px');
    assert.equal(sp['padding-right'], '0px');
    assert.equal(sp['padding-top'], '10px');
    assert.equal(sp['padding-bottom'], '8px');
    assert.equal(sp['padding-left'], '12px');
    assert.equal(sp['align-items'], 'center');
    assert.deepEqual(css(desktop, mobile), pc);
});

test('absent CSS fields remain explicit reset signals without invented defaults', () => {
    assert.deepEqual(css({}), {
        'flex-direction': null, gap: null, 'padding-top': null, 'padding-right': null,
        'padding-bottom': null, 'padding-left': null, 'align-items': null, 'justify-content': null
    });
    const mobile = {padding: {top: 12}, justifyContent: 'end'};
    assert.equal(css({}, mobile, 'mobile')['padding-top'], '12px');
    assert.equal(css({}, mobile, 'mobile')['justify-content'], 'flex-end');
    assert.equal(css({}, mobile)['padding-top'], null);
    assert.equal(css({}, mobile)['justify-content'], null);
});

test('approved edit and reset services operate with these container-specific rules', () => {
    const desk = {gap: 16, padding: {top: 10, right: 20}};
    const edited = setDeviceStyle(desk, {}, 'mobile', ['padding', 'top'], 0, rules);
    assert.deepEqual(readDeviceStyle(edited.desktop, edited.mobile, 'mobile', ['padding', 'top'], rules),
        {source: 'mobile', value: 0});
    assert.equal(css(edited.desktop, edited.mobile, 'mobile')['padding-top'], '0px');
    assert.equal(css(edited.desktop, edited.mobile, 'mobile')['padding-right'], '20px');
    const reset = resetMobileStyle(edited.desktop, edited.mobile, ['padding', 'top'], rules);
    assert.deepEqual(reset.mobile, {});
    assert.equal(css(reset.desktop, reset.mobile, 'mobile')['padding-top'], '10px');
    assert.deepEqual(desk, {gap: 16, padding: {top: 10, right: 20}});
    assert.throws(() => setDeviceStyle(desk, {}, 'mobile', ['gap'], 201, rules), TypeError);
});

test('invalid mobile input is rejected even when desktop is displayed', () => {
    assert.throws(() => css({gap: 10}, {gap: '0'}), TypeError);
    assert.throws(() => css({}, {padding: {top: 201}}), TypeError);
    assert.throws(() => css({}, {}, 'tablet'), TypeError);
    assert.throws(() => css(JSON.parse('{"__proto__":{"polluted":true}}')), TypeError);
});
