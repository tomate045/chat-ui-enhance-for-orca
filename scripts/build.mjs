// Chat UI Enhance ビルドスクリプト（外部依存なし）
// src/ 配下の機能別モジュールを単一 IIFE の assets/chat-ui-enhance.js へ決定論的に結合する。
//   node scripts/build.mjs          -> assets/chat-ui-enhance.js を生成
//   node scripts/build.mjs --check  -> 生成結果と既存ファイルが一致するか検証
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import createResources from '../src/resources.js'
import mountPrefs from '../src/prefs.js'
import createCommon from '../src/common.js'
import mountEdit from '../src/edit-rewrite.js'
import mountHistory from '../src/left-column.js'
import mountSearch from '../src/vault-search.js'
import mountNewChat from '../src/new-chat.js'
import mountGlobalTabs from '../src/global-tabs.js'
import mountUsage from '../src/usage.js'
import mountBoot from '../src/boot.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_FILE = path.join(ROOT, 'assets', 'chat-ui-enhance.js')

export const SCRIPT_VERSION = '2026-12-20.11'

const MODULES = [createResources, mountPrefs, createCommon, mountEdit, mountHistory, mountSearch, mountNewChat, mountGlobalTabs, mountUsage, mountBoot]

export function renderBundle() {
  const header = [
    '// Chat UI Enhance — UI Module Loader 経由で Orca の画面に読み込まれるスクリプト。',
    '// このファイルは scripts/build.mjs により src/ 配下のモジュールから生成されます。直接編集せず src/ を編集してください。',
    '//   0. プラグイン設定の同期（設定画面で各機能をオン・オフ）',
    '//   3. 自分のメッセージを書き換えてやり直す鉛筆ボタン（送信した時点で巻き戻しを確定する。Claude・Codex のみ）',
    '//   4. 左の一覧に、閉じた会話・ホバークイック操作・会話専用メニューを並べる',
    '//   5. 下の使用量表示を、ラベル・メーター・%・残り時間の形に整える',
    '//   7. 起動直後に使用量を 1 回取り直す（Orca が起動時に Codex の使用量を取り損ねるため）',
    '//   8. 左カラムのセッション検索に SQLite の日本語部分一致を加える',
    '//   9. 左上とワークツリー行から新しいチャットを開く',
    '//  10. プロジェクトを跨いで開いている会話をタブバーに一覧表示する',
    '(() => {',
    '  let dispose',
    '  const __cueStop = () => { dispose?.(); dispose = null }',
    '  const __cueRun = (moduleContext) => {',
    '  __cueStop()',
    '  window.__cue?.dispose?.()',
    '  const resources = createResources()',
    '  const errors = []',
    '  const recordError = (scope, error) => {',
    '    const entry = {',
    '      at: Date.now(),',
    "      scope: String(scope || 'unknown'),",
    "      message: String(error?.message || error || ''),",
    "      stack: typeof error?.stack === 'string' ? error.stack : '',",
    '    }',
    '    errors.push(entry)',
    '    if (errors.length > 20) errors.shift()',
    '    return entry',
    '  }',
    '  const instance = { toast: window.__cue?.toast, errors, recordError }',
    '  window.__cue = instance',
    '  dispose = instance.dispose = () => {',
    '    if (resources.signal.aborted) return',
    "    try { resources.dispose() } catch (error) { recordError('resources.dispose', error); console.error('[CUE] resources.dispose', error) }",
    "    for (const key of ['globalTabs', 'newChat', 'vaultSearch', 'usage', 'history', 'edit', 'prefs']) {",
    "      try { instance[key]?.stop?.() } catch (error) { recordError('stop:' + key, error); console.error('[CUE] stop', key, error) }",
    '    }',
    "    try { instance.stopUpdateCheck?.() } catch (error) { recordError('stopUpdateCheck', error); console.error('[CUE] stopUpdateCheck', error) }",
    '    if (window.__cue === instance) delete window.__cue',
    '  }',
    `  const VERSION = '${SCRIPT_VERSION}'`,
    '',
    '  // 画面の body ができてから動かす（このファイルは <head> の中で読み込まれるため、最初は body がない）',
    "  const whenReady = (fn) => (document.body ? fn() : document.addEventListener('DOMContentLoaded', fn, { once: true, signal: resources.signal }))",
    '',
  ].join('\n')

  // Each module is a standalone factory. All dependencies enter through its context.
  const parts = MODULES.map(fn => fn.toString().replace(/\r\n/g, '\n'))

  const footer = [
    '  const context = { features: instance, resources, moduleContext, VERSION, whenReady, recordError }',
    '  try {',
    '    Object.assign(context, mountPrefs(context))',
    '    Object.assign(context, createCommon(context))',
    '    for (const mount of [mountEdit, mountHistory, mountSearch, mountNewChat, mountGlobalTabs, mountUsage, mountBoot]) mount(context)',
    "  } catch (error) { recordError('mount', error); instance.dispose(); throw error }",
    '  }',
    '  if (window.UIModuleLoader?.register) {',
    "    window.UIModuleLoader.register({ id: 'chat-ui-enhance', mount: __cueRun, unmount: __cueStop })",
    '  } else {',
    '    __cueRun()',
    '  }',
    '})()',
    '',
  ].join('\n')
  return header + parts.join('\n') + '\n' + footer
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkOnly = process.argv.includes('--check')
  const built = renderBundle()
  if (checkOnly) {
    const existing = fs.existsSync(OUT_FILE)
      ? fs.readFileSync(OUT_FILE, 'utf8').replace(/\r\n/g, '\n')
      : ''
    if (existing !== built) {
      console.error('assets/chat-ui-enhance.js is out of sync with src/. Run `node scripts/build.mjs`.')
      process.exit(1)
    }
    console.log(`ok: assets/chat-ui-enhance.js matches src/ (${SCRIPT_VERSION})`)
  } else {
    fs.writeFileSync(OUT_FILE, built, 'utf8')
    console.log(`built: ${OUT_FILE} (${built.length} chars, VERSION=${SCRIPT_VERSION})`)
  }
}
