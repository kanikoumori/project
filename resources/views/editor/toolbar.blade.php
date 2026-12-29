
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

        <button id="editor-common-copy-trigger" type="button" class="toolbar-menu-item"
                aria-haspopup="dialog" aria-controls="editor-common-copy-dialog" hidden>
            共通要素コピー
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
            <p class="editor-page-menu-note">ページの切替・作成・設定は保存連携後に対応します。</p>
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
