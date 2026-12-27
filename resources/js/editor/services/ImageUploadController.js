// P1-06: independent client-side upload state. The host provides the
// transport and policy; no endpoint, CSS, editor DOM, history or save is called.
const positiveInt = value => Number.isSafeInteger(value) && value > 0;

function normalizePolicy(policy) {
    if (!policy || !positiveInt(policy.maxBytes) ||
        !Array.isArray(policy.allowedTypes) || policy.allowedTypes.length === 0 ||
        ![...policy.allowedTypes].every(type => typeof type === 'string' && /^image\/[a-z0-9.+-]+$/.test(type))) {
        throw new TypeError('Explicit upload policy is required');
    }
    return {
        maxBytes: policy.maxBytes,
        allowedTypes: new Set(policy.allowedTypes),
    };
}

function validateFile(file, policy) {
    if (!file || typeof file.name !== 'string' || !file.name ||
        !positiveInt(file.size) || typeof file.type !== 'string') {
        return 'INVALID_FILE';
    }
    if (!policy.allowedTypes.has(file.type)) return 'INVALID_IMAGE_TYPE';
    if (file.size > policy.maxBytes) return 'IMAGE_TOO_LARGE';
    return null;
}

// I-01 design response. Fail closed; don't trust a returned arbitrary URL.
// The server remains responsible for ownership, content and file-size validation.
function validateResponse(response, siteId, file) {
    return response !== null && typeof response === 'object' && !Array.isArray(response) &&
        ['id', 'site_id', 'filename', 'mime_type', 'file_size', 'url']
            .every(key => Object.hasOwn(response, key)) &&
        positiveInt(response.id) && response.site_id === siteId &&
        typeof response.filename === 'string' && response.filename.length > 0 &&
        response.mime_type === file.type && response.file_size === file.size &&
        response.url === `/images/${response.id}`;
}

const imageUrl = imageId => imageId === null ? null : `/images/${imageId}`;

/**
 * Manage one image selection. The initial ID is already supplied by the host.
 * Transport must resolve to the I-01 design response and reject on failure.
 * This module never saves a block or claims that upload equals block save.
 */
export function createImageUploadController({
    siteId, initialImageId = null, policy, upload,
}) {
    if (!positiveInt(siteId) ||
        (initialImageId !== null && !positiveInt(initialImageId)) ||
        typeof upload !== 'function') {
        throw new TypeError('Invalid upload context');
    }
    const rules = normalizePolicy(policy);
    let state = Object.freeze({
        phase: 'idle', imageId: initialImageId, displayUrl: imageUrl(initialImageId),
        progress: null, error: null,
    });
    let active = null;
    const listeners = new Set();

    function update(changes) {
        state = Object.freeze({ ...state, ...changes });
        for (const listener of [...listeners]) {
            // A view failure must not change the result of an upload.
            try { listener(state); } catch { /* view owns its errors */ }
        }
    }

    function fail(error) {
        update({ phase: 'failed', progress: null, error });
        return { ok: false, error };
    }

    async function start(file) {
        if (active) return { ok: false, error: 'UPLOAD_IN_PROGRESS' };
        const invalid = validateFile(file, rules);
        if (invalid) return fail(invalid);

        // The browser File metadata is immutable. Snapshot the checked fields
        // for transports/test doubles, without copying file bytes.
        const expected = { type: file.type, size: file.size };
        const task = new AbortController();
        active = task;
        update({ phase: 'uploading', progress: null, error: null });

        try {
            if (active !== task) return { ok: false, error: 'UPLOAD_CANCELLED' };
            const response = await upload({
                siteId, file, signal: task.signal,
                onProgress(percent) {
                    if (active !== task || !Number.isFinite(percent) ||
                        percent < 0 || percent > 100 ||
                        (state.progress !== null && percent < state.progress)) return;
                    update({ progress: percent });
                },
            });
            if (active !== task) return { ok: false, error: 'UPLOAD_CANCELLED' };

            if (!validateResponse(response, siteId, expected)) {
                active = null;
                return fail('INVALID_UPLOAD_RESPONSE');
            }
            const id = response.id;
            active = null;
            update({
                phase: 'uploaded', imageId: id, displayUrl: imageUrl(id),
                progress: null, error: null,
            });
            return { ok: true, imageId: id };
        } catch {
            if (active !== task) return { ok: false, error: 'UPLOAD_CANCELLED' };
            active = null;
            return fail('UPLOAD_FAILED');
        }
    }

    return {
        getState: () => state,
        subscribe(listener) {
            if (typeof listener !== 'function') throw new TypeError('Invalid listener');
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        start,
        cancel() {
            if (!active) return false;
            const task = active;
            active = null;
            update({ phase: 'idle', progress: null, error: null });
            task.abort();
            return true;
        },
    };
}
