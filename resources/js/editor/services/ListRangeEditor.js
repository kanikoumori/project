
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

/**
 * 選択範囲の文字列置換結果を算出する。
 * この段階ではDOMや履歴を変更しない。
 */
export function prepareListRangeReplacement(
    list,
    selection,
    pastedText,
    { readEditableText, getTextOffset }
) {
    const endpoints = getListRangeEndpoints(
        list,
        selection
    );

    if (!isSupportedListRange(list, endpoints)) {
        return null;
    }

    const { start, end } = endpoints;

    const selectedItems = Array.from(list.children)
        .slice(start.index, end.index + 1);

    const items = selectedItems.map(item =>
        readEditableText(item)
    );

    const startOffset = getTextOffset(
        start.item,
        start.container,
        start.offset
    );

    const endOffset = getTextOffset(
        end.item,
        end.container,
        end.offset
    );

    // 文字列上の位置を確定できない場合は変更しない
    if (
        !Number.isInteger(startOffset) ||
        !Number.isInteger(endOffset) ||
        startOffset < 0 ||
        endOffset < 0 ||
        startOffset > items[0].length ||
        endOffset > items[items.length - 1].length
    ) {
        return null;
    }

    const replacement = replaceListRange(
        items,
        { index: 0, offset: startOffset },
        {
            index: items.length - 1,
            offset: endOffset
        },
        pastedText
    );

    return {
        selectedItems,
        items: replacement.items,
        caret: replacement.caret
    };
}

/**
 * 共通編集関数を利用する貼り付けハンドラを生成する。
 */
export function createListPasteHandler({
    readEditableText,
    getTextOffset,
    writeItemText,
    setCaret
}) {
    return function handleListPaste(
        list,
        event,
        { beforeChange, afterChange }
    ) {
        if (
            event.defaultPrevented ||
            !event.cancelable ||
            !event.clipboardData?.types.includes('text/plain')
        ) {
            return false;
        }

        const doc = list.ownerDocument;
        const selection = doc.getSelection();

        const pastedText =
            event.clipboardData.getData('text/plain');

        // 変更内容を事前に算出する
        const plan = prepareListRangeReplacement(
            list,
            selection,
            pastedText,
            { readEditableText, getTextOffset }
        );

        if (!plan) {
            return false;
        }

        const { selectedItems, items, caret } = plan;

        const first = selectedItems[0];
        const last = selectedItems[selectedItems.length - 1];

        // 個別の装飾や識別子を持つ構造は
        // 現段階では独自処理の対象外とする
        const hasUnsupportedAttributes =
            selectedItems.some(item =>
                item.hasAttribute('id') ||
                Array.from(item.querySelectorAll('*'))
                    .some(element =>
                        Array.from(element.attributes)
                            .some(attribute =>
                                !(
                                    element.tagName === 'BR' &&
                                    attribute.name ===
                                        'data-editor-placeholder' &&
                                    attribute.value === 'true'
                                )
                            )
                    )
            );

        if (hasUnsupportedAttributes) {
            return false;
        }

        // 元のDOMを変更する前に新しい項目を生成する
        const fragment = doc.createDocumentFragment();

        const newItems = items.map((text, index) => {
            const template =
                index > 0 && index === items.length - 1
                    ? last
                    : first;

            const item = template.cloneNode(false);

            item.removeAttribute('data-blur-bound');

            writeItemText(item, text);
            fragment.appendChild(item);

            return item;
        });

        // 復元した文字列が期待値と一致するか確認する
        const valid = newItems.every((item, index) =>
            readEditableText(item) === items[index]
        );

        if (!valid) {
            return false;
        }

        const range = doc.createRange();

        range.setStartBefore(first);
        range.setEndAfter(last);

        // 独自処理が可能な場合のみ標準処理を止める
        event.preventDefault();

        beforeChange();

        // 選択された項目を新しい項目に置き換える
        range.deleteContents();
        range.insertNode(fragment);

        list.removeAttribute('data-legacy-empty-list');

        try {
            // カーソル位置を復元する
            setCaret(
                newItems[caret.index],
                caret.offset
            );
        } finally {
            // DOM変更後は共通変更通知を実行する
            afterChange();
        }

        return true;
    };
}
