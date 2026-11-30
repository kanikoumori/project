# Saiton

## プロジェクト概要

Saitonは、卒業研究として開発するノーコードWeb制作CMSです。

利用者がプログラミングの知識を必要とせず、
ブラウザ上でWebサイトの制作・編集・保存・公開を
行えることを目的としています。

## 主な機能

- ユーザー認証・アカウント管理
- サイト・複数ページ管理
- ブロック単位のWebサイト編集
- コンテナによるレイアウト管理
- PC・スマートフォン向け表示設定
- 手動保存・自動保存
- Undo / Redo
- プレビュー
- 画像・リンク管理
- ヘッダー・フッターの共通要素コピー
- ページ単位の公開・公開停止
- フォーム制作・回答管理

上記は完成時の機能範囲です。
実装済み機能と実装予定機能は
[開発状況](docs/project-status.md)を参照してください。

## 使用技術

| 分類 | 技術 |
|---|---|
| バックエンド | PHP 8.4.27（統一方針） |
| フレームワーク | Laravel 12 |
| 認証 | Laravel Breeze |
| データベース | PostgreSQL 16 |
| テンプレート | Blade |
| フロントエンド | HTML / CSS / Vanilla JavaScript |
| ビルド | Node.js / npm / Vite |
| バージョン管理 | Git / GitHub |
| デプロイ | Render |
| 開発環境 | VS Code |

PHP 8.4.27はMacで動作確認済み。
WindowsおよびRenderの適用状況は別途確認する。
依存ライブラリのバージョンはlockファイルを正本とする。

## 開発体制

| 担当 | 責任範囲 |
|---|---|
| PG① | エディタ・フロントエンド・共通描画 |
| PG② | DB・API・ダッシュボード・公開・回答管理 |
| テスト担当 | 品質管理・受入テスト・進捗管理 |

詳細は[引き継ぎ計画](docs/handover.md)を参照。

## ディレクトリ構成

```text
project/
├── app/          アプリケーション本体
├── bootstrap/    Laravel起動・設定
├── config/       アプリケーション設定
├── database/     DB・マイグレーション
├── docs/         設計・開発管理資料
├── public/       公開ファイル
├── resources/    Blade・JavaScript・CSS
├── routes/       ルーティング
├── storage/      アプリケーションデータ
└── tests/        テスト
```

## 環境構築

### 1. リポジトリ取得

新規環境のみ実行する。

```bash
git clone https://github.com/kanikoumori/project.git
cd project
git switch develop
git pull --ff-only origin develop
```

### 2. 開発環境の確認

```bash
php -v
composer --version
node -v
npm -v
```

### 3. 依存ライブラリのインストール

```bash
composer install
npm ci
```

### 4. 環境変数の設定

.envが存在しない新規環境のみ実行する。

```bash
cp .env.example .env
php artisan key:generate
```

PostgreSQLの接続情報を.envに設定する。
既存環境の.envやAPP_KEYを上書きしない。

### 5. データベース

接続先が開発用DBであることを確認してから実行する。

```bash
php artisan migrate:status
php artisan migrate
```

### 6. アプリケーションの起動

ターミナル1：

```bash
php artisan serve
```

ターミナル2：

```bash
npm run dev
```

ブラウザから http://127.0.0.1:8000 にアクセスする。

### 7. 動作確認

テスト用DBが本番DBから分離されていることを確認する。

```bash
composer check-platform-reqs
php artisan test
npm run build
```

## 開発ルール

- mainへの直接pushは禁止。
- Markdownのみの変更はdevelopで直接作業・push可能。
- プログラムの変更はfeature/fixブランチで作業する。
- Pull Requestを通じてdevelopへ統合する。
- .env、vendor、node_modulesはコミットしない。
- 本番DBでmigrate:freshを実行しない。

詳細は[Git運用規約](docs/git-rules.md)を参照。

## 開発ドキュメント

資料の入口は[開発ドキュメント一覧](docs/README.md)。

| 資料 | 内容 |
|---|---|
| [requirements](docs/requirements.md) | 機能要件・完成条件 |
| [handover](docs/handover.md) | 開発体制・引き継ぎ |
| [wbs-schedule](docs/wbs-schedule.md) | 工数・開発日程 |
| [database-design](docs/database-design.md) | DB設計 |
| [block-json-design](docs/block-json-design.md) | ブロックJSON設計 |
| [api-design](docs/api-design.md) | API設計 |
| [publish-design](docs/publish-design.md) | 公開処理設計 |
| [ui-design](docs/ui-design.md) | UI設計 |
| [decision-register](docs/decision-register.md) | 決定事項・未承認事項 |
| [test-plan](docs/test-plan.md) | テスト計画 |
| [project-status](docs/project-status.md) | 開発状況 |

## デプロイ

Renderを使用する。
mainへのPull Requestのマージを経てリリースする。

詳細は[デプロイ手順](docs/deployment.md)を参照。

## 変更履歴

[CHANGELOG.md](CHANGELOG.md)
