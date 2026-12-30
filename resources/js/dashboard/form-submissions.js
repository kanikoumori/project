// PG③ standalone management UI. Transport is injected; no HTTP or deletion here.
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const positive = value => Number.isSafeInteger(value) && value > 0;
const nonempty = value => typeof value === 'string' && value.trim() !== '';
const types = new Set(['text', 'email', 'textarea', 'radio', 'checkbox', 'select', 'tel', 'number']);
const choices = new Set(['radio', 'checkbox', 'select']);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
function invalid(message) { throw new Error(message); }

function basicRow(row, siteId) {
    if (!isRecord(row) || !positive(siteId) || !positive(row.id) || row.site_id !== siteId ||
        !(row.page_id === null || positive(row.page_id)) || !nonempty(row.page_title) ||
        !nonempty(row.form_key) || !nonempty(row.form_name) || !nonempty(row.submitted_at) ||
        !Number.isFinite(Date.parse(row.submitted_at))) {
        invalid('回答の基本情報が不正です。');
    }
    return {
        id: row.id, site_id: row.site_id, page_id: row.page_id, page_title: row.page_title,
        form_key: row.form_key, form_name: row.form_name, submitted_at: row.submitted_at,
    };
}

// Provisional F-02 contract. List data must never contain answer bodies.
export function validateSubmissionList(raw, query) {
    if (!isRecord(query) || !positive(query.siteId) || !positive(query.page) ||
        !positive(query.perPage) || query.perPage > 100 ||
        !(query.pageId === null || positive(query.pageId)) ||
        !(query.formKey === null || nonempty(query.formKey))) {
        invalid('一覧の取得条件が不正です。');
    }
    if (!isRecord(raw) || !Array.isArray(raw.data) || raw.current_page !== query.page ||
        raw.per_page !== query.perPage || !Number.isSafeInteger(raw.total) || raw.total < 0 ||
        !positive(raw.last_page) || raw.last_page !== Math.max(1, Math.ceil(raw.total / raw.per_page)) ||
        raw.current_page > raw.last_page ||
        raw.data.length !== Math.min(raw.per_page, raw.total - (raw.current_page - 1) * raw.per_page)) {
        invalid('回答一覧のページ情報が不正です。');
    }
    const ids = new Set();
    const data = raw.data.map(item => {
        if (!isRecord(item) || has(item, 'answers') || has(item, 'form_schema')) {
            invalid('回答一覧に含めてはいけない情報があります。');
        }
        const row = basicRow(item, query.siteId);
        if (ids.has(row.id) || (query.pageId !== null && row.page_id !== query.pageId) ||
            (query.formKey !== null && row.form_key !== query.formKey)) {
            invalid('回答一覧のIDまたは絞り込み条件が不正です。');
        }
        ids.add(row.id);
        return row;
    });
    for (let index = 1; index < data.length; index++) {
        const before = data[index - 1], after = data[index];
        const difference = Date.parse(before.submitted_at) - Date.parse(after.submitted_at);
        if (difference < 0 || (difference === 0 && before.id <= after.id)) {
            invalid('回答一覧の並び順が不正です。');
        }
    }
    return { data, current_page: raw.current_page, per_page: raw.per_page, total: raw.total, last_page: raw.last_page };
}

