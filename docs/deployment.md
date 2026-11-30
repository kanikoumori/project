# Deployment Guide

## 目的

このドキュメントは本プロジェクトのデプロイ手順をまとめたものである。

本番環境は Render を使用する。

---

# 使用環境

## 開発環境

* Laravel 12
* PHP 8.4.27（統一方針。Renderを含む適用状況は確認する）
* PostgreSQL 16
* Node.js
* Vite

## 本番環境

* Render Web Service
* Render PostgreSQL
* GitHub

---

# デプロイ構成

```text
GitHub
  ↓
Render Web Service
  ↓
PostgreSQL
```

develop ブランチで開発を行い、安定版を main ブランチへ統合する。

Render は main ブランチをデプロイ対象とする。

---

# Render設定

## Web Service

Build Command

```bash
composer install --no-dev --optimize-autoloader
npm install
npm run build
```

Start Command

```bash
php artisan serve --host 0.0.0.0 --port $PORT
```

---

# 環境変数

Renderに以下を設定する。

```env
APP_NAME=CMS
APP_ENV=production
APP_DEBUG=false
APP_URL=https://xxxxx.onrender.com

LOG_CHANNEL=stack

DB_CONNECTION=pgsql
DB_HOST=xxxxx
DB_PORT=5432
DB_DATABASE=xxxxx
DB_USERNAME=xxxxx
DB_PASSWORD=xxxxx
```

※ 実際の値は Render が発行した内容を使用する。

---

# 初回デプロイ手順

## 1. mainブランチへ統合

developからmainへのPull Requestを作成し、レビュー・テスト後にマージする。mainへの直接pushは禁止する。

---

## 2. Renderへ接続

Render Dashboard

↓

New Web Service

↓

GitHub Repository選択

↓

対象Repositoryを選択

---

## 3. PostgreSQL作成

Render Dashboard

↓

New PostgreSQL

↓

Database作成

↓

接続情報取得

---

## 4. 環境変数設定

Render Dashboard

↓

Environment

↓

PostgreSQL接続情報を登録

---

## 5. migration実行

Render Shell または Render Consoleから

```bash
php artisan migrate --force
```

---

# 更新時デプロイ

Pull Requestを通じてmainへマージする。

自動デプロイが有効な場合、Renderがデプロイを実行する。

---

# デプロイ前確認

以下を確認する。

```bash
php artisan route:list
php artisan migrate:status
git status
```

本番DBのバックアップと接続先を確認する。

必要なマイグレーションは以下で適用する。

```bash
php artisan migrate --force
```

**本番DBでの `migrate:fresh` は禁止する。**

---

# トラブルシューティング

## APP_KEY エラー

Renderの環境変数APP_KEYが正しく設定されているか確認する。既存の本番APP_KEYを不用意に再生成しない。新規環境で未設定の場合のみ、安全に生成・設定する。

---

## migration エラー

状態確認

```bash
php artisan migrate:status
```

再実行

```bash
php artisan migrate --force
```

---

## 500エラー

Render Logs を確認する。

```text
Dashboard
↓
Logs
```

---

# 運用ルール

* 本番環境へ直接変更しない
* main ブランチのみデプロイ対象とする
* develop ブランチはデプロイしない
* .env をGitHubへpushしない
* DB接続情報を共有チャットへ貼らない
* migration変更時は必ずチームへ共有する

```
```
