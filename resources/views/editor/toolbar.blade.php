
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