// Provisional F-03 snapshot shape: form_schema.fields in the original order.
// Never reinterpret historical answers using the current editor definition.
export function validateSubmissionDetail(raw, expected) {
    if (!isRecord(expected)) invalid('詳細の対象が不正です。');
    const row = basicRow(raw, expected.site_id);
    if (Object.keys(row).some(key => row[key] !== expected[key])) {
        invalid('一覧と回答詳細の対象が一致しません。');
    }
    if (!isRecord(raw.form_schema) || !Array.isArray(raw.form_schema.fields) ||
        raw.form_schema.fields.length > 30 || !isRecord(raw.answers)) {
        invalid('回答時のフォーム定義が不正です。');
    }
    const ids = new Set();
    const fields = raw.form_schema.fields.map(field => {
        if (!isRecord(field) || !nonempty(field.id) || ids.has(field.id) ||
            !nonempty(field.label) || !types.has(field.type) || typeof field.required !== 'boolean') {
            invalid('回答時の入力項目が不正です。');
        }
        ids.add(field.id);
        const options = new Map();
        if (choices.has(field.type)) {
            if (!Array.isArray(field.options) || field.options.length === 0) invalid('回答時の選択肢が不正です。');
            for (const option of field.options) {
                if (!isRecord(option) || !nonempty(option.id) || !nonempty(option.label) || options.has(option.id)) {
                    invalid('回答時の選択肢が不正です。');
                }
                options.set(option.id, option.label);
            }
        }
        const value = has(raw.answers, field.id) ? raw.answers[field.id] : null;
        const empty = value === null ||
            (!choices.has(field.type) && field.type !== 'number' && typeof value === 'string' && value.trim() === '') ||
            (field.type === 'checkbox' && Array.isArray(value) && value.length === 0);
        if (empty) {
            if (field.required) invalid('必須項目の回答が欠落しています。');
            return { label: field.label, text: '未回答' };
        }
        let text;
        if (field.type === 'checkbox') {
            if (!Array.isArray(value) || new Set(value).size !== value.length ||
                value.some(id => typeof id !== 'string' || !options.has(id))) invalid('選択回答が不正です。');
            // Display the labels in the saved option definition's order.
            text = [...options].filter(([id]) => value.includes(id)).map(([, label]) => label).join('、');
        } else if (choices.has(field.type)) {
            if (typeof value !== 'string' || !options.has(value)) invalid('選択回答が不正です。');
            text = options.get(value);
        } else if (field.type === 'number') {
            if (typeof value !== 'number' || !Number.isFinite(value)) invalid('数値回答が不正です。');
            text = String(value); // 0 is valid.
        } else {
            if (typeof value !== 'string') invalid('文字列回答が不正です。');
            text = value; // Preserve leading zeroes, whitespace, and line breaks.
        }
        return { label: field.label, text };
    });
    if (Object.keys(raw.answers).some(key => !ids.has(key))) invalid('定義にない回答項目があります。');
    return { ...row, fields };
}

export function selectedSubmissionIds(rows, selected, siteId) {
    if (!Array.isArray(rows) || !(selected instanceof Set) || !positive(siteId) ||
        rows.some(row => !positive(row.id) || row.site_id !== siteId) ||
        new Set(rows.map(row => row.id)).size !== rows.length) invalid('削除対象の一覧が不正です。');
    const rowsById = new Set(rows.map(row => row.id));
    if ([...selected].some(id => !rowsById.has(id))) invalid('表示中のページ以外が選択されています。');
    return rows.filter(row => selected.has(row.id)).map(row => row.id);
}

const dateFormat = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function displayDate(date) { return dateFormat.format(new Date(date)); }
function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}
function button(text, className, action) {
    const node = element('button', text, className);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
}
function makeSelect(label, items) {
    const group = element('label', undefined, 'pg03-forms-filter');
    group.append(element('span', label));
    const select = element('select');
    const all = element('option', 'すべて');
    all.value = '';
    select.append(all);
    for (const item of items) {
        const option = element('option', item.label);
        option.value = String(item.value);
        select.append(option);
    }
    group.append(select);
    return { group, select };
}

/**
 * UI-only; loadList/loadDetail must be provided by the caller.
 * In this stage only the standalone sample harness provides them.
 * No delete adapter is accepted; every delete confirmation stays disabled.
 */
