# Database Design v4.1

2026-11-30｜実装前レビュー案（確定機能仕様に準拠）

## 1. 基準と方針

Laravel 12 / PostgreSQL 16。既存5テーブルを維持し3テーブルを追加する。Laravel標準のsessions、cache、jobs等は省略。以前の調査で現行マイグレーションと旧v3.1設計書の差異を確認したため、実装の基準はマイグレーション。PR #100は前回確認時developに統合済み（parent_id、settings）。新規マイグレーションを追加し、適用済みファイルを変更しない。

```mermaid
erDiagram
 USERS ||--o{ SITES : owns
 SITES ||--o{ PAGES : contains
 PAGES ||--o{ BLOCKS : contains
 BLOCKS o|--o{ BLOCKS : parent
 PAGES ||--o{ PAGE_HISTORIES : histories
 PAGES ||--o| PAGE_PUBLICATIONS : publication
 SITES ||--o{ IMAGES : owns
 SITES ||--o{ FORM_SUBMISSIONS : owns
 PAGES o|--o{ FORM_SUBMISSIONS : submitted_from
```

PK=主キー、FK=外部キー、UQ=一意、NN=NOT NULL。型はPostgreSQLでの論理定義。既存timestamp/nullable設定はマイグレーションを確認して維持する。

## 2. テーブル・カラム

### users（既存）
| カラム | 型 | 制約 |
|---|---|---|
| id | bigint | PK |
| name | varchar(255) | NN |
| email | varchar(255) | NN・UQ |
| email_verified_at | timestamp | NULL可 |
| password | varchar(255) | NN |
| remember_token | varchar(100) | NULL可 |
| created_at, updated_at | timestamp | 既存維持 |

### sites（既存）
| カラム | 型 | 制約・初期値 |
|---|---|---|
| id | bigint | PK |
| user_id | bigint | NN、FK users、CASCADE |
| title | varchar(255) | NN |
| description | text | NULL可 |
| slug | varchar(255) | NN、UQ(user_id, slug) |
| status | varchar(255) | NN、draft、既存用途を維持（demo等） |
| created_at, updated_at | timestamp | 既存維持 |

サイト公開状態は有効な公開ページ数から算出し、statusを公開判定に使用しない。

### pages（既存＋revision）
| カラム | 型 | 制約・初期値 |
|---|---|---|
| id | bigint | PK |
| site_id | bigint | NN、FK sites、CASCADE |
| title | varchar(255) | NN |
| slug | varchar(255) | NN、UQ(site_id,slug) |
| sort_order | integer | NN、0 |
| is_home | boolean | NN、false（自動設定） |
| status | varchar(255) | NN、draft、互換維持 |
| revision | bigint | NN、0、CHECK >=0（新規） |
| created_at, updated_at | timestamp | 既存維持 |

追加制約案：UQ(site_id,id)、部分一意 `CREATE UNIQUE INDEX pages_one_home_per_site ON pages(site_id) WHERE is_home = true;`。サイトをロックし、最初のページにis_homeを付ける。削除時はcreated_at昇順、同日時id昇順で最古の残存ページを昇格。既存NULL日時の扱いは移行時に確認（NULLS LAST、idで補完を推奨）。クライアントからis_home/statusは変更不可。

### blocks（既存＋PR #100）
| カラム | 型 | 制約・初期値 |
|---|---|---|
| id | bigint | PK |
| page_id | bigint | NN、FK pages、CASCADE |
| parent_id | bigint | NULL可、親コンテナ |
| type | varchar(255) | NN、10種類の許可リスト |
| data | json | 既存NULL可、新保存はobject |
| settings | json | 既存NULL可、新保存はobject |
| sort_order | integer | NN、0 |
| created_at, updated_at | timestamp | 既存維持 |

