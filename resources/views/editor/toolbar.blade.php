
<div class="toolbar">

    <a href="/dashboard" class="editor-logo">
        <img src="{{ asset('images/logo.png') }}" alt="ロゴ">
    </a>

    <div class="toolbar-menu">

        <button class="toolbar-menu-item">
            編集
        </button>

        <button class="toolbar-menu-item">
            レイヤー
        </button>

        <button class="toolbar-menu-item">
            設定
        </button>

    </div>

    @vite(['resources/js/editor/page-menu.js'])
    <details id="editor-page-menu" class="editor-page-menu"
             data-site-id="{{ $page->site_id }}" data-current-page-id="{{ $page->id }}">
        <summary>
            <span class="sr-only">ページ一覧・編集中：</span>
            <span data-page-menu-current-title class="editor-page-current-title">{{ $page->title }}</span>
        </summary>
        <div class="editor-page-menu-panel">
            <p data-page-menu-status class="editor-page-menu-status" role="status">ページ一覧を開くと読み込みます。</p>
            <ul data-page-menu-list class="editor-page-menu-list" aria-label="サイトのページ" hidden></ul>
            <button type="button" data-page-menu-retry class="editor-page-menu-retry" hidden>再読み込み</button>
            <button type="button" data-page-menu-detail-button
                    class="editor-page-menu-retry" aria-controls="editor-page-menu-detail"
                    aria-expanded="false" hidden>現在ページ設定を確認</button>
            <section id="editor-page-menu-detail" data-page-menu-detail-panel
                     class="editor-page-menu-detail" aria-label="現在ページ設定" hidden>
                <p data-page-menu-detail-status class="editor-page-menu-status" role="status"></p>
                <dl data-page-menu-detail-fields hidden></dl>
            </section>
            <p class="editor-page-menu-note">ページの切替・作成・設定変更は保存連携後に対応します。</p>
        </div>
    </details>

    <div class="editor-device-controls" role="group" aria-label="編集キャンバスの表示幅">
        <span class="editor-device-label">表示幅</span>
        <button type="button" data-editor-device="desktop"
                aria-controls="canvas" aria-pressed="true">PC</button>
        <button type="button" data-editor-device="mobile"
                aria-controls="canvas" aria-pressed="false">スマホ</button>
    </div>

    <div class="toolbar-actions">

        <span id="save-status" class="save-status">
            保存済み
        </span>

        <button id="save-button" class="toolbar-button">
            一時保存
        </button>

        <button id="preview-button" class="toolbar-button">
            プレビュー
        </button>
        <button class="toolbar-publish">
            公開
        </button>

    </div>

</div>
