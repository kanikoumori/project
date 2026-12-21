
/**
 * Shift＋Enterによる末尾改行時に、
 * ブラウザが余分なLFを生成しないよう補助BRを準備する。
 */
export function prepareEditableLineBreak(element, event) {
    // Shift＋Enter以外の操作やIME変換中は対象外とする。
    if (
        !element ||
        event.defaultPrevented ||
        event.inputType !== 'insertLineBreak' ||
        event.isComposing
    ) {
        return;
    }

    const selection = window.getSelection();

    // 範囲選択中は既存のブラウザ標準動作を維持する。
    if (!selection || !selection.rangeCount || !selection.isCollapsed) {
        return;
    }

    const range = selection.getRangeAt(0).cloneRange();

    // 対象の編集要素以外には変更を加えない。
    if (!element.contains(range.startContainer)) {
        return;
    }

    const node = range.startContainer;

    const parent = node.nodeType === Node.ELEMENT_NODE
        ? node
        : node.parentElement;

    const candidate = parent?.closest('div, p');

    const line = candidate && element.contains(candidate)
        ? candidate
        : element;

    // カーソルより後ろの内容を確認する。
    const tail = document.createRange();

    tail.selectNodeContents(line);
    tail.setStart(range.startContainer, range.startOffset);

    const fragment = tail.cloneContents();

    // 空の書式タグは、カーソル以降の実質的な内容として扱わない。
    const inlineFormattingTags = new Set([
        'CODE', 'SPAN', 'B', 'STRONG',
        'I', 'EM', 'U', 'S', 'STRIKE',
        'FONT', 'A', 'MARK', 'SMALL',
        'SUB', 'SUP'
    ]);

    const hasRemainingStructure = [...fragment.querySelectorAll('*')]
        .some(node => !inlineFormattingTags.has(node.tagName));

    if (fragment.textContent !== '' || hasRemainingStructure) return;


    // 編集用の補助BRを生成する。
    const br = document.createElement('br');

    br.dataset.editorPlaceholder = 'true';

    line.appendChild(br);

    // 元のカーソル位置を維持する。
    selection.removeAllRanges();
    selection.addRange(range);
    }

// 保存済みの文字列を編集要素へ復元する。
export function restoreEditableText(element, text) {
    element.textContent = text;

    if (element.textContent.endsWith('\n')) {
        const br = document.createElement('br');

        br.dataset.editorPlaceholder = 'true';

        element.appendChild(br);
    }
}