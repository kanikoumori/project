import { createContainerDeviceLayoutRules } from './ContainerDeviceLayout.js';
import { validateExternalButtonUrl } from './ButtonLinkValidator.js';
import { EmbedBlock } from '../blocks/EmbedBlock.js';

// Candidate render contracts, NOT a persisted schema or migration policy.
// V03 still has open ranges, units, defaults and advanced shapes. Numeric
// fields below are enabled only with an explicit, trusted policy. No defaults
// are added to data or style, and a rejected block must not be silently dropped.
export const CANDIDATE_RENDER_TYPES = Object.freeze([
    'heading', 'text', 'list', 'image', 'button', 'divider', 'embed', 'container'
]);

const str = value => typeof value === 'string';
const bool = value => typeof value === 'boolean';
const positiveId = value => Number.isSafeInteger(value) && value > 0;
const oneOf = (...values) => value => values.includes(value);
const color = value => str(value) && value === value.trim() &&
    /^(?:#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8}|transparent)$/i.test(value);
const lineStyle = oneOf('solid', 'dashed', 'dotted', 'double');
const align = oneOf('left', 'center', 'right');
const isRecord = value => value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));

const numericKeys = Object.freeze([
    'fontSize', 'lineHeight', 'letterSpacing', 'hrThickness', 'hrMargin',
    'listFontSize', 'imageWidth', 'imageRadius', 'imageOpacity',
    'buttonRadius', 'buttonBorderWidth', 'dividerThickness', 'dividerMargin',
    'embedWidth', 'embedHeight', 'padding'
]);

// Policy is trusted caller configuration, but validate/copy it so accidental
// mutation cannot alter the meaning of a previously constructed contract.
function readRules(policy) {
    if (!isRecord(policy)) throw new TypeError('Explicit numeric policy required');
    const rules = {};
    const bounds = {};
    for (const key of Reflect.ownKeys(policy)) {
        const desc = Object.getOwnPropertyDescriptor(policy, key);
        if (!numericKeys.includes(key) || !desc?.enumerable ||
            !Object.hasOwn(desc, 'value')) throw new TypeError('Unknown numeric policy key');
        const range = desc.value;
        if (!Array.isArray(range) || Object.getPrototypeOf(range) !== Array.prototype ||
            range.length !== 2 || Reflect.ownKeys(range).length !== 3) {
            throw new TypeError('Numeric policy requires two bounds');
        }
        const a = Object.getOwnPropertyDescriptor(range, '0');
        const b = Object.getOwnPropertyDescriptor(range, '1');
        if (!a?.enumerable || !b?.enumerable ||
            !Object.hasOwn(a, 'value') || !Object.hasOwn(b, 'value')) {
            throw new TypeError('Invalid numeric policy bounds');
        }
        const min = a.value, max = b.value;
        if (!Number.isFinite(min) || !Number.isFinite(max) || min > max ||
            (key !== 'letterSpacing' && min < 0) ||
            (['fontSize', 'listFontSize', 'lineHeight', 'imageWidth', 'embedWidth', 'embedHeight'].includes(key) && min <= 0) ||
            (key === 'imageOpacity' && max > 100)) {
            throw new TypeError('Invalid numeric policy range: ' + key);
        }
        rules[key] = value => Number.isFinite(value) && value >= min && value <= max;
        bounds[key] = [min, max];
    }
    if (!Object.hasOwn(bounds, 'padding')) throw new TypeError('Explicit padding policy required');
    return { rules, padding: bounds.padding };
}

// These predicates receive detached JSON via prepareBlockRenderInput.
// The input adapter rejects getters, unsafe keys, holes and legacy fields first.
const exact = (record, keys) => isRecord(record) &&
    Reflect.ownKeys(record).length === keys.length &&
    keys.every(key => Object.hasOwn(record, key));
const empty = data => exact(data, []);
const heading = data => exact(data, ['content', 'tag']) && str(data.content) &&
    oneOf('h1', 'h2', 'h3', 'h4', 'h5', 'h6')(data.tag);
