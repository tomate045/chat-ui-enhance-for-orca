// Chat UI Enhance — Orca の見た目と使い勝手の調整を、このプラグインだけで入れる・保つ。
// Orca の起動時にこのワーカーが一度だけ次を行う:
//   1. プラグインに同梱した assets（chat-ui-enhance.css / .js）を、Orca のインストール先（Orca.exe のあるフォルダ）の
//      chat-ui-enhance フォルダへコピーする（中身が同じなら何もしない）
//   2. 画面の入口 index.html に、そのフォルダを相対パスで読み込む 1 行が入っているか確かめ、なければ当てる
//      （Orca を更新すると index.html もフォルダも消えるので、次の起動で自動的に入れ直される）
//   3. 何かしたときは「再起動で反映」をステータスバーで知らせる
//   4. No Worktree Mode が有効、または対象プロジェクトが制限対象なら新規ワークツリーの作成を拒否する
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '6'
const MARK = `data-cue="${VERSION}"`
const ASSETS = ['chat-ui-enhance.css', 'chat-ui-enhance.js']
const SRC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets')

// Orca のインストール先（Orca.exe のあるフォルダ）
export function orcaDir() {
  const exe = path.dirname(process.execPath)
  if (fs.existsSync(path.join(exe, 'resources', 'app.asar.unpacked'))) return exe
  return path.join(process.env.LOCALAPPDATA || '', 'Programs', 'orca')
}
export const indexPath = (dir) => path.join(dir, 'resources', 'app.asar.unpacked', 'out', 'renderer', 'index.html')

// index.html は resources/app.asar/out/renderer/ にあるものとして読まれるので、4 つ上がインストール先
function block(version) {
  return Buffer.from(`<link rel="stylesheet" id="cue-css-file" href="../../../../chat-ui-enhance/chat-ui-enhance.css"><script data-cue="${version}" src="../../../../chat-ui-enhance/chat-ui-enhance.js"></script>`, 'utf8')
}

// 旧名（orcajp）で当てた index.html とバックアップを見分けて、新しい名前へ移すためだけに残す
const LEGACY = 'orca' + 'jp'
function legacyBlock(version) {
  return Buffer.from(`<link rel="stylesheet" id="${LEGACY}-css-file" href="../../../../chat-ui-enhance/chat-ui-enhance.css"><script data-${LEGACY}="${version}" src="../../../../chat-ui-enhance/chat-ui-enhance.js"></script>`, 'utf8')
}
const PATCHES = [
  { marker: /data-cue="(\d+)"/, block },
  { marker: new RegExp(`data-${LEGACY}="(\\d+)"`), block: legacyBlock },
]
const isPatched = (buf) => PATCHES.some((p) => p.marker.test(buf.toString('latin1')))
const backupPath = (index) => index + '.cue-orig'
const legacyBackupPath = (index) => index + `.${LEGACY}-orig`
// 今あるバックアップ（新しい名前を優先）
const existingBackup = (index) => [backupPath(index), legacyBackupPath(index)].find((p) => fs.existsSync(p)) || null

