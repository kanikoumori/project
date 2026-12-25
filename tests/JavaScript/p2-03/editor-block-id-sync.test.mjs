import test from 'node:test';
import assert from 'node:assert/strict';

import { Editor } from '../../../resources/js/editor/editor.js';
import { AutoSaveManager } from '../../../resources/js/editor/services/AutoSaveManager.js';
import { BlockApiClient } from '../../../resources/js/editor/services/BlockApiClient.js';
import { BlockSerializer } from '../../../resources/js/editor/serializers/BlockSerializer.js';
import { HistoryManager } from '../../../resources/js/editor/managers/HistoryManager.js';

test('保存結果のIDを画面と操作履歴へ正しく同期する', async () => {
    const originalDocument = globalThis.document;
    const originalSaveBlocks = BlockApiClient.saveBlocks;
    const originalSerialize = BlockSerializer.prototype.serialize;

    const status = { textContent: '' };
    const saveButton = { disabled: false };

    const blockA = {
        dataset: {
            clientKey: 'block-a',
            blockId: '201'
        }
    };

    const blockB = {
        dataset: {
            clientKey: 'block-b'
        }
    };

    const blockC = {
        dataset: {
            clientKey: 'block-c'
        }
    };

    const deletedBlock = {
        dataset: {
            clientKey: 'deleted-block',
            blockId: '199'
        }
    };

    let elements = [blockA, blockB];

    const canvas = {
        dataset: { pageId: '101' },
        querySelectorAll() {
            return elements;
        }
    };

    const editor = Object.create(Editor.prototype);

    editor.isPageLoaded = true;
    editor.revision = 5;
    editor.isSaving = false;
    editor.savePromise = null;
    editor.persistedBlockIds = new Set([199, 201]);

    editor.autoSaveManager = new AutoSaveManager(editor);
    editor.autoSaveManager.interval = 60000;

    editor.historyManager = new HistoryManager();

    editor.historyManager.history = [
        [
            { clientKey: 'block-a', id: 201 },
            { clientKey: 'deleted-block', id: 199 }
        ],
        [
            { clientKey: 'block-a', id: 201 },
            { clientKey: 'block-b' }
        ]
    ];

    editor.historyManager.currentIndex = 1;

    let resolveSave;

    try {
        globalThis.document = {
            getElementById(id) {
                if (id === 'save-status') return status;
                if (id === 'save-button') return saveButton;
                if (id === 'canvas') return canvas;
                return null;
            },
            querySelector() {
                return {
                    getAttribute() {
                        return 'test-csrf-token';
                    }
                };
            },
            querySelectorAll() {
                return elements.filter(
                    element =>
                        element.dataset.blockId !== undefined
                );
            }
        };

        BlockSerializer.prototype.serialize = function () {
            return elements.map((element, index) => ({
                ...(element.dataset.blockId
                    ? { id: Number(element.dataset.blockId) }
                    : {}),
                clientKey: element.dataset.clientKey,
                type: 'text',
                data: { content: 'Test' },
                settings: {
                    schemaVersion: 1,
                    desktop: {},
                    mobile: {}
                },
                sortOrder: index
            }));
        };

        BlockApiClient.saveBlocks = async (
            pageId, revision, blocks
        ) => {
            assert.equal(pageId, '101');
            assert.equal(revision, 5);
            assert.equal(blocks.length, 2);
            assert.equal(blocks[0].id, 201);
            assert.equal(blocks[1].id, undefined);

            return new Promise(resolve => {
                resolveSave = resolve;
            });
        };

        editor.autoSaveManager.markDirty();

        const saving = editor.save();

        // 保存中に並べ替え・追加・削除済み項目の復元
        elements = [
            blockC,
            blockB,
            blockA,
            deletedBlock
        ];

        editor.historyManager.history.push([
            { clientKey: 'block-c' },
            { clientKey: 'block-b' },
            { clientKey: 'block-a', id: 201 },
            { clientKey: 'deleted-block', id: 199 }
        ]);

        editor.historyManager.currentIndex = 2;
        editor.autoSaveManager.markDirty();

        resolveSave({
            success: true,
            revision: 6,
            blockIds: [201, 202]
        });

        await saving;

        // 画面上のID同期
        assert.equal(blockA.dataset.blockId, '201');
        assert.equal(blockB.dataset.blockId, '202');
        assert.equal(blockC.dataset.blockId, undefined);
        assert.equal(deletedBlock.dataset.blockId, undefined);

        // DBに存在するID
        assert.deepEqual(
            [...editor.persistedBlockIds],
            [201, 202]
        );

        // 過去の操作履歴
        const history = editor.historyManager.history;

        assert.equal(history[0][0].id, 201);
        assert.equal(history[0][1].id, undefined);

        assert.equal(history[1][0].id, 201);
        assert.equal(history[1][1].id, 202);

        assert.equal(history[2][0].id, undefined);
        assert.equal(history[2][1].id, 202);
        assert.equal(history[2][2].id, 201);
        assert.equal(history[2][3].id, undefined);

        // 保存中の追加変更を保持
        assert.equal(editor.revision, 6);
        assert.equal(editor.autoSaveManager.isDirty, true);
        assert.equal(editor.autoSaveManager.isPaused(), false);
        assert.notEqual(editor.autoSaveManager.timer, null);

    } finally {
        editor.autoSaveManager.cancelScheduledSave();

        BlockApiClient.saveBlocks = originalSaveBlocks;
        BlockSerializer.prototype.serialize = originalSerialize;

        if (originalDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = originalDocument;
        }
    }
});