追加制約案（PR #100の単純FKを置換するマイグレーション）：
```sql
ALTER TABLE blocks ADD UNIQUE (page_id,id);
ALTER TABLE blocks ADD FOREIGN KEY (page_id,parent_id)
  REFERENCES blocks(page_id,id) ON DELETE CASCADE;
ALTER TABLE blocks ADD CHECK (parent_id IS NULL OR parent_id <> id);
CREATE UNIQUE INDEX blocks_unique_layout_role
  ON blocks(page_id,(settings->>'role'))
  WHERE type='container' AND settings->>'role' IN ('header','footer');
CREATE INDEX blocks_parent_order_index ON blocks(page_id,parent_id,sort_order);
```
既存FKの実際の制約名・削除動作を確認してから追加。親の型・循環・5階層・200個・兄弟順序の重複・先頭/末尾固定はアプリケーション側で検証。親移動中のCASCADE誤削除を避けるため、保持する子の参照を付け替えてから不要な親を削除する。一意制約に触れる旧roleは先に解除する。`UNIQUE(page_id,sort_order)` は異なるコンテナ内で同じ番号を利用するため設定しない。

### page_histories（既存）
| カラム | 型 | 制約 |
|---|---|---|
| id | bigint | PK |
| page_id | bigint | NN、FK pages、CASCADE |
| version_number | integer | NN、UQ(page_id,version_number) |
| snapshot | json | NN |
| created_at, updated_at | timestamp | 既存維持 |

revisionとversion_numberは別概念。通常の自動保存では履歴テーブルへ新規世代を追加しない。DB履歴のデータは維持し、復元APIは前回確認時無効化済み。旧履歴APIは利用箇所と復元互換性を確認して停止・整理する。

### page_publications（新規）
| カラム | 型 | 制約・用途 |
|---|---|---|
| id | bigint | PK |
| site_id | bigint | NN、複合FK |
| page_id | bigint | NN、UQ、複合FK |
| published_slug | varchar(255) | NN、公開時のslug |
| snapshot | jsonb | NN、公開用JSON |
| source_revision | bigint | NN、>=0 |
| publication_key | uuid | NN、UQ、再公開時新規発行 |
| published_at | timestamp | NN |
| unpublished_at | timestamp | NULL可、公開停止時刻 |
| created_at, updated_at | timestamp | NN |

```sql
ALTER TABLE page_publications ADD FOREIGN KEY (site_id,page_id)
 REFERENCES pages(site_id,id) ON DELETE CASCADE;
ALTER TABLE page_publications ADD CHECK (source_revision >= 0);
ALTER TABLE page_publications ADD CHECK (unpublished_at IS NULL OR unpublished_at >= published_at);
CREATE UNIQUE INDEX page_publications_active_slug
 ON page_publications(site_id,published_slug) WHERE unpublished_at IS NULL;
```
1ページ1行。公開中＝行が存在しunpublished_at IS NULL。停止中もsnapshot保持。`pages.status` や `sites.status` は新公開判定に使わない。停止中のslugを他ページが利用できる案を採用候補とする（競合時は再公開拒否）。`source_revision` は差分の目安で、内容の同一性判定ではない。

### images（新規）
| カラム | 型 | 制約 |
|---|---|---|
| id | bigint | PK |
| site_id | bigint | NN、FK sites、CASCADE |
| filename | varchar(255) | NN |
| mime_type | varchar(100) | NN、jpeg/png/gif/webp |
| file_size | bigint | NN、1〜5242880 |
| binary_data | bytea | NN、octet_lengthとfile_size一致 |
| created_at | timestamp | NN |

登録後の画像本体は不変。差し替えは新ID。重複登録は許可。コピーではID再利用。JSON内の画像IDは通常FKでは保証できないため、所属サイト・実在を保存時・公開時・取得時にサーバー検証。画像本体はサイト削除まで維持。サイト容量上限はRender実容量確認後に確定。

