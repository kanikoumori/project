# API Design v2.1

2026-11-30｜実装前レビュー案

## 1. 共通契約

routes/web.php、Laravel Breezeセッション認証・CSRF・Policyを維持。Sanctum/JWT不要。JSONは `Accept: application/json` と本文がある場合 `Content-Type: application/json`、変更系は `X-CSRF-TOKEN`。画像はmultipart/form-data（Content-Typeのboundaryはブラウザ任せ）。credentials=same-origin。日時はISO 8601 UTC。既存CRUDの正常レスポンスは直接object/array、操作APIはsuccess付き、B-01のみ新形式に同時切替。HTML/バイナリは例外。

所有者認可は全管理APIで必須。ルートID・本文ID双方の所属を検証。未認証401（CSRFが先なら419となる場合あり）、認可403、存在しない404。一般公開は有効な公開レコード・画像参照・フォームを検証し、存在しない/停止中を区別せず404。リクエストのuser_id、site_id、公開状態を信用しない。

正常200（取得/更新/操作）、201（新規作成）。JSONエラーの共通形：
```json
{"success":false,"code":"VALIDATION_ERROR","message":"入力内容を確認してください。","errors":{"slug":["このURLは既に使用されています。"]}}
```
例外処理の対象はJSON API。HTML画面のエラーは適切な画面またはログインへ遷移。HTTP 413等はプロキシが返す非JSONの場合もあり、JSは安全なフォールバックを用意する。

## 2. エンドポイント一覧

全て同一オリジン。認可の「所有者」は対象サイト所有者（作成のみログインユーザー）。PG②がサーバー、PG①がエディタ接続、PG②が管理/公開画面接続を担当。

| ID | Method / URL | 認可 | リクエスト（主項目） | 正常レスポンス |
|---|---|---|---|---|
| S-01 | GET /sites/{site} | 所有者 | なし | 200 サイト詳細、page_count,published_page_count,publication_status |
| S-02 | POST /sites | ログイン | title,description?,slug | 201 site object |
| S-03 | PUT /sites/{site} | 所有者 | title?,description?,slug? | 200 site object |
| S-04 | DELETE /sites/{site} | 所有者 | なし | 200 success,message |
| P-01 | GET /sites/{site}/pages | 所有者 | なし | 200 page object[] |
| P-02 | POST /sites/{site}/pages | 所有者 | title,slug | 201 page object |
| P-03 | GET /pages/{page} | 所有者 | なし | 200 page object |
| P-04 | PUT /pages/{page} | 所有者 | revision,title?,slug?,sort_order? | 200 page object |
| P-05 | DELETE /pages/{page} | 所有者 | revision | 200 success,deleted_page_id,home_page_id |
| P-06 | PATCH /pages/{page}/home | 所有者 | revision,expected_home_page_id,expected_home_revision | 200 success,changed,home_page_id,home_page_revision,previous_home_page_id,previous_home_revision,home_page,pages |
| B-01 | GET /pages/{page}/blocks | 所有者 | なし | 200 schema_version,page_id,revision,blocks |
| B-02 | POST /pages/{page}/blocks/bulk | 所有者 | schema_version,revision,blocks | 200 success,revision,blockIds |
| B-03 | POST /sites/{site}/blocks/copy | 所有者 | source_page_id,source_revision,roles,targets,overwrite | 200 success,copied_roles,pages |
| I-01 | POST /sites/{site}/images | 所有者 | file multipart | 201 image metadata,url |
| I-02 | GET /images/{image} | 所有者 | なし | 200 バイナリ |
| I-03 | GET /s/{site}/assets/{image} | 一般 | なし | 200 公開参照画像バイナリ |
| PUB-01 | GET /sites/{site}/publications | 所有者 | なし | 200 site_id,counts,root_url,root_available,pages |
| PUB-02 | POST /pages/{page}/publish | 所有者 | revision,allow_broken_links | 200 success,publication result,warnings |
| PUB-03 | POST /sites/{site}/publish | 所有者 | pages:[{page_id,revision}],allow_broken_links | 200 success,published_count,pages,warnings |
| PUB-04 | POST /pages/{page}/unpublish | 所有者 | なし | 200 success,page_id,status,unpublished_at |
| PUB-05 | GET /s/{site}/{pageSlug?} | 一般 | なし | 200 HTML |
| F-01 | POST /s/{site}/{pageSlug}/forms/{formKey} | 一般＋CSRF | publication_key,answers | 201 success,message |
| F-02 | GET /sites/{site}/form-submissions | 所有者 | page?,per_page?,page_id?,form_key? | 200 data,current_page,per_page,total,last_page |
| F-03 | GET /form-submissions/{submission} | 所有者 | なし | 200 回答詳細 |
| F-04 | DELETE /form-submissions/{submission} | 所有者 | なし | 200 success,deleted_id |
| F-05 | POST /sites/{site}/form-submissions/bulk-delete | 所有者 | submission_ids[] | 200 success,deleted_count |

