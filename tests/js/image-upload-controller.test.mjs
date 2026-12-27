import test from 'node:test';
import assert from 'node:assert/strict';
import { createImageUploadController } from '../../resources/js/editor/services/ImageUploadController.js';

// Small synthetic policy deliberately not an approved production byte limit.
const policy = () => ({ maxBytes: 10, allowedTypes: ['image/png', 'image/jpeg'] });
const file = (overrides = {}) => Object.freeze({ name: 'sample.png', type: 'image/png', size: 8, ...overrides });
const reply = (id = 501, overrides = {}) => ({
    id, site_id: 7, filename: 'sample.png', mime_type: 'image/png',
    file_size: 8, url: `/images/${id}`, ...overrides,
});

function deferred() {
    let resolve, reject;
    const promise = new Promise((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
}
function setup(options = {}) {
    const requests = [];
    const tasks = [];
    const controller = createImageUploadController({
        siteId: 7, initialImageId: 99, policy: policy(),
        upload(request) {
            requests.push(request);
            const task = deferred();
            tasks.push(task);
            return task.promise;
        },
        ...options,
    });
    const states = [];
    controller.subscribe(state => states.push(state));
    return { controller, requests, tasks, states };
}
function assertPrior(controller, id = 99) {
    assert.equal(controller.getState().imageId, id);
    assert.equal(controller.getState().displayUrl, id === null ? null : `/images/${id}`);
}

test('requires explicit policy, valid numeric context and injected transport', () => {
    for (const options of [
        { policy: undefined }, { policy: { maxBytes: 0, allowedTypes: ['image/png'] } },
        { policy: { maxBytes: 10, allowedTypes: [] } }, { policy: { maxBytes: 10, allowedTypes: Array(1) } },
        { policy: { maxBytes: 10, allowedTypes: ['text/html'] } },
        { siteId: '7' }, { initialImageId: 0 }, { upload: null },
    ]) assert.throws(() => setup(options), TypeError);
});

test('initial image or no image remains idle with no transport calls', () => {
    for (const id of [99, null]) {
        const f = setup({ initialImageId: id });
        assertPrior(f.controller, id);
        assert.deepEqual(f.controller.getState(), {
            phase: 'idle', imageId: id, displayUrl: id === null ? null : `/images/${id}`,
            progress: null, error: null,
        });
        assert.equal(f.requests.length, 0);
        assert.equal(f.states.length, 0);
    }
});

test('file type and size use the supplied policy with no hard-coded production limit', async () => {
    const f = setup();
    for (const [input, error] of [
        [null, 'INVALID_FILE'], [file({ size: 0 }), 'INVALID_FILE'],
        [file({ size: 1.2 }), 'INVALID_FILE'],
        [file({ type: 'image/svg+xml' }), 'INVALID_IMAGE_TYPE'],
        [file({ type: '' }), 'INVALID_IMAGE_TYPE'],
        [file({ size: 11 }), 'IMAGE_TOO_LARGE'],
    ]) {
        assert.deepEqual(await f.controller.start(input), { ok: false, error });
        assertPrior(f.controller);
        assert.equal(f.controller.getState().phase, 'failed');
    }
    assert.equal(f.requests.length, 0);
    const pending = f.controller.start(file({ size: 10 }));
    assert.equal(f.requests.length, 1);
    f.tasks[0].resolve(reply(501, { file_size: 10 }));
    assert.deepEqual(await pending, { ok: true, imageId: 501 });
});

test('policy is copied and later mutations do not alter allowed inputs', async () => {
    const rules = policy();
    const f = setup({ policy: rules });
    rules.maxBytes = 1;
    rules.allowedTypes.length = 0;
    const pending = f.controller.start(file());
    assert.equal(f.requests.length, 1);
    f.tasks[0].resolve(reply());
    assert.deepEqual(await pending, { ok: true, imageId: 501 });
});

test('old image survives uploading and changes only after a valid success', async () => {
    const f = setup();
    const selected = file();
    const pending = f.controller.start(selected);
    assertPrior(f.controller);
    assert.equal(f.controller.getState().phase, 'uploading');
    assert.equal(f.requests[0].siteId, 7);
    assert.equal(f.requests[0].file, selected);
    assert.equal(f.requests[0].signal.aborted, false);
    f.requests[0].onProgress(40);
    assertPrior(f.controller);
    assert.equal(f.controller.getState().progress, 40);
    f.tasks[0].resolve(reply());
    assert.deepEqual(await pending, { ok: true, imageId: 501 });
    assert.deepEqual(f.controller.getState(), {
        phase: 'uploaded', imageId: 501, displayUrl: '/images/501', progress: null, error: null,
    });
});

test('network or transport rejection leaves previous image and permits retry', async () => {
    const f = setup();
    const failed = f.controller.start(file());
    f.tasks[0].reject(new Error('transport failed'));
    assert.deepEqual(await failed, { ok: false, error: 'UPLOAD_FAILED' });
    assertPrior(f.controller);
    const retried = f.controller.start(file());
    f.tasks[1].resolve(reply(502));
    assert.deepEqual(await retried, { ok: true, imageId: 502 });
    assertPrior(f.controller, 502);
});

test('invalid response or another site cannot replace the image', async () => {
    for (const response of [
        null, { id: 501 }, reply(501, { site_id: 8 }), reply(501, { id: '501' }),
        reply(501, { url: 'https://evil.example/images/501' }),
        reply(501, { url: '/images/502' }), reply(501, { url: '//example.test/images/501' }),
        reply(501, { url: 'javascript:alert(1)' }), reply(501, { filename: '' }),
        reply(501, { file_size: 9 }), reply(501, { mime_type: 'image/jpeg' }),
        Object.create(reply()),
    ]) {
        const f = setup();
        const pending = f.controller.start(file());
        f.tasks[0].resolve(response);
        assert.deepEqual(await pending, { ok: false, error: 'INVALID_UPLOAD_RESPONSE' });
        assertPrior(f.controller);
    }
});

test('failed replacement keeps newly uploaded image and also works from null', async () => {
    const f = setup({ initialImageId: null });
    const failed = f.controller.start(file());
    f.tasks[0].reject(new Error());
    await failed;
    assertPrior(f.controller, null);
    const success = f.controller.start(file());
    f.tasks[1].resolve(reply());
    await success;
    const another = f.controller.start(file());
    f.tasks[2].reject(new Error());
    await another;
    assertPrior(f.controller, 501);
});

test('progress never decreases or accepts malformed numbers; late progress ignored', async () => {
    const f = setup();
    const pending = f.controller.start(file());
    const progress = f.requests[0].onProgress;
    progress(25);
    for (const invalid of [10, -1, 101, '50', NaN, Infinity]) progress(invalid);
    assert.equal(f.controller.getState().progress, 25);
    progress(100);
    assert.equal(f.controller.getState().progress, 100);
    f.tasks[0].resolve(reply());
    await pending;
    const state = f.controller.getState();
    progress(100);
    assert.equal(f.controller.getState(), state);
});

test('concurrent starts while uploading are refused without affecting active upload', async () => {
    const f = setup();
    const pending = f.controller.start(file());
    assert.deepEqual(await f.controller.start(file()), { ok: false, error: 'UPLOAD_IN_PROGRESS' });
    assert.equal(f.requests.length, 1);
    assert.equal(f.controller.getState().phase, 'uploading');
    f.tasks[0].resolve(reply());
    assert.deepEqual(await pending, { ok: true, imageId: 501 });
});

test('cancel aborts, preserves image, and ignores a late response from the old task', async () => {
    const f = setup();
    const old = f.controller.start(file());
    assert.equal(f.controller.cancel(), true);
    assert.equal(f.requests[0].signal.aborted, true);
    assert.equal(f.controller.getState().phase, 'idle');
    assertPrior(f.controller);
    assert.equal(f.controller.cancel(), false);
    const next = f.controller.start(file());
    f.requests[0].onProgress(100);
    assert.equal(f.controller.getState().progress, null);
    f.tasks[0].resolve(reply(501));
    assert.deepEqual(await old, { ok: false, error: 'UPLOAD_CANCELLED' });
    assert.equal(f.controller.getState().phase, 'uploading');
    f.tasks[1].resolve(reply(502));
    assert.deepEqual(await next, { ok: true, imageId: 502 });
    assertPrior(f.controller, 502);
});

test('same file may be registered repeatedly and distinct controllers are independent', async () => {
    const a = setup();
    const b = setup({ initialImageId: 88 });
    const selected = file();
    for (const id of [501, 502]) {
        const pending = a.controller.start(selected);
        a.tasks.at(-1).resolve(reply(id));
        await pending;
        assertPrior(a.controller, id);
    }
    assert.equal(a.requests.length, 2);
    assert.equal(b.requests.length, 0);
    assertPrior(b.controller, 88);
});

test('state is immutable, unsubscribe works and a view exception is isolated', async () => {
    const f = setup();
    const before = f.controller.getState();
    assert.throws(() => { before.imageId = 100; }, TypeError);
    let count = 0;
    const unsubscribe = f.controller.subscribe(() => { count++; });
    f.controller.subscribe(() => { throw new Error('view'); });
    const pending = f.controller.start(file());
    unsubscribe();
    f.tasks[0].resolve(reply());
    assert.deepEqual(await pending, { ok: true, imageId: 501 });
    assert.equal(count, 1);
    assert.equal(before.imageId, 99);
});
