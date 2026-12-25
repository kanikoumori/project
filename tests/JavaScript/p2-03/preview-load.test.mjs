import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(
    new URL('../../../resources/js/preview.js', import.meta.url),
    'utf8'
);

const start = source.indexOf(
    "document.addEventListener('DOMContentLoaded'"
);

assert.ok(start >= 0);

const startupCode = source.slice(start);

function setup({ blocks = [], apiError = null } = {}) {
    let ready;
    let reloadCount = 0;
    const errors = [];

    function createElement(tag) {
        return {
            tag,
            children: [],
            dataset: {},
            style: {},
            attributes: {},
            listeners: {},
            className: '',
            textContent: '',

            classList: {
                contains(name) {
                    return false;
                }
            },

            appendChild(child) {
                this.children.push(child);
                return child;
            },

            replaceChildren(...children) {
                this.children = children;
            },

            setAttribute(name, value) {
                this.attributes[name] = value;
            },

            addEventListener(name, callback) {
                this.listeners[name] = callback;
            }
        };
    }

    const canvas = createElement('div');
    canvas.dataset.pageId = '101';

    vm.runInNewContext(startupCode, {
        document: {
            getElementById(id) {
                return id === 'preview-canvas' ? canvas : null;
            },

            createElement,

            addEventListener(name, callback) {
                if (name === 'DOMContentLoaded') {
                    ready = callback;
                }
            }
        },

        BlockApiClient: {
            async getBlocks(pageId) {
                assert.equal(pageId, '101');

                if (apiError) throw apiError;

                return { blocks };
            }
        },

        BlockRenderer: {
            create(block, options) {
                assert.equal(options.mode, 'preview');

                if (block.type === 'unsupported') {
                    return null;
                }

                const element = createElement('div');
                element.dataset.type = block.type;
                element.textContent = block.data?.content ?? '';

                return element;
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
        canvas,
        errors,
        run: () => ready(),
        getReloadCount: () => reloadCount
    };
}

const heading = {
    id: 201,
    type: 'heading',
    parent_id: null,
    sort_order: 0,
    data: { content: 'Saiton' }
};

const unsupported = {
    id: 202,
    type: 'unsupported',
    parent_id: null,
    sort_order: 1,
    data: {}
};

test('01: 正常なブロックを表示する', async () => {
    const env = setup({ blocks: [heading] });

    await env.run();

    assert.equal(env.canvas.children.length, 1);
    assert.equal(env.canvas.children[0].textContent, 'Saiton');
    assert.equal(env.errors.length, 0);
});

test('02: 空ページでは案内を表示する', async () => {
    const env = setup();

    await env.run();

    assert.equal(env.canvas.children.length, 1);
    assert.match(
        env.canvas.children[0].textContent,
        /まだブロックがありません/
    );
    assert.equal(env.errors.length, 0);
});

test('03: API取得失敗時はエラーを表示する', async () => {
    const env = setup({
        apiError: new Error('通信障害')
    });

    await env.run();

    assert.equal(env.canvas.children.length, 1);
    assert.equal(env.canvas.children[0].className, 'preview-error');
    assert.equal(env.errors.length, 1);
});

test('04: 未対応ブロックがある場合はエラーを表示する', async () => {
    const env = setup({
        blocks: [unsupported]
    });

    await env.run();

    assert.equal(env.canvas.children.length, 1);
    assert.equal(env.canvas.children[0].className, 'preview-error');
    assert.equal(env.errors.length, 1);
});

test('05: 正常ブロックとの混在時も不完全な表示を禁止する', async () => {
    const env = setup({
        blocks: [heading, unsupported]
    });

    await env.run();

    assert.equal(env.canvas.children.length, 1);
    assert.equal(env.canvas.children[0].className, 'preview-error');
    assert.equal(env.errors.length, 1);
});

test('06: エラー表示から再読み込みできる', async () => {
    const env = setup({
        apiError: new Error('通信障害')
    });

    await env.run();

    const errorContainer = env.canvas.children[0];

    const button = errorContainer.children.find(
        child => child.tag === 'button'
    );

    assert.ok(button);

    button.listeners.click();

    assert.equal(env.getReloadCount(), 1);
});