## 3. サイト・ページ契約

S-02例 `{"title":"企業サイト","description":null,"slug":"company"}` → 201 `{"id":123,"title":"企業サイト","description":null,"slug":"company","status":"draft"}`。title/slug最大255文字、slugはユーザー内一意。S-03は許可項目だけ更新し、S-04は有効な公開ページがあれば409（published_page_idsを返す）。S-01のpublication_statusはunpublished/partially_published/published（0ページはunpublished）。サイトslug変更は公開URLに影響しない。

P-01/P-03 object例（P-02/P-04も最低限この基本フィールドを返し、公開情報の更新は一覧を再取得）：
```json
{"id":101,"site_id":123,"title":"トップページ","slug":"home","sort_order":0,"is_home":true,"revision":8,"publication":{"status":"published","published_slug":"home","public_url":"/s/123/home","source_revision":5,"has_unpublished_changes":true}}
```
publication.status=never_published/published/unpublished。非公開時public_url=null、公開履歴があればsource_revision等保持。P-02 `{"title":"お問い合わせ","slug":"contact"}`、revision=0、sort_order=最大+1、最初のページだけis_home=true。P-04 `{"revision":8,"title":"企業概要","slug":"company"}` → revision=9。sort_orderの変更はトップを変更しない。P-05 `{"revision":8}` → `{"success":true,"deleted_page_id":101,"home_page_id":102}`（残存なしnull）。公開中削除409、停止後に削除。トップ昇格時は昇格先ページのrevision+1。slugは同一サイト内一意、許可文字の詳細はレビュー（英数字・ハイフン等の安全なslugを推奨）。is_home/status/site_idの直接更新は禁止。

## 3.1 P2-05 API契約追加決議（2026-12-21）

対象決議：COORD-D01〜07、ADD-D01〜06。
承認条件および未確定事項を区別して管理する。

### ページ作成 P-02

- POST /sites/{site}/pages。
- title、slugは必須の文字列、最大255文字。
- slugは同一サイト内で一意。
- HTTP 201と有効なidを成功条件とする。
- idはJSON number型の整数で、1〜9007199254740991。
- 数値文字列、null、範囲外のidは成功と判定しない。
- 初期revisionは0。sort_orderは初回0、それ以降は最大値+1。
- 最初のページのみis_home=true。初期statusはdraft。

再試行条件：

| 応答 | クライアントの取り扱い |
| --- | --- |
| 201かつ有効なid | 成功 |
| 422 | 入力修正後に再操作可 |
| 401・419 | 認証またはセッション復旧後に再操作 |
| 403・404 | 原因確認まで再試行抑止 |
| 409 | エラーコード別の判断。未確定コードは再送信抑止 |
| 408・5xx・通信例外・タイムアウト | 結果不明として再送信抑止 |
| 201でid不正・欠落、想定外の2xx | 結果不明として再送信・画面遷移抑止 |

結果不明時の自動再試行は行わない。

### P-04 ページ更新実装詳細（2026-12-25）