function writeAtomic(to, data, tmpSuffix = '.tmp') {
  const tmp = to + tmpSuffix
  fs.writeFileSync(tmp, data)
  try {
    fs.renameSync(tmp, to)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

// 同梱の assets をインストール先へコピーする。コピーしたら true
// インストール先のほうが新しい（スクリプトの VERSION が同梱より後）ときは上書きしない（その場で直した版を戻さないため）
const versionOf = (buf) => (/const VERSION = '([^']+)'/.exec(buf.toString('utf8')) || [])[1] || ''
export function syncAssets(dir, srcDir = SRC_DIR) {
  const dest = path.join(dir, 'chat-ui-enhance')
  fs.mkdirSync(dest, { recursive: true })
  const srcJs = fs.readFileSync(path.join(srcDir, 'chat-ui-enhance.js'))
  const destJs = path.join(dest, 'chat-ui-enhance.js')
  if (fs.existsSync(destJs)) {
    const have = versionOf(fs.readFileSync(destJs)), ship = versionOf(srcJs)
    if (have && have.localeCompare(ship, 'en', { numeric: true }) > 0) return false
  }
  let copied = false
  const revisions = { version: versionOf(srcJs) }
  for (const name of ASSETS) {
    const to = path.join(dest, name)
    const data = name.endsWith('.js') ? srcJs : fs.readFileSync(path.join(srcDir, name))
    revisions[name.endsWith('.js') ? 'js' : 'css'] = createHash('sha256').update(data).digest('hex').slice(0, 16)
    if (fs.existsSync(to) && fs.readFileSync(to).equals(data)) continue
    fs.mkdirSync(path.dirname(to), { recursive: true })
    writeAtomic(to, data)
    copied = true
  }
  // Publish after both assets are committed so the renderer cannot see a partial update.
  const revisionPath = path.join(dest, 'asset-revisions.js')
  // 旧名で動いている画面にも新しい版を読み込ませる（読み込まれた新しい版が旧名の処理を止める）
  const revisionSource = Buffer.from(`(window.__cue || window.__${LEGACY})?.receiveAssetVersions?.(${JSON.stringify(revisions)});\n`)
  if (!fs.existsSync(revisionPath) || !fs.readFileSync(revisionPath).equals(revisionSource)) {
    writeAtomic(revisionPath, revisionSource)
  }
  for (const stale of ['antigravity-usage', 'antigravity-icon.png']) {
    const stalePath = path.join(dest, stale)
    if (fs.existsSync(stalePath)) {
      try { fs.rmSync(stalePath, { recursive: true, force: true }) } catch {}
    }
  }
  return copied
}

// <head> 内の行頭の空白をちょうど need バイト削る（Electron は app.asar の目録のサイズで読むため、サイズを変えられない）
export function stripHeadIndent(buf, need) {
  const s = buf.toString('latin1')
  const headOpen = /<head(?:\s[^>]*)?>/i.exec(s)
  const headClose = /<\/head>/i.exec(s)
  if (!headOpen || !headClose || headClose.index < headOpen.index) return null
  const h0 = headOpen.index, h1 = headClose.index
  const lines = s.slice(h0, h1).split('\n')
  let avail = 0
  for (const l of lines.slice(1)) avail += l.length - l.replace(/^[ \t]+/, '').length
  if (avail < need) return null
  const out = [lines[0]]
  for (const l of lines.slice(1)) {
    const indent = l.length - l.replace(/^[ \t]+/, '').length
    const cut = Math.min(indent, need)
    need -= cut
    out.push(l.slice(cut))
  }
  return Buffer.from(s.slice(0, h0) + out.join('\n') + s.slice(h1), 'latin1')
}

function renderPatchedIndex(orig, version, make = block) {
  const ins = make(version)
  const trimmed = stripHeadIndent(orig, ins.length)
  if (!trimmed) return null
  const closeMatch = /<\/head>/i.exec(trimmed.toString('latin1'))
  if (!closeMatch) return null
  const at = closeMatch.index
  return Buffer.concat([trimmed.subarray(0, at), ins, trimmed.subarray(at)])
}

function matchesBackup(current, backup) {
  const s = current.toString('latin1')
  return PATCHES.some(({ marker, block: make }) => {
    const m = marker.exec(s)
    return Boolean(m && renderPatchedIndex(backup, m[1], make)?.equals(current))
  })
}

export function ensurePatched(index) {
  const cur = fs.readFileSync(index)
  if (cur.includes(MARK)) return 'ok'
  const bak = backupPath(index)
  const foundBak = existingBackup(index)
  const alreadyPatched = isPatched(cur)
  let orig = cur
  if (alreadyPatched) {
    if (!foundBak) return 'no-original'
    orig = fs.readFileSync(foundBak)
    if (isPatched(orig) || !matchesBackup(cur, orig)) return 'backup-mismatch'
  }
  const next = renderPatchedIndex(orig, VERSION)
  if (!next) return 'no-room'
  if (next.length !== orig.length) return 'size-mismatch'
  if (!alreadyPatched || foundBak !== bak) writeAtomic(bak, orig)
  writeAtomic(index, next, '.cue-tmp')
  if (foundBak && foundBak !== bak) fs.unlinkSync(foundBak)
  return 'patched'
}

// Orca 本体への変更を安全に元に戻す（index.html のバックアップ復元 + chat-ui-enhance フォルダ削除）
export function restoreOrca(dir) {
  const index = indexPath(dir)
  const assetsDir = path.join(dir, 'chat-ui-enhance')
  let changed = false

  if (!fs.existsSync(index)) return 'index-missing'
  const cur = fs.readFileSync(index)
  if (isPatched(cur)) {
    const bak = existingBackup(index)
    if (!bak) return 'backup-missing'
    const orig = fs.readFileSync(bak)
    if (isPatched(orig)) return 'backup-invalid'
    if (orig.length !== cur.length) return 'size-mismatch'
    if (!matchesBackup(cur, orig)) return 'backup-mismatch'
    writeAtomic(index, orig, '.cue-tmp')
    changed = true
  }
  for (const bak of [backupPath(index), legacyBackupPath(index)]) {
    if (fs.existsSync(bak)) {
      fs.unlinkSync(bak)
      changed = true
    }
  }
  if (fs.lstatSync(assetsDir, { throwIfNoEntry: false })?.isDirectory()) {
    for (const asset of [...ASSETS, 'asset-revisions.js']) {
      const file = path.join(assetsDir, asset)
      const info = fs.lstatSync(file, { throwIfNoEntry: false })
      if (!info || info.isDirectory()) continue
      fs.unlinkSync(file)
      changed = true
    }
    if (!fs.readdirSync(assetsDir).length) fs.rmdirSync(assetsDir)
  }
  return changed ? 'restored' : 'already-clean'
}

// お知らせは Orca のステータスバーに出す（クリックで閉じる）。
// 当て直した直後の画面にはまだ Chat UI Enhance のスクリプトが入っていないため、画面の中に出せるのはここだけ。
async function showNotice(orca, text, tooltip) {
  const item = { id: 'notice', text, tooltip, tone: 'warning', visible: true }
  try { await orca.host.call('statusBar.update', item) }
  catch { await orca.host.call('statusBar.update', { ...item, tone: 'neutral' }).catch(() => {}) }
}

const escapeSearchLike = (text) => text.replace(/[\\%_]/g, '\\$&')
const normalizeSearchPath = (value) => {
  const path = value.trim().replace(/\\/g, '/')
  return path.replace(/\/+$/, '').toLowerCase() || (path.startsWith('/') ? '/' : '')
}

function orcaDataDir() {
  let config = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  if (process.platform === 'darwin') config = path.join(os.homedir(), 'Library', 'Application Support')
  if (process.platform === 'linux') config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(config, 'orca')
}

function searchDbPath() {
  return path.join(orcaDataDir(), 'ai-vault', 'session-search.sqlite')
}

function orchestrationDbPath() {
  return path.join(orcaDataDir(), 'orchestration.db')
}

export function listOrchestrationWorkerSessionIds(options = {}) {
  let db
  try {
    const DatabaseSync = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync
    const dbPath = options.dbPath ?? orchestrationDbPath()
    if (!DatabaseSync || !fs.existsSync(dbPath)) return { ok: false, sessionIds: [] }
    db = new DatabaseSync(dbPath, { readOnly: true })
    const rows = db.prepare(`SELECT DISTINCT process_incarnation, pane_key FROM worker_terminal_resources
      WHERE process_incarnation LIKE 'structured:%' OR pane_key LIKE 'structured-agent-session-%'`).all()
    const sessionIds = new Set()
    for (const { process_incarnation, pane_key } of rows) {
      const fromProcess = /^structured:([^:\s]+)$/.exec(process_incarnation)?.[1]
      const fromPane = /^structured-agent-session-([^:\s]+):/.exec(pane_key)?.[1]
      if (fromProcess) sessionIds.add(fromProcess)
      if (fromPane) sessionIds.add(fromPane)
    }
    return { ok: true, sessionIds: [...sessionIds] }
  } catch {
    return { ok: false, sessionIds: [] }
  } finally {
    try { db?.close() } catch {}
  }
}

function searchSnippet(text, tokens) {
  const compact = text.replace(/[\s\u3000]+/g, ' ').trim()
  // SQLite LOWER folds ASCII only. Preserve offsets for all other characters.
  const folded = compact.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
  const positions = tokens.map((token) => folded.indexOf(token)).filter((index) => index >= 0)
  const first = positions.length ? Math.min(...positions) : 0
  let start = Math.max(0, first - 45)
  let end = Math.min(compact.length, first + Math.max(65, ...tokens.map((token) => token.length)))
  if (/[\udc00-\udfff]/.test(compact.charAt(start))) start--
  if (/[\udc00-\udfff]/.test(compact.charAt(end))) end++
  return (start ? '…' : '') + compact.slice(start, end).trim() + (end < compact.length ? '…' : '')
}

export function searchCjkSessions(args, options = {}) {
  const query = typeof args?.query === 'string' ? args.query.trim().slice(0, 200) : ''
  const tokens = [...new Set(query.split(/[\s\u3000]+/).filter(Boolean)
    .map((token) => token.replace(/[A-Z]/g, (letter) => letter.toLowerCase())))].slice(0, 8)
    .sort((a, b) => b.length - a.length)
  if (!tokens.length) return { ok: true, hits: [] }

  let db
  try {
    const DatabaseSync = process.getBuiltinModule?.('node:sqlite')?.DatabaseSync
    if (!DatabaseSync) return { ok: false, hits: [], reason: 'sqlite-unavailable' }
    const dbPath = options.dbPath ?? searchDbPath()
    if (!fs.existsSync(dbPath)) return { ok: false, hits: [], reason: 'db-missing' }
    db = new DatabaseSync(dbPath, { readOnly: true })
    db.exec('PRAGMA temp_store = MEMORY')

    const strings = (values) => Array.isArray(values) ? values.filter((value) => typeof value === 'string' && value.trim()) : []
    const scopePaths = [...new Set(strings(args.scopePaths).map(normalizeSearchPath))]
    const agents = [...new Set(strings(args.agents))]
    const limit = Number.isFinite(args.limit) ? Math.min(100, Math.max(1, Math.trunc(args.limit))) : 50
    const terms = tokens.map((_, index) => '$term' + index)
    const termBindings = Object.fromEntries(terms.map((key, index) => [key, '%' + escapeSearchLike(tokens[index]) + '%']))
    const bindings = { ...termBindings }
    const fullMask = (1 << terms.length) - 1
    const fields = ['c0', 'c1', 'c2', 'c3']
    // A separator absent from every token prevents a LIKE from crossing field boundaries.
    const separator = Array.from({ length: 201 }, (_, index) => String.fromCharCode(0xe000 + index))
      .find((value) => !query.includes(value))
    const messageText = "LOWER(concat_ws('" + separator + "', " +
      fields.map((field) => 'SUBSTR(f.' + field + ', 1)').join(', ') + '))'
    const like = (field, term) => field + " LIKE LOWER(" + term + ") ESCAPE '\\'"
    const mask = terms.map((term, index) => {
      const literal = '$literal' + index
      bindings[literal] = tokens[index]
      return '(CASE WHEN INSTR(text_blob, CAST(' + literal + ' AS BLOB)) = 0 THEN 0 WHEN ' +
        like('text', term) + ' THEN ' + (1 << index) + ' ELSE 0 END)'
    }).join(' + ')
    const allTerms = terms.map((_, index) => 'MAX(mask & ' + (1 << index) + ') > 0').join(' AND ')
    const predicates = []
    if (agents.length) {
      bindings.$agents = JSON.stringify(agents)
      predicates.push('agent IN (SELECT value FROM json_each($agents))')
    }
    if (scopePaths.length) {
      bindings.$paths = JSON.stringify(scopePaths.map((cwd) => [cwd, escapeSearchLike(cwd === '/' ? '' : cwd) + '/%']))
      db.function('cue_search_path_key', { deterministic: true }, (value) =>
        typeof value === 'string' ? normalizeSearchPath(value) : null)
      predicates.push("EXISTS (SELECT 1 FROM json_each($paths) WHERE cue_search_path_key(cwd_key)" +
        " = (value ->> 0) OR cue_search_path_key(cwd_key) LIKE (value ->> 1) ESCAPE '\\')")
    }
    if (tokens.length >= 4 && tokens[1].length > 1) {
      // The index on messages.session_row_id lets each candidate stop scanning at its first anchor hit.
      for (const index of [0, 1]) {
        const literal = '$literal' + index
        const includes = (text) => 'INSTR(CAST(LOWER(' + text + ') AS BLOB), CAST(' + literal + ' AS BLOB)) > 0'
        predicates.push('(' + includes('s.title') + ' OR EXISTS (SELECT 1 FROM messages m ' +
          'JOIN messages_fts_content f ON f.id = m.id WHERE m.session_row_id = s.id AND (' +
          fields.map((field) => includes('f.' + field)).join(' OR ') + ')))')
      }
    }

    // A bit per term keeps the AND at session level while retaining whole-message matches.
    const rows = db.prepare([
      'WITH candidates AS MATERIALIZED (SELECT * FROM sessions s',
      predicates.length ? 'WHERE ' + predicates.join(' AND ') : '',
      '), text_rows AS MATERIALIZED (',
      'SELECT id AS sid, 1 AS is_title, LOWER(title) AS text FROM candidates',
      'UNION ALL',
      'SELECT m.session_row_id, 0, ' + messageText,
      'FROM candidates s JOIN messages m ON m.session_row_id = s.id JOIN messages_fts_content f ON f.id = m.id',
      '), matches AS MATERIALIZED (',
      'SELECT sid, is_title, ' + mask + ' AS mask FROM (SELECT *, CAST(text AS BLOB) AS text_blob FROM text_rows)',
      '), scores AS (',
      'SELECT sid, MAX(CASE WHEN mask = ' + fullMask + ' THEN 2 + is_title ELSE is_title END) AS score',
      'FROM matches WHERE mask > 0 GROUP BY sid HAVING ' + allTerms,
      '), ranked AS (',
      'SELECT s.*, MAX(scores.score) OVER (PARTITION BY s.agent, s.session_id) AS score,',
      'FIRST_VALUE(s.id) OVER best_match AS matched_id, FIRST_VALUE(s.title) OVER best_match AS matched_title,',
      'ROW_NUMBER() OVER (PARTITION BY s.agent, s.session_id',
      'ORDER BY s.updated_at DESC, s.id DESC) AS duplicate_rank',
      'FROM candidates s LEFT JOIN scores ON s.id = scores.sid',
      'WINDOW best_match AS (PARTITION BY s.agent, s.session_id ORDER BY scores.score DESC, s.updated_at DESC, s.id DESC)',
      ') SELECT * FROM ranked WHERE duplicate_rank = 1 AND score IS NOT NULL',
      'ORDER BY score DESC, updated_at DESC, id DESC LIMIT $limit',
    ].join('\n')).all({ ...bindings, $limit: limit })

    const roles = ['user', 'assistant', 'tool', 'identifiers']
    const snippets = rows.length ? fields.map((field, index) => ({
      role: roles[index],
      query: db.prepare([
        'SELECT f.' + field + ' AS text FROM messages m JOIN messages_fts_content f ON f.id = m.id',
        'WHERE m.session_row_id = $id AND (' + terms.map((term) => like('LOWER(f.' + field + ')', term)).join(' OR ') + ')',
        'ORDER BY m.id LIMIT 1',
      ].join('\n')),
    })) : []
    return { ok: true, hits: rows.map((row) => {
      let text = row.matched_title
      let matchedIn = 'title'
      for (const { role, query } of snippets) {
        const match = query.get({ ...termBindings, $id: row.matched_id })
        if (!match) continue
        text = match.text
        matchedIn = role
        break
      }
      return {
        agent: row.agent, sessionId: row.session_id, filePath: row.file_path, title: row.title,
        cwd: row.cwd, branch: row.branch, updatedAt: row.updated_at, messageCount: row.message_count,
        resumeCommand: row.resume_command, snippet: searchSnippet(text, tokens), matchedIn, score: row.score,
      }
    }) }
  } catch {
    return { ok: false, hits: [], reason: 'db-error' }
  } finally {
    db?.close()
  }
}

const NO_WORKTREE_SETTING = 'enableNoWorktreeMode'
const LEGACY_NO_WORKTREE_SETTING = 'noWorktreeMode'
const BLOCKED_PROJECTS_KEY = 'noWorktree.blockedProjects'
const ALLOWED_PROJECTS_KEY = 'noWorktree.allowedProjects'

function isJaLocale(locale) {
  const raw = locale ?? (process.env.LC_ALL || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || '')
  return /^ja\b/i.test(String(raw).trim())
}
const msg = (ja, en, locale) => (isJaLocale(locale) ? ja : en)
const worktreesBlockedReason = (locale) => msg(
  'このプロジェクトでは新規ワークツリーの作成を制限しています。解除はプラグイン設定またはコマンド「このプロジェクトのワークツリー作成を切り替え」から行えます。',
  'New worktrees are blocked in this project. Change this in plugin settings or via "Chat UI Enhance: Toggle worktrees in this project".',
  locale,
)

function toStringIds(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((item) => typeof item === 'string' && item.length > 0))]
}

