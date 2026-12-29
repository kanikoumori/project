import './bootstrap';

import Alpine from 'alpinejs';

window.Alpine = Alpine;

Alpine.start();

import './dashboard/site-modal.js';

import { Editor } from './editor/editor.js';
import { initializeDeviceView } from './editor/services/DeviceView.js';
import { initializeCommonCopyDialog } from './editor/services/CommonCopyDialog.js';
import '../css/editor/common-copy.css';

document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('editor-app');
    if (root) {
        initializeDeviceView(root);
        initializeCommonCopyDialog(
            document.getElementById('editor-common-copy-dialog'),
            document.getElementById('editor-common-copy-trigger'),
        );
        const editor = new Editor();
        editor.initialize();
    }
});