- PUT /pages/{page}、JSON本文を使用する。
- revisionは必須のJSON整数。0〜9007199254740991。
- title、slugは任意の文字列。指定時は空文字不可、最大255文字。
- sort_orderは任意のJSON整数。-2147483648〜2147483647。
- slugは同一サイト内で一意。
- is_home、status、site_idの指定は禁止。null指定も拒否する。
- サイト、ページの順に排他ロックし、認可とrevisionを再確認する。
- 正常時はHTTP 200、更新後のpage objectを返す。
- 正常な更新要求ではrevisionを1増加する。
- revisionのみの要求、同じ値の再指定でもrevisionを増加する現行実装とする。
- publication、公開snapshot、公開時slugは変更しない。
- 成功後、必要に応じてP-01/P-03で公開情報を再取得する。

リクエスト例：

`{"revision":8,"title":"会社概要","slug":"company","sort_order":2}`

正常レスポンス例：

`{"id":101,"site_id":123,"title":"会社概要","slug":"company","sort_order":2,"is_home":false,"status":"draft","revision":9}`

エラー処理：

| HTTP | 条件・コード |
| --- | --- |
| 401 | 未認証 |
| 403 | 所有者以外 |
| 404 | 対象ページ不存在 |
| 409 | REVISION_CONFLICT |
| 409 | REVISION_LIMIT_REACHED |
| 419 | CSRFエラー |
| 422 | VALIDATION_ERROR |
| 500 | 内部処理異常 |

revision競合は上限判定に優先する。
両409応答にはcurrent_revisionを含める。
不正なJSON本文や型、slug重複は422として扱う。
結果不明時の無条件再送は禁止する。

技術検証結果：

- SQLite新規テスト：37/37 PASS。
- SQLite既存回帰テスト：74/74 PASS。
- PostgreSQL実行検証：39/39 PASS。
- PostgreSQLテーブル保全：16/16 PASS。
- シーケンス保全：11/11 PASS。
- 通常DBへの変更なし。


### ページ削除 P-05 実装詳細（2026-12-25）

- DELETE /pages/{page}、JSON本文を使用する。
- revisionは必須のJSON整数。0〜9007199254740991。
- revisionの欠落、null、数値文字列、Boolean、浮動小数、配列、範囲外の値、不正JSON、JSONルート配列は422とする。
- 認証、所有者認可、CSRF検証を適用する。
- サイト、関連ページの順に排他ロックし、認可、TOP整合性、revisionを再確認する。
- HTTP 200の成功レスポンスはsuccess、deleted_page_id、home_page_idの基本3項目。
- successはBoolean型のtrue、deleted_page_idは削除要求IDとの一致を確認する。
- home_page_idは安全な正整数またはnull。
- IDはJSON整数で、1〜9007199254740991の範囲とする。
- 非TOPページの削除では既存TOPを維持する。
- 最後のページを削除した場合はhome_page_id=null。
- TOPページ削除時は残存ページのうち作成日時が最も古いページを昇格する。同一日時の場合はID昇順、作成日時nullは末尾とする。
- TOP昇格先のrevisionを1増加する。sort_orderは変更しない。
- 公開中ページの削除は禁止する。公開停止後に削除可能。
- 昇格先が公開中の場合も、その公開snapshotは変更しない。
- 削除対象のblocks、page_histories、page_publicationsは関連削除対象。
- フォーム回答は保持し、削除対象を参照するpage_idをnullとする。
- 削除とTOP昇格は同一トランザクションで実行する。内部処理失敗時はロールバックする。
- 成功後にP-01でページ一覧を再取得する。

リクエスト例：

`{"revision":8}`

正常レスポンス例：

`{"success":true,"deleted_page_id":101,"home_page_id":102}`

最後のページの削除例：

`{"success":true,"deleted_page_id":101,"home_page_id":null}`

エラー処理：

| HTTP | コード | 条件 |
| --- | --- | --- |
| 401 | UNAUTHENTICATED | 未認証 |
| 403 | FORBIDDEN | 認可失敗 |
| 404 | NOT_FOUND | 対象不存在 |
| 409 | REVISION_CONFLICT | 削除対象のrevision不一致 |
| 409 | REVISION_LIMIT_REACHED | 削除対象または昇格先のrevision上限 |
| 409 | PAGE_IS_PUBLISHED | 公開中ページ |
| 419 | CSRF_TOKEN_MISMATCH | CSRFエラー |
| 422 | VALIDATION_ERROR | JSONまたは入力値不正 |
| 500 | INTERNAL_SERVER_ERROR | 内部処理または整合性異常 |

