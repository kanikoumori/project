import test from 'node:test';
import assert from 'node:assert/strict';
import { createImageUploadController } from '../../resources/js/editor/services/ImageUploadController.js';
import { createImageUploadControls } from '../../resources/js/editor/services/ImageUploadControls.js';

class Element {
    constructor(tag) {
        this.tagName = tag;
        this.children = [];
        this.listeners = new Map();
        this.attributes = new Map();
        this.textContent = '';
        this.hidden = false;
        this.disabled = false;
        this.value = '';
    }
    append(...children) { this.children.push(...children); }
    setAttribute(key, value) { this.attributes.set(key, String(value)); }
    removeAttribute(key) { this.attributes.delete(key); if (key === 'value') this.value = ''; }
    addEventListener(type, fn) { this.listeners.set(type, fn); }
    removeEventListener(type, fn) {
        if (this.listeners.get(type) === fn) this.listeners.delete(type);
    }
    dispatch(type) { this.listeners.get(type)?.(); }
    set innerHTML(_) { throw new Error('Unexpected HTML injection'); }
}
const document = { createElement: tag => new Element(tag) };
const file = overrides => ({ name: 'test.png', type: 'image/png', size: 8, ...overrides });
const reply = (id, selected) => ({
    id, site_id: 7, filename: selected.name, mime_type: selected.type,
    file_size: selected.size, url: `/images/${id}`,
});
const flush = () => new Promise(resolve => setImmediate(resolve));

function mount(controller) {
    const view = createImageUploadControls({ document, controller });
    const [legend, current, label, selected, progress, cancel, status] = view.root.children;
    const [input] = label.children;
    return {
        ...view, legend, current, label, selected, progress, cancel, status, input,
        choose(value) { input.files = value ? [value] : []; input.value = 'selected'; input.dispatch('change'); },
        stop() { cancel.dispatch('click'); },
    };
}
function setup(initialImageId = 99) {
    const requests = [];
    const controller = createImageUploadController({
        siteId: 7, initialImageId, policy: { maxBytes: 10, allowedTypes: ['image/png'] },
        upload(request) {
            return new Promise((resolve, reject) => requests.push({ ...request, resolve, reject }));
        },
    });
    return { controller, requests, ...mount(controller) };
}

test('initial state has accessible file label, progress and polite status without upload', () => {
    const f = setup();
    assert.equal(f.root.tagName, 'fieldset');
    assert.equal(f.legend.tagName, 'legend');
    assert.equal(f.label.tagName, 'label');
    assert.equal(f.input.type, 'file');
    assert.equal(f.input.disabled, false);
    assert.equal(f.current.textContent, '現在の画像ID：99');
    assert.equal(f.progress.tagName, 'progress');
    assert.equal(f.progress.attributes.get('aria-label'), '画像登録の進捗');
    assert.equal(f.progress.hidden, true);
    assert.equal(f.cancel.hidden, true);
    assert.equal(f.cancel.type, 'button');
    assert.equal(f.status.attributes.get('role'), 'status');
    assert.equal(f.status.attributes.get('aria-live'), 'polite');
    assert.equal(f.requests.length, 0);
});

test('empty initial image and cancelling the file chooser do not create requests', () => {
    const f = setup(null);
    assert.equal(f.current.textContent, '現在の画像：未設定');
    f.choose(null);
    assert.equal(f.requests.length, 0);
    assert.equal(f.controller.getState().phase, 'idle');
    assert.equal(f.selected.hidden, true);
});

test('valid file retains old ID during upload, shows progress and updates on success', async () => {
    const f = setup();
    const chosen = file();
    f.choose(chosen);
    assert.equal(f.requests[0].file, chosen);
    assert.equal(f.input.value, '');
    assert.equal(f.current.textContent, '現在の画像ID：99');
    assert.equal(f.input.disabled, true);
    assert.equal(f.progress.hidden, false);
    assert.equal(f.cancel.hidden, false);
    assert.match(f.status.textContent, /登録中/);
    f.requests[0].onProgress(35);
    assert.equal(f.progress.value, 35);
    assert.match(f.status.textContent, /35%/);
    f.requests[0].resolve(reply(501, chosen));
    await flush();
    assert.equal(f.current.textContent, '現在の画像ID：501');
    assert.equal(f.input.disabled, false);
    assert.equal(f.progress.hidden, true);
    assert.equal(f.cancel.hidden, true);
    assert.match(f.status.textContent, /ブロックの保存は行っていません/);
});

