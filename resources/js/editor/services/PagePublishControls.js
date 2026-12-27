import { normalizePagePublishContext, preparePagePublishSelection, classifyPagePublishResponse,
    confirmPagePublishWarnings } from './PagePublishValidator.js';

// 独立UI。takeCandidate/applyMockResponseは検証用であり、公開・保存は実行しない。
// 実結合では保存後の再取得・確認、認可、通信中の離脱防止、結果再取得を別途実装する。
function publicationLabel(page) {
    switch (page.publicationStatus) {
        case 'never_published': return '未公開';
        case 'unpublished': return '公開停止中';
        case 'published':
            if (page.hasUnpublishedChanges === null) return '公開中・変更状態不明';
            return page.hasUnpublishedChanges ? '公開中・変更あり' : '公開中';
        default: return '公開状態不明';
    }
}
const noAction = '実際の公開・保存は行っていません。';
const formatPage = page => `${page.title}（ID: ${page.id}）`;
const cloneCandidate = candidate => ({
    siteId: candidate.siteId,
    request: { pages: candidate.request.pages.map(page => ({ ...page })),
        allow_broken_links: candidate.request.allow_broken_links },
});

export function createPagePublishControls({ document, context }) {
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
    const checkbox = () => {
        const el = make('input');
        el.type = 'checkbox';
        return el;
    };
    const label = (text, input) => {
        const el = make('label', text);
        el.append(input);
        return el;
    };
    const root = make('fieldset');
    root.append(make('legend', 'ページ公開'));
    const explanation = make('p', '公開対象は保存済みの編集内容です。別タブの未保存内容は公開できません。現在ページの最新保存・再取得が必要です。');
    const targets = make('fieldset');
    const all = checkbox();
    const allLabel = label('すべて選択', all);
    const list = make('div');
    targets.append(make('legend', '公開するページ'), allLabel, list);
    const count = make('p');
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');
    const warning = make('p');
    warning.setAttribute('role', 'status');
    warning.setAttribute('aria-live', 'polite');
    const consent = checkbox();
    const consentLabel = label('未公開リンクの警告を確認し、続行することに同意します', consent);
    const prepare = button('公開内容を確認');
    const cancel = button('選択を取り消す');
    const status = make('p');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    root.append(explanation, targets, count, warning, consentLabel, prepare, cancel, status);

    let data = null;
    let inputs = new Map();
    let selected = new Set();
    let pending = null;
    let review = null;
    let accepted = false;
    let needsRefresh = false;
    let notice = '';
    let disposed = false;

    const locked = () => pending?.taken === true;
    const selectedIds = () => [...selected];

    function render() {
        if (disposed) return;
        const busy = locked();
        all.disabled = !data || busy;
        all.checked = !!data && selected.size === data.pages.length;
        all.indeterminate = !!data && selected.size > 0 && selected.size < data.pages.length;
        for (const [id, input] of inputs) {
            input.checked = selected.has(id);
            input.disabled = busy;
        }
        count.textContent = `${selected.size}/${data?.pages.length ?? 0}ページ選択中`;
        warning.hidden = !review;
        warning.textContent = review ? review.response.body.warnings.map(item =>
            `未公開リンク：${item.target_page_title}（ID: ${item.target_page_id}、ブロックID: ${item.block_id}）`).join('\n') : '';
        consentLabel.hidden = !review;
        consent.disabled = !review || busy;
        consent.checked = !!review && accepted;
        prepare.textContent = review ? '警告を確認して続行候補を作成' : '公開内容を確認';
        prepare.disabled = !data || selected.size === 0 || !!pending || needsRefresh || (!!review && !accepted);
        cancel.disabled = !data || busy;
        status.textContent = notice || (!data ? 'ページ情報を確認できません。最新情報を取得してください。'
            : needsRefresh ? '続けるには最新のページ情報を取得してください。'
                : selected.size ? '公開するページを確認してください。' : '公開するページを選択してください。');
    }

    function clearConfirmation() {
        pending = null;
        review = null;
        accepted = false;
        if (!needsRefresh) notice = '';
    }

    function rebuild() {
        for (const input of inputs.values()) input.disabled = true;
        inputs = new Map();
        list.replaceChildren();
        for (const page of data?.pages ?? []) {
            const input = checkbox();
            inputs.set(page.id, input);
            const current = page.id === data.currentPageId ? ' / 編集中' : '';
            list.append(label(`${formatPage(page)} — ${publicationLabel(page)}${current}`, input));
            input.addEventListener('change', () => {
                if (disposed || locked() || inputs.get(page.id) !== input || input.disabled) return;
                if (input.checked) selected.add(page.id);
                else selected.delete(page.id);
                clearConfirmation();
                render();
            });
        }
    }

    function updateContext(nextContext) {
        if (disposed) return false;
        data = normalizePagePublishContext(nextContext);
        selected = new Set(data ? [data.currentPageId] : []);
        needsRefresh = false;
        clearConfirmation();
        rebuild();
        render();
        return data !== null;
    }

    all.addEventListener('change', () => {
        if (disposed || all.disabled || locked()) return;
        selected = new Set(all.checked ? data.pages.map(page => page.id) : []);
        clearConfirmation();
        render();
    });
    consent.addEventListener('change', () => {
        if (disposed || consent.disabled || !review || locked()) return;
        accepted = consent.checked;
        render();
    });
    prepare.addEventListener('click', () => {
        if (disposed || prepare.disabled || pending || needsRefresh) return;
        const result = review
            ? confirmPagePublishWarnings(data, selectedIds(), review.previous, review.response, accepted)
            : preparePagePublishSelection(data, selectedIds());
        if (!result.ok) {
            clearConfirmation();
            needsRefresh = true;
            notice = '候補を確認できません。最新情報を取得してください。' + noAction;
            render();
            return;
        }
        const retry = result.candidate.request.allow_broken_links;
        clearConfirmation();
        pending = { token: Object.freeze({}), candidate: result.candidate, taken: false };
        notice = `${result.candidate.request.pages.length}ページの${retry ? '警告確認後の' : ''}公開候補を確認しました。${noAction}`;
        render();
    });
    cancel.addEventListener('click', () => {
        if (disposed || cancel.disabled || locked()) return;
        selected = new Set(data ? [data.currentPageId] : []);
        clearConfirmation();
        if (!needsRefresh) notice = '選択を取り消しました。' + noAction;
        render();
        const current = inputs.get(data?.currentPageId);
        if (current && !current.disabled) current.focus();
    });

    updateContext(context);

    return {
        root,
        updateContext,
        // 模擬ホストへ一度だけ候補を渡す。トークンはインスタンス内の参照で照合。
        takeCandidate() {
            if (disposed || !pending || pending.taken || needsRefresh) return null;
            pending.taken = true;
            notice = '模擬応答の確認待ちです。' + noAction;
            render();
            return { token: pending.token, candidate: cloneCandidate(pending.candidate) };
        },
        applyMockResponse(token, response) {
            if (disposed || !pending?.taken || token !== pending.token) return false;
            const previous = pending.candidate;
            const result = classifyPagePublishResponse(previous, response);
            clearConfirmation();
            if (result.outcome === 'confirmation_required') {
                // 検証済みの警告だけを独立コピーして保持する。
                review = { previous, response: { status: 409, body: {
                    success: false, code: 'PUBLISH_CONFIRMATION_REQUIRED', warnings: result.warnings,
                } } };
                notice = '未公開リンクの警告を確認してください。' + noAction;
            } else {
                // 成功らしい応答も失敗も最新情報を再取得するまで再実行しない。
                needsRefresh = true;
                if (result.outcome === 'published') {
                    notice = `模擬公開応答：${result.pages.length}ページの成功応答を確認しました。${noAction} 最新情報の取得が必要です。`;
                } else {
                    const reason = result.error === 'CONFLICT' ? '競合が発生しました。'
                        : result.error === 'PUBLISH_FAILED' ? '模擬公開処理に失敗しました。'
                            : '公開結果を確認できません。';
                    notice = reason + '表示中の公開状態は変更せず、最新情報を取得してください。' + noAction;
                }
            }
            render();
            return true;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            clearConfirmation();
            all.disabled = true;
            for (const input of inputs.values()) input.disabled = true;
            consent.disabled = true;
            prepare.disabled = true;
            cancel.disabled = true;
        },
    };
}
