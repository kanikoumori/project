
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
