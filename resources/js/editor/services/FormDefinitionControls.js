import { createFormDefinitionEditor, FORM_FIELD_TYPES, MAX_FORM_FIELDS } from './FormDefinitionEditor.js';

// Independent edit-session controls and inert layout preview.
// No persisted block JSON, history, network access, answer entry or submission.
const labels = Object.freeze({
    text: '1行テキスト', email: 'メールアドレス', textarea: '複数行テキスト',
    radio: 'ラジオボタン', checkbox: 'チェックボックス', select: 'プルダウン',
    tel: '電話番号', number: '数値'
});
const textKinds = new Set(['text', 'email', 'textarea', 'tel']);
const choiceKinds = new Set(['radio', 'checkbox', 'select']);

function parseOptionalNumber(value, integer = false) {
    if (value === '') return undefined;
    const pattern = integer ? /^\d+$/ : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
    if (!pattern.test(value)) throw new TypeError('invalid number');
    const n = Number(value);
    if (!Number.isFinite(n) || (integer && !Number.isSafeInteger(n))) throw new TypeError('invalid number');
    return n;
}

export function createFormDefinitionControls({ document, initial, allocateId }) {
    const editor = createFormDefinitionEditor(initial, allocateId);
    let selectedId = editor.getState().fields[0]?.id ?? null;
    let optionId = null;
    let device = 'desktop';
    let disposed = false;
    const active = [];

    const make = (tag, text) => {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        return element;
    };
    const identified = (el, id) => {
        el.setAttribute('data-form-control', id);
        return el;
    };
    const option = (value, text) => {
        const el = make('option', text);
        el.value = value;
        return el;
    };
    const button = (id, text) => {
        const el = identified(make('button', text), id);
        el.type = 'button';
        active.push(el);
        return el;
    };
    const control = (id, tag, type) => {
        const el = identified(make(tag), id);
        if (type) el.type = type;
        active.push(el);
        return el;
    };
    const label = (text, input) => {
        const el = make('label', text);
        el.append(input);
        return el;
    };
    const group = (id, title, ...children) => {
        const el = identified(make('fieldset'), id);
        el.append(make('legend', title), ...children);
        return el;
    };
    const status = identified(make('p'), 'status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const notice = text => { status.textContent = text; };
    const root = identified(make('div'), 'root');
    root.append(make('p', 'フォーム編集（独立確認用）。保存・公開・送信は実行しません。'));

    // Shared definition values. Update only the committed field; do not rewrite
    // unrelated attributes based on a rendered control's representation.
    const metadata = [
        ['name', 'フォーム名'], ['submitLabel', '送信ボタン文言'], ['successMessage', '送信成功メッセージ']
    ].map(([key, caption]) => ({ key, input: control(key, 'textarea'), caption }));
    root.append(group('metadata', 'フォーム情報', ...metadata.map(m => label(m.caption, m.input))));
    const addKind = control('add-kind', 'select');
    addKind.replaceChildren(...FORM_FIELD_TYPES.map(type => option(type, labels[type])));
    addKind.value = FORM_FIELD_TYPES[0];
    const add = button('add-field', '項目を追加');
    const count = identified(make('p'), 'count');
    const fields = control('fields', 'select');
    const up = button('field-up', '上へ');
    const down = button('field-down', '下へ');
    const remove = button('remove-field', '項目を削除');
    root.append(group('fields-group', '入力項目',
        label('追加する種類', addKind), add, count, label('編集する項目', fields), up, down, remove));

    const fieldLabel = control('field-label', 'textarea');
    const required = control('required', 'input', 'checkbox');
    const fieldKind = identified(make('p'), 'field-kind');
    const placeholder = control('placeholder', 'textarea');
    const maxLength = control('max-length', 'input', 'text');
    maxLength.inputMode = 'numeric';
    const textGroup = group('text-settings', 'テキスト設定', label('プレースホルダー', placeholder),
        label('最大文字数（空欄で未指定）', maxLength));

    const min = control('min', 'input', 'text');
    const max = control('max', 'input', 'text');
    min.inputMode = max.inputMode = 'decimal';
    const applyRange = button('apply-range', '数値範囲を反映');
    const numberGroup = group('number-settings', '数値設定', label('最小値（任意）', min),
        label('最大値（任意）', max), applyRange,
        make('p', '数値範囲は反映ボタンで確定します。別の項目へ切り替える前に反映してください。'));

    const options = control('options', 'select');
    const optionLabel = control('option-label', 'textarea');
    const addOption = button('add-option', '選択肢を追加');
    const optionUp = button('option-up', '選択肢を上へ');
    const optionDown = button('option-down', '選択肢を下へ');
    const removeOption = button('remove-option', '選択肢を削除');
    const choiceGroup = group('choice-settings', '選択肢設定', addOption,
        label('編集する選択肢', options), label('選択肢ラベル', optionLabel),
        optionUp, optionDown, removeOption);

    const fieldSettings = group('field-settings', '選択中の項目', fieldKind,
        label('ラベル', fieldLabel), label('必須', required), textGroup, numberGroup, choiceGroup);
    root.append(fieldSettings);

    const modes = control('device', 'select');
    modes.replaceChildren(option('desktop', 'PC'), option('mobile', 'スマホ'));
    modes.value = device;
    const span = control('span', 'select');
    span.replaceChildren(option('2', '全幅'), option('1', '半幅'));
    const spanStatus = identified(make('p'), 'span-status');
    const override = button('override-span', '現在の幅をスマホ個別設定にする');
    const reset = button('reset-span', 'PC設定を継承');
    root.append(group('layout-settings', '端末別レイアウト',
        label('表示・編集端末', modes), label('選択中の項目の幅', span), spanStatus, override, reset));

    const previewTitle = identified(make('h3'), 'preview-title');
    const previewGrid = identified(make('div'), 'preview-grid');
    previewGrid.style.display = 'grid';
    previewGrid.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
    previewGrid.style.gap = '12px';
    previewGrid.style.width = '100%';
    previewGrid.style.boxSizing = 'border-box';
    const previewSubmit = identified(make('button'), 'preview-submit');
    previewSubmit.type = 'button';
    previewSubmit.disabled = true;
    previewSubmit.style.display = 'block';
    previewSubmit.style.width = '100%';
    previewSubmit.style.margin = '12px 0 0';
    const previewSuccess = identified(make('p'), 'preview-success');
    root.append(group('preview', '配置プレビュー（送信不可）', previewTitle, previewGrid,
        previewSubmit, previewSuccess), status);

    const currentField = () => editor.getState().fields.find(field => field.id === selectedId);
    const currentOption = () => currentField()?.options?.find(item => item.id === optionId);
    const choiceField = () => currentField() && choiceKinds.has(currentField().type);
    const replaceOptions = (select, items, value) => {
        select.replaceChildren(...items);
        select.value = value ?? '';
    };
    const displayLabel = (field, index) => (index + 1) + '. ' + (field.label || 'ラベル未設定') + '（' + labels[field.type] + '）';

    function renderPreview() {
        const draft = editor.getState();
        previewTitle.textContent = draft.name || 'フォーム名未設定';
        previewSubmit.textContent = draft.submitLabel || '送信文言未設定';
        previewSuccess.textContent = '成功時メッセージ：' + draft.successMessage;
        // Representative editing widths only, not the public breakpoint contract.
        previewGrid.style.maxWidth = device === 'mobile' ? '360px' : '100%';
        previewSubmit.style.maxWidth = previewGrid.style.maxWidth;
        const cells = editor.layout(device).map((position, index) => {
            const field = draft.fields[index];
            const caption = (field.label || 'ラベル未設定') + (field.required ? '（必須）' : '');
            const cell = make('div');
            cell.setAttribute('data-field-id', position.id);
            cell.style.gridColumn = position.column + ' / span ' + position.span;
            cell.style.gridRow = String(position.row);
            cell.style.minWidth = '0';
            const inertInput = (tag, type) => {
                const input = make(tag);
                if (type) input.type = type;
                input.disabled = true;
                return input;
            };
            if (field.type === 'radio' || field.type === 'checkbox') {
                const list = make('fieldset');
                list.append(make('legend', caption));
                for (const item of field.options) {
                    list.append(label(item.label || '選択肢ラベル未設定', inertInput('input', field.type)));
                }
                cell.append(list);
            } else {
                let input;
                if (field.type === 'select') {
                    input = inertInput('select');
                    input.replaceChildren(...field.options.map(item => option(item.id, item.label)));
                } else {
                    input = inertInput(field.type === 'textarea' ? 'textarea' : 'input',
                        field.type === 'textarea' ? undefined : field.type);
                    if (textKinds.has(field.type)) {
                        input.placeholder = field.placeholder ?? '';
                        if (field.maxLength !== undefined) input.setAttribute('maxlength', String(field.maxLength));
                    } else {
                        if (field.min !== undefined) input.setAttribute('min', String(field.min));
                        if (field.max !== undefined) input.setAttribute('max', String(field.max));
                    }
                }
                if (field.required) input.required = true;
                cell.append(label(caption, input));
            }
            return cell;
        });
        previewGrid.replaceChildren(...cells);
    }
    function renderLayout() {
        const field = currentField();
        span.disabled = !field;
        override.disabled = !field || device !== 'mobile' || editor.readSpan(device, field.id).source === 'mobile';
        reset.disabled = !field || device !== 'mobile' || editor.readSpan(device, field.id).source !== 'mobile';
        if (!field) { span.value = '2'; spanStatus.textContent = '入力項目を選択してください。'; return; }
        const info = editor.readSpan(device, field.id);
        span.value = String(info.span);
        spanStatus.textContent = device === 'mobile'
            ? (info.source === 'mobile' ? 'スマホ個別設定' : 'PC設定を継承')
            : (info.source === 'default' ? 'PC未指定（全幅）' : 'PC個別設定');
    }
    function renderOptions() {
        const list = currentField()?.options ?? [];
        if (!list.some(item => item.id === optionId)) optionId = list[0]?.id ?? null;
        replaceOptions(options, list.map((item, index) =>
            option(item.id, (index + 1) + '. ' + (item.label || 'ラベル未設定'))), optionId);
        const index = list.findIndex(item => item.id === optionId);
        options.disabled = optionLabel.disabled = removeOption.disabled = index < 0;
        optionLabel.value = list[index]?.label ?? '';
        optionUp.disabled = index <= 0;
        optionDown.disabled = index < 0 || index === list.length - 1;
        addOption.disabled = !choiceField();
    }
    function renderFieldList() {
        const list = editor.getState().fields;
        if (!list.some(field => field.id === selectedId)) selectedId = list[0]?.id ?? null;
        replaceOptions(fields, list.map((field, index) => option(field.id, displayLabel(field, index))), selectedId);
        const index = list.findIndex(field => field.id === selectedId);
        count.textContent = list.length + '/' + MAX_FORM_FIELDS + ' 項目';
        add.disabled = addKind.disabled = list.length >= MAX_FORM_FIELDS;
        fields.disabled = remove.disabled = index < 0;
        up.disabled = index <= 0;
        down.disabled = index < 0 || index === list.length - 1;
    }
    function renderField() {
        const field = currentField();
        fieldSettings.hidden = !field;
        fieldLabel.disabled = required.disabled = !field;
        fieldKind.textContent = field ? '種類：' + labels[field.type] : '';
        fieldLabel.value = field?.label ?? '';
        required.checked = field?.required ?? false;
        textGroup.hidden = !field || !textKinds.has(field.type);
        placeholder.disabled = maxLength.disabled = textGroup.hidden;
        placeholder.value = field?.placeholder ?? '';
        maxLength.value = field?.maxLength === undefined ? '' : String(field.maxLength);
        numberGroup.hidden = field?.type !== 'number';
        min.disabled = max.disabled = applyRange.disabled = numberGroup.hidden;
        min.value = field?.min === undefined ? '' : String(field.min);
        max.value = field?.max === undefined ? '' : String(field.max);
        choiceGroup.hidden = !choiceField();
        renderOptions();
        renderLayout();
    }
    const renderAll = () => { renderFieldList(); renderField(); renderPreview(); };
    function bind(el, type, handler) {
        el.addEventListener(type, () => {
            if (disposed || el.disabled) return;
            try { handler(); notice('編集内容を反映しました（未保存）。'); }
            catch {
                renderAll();
                for (const m of metadata) m.input.value = editor.getState()[m.key];
                modes.value = device;
                notice('設定が無効です。変更は反映されませんでした。');
            }
        });
    }
    for (const m of metadata) {
        m.input.value = editor.getState()[m.key];
        bind(m.input, 'change', () => { editor.updateForm({ [m.key]: m.input.value }); renderPreview(); });
    }
    bind(add, 'click', () => {
        const draft = editor.addField(addKind.value);
        selectedId = draft.fields.at(-1).id; optionId = null;
        renderAll(); fieldLabel.focus();
    });
    bind(fields, 'change', () => {
        if (!editor.getState().fields.some(field => field.id === fields.value)) throw new TypeError('unknown field');
        selectedId = fields.value; optionId = null; renderFieldList(); renderField();
    });
    bind(up, 'click', () => {
        editor.moveField(selectedId, editor.getState().fields.findIndex(field => field.id === selectedId) - 1);
        renderFieldList(); renderPreview();
    });
    bind(down, 'click', () => {
        editor.moveField(selectedId, editor.getState().fields.findIndex(field => field.id === selectedId) + 1);
        renderFieldList(); renderPreview();
    });
    bind(remove, 'click', () => {
        const before = editor.getState().fields;
        const index = before.findIndex(field => field.id === selectedId);
        const after = editor.removeField(selectedId).fields;
        selectedId = after[Math.min(index, after.length - 1)]?.id ?? null; optionId = null;
        renderAll(); (selectedId ? fields : addKind).focus();
    });
    bind(fieldLabel, 'change', () => {
        editor.updateField(selectedId, { label: fieldLabel.value }); renderFieldList(); renderPreview();
    });
    bind(required, 'change', () => { editor.updateField(selectedId, { required: required.checked }); renderPreview(); });
    bind(placeholder, 'change', () => {
        editor.updateField(selectedId, { placeholder: placeholder.value }); renderPreview();
    });
    bind(maxLength, 'change', () => {
        editor.updateField(selectedId, { maxLength: parseOptionalNumber(maxLength.value, true) }); renderPreview();
    });
    bind(applyRange, 'click', () => {
        editor.updateField(selectedId, { min: parseOptionalNumber(min.value), max: parseOptionalNumber(max.value) });
        renderPreview();
    });
    bind(addOption, 'click', () => {
        const draft = editor.addOption(selectedId, '');
        optionId = draft.fields.find(field => field.id === selectedId).options.at(-1).id;
        renderOptions(); renderPreview(); optionLabel.focus();
    });
    bind(options, 'change', () => {
        if (!currentField()?.options?.some(item => item.id === options.value)) throw new TypeError('unknown option');
        optionId = options.value; renderOptions();
    });
    bind(optionLabel, 'change', () => {
        editor.renameOption(selectedId, optionId, optionLabel.value); renderOptions(); renderPreview();
    });
    bind(optionUp, 'click', () => {
        editor.moveOption(selectedId, optionId, currentField().options.findIndex(item => item.id === optionId) - 1);
        renderOptions(); renderPreview();
    });
    bind(optionDown, 'click', () => {
        editor.moveOption(selectedId, optionId, currentField().options.findIndex(item => item.id === optionId) + 1);
        renderOptions(); renderPreview();
    });
    bind(removeOption, 'click', () => {
        if (!currentOption()) throw new TypeError('unknown option');
        const index = currentField().options.findIndex(item => item.id === optionId);
        editor.removeOption(selectedId, optionId);
        const list = currentField().options;
        optionId = list[Math.min(index, list.length - 1)]?.id ?? null;
        renderOptions(); renderPreview(); (optionId ? options : addOption).focus();
    });
    bind(modes, 'change', () => {
        if (!['desktop', 'mobile'].includes(modes.value)) throw new TypeError('device');
        device = modes.value;
        renderLayout(); renderPreview();
    });
    bind(span, 'change', () => {
        if (!['1', '2'].includes(span.value)) throw new TypeError('span');
        editor.setSpan(device, selectedId, Number(span.value)); renderLayout(); renderPreview();
    });
    bind(override, 'click', () => {
        const info = editor.readSpan('mobile', selectedId);
        editor.setSpan('mobile', selectedId, info.span); renderLayout(); renderPreview();
    });
    bind(reset, 'click', () => { editor.resetMobileSpan(selectedId); renderLayout(); renderPreview(); });
    // Avoid implicit submission if the independent controls are mounted in a host form.
    for (const input of [maxLength, min, max]) input.addEventListener('keydown', event => {
        if (event.key === 'Enter') event.preventDefault();
    });
    renderAll();
    return Object.freeze({
        root,
        getDraft: () => editor.getState(),
        dispose() {
            disposed = true;
            for (const el of active) el.disabled = true;
            notice('編集UIを終了しました。');
        }
    });
}
