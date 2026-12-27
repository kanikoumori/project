import { validateButtonLink } from './ButtonLinkValidator.js';

const types = [
    ['none', 'リンクなし'],
    ['external', '外部リンク'],
    ['internal', 'サイト内ページ'],
];

const errors = {
    INVALID_EXTERNAL_URL: 'HTTPまたはHTTPSの絶対URLを入力してください。',
    INVALID_PAGE_ID: 'リンク先ページを選択してください。',
    PAGE_LIST_UNAVAILABLE: 'ページ一覧を取得できていません。',
    INVALID_PAGE_LIST: 'ページ一覧を確認できません。',
    FOREIGN_SITE_PAGE: '同一サイトのページ一覧を確認できません。',
    PAGE_NOT_FOUND: 'リンク先ページが一覧にありません。',
};

const warnings = {
    UNPUBLISHED_TARGET: 'リンク先は未公開です。設定することはできます。',
    PUBLICATION_STATUS_UNKNOWN: 'リンク先の公開状態を確認できません。',
};

function toId(value) {
    if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
}

// Only display pages from a list accepted by the same validator used on apply.
// IDs and titles are never used as HTML, URLs or navigation targets.
function availablePages(context) {
    if (!Array.isArray(context?.pages) || context.pages.length === 0) return [];
    const id = toId(context.pages[0]?.id);
    if (!validateButtonLink({ type: 'internal', page_id: id }, context).ok) return [];
    return context.pages.map(page => ({
        id: toId(page.id),
        title: typeof page.title === 'string' ? page.title : '',
    }));
}

/**
 * Standalone link controls. Mount explicitly; no editor state, API or
 * persistence is accessed. onApply receives a validated candidate and warning
 * synchronously; the eventual host is responsible for saving and history.
 */
export function createButtonLinkControls({
    document, initialLink = { type: 'none' }, context = null, onApply,
}) {
    if (typeof onApply !== 'function') throw new TypeError('onApply is required');
    // A missing/deleted target and an invalid existing URL can be corrected.
    // An unknown shape must not silently turn into a different link.
    const kind = initialLink?.type;
    const expected = kind === 'none' ? ['type']
        : kind === 'external' ? ['type', 'url']
            : kind === 'internal' ? ['type', 'page_id'] : [];
    if (!initialLink || !expected.length ||
        Reflect.ownKeys(initialLink).length !== expected.length ||
        !expected.every(key => Object.hasOwn(initialLink, key)) ||
        (kind === 'external' && typeof initialLink.url !== 'string') ||
        (kind === 'internal' && (!Number.isSafeInteger(initialLink.page_id) || initialLink.page_id <= 0))) {
        throw new TypeError('Unsupported initial link');
    }

    const make = (tag, text) => {
        const element = document.createElement(tag);
        if (text !== undefined) element.textContent = text;
        return element;
    };
    const option = (value, title) => {
        const element = make('option', title);
        element.value = value;
        return element;
    };
    const labeled = (title, control) => {
        const label = make('label', title);
        label.append(control);
        return label;
    };

    const root = make('fieldset');
    root.append(make('legend', 'ボタンリンク'));
    const type = make('select');
    for (const [value, title] of types) type.append(option(value, title));
    type.value = kind;
    const url = make('input');
    url.type = 'text';
    url.autocomplete = 'off';
    url.value = kind === 'external' ? initialLink.url : '';
    const page = make('select');
    let pageId = kind === 'internal' ? initialLink.page_id : null;
    let pageContext = context;

    const urlLabel = labeled('外部URL', url);
    const pageLabel = labeled('リンク先ページ', page);
    const status = make('p');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const apply = make('button', 'リンク設定を反映');
    apply.type = 'button';
    root.append(labeled('リンク種別', type), urlLabel, pageLabel, status, apply);

    function rebuildPages() {
        const pages = availablePages(pageContext);
        page.replaceChildren(option('', 'ページを選択'));
        for (const item of pages) {
            page.append(option(String(item.id), item.title || `ページ (ID: ${item.id})`));
        }
        if (pageId !== null && !pages.some(item => item.id === pageId)) {
            const missing = option(String(pageId), `選択済みページ (ID: ${pageId})：利用不可`);
            missing.disabled = true;
            page.append(missing);
        }
        page.value = pageId === null ? '' : String(pageId);
    }

    function candidate() {
        if (type.value === 'none') return { type: 'none' };
        if (type.value === 'external') return { type: 'external', url: url.value };
        if (type.value === 'internal') return { type: 'internal', page_id: pageId };
        return { type: type.value };
    }

    function refresh() {
        const internal = type.value === 'internal';
        const external = type.value === 'external';
        urlLabel.hidden = !external;
        pageLabel.hidden = !internal;
        url.disabled = !external;
        page.disabled = !internal;

        const result = validateButtonLink(candidate(), pageContext);
        // Explain unavailable lists even before the user selects a destination.
        const noOptions = internal && availablePages(pageContext).length === 0;
        status.textContent = result.ok ? (warnings[result.warning] || '')
            : noOptions && pageId === null ? '選択できるページがありません。'
                : errors[result.error] || 'リンク設定を確認してください。';
        apply.disabled = !result.ok;
        return result;
    }

    type.addEventListener('change', refresh);
    url.addEventListener('input', refresh);
    page.addEventListener('change', () => {
        pageId = toId(page.value);
        refresh();
    });
    apply.addEventListener('click', () => {
        const result = refresh();
        if (!result.ok) return;
        try {
            onApply(result.link, result.warning);
        } catch {
            status.textContent = 'リンク設定を反映できませんでした。';
        }
    });

    rebuildPages();
    refresh();

    return {
        root,
        setPageContext(next) {
            pageContext = next;
            rebuildPages();
            refresh();
        },
    };
}