test('invalid type and size show distinct localized errors, with no request or image change', () => {
    const f = setup();
    for (const [chosen, error] of [
        [file({ type: 'image/svg+xml' }), /画像形式/],
        [file({ size: 11 }), /容量/],
        [file({ size: 0 }), /有効な画像/],
    ]) {
        f.choose(chosen);
        assert.equal(f.requests.length, 0);
        assert.equal(f.input.disabled, false);
        assert.equal(f.current.textContent, '現在の画像ID：99');
        assert.match(f.status.textContent, error);
        assert.match(f.status.textContent, /変更していません/);
    }
});

test('transport failure preserves old image and allows same-file retry', async () => {
    const f = setup();
    const chosen = file();
    f.choose(chosen);
    f.requests[0].reject(new Error('private transport error'));
    await flush();
    assert.equal(f.current.textContent, '現在の画像ID：99');
    assert.match(f.status.textContent, /登録に失敗/);
    assert.ok(!f.status.textContent.includes('private transport error'));
    assert.equal(f.input.disabled, false);
    f.choose(chosen);
    assert.equal(f.requests.length, 2);
    f.requests[1].resolve(reply(502, chosen));
    await flush();
    assert.equal(f.current.textContent, '現在の画像ID：502');
});

test('invalid response from another site cannot update displayed ID', async () => {
    const f = setup();
    const chosen = file();
    f.choose(chosen);
    f.requests[0].resolve({ ...reply(501, chosen), site_id: 8 });
    await flush();
    assert.equal(f.current.textContent, '現在の画像ID：99');
    assert.match(f.status.textContent, /登録結果/);
});

test('synthetic change while uploading does not submit another request', async () => {
    const f = setup();
    const first = file();
    f.choose(first);
    f.choose(file({ name: 'other.png' }));
    assert.equal(f.requests.length, 1);
    assert.match(f.selected.textContent, /test.png/);
    f.requests[0].resolve(reply(501, first));
    await flush();
    assert.equal(f.current.textContent, '現在の画像ID：501');
});

test('cancel preserves prior image and late response cannot change status or ID', async () => {
    const f = setup();
    const chosen = file();
    f.choose(chosen);
    f.stop();
    assert.equal(f.requests[0].signal.aborted, true);
    assert.equal(f.input.disabled, false);
    assert.match(f.status.textContent, /中断/);
    const status = f.status.textContent;
    f.requests[0].resolve(reply(501, chosen));
    await flush();
    assert.equal(f.current.textContent, '現在の画像ID：99');
    assert.equal(f.status.textContent, status);
});

test('literal file name is displayed as text without network-capable elements', () => {
    const f = setup();
    const chosen = file({ name: '<img src=x onerror=alert(1)>' });
    f.choose(chosen);
    assert.equal(f.selected.textContent, '選択ファイル：<img src=x onerror=alert(1)>');
    assert.equal(f.selected.children.length, 0);
    assert.equal(f.root.children.some(el => ['img', 'iframe', 'a', 'script'].includes(el.tagName)), false);
    f.stop();
});

test('disposed view no longer responds; re-mounted view observes the same ongoing controller', async () => {
    const f = setup();
    const chosen = file();
    f.choose(chosen);
    f.dispose();
    f.dispose();
    assert.equal(f.input.disabled, true);
    f.stop();
    assert.equal(f.requests[0].signal.aborted, false);
    const next = mount(f.controller);
    assert.equal(next.input.disabled, true);
    assert.equal(next.current.textContent, '現在の画像ID：99');
    f.requests[0].resolve(reply(503, chosen));
    await flush();
    assert.equal(f.current.textContent, '現在の画像ID：99');
    assert.equal(next.current.textContent, '現在の画像ID：503');
    assert.equal(next.input.disabled, false);
    f.choose(chosen);
    assert.equal(f.requests.length, 1);
});
