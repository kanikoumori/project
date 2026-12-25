export class AutoSaveManager {
    constructor(editor) {
        this.editor = editor;

        this.timer = null;
        this.interval = 3000; // 3秒
        this.isSaving = false;
        this.isDirty = false;

        // 編集が行われるたびに増加する番号
        this.changeVersion = 0;

        // 保存停止理由
        this.pauseReason = null;
    }

    setSaveStatus(message) {
        const saveStatus =
            document.getElementById('save-status');

        if (saveStatus) {
            saveStatus.textContent = message;
        }
    }

    // 保存が停止されているか確認
    isPaused() {
        return this.pauseReason !== null;
    }

    // 自動保存の予約を解除
    cancelScheduledSave() {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }

    // 自動保存を停止し、未保存状態を保持
    pause(reason) {
        this.pauseReason = reason;
        this.isDirty = true;

        this.cancelScheduledSave();
        this.setSaveStatus(reason);
    }

    markDirty() {
        this.changeVersion++;
        this.isDirty = true;

        // 停止中も編集内容と未保存状態は保持する
        if (this.isPaused()) {
            this.setSaveStatus(this.pauseReason);
            return;
        }

        this.setSaveStatus('未保存');

        this.schedule();
    }

    schedule() {
        this.cancelScheduledSave();

        // 保存停止中・初期取得未完了時は予約禁止
        if (
            this.isPaused() ||
            !this.editor.isPageLoaded ||
            !this.isDirty
        ) {
            return;
        }

        this.timer = setTimeout(() => {
            this.timer = null;
            this.save();
        }, this.interval);
    }

    async save() {
        if (
            this.isPaused() ||
            !this.editor.isPageLoaded ||
            !this.isDirty ||
            this.isSaving
        ) {
            return;
        }

        // 手動保存中なら、1秒後にもう一度確認
        if (this.editor.isSaving) {
            this.cancelScheduledSave();

            this.timer = setTimeout(() => {
                this.timer = null;
                this.save();
            }, 1000);

            return;
        }

        this.isSaving = true;
        let saveSucceeded = false;

        try {
            await this.editor.save();
            saveSucceeded = true;
        } catch (error) {
            console.error('自動保存に失敗しました:', error);
        } finally {
            this.isSaving = false;

            // 保存成功後に未保存の変更が残っている場合は再保存
            if (
                saveSucceeded &&
                this.isDirty &&
                !this.isPaused() &&
                !this.timer
            ) {
                this.schedule();
            }
        }
    }
}