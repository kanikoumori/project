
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

    // 単一項目（選択範囲・カーソル位置）の貼り付け計画を作る。
    // 既存の複数項目選択用関数の契約は変更しない。
    function prepareSingleListPasteReplacement(list, selection, pastedText) {
        if (list?.tagName !== 'UL' ||
            !selection || selection.rangeCount !== 1) {
            return null;
        }

        const range = selection.getRangeAt(0);
        const nodes = Array.from(list.childNodes);
        if (!nodes.every(node =>
            (node.nodeType === 3 && /^[ \t\r\n]*$/.test(node.nodeValue)) ||
            (node.nodeType === 1 && node.tagName === 'LI')
        )) {
            return null;
        }

        const getEndpoint = (container, offset, isStart) => {
            if (container === list) {
                // UL境界を端点とする単一項目選択にも対応する。
                // 複数項目の間にある曖昧なカーソルは拒否する。
                if (range.collapsed) {
                    if (list.children.length !== 1) return null;
                    const item = list.firstElementChild;
                    return {
                        item, container: item,
                        offset: offset <= nodes.indexOf(item)
                            ? 0 : item.childNodes.length
                    };
                }

                const candidates = isStart
                    ? nodes.slice(offset)
                    : nodes.slice(0, offset).reverse();
                const item = candidates.find(node => node.nodeType === 1);
                return item ? {
                    item, container: item,
                    offset: isStart ? 0 : item.childNodes.length
                } : null;
            }

            const element = container.nodeType === 1
                ? container : container.parentElement;
            const item = element?.closest('li');
            return item?.parentElement === list
                ? { item, container, offset } : null;
        };

        const start = getEndpoint(
            range.startContainer, range.startOffset, true
        );
        const end = getEndpoint(
            range.endContainer, range.endOffset, false
        );

        if (!start || !end || start.item !== end.item) return null;

        const item = start.item;
        // Serializerが扱える既存の文字列用DOMだけを正規化する。
        const allowedTags = new Set([
            'BR', 'DIV', 'P', 'SPAN', 'B', 'STRONG', 'I', 'EM',
            'U', 'S', 'STRIKE', 'FONT', 'A', 'SUB', 'SUP', 'SMALL',
            'BIG', 'MARK', 'CODE'
        ]);
        if (item.hasAttribute('contenteditable') ||
            Array.from(item.querySelectorAll('*')).some(element =>
                !allowedTags.has(element.tagName) ||
                element.hasAttribute('contenteditable')
            )) {
            return null;
        }

        const text = readEditableText(item);
        const startOffset = getTextOffset(item, start.container, start.offset);
        const endOffset = getTextOffset(item, end.container, end.offset);

        if (!Number.isInteger(startOffset) ||
            !Number.isInteger(endOffset) ||
            startOffset < 0 || endOffset < startOffset ||
            endOffset > text.length) {
            return null;
        }

        // 既存の複数項目貼り付けと同じく改行で項目を分割する。
        // 空行・先頭末尾空白・連続空白は削除しない。
        const items = pastedText.replace(/\r\n?/g, '\n').split('\n');
        items[0] = text.slice(0, startOffset) + items[0];
        const lastIndex = items.length - 1;
        const caretOffset = items[lastIndex].length;
        items[lastIndex] += text.slice(endOffset);

        return {
            selectedItems: [item],
            items,
            caret: { index: lastIndex, offset: caretOffset }
        };
    }

    // 画像のalt等をブラウザがplain textとして提供する場合も、
    // 画像だけのHTMLは既存選択を置換しない。
    function isImageOnlyHtml(list, html) {
        if (typeof html !== 'string' || !/<img\b/i.test(html)) return false;

        const startMarker = '<!--StartFragment-->';
        const endMarker = '<!--EndFragment-->';
        const start = html.indexOf(startMarker);
        const end = html.indexOf(endMarker);
        const fragment = start >= 0 && end > start
            ? html.slice(start + startMarker.length, end)
            : html;

        // 調査用の非接続template。クリップボードHTMLは編集DOMへ挿入しない。
        const template = list.ownerDocument.createElement('template');
        template.innerHTML = fragment;
        if (!template.content.querySelector('img')) return false;
        template.content.querySelectorAll('script, style, title, head, template, noscript')
            .forEach(element => element.remove());
        return template.content.textContent.trim() === '';
    }

    // 貼り付け・削除・文字入力の共通処理
    function executeReplacement(
        list,
        event,
        pastedText,
        selection,
        { beforeChange, afterChange },
        splitLines = true,
        singleItemPaste = false
    ) {
        const doc = list.ownerDocument;

        let plan;
        let fragment;
        let newItems;
        let range;

        try {
            plan = singleItemPaste
                ? prepareSingleListPasteReplacement(list, selection, pastedText)
                : prepareListRangeReplacement(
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
                // 単一項目の貼り付けでは保存可能な文字列へ正規化する。
                // 複数項目編集の装飾保護条件は従来どおり維持する。
                (!singleItemPaste &&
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

        const clipboard = event.clipboardData;
        let text;
        try {
            if (!clipboard?.types.includes('text/plain')) {
                return preventUnsafeChange(
                    event,
                    'プレーンテキストを取得できません'
                );
            }

            text = clipboard.getData('text/plain');

            // 空のデータ・画像だけの貼り付けで選択文字列を削除しない。
            // テキスト部分の空白そのものは有効な入力として維持する。
            if (text === '' ||
                isImageOnlyHtml(list, clipboard.getData('text/html'))) {
                return preventUnsafeChange(
                    event,
                    '貼り付け可能な文字列がありません'
                );
            }
        } catch (error) {
            return preventUnsafeChange(event, error.message);
        }

        const multiItemRange = requiresRangeHandling(list, selection);

        return executeReplacement(
            list,
            event,
            text,
            selection,
            callbacks,
            true,
            !multiItemRange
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
