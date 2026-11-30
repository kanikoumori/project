# Worktree・ファイル管理規約

2026-11-30 更新

## 目的

開発担当者ごとの変更範囲と共有ファイルを明確にし、
GitHub上での競合や無断変更を防止する。

担当範囲はhandover.mdを基準とする。
未承認の担当変更は開発開始時に合意する。

## 1. PG①：エディタ・フロントエンド

主な管理対象：

- resources/js/editor/
- resources/js/autosave/
- resources/js/preview/
- resources/views/editor/
- resources/views/preview/
- resources/css/editor/

主な責任：

- ブロック追加・編集・削除・並べ替え
- Serializer・Renderer・PropertyManager
- Undo / Redo・自動保存
- コンテナ・レスポンシブ設定
- エディタ内ページ切替
- フォーム編集UI
- プレビュー・共通描画

## 2. PG②：バックエンド・管理画面

主な管理対象：

- app/Http/Controllers/
- app/Http/Requests/
- app/Models/
- app/Policies/
- database/migrations/
- database/seeders/
- resources/views/dashboard/
- resources/views/pages/
- resources/js/dashboard/
- resources/css/dashboard/

公開関連のView・JavaScript・CSSも担当する。
新規ファイルの配置はAPI・UI設計を基準とする。

主な責任：

- DB設計・マイグレーション
- API・認証・所有者認可
- サイト・ページ管理
- 保存・競合制御
- 画像管理
- 公開・公開停止
- フォーム回答保存・回答管理
- Render・バックアップ

## 3. テスト担当

主な管理対象：

- tests/
- docs/project-status.md
- docs/test-plan.md
- 開発管理台帳
- テスト結果・証跡

主な責任：

- 既存機能の回帰テスト
- API正常系・異常系テスト
- 認可・セキュリティ確認
- PostgreSQL上の動作確認
- PC・スマートフォン表示確認
- 受入テスト
- 不具合・進捗管理
- リリース判定資料

各PGも担当機能の自動テストを作成する。

## 4. 共有ファイル

| ファイル・領域 | 管理方法 |
|---|---|
| routes/web.php | PG①窓口案・PG②内容確認 |
| routes/api.php（存在する場合） | 両PGで確認 |
| BlockController | PG②管理案 |
| database/migrations/ | PG②管理・事前共有 |
| composer.json / composer.lock | 共同確認 |
| package.json / package-lock.json | 共同確認 |
| vite.config.js | 共同確認 |
| .env.example | 共同確認 |
| 共通Renderer・JSON契約 | 両PGでレビュー |
| 共通CSS・Blade | 編集前に共有 |
| docs/ | 各資料担当者・共同レビュー |

担当変更案は12月2日に確認する。

## 5. Git運用

Markdownのみの変更はdevelopで直接作業・push可能。

それ以外の変更は原則として
feature/fixブランチからPRを作成する。

mainへの直接pushは禁止する。

詳細はgit-rules.mdを参照。

## 6. Git管理外・自動生成ファイル

- .env
- vendor/
- node_modules/
- storage/framework/
- bootstrap/cache/
- public/build/

秘密情報および実行環境固有の生成物は
不用意にコミットしない。
実際の管理対象は.gitignoreとgit ls-filesで確認する。

## 7. ディレクトリ構成の確認

最新のファイル構成はGitの管理情報を正本とする。

```bash
git ls-files app database resources routes tests docs
```

詳細ツリーを固定的に掲載せず、
現在のリポジトリから確認する。

## 関連資料

- [引き継ぎ計画](handover.md)
- [Git運用規約](git-rules.md)
- [コーディング規約](coding-rules.md)
- [API設計](api-design.md)
- [UI設計](ui-design.md)