export function mountFormSubmissions(root, {
    siteId, siteName, pageOptions = [], formOptions = [], perPage = 20,
    loadList, loadDetail, sample = false,
}) {
    root.replaceChildren();
    root.classList.add('pg03-form-submissions');
    const heading = element('h2', 'フォーム回答管理');
    const site = element('p', '対象サイト：' + siteName, 'pg03-forms-site');
    const explanation = element('p', sample
        ? 'サンプル回答のみを表示します。削除は実行されません。'
        : 'API接続準備中です。削除は実行されません。', 'pg03-forms-notice');
    root.append(heading, site, explanation);
    const feedback = element('p', '', 'pg03-forms-feedback');
    feedback.setAttribute('role', 'status');
    const count = element('strong', '— 件');
    const summary = element('div', undefined, 'pg03-forms-summary');
    summary.append(element('span', '該当する回答'), count);
    const pageFilter = makeSelect('送信元ページ', pageOptions);
    const formFilter = makeSelect('フォーム', formOptions);
    const filters = element('div', undefined, 'pg03-forms-filters');
    const reset = button('条件をクリア', '', () => {
        pageFilter.select.value = '';
        formFilter.select.value = '';
        refresh(1);
    });
    const reload = button('一覧を再取得', '', () => refresh(1));
    filters.append(pageFilter.group, formFilter.group, reset, reload);
    root.append(summary, filters, feedback);

    const selection = new Set();
    let rows = [];
    let result = null;
    let requestSequence = 0, detailSequence = 0;
    let loading = false;
    const checkboxes = new Map();
    const toolbar = element('div', undefined, 'pg03-forms-toolbar');
    const selectedCount = element('span', '0件選択中');
    selectedCount.setAttribute('aria-live', 'polite');
    const bulk = button('選択した回答を削除', 'pg03-forms-danger', () => {
        try {
            const ids = selectedSubmissionIds(rows, selection, siteId);
            if (ids.length) openDelete(rows.filter(row => ids.includes(row.id)));
        } catch {
            feedback.textContent = '削除対象を確認できません。';
        }
    });
    toolbar.append(selectedCount, bulk);
    const wrapper = element('div', undefined, 'pg03-forms-table-wrap');
    const table = element('table');
    table.setAttribute('aria-label', 'フォーム回答一覧');
    const th = element('thead');
    const header = element('tr');
    const first = element('th');
    const all = element('input');
    all.type = 'checkbox';
    all.setAttribute('aria-label', '現在の一覧の回答を全選択');
    first.append(all);
    header.append(first);
    ['受信日時（JST）','フォーム名','送信元ページ','操作'].forEach(label => {
        const cell = element('th', label);
        cell.scope = 'col';
        header.append(cell);
    });
    th.append(header);
    const body = element('tbody');
    table.append(th, body);
    wrapper.append(table);

    const pager = element('div', undefined, 'pg03-forms-pager');
    const previous = button('前へ', '', () => { if (result?.current_page > 1) refresh(result.current_page - 1); });
    const next = button('次へ', '', () => { if (result && result.current_page < result.last_page) refresh(result.current_page + 1); });
    const pageLabel = element('span', '—');
    pager.append(previous, pageLabel, next);

    const dialog = element('dialog', undefined, 'pg03-forms-dialog');
    dialog.setAttribute('aria-labelledby', 'pg03-forms-dialog-title');
    const dialogTitle = element('h3');
    dialogTitle.id = 'pg03-forms-dialog-title';
    const dialogBody = element('div', undefined, 'pg03-forms-dialog-body');
    const dialogActions = element('div', undefined, 'pg03-forms-actions');
    dialog.append(dialogTitle, dialogBody, dialogActions);
    dialog.addEventListener('close', () => {
        // A prior request must never repopulate a closed or switched dialog.
        if (!dialog.open) {
            detailSequence++;
            dialogBody.replaceChildren();
            dialogActions.replaceChildren();
        }
    });
    root.append(toolbar, wrapper, pager, dialog);

    function closeDialog() {
        detailSequence++;
        if (dialog.open) dialog.close();
        dialogBody.replaceChildren();
        dialogActions.replaceChildren();
    }
    function setDialog(title) {
        dialogTitle.textContent = title;
        dialogBody.replaceChildren();
        dialogActions.replaceChildren(button('閉じる', '', closeDialog));
        if (!dialog.open) dialog.showModal();
    }
    function openDelete(targets) {
        detailSequence++;
        if (loading || !result || !targets.length ||
            targets.some(target => !rows.some(row => row.id === target.id && row.site_id === siteId))) return;
        setDialog(targets.length === 1 ? '回答削除の確認' : '一括削除の確認');
        dialogBody.append(element('p', '削除対象：' + targets.length + '件'));
        const list = element('ul', undefined, 'pg03-forms-delete-list');
        targets.forEach(row => list.append(element('li', row.form_name + ' / ' + row.page_title + ' / ' + displayDate(row.submitted_at))));
        dialogBody.append(list, element('p', 'API未接続のため、回答の削除は実行できません。', 'pg03-forms-notice'));
        const disabled = element('button', '削除不可（API未接続）', 'pg03-forms-danger');
        disabled.type = 'button';
        disabled.disabled = true;
        dialogActions.append(disabled);
    }

    async function openDetail(row) {
        if (loading || !result || !rows.some(item => item.id === row.id)) return;
        const token = ++detailSequence;
        setDialog('回答詳細');
        dialogBody.append(element('p', '回答を読み込んでいます…'));
        try {
            const raw = await loadDetail(row.id);
            if (!dialog.open || token !== detailSequence) return;
            const detail = validateSubmissionDetail(raw, row);
            dialogBody.replaceChildren();
            const meta = element('div', undefined, 'pg03-forms-detail-meta');
            meta.append(
                element('strong', detail.form_name),
                element('span', detail.page_title + (detail.page_id === null ? '（削除済みページ）' : '')),
                element('span', displayDate(detail.submitted_at) + ' JST'),
            );
            const dl = element('dl', undefined, 'pg03-forms-detail-fields');
            detail.fields.forEach(field => {
                dl.append(element('dt', field.label), element('dd', field.text));
            });
            dialogBody.append(meta, dl);
            dialogActions.append(button('この回答を削除', 'pg03-forms-danger', () => openDelete([row])));
        } catch {
            if (dialog.open && token === detailSequence) {
                dialogBody.replaceChildren(element('p', '回答詳細を安全に確認できませんでした。', 'pg03-forms-error'));
                dialogActions.append(button('再試行', '', () => openDetail(row)));
            }
        }
    }

    function updateSelection() {
        selectedCount.textContent = selection.size + '件選択中';
        bulk.disabled = loading || !result || selection.size === 0;
        all.disabled = loading || rows.length === 0;
        all.checked = rows.length > 0 && selection.size === rows.length;
        all.indeterminate = selection.size > 0 && selection.size < rows.length;
        checkboxes.forEach((control, id) => { control.checked = selection.has(id); });
    }
    function updatePager() {
        pageLabel.textContent = result ? result.current_page + ' / ' + result.last_page + ' ページ' : '—';
        previous.disabled = loading || !result || result.current_page <= 1;
        next.disabled = loading || !result || result.current_page >= result.last_page;
    }
    all.addEventListener('change', () => {
        selection.clear();
        if (all.checked) rows.forEach(row => selection.add(row.id));
        updateSelection();
    });
    function emptyRow(message) {
        const row = element('tr');
        const cell = element('td', message, 'pg03-forms-empty');
        cell.colSpan = 5;
        row.append(cell);
        body.replaceChildren(row);
    }
    function renderRows() {
        body.replaceChildren();
        checkboxes.clear();
        if (!rows.length) emptyRow('該当する回答はありません。');
        for (const row of rows) {
            const tr = element('tr');
            const checkCell = element('td');
            const check = element('input');
            check.type = 'checkbox';
            check.setAttribute('aria-label', '回答 ' + row.id + ' を選択');
            check.addEventListener('change', () => {
                if (check.checked) selection.add(row.id); else selection.delete(row.id);
                updateSelection();
            });
            checkboxes.set(row.id, check);
            checkCell.append(check);
            const date = element('td', displayDate(row.submitted_at));
            const form = element('td', row.form_name);
            const origin = element('td', row.page_title);
            if (row.page_id === null) origin.append(element('span', '削除済み', 'pg03-forms-deleted'));
            const controls = element('td');
            const actions = element('div', undefined, 'pg03-forms-actions');
            actions.append(
                button('詳細', 'pg03-forms-primary', () => openDetail(row)),
                button('削除', 'pg03-forms-danger', () => openDelete([row])),
            );
            controls.append(actions);
            tr.append(checkCell, date, form, origin, controls);
            body.append(tr);
        }
    }
    async function refresh(page) {
        const sequence = ++requestSequence;
        closeDialog();
        selection.clear();
        rows = [];
        result = null;
        loading = true;
        checkboxes.clear();
        count.textContent = '— 件';
        feedback.textContent = '回答一覧を読み込んでいます…';
        feedback.classList.remove('pg03-forms-error');
        emptyRow('読み込み中…');
        updateSelection();
        updatePager();
        const query = {
            siteId, page, perPage,
            pageId: pageFilter.select.value === '' ? null : Number(pageFilter.select.value),
            formKey: formFilter.select.value === '' ? null : formFilter.select.value,
        };
        try {
            const raw = await loadList(query);
            if (sequence !== requestSequence) return;
            result = validateSubmissionList(raw, query);
            rows = result.data;
            count.textContent = result.total + '件';
            feedback.textContent = sample ? '検証用表示：1ページ最大' + perPage + '件' : '';
            renderRows();
        } catch {
            if (sequence !== requestSequence) return;
            result = null;
            rows = [];
            feedback.textContent = '回答一覧を確認できません。一覧を再取得してください。';
            feedback.classList.add('pg03-forms-error');
            emptyRow('表示できる回答がありません。');
        } finally {
            if (sequence === requestSequence) {
                loading = false;
                updateSelection();
                updatePager();
            }
        }
    }
    pageFilter.select.addEventListener('change', () => refresh(1));
    formFilter.select.addEventListener('change', () => refresh(1));
    refresh(1);
}
