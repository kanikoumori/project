import { createContainerDeviceLayoutRules, resolveContainerDeviceLayoutCSS } from './ContainerDeviceLayout.js';
import { setDeviceStyle, resetMobileStyle } from './DeviceStyleEditor.js';

// Only direction/gap are confirmed for this editor connection. Padding is
// deliberately unavailable; (0, 0) is an unused projection policy, not a limit
// for persisted JSON.
const { direction, gap } = createContainerDeviceLayoutRules(0, 0);
const rules = Object.freeze({ direction, gap });
const previews = new WeakMap();
const properties = [
    ['direction', 'flex-direction'],
    ['gap', 'gap']
];

export function readContainerDesktopLayout(block) {
    const raw = Number(block.dataset.gap);
    return {
        direction: block.dataset.direction === 'row' ? 'row' : 'column',
        gap: Number.isFinite(raw) && raw >= 0 && raw <= 200 ? raw : 16
    };
}

export function isContainerDeviceMode(block, mode) {
    return block.closest('.canvas-wrapper')?.dataset.deviceView === mode;
}

function directContent(block) {
    const contents = [...block.children].filter(child =>
        child.classList.contains('container-content')
    );
    return contents.length === 1 ? contents[0] : null;
}

// Use a mobile-only CSS layer over legacy inline layout. The original inline
// declarations and the serialized block dataset remain owned by the editor.
// Inheritance means no CSS override, including inside nested containers.
function project(content, desktop, mobile) {
    const css = resolveContainerDeviceLayoutCSS(desktop, mobile, 'mobile', 0, 0);
    for (const [field, cssKey] of properties) {
        const attr = 'data-saiton-mobile-preview-' + field;
        const variable = '--saiton-mobile-preview-' + field;
        if (Object.hasOwn(mobile, field)) {
            content.style.setProperty(variable, css[cssKey]);
            content.setAttribute(attr, '');
        } else {
            content.removeAttribute(attr);
            content.style.removeProperty(variable);
        }
    }
    if (Object.keys(mobile).length) {
        previews.set(content, mobile);
    } else {
        previews.delete(content);
    }
}

/** Editors are temporary, bound to the current DOM node, and never saved. */
export function bindContainerDevicePreview({ block, panel, canEdit }) {
    const directionInput = panel.querySelector('#container-mobile-preview-direction');
    const gapInput = panel.querySelector('#container-mobile-preview-gap');
    const reset = panel.querySelector('#container-mobile-preview-reset');
    const content = directContent(block);
    if (!directionInput || !gapInput || !reset) return false;

    const current = () => previews.get(content) ?? {};
    const sync = () => {
        const mobile = current();
        directionInput.value = mobile.direction ?? '';
        gapInput.value = Object.hasOwn(mobile, 'gap') ? String(mobile.gap) : '';
        reset.disabled = !content || Object.keys(mobile).length === 0;
    };
    const allowed = input =>
        content && directContent(block) === content &&
        canEdit(input) && isContainerDeviceMode(block, 'mobile');

    directionInput.disabled = !content;
    gapInput.disabled = !content;
    sync();

    const change = (input, field, value, inherit) => {
        if (!allowed(input)) return;
        const desktop = readContainerDesktopLayout(block);
        const mobile = current();
        const next = inherit
            ? resetMobileStyle(desktop, mobile, [field], rules)
            : setDeviceStyle(desktop, mobile, 'mobile', [field], value, rules);
        project(content, desktop, next.mobile);
        sync();
    };

    directionInput.addEventListener('change', () => {
        if (!allowed(directionInput)) return;
        const value = directionInput.value;
        if (value !== '' && !rules.direction(value)) {
            sync();
            return;
        }
        change(directionInput, 'direction', value, value === '');
    });

    gapInput.addEventListener('change', () => {
        if (!allowed(gapInput)) return;
        const inherit = gapInput.value === '';
        const value = gapInput.valueAsNumber;
        if (!gapInput.validity.valid || (!inherit && !rules.gap(value))) {
            sync();
            return;
        }
        change(gapInput, 'gap', value, inherit);
    });

    reset.addEventListener('click', () => {
        if (!allowed(reset)) return;
        project(content, readContainerDesktopLayout(block), {});
        sync();
    });
    return true;
}
