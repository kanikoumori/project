import { resolveContainerDeviceLayoutCSS } from './ContainerDeviceLayout.js';

// Only controlled inline declarations are owned. Capture gap as two longhands
// so restoring a pre-existing asymmetric gap never destroys either value.
const properties = Object.freeze([
    'flex-direction', 'row-gap', 'column-gap',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'align-items', 'justify-content'
]);
const owned = new WeakSet();

function ownContent(block) {
    if (block?.dataset?.type !== 'container') throw new TypeError('Not a container');
    const matches = Array.from(block.children).filter(child =>
        child.classList.contains('container-content'));
    if (matches.length !== 1) throw new TypeError('Expected one direct container-content');
    return matches[0];
}

function snapshot(style) {
    return properties.map(key => ({
        value: style.getPropertyValue(key),
        priority: style.getPropertyPriority(key)
    }));
}

const sameEntry = (a, b) => a.value === b.value && a.priority === b.priority;
const same = (a, b) => a.every((entry, index) => sameEntry(entry, b[index]));

function write(style, values) {
    const before = snapshot(style);
    properties.forEach((key, index) => {
        const entry = values[index];
        if (sameEntry(before[index], entry)) return;
        if (entry.value === '') style.removeProperty(key);
        else style.setProperty(key, entry.value, entry.priority);
    });
}

/**
 * Reversible drawing-only binding for a container's own content element.
 * Not wired to the live editor: a future adapter coordinates ownership with
 * legacy property controls, obtains approved persisted profiles, and assures
 * atomic history/save. Do not use this binding to simulate persisted editing.
 * Caller must dispose before legacy controls replace controlled declarations.
 */
export function createContainerDeviceLayoutRenderer(block, minPadding, maxPadding) {
    const content = ownContent(block);
    // Validate explicit policy without inventing defaults.
    resolveContainerDeviceLayoutCSS({}, {}, 'desktop', minPadding, maxPadding);
    if (owned.has(content)) throw new Error('Container already has a layout renderer');

    const style = content.style;
    const baseline = snapshot(style);
    let current = baseline;
    let disposed = false;
    let faulted = false;

    function checked() {
        if (disposed || faulted) throw new Error('Layout renderer is inactive');
        if (ownContent(block) !== content || content.style !== style) {
            throw new Error('Container content was replaced');
        }
        if (!same(snapshot(style), current)) {
            throw new Error('Controlled layout changed outside this renderer');
        }
    }

    function apply(values) {
        checked();
        if (same(current, values)) return false;
        const previous = current;
        try {
            write(style, values);
            // CSSOM may normalize values; retain exactly what the browser owns.
            current = snapshot(style);
            return !same(previous, current);
        } catch (error) {
            try {
                write(style, previous);
                if (!same(snapshot(style), previous)) throw new Error('Rollback mismatch');
            } catch (rollbackError) {
                faulted = true;
                throw new AggregateError([error, rollbackError], 'Layout restoration failed');
            }
            throw error;
        }
    }

    const binding = Object.freeze({
        render(desktop, mobile, device) {
            // Validate the complete pair before modifying a single declaration.
            const projection = resolveContainerDeviceLayoutCSS(
                desktop, mobile, device, minPadding, maxPadding
            );
            return apply(properties.map((key, index) => {
                const projected = projection[key === 'row-gap' || key === 'column-gap' ? 'gap' : key];
                return projected === null
                    ? baseline[index]
                    : { value: projected, priority: baseline[index].priority };
            }));
        },
        restore() { return apply(baseline); },
        dispose() {
            if (disposed) return;
            apply(baseline);
            disposed = true;
            owned.delete(content);
        }
    });

    owned.add(content);
    return binding;
}
