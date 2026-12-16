import test from 'node:test';
import assert from 'node:assert/strict';

import { Editor } from '../../../resources/js/editor/editor.js';
import { AutoSaveManager } from '../../../resources/js/editor/services/AutoSaveManager.js';
import { BlockApiClient } from '../../../resources/js/editor/services/BlockApiClient.js';
import { BlockSerializer } from '../../../resources/js/editor/serializers/BlockSerializer.js';

test('HTTP 409発生後は保存を停止し未保存状態を維持する', async () => {
    const originalDocument = globalThis.document;
    const originalSaveBlocks = BlockApiClient.saveBlocks;
    const originalSerialize = BlockSerializer.prototype.serialize;

    const status = { textContent: '' };
    const saveButton = { disabled: false };
    const canvas = { dataset: { pageId: '101' } };

    let calls = 0;

    const editor = Object.create(Editor.prototype);

    editor.isPageLoaded = true;
    editor.revision = 5;
    editor.isSaving = false;
    editor.savePromise = null;
    editor.autoSaveManager = new AutoSaveManager(editor);
    editor.autoSaveManager.interval = 60000;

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
            }
        };

        BlockSerializer.prototype.serialize = function () {
            return [];
        };

        BlockApiClient.saveBlocks = async () => {
            calls++;

            const error = new Error('REVISION_CONFLICT');
            error.status = 409;

            throw error;
        };

        editor.autoSaveManager.markDirty();

        await assert.rejects(
            editor.save(),
            /REVISION_CONFLICT/
        );

        assert.equal(calls, 1);
        assert.equal(editor.revision, 5);
        assert.equal(editor.autoSaveManager.isPaused(), true);
        assert.equal(editor.autoSaveManager.isDirty, true);
        assert.equal(editor.autoSaveManager.timer, null);
        assert.equal(editor.isSaving, false);
        assert.equal(editor.savePromise, null);
        assert.equal(saveButton.disabled, true);

        assert.match(
            status.textContent,
            /別の操作でページが更新/
        );

        const pauseReason = status.textContent;

        editor.autoSaveManager.markDirty();

        assert.equal(editor.autoSaveManager.changeVersion, 2);
        assert.equal(editor.autoSaveManager.isDirty, true);
        assert.equal(editor.autoSaveManager.timer, null);
        assert.equal(status.textContent, pauseReason);

        await assert.rejects(
            editor.save(),
            /保存を停止しました/
        );

        await editor.autoSaveManager.save();

        assert.equal(calls, 1);
        assert.equal(editor.revision, 5);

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
