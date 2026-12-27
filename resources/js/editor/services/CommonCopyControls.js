import { normalizeCommonCopyContext, prepareCommonCopySelection } from './CommonCopyValidator.js';

// 独立したコピー確認UI。保存・通信・DOMの複製は行わない。
// ホストは実結合時に保存と最新情報の取得を行い、確認を再評価する。
const roleNames = { header: 'ヘッダー', footer: 'フッター' };
const roleKeys = Object.keys(roleNames);
const errors = {
    INVALID_CONTEXT: 'ページのコピー情報を確認できません。最新情報を取得してください。',
    INVALID_SELECTION: '選択内容を確認してください。',
    SOURCE_NOT_FOUND: 'コピー元ページを選択してください。',
    NO_ROLES: 'コピーする共通要素を選択してください。',
    SOURCE_ROLE_MISSING: 'コピー元に選択した共通要素がありません。',
    NO_TARGETS: 'コピー先ページを選択してください。',
    INVALID_TARGET: 'コピー先ページを確認してください。',
    OVERWRITE_CONFIRMATION_REQUIRED: '既存の共通要素を上書きする場合は確認が必要です。',
};
const pageName = page => `${page.title}（ID: ${page.id}）`;
const roleText = roles => roles.map(role => roleNames[role]).join('・');

