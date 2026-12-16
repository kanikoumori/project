import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AutoSaveManager } from '../../../resources/js/editor/services/AutoSaveManager.js';

const managers = [];
const originalDocument = globalThis.document;

function setup() {
    const status = { textContent: '' };

    globalThis.document = {
        getElementById(id) {
            return id === 'save-status' ? status : null;
        }
    };

    let calls = 0;

    const editor = {
        isPageLoaded: true,
        isSaving: false,
        async save() {
            calls++;
        }
    };

    const manager = new AutoSaveManager(editor);
    manager.interval = 60000;

    managers.push(manager);

    return {
        manager,
        editor,
        status,
        getCalls: () => calls
    };
}

afterEach(() => {
    for (const manager of managers) {
        manager.cancelScheduledSave();
    }

    managers.length = 0;

    if (originalDocument === undefined) {
        delete globalThis.document;
    } else {
        globalThis.document = originalDocument;
    }
});

test('01: 初期状態', () => {
    const { manager } = setup();

    assert.equal(manager.isPaused(), false);
    assert.equal(manager.isDirty, false);
    assert.equal(manager.changeVersion, 0);
    assert.equal(manager.timer, null);
});

test('02: 編集時に保存を予約する', () => {
    const { manager, status } = setup();

    manager.markDirty();

    assert.equal(manager.isDirty, true);
    assert.equal(manager.changeVersion, 1);
    assert.notEqual(manager.timer, null);
    assert.equal(status.textContent, '未保存');
});

test('03: 保存停止時に予約を解除する', () => {
    const { manager, status } = setup();

    manager.markDirty();
    manager.pause('REVISION_CONFLICT');

    assert.equal(manager.isPaused(), true);
    assert.equal(manager.isDirty, true);
    assert.equal(manager.timer, null);
    assert.equal(status.textContent, 'REVISION_CONFLICT');
});

test('04: 停止中の追加編集を保持する', () => {
    const { manager, status } = setup();

    manager.pause('REVISION_CONFLICT');
    manager.markDirty();
    manager.markDirty();

    assert.equal(manager.changeVersion, 2);
    assert.equal(manager.isDirty, true);
    assert.equal(manager.timer, null);
    assert.equal(status.textContent, 'REVISION_CONFLICT');
});

test('05: 停止中は自動保存しない', async () => {
    const { manager, getCalls } = setup();

    manager.pause('REVISION_CONFLICT');

    await manager.save();

    assert.equal(getCalls(), 0);
    assert.equal(manager.isDirty, true);
});

test('06: 停止中は再予約しない', () => {
    const { manager } = setup();

    manager.pause('SAVE_FAILED');
    manager.schedule();

    assert.equal(manager.timer, null);
});

test('07: 初期読み込み未完了時は予約しない', () => {
    const { manager, editor } = setup();

    editor.isPageLoaded = false;
    manager.markDirty();

    assert.equal(manager.isDirty, true);
    assert.equal(manager.timer, null);
});

test('08: 初期読み込み未完了時は保存しない', async () => {
    const { manager, editor, getCalls } = setup();

    editor.isPageLoaded = false;
    manager.markDirty();

    await manager.save();

    assert.equal(getCalls(), 0);
});

test('09: 未編集時は保存しない', async () => {
    const { manager, getCalls } = setup();

    await manager.save();

    assert.equal(getCalls(), 0);
});

test('10: 自動保存の二重実行を防止する', async () => {
    const { manager, getCalls } = setup();

    manager.isDirty = true;
    manager.isSaving = true;

    await manager.save();

    assert.equal(getCalls(), 0);
});

test('11: 手動保存中は自動保存を待機する', async () => {
    const { manager, editor, getCalls } = setup();

    manager.isDirty = true;
    editor.isSaving = true;

    await manager.save();

    assert.equal(getCalls(), 0);
    assert.notEqual(manager.timer, null);
});

test('12: 正常保存後に未保存変更がなければ再予約しない', async () => {
    const { manager, editor } = setup();

    manager.isDirty = true;

    editor.save = async () => {
        manager.isDirty = false;
    };

    await manager.save();

    assert.equal(manager.isSaving, false);
    assert.equal(manager.isDirty, false);
    assert.equal(manager.timer, null);
});

test('13: 保存成功後に追加変更があれば再予約する', async () => {
    const { manager, getCalls } = setup();

    manager.isDirty = true;

    await manager.save();

    assert.equal(getCalls(), 1);
    assert.equal(manager.isSaving, false);
    assert.equal(manager.isDirty, true);
    assert.notEqual(manager.timer, null);
});

test('14: 保存失敗後は無条件に再予約しない', async () => {
    const { manager, editor } = setup();

    manager.isDirty = true;

    editor.save = async () => {
        throw new Error('TEST_NETWORK_ERROR');
    };

    const originalError = console.error;

    try {
        console.error = () => {};
        await manager.save();
    } finally {
        console.error = originalError;
    }

    assert.equal(manager.isSaving, false);
    assert.equal(manager.isDirty, true);
    assert.equal(manager.timer, null);
});

test('15: 保存中の停止状態を維持する', async () => {
    const { manager, editor, status } = setup();

    manager.isDirty = true;

    editor.save = async () => {
        manager.pause('REVISION_CONFLICT');
    };

    await manager.save();

    assert.equal(manager.isPaused(), true);
    assert.equal(manager.isDirty, true);
    assert.equal(manager.isSaving, false);
    assert.equal(manager.timer, null);
    assert.equal(status.textContent, 'REVISION_CONFLICT');
});
