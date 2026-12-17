
/**
 * 複数リスト項目にまたがる文字列の置換結果を生成する。
 *
 * start・endのoffsetは取得済み文字列内の位置とする。
 */
export function replaceListRange(items, start, end, pastedText, splitLines = true) {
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

    // 通常の貼り付け・Enterは項目分割、Shift＋Enterは項目内改行。
    const normalizedText = pastedText.replace(/\r\n?/g, '\n');
    const lines = splitLines ? normalizedText.split('\n') : [normalizedText];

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
    { readEditableText, getTextOffset },
    splitLines = true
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
        pastedText,
        splitLines
    );

    return {
        selectedItems,
        items: replacement.items,
        caret: replacement.caret
    };
}

/**
 * 共通編集関数を利用する範囲編集ハンドラを生成する。
 */
export function createListRangeHandlers({
    readEditableText,
    getTextOffset,
    writeItemText,
    setCaret
}) {
    // 複数項目選択やリスト外にまたがる選択を判定する
    function requiresRangeHandling(list, selection) {
        if (
            !selection ||
            selection.rangeCount !== 1 ||
            selection.isCollapsed
        ) {
            return false;
        }

        const range = selection.getRangeAt(0);

        if (!range.intersectsNode(list)) {
            return false;
        }

        if (
            !list.contains(range.startContainer) ||
            !list.contains(range.endContainer)
        ) {
            return true;
        }

        if (getListRangeEndpoints(list, selection)) {
            return true;
        }

        const selectedItems = Array.from(list.children)
            .filter(item =>
                range.intersectsNode(item)
            );

        return selectedItems.length > 1;
    }

    // 危険な操作をDOM変更なしで抑止する
    function preventUnsafeChange(event, reason) {
        event.preventDefault();

        console.warn(
            'リスト範囲編集を中止しました:',
            reason
        );

        return true;
    }

    // 貼り付け・削除・文字入力の共通処理
    function executeReplacement(
        list,
        event,
        pastedText,
        selection,
        { beforeChange, afterChange },
        splitLines = true
    ) {
        const doc = list.ownerDocument;

        let plan;
        let fragment;
        let newItems;
        let range;

        try {
            plan = prepareListRangeReplacement(
                list,
                selection,
                pastedText,
                { readEditableText, getTextOffset },
                splitLines
            );

            if (!plan) {
                return preventUnsafeChange(
                    event,
                    '選択範囲または文字位置を確定できません'
                );
            }

            const { selectedItems, items } = plan;

            const first = selectedItems[0];
            const last =
                selectedItems[selectedItems.length - 1];

            // 個別属性や装飾の消失を防止する
            const unsupported = selectedItems.some(item =>
                Array.from(item.attributes).some(attribute =>
                    ![
                        'class',
                        'style',
                        'data-blur-bound'
                    ].includes(attribute.name)
                ) ||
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

            if (unsupported) {
                return preventUnsafeChange(
                    event,
                    '未対応の属性または装飾があります'
                );
            }

            // 項目ごとに異なる装飾は現段階では対象外
            const differentStyles = selectedItems.some(item =>
                item.className !== first.className ||
                item.style.cssText !== first.style.cssText
            );

            if (differentStyles) {
                return preventUnsafeChange(
                    event,
                    '項目ごとに異なる装飾があります'
                );
            }

            // 元のDOMを変更する前に復元用DOMを準備する
            fragment = doc.createDocumentFragment();

            newItems = items.map(text => {
                const item = first.cloneNode(false);

                item.removeAttribute('data-blur-bound');

                writeItemText(item, text);
                fragment.appendChild(item);

                return item;
            });

            const valid = newItems.every((item, index) =>
                readEditableText(item) === items[index]
            );

            if (!valid) {
                return preventUnsafeChange(
                    event,
                    '復元文字列が期待値と一致しません'
                );
            }

            range = doc.createRange();

            range.setStartBefore(first);
            range.setEndAfter(last);

        } catch (error) {
            return preventUnsafeChange(
                event,
                error.message
            );
        }

        // 変更内容が確定してから標準処理を停止
        event.preventDefault();

        beforeChange();

        try {
            range.deleteContents();
            range.insertNode(fragment);

            list.removeAttribute(
                'data-legacy-empty-list'
            );

            const restored = setCaret(
                newItems[plan.caret.index],
                plan.caret.offset
            );

            if (restored === false) {
                console.warn(
                    'リストのカーソル復元に失敗しました'
                );
            }

        } finally {
            // カーソル復元失敗時にも変更を通知する
            afterChange();
        }

        return true;
    }

    // 貼り付け処理
    function handleListPaste(list, event, callbacks) {
        if (
            event.defaultPrevented ||
            !event.cancelable
        ) {
            return false;
        }

        const selection = list.ownerDocument.getSelection();

        if (!requiresRangeHandling(list, selection)) {
            return false;
        }

        if (
            !event.clipboardData?.types.includes('text/plain')
        ) {
            return preventUnsafeChange(
                event,
                'プレーンテキストを取得できません'
            );
        }

        return executeReplacement(
            list,
            event,
            event.clipboardData.getData('text/plain'),
            selection,
            callbacks
        );
    }

    // 複数項目の削除・文字入力による置換
    function handleListBeforeInput(list, event, callbacks) {
        if (
            event.defaultPrevented ||
            !event.cancelable ||
            event.isComposing
        ) {
            return false;
        }

        const selection = list.ownerDocument.getSelection();

        if (!requiresRangeHandling(list, selection)) {
            return false;
        }

        let text;
        let splitLines = true;

        switch (event.inputType) {
            case 'deleteContentBackward':
            case 'deleteContentForward':
            case 'deleteContent':
            case 'deleteByCut':
                text = '';
                break;

            case 'insertParagraph':
                text = '\n';
                break;

            case 'insertLineBreak':
                text = '\n';
                splitLines = false;
                break;

            case 'insertText':
                if (typeof event.data !== 'string') {
                    return preventUnsafeChange(
                        event,
                        '入力文字列を取得できません'
                    );
                }

                text = event.data;
                break;

            default:
                return false;
        }

        return executeReplacement(
            list,
            event,
            text,
            selection,
            callbacks,
            splitLines
        );
    }

    return {
        handleListPaste,
        handleListBeforeInput
    };
}

/**
 * 従来の貼り付けハンドラ生成関数との互換性を維持する。
 */
export function createListPasteHandler(dependencies) {
    return createListRangeHandlers(
        dependencies
    ).handleListPaste;
}
