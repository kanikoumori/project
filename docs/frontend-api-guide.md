# フロントエンド向け API 利用ガイド v2.1

2026-11-30｜新仕様の実装前レビュー案。現行コードがこの契約に対応済みであることを意味しない。

正本：[API設計](api-design.md)／[ブロックJSON](block-json-design.md)／[画面設計](ui-design.md)。

## 接続先

| 操作 | API ID | ルート |
|---|---|---|
| ページ一覧・切替 | P-01 / B-01 | GET /sites/{site}/pages、GET /pages/{page}/blocks |
| ページ作成・変更 | P-02 / P-04 | POST /sites/{site}/pages、PUT /pages/{page} |
| ページ削除 | P-05 | DELETE /pages/{page} |
| TOP変更 | P-06 | PATCH /pages/{page}/home |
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

## ページ削除時の必須契約（P-05）

- DELETE /pages/{page}へ最新のrevisionをJSON整数として送信する。
- Content-Type: application/json、Accept: application/json、CSRFトークンを指定する。
- 公開中ページの削除は409 PAGE_IS_PUBLISHEDとなる。公開停止を案内する。
- HTTP 200、success=true、deleted_page_idと要求IDの一致、home_page_idの型・範囲を確認して成功と判定する。
- home_page_idは安全な正整数またはnull。nullは削除後にページが存在しないことを表す。
- 成功後はP-01で一覧を再取得し、TOP状態やrevisionを最新化する。昇格先をクライアント側で独自決定しない。
- REVISION_CONFLICTでは最新情報を再取得し、削除操作を再確認する。
- REVISION_LIMIT_REACHEDでは無条件再送信を行わない。
- 現在の編集中ページを削除する場合は未保存内容の扱いを事前に確認し、削除対象への自動保存を送信しない。
- 通信途絶、タイムアウト、5xx、不正な成功レスポンスでは結果不明として扱う。一覧などで状態を確認するまで自動再送信しない。

## TOP変更時の接続仕様（P-06）

2026-12-28時点の技術検証済み実装仕様。PG③との詳細調整・結合検証に使用する。正式統合とは区別する。

- PATCH /pages/{page}/homeへJSON本文を送信する。
- URLのpageは変更先のページIDとする。
- revisionには変更先ページの最新revisionを指定する。
- expected_home_page_idには現在TOPのIDを指定する。
- expected_home_revisionには現在TOPの最新revisionを指定する。
- 全3項目をJSON整数として送信する。数値文字列やnullは使用しない。
- 現在のTOPおよびrevisionはP-01で取得する。フロント側で推測しない。
- Content-Type: application/json、Accept: application/json、CSRFトークンを指定する。
- HTTP 200、success=true、changedのBoolean型、ID・revisionの型と範囲、home_pageとpagesの整合性を確認する。
- IDは1〜9007199254740991、revisionは0〜9007199254740991の安全なJSON整数とする。
- 正常なTOP変更では新旧TOPのrevisionがそれぞれ1増加する。
- changed=falseは同一TOPの正常再指定を表す。revisionは増加しない。
- home_pageとpagesを利用して一覧・TOP表示・revisionを更新する。必要に応じてP-01で再確認する。
- 変更前TOPと変更後TOPの両方のrevisionを最新化する。
- TOP変更成功は公開操作の成功を意味しない。公開状態はpublicationオブジェクトで判断する。
- REVISION_CONFLICTでは最新一覧を取得し、利用者に操作の再確認を求める。
- REVISION_LIMIT_REACHEDでは自動再送しない。
- 通信途絶、タイムアウト、5xx、不正な成功レスポンスでは結果不明とし、状態確認前の自動再送は禁止する。
- 編集中ページに未保存内容がある場合は保存状況とrevisionを調整し、古いrevisionでの保存・TOP変更を無条件に送信しない。
- 詳細なエラーコード、判定順序、応答項目はapi-design.mdのP-06を参照する。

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