const text = data => exact(data, ['content']) && str(data.content);
const list = data => exact(data, ['items']) && Array.isArray(data.items) && data.items.every(str);
const image = data => exact(data, ['image_id', 'alt']) &&
    (data.image_id === null || positiveId(data.image_id)) && str(data.alt);

function linkShape(link) {
    if (!isRecord(link) || !Object.hasOwn(link, 'type')) return false;
    switch (link.type) {
        case 'none': return exact(link, ['type']);
        case 'external': return exact(link, ['type', 'url']) &&
            str(link.url) && validateExternalButtonUrl(link.url) === link.url;
        // An existing link may be deleted/unpublished. This checks shape only.
        // Creation authorization and dynamic URL resolution remain P1-07/API.
        case 'internal': return exact(link, ['type', 'page_id']) && positiveId(link.page_id);
        default: return false;
    }
}
const button = data => exact(data, ['label', 'link']) && str(data.label) && linkShape(data.link);

const embedResolvers = Object.freeze({
    youtube: value => EmbedBlock.getYouTubeEmbedUrl(value),
    maps: value => EmbedBlock.getGoogleMapsEmbedUrl(value),
    instagram: value => EmbedBlock.getInstagramEmbedUrl(value),
    x: value => EmbedBlock.getXPostUrl(value)
});
function embed(data) {
    if (!exact(data, ['embedType', 'url']) || !str(data.embedType) ||
        !Object.hasOwn(embedResolvers, data.embedType) || !str(data.url)) return false;
    // Empty draft is supported by the existing embed editor. Nonempty values
    // must be URLs (never raw iframe/HTML); this also prevents the DOMParser
    // branch of the existing maps helper. No embed/network action is performed.
    if (data.url === '') return true;
    return validateExternalButtonUrl(data.url) === data.url &&
        typeof embedResolvers[data.embedType](data.url) === 'string';
}

export function createBlockRenderContracts(numericPolicy) {
    const { rules, padding } = readRules(numericPolicy);
    const only = (...keys) => Object.fromEntries(
        keys.filter(key => Object.hasOwn(rules, key)).map(key => [key, rules[key]])
    );
    const textStyle = {
        ...only('fontSize', 'lineHeight', 'letterSpacing'), color, align,
        bold: bool, italic: bool, underline: bool, strike: bool
    };
    const contract = (validateData, styleRules) => {
        const frozen = Object.freeze(styleRules);
        return Object.freeze({ validateData, styleRulesForData: () => frozen });
    };
    return Object.freeze({
        heading: contract(heading, { ...textStyle }),
        text: contract(text, { ...textStyle, ...only('hrThickness', 'hrMargin'),
            hrEnabled: bool, hrColor: color, hrStyle: lineStyle }),
        list: contract(list, { ...only('listFontSize'), listColor: color,
            listStyle: oneOf('disc', 'circle', 'square', 'decimal', 'none'),
            listPosition: oneOf('inside', 'outside'), listBold: bool, listItalic: bool,
            listUnderline: bool, listStrike: bool }),
        image: contract(image, { ...only('imageWidth', 'imageRadius', 'imageOpacity'),
            imageAlign: align }),
        button: contract(button, { ...only('buttonRadius', 'buttonBorderWidth'),
            buttonColor: color, buttonTextColor: color, buttonBorderColor: color,
            buttonBorderStyle: lineStyle }),
        divider: contract(empty, { ...only('dividerThickness', 'dividerMargin'),
            dividerStyle: lineStyle, dividerColor: color }),
        embed: contract(embed, { ...only('embedWidth', 'embedHeight') }),
        container: contract(empty, { ...createContainerDeviceLayoutRules(...padding),
            backgroundColor: color })
    });
}
// Table/form contract details, height/width and buttonSizeMode are deliberately
// not accepted here; require agreed rules rather than losing data or guessing.
