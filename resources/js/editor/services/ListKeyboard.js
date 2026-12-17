import { readEditableText } from '../serializers/readEditableText.js';

import {
    getTextOffset,
    writeItemText,
    setCaret
} from './ListEditableUtils.js';
export function handleListKey(
    item,
    event,
    beforeChange,
    afterChange
) {
    if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey
    ) {
        return;
    }

    if (!['Enter', 'Backspace', 'Delete'].includes(event.key)) {
        return;
    }

    const selection = window.getSelection();

    if (!selection || !selection.rangeCount) return;

    const range = selection.getRangeAt(0);

    // 複数項目にまたがる選択は対象外とする。
    if (
        !item.contains(range.startContainer) ||
        !item.contains(range.endContainer)
    ) {
        return;
    }

    if (event.key !== 'Enter' && !range.collapsed) {
        return;
    }

    const text = readEditableText(item);

    const start = getTextOffset(
        item,
        range.startContainer,
        range.startOffset
    );

    const end = getTextOffset(
        item,
        range.endContainer,
        range.endOffset
    );

    // 文字位置を確定できない場合は破壊的な変更を避ける。
    if (start === null || end === null) {
        event.preventDefault();
        console.warn('リストの文字位置を取得できませんでした');
        return;
    }

    const list = item.parentElement;

    // Enter：項目を分割する。
    if (event.key === 'Enter') {
        event.preventDefault();

        beforeChange();

        const next = item.cloneNode(false);

        next.removeAttribute('id');
        next.removeAttribute('data-blur-bound');

        writeItemText(item, text.slice(0, start));
        writeItemText(next, text.slice(end));

        item.after(next);

        list.removeAttribute('data-legacy-empty-list');

        setCaret(next, 0);

        afterChange();
        return;
    }

    // Backspace：項目先頭で前の項目と結合する。
    const previous = item.previousElementSibling;

    if (
        event.key === 'Backspace' &&
        start === 0 &&
        previous?.tagName === 'LI'
    ) {
        event.preventDefault();

        beforeChange();

        const previousText = readEditableText(previous);

        writeItemText(previous, previousText + text);

        item.remove();

        list.removeAttribute('data-legacy-empty-list');

        setCaret(previous, previousText.length);

        afterChange();
        return;
    }

    // Delete：項目末尾で次の項目と結合する。
    const next = item.nextElementSibling;

    if (
        event.key === 'Delete' &&
        start === text.length &&
        next?.tagName === 'LI'
    ) {
        event.preventDefault();

        beforeChange();

        writeItemText(
            item,
            text + readEditableText(next)
        );

        next.remove();

        list.removeAttribute('data-legacy-empty-list');

        setCaret(item, text.length);

        afterChange();
    }
}