### form_submissions（新規）
| カラム | 型 | 制約 |
|---|---|---|
| id | bigint | PK |
| site_id | bigint | NN、FK sites、CASCADE |
| page_id | bigint | NULL可、FK pages、SET NULL |
| page_title | varchar(255) | NN、回答時点のページ名 |
| form_key | uuid | NN、フォーム識別 |
| form_name | varchar(255) | NN、回答時のフォーム名 |
| form_schema | jsonb | NN、回答時の項目定義 |
| answers | jsonb | NN、回答内容 |
| submitted_at | timestamp | NN |

page_idは削除時NULL、回答は維持。site_idの整合性をサーバーが公開ページから解決して保証する。forms/fieldsの専用テーブルは作らない。フォーム定義はblocks、公開定義はpage_publications。回答データは公開JSONに含めない。

## 3. インデックスとモデル

| テーブル | 追加・確認するインデックス |
|---|---|
| sites | (user_id, created_at) |
| pages | (site_id,sort_order)、(site_id,created_at,id)、home部分UQ |
| blocks | (page_id,parent_id,sort_order)、(parent_id)、role部分UQ |
| page_publications | page_id UQ、publication_key UQ、active slug部分UQ |
| images | (site_id) |
| form_submissions | (site_id,submitted_at)、(site_id,form_key,submitted_at)、(page_id) |
| page_histories | (page_id,version_number) 既存UQ |

Site hasMany Page/Image/FormSubmission。Page belongsTo Site、hasMany Block/PageHistory/FormSubmission、hasOne PagePublication。Block belongsTo Page、belongsTo parent、hasMany children。PagePublication belongsTo Page/Site。Image belongsTo Site。FormSubmission belongsTo Site/Page（nullable）。User hasMany Site。JSONは適切にcastし、空objectを[]としてAPI返却しない。Imageのbinary_dataを通常JSONから除外する。

## 4. 更新・削除・排他

- 変更系はサイト→ページID昇順→blocks→publications→関連データの順でロックを統一。サイト削除・公開・フォーム送信も同じ規約に従う。初期案はサイト単位直列化。認可・存在・revision・参照・制約はロック下で再検証。
- ページ情報/ブロックの保存、コピー先更新、トップ昇格はrevision+1。公開、停止、画像登録、フォーム受信ではrevisionを変えない。競合は409。保存失敗はロールバック。B-01のrevisionとblocksは同一時点の取得を保証（ロックまたは適切な分離レベル）。
- 公開中ページ・サイト削除禁止。公開停止済みページ削除でblocks・履歴・公開レコードをCASCADE、form_submissions.page_idをNULL、画像維持。サイト削除で所属全データ削除。アカウント削除によるCASCADEの迂回対策をレビュー（全公開停止後に許可する案）。
- 公開中slugの交換などは、最終状態を事前検証し、対象公開行をトランザクション内で一時的に非アクティブにしてから新状態に更新する案。失敗時は全件復元。

## 5. マイグレーション・移行順序

1. バックアップ・現在のmigration status・develop確認。PR #100の既存migrationを再作成しない。
2. pages.revisionを追加。is_homeの現存データを最古ルールに正規化し、部分UQ/複合UQを追加。
3. blocks親子関係・role・インデックスを追加。既存不整合を事前検出。
4. images、page_publications、form_submissionsを作成。
5. 旧data.styleをsettings.desktopへ、旧コンテナ設定をdesktopへ、画像Base64をimagesへ、ボタンURL/フォーム定義を新形式へ移行。再実行可能なArtisanコマンドを推奨。データ変換に失敗した行は保持し報告。新旧コードを混在させない切替計画を作る。
6. PostgreSQL上で制約、BYTEAバイナリ往復、ロールバック、既存データの再描画をテストしてから本番へ。`php artisan migrate:fresh` は本番禁止。

参考： https://github.com/kanikoumori/project/tree/develop/database/migrations 、https://github.com/kanikoumori/project/pull/100 。実DB適用状態は未確認。
