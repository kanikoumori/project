
/**
 * ボタンのサイズモードを正規化する。
 * 未設定・不正値・nullは固定サイズとして扱う。
 */
export function normalizeButtonSizeMode(mode) {
    return mode === 'auto' ? 'auto' : 'fixed';
}

/**
 * ボタンのサイズ設定を画面へ反映する。
 */
export function applyButtonSize(block, button) {
    const mode = normalizeButtonSizeMode(
        block.dataset.buttonSizeMode
    );

    block.dataset.buttonSizeMode = mode;

    // ボタンの高さと文字の行の高さを分離する
    button.style.lineHeight = 'normal';

    if (mode === 'auto') {
        button.style.width = 'auto';
        button.style.height = 'auto';
    } else {
        const width = Number(block.dataset.buttonWidth);
        const height = Number(block.dataset.buttonHeight);

        button.style.width =
            `${Number.isFinite(width) && width > 0 ? width : 150}px`;

        button.style.height =
            `${Number.isFinite(height) && height > 0 ? height : 48}px`;
    }
}
