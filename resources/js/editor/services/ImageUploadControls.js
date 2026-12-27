// Independent view of ImageUploadController. It does not render or fetch image
// bytes, persist a block, mutate editor DOM, or assume production file limits.
const errors = {
    INVALID_FILE: '有効な画像ファイルを選択してください。',
    INVALID_IMAGE_TYPE: '許可されていない画像形式です。',
    IMAGE_TOO_LARGE: '画像の容量が上限を超えています。',
    INVALID_UPLOAD_RESPONSE: '画像の登録結果を確認できませんでした。',
    UPLOAD_FAILED: '画像の登録に失敗しました。',
};

export function createImageUploadControls({ document, controller }) {
    for (const method of ['subscribe', 'getState', 'start', 'cancel']) {
        if (typeof controller?.[method] !== 'function') throw new TypeError('Upload controller required');
    }

    const make = (tag, text) => {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        return element;
    };

    const root = make('fieldset');
    root.append(make('legend', '画像登録'));
    const input = make('input');
    input.type = 'file';
    const label = make('label', '画像ファイル');
    label.append(input);

    // Only show the controller's verified image ID. Actual authenticated image
    // rendering and block replacement belong to the later editor integration.
    const current = make('p');
    const selected = make('p');
    selected.hidden = true;
    const progress = make('progress');
    progress.max = 100;
    progress.setAttribute('aria-label', '画像登録の進捗');
    const status = make('p');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const cancel = make('button', '登録処理を中断');
    cancel.type = 'button';
    root.append(current, label, selected, progress, cancel, status);

    let disposed = false;
    function render(state) {
        if (disposed) return;
        current.textContent = state.imageId === null
            ? '現在の画像：未設定' : `現在の画像ID：${state.imageId}`;
        const busy = state.phase === 'uploading';
        input.disabled = busy;
        cancel.hidden = !busy;
        cancel.disabled = !busy;
        progress.hidden = !busy;
        if (busy && state.progress !== null) {
            progress.value = state.progress;
        } else {
            progress.removeAttribute('value');
        }

        switch (state.phase) {
            case 'uploading':
                status.textContent = state.progress === null ? '画像登録中…'
                    : `画像登録中… ${state.progress}%`;
                break;
            case 'uploaded':
                status.textContent = '画像登録が完了しました。ブロックの保存は行っていません。';
                break;
            case 'failed':
                status.textContent = (errors[state.error] || '画像の登録に失敗しました。') +
                    ' 現在の画像設定は変更していません。';
                break;
            default:
                status.textContent = '画像ファイルを選択してください。';
        }
    }

    function choose() {
        if (disposed) return;
        if (controller.getState().phase === 'uploading') {
            input.value = '';
            return;
        }
        const file = input.files?.[0];
        if (!file) return;
        // Setting the value to empty allows selecting the same file again.
        input.value = '';
        selected.textContent = `選択ファイル：${file.name}`;
        selected.hidden = false;
        void controller.start(file);
    }

    function stop() {
        if (disposed) return;
        if (controller.cancel() && controller.getState().phase === 'idle') {
            status.textContent = '登録処理を中断しました。現在の画像設定は変更していません。登録済み画像の削除は行いません。';
        }
    }

    input.addEventListener('change', choose);
    cancel.addEventListener('click', stop);
    const unsubscribe = controller.subscribe(render);
    render(controller.getState());

    return {
        root,
        // Dismounting a view alone does not cancel a host-owned upload.
        // The host can explicitly cancel or await it before leaving a page.
        dispose() {
            if (disposed) return;
            disposed = true;
            unsubscribe();
            input.removeEventListener('change', choose);
            cancel.removeEventListener('click', stop);
            input.disabled = true;
            cancel.disabled = true;
        },
    };
}
