<dialog id="editor-common-copy-dialog" class="editor-common-copy-dialog"
        aria-labelledby="editor-common-copy-title"
        aria-describedby="editor-common-copy-note"
        data-site-id="{{ $page->site_id }}" data-current-page-id="{{ $page->id }}">
    <h2 id="editor-common-copy-title" data-copy-title tabindex="-1">共通要素コピー</h2>
    <p id="editor-common-copy-note">ページ一覧の確認のみ可能です。ヘッダー・フッターの識別情報と保存・コピーAPIの連携後に選択できるようになります。コピーや保存は行いません。</p>
    <h3>サイト内ページ</h3>
    <p data-copy-status role="status" aria-live="polite"></p>
    <ul data-copy-pages aria-label="サイト内ページ" hidden></ul>
    <button type="button" data-copy-retry hidden>再読み込み</button>
    <div data-copy-controls></div>
    <div class="editor-common-copy-actions">
        <button type="button" data-copy-close class="toolbar-button">閉じる</button>
    </div>
</dialog>
