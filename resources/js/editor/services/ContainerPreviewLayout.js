import { resolveContainerDirectionGapCSS } from './ContainerDeviceLayout.js';

// The legacy renderer owns defaults. This bridge only accepts its already
// normalized baseline and, optionally, explicitly supplied direction/gap profiles.
// Never infer new-format settings from a saved block here.
function readProfiles(profiles) {
    if (profiles === null || typeof profiles !== 'object' ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(profiles)) ||
        Reflect.ownKeys(profiles).length !== 2) {
        throw new TypeError('Invalid preview container profiles');
    }
    const fields = {};
    for (const key of ['desktop', 'mobile']) {
        const descriptor = Object.getOwnPropertyDescriptor(profiles, key);
        if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) {
            throw new TypeError('Invalid preview container profile: ' + key);
        }
        fields[key] = descriptor.value;
    }
    return fields;
}

/**
 * Read-only display bridge. Validates both profiles before writing CSS, so
 * unsupported attributes cannot be silently removed. Baseline is an internal
 * normalized legacy layout, not a persistence format or a migration decision.
 * CSS controls the selected device without rebuilding DOM or attaching listeners.
 */
export function applyContainerPreviewLayout(content, baseline, profiles) {
    const fallback = resolveContainerDirectionGapCSS(baseline, {}, 'desktop');
    if (fallback.direction === null || fallback.gap === null) {
        throw new TypeError('Complete preview layout baseline required');
    }
    // The current saved-data path remains exactly the legacy display: it has
    // no independent mobile profile and needs no additional declarations.
    if (profiles === undefined) {
        content.style.flexDirection = fallback.direction;
        content.style.gap = fallback.gap;
        return;
    }

    const { desktop, mobile } = readProfiles(profiles);
    const pc = resolveContainerDirectionGapCSS(desktop, mobile, 'desktop');
    const sp = resolveContainerDirectionGapCSS(desktop, mobile, 'mobile');

    // Each direct content element owns both CSS values. A nested container
    // cannot accidentally inherit its parent's direction/gap projection.
    content.style.setProperty('--saiton-preview-mobile-direction', sp.direction ?? fallback.direction);
    content.style.setProperty('--saiton-preview-mobile-gap', sp.gap ?? fallback.gap);
    content.style.flexDirection = 'var(--saiton-preview-direction, ' + (pc.direction ?? fallback.direction) + ')';
    content.style.gap = 'var(--saiton-preview-gap, ' + (pc.gap ?? fallback.gap) + ')';
    content.dataset.previewDeviceLayout = 'true';
}