- エラーはsuccess=false、code、messageを基本とする。422はerrorsも返す。
- TOP整合性などの事前検証後、revision競合、削除対象の上限、公開中判定、昇格先の上限の順に確認する。
- REVISION_CONFLICTとREVISION_LIMIT_REACHEDにはcurrent_revisionを含める。
- 昇格先のrevision上限エラーには、そのpage_idとcurrent_revisionを含める。
- revision競合時は一覧を再取得し、利用者の確認なしにrevisionだけ変更して再送信しない。
- 通信例外、タイムアウト、5xx、成功レスポンスの欠落・型不正など、結果不明時の自動再試行は禁止する。

技術検証結果：

- SQLite新規・既存回帰テスト合計：111/111 PASS。
- PostgreSQL実行検証：31/31 PASS。
- 独立したDB保全性確認：テーブル16/16、シーケンス11/11 PASS。
- 外側トランザクションのロールバック確認済み。
- 検証Runner：P2-05-STEP9-PG-v0.1.1。
- 実装コミット：94d7666b251c012ae35c111275de6388ca8d1f7f。
- 担当ブランチへPush済み。正式統合・正式完了承認は別途管理する。

### 公開情報

ページ一覧のpublicationオブジェクトを優先する。

必須情報として以下を扱う方針を承認済みとする。

- status
- published_slug
- public_url
- source_revision
- has_unpublished_changes

statusはnever_published、published、unpublishedの3区分。
公開中の未反映変更はhas_unpublished_changesで区別する。
is_publishedへの依存はstatusへ切り替える。

ADD-D01の承認条件として既存公開処理、DB設計、
revision契約との整合確認を先行する。
既存DB構造の変更は別途承認対象とする。


### P-01/P-03 公開情報実装詳細（2026-12-25）

- publicationは必須のオブジェクト。
- 公開レコードなし：never_published。
- 公開レコードあり、unpublished_atがnull：published。
- 公開レコードあり、unpublished_atが非null：unpublished。
- published_slug：公開履歴なしの場合null、それ以外は保存済み公開slug。
- public_url：公開中のみ相対URL、それ以外はnull。
- 公開URLは公開時slugをURLエンコードして生成する。
- source_revision：公開履歴なしの場合null、それ以外は整数。
- has_unpublished_changes：Boolean型。公開履歴なしではfalse、履歴ありでは現在revisionとsource_revisionの不一致で判定。
- source_revisionが現在revisionを超える不整合では正常応答しない。
- snapshot、publication_key、内部取得用項目は返却しない。
- 一覧はsort_order、idの昇順。
- SQLite 11/11、PostgreSQL 11/11、既存回帰63/63 PASS。
- PostgreSQL検証後のテーブル16/16、シーケンス11/11保全。
- 公開URLの実際の配信、公開・停止処理はP2-09で対応する。

### P-06 TOP変更API実装詳細（2026-12-28）

#### 承認・提供状況

- COORD-D06・D07、HOME-D01〜05に基づき、既存のTOP変更独立サービスをAPIへ接続した。
- PATCH /pages/{page}/home、revision、expected_home_page_id、expected_home_revisionの使用、および新TOPのIDとrevisionの返却は承認済み方針に従う。
- 以下の項目必須性、競合判定順序、旧TOP情報を含む成功応答、同一TOP再指定時の処理は検証済み実装仕様である。
- PG③との接続・詳細調整を行う。技術検証済みであることは正式統合・正式完了承認を意味しない。

#### リクエスト

PATCH /pages/{page}/home

Content-Type: application/json、Accept: application/json、X-CSRF-TOKENを使用する。

URLのpageは変更後TOPとなるページのID。

| 項目 | 必須 | 型・範囲 | 内容 |
| --- | --- | --- | --- |
| revision | 必須 | JSON整数、0〜9007199254740991 | 変更先ページの現在revision |
| expected_home_page_id | 必須 | JSON整数、1〜9007199254740991 | 操作時点の現在TOPのID |
| expected_home_revision | 必須 | JSON整数、0〜9007199254740991 | 操作時点の現在TOPのrevision |

