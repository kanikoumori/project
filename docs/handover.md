# 開発体制・引き継ぎ計画 v1.0

2026-11-30｜旧配布用。3名体制（PG①、PG②、テスト担当）。
2026-12-22｜現行の開発体制・担当再編を追記（WBS-R01）。

## 0. 現行の開発体制（2026-12-22）

PLおよびPG①〜④の5名体制。以下を現行の担当方針とし、第1〜7節は再編前の計画・履歴として保持する。旧担当・工数・日程の記載と相違する場合は [WBS-R01決議](decision-register.md#wbs-r01-担当再編2026-12-22) と [WBS](wbs-schedule.md) を優先する。

| 担当 | 現行の責任範囲 |
|---|---|
| PL | 全体管理・Git/統合管理・重要な承認 |
| PG① | PR #107追加対応（PG②と連携）、QA移行準備、必要な技術支援。正式QA移行は別途承認 |
| PG② | 既存バックエンド担当（DB・API等）を維持、PR #107追加対応および他PGとのAPI連携 |
| PG③ | 既存管理画面フロントエンド担当を維持 |
| PG④ | エディタ側フロントエンド主担当（P1-02、P1-04〜P1-11）。P1-03正式統合後のエディタ側技術管理を引き継ぐ方針 |

P1-12はPG④が開発側、PG①がQA側とする方針（QA正式移行は別途承認）。PG①からPG④への旧エディタ成果物・追加技術引継ぎは完了報告済みであり、合理的な理由のない再確認は不要。旧保存処理の重複取り込みを避け、PR #107追加対応および他担当者との共通ファイル編集を調整する。既存のGit運用規約・安全条件は維持する。

## 1. 責任範囲

| 領域 | 主担当 | 連携・レビュー |
|---|---|---|
| エディタ・操作・共通JS描画 | PG① | PG②が公開で利用、QA検証 |
| DB、モデル、Policy、API | PG② | PG①が契約確認、QA検証 |
| サイト/ページ/公開/回答管理画面 | PG② | PG①が共通UI調整、QA検証 |
| 共通JSON・移行・保存/公開競合 | 両PG（JS=①、PHP=②） | QAが互換性・並行操作検証 |
| 本番Render・バックアップ | PG② | QA確認、両PGレビュー |
| 受入・進捗・不具合・リリース判定 | テスト担当 | 両PGが修正、全員確認 |
| 発表資料・練習 | 全員 | 1/18〜22 |

## 2. PG①：着手順・成果物

1. P1-01〜03：developの基準確認、Serializer/Renderer/PropertyManagerを新JSONに統一、旧データ正規化、B-01/B-02のrevision・ID反映、Undo/Redo・自動保存・保存状態・競合処理。PG②の共通fixtures/モックを使用し、B-01の形式変更は同時統合。
2. P1-04：コンテナの縦横・余白・整列、5階層/200個、端末別編集・継承、ヘッダー先頭/フッター末尾固定。
3. P1-05〜08/11：ツールバープルダウンのページ管理、保存完了後の遷移、画像API、内部外部リンク、プレビュー、選択ページへの共通要素コピー。
4. P1-10/09：8種類のフォーム、最大30項目、2列半幅/全幅、安定識別子、編集/プレビューでは実送信禁止。ページ切替完成後に複数ページ選択公開を接続。

主な変更対象：`resources/js/editor/`（editor.js、serializers/BlockSerializer.js、renderers/BlockRenderer.js、managers/PropertyManager.js・HistoryManager.js・BlockManager.js、services/AutoSaveManager.js、blocks/ContainerBlock.js・FormBlock.js）、`resources/views/editor/`（toolbar、sidebar、canvas、property、index）、`resources/css/editor/`、`resources/views/preview/`、実際のpreview JSエントリ（最新ツリー確認）。新規共通Normalizer/StyleResolverは命名案。

成果物：10種の統一JSON、共有Renderer、エディタ内操作、PR・自動/手動テスト証跡。公開専用Rendererを別に複製しない。

## 3. PG②：着手順・成果物

1. P2-01〜04：環境確認、DB制約・revision・新規3テーブル、既存データ移行・バイナリ検証、共通エラー/所有者認可、新JSONの検証、B-01/B-02の保存経路統一。PG①へAPI例・fixturesを渡す。
2. P2-05〜07：サイト/ページCRUD、最古トップ・削除制限、画像登録と編集/公開用取得、内部リンクの公開URL解決。
3. P2-09：公開snapshot生成、個別/一括・再公開・停止、公開管理タブ・URLコピー、一般公開HTML（共有Renderer）、原子性・認可。
4. P2-08/10/11/12：共通要素コピー（全件rollback）、フォーム公開定義の検証・回答保存、一覧/詳細ダイアログ・個別/一括削除、ダッシュボード集計・解析非表示。Render反映・バックアップ・最終修正。

主な変更対象：`app/Http/Controllers/`（Site/Page/Block/Publish/PublicSite/Image/FormSubmission等）、`app/Models/`（PagePublication/Image/FormSubmission新設）、`app/Policies/`、`database/migrations/`、`bootstrap/app.php`（例外処理案）、`resources/views/dashboard/`・`pages/`・`public/`、`resources/js/dashboard/`・`public/`、`tests/Feature/`。公開側は編集APIに依存しない。

成果物：新規migration、API仕様とテスト、画面、公開URL、運用・復元手順、PRとQA証跡。BlockController管理をPG②へ変更する案は初日合意が必要。

## 4. テスト担当：着手順・成果物

T-01〜12をWBS参照。初日から既存回帰、仕様のテスト化、2ユーザー・複数サイトのテストデータ、API異常系を準備。各PRで単体テスト結果を確認し、統合後のdevelopで操作・認可・移行・端末・競合を実施。機能が未完成の場合はfixtures/テスト準備までとし、合格扱いにしない。S1/S2を優先してIssue化。最終はRender本番の受入、リリース判定、発表デモ手順確認。成果物はテスト台帳、再現可能な不具合報告、実績工数と進捗、受入判定。

## 5. ファイル管理とGit

| 変更対象 | 管理責任者 |
|---|---|
| resources/js/editor、views/editor、css/editor、preview | PG① |
| BlockRenderer / BlockSerializer / PropertyManager | PG①（共通契約変更は双方レビュー） |
| Controller / Model / Policy / migration | PG②（BlockController含む） |
| dashboard、pages、publicのviews/JS/CSS | PG② |
| routes/web.php | PG①を変更窓口、PG②がルート内容を提示・レビュー |
| vite.config.js、composer/packageとlock、.env.example、共通CSS | 事前に共同確認 |
| tests/ | 両PG、テスト担当は受入・証跡管理 |
| docs/ | 担当設計者、共同レビュー、進捗/受入はQA |

既存Gitルール優先。`main` への直接pushは禁止する。Markdown（.md）のみの変更は `develop` で直接作業・pushできる。それ以外の変更は原則PR経由とする。develop起点の機能別feature/fixブランチ→PR→レビュー→develop統合→QA→リリースPR main。新旧JSONの同時切替は小さなPRを統合ブランチで検証し、不整合のある中間状態をdevelopへ放置しない。共有ファイルは担当窓口が変更する。PR本文にはWBS ID、設計差分、migration/環境変更、テスト結果、スクリーンショット（UI）、QA手順、依存PR。ブランチ例：feature/block-json-v1、feature/api-revision、feature/image-storage、feature/page-publication、feature/editor-page-switch、feature/editor-form、feature/form-submission。既存PR #97の自由配置・ガイドは対象外、必要機能だけ選択検討。

進捗：Backlog→Ready→In Progress→Review→Testing→Done。PRマージだけでDoneにしない。担当・実績工数・残工数・ブロッカー・証跡を毎日更新。始業/終業各10分で共有。タスクが詰まったら、依存先への影響を早く通知する。

## 6. 開発開始チェック（12/2）

- 90分の合同確認：目標10分、DB/JSON15分、API15分、UI10分、担当10分、工数/期限15分、Git/QA10分、当日作業5分。
- 最新develop、mainとの差分、未統合PR、手元の未コミット変更を確認し基準SHAを記録。既存環境を破壊せず、個別開発DBで作業。
- PHP 8.4.27を統一候補（Macで確認済みとの前回記録、Windows/Renderは未確認）、Laravel 12はcomposer.lock、Node 24系/npmはlock、PostgreSQL 16。現行のREADMEより実際のロックファイルを優先。全員のバージョンとRenderの環境を記録。

```bash
git status
git fetch origin
git log -1 origin/develop
php -v
composer --version
node -v
npm -v
composer install
npm ci
php artisan migrate:status
# 開発DBを確認・必要ならバックアップしてから
php artisan migrate
php artisan route:list
php artisan test
npm run build
```

.envの秘密情報を共有/コミットしない。DB接続先を確認してからmigrationを実行。本番でmigrate:fresh禁止。テストDBは本番から分離。

### 追加要員の開発環境確認（2026/12/7）

- OS、PHP、Composer、Node.js、npm、PostgreSQL、Gitのバージョンを確認する。
- PHPのpdo_pgsql・pdo_sqliteドライバーを確認する。
- 最新developおよびローカル作業ブランチとの差分を確認する。
- 既存の未コミット変更、未pushコミットを無断で破棄しない。
- 通常開発時のDB接続方式がpgsqlであることを確認する。
- 実際のPostgreSQL接続先、サーバーバージョン、マイグレーション適用状況を確認する。
- 接続設定の確認手順は[ルートREADME](../README.md)を参照する。
- DB名は承認済みの個別開発DB名を使用する。
- 既存のLaravel自動テストではSQLite in-memoryを使用する。
- PostgreSQLの移行・制約・復元検証では独立検証DBを使用する。
- 既存.env、APP_KEY、DBの上書き・削除・移行は無断で行わない。
- composer setupおよびcomposer updateは今回の環境統一作業では実行しない。
- 開発環境に差異がある場合は管理者へ報告し、承認後に対応する。
- セキュリティパッチ適用保留方針を維持する。

環境確認結果および新体制の担当範囲を確認した後、正式な作業開始承認を受ける。

## 7. 配布時の確認・サインオフ

仕様確定事項はrequirementsとdecision-register参照。V01〜14を担当者がレビューし承認記録を残す。PG②の不足9時間を解消する稼働または再配分を決定。未承認の技術詳細・実働時間・実装状況は確定と扱わない。12/11時点で実績から残工数を再見積もりし、12/23に公開可能、1/8に全機能目標（追加稼働がない場合1/13）、1/15リリース判定、1/18〜22発表準備を守る。
