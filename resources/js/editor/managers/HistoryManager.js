import { BlockSerializer } from '../serializers/BlockSerializer.js';

// オブジェクトのキー順だけを正規化する。配列順・ID・文字列は維持する。
function snapshotSignature(snapshot) {
    return JSON.stringify(snapshot, (key, value) => {
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            return Object.fromEntries(
                Object.keys(value).sort().map(name => [name, value[name]])
            );
        }
        return value;
    });
}

export class HistoryManager {
    constructor() {
        this.history = [];
        this.currentIndex = -1;
        this.blockManager = null;
        this.isRestoring = false;

        this.serializer = new BlockSerializer();
    }

    initialize() {}

    save() {
        // 復元時に古い編集要素のblurが発生しても履歴を更新しない。
        if (this.isRestoring) return false;

        const snapshot = this.serializer.serialize();
        const current = this.history[this.currentIndex];

        // 同じ内容ならRedo用の未来履歴も保持する。
        if (this.currentIndex >= 0 &&
            snapshotSignature(snapshot) === snapshotSignature(current)) {
            return false;
        }

        // 実際に状態が変化した場合だけ未来履歴を削除する。
        this.history = this.history.slice(0, this.currentIndex + 1);
        this.history.push(snapshot);
        this.currentIndex++;
        return true;
    }


    restore() {
        if (this.currentIndex < 0) return;

        const blocks = this.history[this.currentIndex];

        // Undo・Redoの履歴から画面を復元
        this.isRestoring = true;
        try {
            this.blockManager.editor.refreshFromHistory(blocks);
        } finally {
            this.isRestoring = false;
        }

        // 復元による変更も自動保存の対象にする
        this.blockManager.editor.markDirty();
    }

    undo() {
        if (this.currentIndex <= 0) return;
        this.currentIndex--;
        this.restore();
    }
    redo() {
        if (this.currentIndex >= this.history.length - 1) return;
        this.currentIndex++;
        this.restore();
    }


    syncSavedBlockIds(savedBlocks, savedIds) {
        if (
            !Array.isArray(savedBlocks) ||
            !Array.isArray(savedIds) ||
            savedBlocks.length !== savedIds.length
        ) {
            return;
        }

        // 保存したブロックをclientKeyで対応付ける
        const idsByClientKey = new Map();

        savedBlocks.forEach((block, index) => {
            const key = block.clientKey;
            const id = savedIds[index];

            if (
                typeof key === 'string' &&
                key.length > 0 &&
                Number.isSafeInteger(id) &&
                id > 0
            ) {
                idsByClientKey.set(key, id);
            }
        });

        // 過去の操作履歴にもDBのIDを反映する
        this.history.forEach(snapshot => {
            snapshot.forEach(block => {
                const savedId = idsByClientKey.get(block.clientKey);

                if (savedId === undefined) {
                    return;
                }

                block.id = savedId;

            });
        });
    }

    removeDeletedBlockIds(savedIds) {
        const persistedIds = new Set(savedIds);

        this.history.forEach(snapshot => {
            snapshot.forEach(block => {
                if (
                    block.id !== undefined &&
                    block.id !== null &&
                    !persistedIds.has(Number(block.id))
                ) {
                    // DBから削除されたブロックの古いIDを解除
                    delete block.id;
                }
            });
        });
    }

}