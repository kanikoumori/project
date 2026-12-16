import test from 'node:test';
import assert from 'node:assert/strict';

import { Editor } from '../../../resources/js/editor/editor.js';
import { AutoSaveManager } from '../../../resources/js/editor/services/AutoSaveManager.js';
import { BlockApiClient } from '../../../resources/js/editor/services/BlockApiClient.js';
import { BlockSerializer } from '../../../resources/js/editor/serializers/BlockSerializer.js';

test('二重保存を防止し成功時のみrevisionを更新する', async () => {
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

    let calls = 0;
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
            return [];
        };

        BlockApiClient.saveBlocks = async (
            pageId, revision, blocks, csrfToken
        ) => {
            calls++;

            assert.equal(pageId, '101');
            assert.equal(revision, 5);
            assert.deepEqual(blocks, []);
            assert.equal(csrfToken, 'test-csrf-token');

            return new Promise(resolve => {
                resolveSave = resolve;
            });
        };

        editor.autoSaveManager.markDirty();

        const firstSave = editor.save();
        const secondSave = editor.save();

        assert.equal(calls, 1);
        assert.equal(editor.revision, 5);
        assert.equal(editor.isSaving, true);
        assert.equal(saveButton.disabled, true);

        resolveSave({
            success: true,
            revision: 6,
            blockIds: []
        });

        await Promise.all([firstSave, secondSave]);

        assert.equal(calls, 1);
        assert.equal(editor.revision, 6);
        assert.equal(editor.isSaving, false);
        assert.equal(editor.savePromise, null);
        assert.equal(editor.autoSaveManager.isDirty, false);
        assert.equal(editor.autoSaveManager.isPaused(), false);
        assert.equal(editor.autoSaveManager.timer, null);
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
