# Chat UI Enhance

Windows 版 Orca（1.4.274+）の左サイドバーとチャット画面を使いやすく整えるプラグインです。

![Chat UI Enhance](overview.png)

![新しいチャット画面](new-chat.png)

## 機能

- 左一覧：閉じた会話の表示、ピン留め、日付区切り、アーカイブ・名前変更・削除、日本語部分一致検索
- 新しいチャット：左上・見出しから起動（既定エージェントでの即起動対応）
- No Worktree Mode：新規ワークツリー作成を制限し、単一ワークツリーのプロジェクトをフラット表示
- チャット：自分の発言の編集・巻き戻し再送（Claude / Codex）、使用量メーター表示

※ 各機能はプラグイン設定で個別に切り替えできます。日本語・英語 UI に対応（画面内 UI・通知は Orca の言語設定に自動追従、設定ラベルは日本語）。

## インストール

- **Orca の設定画面から**: 「設定 → プラグイン → プラグインを追加」でリポジトリ URL（`https://github.com/tomate045/orca-chat-ui-enhance`）を指定
- **CLI から**:

```powershell
orca plugin install https://github.com/tomate045/orca-chat-ui-enhance
```

有効化後、Orca を 1 回再起動してください。

## 元に戻す

無効化・削除の前に、コマンドパレットで `Chat UI Enhance: Orca 本体の変更を元に戻す` を実行し、Orca を再起動してください。

## ビルド

```powershell
node scripts/build.mjs
```

## ライセンス

[MIT](LICENSE)
