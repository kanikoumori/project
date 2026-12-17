import './bootstrap';

import Alpine from 'alpinejs';

window.Alpine = Alpine;

Alpine.start();

import './dashboard/site-modal.js';

import { Editor } from './editor/editor.js';

document.addEventListener('DOMContentLoaded', async () => {
    const editorApp = document.getElementById('editor-app');

    if (!editorApp) return;

    const loadStatus = document.getElementById('editor-load-status');
    const loadMessage = document.getElementById('editor-load-message');
    const reloadButton = document.getElementById('editor-reload-button');

    editorApp.inert = true;
    editorApp.setAttribute('aria-busy', 'true');

    reloadButton?.addEventListener('click', () => {
        window.location.reload();
    });

        let editor = null;

    try {
        editor = new Editor();

        await editor.initialize();

        if (!editor.isPageLoaded) {
            throw new Error('ページの読み込みが完了していません');
        }

        editorApp.setAttribute('aria-busy', 'false');
        editorApp.inert = false;

        if (loadStatus) {
            loadStatus.hidden = true;
        }

    } catch (error) {
        console.error('エディタの初期化に失敗しました:', error);

        // 初期化失敗時は内部状態も無効化して保存を禁止する
        if (editor) {
            editor.isPageLoaded = false;
            editor.revision = null;
            editor.autoSaveManager?.cancelScheduledSave();
        }

        editorApp.inert = true;
        editorApp.setAttribute('aria-busy', 'false');

        if (loadMessage) {
            loadMessage.textContent =
                'ページの読み込みに失敗しました。編集は開始できません。再読み込みしてください。';
        }

        if (loadStatus) {
            loadStatus.hidden = false;
        }

        if (reloadButton) {
            reloadButton.hidden = false;
        }
    }
});