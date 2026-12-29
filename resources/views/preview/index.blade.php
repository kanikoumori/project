
<!DOCTYPE html>
<html lang="ja">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    @vite(['resources/js/preview.js'])
    <title>{{ $page->title }} - プレビュー</title>
</head>
<body>

    <header class="preview-header">
        <h1>{{ $page->title }} - プレビュー</h1>

        <div class="preview-device-controls" role="radiogroup" aria-label="プレビューの表示幅">
            <span class="preview-device-label" aria-hidden="true">表示幅</span>
            <label class="preview-device-option">
                <input id="preview-device-desktop" type="radio" name="saiton-preview-device-width"
                       value="desktop" aria-controls="preview-canvas" checked>
                <span>PC</span>
            </label>
            <label class="preview-device-option">
                <input id="preview-device-mobile" type="radio" name="saiton-preview-device-width"
                       value="mobile" aria-controls="preview-canvas">
                <span>スマホ</span>
            </label>
        </div>

        <a href="{{ route('editor.show', $page) }}">
            編集画面に戻る
        </a>
        <p class="preview-notice">保存済みの内容を表示しています。入力は確認用で、回答は送信されません。</p>
    </header>

    <main class="preview-container">
        <div
            id="preview-canvas"
            data-page-id="{{ $page->id }}"
        >
        </div>
    </main>

</body>
</html>