async function readNoWorktreeMode(orca) {
  const current = await orca.settings?.get?.(NO_WORKTREE_SETTING)
  if (typeof current === 'boolean') return current
  const legacy = await orca.settings?.get?.(LEGACY_NO_WORKTREE_SETTING)
  if (typeof legacy === 'boolean') return legacy
  return true
}

export async function isWorktreeBlocked(orca, projectId) {
  if (typeof projectId !== 'string' || !projectId) return false
  const [mode, blocked, allowed] = await Promise.all([
    readNoWorktreeMode(orca),
    orca.storage?.get?.(BLOCKED_PROJECTS_KEY),
    orca.storage?.get?.(ALLOWED_PROJECTS_KEY),
  ])
  if (mode === true) return !toStringIds(allowed).includes(projectId)
  return toStringIds(blocked).includes(projectId)
}

export async function handleWorktreeCreateBefore(orca, event, next) {
  if (event?.kind === 'worktree' && await isWorktreeBlocked(orca, event.projectId)) {
    return { deny: worktreesBlockedReason() }
  }
  return next(event)
}

async function resolveActiveGitProject(orca) {
  const context = await orca.host.call('workspace.readContext', {})
  if (!context?.workspaceId) return null
  const [workspaceReply, projectReply] = await Promise.all([
    orca.host.call('workspace.list', {}),
    orca.host.call('project.list', {}),
  ])
  const workspace = (workspaceReply?.workspaces || []).find((item) => item.id === context.workspaceId)
  if (!workspace?.projectId) return null
  const project = (projectReply?.projects || []).find((item) => item.id === workspace.projectId && item.kind === 'git')
  if (!project) return null
  return { id: project.id, name: project.name || project.id }
}

