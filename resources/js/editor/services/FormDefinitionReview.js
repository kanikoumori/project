import { createFormDefinitionControls } from './FormDefinitionControls.js';

// Session-only IDs: never become block IDs, form_key, or persisted field IDs.
let reviewSequence = 0;

/**
 * Mount the approved form controls in the actual property panel.
 * The legacy single input is deliberately not converted, read as a response,
 * or edited. The separate draft is discarded when the selection is lost.
 */
export function mountFormDefinitionReview(host, block, canvas) {
    const document = host.ownerDocument;
    const panel = host.parentElement;
    const pageId = canvas?.dataset.pageId;
    const make = (tag, text) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        return el;
    };

    let disposed = false;
    let controls = null;
    let observer = null;
    const title = make('h3', '新フォーム設定（確認のみ）');
    const notice = make('p', '既存の入力欄とは別の空フォームから確認します。ここでの設定はキャンバス・保存・履歴・公開に反映されません。選び直し、確認終了、再読み込みで破棄されます。');
    notice.className = 'form-definition-review-notice';
    const toggle = make('button', '確認用フォームを開く');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    const status = make('p');
    status.setAttribute('role', 'status');
    const content = make('div');
    content.hidden = true;
    host.replaceChildren(title, notice, toggle, status, content);
    host.className = 'form-definition-review';

    function isCurrent() {
        if (disposed || !panel?.isConnected || !host.isConnected ||
            host.parentElement !== panel || !canvas?.isConnected ||
            document.getElementById('canvas') !== canvas ||
            canvas.dataset.pageId !== pageId || !canvas.contains(block) ||
            block.dataset.type !== 'form') return false;
        const selected = canvas.querySelectorAll('.block.selected');
        return selected.length === 1 && selected[0] === block;
    }

    function close() {
        controls?.dispose();
        controls = null;
        content.replaceChildren();
        content.hidden = true;
        toggle.textContent = '確認用フォームを開く';
        toggle.setAttribute('aria-expanded', 'false');
    }
    const guardedEvents = ['click', 'input', 'change', 'keydown'];
    function dispose() {
        if (disposed) return;
        disposed = true;
        observer?.disconnect();
        for (const type of guardedEvents) host.removeEventListener(type, guard, true);
        toggle.removeEventListener('click', toggleReview);
        close();
        toggle.disabled = true;
        status.textContent = '確認を終了しました。入力欄を選び直してください。';
    }
    // Also reject stale events before MutationObserver callbacks have run.
    function guard(event) {
        if (isCurrent()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        dispose();
    }
    function toggleReview() {
        if (!isCurrent()) { dispose(); return; }
        if (controls) {
            close();
            status.textContent = '確認用の設定を破棄しました。';
            return;
        }

        const prefix = 'review-' + ++reviewSequence;
        let nextId = 0;
        try {
            controls = createFormDefinitionControls({
                document,
                initial: {
                    formId: prefix, name: '', submitLabel: '', successMessage: '',
                    fields: [], desktop: {}, mobile: {}
                },
                allocateId: () => prefix + '-' + ++nextId
            });
            content.replaceChildren(controls.root);
            content.hidden = false;
            toggle.textContent = '確認を終了（内容を破棄）';
            toggle.setAttribute('aria-expanded', 'true');
            status.textContent = '未保存の確認用フォームです。';
        } catch {
            close();
            status.textContent = '確認用フォームを開けませんでした。';
        }
    }

    if (!isCurrent() || typeof document.defaultView?.MutationObserver !== 'function') {
        dispose();
        return Object.freeze({ dispose });
    }
    for (const type of guardedEvents) host.addEventListener(type, guard, true);
    toggle.addEventListener('click', toggleReview);
    // Removal, undo/redo restoration, or selection changes invalidate this
    // detached edit session. Observe only the canvas and direct panel children.
    observer = new document.defaultView.MutationObserver(() => {
        if (!isCurrent()) dispose();
    });
    observer.observe(canvas, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['class', 'data-type', 'data-page-id']
    });
    observer.observe(panel, { childList: true });

    return Object.freeze({ dispose });
}
