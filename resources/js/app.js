import './bootstrap';

import Alpine from 'alpinejs';

window.Alpine = Alpine;

Alpine.start();

import './dashboard/site-modal.js';

import { Editor } from './editor/editor.js';
import { initializeDeviceView } from './editor/services/DeviceView.js';

document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('editor-app');
    if (root) {
        initializeDeviceView(root);
        const editor = new Editor();
        editor.initialize();
    }
});