リクエスト例：

`{"revision":8,"expected_home_page_id":101,"expected_home_revision":5}`

- JSONルートはオブジェクトとする。
- 必須項目の欠落、null、文字列、Boolean、浮動小数、配列、オブジェクト、範囲外の値を拒否する。
- 未定義項目、本文なし、JSONルート配列、不正JSONも422とする。
- 通常のP-04によるis_home直接更新は禁止する。

#### TOP変更処理

- 認証、所有者認可、CSRFを適用する。
- サイトを排他ロックし、対象ページおよび現在TOPをID昇順に排他ロックする。
- ロック取得後の実データで所属、認可、TOP整合性、revisionを再確認する。
- TOPが異なる正常変更では旧TOPのis_homeをfalse、新TOPをtrueとする。
- 旧TOP、新TOPのrevisionをそれぞれ1増加する。
- 同一TOP再指定でも全revision条件を確認する。
- 条件一致の同一TOP再指定はchanged=falseとし、revision、updated_atを含めDB状態を変更しない。
- 同一TOP再指定はrevisionが上限値でも競合がなければ成功する。
- sort_order、ページの公開状態、公開snapshot、公開時slug、保存ブロック、履歴、フォーム回答を変更しない。
- revision変更によりpublication.has_unpublished_changesの算出結果が変わる場合がある。
- TOP変更、関連情報取得、成功応答の整合性検証は同一トランザクションで扱い、内部失敗時はロールバックする。

#### 正常レスポンス

HTTP 200。

| 項目 | 型 | 内容 |
| --- | --- | --- |
| success | Boolean | true |
| changed | Boolean | TOPが変更された場合true、同一TOPの場合false |
| home_page_id | JSON整数 | 変更後TOPのID |
| home_page_revision | JSON整数 | 変更後TOPの更新後revision |
| previous_home_page_id | JSON整数 | 変更前TOPのID |
| previous_home_revision | JSON整数 | 変更前TOPの処理後revision |
| home_page | page object | 変更後TOPのページ情報 |
| pages | page object[] | 対象サイトの最新ページ一覧 |

- home_pageとpagesの各要素はP-01/P-03のページ・公開情報形式を使用する。
- pagesはsort_order、idの昇順で返す。
- home_page_idとhome_page.idは一致する。
- home_page_revisionとhome_page.revisionは一致する。
- pages内のTOPは1件であり、home_pageと一致する。
- 同一TOP再指定ではhome_page_idとprevious_home_page_idが等しく、両revisionも等しい。
- P-06の成功時にはhome_page_id、previous_home_page_id、home_pageはnullとならない。
- snapshot、publication_key等の内部情報は返さない。

#### エラーレスポンス

| HTTP | コード | 条件 |
| --- | --- | --- |
| 401 | UNAUTHENTICATED | 未認証 |
| 403 | FORBIDDEN | 所有者認可失敗 |
| 404 | NOT_FOUND | 対象ページ不存在 |
| 409 | REVISION_CONFLICT | 現在TOPのIDまたは新旧revision不一致 |
| 409 | REVISION_LIMIT_REACHED | 更新対象revisionが上限 |
| 419 | CSRF_TOKEN_MISMATCH | CSRFエラー |
| 422 | VALIDATION_ERROR | JSON・入力値不正 |
| 500 | INTERNAL_SERVER_ERROR | 内部処理またはTOP整合性異常 |

エラー共通項目はsuccess=false、code、message。422はerrorsも返す。

409では以下の追加情報を返す。

- page_id：競合・上限判定の対象ページID。
- current_revision：page_idの現在revision。
- current_home_page_id：現在TOPのID。
- current_home_revision：現在TOPのrevision。
- target_page_id：変更要求先ページID。
- target_revision：変更要求先ページの現在revision。

競合判定順序：

1. 現在TOPのID。
2. 変更先ページのrevision。
3. 現在TOPのrevision。
4. 同一TOP再指定の正常終了判定。
5. 変更先ページのrevision上限。
6. 現在TOPのrevision上限。

