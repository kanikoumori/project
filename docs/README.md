# Saiton 開発ドキュメント

基準日：2026-11-30｜配布版 v1.0
開発体制更新：2026-12-22｜PL・PG①〜④（5名体制）。現担当は [引き継ぎ計画](handover.md)・[WBS-R01決議](decision-register.md#wbs-r01-担当再編2026-12-22) を参照。

このディレクトリは卒業研究CMS Saitonの要件・設計・運用・開発管理資料の入口です。確定要件と実装前レビュー案を区別します。コードの実装状況は [project-status.md](project-status.md)、未承認事項は [decision-register.md](decision-register.md) を確認してください。

## 読む順番

1. [requirements.md](requirements.md)：全員が確認する確定要件・対象外・完成条件。
2. [handover.md](handover.md)／[wbs-schedule.md](wbs-schedule.md)：担当・工数・日程・初日の手順。
3. 詳細設計：担当領域の設計書を確認し、共有契約は両PGでレビュー。
4. [decision-register.md](decision-register.md)：未承認項目を実装前に確認。
5. [test-plan.md](test-plan.md) と管理台帳：作業実績・不具合・受入結果を記録。

## 資料一覧

| 分類 | 資料 | 主な管理担当（旧配布案。現担当は引き継ぎ計画参照） |
|---|---|---|
| 要件 | [requirements.md](requirements.md) | 全員承認 |
| 意思決定 | [decision-register.md](decision-register.md) | 全員承認・テスト担当記録 |
| DB | [database-design.md](database-design.md) | PG② |
| JSON | [block-json-design.md](block-json-design.md) | PG①・PG② |
| API | [api-design.md](api-design.md) | PG②・PG①レビュー |
| 公開処理 | [publish-design.md](publish-design.md) | PG② |
| UI | [ui-design.md](ui-design.md) | 両PG |
| API利用 | [frontend-api-guide.md](frontend-api-guide.md) | 両PG |
| 引き継ぎ | [handover.md](handover.md) | 全員確認 |
| 計画 | [wbs-schedule.md](wbs-schedule.md) | 全員確認 |
| 進捗 | [project-status.md](project-status.md) | テスト担当・共同確認 |
| 会議記録 | [meeting-log.md](meeting-log.md) | 会議参加者 |
| 品質 | [test-plan.md](test-plan.md) | テスト担当 |
| 運用 | [coding-rules.md](coding-rules.md)／[git-rules.md](git-rules.md)／[deployment.md](deployment.md)／[worktree.md](worktree.md) | 既存管理者・共同確認 |

## 管理台帳

以下のCSVは配置予定。Git運用規約の確認後に登録する。

- `management/wbs.csv`（配置予定）：タスク・依存関係・実績・状態。
- `management/schedule.csv`（配置予定）：日別作業計画。
- `management/acceptance-tests.csv`（配置予定）：ケース・期待結果・実施結果・証跡。

## 担当別の必読資料

- 全員：要件、引き継ぎ、WBS、決定事項、Git・コーディング規約。
- PL：全体管理・Git運用・決議・進捗資料。
- PG①：PR #107関連のJSON・API・関連テスト、QA移行準備用の要件・WBS・テスト計画。
- PG②：DB、API、公開処理、UI、デプロイ、関連テスト。
- PG③：管理画面UI、API、API利用ガイド、関連テスト。
- PG④：エディタのJSON、UI、API、API利用ガイド、関連テスト。

## 更新ルール

機能仕様はrequirementsとdecision-registerを基準にし、変更時は承認を得たうえで、影響する設計・テスト資料を整合させる。APIの正本はapi-design、JSONの正本はblock-json-design。ガイドはそれらを参照し、独自契約を作らない。WBSの日程と工数の変更はwbs-scheduleおよびCSVに反映する。実績はCSVを主に更新し、project-statusは節目と課題の要約に限定する。実装の履歴はリポジトリ直下のCHANGELOG.md、会議内容はmeeting-logに記録する。

mainへの直接pushは禁止する。Markdown（.md）のみの変更はdevelopで直接作業・pushできる。プログラムの変更はPR経由で統合する。運用資料の旧環境情報や旧担当割り振りは12/2のレビューで確認し、現行設計に更新する。本番DBで `migrate:fresh` を実行しない。環境構築は [ルートREADME](../README.md) と [引き継ぎ計画](handover.md) を参照するが、バージョンや手順に差異がある場合は実際のlockファイル・接続先・実行環境を確認する。
