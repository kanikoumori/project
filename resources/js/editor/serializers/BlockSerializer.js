import { readEditableText } from './readEditableText.js';
import { normalizeButtonSizeMode } from '../services/ButtonSize.js';

// 保存形式は文字列配列。構造を解釈できない場合は欠落した状態で保存しない。
const LIST_TEXT_TAGS = new Set([
    'BR', 'DIV', 'P', 'SPAN', 'B', 'STRONG', 'I', 'EM',
    'U', 'S', 'STRIKE', 'FONT', 'A', 'SUB', 'SUP', 'SMALL',
    'BIG', 'MARK', 'CODE'
]);

function readListItems(block) {
    const fail = reason => {
        throw new Error(`リストの保存形式が不正です（${reason}）: ${block.dataset.clientKey ?? ''}`);
    };

    const lists = [...block.children].filter(el =>
        el.classList.contains('editor-list')
    );
    if (lists.length !== 1 || lists[0].tagName !== 'UL') {
        fail('編集用ULが一意に存在しない');
    }

    const list = lists[0];
    const items = [];
    for (const node of list.childNodes) {
        // LI間のHTML整形用空白は項目データに含めない。
        if (node.nodeType === Node.TEXT_NODE && /^[ \t\r\n]*$/.test(node.nodeValue)) {
            continue;
        }
        if (node.nodeType !== Node.ELEMENT_NODE || node.tagName !== 'LI') {
            fail('UL直下に想定外のノードがある');
        }
        if (node.hasAttribute('contenteditable') ||
            [...node.querySelectorAll('*')].some(el =>
                !LIST_TEXT_TAGS.has(el.tagName) || el.hasAttribute('contenteditable')
            )) {
            fail('LI内に保存形式で表現できない要素がある');
        }
        items.push(readEditableText(node));
    }

    if (items.length === 0) {
        fail('編集用LIが存在しない');
    }

    // 旧データの空配列だけは仮の空項目から復元する。
    if (list.dataset.legacyEmptyList === 'true' &&
        items.length === 1 && items[0] === '') {
        return [];
    }
    return items;
}

