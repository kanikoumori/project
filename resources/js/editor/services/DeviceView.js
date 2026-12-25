// 表示幅だけを管理する。端末別JSON・保存・履歴の責務は持たない。
const initialized = new WeakSet();

export function initializeDeviceView(root) {
    if (!root || initialized.has(root)) return false;

    const wrapper = root.querySelector('.canvas-wrapper');
    const desktop = root.querySelector('button[data-editor-device="desktop"]');
    const mobile = root.querySelector('button[data-editor-device="mobile"]');

    if (!wrapper || !desktop || !mobile) return false;

    const apply = mode => {
        if (wrapper.dataset.deviceView !== mode) {
            wrapper.dataset.deviceView = mode;
        }
        desktop.setAttribute('aria-pressed', String(mode === 'desktop'));
        mobile.setAttribute('aria-pressed', String(mode === 'mobile'));
    };

    apply('desktop');

    desktop.addEventListener('click', () => apply('desktop'));
    mobile.addEventListener('click', () => apply('mobile'));
    initialized.add(root);

    return true;
}
