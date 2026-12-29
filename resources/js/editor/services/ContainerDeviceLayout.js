import { resolveDeviceStyles } from './DeviceStyleResolver.js';

const oneOf = (...values) => value => values.includes(value);
const inRange = (min, max) => value =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const sides = Object.freeze(['top', 'right', 'bottom', 'left']);
const directionGapRules = Object.freeze({
    direction: oneOf('row', 'column'),
    gap: inRange(0, 200)
});

// Existing direction/gap rules without selecting a policy for padding or sizes.
export function resolveContainerDirectionGapCSS(desktop, mobile, device) {
    const style = resolveDeviceStyles(desktop, mobile, device, directionGapRules);
    return {
        direction: style.direction ?? null,
        gap: Object.hasOwn(style, 'gap') ? style.gap + 'px' : null
    };
}

/**
 * Trusted container rules for the editor layout candidate. Gap follows the
 * existing 0..200 control. A caller must explicitly supply its padding policy:
 * the shared JSON persistence limits/defaults are not decided by this module.
 * Width, height, background, role, and content are deliberately not accepted.
 */
export function createContainerDeviceLayoutRules(minPadding, maxPadding) {
    if (!Number.isFinite(minPadding) || !Number.isFinite(maxPadding) ||
        minPadding < 0 || maxPadding < minPadding) {
        throw new TypeError('A valid padding policy is required');
    }
    return Object.freeze({
        ...directionGapRules,
        padding: Object.freeze(Object.fromEntries(
            sides.map(side => [side, inRange(minPadding, maxPadding)])
        )),
        alignItems: oneOf('start', 'center', 'end', 'stretch'),
        justifyContent: oneOf('start', 'center', 'end', 'space-between', 'space-around')
    });
}

const alignmentCSS = value =>
    value === 'start' ? 'flex-start' : value === 'end' ? 'flex-end' : value;

/**
 * Pure, allowlisted CSS projection of an already separate desktop/mobile pair.
 * An absent field is represented by null in this INTERNAL projection, not JSON:
 * a future renderer must restore its own baseline for that property.
 * No default, DOM mutation, legacy dataset write, history or save occurs here.
 */
export function resolveContainerDeviceLayoutCSS(desktop, mobile, device, minPadding, maxPadding) {
    const style = resolveDeviceStyles(
        desktop, mobile, device, createContainerDeviceLayoutRules(minPadding, maxPadding)
    );
    const css = {
        'flex-direction': style.direction ?? null,
        gap: Object.hasOwn(style, 'gap') ? style.gap + 'px' : null
    };
    for (const side of sides) {
        css['padding-' + side] = Object.hasOwn(style.padding ?? {}, side)
            ? style.padding[side] + 'px' : null;
    }
    css['align-items'] = Object.hasOwn(style, 'alignItems')
        ? alignmentCSS(style.alignItems) : null;
    css['justify-content'] = Object.hasOwn(style, 'justifyContent')
        ? alignmentCSS(style.justifyContent) : null;
    return css;
}
