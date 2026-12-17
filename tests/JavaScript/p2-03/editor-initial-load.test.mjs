import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(
    new URL('../../../resources/js/app.js', import.meta.url),
    'utf8'
);

const start = source.indexOf(
    "document.addEventListener('DOMContentLoaded'"
);

assert.ok(start >= 0);

const startupCode = source.slice(start);

function setup({
    exists = true,
    initialize = async function () {
        this.isPageLoaded = true;
    }
} = {}) {
    let ready;
    let reload;
    let reloadCount = 0;
    let editorCount = 0;
    let editorInstance = null;
    let cancelCount = 0;

    const errors = [];

    const app = {
        inert: true,
        attributes: {},
        setAttribute(name, value) {
            this.attributes[name] = value;
        }
    };

    const status = { hidden: false };
    const message = { textContent: '読み込み中' };

    const button = {
        hidden: true,
        addEventListener(name, callback) {
            if (name === 'click') reload = callback;
        }
    };

    const elements = {
        'editor-app': exists ? app : null,
        'editor-load-status': status,
        'editor-load-message': message,
        'editor-reload-button': button
    };

    class Editor {
        constructor() {
            editorCount++;
            editorInstance = this;
            this.isPageLoaded = false;
            this.revision = null;

            this.autoSaveManager = {
                cancelScheduledSave() {
                    cancelCount++;
                }
            };
        }

        async initialize() {
            await initialize.call(this);
        }
    }

    vm.runInNewContext(startupCode, {
        Editor,
        document: {
            getElementById(id) {
                return elements[id] ?? null;
            },
            addEventListener(name, callback) {
                if (name === 'DOMContentLoaded') {
                    ready = callback;
                }
            }
        },
        window: {
            location: {
                reload() {
                    reloadCount++;
                }
            }
        },
        console: {
            error(...args) {
                errors.push(args);
            }
        }
    });

    return {
        app,
        status,
        message,
        button,
        errors,
        run: () => ready(),
        reload: () => reload(),
        getReloadCount: () => reloadCount,
        getEditorCount: () => editorCount,
        getEditor: () => editorInstance,
        getCancelCount: () => cancelCount
    };
}

test('01: エディタ以外の画面では初期化しない', async () => {
    const env = setup({ exists: false });

    await env.run();

    assert.equal(env.getEditorCount(), 0);
});

test('02: 読み込み中は編集禁止を維持する', async () => {
    let finish;

    const env = setup({
        initialize: async function () {
            await new Promise(resolve => {
                finish = resolve;
            });

            this.isPageLoaded = true;
        }
    });

    const pending = env.run();

    assert.equal(env.app.inert, true);
    assert.equal(env.app.attributes['aria-busy'], 'true');
    assert.equal(env.status.hidden, false);

    finish();
    await pending;
});

test('03: 正常読み込み後に編集禁止を解除する', async () => {
    const env = setup();

    await env.run();

    assert.equal(env.app.inert, false);
    assert.equal(env.app.attributes['aria-busy'], 'false');
    assert.equal(env.status.hidden, true);
    assert.equal(env.errors.length, 0);
});

test('04: API取得失敗時は編集禁止を維持する', async () => {
    const env = setup({
        initialize: async function () {
            throw new Error('API取得失敗');
        }
    });

    await env.run();

    assert.equal(env.app.inert, true);
    assert.equal(env.app.attributes['aria-busy'], 'false');
    assert.equal(env.errors.length, 1);
});

test('05: 初期化未完了時は編集禁止を維持する', async () => {
    const env = setup({
        initialize: async function () {}
    });

    await env.run();

    assert.equal(env.app.inert, true);
    assert.equal(env.button.hidden, false);
    assert.equal(env.errors.length, 1);
});

test('06: 読み込み失敗時はエラーと再読み込みボタンを表示する', async () => {
    const env = setup({
        initialize: async function () {
            throw new Error('通信障害');
        }
    });

    await env.run();

    assert.equal(env.status.hidden, false);
    assert.equal(env.button.hidden, false);
    assert.match(env.message.textContent, /読み込みに失敗/);
    assert.match(env.message.textContent, /編集は開始できません/);
});

test('07: 再読み込みボタンでページを再読み込みする', async () => {
    const env = setup({
        initialize: async function () {
            throw new Error('読み込み失敗');
        }
    });

    await env.run();

    env.reload();

    assert.equal(env.getReloadCount(), 1);
});

test('08: ページ取得後の初期化失敗時は内部状態も無効化する', async () => {
    const env = setup({
        initialize: async function () {
            this.isPageLoaded = true;
            this.revision = 5;

            throw new Error('ページ取得後の初期化失敗');
        }
    });

    await env.run();

    const editor = env.getEditor();

    assert.equal(env.app.inert, true);
    assert.equal(editor.isPageLoaded, false);
    assert.equal(editor.revision, null);
    assert.equal(env.getCancelCount(), 1);
    assert.equal(env.button.hidden, false);
    assert.equal(env.errors.length, 1);
});

test('09: 正常初期化時は内部状態を維持する', async () => {
    const env = setup({
        initialize: async function () {
            this.isPageLoaded = true;
            this.revision = 5;
        }
    });

    await env.run();

    const editor = env.getEditor();

    assert.equal(env.app.inert, false);
    assert.equal(editor.isPageLoaded, true);
    assert.equal(editor.revision, 5);
    assert.equal(env.getCancelCount(), 0);
    assert.equal(env.errors.length, 0);
});