export async function toggleProjectWorktrees(orca, options = {}) {
  const project = await resolveActiveGitProject(orca)
  if (!project) return msg('Git プロジェクトを開いてから実行してください。', 'Open a Git project first.', options.locale)
  const modeOn = await readNoWorktreeMode(orca)
  const key = modeOn ? ALLOWED_PROJECTS_KEY : BLOCKED_PROJECTS_KEY
  const current = toStringIds(await orca.storage.get(key))
  const exists = current.includes(project.id)
  const nextList = exists ? current.filter((id) => id !== project.id) : [...current, project.id]
  await orca.storage.set(key, nextList)
  const blocked = modeOn === exists
  return blocked
    ? `${project.name}: ${msg('新しいワークツリーの作成を制限しました', 'new worktrees blocked', options.locale)}`
    : `${project.name}: ${msg('新しいワークツリーの作成を許可しました', 'new worktrees allowed', options.locale)}`
}

const COMPAT_FINGERPRINT_KEY = 'compat.okAssetsFingerprint'
const AUTO_RESTORE_SETTING = 'autoRestoreOnCompatFailure'
const CRITICAL_COMPAT_TOKENS = [
  'launchAgentInNewTabWithOutcome',
  'agentSession.modelCatalog',
  'agentSession.subscribeAvailability',
  'unifiedTabsByWorktree',
  'nativeChatSessionOptions',
  'disabledTuiAgents',
  'data-sidebar-content-shell',
  'data-sidebar-projects-list',
  'data-worktree-id',
  'data-worktree-card-surface',
  'data-repo-header-id',
  'data-compact-agent-list',
  'data-orca-status-bar',
  'data-native-chat-root',
  'data-native-chat-rewind-item',
  'data-tab-group-strip-id',
  'data-app-rail-item',
]

