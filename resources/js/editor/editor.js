import { BlockManager } from './managers/BlockManager.js';
import { HistoryManager } from './managers/HistoryManager.js';
import { PropertyManager } from './managers/PropertyManager.js';
import { SelectionManager } from './managers/SelectionManager.js';
import { DragDrop } from './drag-drop.js';
import { Resize } from './resize.js';
import { BlockSerializer } from './serializers/BlockSerializer.js';
import { AutoSaveManager } from './services/AutoSaveManager.js';
import { BlockApiClient } from './services/BlockApiClient.js';

export class Editor {
    constructor() {
        this.historyManager = new HistoryManager();
        this.propertyManager =
            new PropertyManager(
                this.historyManager,
                this
            );
        this.selectionManager = new SelectionManager();
        this.autoSaveManager = new AutoSaveManager(this);
        this.dragDrop = new DragDrop(
            this.historyManager,
            this
        );
        this.resize = new Resize();
        this.isSaving = false;
        this.savePromise = null;
        this.revision = null;
        this.isPageLoaded = false;
        this.blockManager = new BlockManager(
            this.propertyManager,
            this.historyManager,
            this.selectionManager,
            this
        );
        this.historyManager.blockManager = this.blockManager;

    }

    // ボタン操作
    async initialize() {

        this.historyManager.initialize();
        this.blockManager.initialize();
        this.dragDrop.initialize();

        // 左右サイドバーの折りたたみ
        const setupSidebarToggle = (buttonId, panelId, side) => {
            const button = document.getElementById(buttonId);
            const panel = document.getElementById(panelId);

            if (!button || !panel) return;

            const updateButton = (isClosed) => {
                button.textContent = side === 'left'
                    ? (isClosed ? '›' : '‹')
                    : (isClosed ? '‹' : '›');

                button.setAttribute(
                    'aria-expanded',
                    String(!isClosed)
                );

                button.setAttribute(
                    'aria-label',
                    `${side === 'left' ? '左' : '右'}サイドバーを${isClosed ? '開く' : '折りたたむ'}`
                );
            };

            updateButton(panel.classList.contains('is-closed'));

            button.addEventListener('click', () => {
                const isClosed = panel.classList.toggle('is-closed');
                updateButton(isClosed);
            });
        };

        setupSidebarToggle(
            'toggle-left-sidebar',
            'editor-left-sidebar',
            'left'
        );

        setupSidebarToggle(
            'toggle-right-sidebar',
            'editor-right-sidebar',
            'right'
        );

        // 保存済みブロックを読み込む
        await this.loadPage();

        // 未保存の変更がある場合、画面を離れる前に警告する
        window.addEventListener('beforeunload', (event) => {
            if (this.autoSaveManager.isDirty || this.isSaving) {
                event.preventDefault();
                event.returnValue = '';
            }
        });
        // ブラウザがオンラインに戻った際の案内
        window.addEventListener('online', () => {
            // 保存停止中は通信復旧後も停止状態を維持
            if (this.autoSaveManager.isPaused()) {
                this.autoSaveManager.setSaveStatus(
                    this.autoSaveManager.pauseReason
                );
                return;
            }

            if (!this.autoSaveManager.isDirty) {
                return;
            }

            this.autoSaveManager.setSaveStatus(
                '通信が復旧しました。「一時保存」を押してください。'
            );
        });

        document.getElementById('undo-button')
            ?.addEventListener('click', () => {
                this.historyManager.undo();
                this.markDirty();
            });

        document.getElementById('redo-button')
            ?.addEventListener('click', () => {
                this.historyManager.redo();
                this.markDirty();
            });

        document.getElementById('save-button')
            ?.addEventListener('click', async () => {
                try {
                    await this.save();
                } catch (error) {
                    console.error('手動保存に失敗しました:', error);
                }
            });
        // 画面遷移の二重実行を防止
        let isNavigating = false;

        const previewButton =
            document.getElementById('preview-button');

                const dashboardLink =
            document.querySelector('.editor-logo');

        // ブラウザのキャッシュから復帰した場合は遷移制御を解除
        window.addEventListener('pageshow', (event) => {
            if (!event.persisted) return;

            isNavigating = false;

            if (previewButton) {
                previewButton.disabled = false;
            }
        });

        const navigateAfterSave = async (destination) => {
            if (isNavigating) return;

            isNavigating = true;

            if (previewButton) {
                previewButton.disabled = true;
            }

            try {
                await this.ensureSavedBeforeNavigation();

                // 保存完了後の状態を再確認
                if (
                    this.autoSaveManager.isDirty ||
                    this.autoSaveManager.isPaused() ||
                    this.isSaving ||
                    this.savePromise
                ) {
                    throw new Error('保存が完了していません');
                }

                window.location.href = destination;

            } catch (error) {
                console.error('画面遷移前の保存確認に失敗しました:', error);

                alert(
                    '保存を完了できなかったため、画面を移動できませんでした。保存状態を確認してください。'
                );

                isNavigating = false;

                if (previewButton) {
                    previewButton.disabled = false;
                }
            }
        };

        previewButton?.addEventListener('click', async () => {
            const pageId = document
                .getElementById('canvas')
                .dataset.pageId;

            await navigateAfterSave(`/preview/${pageId}`);
        });

        dashboardLink?.addEventListener('click', async (event) => {
            event.preventDefault();

            await navigateAfterSave(dashboardLink.href);
        });

    }
    // ページの再読み込み
    async loadPage() {
        this.isPageLoaded = false;
        this.revision = null;

        const pageId = document
            .getElementById('canvas')
            .dataset.pageId;

        const result = await BlockApiClient.getBlocks(pageId);
        const blocks = result.blocks;

        // 現在DBに存在するブロックIDを記録
        this.persistedBlockIds = new Set(
            blocks
                .map(block => Number(block.id))
                .filter(id => Number.isSafeInteger(id) && id > 0)
        );

        this.restoreBlocks(blocks);
        this.historyManager.save();

        this.autoSaveManager.isDirty = false;

        // 復元処理完了後にrevisionを確定
        this.revision = result.revision;
        this.isPageLoaded = true;
    }
    // ページ読み込み・Undo・Redoで共通使用する復元処理
    restoreBlocks(blocks) {
        const canvas = document.getElementById('canvas');
        canvas.innerHTML = '';

        const elementsById = new Map();
        const elementsByClientKey = new Map();
        const restored = [];

        // 同じ親に属するブロックの表示順序を維持する
        const orderedBlocks = [...blocks].sort((a, b) => {
            const orderA = Number(a.sortOrder ?? a.sort_order ?? 0);
            const orderB = Number(b.sortOrder ?? b.sort_order ?? 0);
            return orderA - orderB;
        });

        // 第1段階：すべてのブロックを生成する
        for (const block of orderedBlocks) {
            const element = this.blockManager.createFromData(block);

            if (!element) {
                throw new Error(
                    `ブロックを復元できません: ${block.type}`
                );
            }

            restored.push({ block, element });

            const clientKey = element.dataset.clientKey;

            if (!clientKey || elementsByClientKey.has(clientKey)) {
                throw new Error('ブロックの識別子が不正です');
            }

            elementsByClientKey.set(clientKey, element);

            const id = Number(block.id);

            if (Number.isSafeInteger(id) && id > 0) {
                if (elementsById.has(id)) {
                    throw new Error('ブロックIDが重複しています');
                }

                elementsById.set(id, element);
            }
        }
        // 第2段階：親コンテナの内部へ移動する
        for (const { block, element } of restored) {
            const hasParentId =
                block.parent_id !== null &&
                block.parent_id !== undefined;

            const hasParentKey =
                typeof block.parentClientKey === 'string' &&
                block.parentClientKey !== '';

            // 親がなければページ直下のブロック
            if (!hasParentId && !hasParentKey) {
                continue;
            }

            // DB読み込みではparent_id、
            // Undo・RedoではparentClientKeyを使用
            const parent = hasParentId
                ? elementsById.get(Number(block.parent_id))
                : elementsByClientKey.get(block.parentClientKey);

            if (!parent || parent.dataset.type !== 'container') {
                throw new Error('親コンテナを復元できません');
            }

            const content = Array.from(parent.children).find(
                child => child.classList.contains('container-content')
            );

            if (!content) {
                throw new Error('コンテナの配置領域がありません');
            }
            content.appendChild(element);
        }

        // 親子関係をすべて復元してから、
        // 各コンテナにドラッグ＆ドロップを登録する
        this.dragDrop?.refreshContainers();
    }