export function createCommonCopyControls({ document, context, initialSourcePageId = null }) {
    const make = (tag, text) => {
        const el = document.createElement(tag);
        if (text !== undefined) el.textContent = text;
        return el;
    };
    const button = text => {
        const el = make('button', text);
        el.type = 'button';
        return el;
    };
    const labeled = (text, input) => {
        const label = make('label', text);
        label.append(input);
        return label;
    };
    const checkbox = () => {
        const el = make('input');
        el.type = 'checkbox';
        return el;
    };
    const option = (value, name) => {
        const el = make('option', name);
        el.value = String(value);
        return el;
    };
    const root = make('fieldset');
    root.append(make('legend', '共通要素コピー'));
    const source = make('select');
    const sourceLabel = labeled('コピー元ページ', source);
    const roleGroup = make('fieldset');
    roleGroup.append(make('legend', 'コピーする共通要素'));
    const roleInputs = new Map(roleKeys.map(role => {
        const input = checkbox();
        roleGroup.append(labeled(roleNames[role], input));
        return [role, input];
    }));
    const targets = make('fieldset');
    const warning = make('p');
    warning.setAttribute('role', 'status');
    warning.setAttribute('aria-live', 'polite');
    const consent = checkbox();
    const consentLabel = labeled('表示された既存の共通要素を上書きすることに同意します', consent);
    const prepare = button('コピー内容を確認');
    const cancel = button('選択を取り消す');
    const status = make('p');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    root.append(sourceLabel, roleGroup, targets, warning, consentLabel, prepare, cancel, status);

    let data = null;
    let sourceId = null;
    let selectedRoles = new Set();
    let selectedTargets = new Set();
    let targetInputs = new Map();
    let overwrite = false;
    let prepared = null;
    let disposed = false;

    const currentSource = () => data?.pages.find(page => page.id === sourceId);
    const evaluate = (allowOverwrite = overwrite) => {
        if (!data) return { ok: false, error: 'INVALID_CONTEXT', conflicts: [], candidate: null };
        return prepareCommonCopySelection(data, {
            sourcePageId: sourceId, roles: roleKeys.filter(role => selectedRoles.has(role)),
            targetPageIds: data.pages.filter(page => selectedTargets.has(page.id)).map(page => page.id),
            overwrite: allowOverwrite,
        });
    };

    function render() {
        if (disposed) return;
        const sourcePage = currentSource();
        source.disabled = !data || data.pages.length === 0;
        source.value = sourcePage ? String(sourcePage.id) : '';
        for (const [role, input] of roleInputs) {
            input.disabled = !sourcePage?.roles.includes(role);
            input.checked = selectedRoles.has(role);
        }
        for (const [id, input] of targetInputs) {
            input.disabled = !sourcePage || selectedRoles.size === 0;
            input.checked = selectedTargets.has(id);
        }
        const result = evaluate();
        warning.hidden = result.conflicts.length === 0;
        warning.textContent = result.conflicts.map(conflict => {
            const page = data.pages.find(item => item.id === conflict.pageId);
            return `${pageName(page)}：${roleText(conflict.roles)}を上書きします。`;
        }).join('\n');
        consentLabel.hidden = warning.hidden;
        consent.disabled = warning.hidden;
        consent.checked = overwrite && !warning.hidden;
        prepare.disabled = !result.ok || prepared !== null;
        cancel.disabled = !data;
        status.textContent = prepared
            ? `${prepared.targets.length}ページへの${roleText(prepared.roles)}のコピー内容を確認しました。実際のコピー・保存は行っていません。`
            : data && !sourcePage ? errors.SOURCE_NOT_FOUND
                : result.ok ? 'コピー内容を確認できます。' : errors[result.error] || errors.INVALID_SELECTION;
    }

    function invalidate() {
        overwrite = false;
        prepared = null;
    }

    function rebuildTargets() {
        for (const input of targetInputs.values()) input.disabled = true;
        targetInputs = new Map();
        targets.replaceChildren(make('legend', 'コピー先ページ'));
        for (const page of data?.pages ?? []) {
            if (!currentSource() || page.id === sourceId) continue;
            const input = checkbox();
            targetInputs.set(page.id, input);
            const present = page.roles.length ? roleText(page.roles) : '共通要素なし';
            const label = labeled(`${pageName(page)} — 既存：${present}`, input);
            targets.append(label);
            input.addEventListener('change', () => {
                if (disposed || targetInputs.get(page.id) !== input
                    || input.disabled || !currentSource() || selectedRoles.size === 0) return;
                if (input.checked) selectedTargets.add(page.id);
                else selectedTargets.delete(page.id);
                invalidate();
                render();
            });
        }
    }

    function resetSelection() {
        selectedRoles = new Set();
        selectedTargets = new Set();
        invalidate();
        rebuildTargets();
        render();
    }

    function updateContext(nextContext, preferredSourceId = sourceId) {
        if (disposed) return false;
        data = normalizeCommonCopyContext(nextContext);
        source.replaceChildren(option('', 'ページを選択'));
        for (const page of data?.pages ?? []) source.append(option(page.id, pageName(page)));
        sourceId = data?.pages.some(page => page.id === preferredSourceId) ? preferredSourceId : null;
        resetSelection();
        return data !== null;
    }

    source.addEventListener('change', () => {
        if (disposed || source.disabled) return;
        sourceId = data.pages.find(page => String(page.id) === source.value)?.id ?? null;
        resetSelection();
    });
    for (const [role, input] of roleInputs) {
        input.addEventListener('change', () => {
            if (disposed || input.disabled || !currentSource()?.roles.includes(role)) return;
            if (input.checked) selectedRoles.add(role);
            else selectedRoles.delete(role);
            if (!selectedRoles.size) selectedTargets.clear();
            invalidate();
            render();
        });
    }
    consent.addEventListener('change', () => {
        if (disposed || consent.disabled || !evaluate(false).conflicts.length) return;
        overwrite = consent.checked;
        prepared = null;
        render();
    });
    prepare.addEventListener('click', () => {
        if (disposed || prepared !== null || prepare.disabled) return;
        const result = evaluate();
        if (!result.ok) return;
        prepared = result.candidate;
        render();
    });
    cancel.addEventListener('click', () => {
        if (disposed || cancel.disabled) return;
        resetSelection();
        status.textContent = '選択を取り消しました。コピー・保存は行っていません。';
        if (!source.disabled) source.focus();
    });

    updateContext(context, initialSourcePageId);

    return {
        root,
        updateContext,
        // 確認済みの候補のみ返す。APIへの送信許可や保存済みの保証ではない。
        getCandidate() {
            if (disposed || !prepared) return null;
            return {
                ...prepared, roles: [...prepared.roles],
                targets: prepared.targets.map(target => ({ ...target })),
            };
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            prepared = null;
            source.disabled = true;
            for (const input of roleInputs.values()) input.disabled = true;
            for (const input of targetInputs.values()) input.disabled = true;
            consent.disabled = true;
            prepare.disabled = true;
            cancel.disabled = true;
        },
    };
}