export class BlockSerializer {
    serialize() {
        const canvas = document.getElementById('canvas');
        const blocks = canvas.querySelectorAll('.block');
        const blocksData = [];

        // 親ごとにブロックの表示順序を管理
        const orderByParent = new Map();

        blocks.forEach((block) => {
            // このブロックが所属するコンテナを取得
            const parentContent =
                block.parentElement?.closest('.container-content') ?? null;

            const parentKey =
                parentContent?.parentElement?.dataset.clientKey ?? null;

            if (parentContent && !parentKey) {
                throw new Error('親コンテナの識別子がありません');
            }

            // ページ直下とコンテナ内部で個別に順序を数える
            const group = parentContent ?? canvas;
            const sortOrder = orderByParent.get(group) ?? 0;

            orderByParent.set(group, sortOrder + 1);

            const type = block.dataset.type;
            const blockId = Number(block.dataset.blockId);
            let data = {
                ...(Number.isSafeInteger(blockId) && blockId > 0
                    ? { id: blockId }
                    : {}),
                clientKey: block.dataset.clientKey,
                ...(parentKey ? { parentClientKey: parentKey } : {}),
                type,
                sortOrder,
                data: {}
            };

            // コンテナの基本設定を保存
            if (type === 'container') {
                const gapValue = Number(block.dataset.gap);

                data.data = {};

                data.settings = {
                    direction: block.dataset.direction === 'row'
                        ? 'row'
                        : 'column',
                    gap: Number.isFinite(gapValue) &&
                        gapValue >= 0 && gapValue <= 200
                            ? gapValue
                            : 16
                };

                blocksData.push(data);
                return;
            }


            if (type === 'heading') {
                const el = block.querySelector('.editor-heading');
                const content = readEditableText(el);

                data.data = {
                    content,
                    tag: block.dataset.tag || 'h1',
                    style: {
                        color: block.dataset.color,
                        bold: block.dataset.bold === 'true',
                        italic: block.dataset.italic === 'true',
                        underline: block.dataset.underline === 'true',
                        strike: block.dataset.strike === 'true',
                        align: block.dataset.align || 'left',
                        lineHeight: block.dataset.lineHeight || '1.3',
                        letterSpacing: block.dataset.letterSpacing || '0px'
                    }
                };
                blocksData.push(data);
                return;
            }

            if (type === 'text') {
                const el = block.querySelector('.editor-text');
                const content = readEditableText(el);

                data.data = {
                    content,
                    style: {
                        color: block.dataset.color,
                        fontSize: block.dataset.fontSize,
                        bold: block.dataset.bold === 'true',
                        italic: block.dataset.italic === 'true',
                        underline: block.dataset.underline === 'true',
                        strike: block.dataset.strike === 'true',
                        align: block.dataset.align || 'left',
                        lineHeight: block.dataset.lineHeight || '1.7',
                        letterSpacing: block.dataset.letterSpacing || '0px',
                        height: block.dataset.height || '',
                        hrEnabled: block.dataset.hrEnabled === 'true',
                        hrThickness: block.dataset.hrThickness || '1',
                        hrColor: block.dataset.hrColor || '#000000',
                        hrStyle: block.dataset.hrStyle || 'solid',
                        hrMargin: block.dataset.hrMargin || '10',
                    }
                };

                blocksData.push(data);
                return;
            }

            if (type === 'list') {
                const items = readListItems(block);

                data.data = {
                    items,

                        style: {
                            listStyle: block.dataset.listStyle || 'disc',
                            listPosition: block.dataset.listPosition || 'outside',
                            listColor: block.dataset.listColor || '#000000',
                            listFontSize: block.dataset.listFontSize || '16',
                            listBold: block.dataset.listBold || 'false',
                            listItalic: block.dataset.listItalic || 'false',
                            listUnderline: block.dataset.listUnderline || 'false',
                            listStrike: block.dataset.listStrike || 'false'
                        }
                };

                blocksData.push(data);
                return;
            }

            if (type === 'button') {
                const el = block.querySelector('.editor-button');
                const content = readEditableText(el);

                data.data = {
                    label: content,
                    url: block.dataset.url || '',
                    style: {
                        buttonColor: block.dataset.buttonColor,
                        buttonTextColor: block.dataset.buttonTextColor,
                        buttonRadius: block.dataset.buttonRadius,
                        buttonSizeMode: normalizeButtonSizeMode(
                            block.dataset.buttonSizeMode
                        ),
                        buttonWidth: block.dataset.buttonWidth || '150',
                        buttonHeight: block.dataset.buttonHeight || '48',
                        buttonBorderWidth: block.dataset.buttonBorderWidth || '0',
                        buttonBorderColor: block.dataset.buttonBorderColor || '#000000',
                        buttonBorderStyle: block.dataset.buttonBorderStyle || 'solid'
                    }
                };

                blocksData.push(data);
                return;
            }
            if (type === 'embed') {

                data.data = {
                    embedType: block.dataset.embedType || 'youtube',
                    url: block.dataset.embedUrl || '',
                    style: {
                        embedWidth: block.dataset.embedWidth || '100',
                        embedHeight: block.dataset.embedHeight || '400'
                    }
            };

    blocksData.push(data);
    return;
}

            if (type === 'image') {
                data.data = {
                    src: block.dataset.src || '',
                    alt: block.dataset.alt || '',
                    style: {
                        imageWidth: block.dataset.imageWidth || '100',
                        imageAlign: block.dataset.imageAlign || 'left',
                        imageRadius: block.dataset.imageRadius || '0',
                        imageOpacity: block.dataset.imageOpacity ?? '100'
                    }
                };

                blocksData.push(data);
                return;
            }



        if (type === 'form') {

            data.data = {
                value: block.dataset.value || '',

                // 入力欄のラベル
                label: block.dataset.label || '',

                style: {
                    placeholder:
                        block.dataset.placeholder || '入力してください',

                    inputType:
                        block.dataset.inputType || 'text',
                    // 数値入力の最小値
                    min: block.dataset.min ?? '',

                    // 数値入力の最大値
                    max: block.dataset.max ?? ''
                }
            };

            blocksData.push(data);
            return;
        }

            // 独立した区切り線
        if (type === 'divider') {

            data.data = {
                style: {
                    dividerStyle:
                        block.dataset.dividerStyle || 'solid',

                    dividerThickness:
                        block.dataset.dividerThickness || '2',

                    dividerColor:
                        block.dataset.dividerColor || '#000000',

                    dividerMargin:
                        block.dataset.dividerMargin ?? '10'
                }
            };

            blocksData.push(data);
            return;
        }
                        // テーブル
    if (type === 'table') {

        const table = block.querySelector('.editor-table');

        const rows = table
            ? [...table.querySelectorAll('tr')].map(tr =>
                [...tr.querySelectorAll('td, th')].map(cell => ({
                    text: readEditableText(cell),

                    textColor: cell.style.color || '',

                    backgroundColor: cell.style.backgroundColor || '',

                    border: cell.style.border || '',

                    colspan: Number(cell.colSpan) || 1,

                    rowspan: Number(cell.rowSpan) || 1,

                    mergedCells: cell.dataset.mergedCells || null
                }))
            )
            : [];

        let columnWidths = [];
        let rowHeights = [];

        try {
            columnWidths = JSON.parse(
                block.dataset.tableColumnWidths || '[]'
            );

            rowHeights = JSON.parse(
                block.dataset.tableRowHeights || '[]'
            );
        } catch {
            columnWidths = [];
            rowHeights = [];
        }

        data.data = {
            rows,
            style: {
                tableBorderStyle:
                    block.dataset.tableBorderStyle || 'solid',

                tableTextColor:
                    block.dataset.tableTextColor || '#000000',

                tableBackgroundColor:
                    block.dataset.tableBackgroundColor || '#ffffff',

                tableColumnWidths: columnWidths,

                tableRowHeights: rowHeights
            }
        };

        blocksData.push(data);
        return;
    }

        });

        return blocksData;
    }
}