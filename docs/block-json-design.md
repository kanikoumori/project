# Block JSON Design v1.2

2026-11-30｜確定済み構造＋実装詳細レビュー案

## 1. 共通構造と識別子

コンテンツは `data`、端末別スタイルは `settings.desktop` / `settings.mobile` に統一。旧 `data.style` は移行対象。フォームは一体型。テーブルのセル個別装飾は端末共通の例外としてdata.rowsに残す。子ブロックは入れ子JSONでなく、独立行とparent_idで管理する。

```json
{
  "id": 201,
  "page_id": 101,
  "parent_id": null,
  "type": "heading",
  "sort_order": 0,
  "data": {"content": "Saiton", "tag": "h1"},
  "settings": {
    "schemaVersion": 1,
    "desktop": {"fontSize": 32, "color": "#000000", "bold": true},
    "mobile": {"fontSize": 20}
  }
}
```

| 属性 | 型・制約 |
|---|---|
| id | 正整数、保存済みブロックID。新規保存時は省略。 |
| page_id | 正整数、DBでは必須。保存APIではルートから決定。 |
| parent_id | 正整数またはnull、同一ページのcontainerのみ。 |
| type | heading/text/list/image/button/divider/table/embed/form/container |
| sort_order | 非負整数、同じ親の中で一意、0始まりの連番を推奨。 |
| data | object、ブロック種類別定義。 |
| settings | object、schemaVersion=1、desktop/mobile必須object、containerのみrole。 |

保存APIでは `clientKey`（リクエスト内一意）、`parentClientKey`（null可）、`sortOrder` を使う。サーバーが全IDを確定して親子関係を解決。既存idは対象ページに所属しなければ拒否。公開データではclientKeyを使わない。JSON形式の `schema_version` / `schemaVersion` とページのrevisionは別の番号。

## 2. スタイル解決

PCは768 CSS px以上、スマホは768px未満。PC値＋スマホの差分を解決する。objectは再帰マージ、arrayは全体置換、0/false/空配列は値として扱う。未設定はキーが存在しないこと。継承に戻す場合はキーを削除する。nullは個別に許可した属性以外は拒否。マージに利用するキーは型別許可リストに限定し、任意CSS・プロトタイプ汚染につながるキーを受理しない。

```js
// 概念コード：検証済みの平易なJSONオブジェクトのみ入力する
function resolveStyle(block, device) {
  const desktop = block.settings.desktop;
  return device === 'mobile'
    ? mergeValidatedObjects(desktop, block.settings.mobile)
    : structuredClone(desktop);
}
```

エディタは選択中の端末モードを適用し、公開は実際のビューポートに対応する。プレビューと公開で同じ描画・継承・既定値を利用。PC基準1280px、スマホ390pxはUI案。全端末で本文、タグ、画像、リンク、項目順、親子関係を共有する。

## 3. ブロック別定義

以下のプロパティ名・既定値は現行コードを基にした設計案。保存前にPG間でfixturesを確定する。数値は数値型、真偽はboolean。px、%等の単位は属性ごと固定し、幅・高さの文字列は安全な単位とautoのみ許可。任意のHTML/CSS/JSは禁止。

| type | data（共通） | settings.desktop / mobile（差分） |
|---|---|---|
| heading | content:string、tag:h1〜h6 | fontSize、color、bold、italic、underline、strike、align、lineHeight、letterSpacing |
| text | content:string（プレーンテキスト） | heading相当＋height、hrEnabled、hrThickness、hrColor、hrStyle、hrMargin |
| list | items:string[] | listStyle、listPosition、listColor、listFontSize、listBold、listItalic、listUnderline、listStrike |
| image | image_id:integer/null、alt:string | imageWidth、imageAlign、imageRadius、imageOpacity |
| button | label:string、link:object | buttonColor、buttonTextColor、buttonRadius、buttonWidth、buttonHeight、buttonBorderWidth、buttonBorderColor、buttonBorderStyle |
| divider | {} | dividerStyle、dividerThickness、dividerColor、dividerMargin |
| table | rows:セル2次元配列、結合情報 | tableBorderStyle、tableTextColor、tableBackgroundColor、tableColumnWidths、tableRowHeights |
| embed | embedType、url | embedWidth、embedHeight |
| form | form_key、name、submitLabel、successMessage、fields[] | fontSize、gap、labelColor、inputRadius、submitColor、submitTextColor、fieldSpans |
| container | {} | direction、gap、padding、alignItems、justifyContent、width、height、backgroundColor |

一般スタイルの案：fontSize 8〜128px（text=16、heading h2=28の例）、色は検証済みCSS色（初期はhex/transparent）、alignはleft/center/right、lineHeightは正の倍率、letterSpacingはpx。余白は0〜200px、画像幅1〜100%、角丸0〜50px、透明度0〜100%。listStyleはdisc/circle/square/decimal/none、listPositionはinside/outside。罫線はsolid/dashed/dotted/double（対応する種類のみ）。見出し255文字、テキスト10000文字、リスト100項目、URL2048文字は暫定上限。テーブルの行列数・最大JSONサイズは開始前レビュー。旧データを黙って切り捨てない。

### 画像・ボタン・テーブル・埋め込み例

```json
{"type":"image","data":{"image_id":501,"alt":"企業ロゴ"},"settings":{"schemaVersion":1,"desktop":{"imageWidth":80,"imageOpacity":100},"mobile":{"imageWidth":100}}}
```

リンクは次のいずれか。内部は同一サイト内、削除済みの既存リンクは警告対象として扱い新規不正参照と区別する設計案。外部はHTTP/HTTPSのみ。公開URLは保存しない。
```json
{"type":"internal","page_id":103}
```
```json
{"type":"external","url":"https://example.com"}
```
```json
{"type":"none"}
```

