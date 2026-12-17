import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '../../../resources/js/editor/editor.js';

async function setup() {
    const editor = Object.create(Editor.prototype);

    const original = {
        document: globalThis.document,
        window: globalThis.window,
        alert: globalThis.alert,
        consoleError: console.error
    };

    const alerts = [];
    const errors = [];
    const destinations = [];

    let waitCount = 0;

    function createElement(properties = {}) {
        return {
            ...properties,
            listeners: {},
            addEventListener(name, callback) {
                this.listeners[name] = callback;
            }
        };
    }

    const preview = createElement({ disabled: false });
    const dashboard = createElement({ href: '/dashboard' });
    const canvas = { dataset: { pageId: '101' } };

    globalThis.document = {
        getElementById(id) {
            return {
                'preview-button': preview,
                'canvas': canvas
            }[id] ?? null;
        },

        querySelector(selector) {
            return selector === '.editor-logo'
                ? dashboard
                : null;
        }
    };

        const windowListeners = {};

    globalThis.window = {
        addEventListener(name, callback) {
            windowListeners[name] = callback;
        },
        location: {
            set href(value) {
                destinations.push(value);
            }
        }
    };

    globalThis.alert = message => alerts.push(message);
    console.error = (...args) => errors.push(args);

    editor.historyManager = { initialize() {} };
    editor.blockManager = { initialize() {} };
    editor.dragDrop = { initialize() {} };

    editor.loadPage = async () => {
        editor.isPageLoaded = true;
        editor.revision = 5;
    };

    editor.isSaving = false;
    editor.savePromise = null;

    editor.autoSaveManager = {
        isDirty: false,
        pauseReason: null,
        isPaused() {
            return this.pauseReason !== null;
        }
    };

    editor.ensureSavedBeforeNavigation = async () => {
        waitCount++;
    };

    await editor.initialize();

    return {
        editor,
        preview,
        alerts,
        errors,
        destinations,
        getWaitCount: () => waitCount,

        showPage(persisted) {
            windowListeners.pageshow?.({ persisted });
        },

        clickPreview() {
            return preview.listeners.click();
        },

        clickDashboard() {
            const event = {
                prevented: false,
                preventDefault() {
                    this.prevented = true;
                }
            };

            const pending = dashboard.listeners.click(event);

            return { event, pending };
        },

        cleanup() {
            globalThis.document = original.document;
            globalThis.window = original.window;
            globalThis.alert = original.alert;
            console.error = original.consoleError;
        }
    };
}

test('01: プレビューへ正常に遷移する', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    await env.clickPreview();

    assert.deepEqual(env.destinations, ['/preview/101']);
    assert.equal(env.getWaitCount(), 1);
    assert.equal(env.alerts.length, 0);
});

test('02: ダッシュボードへ正常に遷移する', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    const { event, pending } = env.clickDashboard();

    assert.equal(event.prevented, true);

    await pending;

    assert.deepEqual(env.destinations, ['/dashboard']);
    assert.equal(env.getWaitCount(), 1);
});

test('03: 保存完了まで遷移しない', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    let finish;

    env.editor.ensureSavedBeforeNavigation = () =>
        new Promise(resolve => {
            finish = resolve;
        });

    const pending = env.clickPreview();

    assert.equal(env.preview.disabled, true);
    assert.equal(env.destinations.length, 0);

    finish();
    await pending;

    assert.deepEqual(env.destinations, ['/preview/101']);
});

test('04: 異なるボタンによる二重遷移を防止する', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    let finish;
    let calls = 0;

    env.editor.ensureSavedBeforeNavigation = () => {
        calls++;

        return new Promise(resolve => {
            finish = resolve;
        });
    };

    const first = env.clickPreview();
    const second = env.clickDashboard();

    await second.pending;

    assert.equal(second.event.prevented, true);
    assert.equal(calls, 1);
    assert.equal(env.destinations.length, 0);

    finish();
    await first;

    assert.deepEqual(env.destinations, ['/preview/101']);
});

test('05: 保存失敗時は遷移を中止する', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    env.editor.autoSaveManager.isDirty = true;

    env.editor.ensureSavedBeforeNavigation = async () => {
        throw new Error('保存失敗');
    };

    await env.clickPreview();

    assert.equal(env.destinations.length, 0);
    assert.equal(env.alerts.length, 1);
    assert.equal(env.preview.disabled, false);
    assert.equal(env.editor.autoSaveManager.isDirty, true);
});

test('06: 保存完了後も未保存なら遷移しない', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    env.editor.autoSaveManager.isDirty = true;

    await env.clickPreview();

    assert.equal(env.destinations.length, 0);
    assert.equal(env.alerts.length, 1);
    assert.equal(env.preview.disabled, false);
});

test('07: 保存停止中は遷移しない', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    env.editor.autoSaveManager.pauseReason = '競合';

    await env.clickPreview();

    assert.equal(env.destinations.length, 0);
    assert.equal(env.alerts.length, 1);
});

test('08: 遷移失敗後は再操作できる', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    env.editor.ensureSavedBeforeNavigation = async () => {
        throw new Error('待機失敗');
    };

    await env.clickPreview();

    env.editor.ensureSavedBeforeNavigation = async () => {};

    await env.clickPreview();

    assert.deepEqual(env.destinations, ['/preview/101']);
    assert.equal(env.alerts.length, 1);
});

test('09: キャッシュから復帰した場合は再遷移できる', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    await env.clickPreview();

    assert.equal(env.preview.disabled, true);

    env.showPage(true);

    assert.equal(env.preview.disabled, false);

    await env.clickPreview();

    assert.deepEqual(env.destinations, [
        '/preview/101',
        '/preview/101'
    ]);

    assert.equal(env.getWaitCount(), 2);
});

test('10: 通常のpageshowでは遷移制御を解除しない', async t => {
    const env = await setup();
    t.after(() => env.cleanup());

    await env.clickPreview();

    env.showPage(false);

    assert.equal(env.preview.disabled, true);

    await env.clickPreview();

    assert.deepEqual(env.destinations, ['/preview/101']);
    assert.equal(env.getWaitCount(), 1);
});