REVISION_CONFLICT発生時は最新のP-01情報を取得し、利用者の確認なしにrevisionだけ更新して再送しない。
REVISION_LIMIT_REACHEDでは自動再送しない。
通信途絶、タイムアウト、5xx、不正な成功応答では結果不明として扱い、状態確認前の無条件再送は禁止する。

#### 技術検証結果

- SQLite P-06 API：57/57 PASS、290 assertions。
- SQLite回帰検証：145/145 PASS、758 assertions。
- SQLite合計：202/202 PASS、1048 assertions。
- PostgreSQL：39/39 PASS。
- 独立DB保全：テーブル16/16、シーケンス11/11 PASS。
- アプリケーションファイル保全：17/17 PASS。
- 検証資材保全：7/7 PASS。
- 検証Runner：P2-05-STEP10-PG-v0.1.0。
- PostgreSQLでは逐次API実行による競合判定と失敗時のデータ保全を確認した。新規の同時リクエスト並列検証は実施していない。
- 通常DBへの変更、Migration、依存関係更新なし。
- 実装コミット：6bc8a94bc2a951108e136131075cd2e4085a66b4。
- 担当ブランチへPush済み。正式統合は未実施。

### 実装・提供状況（2026-12-28）

- P-02：実装済み。SQLite 29/29、PostgreSQL 34/34 PASS。
- 提供コミット：6cbece4aa465d68de0f16420d75ce369297c0923。
- P-06：TOP変更独立サービスのAPI接続・技術検証済み。SQLite合計202/202、PostgreSQL39/39 PASS。実装コミット：6bc8a94bc2a951108e136131075cd2e4085a66b4。PG③との結合・詳細調整予定。
- P-01/P-03の公開情報取得：実装・独立検証済み。
- P-04：実装・独立検証済み。
- P-05：実装・独立検証済み。SQLite合計111/111、PostgreSQL31/31 PASS。提供コミット：94d7666b251c012ae35c111275de6388ca8d1f7f。
- 現時点のP-02レスポンスはpublicationの提供を保証しない。
- P-01/P-03の公開情報は担当ブランチから提供可能。正式統合は未実施。
- ADD-D05の未確定409コードについては調査を継続する。
- ADD-D06に基づくDraft PR・事前レビューは可能。
- 正式統合前に必要な実API結合検証を実施する。
- developへの正式統合は未実施。


## 4. ブロック契約

B-01：revisionとblocksを同一時点で取得。レスポンス例：
```json
{"schema_version":1,"page_id":101,"revision":5,"blocks":[{"id":201,"parent_id":null,"type":"container","sort_order":0,"data":{},"settings":{"schemaVersion":1,"role":"normal","desktop":{"direction":"row"},"mobile":{"direction":"column"}}}]}
```
B-02：ページの全ブロックを置換する論理操作（既存IDを保持）。空配列は全削除。受信例：
```json
{"schema_version":1,"revision":5,"blocks":[{"id":201,"clientKey":"a","parentClientKey":null,"sortOrder":0,"type":"container","data":{},"settings":{"schemaVersion":1,"role":"normal","desktop":{"direction":"row"},"mobile":{}}},{"clientKey":"b","parentClientKey":"a","sortOrder":0,"type":"heading","data":{"content":"Saiton","tag":"h2"},"settings":{"schemaVersion":1,"desktop":{"fontSize":28},"mobile":{"fontSize":20}}}]}
```
成功：`{"success":true,"revision":6,"blockIds":[201,202]}`。ID配列順は入力と一致。clientKeyは一意、parentClientKeyはリクエスト内で解決、idも重複禁止。全200個以内、5コンテナ階層以内、同ページ、循環・不正親・role/順序・参照不整合・JSON型・各種上限を検証。画像・フォーム・リンク・スタイルの検証はblock-json-design参照。保存経路の一本化案：旧POST/DELETE /blocks、PUT /blocks/{block}、reorder、clear、旧DB履歴autosave等の呼出を確認・移行して廃止/停止。残す変更系にはrevision・全検証を適用。