テーブル例：`data.rows` 内のセルは `text`, `textColor`, `backgroundColor`, `border`, `colspan`, `rowspan`, `mergedCells` を持てる。結合の整合性、矩形構造、境界を検証。セル個別装飾は共通。編集用の結合解除バックアップは維持し、公開には描画に必要な構造だけを含める。列幅・行高は端末別。スマホで収まらなければテーブル領域のみ横スクロールする案。

embedTypeはyoutube/maps/instagram/xを既存候補とし、サービスごとの安全な埋め込みURLに限定。生iframeや任意JSは受け付けない。Render上で表示可否を検証する。

## 4. コンテナと固定レイアウト

```json
{
  "type":"container", "data":{},
  "settings": {
    "schemaVersion":1, "role":"header",
    "desktop":{"direction":"row","gap":16,"padding":{"top":16,"right":24,"bottom":16,"left":24},"alignItems":"center","justifyContent":"space-between","width":"100%","height":"auto","backgroundColor":"#ffffff"},
    "mobile":{"direction":"column","gap":8,"padding":{"right":12,"left":12}}
  }
}
```

roleはnormal/header/footerで端末共通。direction=row/column、alignItems=start/center/end/stretch、justifyContent=start/center/end/space-between/space-around。paddingは各方向px、width/heightは制限付きCSS長さ。ヘッダーとフッターはページ直下かつ各1個まで。先頭/末尾固定、子孫は通常配置できる。ルートコンテナを第1階層と数え、コンテナ最大5階層、全ブロック最大200個（コンテナ自身も含む）。同一ページのコンテナのみを親とし、循環・自己参照禁止。コピーは子孫込み、新block ID・新form_key、画像IDとリンクは再利用。外部余白・折返しの詳細は未承認追加候補で必須のgap/paddingを優先する。

## 5. フォーム一体型・2列レイアウト

```json
{
  "type":"form",
  "data":{
    "form_key":"9d263732-7815-4bc7-963f-4ecab7381210",
    "name":"お問い合わせ", "submitLabel":"送信する", "successMessage":"送信しました。",
    "fields":[
      {"id":"field-family-name","type":"text","label":"姓","required":true,"maxLength":100},
      {"id":"field-given-name","type":"text","label":"名","required":true,"maxLength":100},
      {"id":"field-email","type":"email","label":"メール","required":true,"maxLength":254},
      {"id":"field-message","type":"textarea","label":"内容","required":true,"maxLength":2000}
    ]
  },
  "settings":{
    "schemaVersion":1,
    "desktop":{"fontSize":16,"gap":16,"fieldSpans":{"field-family-name":1,"field-given-name":1,"field-email":2,"field-message":2}},
    "mobile":{"fontSize":14,"gap":8,"fieldSpans":{"field-family-name":2,"field-given-name":2}}
  }
}
```

ID例は可読性のため短縮。実装ではフォーム・入力項目・選択肢に安定したUUIDを採用する案。フォームキーはページ内で重複禁止（新規・複製・別ページコピー時は新規、編集・Undo/Redo・再公開で維持）。入力項目の移動やラベル変更でIDを変更しない。IDの再利用で異なる項目に過去回答を誤結合しない。各フォーム最大30項目。空フォームは編集中に許容するが公開時は1項目以上を必須とする案。

fieldSpansは入力項目IDをキーにしたマップ、1=半幅、2=全幅。未指定は2。スマホは項目単位で差分を再帰マージし、解除時はPC値を継承。fieldsの順番で2列に詰め、全幅は新しい行を使用。CSS Gridの `minmax(0, 1fr)` 2列などで実装。項目削除時は両端末のfieldSpansから該当IDを除去、未知IDは検証で拒否。送信ボタンはフォーム内の固定要素で全幅とする案。入力欄を独立したblocks行にしない。

| type | 定義の個別属性（共通label/requiredに追加） | 回答形式 |
|---|---|---|
| text | placeholder, maxLength | string |
| email | placeholder, maxLength（<=254案） | string |
| textarea | placeholder, maxLength（2000初期案） | string |
| radio | options:[{id,label}] | 選択肢ID string |
| checkbox | options:[{id,label}] | 選択肢ID string[]（重複不可） |
| select | options:[{id,label}] | 選択肢ID string |
| tel | placeholder, maxLength | string（先頭0を維持） |
| number | min, max（任意、min<=max） | number（有限値、0有効） |

選択肢は1〜50件を初期案。任意の空欄は省略/null、checkboxは[]、必須は空白文字列も検証。回答の実データをblocksに保存しない。フォームのパスワード・ファイルは対象外。入力項目数30はブロック数には数えず、formブロック自身を1個と数える。

## 6. 保存・表示・移行

- `BlockSerializer` は正規化済みJSONとclientKeyを生成、`BlockRenderer` は editor / preview / public の描画を共有。editorでは編集操作優先、previewは試入力のみ、publicだけ実送信。
- 旧data.style→settings.desktop、旧コンテナ直下設定→settings.desktop、roleはsettings直下に保持。数値文字列/真偽値文字列を安全に変換。旧data.srcは画像登録へ移行、data.urlは安全な外部URLまたは解決可能な内部リンクへ。旧フォームは原則1項目フォーム候補（旧valueは公開しない）。パスワードなど変換不可は報告・修正。旧JSONと新JSONの混在を防ぎ、共通fixturesでPHP/JSを検証。
- schemaVersion=1の新形式のみ保存。互換読み込みは移行に限定し、保存時は正規化する。旧データのバックアップと再実行性を確保。
- 公開スナップショットには正規化済みblockのid、parent_id、sort_order、type、data、settingsを含め、画像本体・回答・clientKey・編集操作情報を除外。
