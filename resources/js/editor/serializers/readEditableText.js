
const BLOCK_TAGS = new Set(['DIV', 'P']);
const LINE_BREAK = Symbol('lineBreak');
const PLACEHOLDER_BREAK = Symbol('placeholderBreak');

/**
 * 編集要素から改行・空白を保持した文字列を取得する。
 */
export function readEditableText(element) {
    if (!element) {
        return '';
    }

    function readContainer(container) {
        const groups = [];
        let inlineParts = [];

        function flushInline(atEnd = false) {
            if (inlineParts.length === 0) {
                return;
            }

            const lastPart =
                inlineParts[inlineParts.length - 1];

            // 明示的な補助BR、または末尾の補助BRを除外する。
            if (
                lastPart === PLACEHOLDER_BREAK ||
                (atEnd && lastPart === LINE_BREAK)
            ) {
                inlineParts.pop();
            }

            groups.push(
                inlineParts.map(part =>
                    part === LINE_BREAK ||
                    part === PLACEHOLDER_BREAK
                        ? '\n'
                        : part
                ).join('')
            );

            inlineParts = [];
        }

        function visit(node) {
            // テキストノード
            if (node.nodeType === Node.TEXT_NODE) {
                if (node.nodeValue !== '') {
                    inlineParts.push(node.nodeValue);
                }
                return;
            }

            if (node.nodeType !== Node.ELEMENT_NODE) {
                return;
            }

            // BRによる改行
            if (node.tagName === 'BR') {
                const isPlaceholder =
                    node.getAttribute(
                        'data-editor-placeholder'
                    ) === 'true';

                inlineParts.push(
                    isPlaceholder
                        ? PLACEHOLDER_BREAK
                        : LINE_BREAK
                );

                return;
            }

            // DIV・Pによる行の区切り
            if (BLOCK_TAGS.has(node.tagName)) {
                flushInline();
                groups.push(readContainer(node));
                return;
            }

            // その他の要素は子ノードを読み取る。
            for (const child of node.childNodes) {
                visit(child);
            }
        }

        for (const child of container.childNodes) {
            visit(child);
        }

        flushInline(true);

        return groups.join('\n');
    }

    return readContainer(element);
}