409例：`{"success":false,"code":"REVISION_CONFLICT","message":"別の操作でページが更新されています。","current_revision":6}`。一括処理では対象page_idも返す。JSは自動保存を停止し未保存内容を維持。revisionだけ最新にして上書き再送しない。手動・自動保存共通、編集後約3秒デバウンス。保存中の追加変更は次の保存に回し、公開・切替・プレビューは最新保存完了を待つ。

B-03 リクエスト：
```json
{"source_page_id":101,"source_revision":8,"roles":["header","footer"],"targets":[{"page_id":102,"revision":4},{"page_id":103,"revision":2}],"overwrite":true}
```
成功：`{"success":true,"copied_roles":["header","footer"],"pages":[{"page_id":102,"revision":5},{"page_id":103,"revision":3}]}`。同一サイト・重複なし・元以外、元role存在、対象revision一致、上限・構造検証。overwrite=falseかつ置換対象あり409 COPY_CONFIRMATION_REQUIRED。コピー後の公開内容は変えない。全件トランザクション。

## 5. 画像契約

I-01 multipart `file` のみ。5MiB以下、JPEG/PNG/GIF/WebP、実形式とサイズを検証。201 `{"id":501,"site_id":123,"filename":"sample.jpg","mime_type":"image/jpeg","file_size":245760,"url":"/images/501"}`。画像のアップロードはrevisionを変更しない、ブロック保存で更新。I-02/I-03は正しいContent-Type、nosniff、no-store。I-03は対象サイト所属かつ有効な公開snapshotから参照されることが条件（別ページが参照中なら取得可能）。JSONには画像本体を含めない。削除APIなし。

## 6. 公開契約

PUB-01例：
```json
{"site_id":123,"page_count":3,"published_page_count":1,"root_url":"/s/123","root_available":true,"pages":[{"page_id":101,"title":"トップページ","is_home":true,"revision":8,"status":"published","source_revision":5,"has_unpublished_changes":true,"public_url":"/s/123/home","published_at":"2026-12-02T01:00:00Z","unpublished_at":null}]}
```
実際は全ページを返す。個別公開PUB-02 `{"revision":8,"allow_broken_links":false}` → `{"success":true,"page_id":101,"status":"published","source_revision":8,"public_url":"/s/123/home","root_url":"/s/123","published_at":"2026-12-02T01:30:00Z","warnings":[]}`。

PUB-03例：
```json
{"pages":[{"page_id":101,"revision":8},{"page_id":102,"revision":5}],"allow_broken_links":false}
```
→ `{"success":true,"published_count":2,"pages":[{"page_id":101,"status":"published","source_revision":8,"public_url":"/s/123/home"},{"page_id":102,"status":"published","source_revision":5,"public_url":"/s/123/about"}],"warnings":[]}`。全対象の存在・同一サイト・重複なし・revisionと最終slug集合を検証、全件ロールバック。

未公開/削除済リンク警告：409 `PUBLISH_CONFIRMATION_REQUIRED`、warnings配列（code=UNPUBLISHED_INTERNAL_LINK等、block_id,target_page_id,target_page_title）。確認後同じrevisionでallow_broken_links=trueを送信。確認後も全検証を再実施。一括対象に含まれるリンク先は公開後の状態で判断。不正画像・フォーム・公開slug競合は確認で回避不可。

PUB-04：本文なし、200 `{"success":true,"page_id":101,"status":"unpublished","unpublished_at":"2026-12-02T02:00:00Z"}`。初回未公開ならnever_published/nullを返す案。停止済みは既存停止日時維持。PUB-05：公開時slugのみ参照、rootは現在の最古ページが公開中の場合のみ表示。編集slugへの変更は再公開まで反映されない。公開用JSONはHTMLに安全に埋め込み、編集APIを呼ばない。URLはAPIでは相対パス、UIのコピーは実際のオリジンを付けた絶対URL。

## 7. フォーム契約