export function checkOrcaCompat(dir, options = {}) {
  const assetsDir = path.join(dir, 'resources', 'app.asar.unpacked', 'out', 'renderer', 'assets')
  if (!fs.existsSync(assetsDir)) return { ok: true, skipped: true, fingerprint: '', missing: [] }
  const files = fs.readdirSync(assetsDir).filter((name) => name.endsWith('.js') || name.endsWith('.css')).sort()
  if (!files.length) return { ok: true, skipped: true, fingerprint: '', missing: [] }
  const fingerprint = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 16)
  if (options.previousFingerprint && options.previousFingerprint === fingerprint) {
    return { ok: true, skipped: true, fingerprint, missing: [] }
  }
  const remaining = new Set(CRITICAL_COMPAT_TOKENS)
  for (const name of files) {
    if (!remaining.size) break
    let text
    try { text = fs.readFileSync(path.join(assetsDir, name), 'utf8') } catch { continue }
    for (const token of remaining) {
      if (text.includes(token)) remaining.delete(token)
    }
  }
  return { ok: remaining.size === 0, skipped: false, fingerprint, missing: [...remaining] }
}

export default async function activate(orca) {
  try {
    const current = await orca.settings?.get?.(NO_WORKTREE_SETTING)
    if (current === undefined) {
      const legacy = await orca.settings?.get?.(LEGACY_NO_WORKTREE_SETTING)
      if (typeof legacy === 'boolean') await orca.settings?.set?.(NO_WORKTREE_SETTING, legacy)
    }
  } catch {}
  orca.hooks.on('workspace.create.before', (event, next) => handleWorktreeCreateBefore(orca, event, next))
  orca.commands.register('toggle-project-worktrees', async () => {
    const result = await toggleProjectWorktrees(orca)
    await showNotice(orca, 'Chat UI Enhance: ' + result, msg('クリックで閉じる', 'Click to dismiss'))
    return result
  })
  orca.commands.register('search-cjk-sessions', async (args) => {
    if (args?.op === 'worktree-policy') {
      const [blocked, allowed] = await Promise.all([
        orca.storage.get(BLOCKED_PROJECTS_KEY),
        orca.storage.get(ALLOWED_PROJECTS_KEY),
      ])
      return { blocked: toStringIds(blocked), allowed: toStringIds(allowed) }
    }
    return args?.op === 'list-worker-sessions' ? listOrchestrationWorkerSessionIds(args) : searchCjkSessions(args)
  })
  orca.commands.register('dismiss-notice', () => orca.host.call('statusBar.update', { id: 'notice', visible: false }).catch(() => {}))
  orca.commands.register('restore-orca', async () => {
    let status
    try {
      status = restoreOrca(orcaDir())
    } catch (e) {
      status = 'error: ' + (e && e.message ? e.message : String(e))
    }
    orca.log(`chat-ui-enhance restore: ${status}`)
    if (status === 'restored') {
      await showNotice(orca, msg('Chat UI Enhance: 元に戻しました（再起動で反映）', 'Chat UI Enhance: Restored (restart to apply)'),
        msg('プラグインを無効化してから Orca を再起動してください。', 'Disable the plugin, then restart Orca.'))
    } else if (status === 'already-clean') {
      await showNotice(orca, msg('Chat UI Enhance: 元に戻す変更はありません', 'Chat UI Enhance: Nothing to restore'), msg('クリックで閉じる', 'Click to dismiss'))
    } else {
      const detail = status === 'backup-mismatch' ? msg('現在の index.html がバックアップと一致しません。', 'Current index.html does not match the backup.') : status
      await showNotice(orca, msg('Chat UI Enhance: 元に戻せませんでした', 'Chat UI Enhance: Restore failed'), detail)
    }
  })
  let result = 'skipped', copied = false, restoreStatus = null, autoRestore = true
  let compat = { ok: true, skipped: true, fingerprint: '', missing: [] }
  try {
    const dir = orcaDir()
    const autoRestoreSetting = await orca.settings?.get?.(AUTO_RESTORE_SETTING).catch(() => undefined)
    autoRestore = autoRestoreSetting !== false && process.env.CUE_NO_AUTO_RESTORE !== '1'
    const prevFp = await orca.storage?.get?.(COMPAT_FINGERPRINT_KEY).catch(() => null)
    compat = checkOrcaCompat(dir, { previousFingerprint: typeof prevFp === 'string' ? prevFp : '' })
    if (!compat.ok && autoRestore) {
      restoreStatus = restoreOrca(dir)
    } else {
      copied = syncAssets(dir)
      result = ensurePatched(indexPath(dir))
      if (compat.ok && !compat.skipped && compat.fingerprint) {
        await orca.storage?.set?.(COMPAT_FINGERPRINT_KEY, compat.fingerprint).catch(() => {})
      }
    }
  } catch (e) {
    result = 'error: ' + (e && e.message ? e.message : String(e))
  }
  orca.log(`chat-ui-enhance: ${result}${copied ? ' (assets updated)' : ''}${!compat.ok ? ` (compat missing: ${compat.missing.join(', ')}; autoRestore=${autoRestore}; restore=${restoreStatus})` : ''}`)
  if (!compat.ok) {
    const missingList = compat.missing.slice(0, 5).join(', ') + (compat.missing.length > 5 ? ` (+${compat.missing.length - 5})` : '')
    if (!autoRestore) {
      await showNotice(orca,
        msg('Chat UI Enhance: Orca 更新との非互換を検知しました（自動復元オフ）',
          'Chat UI Enhance: Incompatible Orca update detected (auto-restore off)'),
        msg(`未検出: ${missingList}。クリックで閉じる`, `Missing: ${missingList}. Click to dismiss`))
    } else if (restoreStatus === 'restored') {
      await showNotice(orca,
        msg('Chat UI Enhance: Orca 更新との非互換を検知したため標準へ戻しました（再起動で反映）',
          'Chat UI Enhance: Incompatible Orca update detected; restored default UI (restart to apply)'),
        msg(`未検出: ${missingList}。左下の歯車から Orca を再起動してください。`,
          `Missing: ${missingList}. Restart Orca from Settings.`))
    } else if (restoreStatus === 'already-clean') {
      await showNotice(orca,
        msg('Chat UI Enhance: Orca 更新との非互換を検知したため標準のまま起動しています',
          'Chat UI Enhance: Incompatible Orca update detected; using default UI'),
        msg(`未検出: ${missingList}。クリックで閉じる`, `Missing: ${missingList}. Click to dismiss`))
    } else {
      await showNotice(orca,
        msg('Chat UI Enhance: 非互換を検知しました（自動復元に失敗）',
          'Chat UI Enhance: Incompatible Orca update detected (auto-restore failed)'),
        msg(`理由: ${restoreStatus} / 未検出: ${missingList}。クリックで閉じる`,
          `Reason: ${restoreStatus} / Missing: ${missingList}. Click to dismiss`))
    }
  } else if (result === 'patched') {
    await showNotice(orca, msg('Chat UI Enhance: 再起動で反映', 'Chat UI Enhance: Restart to apply'),
      msg('左下の歯車から Orca を再起動してください。', 'Restart Orca from the Settings button at the bottom left.'))
  } else if (result !== 'ok') {
    await showNotice(orca, msg('Chat UI Enhance: 入れられませんでした', 'Chat UI Enhance: Could not apply'),
      msg(`理由: ${result}。Orca を管理者権限が必要な場所に入れている場合は、ユーザー用の場所に入れ直してください。クリックで閉じる`,
        `Reason: ${result}. If Orca is installed in a location requiring admin rights, reinstall it in a user folder. Click to dismiss`))
  } else {
    await orca.host.call('statusBar.update', { id: 'notice', visible: false }).catch(() => {})
  }
}
