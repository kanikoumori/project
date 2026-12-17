import { readEditableText } from '../serializers/readEditableText.js';
import { restoreEditableText } from './prepareEditableLineBreak.js';

// DOM上の選択位置を保存用文字列のoffsetに変換する。
export function getTextOffset(item, node, offset) {
    if (
        item?.tagName !== 'LI' ||
        !node ||
        !item.contains(node) ||
        !Number.isInteger(offset) ||
        offset < 0
    ) {
        return null;
    }

    const maxOffset = node.nodeType === Node.TEXT_NODE
        ? node.nodeValue.length
        : node.nodeType === Node.ELEMENT_NODE
            ? node.childNodes.length
            : -1;

    if (offset > maxOffset) return null;

    const text = readEditableText(item);

    if (node === item && offset === 0) {
        return 0;
    }

    if (node === item && offset === item.childNodes.length) {
        return text.length;
    }

    const path = [];
    let current = node;

    while (current !== item) {
        const parent = current.parentNode;

        if (!parent) return null;

        path.unshift(
            [...parent.childNodes].indexOf(current)
        );

        current = parent;
    }

    try {
        const clone = item.cloneNode(true);
        let target = clone;

        for (const index of path) {
            target = target.childNodes[index];

            if (!target) return null;
        }

        let marker = '\uE000';

        while (text.includes(marker)) {
            marker += '\uE001';
        }

        const range = document.createRange();

        range.setStart(target, offset);
        range.collapse(true);
        range.insertNode(document.createTextNode(marker));

        const markedText = readEditableText(clone);
        const position = markedText.indexOf(marker);

        if (
            position < 0 ||
            markedText.replace(marker, '') !== text
        ) {
            return null;
        }

        return position;
    } catch {
        return null;
    }
}

// 改行・空白を保持した編集用DOMを復元する。
export function writeItemText(item, text) {
    if (item?.tagName !== 'LI' || typeof text !== 'string') {
        throw new TypeError('リスト項目または文字列が不正です');
    }

    restoreEditableText(item, text);

    // 空項目にも編集用の補助BRを生成する。
    if (text === '') {
        const br = document.createElement('br');

        br.dataset.editorPlaceholder = 'true';

        item.appendChild(br);
    }
}

// 正規化されたリスト項目内のカーソルを復元する。
export function setCaret(item, offset) {
    const list = item?.parentElement;

    if (
        item?.tagName !== 'LI' ||
        !list?.matches('ul.editor-list') ||
        !list.isConnected ||
        !list.isContentEditable ||
        !Number.isInteger(offset) ||
        offset < 0
    ) {
        return false;
    }

    const children = [...item.childNodes];
    const first = children[0];

    const textNode = first?.nodeType === Node.TEXT_NODE
        ? first
        : null;

    const text = textNode?.nodeValue ?? '';
    const remaining = textNode
        ? children.slice(1)
        : children;

    const needsPlaceholder =
        text === '' || text.endsWith('\n');

    // 想定外のDOM構造ではカーソル復元を行わない。
    if (needsPlaceholder) {
        if (
            remaining.length !== 1 ||
            remaining[0].tagName !== 'BR' ||
            remaining[0].getAttribute(
                'data-editor-placeholder'
            ) !== 'true'
        ) {
            return false;
        }
    } else if (remaining.length !== 0) {
        return false;
    }

    if (offset > text.length) return false;

    const selection = window.getSelection();

    if (!selection) return false;

    try {
        const range = document.createRange();

        if (textNode) {
            range.setStart(textNode, offset);
        } else {
            range.setStart(item, 0);
        }

        range.collapse(true);

        list.focus({ preventScroll: true });

        selection.removeAllRanges();
        selection.addRange(range);

        return true;
    } catch {
        return false;
    }
}