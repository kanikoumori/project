import test from 'node:test';
import assert from 'node:assert/strict';

import { Editor } from '../../../resources/js/editor/editor.js';
import { AutoSaveManager } from '../../../resources/js/editor/services/AutoSaveManager.js';
import { BlockApiClient } from '../../../resources/js/editor/services/BlockApiClient.js';
import { BlockSerializer } from '../../../resources/js/editor/serializers/BlockSerializer.js';

test('保存中の追加編集を保持し最新revisionで再保存する', async () => {
    const originalDocument = globalThis.document;
    const originalSaveBlocks = BlockApiClient.saveBlocks;
    const originalSerialize = BlockSerializer.prototype.serialize;

    const status = { textContent: '' };
    const saveButton = { disabled: false };

    const canvas = {
        dataset: { pageId: '101' },
        querySelectorAll() {
            return [];
        }
    };

    const editor = Object.create(Editor.prototype);

    editor.isPageLoaded = true;
    editor.revision = 5;
    editor.isSaving = false;
    editor.savePromise = null;
    editor.autoSaveManager = new AutoSaveManager(editor);
    editor.autoSaveManager.interval = 60000;

    editor.historyManager = {
        syncSavedBlockIds() {},
        removeDeletedBlockIds() {}
    };

    let currentBlocks = [
        {
            id: 201,
            clientKey: 'block-a',
            type: 'text',
            data: { content: 'Before' },
            settings: {
                schemaVersion: 1,
                desktop: {},
                mobile: {}
            },
            sortOrder: 0
        }
    ];

    const requests = [];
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
                return [];
            }
        };

        BlockSerializer.prototype.serialize = function () {
            return structuredClone(currentBlocks);
        };

        BlockApiClient.saveBlocks = async (
            pageId, revision, blocks, csrfToken
        ) => {
            requests.push({
                pageId,
                revision,
                blocks: structuredClone(blocks),
                csrfToken
            });

            if (requests.length === 1) {
                return new Promise(resolve => {
                    resolveSave = resolve;
                });
            }

            return {
                success: true,
                revision: 7,
                blockIds: [201, 202]
            };
        };

        editor.autoSaveManager.markDirty();

        const firstSave = editor.save();

        assert.equal(requests.length, 1);
        assert.equal(requests[0].revision, 5);
        assert.equal(editor.isSaving, true);

        currentBlocks[0].data.content = 'After';

        currentBlocks.push({
            clientKey: 'block-b',
            type: 'text',
            data: { content: 'New block' },
            settings: {
                schemaVersion: 1,
                desktop: {},
                mobile: {}
            },
            sortOrder: 1
        });

        editor.autoSaveManager.markDirty();

        assert.equal(requests[0].blocks.length, 1);
        assert.equal(
            requests[0].blocks[0].data.content,
            'Before'
        );

        resolveSave({
            success: true,
            revision: 6,
            blockIds: [201]
        });

        await firstSave;

        assert.equal(editor.revision, 6);
        assert.equal(editor.isSaving, false);
        assert.equal(editor.autoSaveManager.isDirty, true);
        assert.equal(editor.autoSaveManager.isPaused(), false);
        assert.notEqual(editor.autoSaveManager.timer, null);

        assert.equal(currentBlocks.length, 2);
        assert.equal(currentBlocks[0].data.content, 'After');

        await editor.autoSaveManager.save();

        assert.equal(requests.length, 2);
        assert.equal(requests[1].revision, 6);
        assert.equal(requests[1].blocks.length, 2);

        assert.equal(
            requests[1].blocks[0].data.content,
            'After'
        );

        assert.equal(
            requests[1].blocks[1].data.content,
            'New block'
        );

        assert.equal(editor.revision, 7);
        assert.equal(editor.autoSaveManager.isDirty, false);
        assert.equal(editor.autoSaveManager.isPaused(), false);
        assert.equal(editor.autoSaveManager.timer, null);
        assert.equal(editor.savePromise, null);
        assert.equal(saveButton.disabled, false);
        assert.equal(status.textContent, '保存済み');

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