    // 画面遷移前に最新の編集内容の保存完了を確認
    async ensureSavedBeforeNavigation(timeoutMs = 30000) {
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
            throw new Error('保存待機時間が不正です');
        }

        const manager = this.autoSaveManager;
        const deadline = Date.now() + timeoutMs;

        const assertReady = () => {
            if (
                !this.isPageLoaded ||
                !Number.isSafeInteger(this.revision) ||
                this.revision < 0
            ) {
                throw new Error('ページの読み込みが完了していません');
            }

            if (manager.isPaused()) {
                throw new Error(manager.pauseReason);
            }

            if (Date.now() >= deadline) {
                throw new Error('保存待機がタイムアウトしました');
            }
        };

        const waitWithinDeadline = async (promise) => {
            const remaining = deadline - Date.now();

            if (remaining <= 0) {
                // 待機終了後も保存処理のPromise拒否を捕捉する
                void Promise.resolve(promise).catch(() => {});

                throw new Error('保存待機がタイムアウトしました');
            }

            let timer;

            try {
                await Promise.race([
                    promise,
                    new Promise((_, reject) => {
                        timer = setTimeout(() => {
                            reject(
                                new Error('保存待機がタイムアウトしました')
                            );
                        }, remaining);
                    })
                ]);
            } finally {
                clearTimeout(timer);
            }
        };