F-01：公開時のslugを使う（rootからの送信も同じ）。CSRF有効、公開世代キーを照合し公開済み定義のみで検証。例：
```json
{"publication_key":"374d5821-2795-4720-bcff-b074bbdce89e","answers":{"field-name":"テスト利用者","field-email":"test@example.com","field-category":"option-01","field-interests":["option-02"],"field-count":0}}
```
実際のキーはフォームに存在する安定ID。未知項目・未知選択肢・型不正・必須欠落は422。古い公開世代409 FORM_VERSION_CONFLICT、停止中や不明フォーム404。201 `{"success":true,"message":"送信しました。"}`。公開停止/再公開との競合は同じロック規則。入力の再試行・二重押下対策、レート制限は1IP/サイト毎分10回を暫定案。冪等キー未確定。回答をログや公開JSONに含めない。

F-02：page=1、per_page=20（最大100案）、page_id/form_keyで絞込。submitted_at,id降順。本文を含めない。
```json
{"data":[{"id":801,"site_id":123,"page_id":103,"page_title":"お問い合わせ","form_key":"9d263732-7815-4bc7-963f-4ecab7381210","form_name":"お問い合わせ","submitted_at":"2026-12-02T03:00:00Z"}],"current_page":1,"per_page":20,"total":1,"last_page":1}
```
F-03は同じ基本項目＋`form_schema`（回答時fields/options）、`answers` を返す。現在のフォーム定義で再解釈しない。page_id=nullでも過去のページ名を表示。F-04 → `{"success":true,"deleted_id":801}`、F-05 `{"submission_ids":[801,802]}` → `{"success":true,"deleted_count":2}`。物理削除案、全件の所属・存在を検証し全件ロールバック。回答のキャッシュ禁止。

## 8. エラーコードとUI処理

| HTTP | code | 対応 |
|---|---|---|
| 400 | BAD_REQUEST | JSON構文等不正 |
| 401 | UNAUTHENTICATED | 未保存保護・再ログイン案内 |
| 403 | FORBIDDEN | 所有者以外・操作不可 |
| 404 | NOT_FOUND / PUBLIC_PAGE_NOT_FOUND / FORM_NOT_FOUND | 不存在・非公開、一般側は詳細非開示 |
| 405 | METHOD_NOT_ALLOWED | 廃止・不正メソッド |
| 409 | REVISION_CONFLICT | 保存停止、最新取得確認 |
| 409 | PAGE_IS_PUBLISHED / SITE_HAS_PUBLISHED_PAGES | 公開停止案内 |
| 409 | PUBLISHED_SLUG_CONFLICT | slug修正・再公開案内 |
| 409 | PUBLISH_CONFIRMATION_REQUIRED / COPY_CONFIRMATION_REQUIRED | 警告確認・再送 |
| 409 | FORM_VERSION_CONFLICT | 再読み込み案内 |
| 413 | PAYLOAD_TOO_LARGE | 受信上限超過（非JSONの場合あり） |
| 415 | UNSUPPORTED_MEDIA_TYPE | リクエスト形式不正 |
| 419 | CSRF_TOKEN_MISMATCH | セッション・CSRF再取得 |
| 422 | VALIDATION_ERROR / SCHEMA_VERSION_UNSUPPORTED / SLUG_DUPLICATE | 項目別エラー |
| 422 | BLOCK_LIMIT_EXCEEDED / INVALID_BLOCK_TYPE / INVALID_PARENT / CIRCULAR_REFERENCE / CONTAINER_DEPTH_EXCEEDED / DUPLICATE_LAYOUT_ROLE | ブロック検証 |
| 422 | INVALID_IMAGE_REFERENCE / IMAGE_TOO_LARGE / INVALID_IMAGE_TYPE | 画像検証 |
| 422 | INVALID_FORM_DEFINITION / FORM_FIELD_LIMIT_EXCEEDED / FORM_VALIDATION_ERROR | フォーム検証 |
| 429 | RATE_LIMIT_EXCEEDED | 送信間隔を空ける |
| 500 / 503 | INTERNAL_SERVER_ERROR / SERVICE_UNAVAILABLE | 編集を保持、再試行案内 |

通信途絶は処理成功か不明なため無条件再送・成功表示をしない。各APIでPolicy・トランザクション・入力検証を行い、本番レスポンスにSQLやスタックトレースを出さない。API一覧・テストはPostgreSQL環境で統合確認する。
