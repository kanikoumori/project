# フロントエンド向け API 利用ガイド v2.1

2026-11-30｜新仕様の実装前レビュー案。現行コードがこの契約に対応済みであることを意味しない。

正本：[API設計](api-design.md)／[ブロックJSON](block-json-design.md)／[画面設計](ui-design.md)。

## 接続先

| 操作 | API ID | ルート |
|---|---|---|
| ページ一覧・切替 | P-01 / B-01 | GET /sites/{site}/pages、GET /pages/{page}/blocks |
| ページ作成・変更 | P-02 / P-04 | POST /sites/{site}/pages、PUT /pages/{page} |
| 手動・自動保存 | B-02 | POST /pages/{page}/blocks/bulk |
| 画像登録 | I-01 | POST /sites/{site}/images（FormData） |
| 共通要素コピー | B-03 | POST /sites/{site}/blocks/copy |
| 公開状態 | PUB-01 | GET /sites/{site}/publications |
| 個別・複数公開 | PUB-02 / PUB-03 | POST /pages/{page}/publish、POST /sites/{site}/publish |
| 公開停止 | PUB-04 | POST /pages/{page}/unpublish |
| フォーム送信 | F-01 | POST /s/{site}/{pageSlug}/forms/{formKey}（一般公開モードのみ） |

## 保存時の必須契約

- B-01の新レスポンスは `{schema_version,page_id,revision,blocks}`。旧配列形式からの切替はサーバー・JS・プレビューを同時に変更する。
- B-02の入力は `{schema_version:1,revision,blocks}`。各ブロックは `clientKey`、`parentClientKey`、`sortOrder`、`type`、`data`、`settings` を持つ。保存済みIDは保持する。
- 正常応答 `{success:true,revision,blockIds}` のID配列をリクエスト順に対応させ、revisionを更新する。空のblocks配列は全ブロック削除を意味する。
- PCスタイルは `settings.desktop`、スマホ差分は `settings.mobile`。未設定の項目はPCから継承し、0/falseも有効な値として扱う。
- 約3秒の自動保存デバウンスを維持。二重送信せず、保存中の変更は次の保存に回す。切替・公開・プレビュー前に最新保存を完了する。
- 409 `REVISION_CONFLICT` は自動保存停止・未保存内容保持・再読み込み確認。revisionだけ更新して再送しない。通信途絶時は成功を断定しない。

## JSONリクエストの例（実装参考）

```js
async function requestApi(url, method = 'GET', body) {
    const headers = { Accept: 'application/json' };
    if (!['GET', 'HEAD'].includes(method)) {
        const token = document.querySelector('meta[name="csrf-token"]')?.content;
        if (!token) throw new Error('CSRFトークンがありません。');
        headers['X-CSRF-TOKEN'] = token;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(url, {
        method, headers, credentials: 'same-origin',
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result === null) {
        const error = new Error(result?.message ?? '通信結果を確認できません。');
        error.status = response.status;
        error.code = result?.code;
        error.details = result;
        throw error;
    }
    return result;
}
```

画像登録ではFormDataを使い、Content-Typeを手動設定しない。返却された画像IDをブロックの `data.image_id` に保存する。編集画像と公開画像のURLは区別する。API認可はサーバーが実施する。

## 公開・フォーム・エラー

複数公開は最新の対象revisionを送る。別タブの未保存データは公開されない。未公開リンクの確認後もサーバー側で全検証する。公開画面は保存済み公開snapshotを描画し、所有者用編集APIを呼ばない。フォームはエディタ/プレビューで実送信禁止。一般公開ではpublication_keyと回答を送る。

401/419では未保存内容を保護して再ログイン等を案内、422は項目別表示、409はエラーコードに応じた確認、429は送信間隔の案内。旧 `/autosave`・履歴復元・単独ブロック更新等を新規コードから使用しない。旧ルートの廃止は呼出調査・移行・共同承認後に行う。


## P2-06 画像API接続補足（2026-12-29）

- I-01：POST /sites/{site}/images
- I-02：GET /images/{image}
- I-03：GET /s/{site}/assets/{image}

画像登録はFormDataのfile 1件を送信する。
最大5MiB、JPEG・PNG・GIF・WebPのみ対応する。

既存の認証・CSRF契約に従う。
FormDataのContent-Typeはブラウザに設定させる。

登録成功時のidをdata.image_idに保存する。
アップロードだけではページrevisionを変更しない。
ブロック保存はB-02の既存契約に従う。

編集用画像はレスポンスのurlを使用する。
一般公開画面では/s/{site}/assets/{image}を使用する。
公開画面から所有者用画像取得APIを呼び出さない。

公開snapshot構造はP2-09接続時に整合性を確認する。
認証失効、権限不足、画像不在、入力不正はHTTPステータスに応じて処理する。

5MiBの通信にはPHPおよびサーバー側のアップロード設定が必要。
バックエンド技術検証とフロントエンド実結合は区別して管理する。
