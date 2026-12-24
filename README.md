# Chat UI Enhance for Orca

Windows 版 Orca（1.4.274+）の左サイドバーとチャット画面を使いやすく整えるプラグインです。

![Chat UI Enhance](overview.png)

![新しいチャット画面](new-chat.png)

## 機能

- 左一覧：閉じた会話の表示、ピン留め、日付区切りと折りたたみ、アーカイブ・名前変更・削除、失敗・中断マークの既読非表示、日本語部分一致検索
- サブエージェント除外：Orca のサブエージェントは、タブを閉じると左一覧の通常履歴と「アーカイブ」の両方から除外されます（会話データは削除しません）
- 統合タブバー（任意）：タブバーに全プロジェクトの開いている会話を一覧表示（ドラッグ並び替え・タブ色分け・ホバー詳細・右クリック操作に対応）
- 新しいチャット：左上や見出しから開き、Orca 純正の入力欄で本文や添付ファイルを準備できます。既定エージェントでの即起動にも対応します。
- No Worktree Mode：新規ワークツリー作成を制限し、単一ワークツリーのプロジェクトをフラット表示
- チャット：自分の発言の編集・巻き戻し再送（Claude / Codex）、発言下アクションのホバー表示、使用量メーター表示

※ 各機能はプラグイン設定で個別に切り替えできます。日本語・英語 UI に対応（画面内 UI・通知は Orca の言語設定に自動追従、設定ラベルは日本語）。

UI Runtime の readUsageRows 対応版では、標準の使用量表示からメーターを自動生成します。従来の «CUE» 書式も利用できます。

## 前提プラグイン（v2.0.0 以降）

v2.0.0 から、複数 UI プラグインの競合を防ぐため以下の 2 つの基盤プラグインを前提としています。先にこの 2 つをインストール・有効化してください。

1. [UI Module Loader for Orca](https://github.com/tomate045/ui-module-loader-for-orca)
2. [UI Runtime for Orca](https://github.com/tomate045/ui-runtime-for-orca) 1.9.0 以上（1.x）。Chat UI Enhance 2.4.0 に更新する際は、先に UI Runtime を更新してください。

## インストール

- **Orca の設定画面から**: 「設定 → プラグイン → プラグインを追加」で以下の 3 つのリポジトリ URL を順に追加
  1. `https://github.com/tomate045/ui-module-loader-for-orca`
  2. `https://github.com/tomate045/ui-runtime-for-orca`
  3. `https://github.com/tomate045/chat-ui-enhance-for-orca`
- **CLI から**:

```powershell
orca plugin install https://github.com/tomate045/ui-module-loader-for-orca
orca plugin install https://github.com/tomate045/ui-runtime-for-orca
orca plugin install https://github.com/tomate045/chat-ui-enhance-for-orca
```

3 つすべてを有効化後、Orca を 1 回再起動してください。

## 元に戻す

- **Chat UI Enhance だけを外す場合**: プラグインを無効化／アンインストールして Orca を再起動してください（他の UI プラグインはそのまま動作します）。
- **Orca 本体の変更も含めてすべて元に戻す場合**: コマンドパレットで `UI Module Loader: 本体の変更を元に戻す` を実行し、Orca を再起動してください。

## ビルド

```powershell
node scripts/build.mjs
```

## ライセンス

[MIT](LICENSE)
