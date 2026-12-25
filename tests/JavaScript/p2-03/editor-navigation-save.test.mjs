import test from 'node:test';
import assert from 'node:assert/strict';
import { Editor } from '../../../resources/js/editor/editor.js';

function setup({ dirty = false, paused = false } = {}) {
    const editor = Object.create(Editor.prototype);

    let saveCount = 0;
    let cancelCount = 0;

    editor.isPageLoaded = true;
    editor.revision = 5;
    editor.savePromise = null;

    editor.autoSaveManager = {
        isDirty: dirty,
        pauseReason: paused ? '保存停止中' : null,

        isPaused() {
            return this.pauseReason !== null;
        },

        cancelScheduledSave() {
            cancelCount++;
        }
    };

    editor.save = async () => {
        saveCount++;
        editor.revision++;
        editor.autoSaveManager.isDirty = false;
    };

    return {
        editor,
        getSaveCount: () => saveCount,
        getCancelCount: () => cancelCount
    };
}

test('01: 保存済みの場合は不要な保存を行わない', async () => {
    const env = setup();

    await env.editor.ensureSavedBeforeNavigation();

    assert.equal(env.getSaveCount(), 0);
    assert.equal(env.editor.revision, 5);
    assert.equal(env.getCancelCount(), 1);
});

test('02: 未保存の変更を保存する', async () => {
    const env = setup({ dirty: true });

    await env.editor.ensureSavedBeforeNavigation();

    assert.equal(env.getSaveCount(), 1);
    assert.equal(env.editor.revision, 6);
    assert.equal(env.editor.autoSaveManager.isDirty, false);
});

test('03: 実行中の保存完了まで待機する', async () => {
    const env = setup({ dirty: true });

    let finish;
    let completed = false;

    env.editor.savePromise = new Promise(resolve => {
        finish = () => {
            env.editor.autoSaveManager.isDirty = false;
            env.editor.revision = 6;
            env.editor.savePromise = null;
            resolve();
        };
    });

    const pending = env.editor
        .ensureSavedBeforeNavigation()
        .then(() => {
            completed = true;
        });

    assert.equal(completed, false);
    assert.equal(env.getSaveCount(), 0);

    finish();
    await pending;

    assert.equal(completed, true);
    assert.equal(env.getSaveCount(), 0);
    assert.equal(env.editor.revision, 6);
});

test('04: 追加編集が残る場合は最新内容まで保存する', async () => {
    const env = setup({ dirty: true });

    let calls = 0;

    env.editor.save = async () => {
        calls++;
        env.editor.revision++;

        env.editor.autoSaveManager.isDirty = calls === 1;
    };

    await env.editor.ensureSavedBeforeNavigation();

    assert.equal(calls, 2);
    assert.equal(env.editor.revision, 7);
    assert.equal(env.editor.autoSaveManager.isDirty, false);
});

test('05: 保存停止中は保存を実行しない', async () => {
    const env = setup({ dirty: true, paused: true });

    await assert.rejects(
        env.editor.ensureSavedBeforeNavigation(),
        /保存停止中/
    );

    assert.equal(env.getSaveCount(), 0);
    assert.equal(env.editor.autoSaveManager.isDirty, true);
});

test('06: 初期読み込み未完了時は保存しない', async () => {
    const env = setup({ dirty: true });

    env.editor.isPageLoaded = false;

    await assert.rejects(
        env.editor.ensureSavedBeforeNavigation(),
        /読み込みが完了していません/
    );

    assert.equal(env.getSaveCount(), 0);
});

test('07: 不正なrevisionでは保存しない', async () => {
    const env = setup({ dirty: true });

    env.editor.revision = null;

    await assert.rejects(
        env.editor.ensureSavedBeforeNavigation(),
        /読み込みが完了していません/
    );

    assert.equal(env.getSaveCount(), 0);
});

test('08: 通信障害時は保存待機を中止する', async () => {
    const env = setup({ dirty: true });

    let calls = 0;

    env.editor.save = async () => {
        calls++;
        throw new Error('通信障害');
    };

    await assert.rejects(
        env.editor.ensureSavedBeforeNavigation(),
        /通信障害/
    );

    assert.equal(calls, 1);
    assert.equal(env.editor.revision, 5);
    assert.equal(env.editor.autoSaveManager.isDirty, true);
});

test('09: タイムアウト時は待機のみ中止する', async () => {
    const env = setup({ dirty: true });

    const ongoingSave = new Promise(() => {});

    env.editor.savePromise = ongoingSave;

    await assert.rejects(
        env.editor.ensureSavedBeforeNavigation(30),
        /タイムアウト/
    );

    assert.equal(env.editor.savePromise, ongoingSave);
    assert.equal(env.getSaveCount(), 0);
    assert.equal(env.editor.autoSaveManager.isDirty, true);
});

test('10: 不正な待機時間を拒否する', async () => {
    const env = setup({ dirty: true });

    for (const timeout of [0, -1, NaN, Infinity]) {
        await assert.rejects(
            env.editor.ensureSavedBeforeNavigation(timeout),
            /待機時間が不正/
        );
    }

    assert.equal(env.getSaveCount(), 0);
});

test('11: 保存開始直後の期限超過でも保存エラーを捕捉する', async () => {
    const env = setup({ dirty: true });
    const originalNow = Date.now;

    let now = 1000;
    let calls = 0;
    let rejectSave;

    const pendingSave = new Promise((_, reject) => {
        rejectSave = reject;
    });

    try {
        Date.now = () => now;

        env.editor.save = () => {
            calls++;
            now = 1100;
            return pendingSave;
        };

        await assert.rejects(
            env.editor.ensureSavedBeforeNavigation(50),
            /タイムアウト/
        );

        assert.equal(calls, 1);
        assert.equal(env.editor.revision, 5);
        assert.equal(env.editor.autoSaveManager.isDirty, true);

        rejectSave(new Error('期限超過後の保存失敗'));

        await new Promise(resolve => setImmediate(resolve));

    } finally {
        Date.now = originalNow;
    }
});

test('12: 待機終了後に実行中の保存が失敗しても安全に処理する', async () => {
    const env = setup({ dirty: true });

    let rejectSave;

    const pendingSave = new Promise((_, reject) => {
        rejectSave = reject;
    });

    env.editor.savePromise = pendingSave;

    await assert.rejects(
        env.editor.ensureSavedBeforeNavigation(30),
        /タイムアウト/
    );

    assert.equal(env.editor.savePromise, pendingSave);

    rejectSave(new Error('待機終了後の保存失敗'));

    await new Promise(resolve => setImmediate(resolve));

    assert.equal(env.getSaveCount(), 0);
    assert.equal(env.editor.revision, 5);
    assert.equal(env.editor.autoSaveManager.isDirty, true);
});
