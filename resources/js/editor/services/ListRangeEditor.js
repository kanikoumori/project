
/**
 * 複数リスト項目にまたがる文字列の置換結果を生成する。
 *
 * start・endのoffsetは取得済み文字列内の位置とする。
 */
export function replaceListRange(items, start, end, pastedText) {
    if (
        !Array.isArray(items) ||
        !items.every(item => typeof item === 'string') ||
        typeof pastedText !== 'string'
    ) {
        throw new TypeError('リストデータが不正です');
    }

    if (
        !Number.isInteger(start?.index) ||
        !Number.isInteger(end?.index) ||
        start.index < 0 ||
        end.index >= items.length ||
        start.index >= end.index
    ) {
        throw new RangeError('選択項目の範囲が不正です');
    }

    if (
        !Number.isInteger(start.offset) ||
        !Number.isInteger(end.offset) ||
        start.offset < 0 ||
        end.offset < 0 ||
        start.offset > items[start.index].length ||
        end.offset > items[end.index].length
    ) {
        throw new RangeError('文字列の選択位置が不正です');
    }

    // 選択範囲外の文字列を取得
    const prefix = items[start.index].slice(0, start.offset);
    const suffix = items[end.index].slice(end.offset);

    // 改行コードをLFに統一し、項目ごとに分割
    const lines = pastedText
        .replace(/\r\n?/g, '\n')
        .split('\n');

    // 選択範囲より前の文字列を結合
    lines[0] = prefix + lines[0];

    const lastIndex = lines.length - 1;
    const cursorOffset = lines[lastIndex].length;

    // 選択範囲より後の文字列を結合
    lines[lastIndex] += suffix;

    return {
        items: [
            ...items.slice(0, start.index),
            ...lines,
            ...items.slice(end.index + 1)
        ],
        caret: {
            index: start.index + lastIndex,
            offset: cursorOffset
        }
    };
}

/**
 * 複数リスト項目にまたがるDOM上の選択位置を取得する。
 * ul自体が選択端点になる場合にも対応する。
 */
export function getListRangeEndpoints(list, selection) {
    if (
        list?.tagName !== 'UL' ||
        !selection ||
        selection.rangeCount !== 1 ||
        selection.isCollapsed
    ) {
        return null;
    }

    const range = selection.getRangeAt(0);
    const items = Array.from(list.children);

    if (items.some(item => item.tagName !== 'LI')) {
        return null;
    }

    const getEndpoint = (container, offset, isStart) => {

        // ul自体が選択端点の場合
        if (container === list) {
            const nodes = Array.from(list.childNodes);

            const candidates = isStart
                ? nodes.slice(offset)
                : nodes.slice(0, offset).reverse();

            const item = candidates.find(node =>
                node.nodeType === 1 &&
                node.tagName === 'LI'
            );

            if (!item) {
                return null;
            }

            return {
                index: items.indexOf(item),
                item,
                container: item,
                offset: isStart ? 0 : item.childNodes.length
            };
        }

        // 通常のli内部の選択端点
        const element = container.nodeType === 1
            ? container
            : container.parentElement;

        const item = element?.closest('li');

        if (!item || item.parentElement !== list) {
            return null;
        }

        return {
            index: items.indexOf(item),
            item,
            container,
            offset
        };
    };

    const start = getEndpoint(
        range.startContainer,
        range.startOffset,
        true
    );

    const end = getEndpoint(
        range.endContainer,
        range.endOffset,
        false
    );

    if (!start || !end || start.index >= end.index) {
        return null;
    }

    return { start, end };
}

/**
 * 選択されたリスト項目のDOM構造を確認する。
 * 想定外の構造が存在する場合はfalseを返す。
 */
export function isSupportedListRange(list, endpoints) {
    if (list?.tagName !== 'UL' || !endpoints) {
        return false;
    }

    const items = Array.from(list.children);
    const { start, end } = endpoints;

    if (
        !Number.isInteger(start?.index) ||
        !Number.isInteger(end?.index) ||
        start.index < 0 ||
        end.index >= items.length ||
        start.index >= end.index ||
        items[start.index] !== start.item ||
        items[end.index] !== end.item
    ) {
        return false;
    }

    // ul直下に想定外の要素や文字列がないか確認
    const validChildren = Array.from(list.childNodes).every(node => {
        if (node.nodeType === 3) {
            return /^[ \t\r\n]*$/.test(node.textContent);
        }

        return node.nodeType === 1 &&
            node.tagName === 'LI';
    });

    if (!validChildren) {
        return false;
    }

    // 編集処理で想定している要素
    const allowedTags = new Set([
        'SPAN', 'DIV', 'P', 'BR'
    ]);

    const selectedItems = items.slice(
        start.index,
        end.index + 1
    );

    return selectedItems.every(item => {
        if (item.hasAttribute('contenteditable')) {
            return false;
        }

        return Array.from(item.querySelectorAll('*')).every(element =>
            allowedTags.has(element.tagName) &&
            !element.hasAttribute('contenteditable')
        );
    });
}