        while (true) {
            assertReady();

            if (this.savePromise) {
                await waitWithinDeadline(this.savePromise);
                continue;
            }

            if (!manager.isDirty) {
                manager.cancelScheduledSave();
                return;
            }

            await waitWithinDeadline(this.save());
        }
    }

    // ボタンセーブ
    async save() {
        // 競合・保存エラーによる停止中は保存禁止
        if (this.autoSaveManager.isPaused()) {
            const message = this.autoSaveManager.pauseReason;

            this.autoSaveManager.setSaveStatus(message);

            throw new Error(message);
        }

        // ページ取得・復元が完了していない場合は保存禁止
        if (
            !this.isPageLoaded ||
            !Number.isSafeInteger(this.revision) ||
            this.revision < 0
        ) {
            const message =
                'ページの読み込みが完了していないため保存できません';

            this.autoSaveManager.setSaveStatus(message);

            throw new Error(message);
        }

        if (this.savePromise) {
            return await this.savePromise;
        }

        // 自動保存の予約を解除
        if (this.autoSaveManager.timer) {
            clearTimeout(this.autoSaveManager.timer);
            this.autoSaveManager.timer = null;
        }

        this.isSaving = true;

        this.savePromise = (async () => {

            const saveButton =
                document.getElementById('save-button');

            if (saveButton) {
                saveButton.disabled = true;
            }
            this.autoSaveManager.setSaveStatus('保存中...');

            try {

                const csrfToken = document
                    .querySelector('meta[name="csrf-token"]')
                    .getAttribute('content');

                const pageId = document
                    .getElementById('canvas')
                    .dataset.pageId;
                const savingVersion = this.autoSaveManager.changeVersion;
                const serializer = new BlockSerializer();
                const blocksData = serializer.serialize();

                const clientKeys = blocksData.map(block => block.clientKey);

                if (
                    clientKeys.some(
                        key => typeof key !== 'string' || key.trim() === ''
                    ) ||
                    new Set(clientKeys).size !== clientKeys.length
                ) {
                    throw new Error('保存対象のブロック識別子が不正です');
                }
                const result = await BlockApiClient.saveBlocks(
                    pageId,
                    this.revision,
                    blocksData,
                    csrfToken
                );
                // サーバーから返されたIDを検証
                if (
                    result.success !== true ||
                    !Number.isSafeInteger(result.revision) ||
                    result.revision !== this.revision + 1 ||
                    !Array.isArray(result.blockIds) ||
                    result.blockIds.length !== blocksData.length ||
                    !result.blockIds.every(
                        id => Number.isSafeInteger(id) && id > 0
                    ) ||
                    new Set(result.blockIds).size !== result.blockIds.length
                ) {
                    throw new Error('保存結果のブロックIDが不正です');
                }


                // 保存対象をclientKeyとDBのIDで対応付ける
                const savedIdsByClientKey = new Map();

                blocksData.forEach((block, index) => {
                    const key = block.clientKey;

                    if (
                        typeof key !== 'string' ||
                        key.length === 0 ||
                        savedIdsByClientKey.has(key)
                    ) {
                        throw new Error('ブロックの識別子が不正です');
                    }

                    savedIdsByClientKey.set(
                        key,
                        result.blockIds[index]
                    );
                });

                // 現在画面に存在するブロックへIDを反映
                const canvas = document.getElementById('canvas');

                canvas.querySelectorAll('.block').forEach(element => {
                    const key = element.dataset.clientKey;

                    // 保存開始後に追加されたブロックは対象外
                    if (!savedIdsByClientKey.has(key)) {
                        return;
                    }
                    const savedId = savedIdsByClientKey.get(key);

                    // 同じclientKeyのブロックにはサーバーが確定したIDを反映する
                    element.dataset.blockId = String(savedId);

                });

                // 保存後のブロックIDをUndo・Redoの履歴にも反映
                this.historyManager.syncSavedBlockIds(blocksData, result.blockIds);
                // 保存成功時点でDBに存在するブロックIDを記録
                this.persistedBlockIds = new Set(result.blockIds);
                // DBから削除されたブロックの古いIDを操作履歴から解除
                this.historyManager.removeDeletedBlockIds(result.blockIds);
                // DBに存在しなくなったブロックIDを画面から解除
                document.querySelectorAll('#canvas .block[data-block-id]')
                    .forEach(block => {
                        const id = Number(block.dataset.blockId);

                        if (!this.persistedBlockIds.has(id)) {
                            delete block.dataset.blockId;
                        }
                    });
                // 保存結果のID同期完了後にrevisionを更新
                this.revision = result.revision;
                const hasNewChanges =
                    this.autoSaveManager.changeVersion !== savingVersion;

                this.autoSaveManager.isDirty = hasNewChanges;

                if (hasNewChanges) {
                    this.autoSaveManager.schedule();
                }

                this.autoSaveManager.setSaveStatus(
                    hasNewChanges ? '未保存' : '保存済み'
                );

            } catch (error) {
                this.autoSaveManager.isDirty = true;

                if (error?.status === 409) {
                    this.autoSaveManager.pause(
                        '別の操作でページが更新されています。保存を停止しました。未保存の編集内容は保持されています。'
                    );
                } else {
                    this.autoSaveManager.pause(
                        '保存に失敗しました。保存状態を確認するまで再保存を停止します。'
                    );
                }

                throw error;

            } finally {
                this.isSaving = false;

                if (saveButton) {
                    saveButton.disabled =
                        this.autoSaveManager.isPaused();
                }
            }

        })();

        try {
            return await this.savePromise;
        } finally {
            this.savePromise = null;
        }
    }


    // 自動保存
    markDirty() {
        this.autoSaveManager.markDirty();
    }

    refreshFromHistory(blocks) {
        this.restoreBlocks(blocks);
    }

}