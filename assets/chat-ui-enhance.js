// Chat UI Enhance — UI Module Loader 経由で Orca の画面に読み込まれるスクリプト。
// このファイルは scripts/build.mjs により src/ 配下のモジュールから生成されます。直接編集せず src/ を編集してください。
//   0. プラグイン設定の同期（設定画面で各機能をオン・オフ）
//   3. 自分のメッセージを書き換えてやり直す鉛筆ボタン（送信した時点で巻き戻しを確定する。Claude・Codex のみ）
//   4. 左の一覧に、閉じた会話・ホバークイック操作・会話専用メニューを並べる
//   5. 下の使用量表示を、ラベル・メーター・%・残り時間の形に整える
//   7. 起動直後に使用量を 1 回取り直す（Orca が起動時に Codex の使用量を取り損ねるため）
//   8. 左カラムのセッション検索に SQLite の日本語部分一致を加える
//   9. 左上とワークツリー行から新しいチャットを開く
//  10. プロジェクトを跨いで開いている会話をタブバーに一覧表示する
(() => {
  let dispose
  const __cueStop = () => { dispose?.(); dispose = null }
  const __cueRun = (moduleContext) => {
  __cueStop()
  window.__cue?.dispose?.()
  const resources = createResources()
  const errors = []
  const recordError = (scope, error) => {
    const entry = {
      at: Date.now(),
      scope: String(scope || 'unknown'),
      message: String(error?.message || error || ''),
      stack: typeof error?.stack === 'string' ? error.stack : '',
    }
    errors.push(entry)
    if (errors.length > 20) errors.shift()
    return entry
  }
  const instance = { toast: window.__cue?.toast, errors, recordError }
  window.__cue = instance
  dispose = instance.dispose = () => {
    if (resources.signal.aborted) return
    try { resources.dispose() } catch (error) { recordError('resources.dispose', error); console.error('[CUE] resources.dispose', error) }
    for (const key of ['globalTabs', 'newChat', 'vaultSearch', 'usage', 'history', 'edit', 'prefs']) {
      try { instance[key]?.stop?.() } catch (error) { recordError('stop:' + key, error); console.error('[CUE] stop', key, error) }
    }
    try { instance.stopUpdateCheck?.() } catch (error) { recordError('stopUpdateCheck', error); console.error('[CUE] stopUpdateCheck', error) }
    if (window.__cue === instance) delete window.__cue
  }
  const VERSION = '2026-12-22.4'

  // 画面の body ができてから動かす（このファイルは <head> の中で読み込まれるため、最初は body がない）
  const whenReady = (fn) => (document.body ? fn() : document.addEventListener('DOMContentLoaded', fn, { once: true, signal: resources.signal }))
function createResources() {
  const owner = new AbortController()
  const { signal } = owner
  const timers = new Map()
  const frames = new Set()
  const observers = new Set()
  const children = new Set()

  function controller() {
    const child = new AbortController()
    if (signal.aborted) child.abort()
    else {
      children.add(child)
      child.signal.addEventListener('abort', () => children.delete(child), { once: true })
    }
    return child
  }
  function listen(target, type, fn, options = {}) {
    if (signal.aborted) return
    const opts = typeof options === 'boolean' ? { capture: options } : options
    target.addEventListener(type, fn, { ...opts, signal: opts.signal || signal })
  }
  function observer(fn) {
    const mo = new MutationObserver(records => { if (!signal.aborted) fn(records) })
    return {
      observe(target, options) {
        if (signal.aborted) return
        mo.observe(target, options)
        observers.add(mo)
      },
      disconnect() { observers.delete(mo); mo.disconnect() },
      takeRecords: () => mo.takeRecords(),
    }
  }
  function timeout(fn, ms, onStop) {
    if (signal.aborted) { onStop?.(); return null }
    const id = setTimeout(() => {
      timers.delete(id)
      if (!signal.aborted) fn()
    }, ms)
    timers.set(id, { kind: 'timeout', onStop })
    return id
  }
  function interval(fn, ms) {
    if (signal.aborted) return null
    const id = setInterval(() => { if (!signal.aborted) fn() }, ms)
    timers.set(id, { kind: 'interval' })
    return id
  }
  function clear(id) {
    const timer = timers.get(id)
    if (!timer) return
    timers.delete(id)
    if (timer.kind === 'interval') clearInterval(id)
    else clearTimeout(id)
  }
  function frame(fn) {
    if (signal.aborted) return null
    const id = requestAnimationFrame(time => {
      frames.delete(id)
      if (!signal.aborted) fn(time)
    })
    frames.add(id)
    return id
  }
  function cancelFrame(id) {
    if (frames.delete(id)) cancelAnimationFrame(id)
  }
  function dispose() {
    if (signal.aborted) return
    owner.abort()
    for (const child of children) child.abort()
    for (const mo of observers) mo.disconnect()
    observers.clear()
    for (const id of frames) cancelFrame(id)
    for (const [id, timer] of timers) { clear(id); timer.onStop?.() }
  }
  return { signal, controller, listen, observer, timeout, interval, clear, frame, cancelFrame, dispose }
}
function mountPrefs({
  features,
  moduleContext,
}) {
  // 0. プラグイン設定の同期（取得できない環境では各設定の既定値を使う）
  const PREF_DEFAULTS = {
    enableEditRewrite: true,
    enableLeftHistory: true,
    hideArchivedSessions: false,
    enableDateDividers: true,
    enableStatusDismiss: true,
    enableHoverActions: true,
    enableUsageFormat: true,
    enableJapaneseSearch: true,
    enableNewChatQuickLaunch: false,
    enableNoWorktreeMode: true,
    enableGlobalTabs: false,
  }
  {
    const DEFAULTS = PREF_DEFAULTS
    const PLUGIN_ID = 'chat-ui-enhance'
    const DEFAULT_PLUGIN_KEY = 'tomate045.chat-ui-enhance'
    const values = { ...DEFAULTS }
    const listeners = new Set()
    let prefsStopped = false, pendingSync = null
    const resolvedPluginKey = moduleContext?.pluginKey?.endsWith('.' + PLUGIN_ID)
      ? moduleContext.pluginKey
      : DEFAULT_PLUGIN_KEY
    const getPref = (key) => values[key] !== false
    const applyRootFlags = () => {
      document.documentElement?.classList.toggle('cue-no-hover-actions', !getPref('enableHoverActions'))
      document.documentElement?.classList.toggle('cue-global-tabs', getPref('enableGlobalTabs'))
    }
    const notifyPrefs = () => {
      applyRootFlags()
      for (const fn of listeners) { try { fn() } catch {} }
    }
    const readSettings = async () => {
      try {
        const raw = await window.UIRuntime.settings.get(resolvedPluginKey)
        return raw && typeof raw === 'object' ? raw : null
      } catch {
        return null
      }
    }
    const syncPrefs = () => {
      if (pendingSync) return pendingSync
      if (prefsStopped) return
      pendingSync = readSettings().then((raw) => {
        if (prefsStopped || !raw || typeof raw !== 'object') return
        let changed = false
        for (const key of Object.keys(DEFAULTS)) {
          const val = raw[key]
          const next = val === undefined ? DEFAULTS[key] : val === true
          if (values[key] !== next) { values[key] = next; changed = true }
        }
        if (changed) notifyPrefs()
      }).catch(() => {}).finally(() => { pendingSync = null })
      return pendingSync
    }
    let exceptions = { blocked: new Set(), allowed: new Set() }
    let pendingExceptions
    const syncExceptions = () => {
      const plugins = window.api?.plugins
      if (prefsStopped || !plugins?.invokeCommand) return
      if (pendingExceptions) return pendingExceptions
      pendingExceptions = Promise.resolve().then(async () => {
        if (!resolvedPluginKey || prefsStopped) return
        const reply = await window.UIRuntime.invoke(resolvedPluginKey, 'search-cjk-sessions', { op: 'worktree-policy' }, 1500)
        if (prefsStopped || !Array.isArray(reply?.blocked) || !Array.isArray(reply?.allowed)) return
        const next = { blocked: new Set(reply.blocked), allowed: new Set(reply.allowed) }
        if (Object.keys(next).some((key) => next[key].size !== exceptions[key].size ||
            [...next[key]].some((id) => !exceptions[key].has(id)))) {
          exceptions = next
          notifyPrefs()
        }
      }).catch(() => {}).finally(() => { pendingExceptions = null })
      return pendingExceptions
    }
    const unsubscribe = window.UIRuntime.settings.onRefresh(() => { void syncPrefs(); void syncExceptions() })
    applyRootFlags()
    const initialPrefs = syncPrefs()
    const initialExceptions = Promise.resolve(initialPrefs).then(syncExceptions)
    features.prefs = {
      get: getPref,
      pluginKey: () => resolvedPluginKey,
      sync: syncPrefs,
      ready: initialPrefs,
      exceptionsReady: initialExceptions,
      isProjectWorktreeBlocked: (id) => getPref('enableNoWorktreeMode') ? !exceptions.allowed.has(id) : exceptions.blocked.has(id),
      onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
      stop: () => {
        prefsStopped = true
        unsubscribe()
        listeners.clear()
        document.documentElement?.classList.remove('cue-no-hover-actions', 'cue-global-tabs')
      },
    }
  }
  const pref = (key) => {
    const val = features.prefs?.get?.(key)
    return typeof val === 'boolean' ? val : PREF_DEFAULTS[key] !== false
  }
  const onPrefChange = (fn) => features.prefs?.onChange?.(fn) || (() => {})
  return { pref, onPrefChange }
}
function createCommon({
  features,
  resources,
  pref,
}) {
  const sidebarSearchSelector = '[data-contextual-tour-target="sidebar-navigation"] button:has(> .lucide-search)'
  const sleep = (ms) => new Promise(resolve => resources.timeout(resolve, ms, resolve))
  const waitFor = async (check, timeoutMs, intervalMs = 80) => {
    const deadline = Date.now() + timeoutMs
    while (!resources.signal.aborted && Date.now() < deadline) {
      const value = check()
      if (value) return value
      await sleep(intervalMs)
    }
    return null
  }
  // Release input immediately. Only transient surfaces remain for the short visual exit.
  const exitAnimation = el => window.UIRuntime?.ui?.exitAnimation?.(el, '--cue-dur-quick')
  const dismiss = (el, after) => {
    if (window.UIRuntime?.ui?.dismiss) return window.UIRuntime.ui.dismiss(el, after, '--cue-dur-quick')
    el?.remove?.()
    after?.()
  }
  // CUE のワーカーへの問い合わせ。応答がなければ null
  const invokeWorker = async (args, isCurrent = () => true) => {
    const key = features.prefs?.pluginKey?.()
    if (!key || !isCurrent()) return null
    let timer
    try {
      return await Promise.race([
        window.UIRuntime.invoke(key, 'search-cjk-sessions', args, 3000),
        new Promise(resolve => { timer = resources.timeout(() => resolve(null), 3000, () => resolve(null)) }),
      ])
    } catch {
      return null
    } finally {
      resources.clear(timer)
    }
  }
  const notify = (options) => features.toast?.(options)

  // 動きの共通部品。配置は一度で確定し、前の見た目との差だけを translate で埋める（高さ・幅は動かさない）。
  // translate は transform と別の指定なので、仮想リストやドラッグの transform と干渉しない。
  const MOVE_EASE = 'cubic-bezier(.2, .8, .2, 1)'
  const motionMs = (name) => {
    if (typeof window.Element?.prototype?.animate !== 'function') return 0   // 動きを減らす設定では変数が 0 になる
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    const value = parseFloat(raw) || 0
    return raw.endsWith('ms') ? value : value * 1000
  }
  const moves = new WeakMap() // 要素 -> 進行中のアニメーション
  const motionOffset = (el) => {
    if (!moves.has(el)) return { x: 0, y: 0 }
    const [x, y] = getComputedStyle(el).translate.split(' ')
    return { x: parseFloat(x) || 0, y: parseFloat(y) || 0 }
  }
  const stopMove = (el) => { moves.get(el)?.cancel(); moves.delete(el) }
  const startMove = (el, keyframes, options) => {
    stopMove(el)
    const animation = el.animate(keyframes, { easing: MOVE_EASE, ...options })
    moves.set(el, animation)
    const done = () => { if (moves.get(el) === animation) moves.delete(el) }
    animation.finished.then(done, done)
  }
  const slideFrom = (el, x, y, duration = motionMs('--cue-dur-move')) => {
    if (!duration || (Math.abs(x) < .5 && Math.abs(y) < .5)) { stopMove(el); return }
    startMove(el, [{ translate: x + 'px ' + y + 'px' }, { translate: '0px 0px' }], { duration })
  }
  // 消えた要素の写しを元の場所に置き、短く薄くする。操作もフォーカスも受けない。
  const leaveGhost = (el, rect) => {
    const ghost = el.cloneNode(true)
    for (const node of [ghost, ...ghost.querySelectorAll('[id], [data-tab-id]')]) {
      node.removeAttribute('id')
      node.removeAttribute('data-tab-id')
    }
    ghost.setAttribute('aria-hidden', 'true')
    ghost.classList.add('cue-ghost')
    for (const [key, value] of Object.entries({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })) {
      ghost.style.setProperty(key, value + 'px', 'important')
    }
    document.body.append(ghost)
    dismiss(ghost)
  }
  // いまの並びを覚え、戻り値の関数を呼んだ時点の並びとの差を動かす。
  // origin を渡すとその要素からの相対位置で比べる（一覧ごと動いた分を二重に動かさない）。
  const trackMoves = (list, { origin = null, clip = null, changes = true, enterY = 0 } = {}) => {
    const duration = motionMs('--cue-dur-move')
    if (!duration) return () => {}
    const base = () => {
      const box = origin?.getBoundingClientRect()
      return { x: box?.left ?? 0, y: box?.top ?? 0 }
    }
    const measure = () => {
      const from = base()
      const found = new Map()
      for (const el of list()) {
        const rect = el.getBoundingClientRect()
        if (!rect.width && !rect.height) continue
        const offset = motionOffset(el)
        found.set(el, { x: rect.left - offset.x - from.x, y: rect.top - offset.y - from.y, rect })
      }
      return found
    }
    const before = measure()
    return () => {
      const after = measure()
      const view = clip?.getBoundingClientRect() ?? { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
      const shift = base()
      const visible = (x, y, { width, height }) => x + width > view.left && x < view.right && y + height > view.top && y < view.bottom
      const jobs = []
      for (const [el, now] of after) {
        const past = before.get(el)
        const x = now.x + shift.x, y = now.y + shift.y
        if (past) {
          const offset = motionOffset(el)
          const dx = past.x - now.x, dy = past.y - now.y
          if (Math.abs(dx) < .5 && Math.abs(dy) < .5) continue
          if (visible(x, y, now.rect) || visible(x + dx, y + dy, now.rect)) jobs.push(() => slideFrom(el, dx + offset.x, dy + offset.y, duration))
          else jobs.push(() => stopMove(el))
        } else if (changes && visible(x, y, now.rect)) {
          jobs.push(() => startMove(el, [{ offset: 0, opacity: 0, translate: '0px ' + enterY + 'px' }],
            { duration: motionMs('--cue-dur-panel'), delay: 40, fill: 'backwards' }))
        }
      }
      if (changes) {
        const gone = [...before].filter(([el, { rect }]) => !after.has(el) && rect.top >= view.top - 1 && rect.bottom <= view.bottom + 1 &&
          rect.left >= view.left - 1 && rect.right <= view.right + 1).slice(0, 20)
        for (const [el, { rect }] of gone) jobs.push(() => leaveGhost(el, rect))
      }
      for (const job of jobs) job()
    }
  }

  // 純正のタブを閉じる入口（Ctrl+W と同じ）。実行中・ピン留めの確認と後始末を純正に任せる。
  let tabCommands = null, tabCommandsLoading = null
  const loadTabCommands = () => {
    const loader = window.UIRuntime?.orca?.loadTabCommands
    if (tabCommands || tabCommandsLoading || typeof loader !== 'function') return
    tabCommandsLoading = Promise.resolve().then(() => loader()).then((res) => {
      if (typeof res?.dispatch === 'function') tabCommands = res
    }).catch(() => {}).finally(() => { tabCommandsLoading = null })
  }
  const closeTab = (worktreeId, tabId, { bulk = false } = {}) => {
    try {
      const command = { type: 'close', target: { kind: 'tab', worktreeId, tabId } }
      if (bulk) command.bulk = true
      if (tabCommands?.dispatch(command)) return true
    } catch (e) { console.warn('[Chat UI Enhance] native tab close failed:', e) }
    // 確認ダイアログを迂回しない。読み込み中のクリックも後から自動実行しない。
    loadTabCommands()
    notify({ title: t('タブを閉じられませんでした。再度お試しください', 'Could not close tab. Please try again.'), compact: true, autoCloseMs: 2500 })
    return false
  }

  // タブの部品。横断タブと新しいチャットのタブが同じものを使い、見た目・操作・状態表示を 1 か所で決める。
  const TAB_CLOSE_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>'
  const TAB_PIN_SVG = '<svg class="cue-gt-pin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>'
  // 純正タブの状態表示（client の AgentStatusIndicator）と同じ要素。回転は純正の agent-working-spinner に任せる。
  const SPINNER_HTML = '<span aria-hidden="true" data-agent-spinner="" class="agent-working-spinner"></span>'
  const BELL_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></svg>'
  const TAB_STATUS_LABEL = {
    working: ['作業中', 'Working'],
    monitoring: ['バックグラウンド作業を監視中', 'Monitoring background tasks'],
    permission: ['承認待ち', 'Needs approval'],
    unread: ['未読の完了', 'Unread agent completion'],
    failed: ['失敗', 'Failed'],
    interrupted: ['中断', 'Interrupted'],
    unconfirmed: ['確認できません', 'Couldn’t confirm'],
  }
  const TAB_STATUS_MARKUP = { working: SPINNER_HTML, unread: BELL_SVG }
  const createTab = ({ activate, close, menu, rename }) => {
    const el = document.createElement('div')
    el.className = 'cue-gt-tab'
    el.setAttribute('role', 'tab')
    el.tabIndex = 0
    el.innerHTML = '<span class="cue-gt-unread" aria-hidden="true" hidden></span>'
      + '<span class="cue-gt-status" hidden></span>'
      + '<span class="cue-gt-icon" aria-hidden="true"></span>'
      + '<span class="cue-gt-title"></span>'
      + '<span class="cue-gt-color" aria-hidden="true" hidden></span>'
      + `<button type="button" class="cue-gt-close">${TAB_PIN_SVG}${TAB_CLOSE_SVG}</button>`
    const inner = (e) => e.target.closest('.cue-gt-close, .cue-gt-rename')
    const own = (e) => { e.preventDefault(); e.stopPropagation() }
    el.addEventListener('contextmenu', (e) => {
      own(e)
      const box = el.getBoundingClientRect()
      // キーボードから開いたとき（座標 0）はタブの左下に出す。
      const keyboard = e.clientX === 0 && e.clientY === 0
      menu(keyboard ? box.left : e.clientX, keyboard ? box.bottom : e.clientY)
    })
    if (rename) el.addEventListener('dblclick', (e) => { if (!inner(e)) { own(e); rename() } })
    const closeBtn = el.querySelector('.cue-gt-close')
    for (const type of ['pointerdown', 'mousedown']) closeBtn.addEventListener(type, (e) => e.stopPropagation())
    closeBtn.addEventListener('click', (e) => { own(e); close() })
    el.addEventListener('click', (e) => { if (!inner(e)) { e.stopPropagation(); activate() } })
    el.addEventListener('auxclick', (e) => { if (e.button === 1) { own(e); close() } })
    el.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !inner(e)) { e.preventDefault(); activate() }
    })
    return el
  }
  const paintTab = (el, { title, status = '', pinned = false, color = '', active = false }) => {
    const set = (name, value) => { if (el.dataset[name] !== value) el.dataset[name] = value }
    const statusEl = el.querySelector('.cue-gt-status')
    const shown = TAB_STATUS_LABEL[status] ? status : ''
    if ((statusEl.dataset.status || '') !== shown) {
      statusEl.hidden = !shown
      if (shown) {
        statusEl.dataset.status = shown
        statusEl.setAttribute('aria-label', t(...TAB_STATUS_LABEL[shown]))
        statusEl.setAttribute('role', 'img')
      } else {
        delete statusEl.dataset.status
        statusEl.removeAttribute('aria-label')
        statusEl.removeAttribute('role')
      }
      statusEl.innerHTML = TAB_STATUS_MARKUP[shown] || ''
    }
    set('pinned', String(pinned))
    const titleEl = el.querySelector('.cue-gt-title')
    if (titleEl.textContent !== title) titleEl.textContent = title
    set('tabTitle', title)
    const colorEl = el.querySelector('.cue-gt-color')
    if ((colorEl.dataset.color || '') !== color) {
      colorEl.hidden = !color
      colorEl.dataset.color = color
      colorEl.style.backgroundColor = color
    }
    const unread = el.querySelector('.cue-gt-unread'), hideUnread = !(shown === 'unread' && !active)
    if (unread.hidden !== hideUnread) unread.hidden = hideUnread
    const closeLabel = t(`タブ ${title} を閉じる`, `Close tab ${title}`)
    const closeEl = el.querySelector('.cue-gt-close')
    if (closeEl.getAttribute('aria-label') !== closeLabel) closeEl.setAttribute('aria-label', closeLabel)
    if (el.getAttribute('aria-selected') !== String(active)) el.setAttribute('aria-selected', String(active))
    set('active', String(active))
  }
  const tabMenuItem = (icon, label, run, { disabled = false, shortcut = '' } = {}) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'uir-menu-item cue-ctx-item'
    b.setAttribute('role', 'menuitem')
    b.innerHTML = icon + '<span></span>' + (shortcut ? '<kbd class="uir-menu-shortcut"></kbd>' : '')
    b.children[1].textContent = label
    if (shortcut) b.lastChild.textContent = shortcut
    if (disabled) { b.disabled = true; b.setAttribute('aria-disabled', 'true') }
    b.addEventListener('click', run)
    return b
  }

  const affectsSelector = (records, selector, includeTarget = true) => records.some((record) => {
    const { target, addedNodes, removedNodes } = record
    const element = target.nodeType === 1 ? target : target.parentElement
    if (includeTarget && element?.closest(selector)) return true
    for (const nodes of [addedNodes, removedNodes]) {
      for (const node of nodes) {
        if (node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))) return true
      }
    }
    return false
  })

  const isLiveOutput = (node) =>
    Boolean(node.closest?.('[data-native-chat-root], [data-terminal-tab-id]'))

  // Observe mounted UI directly. Parent observers see wrapper replacement without
  // receiving the descendant mutations from chat and terminal output.
  const watchMountedTargets = (select, selector, options, onRecords, onChange) => {
    let targets = [], initialized = false, discovering = false, stopped = false
    const content = resources.observer((records) => {
      if (!stopped) onRecords(records)
    })
    const attachment = resources.observer((records) => {
      if (stopped || !document?.body) return
      const moved = targets.some((el) => !el.isConnected) ||
        records.some(({ removedNodes }) => [...removedNodes].some((node) => targets.some((el) => node.contains(el))))
      if (moved || affectsSelector(records.filter(({ target }) => !isLiveOutput(target)), selector, false)) refresh(moved)
    })
    const refresh = (moved = false) => {
      if (stopped || !document?.body) return
      const selected = select()
      const next = [...new Set(selected.filter((el) => el?.isConnected))]
      const changed = !initialized || next.length !== targets.length || next.some((el, index) => el !== targets[index])
      const discover = selected.length === 0 || selected.some((el) => el === null || (el && !el.isConnected))
      if (!changed && !moved && discovering === discover) return
      discovering = discover
      attachment.disconnect()
      if (changed) {
        content.disconnect()
        targets = next
        for (const el of targets) content.observe(el, options)
      }
      if (discovering) attachment.observe(document.body, { childList: true, subtree: true })
      else {
        const parents = new Set()
        for (const el of targets) {
          for (let parent = el.parentElement; parent && !parents.has(parent); parent = parent.parentElement) parents.add(parent)
        }
        for (const parent of parents) attachment.observe(parent, { childList: true })
      }
      if (initialized && changed) onChange()
      initialized = true
    }
    refresh()
    return { refresh, flush: () => { content.takeRecords() }, disconnect: () => {
      stopped = true
      content.disconnect()
      attachment.disconnect()
    } }
  }

  const fiberPropsOf = (el, match, maxDepth = 25) => window.UIRuntime.orca.findReactProps(el, match, { maxDepth })
  const uiLang = () => window.UIRuntime.i18n.isJa(features.history?.orca?.store?.getState?.()?.settings?.uiLanguage) ? 'ja' : 'en'
  const t = (ja, en) => (uiLang() === 'ja' ? ja : en)

  const isProjectWorktreeBlocked = (repoId) => Boolean(repoId &&
    (features.prefs?.isProjectWorktreeBlocked?.(repoId) ?? pref('enableNoWorktreeMode')))

  // Pair a mounted card only with the preceding header in its virtual section.
  const syncFlatRepoClasses = (root, state, blocked = isProjectWorktreeBlocked) => {
    const byRepo = new Map(), byWorktree = new Map()
    const headerSelector = '[data-repo-header-id]'
    const rowSelector = '[data-worktree-id][role="option"]'
    const list = root.querySelector('[data-sidebar-projects-list]')
    for (const header of list?.querySelectorAll(headerSelector) ?? []) {
      const repoId = header.dataset.repoHeaderId
      const restricted = blocked(repoId)
      header.classList.toggle('cue-worktree-blocked', restricted)
      const trees = state?.worktreesByRepo?.[repoId]
      if (!restricted || !Array.isArray(trees) || trees.length !== 1 || !trees[0]?.id) continue
      const tree = trees[0]
      const host = tree.hostId || tree.executionHostId || 'local'
      const headerHost = header.getAttribute('data-root-project-header-host')
      if (headerHost && headerHost !== host) continue
      byRepo.set(header, { repoId, tree, wid: tree.id, host, wtRow: null })
    }
    if (byRepo.size) {
      const virtual = [...list.querySelectorAll('[data-worktree-virtual-row]')]
      const ordered = virtual.length ? virtual.sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index))
        : [...list.querySelectorAll(headerSelector + ', ' + rowSelector)]
      let header, pair, lastIndex
      for (const el of ordered) {
        const index = el.hasAttribute('data-index') ? Number(el.dataset.index) : undefined
        const nextHeader = el.matches(headerSelector) ? el : el.querySelector(headerSelector)
        if (nextHeader || /^(hdr|host):/.test(el.dataset.worktreeVirtualRowKey || '') ||
            (index !== undefined && lastIndex !== undefined && index !== lastIndex + 1)) {
          header = nextHeader
          pair = byRepo.get(header)
        }
        lastIndex = index
        if (!pair || pair.wtRow) continue
        const row = el.matches(rowSelector) ? el : el.querySelector(rowSelector)
        if (row?.dataset.worktreeId !== pair.wid) continue
        const section = row.dataset.worktreeSectionKey
        const headerKey = header.closest('[data-worktree-virtual-row]')?.dataset.worktreeVirtualRowKey
        if (section && headerKey && !headerKey.endsWith(':' + section)) continue
        pair.wtRow = row
        byWorktree.set(row, { ...pair, repoHeader: header })
      }
    }
    for (const el of root.querySelectorAll(headerSelector + '.cue-flat-repo')) {
      if (byRepo.has(el)) continue
      el.classList.remove('cue-flat-repo', 'cue-flat-active')
      delete el.dataset.cueFlatWorktreeId
    }
    for (const el of root.querySelectorAll(rowSelector + '.cue-flat-wt')) {
      if (!byWorktree.has(el)) el.classList.remove('cue-flat-wt')
    }
    for (const [header, { wid, wtRow, host }] of byRepo) {
      header.classList.add('cue-flat-repo')
      header.classList.toggle('cue-flat-active', wtRow?.matches('[aria-current="page"]') ||
        (wid === state?.activeWorktreeId && host === (state.activeWorkspaceExecutionHostId || 'local')))
      if (header.dataset.cueFlatWorktreeId !== wid) header.dataset.cueFlatWorktreeId = wid
    }
    for (const [row] of byWorktree) row.classList.add('cue-flat-wt')
    return { byRepo, byWorktree }
  }
  // エージェントの印（純正の表示中の印 → 保存済みの印 → 同梱の印 の順に使う）。左上の行・ホーム・検索結果で共有する
  const agentFallbackIcons = {
    claude: "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" aria-hidden=\"true\"><path fill=\"#D97757\" d=\"M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z\"/></svg>",
    codex: "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"currentColor\" fill-rule=\"evenodd\" aria-hidden=\"true\"><path d=\"M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z\"/></svg>",
    opencode: "<svg viewBox=\"0 0 512 512\" width=\"14\" height=\"14\" fill=\"none\" aria-hidden=\"true\"><path d=\"M320 224V352H192V224H320Z\" fill=\"currentColor\" fill-opacity=\"0.28\"/><path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M384 416H128V96H384V416ZM320 160H192V352H320V160Z\" fill=\"currentColor\"/></svg>",
    opencode2: "<svg viewBox=\"0 0 512 512\" width=\"14\" height=\"14\" fill=\"none\" aria-hidden=\"true\"><path d=\"M320 224V352H192V224H320Z\" fill=\"currentColor\" fill-opacity=\"0.28\"/><path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M384 416H128V96H384V416ZM320 160H192V352H320V160Z\" fill=\"currentColor\"/></svg>",
    pi: "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 7h14M9 7v11M15 7v8a3 3 0 0 0 3 3\"/></svg>",
    antigravity: "<img src=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAABYlBMVEVHcEw5iPw2i/IziPztaDo3ifeJwGA6iPhkhug3ifjtVEg6ivgujO00h/8wivRztHQ0iftrgdLrhy41ifA0iPs+mMJNrp7rWEgwifjgryrcVmJ4wXDiUlmPeMCGxWK3w0FhprPZVmJato0pktxVjflCqKqjbqeLxWKQeL/opSZBp6z1Uj3Xuy01ifwwiPg1h/87if8wh/wvivRCiv4vi+8zktxNjPsvjek1ltEwj+Q5nMTwV0BDpK9Rg+hZifJ5e8tMq6C7ZHk+h/k2h/nOW2lXsJBAn7mGdrx1vG9dgd1Jh/SebZ3lU07meDlitoKuZo1kfszdWlOgvlBWk69wgttBhe/Ia14/iOTaZ01Cj87gpSxzfbOHdqeVcaxMh9O7uz90loxwiKFah77GelWfrVdToKGSe4uud2+kcIXlky6Sm22+qENyp37Mh0iHq2pfpo6tmVeuh2LSszGJhonJlkKWi3VeO12PAAAALXRSTlMARBro/o/8f/1lxVMt8q79vAf6/cv6i23YVBo4QcePmg6TzuC5S3QaM6re4bufpM1dAAADxklEQVRYhZ2X+T9iURTAXz2VVIQYxowxY4wxM7wShWwVSrIvlchStopR+P/n3O0t3tqcH933/d5zzj339sFxBjE40dOz3dbxwegbI/z09AEE221tsf9STJyC4IEIYh2t83+aTVEAht+t8l+aRPC4TVJoNYfBi4tms3b6+voIhjw2fG1JcAFRq9WwoJxv2wdB7GMrBcgE5e18Pr8fy7ZSxPgBRKVSe35+fmyUy2VsiMU+WU8A85UKCBpIcAKCbDZrOYURkkDlqfpcbSDDyUl+HxmspjB84HQ6nyCq1epbo3F3d0INVlNwyniIO2RYW0OGbkv8kNOZTnd1ddXr9cvLt5e3WzDEicHanRjGfB3zl5cvL7e39/fxeBwMFmvA/E79LwQIrmSGtX0rwzSUTqd3dtYBv7k5PLyCOEOGXWywUEP3MObXAUcCMBSvzs62qMFKDV0if4ji+rpYLIJhaxcbzPlxzK+uLi5ubBz2AS8z7MbXzGepX+L7+gqFAjLsIcM5TsL8Un9T8oVSqbS3t7dSTFGDqYDxCwtzc8DnmCGVOscGs4MckvjC3OzsbC6XWyqVNsFAFLs/zFog7Y/w+RwyLG1Khs9mLZDx8/PRaDSHFZugoAZjvlvOR6Mzvb29x8fHS0s4CWRInf80FIwp+RlqOMaGoxWkMG5Cv5Kfnp5KJpMJ0QCKlHETfsl5wKeQIJkARYYYQGHEj0j8DOGxAAyZDBja25HAqAlj8v0RHgqFiAAZlrHhyGXUAjUPIYiG5XZQGDWhT1F/iPKCMCk3tOs/rXbF/qGQz+9wu12dvDAZDCbCCSRACpuuwE3nj/C8h/3dFhCCwWA4HIlEkMGhK+iU56/4zI0F4Qwx6AogAbw/4t3KJRsxkBzsOrxXxqvOSm5wa9EQDjpAwHeqV11YgAyR7zqCUfEAfFrLAZZCJKJ9kHapgZoHZReLiHi01jmX2AC/doYu0aBdwyi7QSG9LvvENmiterUnQB50GsLaNTjEG6A/6zwzaBXJTlA9AlLYBGYYUa15WAJJfZ7jBphBvcsAK0BvzHB4BWRACtUKK4A34jnOzwzv9/GzBPQvOw67QA3vNvIyPmDMw2ERQTCsPMkA8NPoDdObISl8NAdFCh46gkZHyMImCEQh/7aX8gPmPLxbzCBl20l+RKwUwIpACrFfbsZr31JVeAVqoJfGy34E9F/bd+GhBgEPg53xGs+YXriYAU0NT/PXeUW0w8EM3Zyr9f3lOTg4fqq1+lm4icDHEd7kBmiFF58mz9n40IDL2r8yqiQCvN/+D+aPcPZ+RgT3AAAAAElFTkSuQmCC\" width=\"14\" height=\"14\" alt=\"\" aria-hidden=\"true\">",
    terminal: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
    editor: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>',
    browser: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    chat: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  }
  const iconMarkup = new WeakMap()
  let svgIdSerial = 0
  const svgUrlAttrs = ['fill', 'stroke', 'clip-path', 'mask', 'filter', 'style']
  const rewriteSvgIds = (root, prefix = 'cue-svg-') => {
    if (!root?.querySelectorAll) return
    for (const def of root.querySelectorAll('svg linearGradient[id], svg radialGradient[id], svg clipPath[id], svg mask[id], svg filter[id]')) {
      const oldId = def.id
      if (!oldId) continue
      const newId = prefix + (++svgIdSerial)
      def.id = newId
      const svg = def.ownerSVGElement
      if (!svg?.querySelectorAll) continue
      const escaped = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const re = new RegExp(`url\\((['"]?)#${escaped}\\1\\)`, 'g')
      for (const part of svg.querySelectorAll('[fill], [stroke], [clip-path], [mask], [filter], [style]')) {
        for (const attr of svgUrlAttrs) {
          const val = part.getAttribute(attr)
          if (val && val.includes('#' + oldId)) part.setAttribute(attr, val.replace(re, `url(#${newId})`))
        }
      }
    }
  }
  // CUE 自身が描いた印は、純正の印を探すときの見本にしない
  const ownIconSelector = '[data-cue-home], .cue-home-pop, [data-cue-home-tab], [data-cue-new-chat-top], .cue-vs-panel, .cue-gt-bar'
  let cachedIconStore = null
  let cachedIconRaw = null
  const readCachedIcons = () => {
    try {
      const raw = localStorage.getItem('cue:agent-icons')
      if (raw !== cachedIconRaw) {
        cachedIconRaw = raw
        cachedIconStore = raw ? (JSON.parse(raw) || {}) : {}
      }
      return cachedIconStore || {}
    } catch {
      return cachedIconStore || {}
    }
  }
  const agentIcon = (container, agent, hideWhenMissing = false) => {
    if (!agent) {
      if (container.dataset.agentIcon) delete container.dataset.agentIcon
      if (iconMarkup.get(container)) {
        iconMarkup.set(container, '')
        container.replaceChildren()
      }
      if (hideWhenMissing && !container.hidden) container.hidden = true
      return
    }
    const sameAgent = container.dataset.agentIcon === agent
    if (!sameAgent) container.dataset.agentIcon = agent
    const existing = iconMarkup.get(container)
    if (sameAgent && existing && container.firstElementChild) {
      if (hideWhenMissing && container.hidden) container.hidden = false
      return
    }
    const keys = agent === 'opencode2' ? [agent, 'opencode'] : [agent]
    const cached = readCachedIcons()
    const live = [...document.querySelectorAll('[data-agent-icon]')]
      .find((element) => element !== container && !element.closest?.(ownIconSelector) &&
        keys.includes(element.dataset.agentIcon) && element.querySelector('svg, img'))
    const markup = live?.innerHTML ||
      keys.map((key) => cached[key]).find((value) => typeof value === 'string') ||
      keys.map((key) => agentFallbackIcons[key]).find((value) => typeof value === 'string') || ''
    if (existing !== markup) {
      iconMarkup.set(container, markup)
      container.innerHTML = markup
      rewriteSvgIds(container, 'cue-icon-')
    }
    if (hideWhenMissing && container.hidden !== !markup) container.hidden = !markup
  }

  // Orca の updatedAt は会話レコードの更新時刻で、lease の確認など会話以外の書き込みでも進む。
  // 履歴の previewMessages は末尾の発言なので、その最新時刻を最終更新として扱う。
  const sessionActivityAt = (item) => {
    let latest = 0
    for (const message of Array.isArray(item?.previewMessages) ? item.previewMessages : []) {
      const at = Date.parse(message?.timestamp)
      if (at > latest) latest = at
    }
    return latest || Date.parse(item?.updatedAt || item?.modifiedAt || item?.createdAt) || 0
  }

  return {
    sessionActivityAt,
    sidebarSearchSelector,
    agentFallbackIcons,
    readCachedIcons,
    rewriteSvgIds,
    agentIcon,
    sleep,
    waitFor,
    exitAnimation,
    invokeWorker,
    dismiss,
    notify,
    motionMs,
    motionOffset,
    slideFrom,
    trackMoves,
    loadTabCommands,
    closeTab,
    createTab,
    paintTab,
    tabMenuItem,
    affectsSelector,
    isLiveOutput,
    watchMountedTargets,
    fiberPropsOf,
    uiLang,
    t,
    isProjectWorktreeBlocked,
    syncFlatRepoClasses,
  }
}
function mountEdit({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  sleep,
  waitFor,
  notify,
  affectsSelector,
  fiberPropsOf,
  t,
}) {
  // 3. 自分のメッセージを書き換えてやり直す（Claude・Codex のみ。Orca の巻き戻しに対応したエージェントだけ）
  //    鉛筆を押すと元の文が入力欄に入るだけで、会話はまだ消さない。送信した時点で巻き戻しを確定し、書き換えた文を送る
  //    Orca の「ここに巻き戻す」ボタンは CSS で隠し、裏で使う
  whenReady(() => {
    const REWIND = 'button:has(> svg.lucide-history)'
    const ITEM = '[data-native-chat-rewind-item]'
    const EDITOR = '[data-native-chat-prompt-editor]'
    const ROOT = '[data-native-chat-root]'
    const COMPOSER = '[data-native-chat-composer-scope]'
    const CHAT = `${ROOT}, ${ITEM}, ${COMPOSER}`
    const EDIT_PARTS = `${CHAT}, ${EDITOR}, svg.lucide-history`
    const PENCIL = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-pencil size-3.5" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>'
    const LABEL = () => t('書き換えてやり直す', 'Edit and resend')
    const editTarget = (item) => {
      const root = item?.closest(ROOT)
      const ed = root?.querySelector(EDITOR)
      const scope = ed?.closest(COMPOSER)
      const key = scope?.dataset.nativeChatComposerScope
      if (!key || !ed.editor?.getJSON || !ed.editor.getText || !ed.editor.commands?.setContent) return null
      const props = fiberPropsOf(item, ({ message }) => message?.id === item.dataset.nativeChatMessageId
        && message?.role === 'user', Infinity)
      // A single text block can be edited without discarding attachments or guessing separators.
      const blocks = props?.message.blocks
      if (blocks?.length !== 1 || blocks[0].type !== 'text' || typeof blocks[0].text !== 'string') return null
      return { root, ed, scope, key, text: blocks[0].text }
    }
    const itemById = (root, id) => [...root.querySelectorAll(ITEM)].find((item) => item.dataset.nativeChatMessageId === id)
    const setText = (ed, text) => {
      const content = text.split('\n').map((line) => line
        ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
        : { type: 'paragraph' })
      ed.editor.commands.setContent({ type: 'doc', content }, true)
      ed.editor.commands.focus('end')
    }
    const plain = (ed) => ed.editor.getText({ blockSeparator: '\n' })

    let edit = null // { id, ed, draft, bar }
    const endEdit = (restore) => {
      if (!edit) return
      const e = edit; edit = null
      e.bar.remove()
      document.querySelectorAll('.cue-editing').forEach((el) => el.classList.remove('cue-editing'))
      if (restore && e.ed.isConnected && e.scope.contains(e.ed) && e.root.contains(e.scope) && e.scope.dataset.nativeChatComposerScope === e.key) e.ed.editor.commands.setContent(e.draft, true)
    }
    const startEdit = (item) => {
      const target = editTarget(item)
      if (!target || committing) return
      const { root, ed, scope, key, text } = target
      endEdit(true)
      const id = item.getAttribute('data-native-chat-message-id')
      const draft = ed.editor.getJSON()
      const bar = document.createElement('div')
      bar.className = 'cue-editbar'
      bar.innerHTML = `<span>${t('送信すると、このメッセージ以降が消えます。', 'Sending will remove this message and later ones.')}</span><button type="button">${t('キャンセル', 'Cancel')}</button>`
      bar.querySelector('button').onclick = () => endEdit(true)
      const box = ed.closest('[class*="rounded"][class*="border"]') || ed.parentElement
      box.parentElement.insertBefore(bar, box)
      item.classList.add('cue-editing')
      edit = { id, ed, draft, bar, root, scope, key }
      setText(ed, text)
    }
    // 送信の確定：巻き戻し → Orca が戻した文を書き換えた文に差し替え → 送信
    let committing = false
    let editStopped = false
    // The rewind dialog is portalled. Its React owner renders both this pane and the controller.
    const ownsPrompt = (button, e) => {
      const owner = fiberPropsOf(button, p => p.prompt && p.controller, Infinity)
      if (!owner || owner.prompt.itemId !== e.id || typeof owner.controller.settle !== 'function') return false
      return !!fiberPropsOf(e.root, p => Array.isArray(p.children)
        && p.children.some(child => child?.props?.controller === owner.controller), Infinity)
    }
    const commit = async () => {
      const e = edit
      if (!e || committing || editStopped) return
      const text = plain(e.ed)
      if (!text.trim()) return
      const samePane = () => e.root.isConnected && e.root.contains(e.scope) && e.scope.contains(e.ed)
        && e.scope.dataset.nativeChatComposerScope === e.key && e.ed.getClientRects().length > 0
      const recover = () => notify({ title: t('編集文を送信できませんでした', 'Could not send edited message'), body: text,
        actions: [{ label: t('編集文をコピー', 'Copy text'), run: () => navigator.clipboard.writeText(text) }] })
      if (!samePane()) { endEdit(false); recover(); return }
      committing = true
      try {
        const item = itemById(e.root, e.id)
        const rw = item && item.querySelector(REWIND)
        if (!rw || !e.root.contains(rw) || rw.disabled || rw.getAttribute('aria-disabled') === 'true') { notify({ title: t('巻き戻せませんでした', 'Could not rewind'), body: t('エージェントが動いている間や、巻き戻しに対応していない会話では使えません。', 'Unavailable while the agent is running or in unsupported chats.') }); return }
        const confirmSelector = '[role="dialog"] button, [role="alertdialog"] button'
        const existing = new Set([...document.querySelectorAll(confirmSelector)].filter((b) => b.offsetParent !== null))
        rw.click()
        const ok = await waitFor(() => {
          if (editStopped || edit !== e || !samePane() || !item.isConnected) return 'abort'
          return [...document.querySelectorAll(confirmSelector)]
            .find((b) => !existing.has(b)
              && /^(?:巻き戻す|Rewind)$/.test(b.textContent.trim())
              && ownsPrompt(b, e)
              && b.offsetParent !== null
              && !b.disabled
              && b.getAttribute('aria-disabled') !== 'true')
        }, 15000)
        if (editStopped || edit !== e) return
        if (!samePane() || !item.isConnected) { endEdit(false); recover(); return }
        if (!ok || ok === 'abort') { notify({ title: t('巻き戻しを確認できませんでした', 'Could not confirm rewind') }); return }
        if (!ok.isConnected || !ownsPrompt(ok, e) || !item.contains(rw)) return
        ok.click()
        endEdit(false)
        const removed = await waitFor(() => editStopped || !itemById(e.root, e.id) || !samePane(), 15000)
        if (editStopped) return
        if (!removed || !samePane()) { recover(); return }
        const ed = e.ed
        // Orca は巻き戻した元の文を少し遅れて入力欄に戻すので、戻り終わるのを待ってから差し替える
        await waitFor(() => editStopped || plain(ed).trim(), 2500)
        if (editStopped) return
        let last = null, same = 0
        await waitFor(() => { if (editStopped) return true; const v = plain(ed); same = v === last ? same + 1 : 0; last = v; return same >= 4 }, 2500)
        if (editStopped) return
        for (let i = 0; i < 3 && !editStopped && samePane() && plain(ed) !== text; i++) { setText(ed, text); await sleep(150) }
        if (editStopped) return
        if (!samePane() || plain(ed) !== text) { recover(); return }
        const send = [...e.scope.querySelectorAll('button')].find((b) => b.querySelector('svg[class*="arrow-up"]'))
        if (!send || send.disabled) { recover(); return }
        sending = true
        try { send.click() } finally { sending = false }
      } catch {
        if (!editStopped) recover()
      } finally { committing = false }
    }
    let sending = false
    const isSendButton = (el) => {
      const b = el instanceof Element ? el.closest('button') : null
      return b && edit && b.querySelector('svg[class*="arrow-up"]') && b.closest(COMPOSER) === edit.scope ? b : null
    }
    const onKey = (ev) => {
      if (!edit || sending || ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.keyCode === 229) return
      if (!(ev.target instanceof Element) || ev.target.closest(EDITOR) !== edit.ed) return
      ev.preventDefault(); ev.stopImmediatePropagation()
      commit()
    }
    const onClick = (ev) => {
      if (!isSendButton(ev.target)) return
      ev.preventDefault(); ev.stopImmediatePropagation()
      commit()
    }
    const onEsc = (ev) => { if (edit && ev.key === 'Escape' && ev.target instanceof Element && ev.target.closest(EDITOR) === edit.ed) endEdit(true) }
    resources.listen(document, 'keydown', onKey, true)
    resources.listen(document, 'keydown', onEsc, true)
    resources.listen(document, 'click', onClick, true)

    const cleanupDom = () => {
      document.querySelectorAll('.cue-edit, .cue-editbar').forEach((el) => el.remove())
      document.querySelectorAll('.cue-editing, .cue-actrow, .cue-time, .cue-rewind-hidden').forEach((el) =>
        el.classList.remove('cue-editing', 'cue-actrow', 'cue-time', 'cue-rewind-hidden'))
    }
    cleanupDom()
    const decorate = () => {
      if (editStopped || !pref('enableEditRewrite')) return
      const roots = [...document.querySelectorAll(ROOT)]
      const panes = roots.length ? roots.filter((root) => !root.closest('[inert], [hidden]')) : [document]
      const rewinds = panes.flatMap((pane) => [...pane.querySelectorAll(ITEM + ' :is(' + REWIND + ')')])
      for (const rewind of rewinds) {
        const row = rewind.parentElement
        const mine = row.querySelectorAll(':scope > .cue-edit')
        for (let i = 1; i < mine.length; i++) mine[i].remove()
        let btn = mine[0] || null
        if (!editTarget(rewind.closest(ITEM))) {
          btn?.remove()
          if (rewind.classList.contains('cue-rewind-hidden')) rewind.classList.remove('cue-rewind-hidden')
          continue
        }
        if (!btn) {
          btn = document.createElement('button')
          btn.type = 'button'
          btn.className = rewind.className + ' cue-edit'
          btn.classList.remove('cue-rewind-hidden')
          const label = LABEL()
          btn.setAttribute('aria-label', label)
          btn.title = label
          btn.innerHTML = PENCIL
          btn.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation()
            const item = btn.closest(ITEM)
            if (item) startEdit(item)
          })
          // コピーの隣に置く
          let copy = row.querySelector('button:has(> svg.lucide-copy)')
          while (copy && copy.parentElement !== row) copy = copy.parentElement
          if (copy) copy.after(btn); else rewind.before(btn)
        }
        if (!rewind.classList.contains('cue-rewind-hidden')) rewind.classList.add('cue-rewind-hidden')
        // 並びを他メッセージと揃えて「コピー・書き換え・時刻」にする（時刻を末尾へ。並べ替えと余白は CSS）
        if (!row.classList.contains('cue-actrow')) {
          row.classList.add('cue-actrow')
          for (const c of row.children) if (c.tagName !== 'BUTTON' && !c.querySelector('button')) c.classList.add('cue-time')
        }
        const off = rewind.disabled || rewind.getAttribute('aria-disabled') === 'true'
        if (btn.disabled !== off) btn.disabled = off
      }
      if (edit && (!edit.ed.isConnected || !itemById(edit.root, edit.id)) && !committing) endEdit(false) // 別のタブへ移った・会話が変わった
    }
    const affectsEdit = (records) => records.some((record) => {
      if (!affectsControls(record)) return false
      // Reveal events refresh the pane. Keep tracking detached editors during edits.
      return edit || !record.target.closest(ROOT)?.closest('[inert], [hidden]')
    })
    const IGNORED_SUBTREE = '[data-terminal-tab-id], [data-sidebar-projects-list], [data-orca-status-bar], .titlebar'
    const hasElementNode = (nodes) => {
      for (const node of nodes) if (node.nodeType === 1) return true
      return false
    }
    const affectsControls = (record) => {
      const { target, type, attributeName } = record
      if (!target || target.nodeType !== 1) return false
      if (type === 'attributes') {
        if (attributeName === 'disabled' || attributeName === 'aria-disabled') {
          return target.matches(REWIND) && target.closest(ITEM)
        }
        if (attributeName === 'hidden' || attributeName === 'inert') {
          return target.matches(ROOT) || Boolean(target.querySelector(ROOT))
        }
        return Boolean(target.closest(CHAT))
      }
      if (!hasElementNode(record.addedNodes) && !hasElementNode(record.removedNodes)) return false
      if (target.closest(IGNORED_SUBTREE)) return false
      // Text and tool output can stream inside the chat without changing the composer or rewind controls.
      const parts = target.closest(CHAT) ? EDIT_PARTS : CHAT
      return affectsSelector([record], parts, false)
    }
    let frame = null
    const mo = resources.observer((records) => {
      if (frame !== null || !pref('enableEditRewrite') || !affectsEdit(records)) return
      frame = resources.frame(() => { frame = null; decorate() })
    })
    mo.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['disabled', 'aria-disabled', 'data-native-chat-composer-scope', 'data-native-chat-message-id', 'hidden', 'inert'] })
    decorate()
    const unsubEditPref = onPrefChange(() => {
      if (pref('enableEditRewrite')) decorate()
      else {
        try { endEdit(true) } finally { cleanupDom() }
      }
    })
    features.edit = { stop: () => {
      editStopped = true
      unsubEditPref()
      mo.disconnect()
      if (frame !== null) resources.cancelFrame(frame)
      try { endEdit(true) } finally {
        document.removeEventListener('keydown', onKey, true)
        document.removeEventListener('keydown', onEsc, true)
        document.removeEventListener('click', onClick, true)
        cleanupDom()
      }
    } }
  })
}
function mountHistory({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  waitFor,
  exitAnimation,
  dismiss,
  notify,
  invokeWorker,
  affectsSelector,
  watchMountedTargets,
  fiberPropsOf,
  uiLang,
  t,
  recordError,
  syncFlatRepoClasses,
  sessionActivityAt,
  sleep,
  motionMs,
  motionOffset,
  slideFrom,
  trackMoves,
  loadTabCommands,
  closeTab,
}) {
  // 4. 左の一覧に、閉じた会話も並べる（ChatGPT・Claude のように、開いているタブかどうかに関係なく全部出す）
  //    会話は「ワークツリー + セッション ID」で扱う。題名は表示にだけ使う。
  //      - 会話の一覧：Orca の履歴（window.api.aiVault.listSessions）
  //      - 開いている会話：Orca のストアのタブ（unifiedTabsByWorktree の entityId）
  //      - Orca の行がどの会話か：行の React の paneKey → タブ ID → セッション ID
  //      - 閉じた会話を開く：Orca の「ID で開く」関数（Automations と同じ呼び方）
  //    Orca の中身が見つからないとき（更新で変わったなど）は、題名で照合する旧方式に戻る。
  //    置き場所：
  //      a) Orca の一覧が「見出し + 展開領域」の形 → 展開領域（.compact-agent-expansion-content）の中。開閉は Orca に従う
  //      b) Orca の一覧が行だけの形 → その一覧の中
  //      c) Orca の一覧が無い（開いている会話が 0 件）→ 自前の一覧。開閉は直前の Orca の一覧の状態を引き継ぐ
  //    並びは最後に使った順。開いている会話（Orca の行）も同じ順に並べ替える（CSS の order）
  whenReady(() => {
    const store = {
      get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v) } catch (e) { return d } },
      set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} },
    }

    const sessionsByWt = new Map() // worktree id -> [{ id, title, agent, at, ss }]（新しい順。ss は Orca の structuredSession）
    // サービスの印（svg）。タブ 0 件で起動しても出せるよう覚えておく
    const ICON_KEY = 'cue:agent-icons'
    const icons = new Map(Object.entries(store.get(ICON_KEY, {})))
    const iconKey = (a) => (a === 'opencode2' ? 'opencode' : a)
    const FOLD_KEY = 'cue:worktree-folds'
    const folded = new Set(store.get(FOLD_KEY, []))
    const saveFolded = () => store.set(FOLD_KEY, [...folded])
    const requestedFold = new WeakMap()
    const SUMMARY = '.compact-agent-summary-button[aria-expanded]'


    const WT_SEL = '[data-sidebar-projects-list] [data-worktree-id][role="option"]'
    const ROW_SEL = '[data-workspace-agent-row]'
    const TAB_PREFIX = 'structured-agent-session-'
    const ago = (t) => {
      const s = Math.max(0, (Date.now() - t) / 1000)
      return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'
    }
    const wtPath = (id) => {
      if (typeof id !== 'string' || !id) return ''
      const st = readOrcaState()
      const known = st?.getKnownWorktreeById?.(id)?.path
      if (known) return known
      for (const list of Object.values(st?.worktreesByRepo || {})) {
        if (!Array.isArray(list)) continue
        const found = list.find((tree) => tree?.id === id && tree.path)
        if (found) return found.path
      }
      if (id.startsWith('folder:')) return id.slice(7)
      return id.includes('::') ? id.split('::').slice(1).join('::') : ''
    }
    const titleOf = (row) => (row.querySelector('.truncate > span:first-child') || row.querySelector('.truncate') || row).textContent.trim()
    const setText = (el, v) => { if (el && el.textContent !== v) el.textContent = v }
    const setOrder = (el, v) => { if (el.style.order !== v) el.style.order = v }
    const originalOrders = new Map()
    const setOpenOrder = (item, order) => {
      if (item.style.order === order) return
      if (!originalOrders.has(item)) originalOrders.set(item, item.style.order)
      setOrder(item, order)
    }

    const orca = { store: null, open: null, deleteSession: null, renameSession: null }
    const diagnostics = {
      mode: 'pending',
      store: false,
      open: false,
      currentRevision: false,
      matchRevision: false,
      hasCapability: false,
      callRpc: false,
      missing: [],
    }
    const updateDiagnostics = (adapter, warnOnMissing) => {
      diagnostics.store = !!orca.store
      diagnostics.open = typeof orca.open === 'function'
      const hasDirectOps = typeof orca.deleteSession === 'function' || typeof orca.renameSession === 'function'
      diagnostics.currentRevision = typeof adapter?.currentRevision === 'function' || hasDirectOps
      diagnostics.matchRevision = typeof adapter?.matchRevision === 'function' || hasDirectOps
      diagnostics.hasCapability = typeof adapter?.hasCapability === 'function' || hasDirectOps
      diagnostics.callRpc = typeof adapter?.callRpc === 'function' || hasDirectOps
      diagnostics.mode = diagnostics.store ? 'id' : 'fallback'
      diagnostics.missing = ['store', 'open', 'currentRevision', 'matchRevision', 'hasCapability', 'callRpc'].filter((k) => !diagnostics[k])
      if (warnOnMissing && diagnostics.missing.length > 0) {
        console.warn('[Chat UI Enhance] loadOrca missing:', diagnostics.missing.join(', '))
        notify({
          key: 'cue-missing-left-column',
          title: t('Chat UI Enhance: 一部の内部フックが未接続です', 'Chat UI Enhance: Some Orca hooks are missing'),
          body: `left-column: ${diagnostics.missing.join(', ')}`,
          autoCloseMs: 8000,
        })
      }
    }
    const loadOrca = async () => {
      let adapter = null
      if (window.__cueTestOrca) {
        Object.assign(orca, window.__cueTestOrca)
        if (window.__cueTestOrca.deleteAdapter) {
          adapter = window.__cueTestOrca.deleteAdapter
          Object.assign(orca, window.UIRuntime.orca.buildSessionOps(adapter))
        }
        updateDiagnostics(adapter, false)
        return
      }
      const host = await window.UIRuntime.orca.loadHistory(invokeWorker)
      orca.store = host.store
      orca.open = host.open
      adapter = host.adapter
      Object.assign(orca, window.UIRuntime.orca.buildSessionOps(adapter))
      updateDiagnostics(adapter, host.hasPreloads)
    }
    // 開いている会話タブ（tab id -> { sid, wid, title, agent, hostId }）
    const agentTabs = (tabGroups = readOrcaState()?.unifiedTabsByWorktree) => {
      const m = new Map()
      for (const [wid, list] of Object.entries(tabGroups || {})) {
        if (!Array.isArray(list)) continue
        for (const t of list) {
          if (t && t.contentType === 'agent-session' && t.entityId) {
            const title = (t.customLabel || t.title || '').trim()
            const agent = t.agentSessionAgent || t.agent || ''
            m.set(t.id, { sid: t.entityId, wid: t.worktreeId || wid, title, agent, hostId: t.executionHostId })
          }
        }
      }
      return m
    }
    const normalizeWorkspaceId = (id) => typeof id === 'string' ? id.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() : ''
    const sameWorkspaceId = (a, b) => a === b || (Boolean(a && b) && normalizeWorkspaceId(a) === normalizeWorkspaceId(b))
    const recentClosedByWt = new Map() // wid -> Map(sid -> { session, expiresAt })
    const knownOpenByTabId = new Map() // tabId -> { sid, wid, title, agent, hostId }
    const recordClosedTabs = (currentTabs) => {
      const now = Date.now()
      let closedAny = false
      for (const [tabId, prev] of knownOpenByTabId) {
        if (currentTabs.has(tabId)) continue
        knownOpenByTabId.delete(tabId)
        if (!prev?.wid || !prev?.sid) continue
        closedAny = true
        if (workerSessionIds.has(prev.sid)) continue
        const existing = sessionsByWt.get(prev.wid)
        if (existing?.some((s) => s.id === prev.sid)) continue
        if (!prev.title) continue
        let bucket = recentClosedByWt.get(prev.wid)
        if (!bucket) { bucket = new Map(); recentClosedByWt.set(prev.wid, bucket) }
        bucket.set(prev.sid, {
          session: {
            id: prev.sid,
            title: prev.title,
            agent: prev.agent || '',
            hostId: prev.hostId,
            at: now,
            ss: { workspaceId: prev.wid, sessionId: prev.sid },
          },
          expiresAt: now + 15000,
        })
      }
      for (const [tabId, info] of currentTabs) {
        const prev = knownOpenByTabId.get(tabId)
        knownOpenByTabId.set(tabId, { ...info, title: info.title || prev?.title || '', agent: info.agent || prev?.agent || '' })
      }
      return closedAny
    }
    const sessionsForWt = (wid) => {
      const base = sessionsByWt.get(wid)
      const pending = recentClosedByWt.get(wid)
      if (!pending || !pending.size) return base
      const now = Date.now()
      const baseIds = new Set((base || []).map((s) => s.id))
      const extras = []
      for (const [sid, entry] of pending) {
        if (baseIds.has(sid) || entry.expiresAt <= now) pending.delete(sid)
        else extras.push(entry.session)
      }
      if (!pending.size) recentClosedByWt.delete(wid)
      if (!extras.length) return base
      return [...extras, ...(base || [])].sort((a, b) => b.at - a.at)
    }
    const readOrcaState = () => {
      try { return orca.store?.getState?.() } catch { return undefined }
    }
    const paneKeyOf = (el) => fiberPropsOf(el, (p) => typeof p.paneKey === 'string', 40)?.paneKey ?? null
    // Orca の行 → { sid, wid }（分からなければ null）
    const sessionIdOfRow = (row, tabs) => {
      const pk = paneKeyOf(row)
      if (!pk) return null
      return tabs.get(pk.slice(0, pk.lastIndexOf(':'))) || tabs.get(pk) || null
    }
    const idMode = () => !!orca.store

    // ---- 履歴を取る（取得中に来た変化は覚えておき、終わったらもう一度取る）----
    let historyStopped = false, historyReady = false
    let historyGeneration = 0
    const historyActive = () => historyReady && !historyStopped && pref('enableLeftHistory')
    let fetching = false, again = false, againWids = null
    const mergeWids = (hasExisting, current, next) => {
      if (!hasExisting) return next ? new Set(next) : null
      if (current === null || !next) return null
      return new Set([...current, ...next])
    }
    const WORKER_KEY = 'cue:worker-session-ids'
    const WORKER_MAX = 500
    const savedWorkers = store.get(WORKER_KEY, [])
    const workerSessionIds = new Set(Array.isArray(savedWorkers) ? savedWorkers.filter(id => typeof id === 'string').slice(-WORKER_MAX) : [])
    let workerMisses = 0
    const worktreeIds = () => [...new Set([...document.querySelectorAll(WT_SEL)].map((e) => e.dataset.worktreeId))]
    const refreshWorkerSessions = async (isCurrent) => {
      const result = await invokeWorker({ op: 'list-worker-sessions' }, isCurrent)
      if (!isCurrent()) return { ok: false, added: false }
      let added = false
      if (result?.ok && Array.isArray(result.sessionIds)) {
        workerMisses = 0
        for (const id of result.sessionIds) {
          if (typeof id === 'string' && id && !workerSessionIds.has(id)) {
            workerSessionIds.add(id)
            added = true
          }
        }
        if (workerSessionIds.size > WORKER_MAX) {
          const trimmed = [...workerSessionIds].slice(-WORKER_MAX)
          workerSessionIds.clear()
          for (const id of trimmed) workerSessionIds.add(id)
        }
        if (added || (Array.isArray(savedWorkers) && savedWorkers.length > WORKER_MAX)) {
          store.set(WORKER_KEY, [...workerSessionIds])
        }
        if (added) {
          for (const [wid, bucket] of recentClosedByWt) {
            for (const sid of bucket.keys()) if (workerSessionIds.has(sid)) bucket.delete(sid)
            if (!bucket.size) recentClosedByWt.delete(wid)
          }
        }
      } else if (typeof window.api?.plugins?.invokeCommand === 'function') {
        workerMisses++
        if (workerMisses <= 3) scheduleFetch(250 * 2 ** (workerMisses - 1))
        // Keep the last list on a cold-start failure. A prolonged IPC outage
        // must not permanently disable ordinary history.
        if (workerMisses === 1 && !workerSessionIds.size) return { ok: false, added: false }
        if (workerMisses <= 3) return { ok: true, added: false }
      }
      return { ok: true, added }
    }
    const fetchAll = async (targetWids = null) => {
      const api = window.api?.aiVault
      if (!historyActive() || !api || document.visibilityState !== 'visible') return
      if (fetching) {
        againWids = mergeWids(again, againWids, targetWids)
        again = true
        return
      }
      const generation = historyGeneration
      const isCurrent = () => historyActive() && generation === historyGeneration
      fetching = true; again = false; againWids = null
      try {
        const workers = await refreshWorkerSessions(isCurrent)
        if (!workers.ok) return
        if (workers.added && isCurrent()) render()
        const ids = targetWids
          ? worktreeIds().filter((id) => [...targetWids].some((tid) => sameWorkspaceId(id, tid)))
          : worktreeIds()
        const targets = ids.map((id) => ({ id, path: wtPath(id) })).filter((item) => item.path)
        let cursor = 0
        const worker = async () => {
          while (cursor < targets.length) {
            if (!isCurrent() || document.visibilityState !== 'visible') break
            const idx = cursor++
            const { id, path } = targets[idx]
            try {
              let timer
              const r = await Promise.race([
                api.listSessions({
                  limit: 200,
                  scopePaths: [path],
                  scopeOnly: true,
                  includeAntigravityIdeSessions: false,
                  requestToken: `cue-hist-${generation}-${idx}`,
                }),
                new Promise((_, reject) => { timer = resources.timeout(() => reject(new Error('listSessions-timeout')), 8000, () => reject(new Error('aborted'))) }),
              ]).finally(() => resources.clear(timer))
              if (!isCurrent()) break
              const list = (r?.sessions || []).filter((x) => sameWorkspaceId(x.structuredSession?.workspaceId, id) &&
                !workerSessionIds.has(x.structuredSession.sessionId))
                .map((x) => ({ id: x.structuredSession.sessionId, title: (x.title || '').trim(), agent: x.agent, hostId: x.executionHostId, pairingRevision: x.hostPairingRevision, at: sessionActivityAt(x), ss: { ...x.structuredSession, workspaceId: id } }))
                .filter((x) => x.title)
              list.sort((a, b) => b.at - a.at)
              sessionsByWt.set(id, list)
            } catch (e) {
              recordError?.('left-column.listSessions', e)
              console.warn('[Chat UI Enhance] listSessions failed:', id, e)
            }
          }
        }
        await Promise.all(Array.from({ length: Math.min(4, targets.length) }, worker))
      } catch (e) {
        recordError?.('left-column.fetchAll', e)
        console.warn('[Chat UI Enhance] fetchAll failed:', e)
      } finally {
        fetching = false
        if (isCurrent()) render()
        if (again) {
          const nextWids = againWids
          again = false
          againWids = null
          void fetchAll(nextWids)
        }
      }
    }
    let fetchTimer = null, scheduledWids = null
    const scheduleFetch = (delay, targetWids = null) => {
      if (!historyActive()) return
      scheduledWids = mergeWids(fetchTimer !== null, scheduledWids, targetWids)
      resources.clear(fetchTimer)
      fetchTimer = resources.timeout(() => {
        fetchTimer = null
        const wids = scheduledWids
        scheduledWids = null
        void fetchAll(wids)
      }, delay)
    }

    // ---- 閉じた会話の行（Orca の行と同じ形を自前で組む。Orca の行は複製しない）----
    // 行を包む div の class は、同じ一覧にある Orca の行に合わせる（字下げを揃えるため）。0 件のとき用に覚えておく
    const WRAP_KEY = 'cue:agent-row-wrap'
    // CUE が付けた印（非表示など）は写さない。写すと、閉じた会話の行が全部隠れる
    const hostClasses = (value) => String(value).split(/\s+/).filter((name) => name && !name.startsWith('cue-')).join(' ')
    let wrapClass = hostClasses(store.get(WRAP_KEY, 'min-w-0 ms-2'))
    const makeRow = (s) => {
      const item = document.createElement('div')
      item.className = (wrapClass ? wrapClass + ' ' : '') + 'cue-closed-row'
      item.dataset.session = s.id
      item.innerHTML = '<div class="compact-agent-row agent-disclosure-row group/compact-agent-row min-w-0 cursor-pointer rounded-sm px-1 text-[11px] leading-none text-muted-foreground worktree-agent-row-hover flex h-6 items-center gap-1" data-workspace-agent-row="">'
        + '<span class="inline-flex shrink-0 items-center justify-center cue-dot"></span>'
        + '<span class="inline-flex shrink-0 cue-icon"></span>'
        + '<span class="min-w-0 flex-1 truncate"><span class="font-normal text-muted-foreground"></span></span>'
        + '<span class="shrink-0 text-[10px] tabular-nums text-muted-foreground/60"></span></div>'
      return item
    }
    const fillRow = (item, s, order) => {
      const r = item.firstElementChild
      setText(r.querySelector('.truncate > span'), s.title)
      if (r.title !== s.title) r.title = s.title
      setText(r.querySelector('.tabular-nums'), ago(s.at))
      const ic = r.querySelector('.cue-icon')
      const markup = icons.get(iconKey(s.agent)) || icons.get(s.agent)
      if (markup && ic.dataset.agent !== s.agent) { ic.innerHTML = markup; ic.dataset.agent = s.agent }
      setOrder(item, String(order))
    }

    // ---- 押した操作で並びが変わるときの動き（背景の更新では動かさない）----
    // 会話の行と日付見出しは、同じワークツリーの中で元の位置から移す。Orca が行を消すのは少し後なので、しばらくは次の描画も続きとして動かす。
    // 下のプロジェクトは仮想リストが高さを測り直してから動くので、transform が書き換わった瞬間に差を埋める。
    const MOTION_WINDOW_MS = 400
    const listScroller = () => document.querySelector('[data-sidebar-projects-list] .worktree-sidebar-scrollbar')
    let settling = null, stopFollowing = null, motionTimer = null
    const trackList = (wt) => trackMoves(() => [...wt.querySelectorAll('.cue-date-sep, ' + ROW_SEL)]
      .filter((el) => !el.parentElement.closest(ROW_SEL)), { origin: wt, clip: listScroller(), enterY: -4 })
    const rowStart = (style) => parseFloat(/translateY\((-?[\d.]+)px\)/.exec(style || '')?.[1])
    const followProjects = () => {
      stopFollowing?.()
      const scroller = listScroller()
      const duration = motionMs('--cue-dur-move')
      if (!scroller || !duration) return
      const VIRTUAL = '[data-worktree-virtual-row]:not([data-worktree-sticky-header-active])'
      const observer = resources.observer((records) => {
        const from = new Map(), added = []
        for (const { type, target, oldValue, addedNodes } of records) {
          if (type === 'attributes') {
            if (target.matches(VIRTUAL) && !from.has(target)) from.set(target, rowStart(oldValue))
          } else for (const node of addedNodes) if (node.nodeType === 1 && node.matches(VIRTUAL)) added.push(node)
        }
        let shift = 0
        for (const [el, start] of from) {
          const delta = start - rowStart(el.getAttribute('style'))
          if (!delta) continue   // 数値で読めない行（固定中の見出し）もここで除く
          shift = delta
          slideFrom(el, 0, delta + motionOffset(el).y, duration)
        }
        // 詰まった分だけ下から新しく描かれる行も、隣と同じだけ動かす
        if (shift > 0) for (const el of added) if (!from.has(el)) slideFrom(el, 0, shift, duration)
      })
      observer.observe(scroller, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'], attributeOldValue: true })
      stopFollowing = () => { observer.disconnect(); stopFollowing = null }
    }
    const endMotion = () => {
      resources.clear(motionTimer)
      motionTimer = settling = null
      stopFollowing?.()
      document.querySelectorAll('.cue-moving').forEach((el) => el.classList.remove('cue-moving'))
    }
    const beginMotion = (wid, wtList = true) => {
      endMotion()
      if (!motionMs('--cue-dur-move')) return
      if (wtList) {
        const targets = [...document.querySelectorAll(WT_SEL)].filter((wt) => wt.dataset.worktreeId === wid)
        for (const wt of targets) wt.classList.add('cue-moving')
        settling = targets.map((wt) => ({ wt, play: trackList(wt) }))
      }
      followProjects()
      motionTimer = resources.timeout(endMotion, MOTION_WINDOW_MS)
    }
    const playMotion = () => {
      for (const entry of settling ?? []) {
        entry.play()
        entry.play = trackList(entry.wt)
      }
    }

    // ---- ピン留め・アーカイブ・日付区切り・折りたたみ・異常終了ドットの既読管理 ----
    const PIN_KEY = 'cue:pinned-sessions'
    const pinnedSet = new Set(store.get(PIN_KEY, []))
    const pinKey = (wid, sid) => `${wid}::${sid}`
    const isPinned = (wid, sid) => pinnedSet.has(pinKey(wid, sid))
    const togglePin = (wid, sid) => {
      beginMotion(wid)
      const k = pinKey(wid, sid)
      if (pinnedSet.has(k)) pinnedSet.delete(k); else pinnedSet.add(k)
      store.set(PIN_KEY, [...pinnedSet])
      render()
    }
    const ARCHIVE_KEY = 'cue:archived-sessions'
    const archivedSet = new Set(store.get(ARCHIVE_KEY, []))
    const archiveKey = (wid, sid) => `${wid}::${sid}`
    const isArchived = (wid, sid) => archivedSet.has(archiveKey(wid, sid))
    // 起動時は必ず閉じた状態から始めるため、アーカイブ枠の展開状態はメモリ内のみに保持する
    const expandedArchiveWts = new Set()
    const isArchiveExpanded = (wid) => expandedArchiveWts.has(wid)
    const toggleArchiveExpand = (wid) => {
      beginMotion(wid)
      if (expandedArchiveWts.has(wid)) expandedArchiveWts.delete(wid); else expandedArchiveWts.add(wid)
      render()
    }
    const unarchiveSession = (wid, sid, opts = {}) => {
      const k = archiveKey(wid, sid)
      if (!archivedSet.delete(k) && !opts.restorePin) return
      beginMotion(wid)
      store.set(ARCHIVE_KEY, [...archivedSet])
      if (opts.restorePin) {
        pinnedSet.add(pinKey(wid, sid))
        store.set(PIN_KEY, [...pinnedSet])
      }
      render()
    }
    // 開いている会話は、純正の確認を経てタブが本当に閉じてからアーカイブする。確認を取り消したら何もしない。
    const dialogs = () => [...document.querySelectorAll('[role="dialog"]:not([data-cue-home]), [role="alertdialog"]')]
    const waitForClosed = async (tabId, known) => {
      let quietSince = Date.now()
      while (historyActive()) {
        if (!agentTabs().has(tabId)) return true
        if (dialogs().some((el) => !known.has(el))) quietSince = Date.now()
        else if (Date.now() - quietSince > 1500) return false
        await sleep(50)
      }
      return false
    }
    const archiveSession = (wid, sid, openTabId) => {
      if (!wid || !sid) return
      if (openTabId && agentTabs().has(openTabId)) {
        const known = new Set(dialogs())
        if (!closeSessionTab(openTabId, wid)) return
        if (agentTabs().has(openTabId)) {
          void waitForClosed(openTabId, known).then((closed) => { if (closed) archiveClosed(wid, sid) })
          return
        }
      }
      archiveClosed(wid, sid)
    }
    const archiveClosed = (wid, sid) => {
      beginMotion(wid)
      const k = archiveKey(wid, sid)
      archivedSet.add(k)
      store.set(ARCHIVE_KEY, [...archivedSet])
      const pk = pinKey(wid, sid)
      const wasPinned = pinnedSet.delete(pk)
      if (wasPinned) store.set(PIN_KEY, [...pinnedSet])
      render()
      notify({
        title: t('アーカイブしました', 'Archived'),
        compact: true,
        autoCloseMs: 5000,
        actions: [{
          label: t('元に戻す', 'Undo'),
          primary: true,
          run: () => { if (!historyStopped) unarchiveSession(wid, sid, { restorePin: wasPinned }) },
        }],
      })
    }
    const FOLD_BUCKET_KEY = 'cue:folded-buckets'
    const foldedBuckets = new Set(store.get(FOLD_BUCKET_KEY, []))
    const bucketFoldKey = (wid, bucket) => `${wid}::${bucket}`
    const isBucketFolded = (wid, bucket) => foldedBuckets.has(bucketFoldKey(wid, bucket))
    const toggleBucketFold = (wid, bucket) => {
      beginMotion(wid)
      const k = bucketFoldKey(wid, bucket)
      if (foldedBuckets.has(k)) foldedBuckets.delete(k); else foldedBuckets.add(k)
      store.set(FOLD_BUCKET_KEY, [...foldedBuckets])
      render()
    }
    const BUCKET_EN = { 'ピン留め': 'Pinned', '今日': 'Today', '昨日': 'Yesterday', '7 日以内': 'Previous 7 days', '30 日以内': 'Previous 30 days', 'それ以前': 'Older' }
    const bucketLabel = (bucket) => (uiLang() === 'ja' ? bucket : (BUCKET_EN[bucket] || bucket))
    const dateBucket = (at, todayStart) => {
      if (!at) return 'それ以前'
      const day = 86400000
      if (at >= todayStart) return '今日'
      if (at >= todayStart - day) return '昨日'
      if (at >= todayStart - 7 * day) return '7 日以内'
      if (at >= todayStart - 30 * day) return '30 日以内'
      return 'それ以前'
    }
    const parseDomOlderAt = (row, nowMs) => {
      const txt = (row?.querySelector?.('.tabular-nums')?.textContent || '').trim()
      if (!txt) return null
      const m = /^(\d+)\s*(d|w|mo|y|日|週|ヶ月|か月|年)$/i.exec(txt)
      if (!m) return null
      const n = Number(m[1])
      if (!Number.isFinite(n) || n <= 0) return null
      const unit = m[2].toLowerCase()
      const day = 86400000
      const mult = (unit === 'd' || unit === '日') ? day
        : (unit === 'w' || unit === '週') ? 7 * day
        : (unit === 'mo' || unit === 'ヶ月' || unit === 'か月') ? 30 * day
        : 365 * day
      return nowMs - n * mult
    }
    const SEEN_KEY = 'cue:seen-status'
    const DISMISSABLE_STATES = new Set(['failed', 'interrupted', 'unconfirmed', 'unverifiable'])
    const DOM_STATE_MAP = new Map([
      ['完了', 'done'], ['処理完了', 'done'], ['Done', 'done'], ['Completed', 'done'],
      ['失敗', 'failed'], ['Failed', 'failed'],
      ['中断', 'interrupted'], ['Interrupted', 'interrupted'],
      ['Couldn’t confirm', 'unconfirmed'], ["Couldn't confirm", 'unconfirmed'],
      ['No recent update', 'unverifiable'],
    ])
    const seenStatus = store.get(SEEN_KEY, {})
    const saveSeenStatus = () => {
      const entries = Object.entries(seenStatus)
      if (entries.length > 200) {
        entries.sort((a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0))
        for (const [k] of entries.slice(200)) delete seenStatus[k]
      }
      store.set(SEEN_KEY, seenStatus)
    }
    const recentlyReopened = new Map()
    const isRecentlyReopened = (sid) => {
      const at = recentlyReopened.get(sid)
      if (!at) return false
      if (Date.now() - at > 4000) { recentlyReopened.delete(sid); return false }
      return true
    }
    const STATUS_DOT = ':scope > span.inline-flex.items-center.justify-center:not([data-agent-icon], .cue-icon)'
    const rowStatusInfo = (row, tabs, dot = row.querySelector(STATUS_DOT)) => {
      const pk = paneKeyOf(row)
      const tab = pk ? (tabs?.get(pk.slice(0, pk.lastIndexOf(':'))) || tabs?.get(pk) || null) : null
      if (!tab?.sid) return null
      let state = null, unread = false, stamp = null, queued = false
      const dotProps = fiberPropsOf(dot, (p) => typeof p.state === 'string', 10)
      if (dotProps) {
        state = dotProps.state
        unread = !!dotProps.unread
      }
      const rowProps = fiberPropsOf(row, (p) => p.row?.entry || (p.paneKey && p.entry), 25)
      const rowModel = rowProps?.row || rowProps
      if (rowModel) {
        if (!state && typeof rowModel.state === 'string') state = rowModel.state
        const e = rowModel.entry
        if (e) {
          stamp = e.stateStartedAt ?? e.updatedAt ?? stamp
          if (e.queuedMessageCount > 0) queued = true
        }
      }
      try {
        const st = orca.store?.getState?.()
        const entry = (pk && st?.agentStatusByPaneKey?.get?.(pk)) || st?.agentStatusByPaneKey?.get?.(TAB_PREFIX + tab.sid)
        if (entry) {
          if (!state) state = entry.state || null
          if (stamp === null) stamp = entry.stateStartedAt ?? entry.mainAgent?.stateStartedAt ?? entry.updatedAt ?? null
          if (entry.queuedMessageCount > 0) queued = true
        }
      } catch {}
      if (!state && dot) {
        const label = dot.getAttribute('aria-label') || dot.querySelector('[aria-label]')?.getAttribute('aria-label') || ''
        if (DOM_STATE_MAP.has(label)) state = DOM_STATE_MAP.get(label)
        else if (/完了|Done|Completed/.test(label)) { state = 'done'; unread = /未読|Unread/.test(label) }
      }
      if (!state) return null
      return { sid: tab.sid, state, unread, stamp: stamp ?? 0, queued }
    }
    const markStatusSeen = (info) => {
      if (!info || info.queued || !DISMISSABLE_STATES.has(info.state)) return
      const cur = seenStatus[info.sid]
      if (cur && cur.state === info.state && cur.stamp === info.stamp) return
      seenStatus[info.sid] = { state: info.state, stamp: info.stamp, savedAt: Date.now() }
      saveSeenStatus()
    }
    const shouldHideDot = (info, focused) => {
      if (!info || info.queued) return false
      if (info.state === 'done') return !info.unread || focused || isRecentlyReopened(info.sid)
      if (!pref('enableStatusDismiss') || !DISMISSABLE_STATES.has(info.state)) return false
      const cur = seenStatus[info.sid]
      return !!(cur && cur.state === info.state && cur.stamp === info.stamp)
    }
    let lastFocusedSid = null

    // ---- 置き場所 ----
    // Orca の一覧 → { box, expanded }。box は閉じた会話の行を入れる入れ物（null なら入れない）
    const placeOf = (list) => {
      const panel = [...list.children].find((c) => c.classList.contains('compact-agent-summary-panel'))
      if (panel) {
        const btn = panel.querySelector(SUMMARY)
        const expanded = btn ? btn.getAttribute('aria-expanded') === 'true' : true
        const grid = [...panel.children].find((c) => c.classList.contains('compact-agent-expansion-grid'))
        const content = grid && grid.querySelector(':scope > div > .compact-agent-expansion-content')
        return { box: content || null, expanded, btn } // 一度も開いていなければ展開領域が無い → 入れない
      }
      return { box: list, expanded: true }
    }
    // 入れ物の中の Orca の行（直下の子 1 つ = 1 件。中の最初の行がその会話）
    const orcaItemsOf = (box) => [...box.children].filter((c) => !c.classList.contains('cue-closed-row') && !c.classList.contains('cue-date-sep'))
      .map((c) => ({ item: c, row: c.matches(ROW_SEL) ? c : c.querySelector(ROW_SEL) })).filter((x) => x.row)

    const cleanupDom = () => {
      cancelModal?.()
      closeMenu()
      endMotion()
      document.querySelectorAll('.cue-fold-toggle, .cue-closed-row, .cue-date-sep, .cue-hist-own, .cue-history-menu, .cue-confirm, .cue-row-actions').forEach((el) => el.remove())
      const classes = ['cue-flat-folded',
        'cue-pinned', 'cue-status-seen', 'cue-status-shown', 'cue-bucket-hidden', 'cue-archived-hidden', 'cue-menu-open']
      for (const el of document.querySelectorAll(classes.map((name) => '.' + name).join(', '))) {
        el.classList.remove(...classes)
      }
      if (!features.newChat) syncFlatRepoClasses(document, null, () => false)
      for (const [item, order] of originalOrders) setOrder(item, order)
      originalOrders.clear()
    }

    // ---- 描く（何度呼んでも同じ結果。変わったところだけ触る）----
    const render = () => {
      if (!historyActive()) return
      for (const [item, order] of originalOrders) {
        if (item.isConnected) continue
        setOrder(item, order)
        originalOrders.delete(item)
      }
      let iconsChanged = false
      for (const el of document.querySelectorAll('[data-agent-icon]')) {
        const k = el.getAttribute('data-agent-icon')
        if (k && !icons.has(k) && el.querySelector('svg, img')) {
          icons.set(k, el.innerHTML)
          iconsChanged = true
        }
      }
      if (iconsChanged) store.set(ICON_KEY, Object.fromEntries(icons))
      const tabs = idMode() ? agentTabs() : null
      if (tabs) recordClosedTabs(tabs)
      const nowDate = new Date()
      const todayStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime()
      let currentFocusedSid = null
      syncFlatRepoClasses(document, orca.store?.getState?.())

      for (const wt of document.querySelectorAll(WT_SEL)) {
        const wid = wt.getAttribute('data-worktree-id')
        const isFlat = wt.classList.contains('cue-flat-wt')
        const sessions = sessionsForWt(wid)
        const card = wt.querySelector('[data-worktree-card-surface]')
        const orcaList = wt.querySelector('[data-compact-agent-list]')
        let own = wt.querySelector('.cue-hist-own')

        let box = null
        let customFold = false
        if (orcaList) {
          if (own) { own.remove(); own = null }
          const p = placeOf(orcaList)
          const desired = isFlat ? false : folded.has(wid)
          if (p.btn) {
            if (p.expanded !== desired) requestedFold.delete(p.btn)
            else if (requestedFold.get(p.btn) !== desired) {
              requestedFold.set(p.btn, desired)
              p.btn.click()
            }
          }
          customFold = !isFlat && !p.btn
          orcaList.classList.toggle('cue-flat-folded', customFold && desired)
          box = p.box
          if (box) box.querySelectorAll(':scope > .cue-closed-row, :scope > .cue-date-sep').forEach((r) => { if (!sessions) r.remove() })
          orcaList.querySelectorAll('.cue-closed-row, .cue-date-sep').forEach((r) => { if (r.parentElement !== box) r.remove() })
        } else if (sessions && sessions.some((s) => !workerSessionIds.has(s.id))) {
          if (!own) {
            const head = wt.querySelector('[data-worktree-card-hover-trigger]')
            own = document.createElement('div')
            own.className = 'cue-hist-own flex flex-col gap-0.5 -mt-1'
            own.setAttribute('role', 'tree')
            // Orca の一覧と同じく、押したときに見出し（ワークツリーの選択・ドラッグ）へ伝わらないようにする
            for (const ev of ['pointerdown', 'mousedown', 'click', 'dblclick']) own.addEventListener(ev, (e) => e.stopPropagation())
            ;((head && head.parentElement) || wt).appendChild(own)
          }
          const ownHidden = isFlat ? false : folded.has(wid)
          if (own.hidden !== ownHidden) own.hidden = ownHidden
          box = own
          customFold = !isFlat
        } else if (own) { own.remove(); own = null } // 開いている会話も履歴も 0 件 → 何も置かない
        // Keep the host's disclosure control in its tree. Only hide it when a real header button is mounted.
        const head = card?.querySelector('[data-worktree-card-hover-trigger]')
        const title = head?.querySelector('[data-worktree-title-inline-rename]')
        let toggle = card?.querySelector('.cue-fold-toggle')
        if (!head || isFlat || (!customFold && !orcaList?.querySelector(SUMMARY))) toggle?.remove()
        else {
          if (!toggle) {
            toggle = document.createElement('button')
            toggle.type = 'button'
            toggle.className = 'cue-fold-toggle'
            for (const ev of ['pointerdown', 'mousedown', 'dblclick']) toggle.addEventListener(ev, ev => ev.stopPropagation())
          }
          if (title && !title.closest('button, a') && title.parentElement === head) {
            if (title.nextElementSibling !== toggle) title.after(toggle)
          } else if (toggle.parentElement !== head) head.append(toggle)
          const expanded = String(!folded.has(wid))
          if (toggle.getAttribute('aria-expanded') !== expanded) toggle.setAttribute('aria-expanded', expanded)
          const label = t('会話一覧', 'Conversations') + ' ' + (title?.textContent || '')
          if (toggle.getAttribute('aria-label') !== label) toggle.setAttribute('aria-label', label)
        }
        if (!sessions || !box) continue

        const openIds = new Set()
        if (tabs) for (const t of tabs.values()) if (t.wid === wid) openIds.add(t.sid)
        const items = orcaItemsOf(box)
        const nowMs = Date.now()
        const openExtraSessions = []
        const sessionIds = new Set(sessions.map((s) => s.id))
        if (tabs) {
          for (const { row } of items) {
            const t = sessionIdOfRow(row, tabs)
            if (!t?.sid) continue
            if (!sessionIds.has(t.sid) && !workerSessionIds.has(t.sid)) {
              const ak = archiveKey(wid, t.sid)
              if (!archivedSet.has(ak)) {
                // 履歴にまだ載っていない開いた会話だけ、Orca の行の表示から時刻を推定する。
                openExtraSessions.push({ id: t.sid, title: titleOf(row), at: parseDomOlderAt(row, nowMs) ?? nowMs, _openOnly: true })
                sessionIds.add(t.sid)
              }
            }
          }
        }
        const activeSessions = []
        const archivedSessions = []
        for (const s of sessions) {
          if (workerSessionIds.has(s.id)) continue
          if (archivedSet.has(archiveKey(wid, s.id))) {
            archivedSessions.push(s)
          } else {
            activeSessions.push(s)
          }
        }
        if (openExtraSessions.length) {
          activeSessions.push(...openExtraSessions)
          activeSessions.sort((a, b) => b.at - a.at)
        }

        // ピン留めを先頭に並べ、日付区切りを計算する（有効時は会話が 1 件以上あれば常に表示する）
        const pinnedList = [], unpinnedList = []
        for (const s of activeSessions) (isPinned(wid, s.id) ? pinnedList : unpinnedList).push(s)
        const ordered = [...pinnedList, ...unpinnedList]
        const bucketStarts = []
        const bucketOfSid = new Map()
        const bucketCounts = new Map()
        const allowDividers = pref('enableDateDividers')
        if (allowDividers && ordered.length > 0) {
          if (pinnedList.length) {
            bucketStarts.push(['ピン留め', 0])
            bucketCounts.set('ピン留め', pinnedList.length)
            for (const s of pinnedList) bucketOfSid.set(s.id, 'ピン留め')
          }
          let prevBucket = null
          unpinnedList.forEach((s, j) => {
            const b = dateBucket(s.at, todayStart)
            bucketOfSid.set(s.id, b)
            bucketCounts.set(b, (bucketCounts.get(b) || 0) + 1)
            if (b !== prevBucket) { bucketStarts.push([b, pinnedList.length + j]); prevBucket = b }
          })
        }
        const useDateSeps = allowDividers && bucketStarts.length > 0
        const orderFor = (idx) => (idx < 0 ? '-1' : String(useDateSeps ? idx * 2 + 1 : idx))

        // 開いている会話（Orca の行）を特定して、同じ順に並べ替える
        const rank = new Map(ordered.map((s, i) => [s.id, i]))
        if (items.length) {
          const wc = items[0].item.matches(ROW_SEL) ? '' : hostClasses(items[0].item.className)
          if (wc !== wrapClass) {
            wrapClass = wc; store.set(WRAP_KEY, wc)
            for (const r of box.querySelectorAll(':scope > .cue-closed-row')) r.className = (wc ? wc + ' ' : '') + 'cue-closed-row' + (r.classList.contains('cue-archived-row') ? ' cue-archived-row' : '')
          }
        }
        const uniqueSessionIds = new Set()
        const idCounts = new Map()
        for (const s of sessions) idCounts.set(s.id, (idCounts.get(s.id) || 0) + 1)
        for (const [id, c] of idCounts) if (c === 1) uniqueSessionIds.add(id)
        let want
        if (tabs) {
          for (const { item, row } of items) {
            const t = sessionIdOfRow(row, tabs)
            if (t) {
              const rowTitle = titleOf(row)
              const rowAgent = row.querySelector('[data-agent-icon]')?.getAttribute('data-agent-icon') || ''
              for (const [tabId, meta] of knownOpenByTabId) {
                if (meta.sid === t.sid && meta.wid === t.wid) {
                  if (rowTitle && !meta.title) meta.title = rowTitle
                  if (rowAgent && !meta.agent) meta.agent = rowAgent
                  break
                }
              }
            }
            const archived = !!(t?.sid && archivedSet.has(archiveKey(wid, t.sid)))
            if (item.classList.contains('cue-archived-hidden') !== archived) item.classList.toggle('cue-archived-hidden', archived)
            setOpenOrder(item, orderFor(t && rank.has(t.sid) ? rank.get(t.sid) : -1))
            const pinned = !!(t?.sid && !archived && isPinned(wid, t.sid))
            if (row.classList.contains('cue-pinned') !== pinned) row.classList.toggle('cue-pinned', pinned)
            const focused = row.getAttribute('data-focused-agent-pane') === 'true'
            if (focused && t?.sid) currentFocusedSid = t.sid
            const b = t?.sid ? bucketOfSid.get(t.sid) : null
            const bucketHidden = !!(useDateSeps && b && !focused && isBucketFolded(wid, b))
            if (item.classList.contains('cue-bucket-hidden') !== bucketHidden) item.classList.toggle('cue-bucket-hidden', bucketHidden)
            const dotEl = row.querySelector(STATUS_DOT)
            const info = rowStatusInfo(row, tabs, dotEl)
            if (info && focused && t?.sid && (t.sid !== lastFocusedSid || isRecentlyReopened(t.sid))) markStatusSeen(info)
            const hideDot = shouldHideDot(info, focused)
            if (row.classList.contains('cue-status-seen') !== hideDot) row.classList.toggle('cue-status-seen', hideDot)
            // 作業中などの印が見えている行: 印をサービスの印の列に置き、題名の位置を他の行とそろえる（CSS）
            const showDot = Boolean(info && !hideDot &&
              dotEl?.matches(':not([hidden], .hidden, [aria-label="完了"], [aria-label="処理完了"], [aria-label="Done"], [aria-label="Completed"])') &&
              dotEl.style.display !== 'none')
            if (row.classList.contains('cue-status-shown') !== showDot) row.classList.toggle('cue-status-shown', showDot)
            const hasUnique = !!(t?.sid && t.wid === wid && uniqueSessionIds.has(t.sid))
            syncRowActions(row, hasUnique ? 'open' : null)
          }
          want = ordered.map((s, i) => [s, useDateSeps ? i * 2 + 1 : i, false]).filter(([s]) => !s._openOnly && !openIds.has(s.id))
        } else {
          // 旧方式：題名で照合（同じ題名が複数あるときは、開いている数だけ新しい順に伏せる）
          const openLeft = new Map(), firstRank = new Map()
          ordered.forEach((s, i) => { if (!firstRank.has(s.title)) firstRank.set(s.title, i) })
          for (const { item, row } of items) {
            const t = titleOf(row)
            openLeft.set(t, (openLeft.get(t) || 0) + 1)
            setOpenOrder(item, orderFor(firstRank.has(t) ? firstRank.get(t) : -1))
            if (item.classList.contains('cue-bucket-hidden')) item.classList.remove('cue-bucket-hidden')
            if (item.classList.contains('cue-archived-hidden')) item.classList.remove('cue-archived-hidden')
            syncRowActions(row, null)
          }
          want = []
          ordered.forEach((s, i) => { const n = openLeft.get(s.title) || 0; if (n > 0) openLeft.set(s.title, n - 1); else want.push([s, useDateSeps ? i * 2 + 1 : i, false]) })
        }

        const haveSeps = new Map([...box.querySelectorAll(':scope > .cue-date-sep:not(.cue-archive-sep)')].map((el) => [el.dataset.bucket, el]))
        const keepSeps = new Set(useDateSeps ? bucketStarts.map(([b]) => b) : [])
        for (const [b, el] of haveSeps) if (!keepSeps.has(b)) el.remove()
        const focusedBucket = currentFocusedSid ? bucketOfSid.get(currentFocusedSid) : null
        let prevFolded = false
        if (useDateSeps) {
          for (let si = 0; si < bucketStarts.length; si++) {
            const [b, idx] = bucketStarts[si]
            let el = haveSeps.get(b)
            if (!el) {
              el = document.createElement('button')
              el.type = 'button'
              el.className = 'cue-date-sep'
              el.tabIndex = 0
              el.dataset.bucket = b
              box.appendChild(el)
            }
            const isFolded = isBucketFolded(wid, b)
            const count = bucketCounts.get(b) || 0
            const displayBucket = bucketLabel(b)
            setText(el, isFolded ? `${displayBucket} (${count})` : displayBucket)
            if (el.classList.contains('cue-bucket-folded') !== isFolded) el.classList.toggle('cue-bucket-folded', isFolded)
            const expStr = String(!isFolded)
            if (el.getAttribute('aria-expanded') !== expStr) el.setAttribute('aria-expanded', expStr)
            const isFirst = si === 0
            if (el.classList.contains('cue-flat-first') !== isFirst) el.classList.toggle('cue-flat-first', isFirst)
            const afterFolded = si > 0 && prevFolded
            if (el.classList.contains('cue-after-folded') !== afterFolded) el.classList.toggle('cue-after-folded', afterFolded)
            setOrder(el, String(idx * 2))
            prevFolded = isFolded && focusedBucket !== b
          }
        }

        // アーカイブ折りたたみ見出し（非表示設定時または 0 件のときは非表示、起動時は常に折りたたみ）
        const hideArchived = pref('hideArchivedSessions')
        let archSep = box.querySelector(':scope > .cue-archive-sep')
        if (!hideArchived && archivedSessions.length > 0) {
          if (!archSep) {
            archSep = document.createElement('button')
            archSep.type = 'button'
            archSep.className = 'cue-date-sep cue-archive-sep'
            archSep.tabIndex = 0
            box.appendChild(archSep)
          }
          const expanded = isArchiveExpanded(wid)
          setText(archSep, `${t('アーカイブ', 'Archived')} (${archivedSessions.length})`)
          if (archSep.classList.contains('cue-bucket-folded') !== !expanded) archSep.classList.toggle('cue-bucket-folded', !expanded)
          const expStr = String(expanded)
          if (archSep.getAttribute('aria-expanded') !== expStr) archSep.setAttribute('aria-expanded', expStr)
          const archFirst = !useDateSeps && ordered.length === 0
          if (archSep.classList.contains('cue-flat-first') !== archFirst) archSep.classList.toggle('cue-flat-first', archFirst)
          const archAfterFolded = useDateSeps && prevFolded
          if (archSep.classList.contains('cue-after-folded') !== archAfterFolded) archSep.classList.toggle('cue-after-folded', archAfterFolded)
          setOrder(archSep, '10000')
          if (expanded) {
            archivedSessions.forEach((s, j) => {
              want.push([s, 10001 + j, true])
            })
          }
        } else if (archSep) {
          archSep.remove()
        }

        const have = new Map([...box.querySelectorAll(':scope > .cue-closed-row')].map((r) => [r.dataset.session, r]))
        const keep = new Set(want.map(([s]) => s.id))
        for (const [id, r] of have) if (!keep.has(id)) r.remove()
        for (const [s, ord, archived] of want) {
          let item = have.get(s.id)
          if (!item) { item = makeRow(s); box.appendChild(item) }
          fillRow(item, s, ord)
          if (item.classList.contains('cue-archived-row') !== archived) item.classList.toggle('cue-archived-row', archived)
          const pinned = !archived && isPinned(wid, s.id)
          const rowEl = item.firstElementChild
          if (rowEl && rowEl.classList.contains('cue-pinned') !== pinned) rowEl.classList.toggle('cue-pinned', pinned)
          if (rowEl) syncRowActions(rowEl, uniqueSessionIds.has(s.id) ? 'closed' : null)
          const b = archived ? null : bucketOfSid.get(s.id)
          const bucketHidden = !!(useDateSeps && b && isBucketFolded(wid, b))
          if (item.classList.contains('cue-bucket-hidden') !== bucketHidden) item.classList.toggle('cue-bucket-hidden', bucketHidden)
        }
      }
      if (currentFocusedSid !== null || !document.querySelector(`${WT_SEL} ${ROW_SEL}[data-focused-agent-pane="true"]`)) {
        lastFocusedSid = currentFocusedSid
      }
      playMotion()
      sidebarObserver?.flush?.()
    }

    // ---- 閉じた会話を開き直す ----
    let reopening = false
    let cancelReopen
    // ID で開く。互換関数は文字列を返し、現行版では present に詳細な結果も渡す。
    // 開いたあと、その ID のタブがストアにできたことまで確かめる。接続先（ローカル・リモート）は Orca に決めさせる（target は渡さない）
    // 戻り値：true（開けた）/ 'gone' / false（開けなかった）。失敗しても題名で開く方式には切り替えない（同名の別の会話を開かないため）
    const hasTab = (sid, wid) => [...agentTabs().values()].some((t) => t.sid === sid && t.wid === wid)
    const waitForTab = (sid, wid, isCancelled, timeoutMs = 5000) => {
      if (isCancelled() || hasTab(sid, wid)) return Promise.resolve(true)
      if (typeof orca.store?.subscribe !== 'function') return waitFor(() => isCancelled() || hasTab(sid, wid), timeoutMs, 60)
      return new Promise((resolve) => {
        let done = false, unsub, timer
        const finish = (ok) => {
          if (done) return
          done = true
          resources.clear(timer)
          try { unsub?.() } catch {}
          resolve(ok)
        }
        const check = () => { if (isCancelled() || hasTab(sid, wid)) finish(true) }
        try { unsub = orca.store.subscribe(check) } catch {}
        timer = resources.timeout(() => finish(false), timeoutMs, () => finish(false))
        check()
      })
    }
    const reopenById = async (s, wid, isCancelled) => {
      let status, result
      try {
        status = await orca.open({ ...(s.ss || {}), workspaceId: wid, sessionId: s.id }, {
          current: () => !isCancelled(),
          initialize: () => true,
          present: (_, detail) => { result = detail },
        })
      } catch (e) { return false }
      if (isCancelled()) return 'cancelled'
      if (status === 'gone' || (result?.kind === 'failed' && result.failure?.reason === 'gone')) return 'gone'
      if (result?.kind ? result.kind !== 'opened' : status !== 'activated') return false
      const found = await waitForTab(s.id, wid, isCancelled, 5000)
      if (isCancelled()) return 'cancelled'
      if (!found) return false
      return true
    }
    const reopen = async (s, wid) => {
      if (reopening || !historyActive()) return
      reopening = true
      recentlyReopened.set(s.id, Date.now())
      const generation = historyGeneration
      let timedOut = false, opened = false
      let timeoutId
      const isCancelled = () => timedOut || generation !== historyGeneration
      try {
        if (!orca.open) notify({ title: t('会話を開けませんでした', 'Could not open chat'), body: t('右サイドバーの「Agent」から開いてください。', 'Open it from the Agent panel in the right sidebar.') })
        else {
          // 20 秒で待つのをやめる（次の操作ができるように）。Orca 側が後から開いても、開くのは同じ ID の会話
          const activeWorktree = () => { try { return orca.store?.getState?.()?.activeWorktreeId } catch { return undefined } }
          const initial = activeWorktree()
          const timeout = new Promise((resolve) => {
            timeoutId = resources.timeout(() => { timedOut = true; resolve('timeout') }, 20000, () => resolve('cancelled'))
            cancelReopen = () => { resources.clear(timeoutId); resolve('cancelled') }
          })
          const r = await Promise.race([reopenById(s, wid, isCancelled), timeout])
          if (generation !== historyGeneration) return
          opened = r === true
          if (opened) {
            try {
              const state = orca.store?.getState?.()
              if (state && state.activeWorktreeId === initial && initial !== wid) state.setActiveWorktree(wid)
            } catch {}
          }
          if (r === 'timeout') notify({ title: t('会話を開いています', 'Opening chat'), body: t('Orca からの応答を待っています。開かなければ、右サイドバーの「Agent」から開いてください。', 'Waiting for Orca. If it does not open, use the Agent panel in the right sidebar.') })
          else if (r === 'gone') notify({ title: t('会話を開けませんでした', 'Could not open chat'), body: t('この会話は見つかりませんでした。', 'This chat could not be found.') })
          else if (r !== true) notify({ title: t('会話を開けませんでした', 'Could not open chat'), body: t('右サイドバーの「Agent」から開いてください。', 'Open it from the Agent panel in the right sidebar.') })
        }
      } finally {
        resources.clear(timeoutId)
        cancelReopen = null
        if (!opened) recentlyReopened.delete(s.id)
        reopening = false
        if (generation === historyGeneration) scheduleFetch(1500, wid ? new Set([wid]) : null)
      }
    }

    // ---- 右クリック →「この会話を削除」（Orca 自身の削除 agentSession.delete を呼ぶ）----
    let menuAnchorRow = null
    let contextHandle = null
    const closeMenu = (restoreFocus = false) => contextHandle?.close(restoreFocus)
    // 削除対象をワークツリーの履歴から一意に特定する。
    const sessionOfRow = (row) => {
      const closed = row.closest('.cue-closed-row')
      const wt = row.closest(WT_SEL)
      if (!wt) return null
      const wid = wt.getAttribute('data-worktree-id')
      const list = sessionsForWt(wid) || []
      const findUnique = (id) => {
        const matches = list.filter((x) => x.id === id)
        return matches.length === 1 ? matches[0] : null
      }
      if (closed) return findUnique(closed.dataset.session)
      // 開いている会話（Orca の行）は、行から ID を確定できたときだけ。ストアが無い（旧方式）ときは出さない
      if (!idMode()) return null
      const t = sessionIdOfRow(row, agentTabs())
      if (!t || t.wid !== wid) return null
      return findUnique(t.sid)
    }
    let cancelModal
    const confirmDelete = (title) => new Promise((resolve) => {
      cancelModal?.()
      const wrap = document.createElement('div'); wrap.className = 'cue-confirm'
      wrap.innerHTML = `<div class="cue-confirm-box" role="alertdialog" aria-modal="true"><div class="cue-confirm-title">${t('この会話を削除しますか？', 'Delete this chat?')}</div><div class="cue-confirm-name"></div><div class="cue-confirm-body">${t('元に戻せません。', 'This cannot be undone.')}</div><div class="cue-confirm-actions"><button type="button" class="cue-confirm-cancel">${t('キャンセル', 'Cancel')}</button><button type="button" class="cue-confirm-ok">${t('削除', 'Delete')}</button></div></div>`
      wrap.querySelector('.cue-confirm-name').textContent = title
      const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false) } }
      const done = (v) => {
        cancelModal = null
        dismiss(wrap)
        document.removeEventListener('keydown', key, true)
        resolve(v)
      }
      cancelModal = () => done(false)
      wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) done(false) })
      wrap.querySelector('.cue-confirm-cancel').addEventListener('click', () => done(false))
      wrap.querySelector('.cue-confirm-ok').addEventListener('click', () => done(true))
      document.addEventListener('keydown', key, true)
      document.body.appendChild(wrap)
      wrap.querySelector('.cue-confirm-cancel').focus()
    })
    const removeSession = async (s) => {
      if (!(await confirmDelete(s.title)) || !historyActive()) return
      try {
        const res = await orca.deleteSession(s)
        if (res?.outcome !== 'deleted' && res?.reason !== 'not-found') throw new Error(res?.reason || 'failed')
        const wid = s.ss?.workspaceId
        if (wid) {
          const list = sessionsByWt.get(wid)
          if (list) sessionsByWt.set(wid, list.filter((x) => x.id !== s.id || x.hostId !== s.hostId))
          const recent = recentClosedByWt.get(wid)
          if (recent) {
            recent.delete(s.id)
            if (!recent.size) recentClosedByWt.delete(wid)
          }
          if (archivedSet.delete(archiveKey(wid, s.id))) store.set(ARCHIVE_KEY, [...archivedSet])
          if (pinnedSet.delete(pinKey(wid, s.id))) store.set(PIN_KEY, [...pinnedSet])
        }
        if (!historyStopped) {
          if (wid) beginMotion(wid)
          render()
        }
      } catch (e) {
        const fixed = ['group', 'home', 'workers'].includes(e.message)
        if (!historyStopped) notify({ title: t('会話を削除できませんでした', 'Could not delete chat'), body: fixed ? t('この会話は Orca の仕組み上、削除できません。', 'This chat cannot be deleted in Orca.') : t('右サイドバーの「Agent」から削除してください。', 'Delete it from the Agent panel in the right sidebar.') })
      }
      scheduleFetch(800, s.ss?.workspaceId ? new Set([s.ss.workspaceId]) : null)
    }
    const promptRename = (currentTitle) => new Promise((resolve) => {
      cancelModal?.()
      const wrap = document.createElement('div'); wrap.className = 'cue-confirm'
      wrap.innerHTML = `<div class="cue-confirm-box" role="dialog" aria-modal="true"><div class="cue-confirm-title">${t('会話の名前を変更', 'Rename chat')}</div><input type="text" class="cue-rename-input"><div class="cue-confirm-actions"><button type="button" class="cue-confirm-cancel">${t('キャンセル', 'Cancel')}</button><button type="button" class="cue-rename-ok">${t('保存', 'Save')}</button></div></div>`
      const input = wrap.querySelector('.cue-rename-input')
      input.value = currentTitle || ''
      const key = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null) }
        else if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); submit() }
      }
      const done = (v) => {
        cancelModal = null
        dismiss(wrap)
        document.removeEventListener('keydown', key, true)
        resolve(v)
      }
      const submit = () => {
        const next = input.value.trim()
        if (!next || next === currentTitle) { done(null); return }
        done(next)
      }
      cancelModal = () => done(null)
      wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) done(null) })
      wrap.querySelector('.cue-confirm-cancel').addEventListener('click', () => done(null))
      wrap.querySelector('.cue-rename-ok').addEventListener('click', submit)
      document.addEventListener('keydown', key, true)
      document.body.appendChild(wrap)
      input.focus()
      input.select()
    })
    const renameSessionItem = async (s) => {
      const next = await promptRename(s.title)
      if (!next || !historyActive()) return
      try {
        await orca.renameSession(s, next)
        s.title = next
        const wid = s.ss?.workspaceId
        const currentEntry = wid && sessionsByWt.get(wid)?.find((x) => x.id === s.id && x.hostId === s.hostId)
        if (currentEntry) currentEntry.title = next
        try {
          const st = orca.store?.getState?.()
          if (typeof st?.setTabCustomLabel === 'function') {
            for (const [tabId, info] of agentTabs()) {
              if (info.sid === s.id && info.wid === s.ss?.workspaceId) st.setTabCustomLabel(tabId, next, { recordInteraction: false })
            }
          }
        } catch {}
        if (!historyStopped) render()
      } catch {
        if (!historyStopped) notify({ title: t('名前を変更できませんでした', 'Could not rename chat'), body: t('タブのタイトルをダブルクリックして変更してください。', 'Double-click the tab title to rename it.') })
      }
      scheduleFetch(800, s.ss?.workspaceId ? new Set([s.ss.workspaceId]) : null)
    }

    // ---- 入力 ----
    const toggleDateDivider = (e) => {
      const sep = e.target.closest?.('[data-sidebar-projects-list] .cue-date-sep')
      if (!sep) return false
      e.preventDefault(); e.stopPropagation()
      const wid = sep.closest(WT_SEL)?.getAttribute('data-worktree-id')
      if (!e.repeat && wid) {
        if (sep.classList.contains('cue-archive-sep')) toggleArchiveExpand(wid)
        else if (sep.dataset.bucket) toggleBucketFold(wid, sep.dataset.bucket)
      }
      return true
    }
    const onClick = (e) => {
      if (!historyActive() || !e.target.closest) return
      if (e.target.closest('.cue-nc-row, .cue-wt-newchat')) { closeMenu(); return }
      const rowActionBtn = e.target.closest('[data-sidebar-projects-list] .cue-row-btn')
      if (rowActionBtn) {
        e.preventDefault(); e.stopPropagation()
        const row = rowActionBtn.closest(ROW_SEL)
        const s = row && sessionOfRow(row)
        if (!row || !s) return
        const wid = row.closest(WT_SEL)?.getAttribute('data-worktree-id') || s.ss?.workspaceId || ''
        const openTabId = row.closest('.cue-closed-row') ? null : tabIdForSession(s.id, wid)
        if (rowActionBtn.classList.contains('cue-row-close')) {
          closeMenu()
          if (openTabId) closeSessionTab(openTabId, wid)
          return
        }
        if (rowActionBtn.classList.contains('cue-row-menu')) {
          if (menuAnchorRow === row && document.querySelector('.cue-history-menu')) {
            closeMenu(true)
            return
          }
          const rect = rowActionBtn.getBoundingClientRect()
          showOwnMenu(rect.left, rect.bottom + 4, s, wid, openTabId, row, rowActionBtn)
          return
        }
      }
      if (toggleDateDivider(e)) return
      const openRow = e.target.closest(`[data-sidebar-projects-list] ${ROW_SEL}`)
      if (openRow && !openRow.closest('.cue-closed-row') && idMode()) {
        const info = rowStatusInfo(openRow, agentTabs())
        if (info) { markStatusSeen(info); render() }
      }
      const summary = e.isTrusted && e.target.closest(SUMMARY)
      const summaryWid = summary && summary.closest(WT_SEL)?.dataset.worktreeId
      if (summaryWid) {
        const nextFold = summary.getAttribute('aria-expanded') === 'true'
        if (nextFold) folded.add(summaryWid); else folded.delete(summaryWid)
        requestedFold.set(summary, nextFold)
        saveFolded()
      }
      // 閉じた会話の行 → 開き直す（アーカイブ済みなら解除して開く）
      const closed = e.target.closest('[data-sidebar-projects-list] .cue-closed-row')
      if (closed) {
        e.preventDefault(); e.stopPropagation()
        const wt = closed.closest(WT_SEL)
        const wid = wt && wt.getAttribute('data-worktree-id')
        const s = (sessionsForWt(wid) || []).find((x) => x.id === closed.dataset.session)
        if (s) {
          reopen(s, wid)
        }
        return
      }
      // プロジェクトの見出しの開閉は純正に任せ、下のプロジェクトが詰まる動きだけを足す
      if (e.target.closest('[data-sidebar-projects-list] [data-repo-header-id]') && !e.target.closest('button, a, input')) beginMotion(null, false)
      const head = e.target.closest('[data-worktree-card-hover-trigger]')
      const toggle = head?.querySelector('.cue-fold-toggle')
      const wt = head?.closest(WT_SEL)
      if (!wt || !toggle || e.defaultPrevented || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return
      if (!toggle.contains(e.target) && e.target.closest('button, a, input, textarea, [contenteditable], [role="button"], [data-worktree-title-inline-rename="editing"]')) return
      e.preventDefault(); e.stopPropagation()
      const wid = wt.getAttribute('data-worktree-id')
      if (!wt.querySelector(SUMMARY)) beginMotion(wid)   // 純正の開閉があるときは、純正の動きに任せる
      if (folded.has(wid)) folded.delete(wid); else folded.add(wid)
      saveFolded()
      render()
    }
    // 右クリック：会話行の上ではワークツリー全体のメニューではなく、会話専用のメニュー（ピン留め / 名前変更 / コピー / タブを閉じる / 削除）を出す。
    // ワークツリー見出し（master など）の右クリックは Orca 純正のまま通す。
    const TRASH = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-trash-2 size-3.5" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>'
    const PENCIL_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-pencil size-3.5" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>'
    const PIN_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-pin size-3.5" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>'
    const COPY_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-copy size-3.5" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>'
    const CLOSE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x size-3.5" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'
    const MORE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-ellipsis size-3.5" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>'
    const ARCHIVE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-archive size-3.5" aria-hidden="true"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>'
    const UNARCHIVE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-archive-restore size-3.5" aria-hidden="true"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h2"/><path d="M20 8v11a2 2 0 0 1-2 2h-2"/><path d="m9 15 3-3 3 3"/><path d="M12 12v9"/></svg>'
    const syncRowActions = (row, mode) => {
      let wrap = row.querySelector(':scope > .cue-row-actions')
      if (!mode) { wrap?.remove(); return }
      if (wrap && wrap.dataset.mode === mode) return
      if (!wrap) {
        wrap = document.createElement('span')
        wrap.className = 'cue-row-actions'
        for (const ev of ['pointerdown', 'mousedown', 'dblclick']) {
          wrap.addEventListener(ev, (e) => { e.stopPropagation() })
        }
        row.appendChild(wrap)
      }
      wrap.dataset.mode = mode
      const menuBtn = document.createElement('button')
      menuBtn.type = 'button'
      menuBtn.className = 'cue-row-btn cue-row-menu'
      const menuLabel = t('会話メニュー', 'Chat menu')
      menuBtn.setAttribute('aria-label', menuLabel)
      menuBtn.title = menuLabel
      menuBtn.innerHTML = MORE_ICON
      if (mode === 'open') {
        const closeBtn = document.createElement('button')
        closeBtn.type = 'button'
        closeBtn.className = 'cue-row-btn cue-row-close'
        const closeLabel = t('タブを閉じる', 'Close tab')
        closeBtn.setAttribute('aria-label', closeLabel)
        closeBtn.title = closeLabel
        closeBtn.innerHTML = CLOSE_ICON
        wrap.replaceChildren(menuBtn, closeBtn)
      } else {
        wrap.replaceChildren(menuBtn)
      }
    }
    const tabIdForSession = (sid, wid) => {
      if (!idMode()) return null
      for (const [tabId, info] of agentTabs()) if (info.sid === sid && info.wid === wid) return tabId
      return null
    }
    const closeSessionTab = (tabId, wid) => {
      const accepted = closeTab(wid, tabId)
      if (accepted && !unsubStore) scheduleFetch(200)
      return accepted
    }
    const showOwnMenu = (x, y, s, wid, openTabId, row, returnFocusEl = row) => {
      closeMenu()
      const m = document.createElement('div'); m.className = 'cue-ctx cue-history-menu'; m.setAttribute('role', 'menu')
      const menuItem = (cls, iconSvg, label, onRun) => {
        const b = document.createElement('button')
        b.type = 'button'; b.className = 'uir-menu-item cue-ctx-item ' + cls; b.setAttribute('role', 'menuitem')
        b.innerHTML = iconSvg + '<span></span>'
        b.lastChild.textContent = label
        b.addEventListener('click', () => { closeMenu(true); onRun() })
        return b
      }
      const archived = !!(wid && isArchived(wid, s.id))
      const primaryActions = [], closeAndArchive = [], rename = [], deleteItems = []
      if (archived) {
        primaryActions.push(menuItem('cue-ctx-unarchive', UNARCHIVE_ICON, t('アーカイブを解除', 'Unarchive'), () => unarchiveSession(wid, s.id)))
      } else if (wid) {
        const pinned = isPinned(wid, s.id)
        primaryActions.push(menuItem('cue-ctx-pin', PIN_ICON, pinned ? t('ピン留めを解除', 'Unpin') : t('ピン留め', 'Pin'), () => togglePin(wid, s.id)))
      }
      if (s.title) {
        primaryActions.push(menuItem('cue-ctx-copy', COPY_ICON, t('タイトルをコピー', 'Copy title'), () => {
          const writer = navigator.clipboard?.writeText
          if (typeof writer !== 'function') {
            notify({ title: t('コピーに失敗しました', 'Failed to copy'), compact: true, autoCloseMs: 2500 })
            return
          }
          Promise.resolve(writer.call(navigator.clipboard, s.title)).then(
            () => { if (!historyStopped) notify({ title: t('タイトルをコピーしました', 'Copied title'), compact: true, autoCloseMs: 2000 }) },
            () => { if (!historyStopped) notify({ title: t('コピーに失敗しました', 'Failed to copy'), compact: true, autoCloseMs: 2500 }) }
          )
        }))
      }
      if (openTabId) {
        closeAndArchive.push(menuItem('cue-ctx-close', CLOSE_ICON, t('タブを閉じる', 'Close tab'), () => closeSessionTab(openTabId, wid)))
      }
      if (!archived && wid) {
        closeAndArchive.push(menuItem('cue-ctx-archive', ARCHIVE_ICON, t('アーカイブ', 'Archive'), () => archiveSession(wid, s.id, openTabId)))
      }
      if (!archived && orca.renameSession && s.hostId) {
        rename.push(menuItem('cue-ctx-rename', PENCIL_ICON, t('タイトルを変更', 'Rename'), () => renameSessionItem(s)))
      }
      if (orca.deleteSession && s.hostId) {
        deleteItems.push(menuItem('cue-ctx-danger uir-danger', TRASH, t('この会話を削除', 'Delete chat'), () => removeSession(s)))
      }
      const groups = [primaryActions, closeAndArchive, rename, deleteItems]
      if (!groups.some(group => group.length)) return
      menuAnchorRow = row || null
      menuAnchorRow?.classList.add('cue-menu-open')
      contextHandle = window.UIRuntime.ui.openContextMenu({
        x, y, menu: m, groups, exit: exitAnimation, trigger: returnFocusEl,
        onClose() {
          contextHandle = null
          menuAnchorRow?.classList.remove('cue-menu-open')
          menuAnchorRow = null
        },
      }) || null
      if (!contextHandle) {
        menuAnchorRow?.classList.remove('cue-menu-open')
        menuAnchorRow = null
      }
    }
    const cancelContext = () => { closeMenu() }
    const onContext = (e) => {
      if (!historyActive()) return
      cancelContext()
      const row = e.target.closest && e.target.closest(`[data-sidebar-projects-list] ${ROW_SEL}`)
      if (!row) return
      const s = sessionOfRow(row)
      if (!s) return
      const wid = row.closest(WT_SEL)?.getAttribute('data-worktree-id') || s.ss?.workspaceId || ''
      if (!wid && (!s.hostId || (!orca.deleteSession && !orca.renameSession))) return
      const openTabId = row.closest('.cue-closed-row') ? null : tabIdForSession(s.id, wid)
      e.preventDefault()
      e.stopPropagation()
      showOwnMenu(e.clientX, e.clientY, s, wid, openTabId, row)
    }
    const onKey = (e) => {
      if (!historyActive() || contextHandle) return
      if (e.key === 'Enter' || e.key === ' ') toggleDateDivider(e)
    }
    const onVisible = () => {
      if (!historyActive() || document.visibilityState !== 'visible') return
      refreshQueued = false
      refreshWids = null
      void fetchAll()
    }
    resources.listen(document, 'click', onClick, true)
    resources.listen(document, 'contextmenu', onContext, true)
    resources.listen(document, 'keydown', onKey, true)
    resources.listen(document, 'visibilitychange', onVisible)

    // ---- 更新のきっかけ ----
    const SIDEBAR = '[data-sidebar-projects-list]'
    const SIDEBAR_SHELL = '[data-sidebar-content-shell]'
    const TAB_STRIP = '.terminal-tab-strip'
    const DOM_TAB = `[data-tab-id^="${TAB_PREFIX}"]`
    const worktreeSignature = () => JSON.stringify(worktreeIds().sort())
    const tabSignature = (groups) => JSON.stringify(idMode()
      ? [...agentTabs(groups)].map(([id, { sid, wid }]) => JSON.stringify([id, sid, wid])).sort()
      : [...document.querySelectorAll(DOM_TAB)].map((el) => el.dataset.tabId).sort())
    let lastWorktrees, lastTabs
    const worktreesChanged = () => {
      const next = worktreeSignature()
      if (next === lastWorktrees) return false
      lastWorktrees = next
      return true
    }
    const tabsChanged = (groups) => {
      const next = tabSignature(groups)
      if (next === lastTabs) return false
      lastTabs = next
      return true
    }
    let frame = null, refreshQueued = false, refreshWids = null
    const queueRender = (refresh = false, targetWids = null) => {
      if (refresh) {
        refreshWids = mergeWids(refreshQueued, refreshWids, targetWids)
        refreshQueued = true
      }
      if (frame !== null) return
      const generation = historyGeneration
      frame = resources.frame(() => {
        if (generation !== historyGeneration) return
        frame = null
        const refresh = refreshQueued
        const wids = refreshWids
        refreshQueued = false
        refreshWids = null
        render()
        if (refresh) void fetchAll(wids)
      })
    }
    // 並び順を変えると、Orca は直前に上端にあった見出しを新しい位置の開始点へスクロールする。
    // 2 番目以降の見出しの開始点は上の余白（pt-1）を含むが、上端に固定された見出しは余白を外すため、
    // そのままでは見出しと中身の間が先頭の見出しより余白の分だけ広がる。余白の分だけ進めて先頭と揃える。
    // 進めた分は次の切り替えでも引き継がれるので、先頭の見出しに戻ったときは開始点へ戻す。
    const alignStickyHeader = () => {
      if (!historyActive()) return
      const scroller = document.querySelector(`${SIDEBAR} .worktree-sidebar-scrollbar`)
      const active = scroller?.querySelector('[data-worktree-sticky-header-active][data-worktree-virtual-row-size]')
      if (!active) return
      const start = Number(active.dataset.worktreeVirtualRowStart)
      const sizes = [...scroller.querySelectorAll('[data-worktree-sticky-header][data-worktree-virtual-row-size]')]
        .map((el) => Number(el.dataset.worktreeVirtualRowSize))
      const spacing = Number(active.dataset.worktreeVirtualRowSize) - Math.min(...sizes)
      const offset = scroller.scrollTop - start
      if (spacing >= 0 && spacing <= 8 && Math.abs(offset) <= 8 && Math.abs(offset - spacing) >= 1) {
        scroller.scrollTop = start + spacing
      }
    }
    let alignTimer = null
    const queueStickyAlign = () => {
      resources.clear(alignTimer)
      resources.frame(() => resources.frame(alignStickyHeader))
      alignTimer = resources.timeout(() => { alignTimer = null; alignStickyHeader() }, 300)
    }
    let unsubStore, slowTimer, sidebarObserver
    let updating = false
    const AGENT_CONTAINER_SEL = '[data-compact-agent-list], .compact-agent-summary-panel, .compact-agent-expansion-content'
    const hasNodeMatch = (nodes, selector) => {
      for (const node of nodes) {
        if (node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))) return true
      }
      return false
    }
    const needsSyncRestore = (records) => records.some((record) => {
      if (record.type !== 'childList') return false
      if (hasNodeMatch(record.addedNodes, WT_SEL) || hasNodeMatch(record.removedNodes, WT_SEL)) return false
      if (hasNodeMatch(record.removedNodes, `${AGENT_CONTAINER_SEL}, ${ROW_SEL}`)) return true
      if (hasNodeMatch(record.addedNodes, AGENT_CONTAINER_SEL)) return true
      return false
    })
    const onSidebarMutations = (records) => {
      if (!historyActive()) return
      const sidebarChanged = affectsSelector(records, SIDEBAR)
      const worktreeChanged = sidebarChanged &&
        (affectsSelector(records, `${SIDEBAR}, [data-worktree-id][role="option"]`, false)
          || records.some((record) => record.attributeName === 'data-worktree-id')) && worktreesChanged()
      const tabChanged = !idMode() &&
        (affectsSelector(records, DOM_TAB, false)
          || records.some((record) => record.attributeName === 'data-tab-id')) && tabsChanged()
      if (sidebarChanged && needsSyncRestore(records)) {
        if (frame !== null) {
          resources.cancelFrame(frame)
          frame = null
        }
        const shouldRefresh = refreshQueued || worktreeChanged || tabChanged
        const wids = (worktreeChanged || tabChanged) ? null : refreshWids
        refreshQueued = false
        refreshWids = null
        render()
        if (shouldRefresh) void fetchAll(wids)
        return
      }
      if (sidebarChanged || tabChanged) queueRender(worktreeChanged || tabChanged)
    }
    const changedTabWorktrees = (prevGroups, nextGroups) => {
      const prevTabs = agentTabs(prevGroups)
      const nextTabs = agentTabs(nextGroups)
      const wids = new Set()
      for (const [id, info] of prevTabs) {
        const next = nextTabs.get(id)
        if (!next || next.sid !== info.sid || next.wid !== info.wid) {
          if (info.wid) wids.add(info.wid)
          if (next?.wid) wids.add(next.wid)
        }
      }
      for (const [id, info] of nextTabs) {
        if (!prevTabs.has(id) && info.wid) wids.add(info.wid)
      }
      return wids.size ? wids : null
    }
    const startUpdates = () => {
      if (updating || !historyActive()) return
      updating = true
      lastWorktrees = worktreeSignature()
      let previousState = readOrcaState()
      lastTabs = tabSignature(previousState?.unifiedTabsByWorktree)
      try {
        unsubStore = orca.store?.subscribe?.((state) => {
          if (!historyActive() || !state) return
          const previous = previousState
          previousState = state
          const refresh = state.unifiedTabsByWorktree !== previous?.unifiedTabsByWorktree
            && tabsChanged(state.unifiedTabsByWorktree)
          const changedWids = refresh ? changedTabWorktrees(previous?.unifiedTabsByWorktree, state.unifiedTabsByWorktree) : null
          if (refresh) {
            if (recordClosedTabs(agentTabs(state.unifiedTabsByWorktree))) scheduleFetch(1500, changedWids)
          }
          if (state.projectOrderBy !== previous?.projectOrderBy || state.sortBy !== previous?.sortBy
            || state.groupBy !== previous?.groupBy) queueStickyAlign()
          if (refresh || state.agentStatusByPaneKey !== previous?.agentStatusByPaneKey
            || state.agentStatusEpoch !== previous?.agentStatusEpoch
            || state.activeWorktreeId !== previous?.activeWorktreeId
            || state.activeWorkspaceExecutionHostId !== previous?.activeWorkspaceExecutionHostId
            || state.worktreesByRepo !== previous?.worktreesByRepo) queueRender(refresh, changedWids)
        })
      } catch {}
      sidebarObserver = watchMountedTargets(() => [
        document.querySelector(SIDEBAR_SHELL) ?? document.querySelector(SIDEBAR),
        !idMode() && document.querySelector(TAB_STRIP),
      ], `${SIDEBAR_SHELL}, ${SIDEBAR}, ${TAB_STRIP}`, { childList: true, subtree: true, attributes: true,
        attributeFilter: ['aria-expanded', 'data-focused-agent-pane', 'aria-label', 'data-worktree-id', 'data-tab-id'],
      }, onSidebarMutations, () => queueRender(worktreesChanged() || (!idMode() && tabsChanged())))
      if (typeof unsubStore !== 'function') unsubStore = null
      slowTimer = resources.interval(() => void fetchAll(), 60000) // 他の場所で増えた会話と、経過時間の表示を更新する
      void fetchAll()
    }
    const stopUpdates = () => {
      updating = false
      workerMisses = 0
      recentClosedByWt.clear()
      knownOpenByTabId.clear()
      historyGeneration++
      again = false
      againWids = null
      scheduledWids = null
      resources.clear(slowTimer)
      resources.clear(fetchTimer)
      fetchTimer = null
      resources.clear(alignTimer)
      alignTimer = null
      cancelReopen?.()
      unsubStore?.()
      unsubStore = null
      sidebarObserver?.disconnect()
      sidebarObserver = null
      if (frame !== null) resources.cancelFrame(frame)
      frame = null
      refreshQueued = false
      refreshWids = null
      cleanupDom()
    }
    cleanupDom()
    const unsubHistPref = onPrefChange(() => {
      if (historyActive()) {
        if (updating) render()
        else startUpdates()
      } else if (updating) stopUpdates()
    })
    const ready = Promise.all([loadOrca().catch(() => {}), features.prefs?.ready]).then(() => {
      historyReady = true
      loadTabCommands()
      startUpdates()
    })

    const expandWorktree = (wid, row) => {
      if (!historyActive()) return false
      if (folded.delete(wid)) saveFolded()
      const summary = row?.querySelector(SUMMARY)
      if (summary?.getAttribute('aria-expanded') === 'false') {
        requestedFold.set(summary, false)
        summary.click()
      }
      queueRender(false)
      return true
    }
    const getSessionTitle = (wid, sid) => sessionsForWt(wid)?.find((s) => s.id === sid)?.title || ''
    features.history = { orca, ready, diagnostics, expandWorktree, getSessionTitle, stop: () => {
      historyStopped = true
      cancelModal?.()
      closeMenu()
      unsubHistPref()
      stopUpdates()
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('contextmenu', onContext, true)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('visibilitychange', onVisible)
    } }
  })
}
function mountSearch({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  sidebarSearchSelector,
  notify,
  affectsSelector,
  watchMountedTargets,
  uiLang,
  t,
  agentIcon,
  sessionActivityAt,
}) {
  // 8. 左カラムのセッション検索に SQLite の部分一致を加える。
  whenReady(() => {

    const shellSelector = '[data-sidebar-content-shell]'
    const viewportSelector = '[data-sidebar-content-viewport]'
    const getScopes = () => [['all', t('全て', 'All')], ['project', t('プロジェクト', 'Project')], ['workspace', t('ワークスペース', 'Workspace')]]
    const localHost = 'local'
    const hasCjk = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff01-\uff60]/
    const formatDate = (date) => new Intl.DateTimeFormat(uiLang() === 'ja' ? 'ja-JP' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
    const state = () => features.history?.orca?.store?.getState?.()
    const pathKey = (value) => (value || '').replace(/\\/g, '/').replace(/(.)\/+$/, '$1').toLowerCase()
    const hostOf = (entry) => entry.executionHostId || entry.hostId || localHost
    const append = (parent, tag, className, content) => {
      const element = document.createElement(tag)
      element.className = className
      if (content != null) element.textContent = content
      parent?.append(element)
      return element
    }
    const icon = (parent, d) => {
      const ns = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(ns, 'svg')
      const line = document.createElementNS(ns, 'path')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('fill', 'none')
      svg.setAttribute('stroke', 'currentColor')
      svg.setAttribute('stroke-width', '2')
      svg.setAttribute('stroke-linecap', 'round')
      svg.setAttribute('aria-hidden', 'true')
      line.setAttribute('d', d)
      svg.append(line)
      parent.append(svg)
      return svg
    }
    const worktrees = (store) => Object.values(store?.worktreesByRepo || {}).flat()
    const projectKeyOf = (projectId, repoId) => projectId
      ? (projectId.startsWith('repo:') ? projectId : 'project:' + projectId)
      : (repoId ? 'repo:' + repoId : null)
    const getContext = (scope) => {
      if (scope === 'all') return { scope, scopePaths: [], executionHostScope: 'all' }
      const store = state()
      const trees = worktrees(store)
      const activeId = store?.activeWorktreeId
      const activeHost = store?.activeWorkspaceExecutionHostId || localHost
      const workspace = activeId && (store.getKnownWorktreeById?.(activeId, activeHost) ||
        trees.find((tree) => tree.id === activeId && hostOf(tree) === activeHost))
      const activePath = workspace?.path ?? activeId?.split('::').slice(1).join('::')
      const repoId = workspace?.repoId || store?.activeRepoId || activeId?.split('::')[0]
      const repos = Array.isArray(store?.repos) ? store.repos : []
      const repo = repos.find((entry) => entry.id === repoId && hostOf(entry) === activeHost)
      const setups = Array.isArray(store?.projectHostSetups) ? store.projectHostSetups : []
      const projectId = workspace?.projectId ?? repo?.projectId ??
        setups.find((setup) => setup.repoId === repoId && hostOf(setup) === activeHost)?.projectId
      const projectKey = projectKeyOf(projectId, repoId)
      const executionHostScope = scope === 'workspace' ? activeHost : 'all'
      const workspacePaths = []
      if (activePath && activeHost === localHost && hostOf(workspace || repo || {}) === localHost) {
        workspacePaths.push(activePath)
        for (const priorId of workspace?.priorWorktreeIds || []) {
          const [priorRepo, ...parts] = priorId.split('::')
          const priorPath = parts.join('::')
          if (priorRepo === repoId && priorPath &&
              !trees.some((tree) => tree.id !== workspace.id && hostOf(tree) === localHost &&
                pathKey(tree.path) === pathKey(priorPath))) workspacePaths.push(priorPath)
        }
      }
      let scopePaths = []
      let within
      if (scope === 'workspace') {
        const worktreeId = workspace?.id || activeId
        if (worktreeId) within = { kind: 'workspace', worktreeId }
        scopePaths = workspacePaths
      } else if (scope === 'project') {
        if (projectKey) within = { kind: 'project', projectKey }
        const matchesProject = (entry, id) => Boolean(id && id === repoId) || Boolean(projectKey &&
          (projectKeyOf(entry.projectId, id) === projectKey ||
            setups.some((setup) => setup.repoId === id && projectKeyOf(setup.projectId, id) === projectKey)))
        const paths = [
          ...workspacePaths,
          ...trees.filter((tree) => matchesProject(tree, tree.repoId) && hostOf(tree) === localHost).map((tree) => tree.path),
          ...repos.filter((entry) => matchesProject(entry, entry.id) && hostOf(entry) === localHost).map((entry) => entry.path),
          ...setups.filter((setup) => matchesProject(setup, setup.repoId) && hostOf(setup) === localHost).map((setup) => setup.path),
        ]
        scopePaths = [...new Map(paths.filter(Boolean).map((value) => [pathKey(value), value])).values()].sort()
      }
      return { scope, scopePaths, within, executionHostScope }
    }

    const searchNative = async (query, context) => {
      const { within, scope, executionHostScope, scopePaths } = context
      if (scope !== 'all' && !within && !scopePaths.length) return []
      const filters = {}
      if (!within && scope !== 'all') filters.scopePaths = scopePaths
      const request = { query, limit: 50, filters, ...(within ? { within } : {}) }
      const reply = await window.api?.aiVault?.searchSessions?.(request, executionHostScope)
      if (reply?.kind !== 'results') return null
      return (reply.hits || []).map((hit) => ({
        ...hit,
        sessionId: hit.sessionId || hit.structuredSession?.sessionId,
        executionHostId: hit.executionHostId || (executionHostScope === 'all' ? localHost : executionHostScope),
        filePath: hit.source?.filePath ?? hit.filePath,
        snippet: hit.evidence?.snippet ?? hit.snippet,
        fromNative: true,
      }))
    }

    const searchSqlite = async (query, { scope, scopePaths, executionHostScope }, current) => {
      const plugins = window.api?.plugins
      if (!hasCjk.test(query) || (executionHostScope !== 'all' && executionHostScope !== localHost) ||
          (scope !== 'all' && !scopePaths.length)) return
      if (!plugins?.invokeCommand) return null
      const prefs = features.prefs
      const pluginKey = prefs?.pluginKey?.()
      if (!pluginKey || !current()) return null
      try {
        const reply = await window.UIRuntime.invoke(pluginKey, 'search-cjk-sessions', { query, scopePaths, limit: 50 }, 10000)
        // The plugin command bridge returns the handler's result.
        if (typeof reply?.ok === 'boolean' && Array.isArray(reply.hits)) {
          return reply.ok ? reply.hits.map((hit) => ({ ...hit, executionHostId: localHost, fromSqlite: true })) : null
        }
      } catch {}
      return null
    }

    const idKey = (hit) => hit.sessionId && JSON.stringify([hostOf(hit), hit.agent, hit.sessionId])
    const fileKey = (hit) => hit.filePath && JSON.stringify([hostOf(hit), hit.agent, pathKey(hit.filePath)])
    const findSession = (hit, entries) => {
      const byId = entries.find((entry) => idKey(hit) && idKey(entry) === idKey(hit))
      if (byId) return byId
      const files = entries.filter((entry) => fileKey(hit) && fileKey(entry) === fileKey(hit) &&
        (!hit.sessionId || !entry.sessionId))
      return files.length === 1 ? files[0] : null
    }
    const searchTerms = (query) => [...new Set(query.split(/[\s\u3000]+/).filter(Boolean))]
      .sort((a, b) => b.length - a.length)
    const mergeHits = (native, sqlite, terms) => {
      const merged = []
      for (const hit of [...native, ...sqlite]) {
        const prior = findSession(hit, merged)
        if (!prior) {
          merged.push({ ...hit })
          continue
        }
        prior.sessionId ||= hit.sessionId
        prior.structuredSession ||= hit.structuredSession
        prior.filePath ||= hit.filePath
        prior.resumeCommand ||= hit.resumeCommand
        prior.updatedAt ||= hit.updatedAt
        prior.previewMessages ||= hit.previewMessages
        prior.title ||= hit.title
        prior.cwd ||= hit.cwd
        prior.branch ||= hit.branch
        if (hit.fromSqlite && hit.snippet) prior.snippet = hit.snippet
        prior.snippet ||= hit.snippet
        prior.fromSqlite ||= hit.fromSqlite
        prior.fromNative ||= hit.fromNative
        if (hit.fromSqlite) prior.sqliteScore = hit.score
      }
      const rank = (hit) => {
        const title = String(hit.title || '').toLowerCase()
        return (terms.every((term) => title.includes(term.toLowerCase())) ? 4 : 0) +
          (hit.fromNative && hit.fromSqlite ? 2 : 0) + (hit.fromSqlite && (hit.sqliteScore ?? hit.score) === 2 ? 1 : 0)
      }
      const time = sessionActivityAt
      return merged.sort((a, b) => rank(b) - rank(a) || time(b) - time(a))
    }
    const highlight = (parent, text, terms) => {
      if (!terms.length) {
        parent.append(document.createTextNode(text))
        return
      }
      const pattern = new RegExp(terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'giu')
      let offset = 0
      for (const match of text.matchAll(pattern)) {
        parent.append(document.createTextNode(text.slice(offset, match.index)))
        append(parent, 'mark', 'cue-vs-hl', match[0])
        offset = match.index + match[0].length
      }
      parent.append(document.createTextNode(text.slice(offset)))
    }
    const agentNames = new Map([
      ['codex', 'Codex'], ['claude', 'Claude'], ['antigravity', 'Antigravity'],
      ['antigravity-ide', 'Antigravity IDE'], ['opencode', 'OpenCode'], ['opencode2', 'OpenCode'], ['pi', 'Pi'],
    ])

    let mount, watcher, observedStore, unsubscribeStore
    let stopped = false, enabled = false, nextId = 0

    function mountSearch(viewport, searchBlock, nativeButton) {
      const listeners = resources.controller()
      const { signal } = listeners
      const id = 'cue-vs-list-' + ++nextId
      const box = append(null, 'div', 'cue-vs-box')
      const searchIcon = append(box, 'span', 'cue-vs-icon')
      searchIcon.setAttribute('aria-hidden', 'true')
      const searchSvg = icon(searchIcon, 'M21 21l-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z')
      searchSvg.classList.add('size-4')
      searchSvg.setAttribute('width', '16')
      searchSvg.setAttribute('height', '16')
      const input = append(box, 'input', 'cue-vs-input')
      input.type = 'text'
      input.placeholder = t('検索', 'Search')
      input.autocomplete = 'off'
      input.spellcheck = false
      input.setAttribute('aria-label', t('セッションを検索', 'Search sessions'))
      input.setAttribute('role', 'combobox')
      input.setAttribute('aria-autocomplete', 'list')
      input.setAttribute('aria-controls', id)
      input.setAttribute('aria-expanded', 'false')
      const clear = append(box, 'button', 'cue-vs-clear')
      clear.type = 'button'
      clear.hidden = true
      clear.title = t('検索をクリア', 'Clear search')
      clear.setAttribute('aria-label', clear.title)
      icon(clear, 'm6 6 12 12M18 6 6 18')
      const panel = append(null, 'div', 'cue-vs-panel')
      panel.hidden = true
      const scopeGroup = append(panel, 'div', 'cue-vs-scope')
      scopeGroup.setAttribute('role', 'radiogroup')
      scopeGroup.setAttribute('aria-label', t('検索範囲', 'Search scope'))
      const scopeButtons = getScopes().map(([value, label]) => {
        const button = append(scopeGroup, 'button', 'cue-vs-scope-btn', label)
        button.type = 'button'
        button.dataset.scope = value
        button.setAttribute('role', 'radio')
        return button
      })
      let scope = 'all'
      const paintScope = () => {
        for (const button of scopeButtons) {
          const selected = button.dataset.scope === scope
          button.setAttribute('aria-checked', String(selected))
          button.dataset.state = selected ? 'on' : 'off'
          button.tabIndex = selected ? 0 : -1
        }
      }
      paintScope()
      const results = append(panel, 'div', 'cue-vs-results')
      results.id = id
      results.setAttribute('role', 'listbox')
      results.setAttribute('aria-label', t('検索結果', 'Search results'))
      const header = append(results, 'div', 'cue-vs-header')
      header.setAttribute('role', 'status')

      const hideClass = 'cue-vs-native-hidden'
      const hidden = new Set()
      const syncSidebar = () => {
        if (box.nextElementSibling !== nativeButton) nativeButton.before(box)
        if (panel.previousElementSibling !== searchBlock) searchBlock.after(panel)
        const natives = new Set([nativeButton])
        if (!panel.hidden) {
          // The search button shares its navigation block with other buttons in the viewport.
          for (let branch = nativeButton; branch && branch !== viewport && branch.parentElement; branch = branch.parentElement) {
            for (const sibling of branch.parentElement.children) {
              if (sibling === branch || sibling === box || sibling === panel ||
                  sibling.matches('.pointer-events-none, [data-scrolled-under], .cue-nc-row')) continue
              if (hidden.has(sibling)) {
                natives.add(sibling)
              } else if (!sibling.hidden) {
                const style = getComputedStyle(sibling)
                if (style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse') {
                  natives.add(sibling)
                }
              }
            }
          }
        }
        for (const element of hidden) {
          if (!natives.has(element)) {
            element.classList.remove(hideClass)
            hidden.delete(element)
          }
        }
        for (const element of natives) {
          if (!element.classList.contains(hideClass)) {
            element.classList.add(hideClass)
            hidden.add(element)
          }
        }
      }

      let reqId = 0, timer, mergeTimer, contextKey, query = '', active = true, composing = false, opening = false, resultsStale = false
      let rows = [], selected = -1, renderedHits = [], listCache
      const lookupSessions = (scopePaths) => {
        const key = JSON.stringify(scopePaths)
        const now = Date.now()
        if (listCache?.key === key && listCache.expires > now) return listCache.promise
        const entry = { key, expires: now + 15000, promise: null }
        entry.promise = Promise.resolve().then(() => window.api?.aiVault?.listSessions?.({
          limit: 500, scopePaths, includeAntigravityIdeSessions: false, executionHostScope: localHost,
          ...(scopePaths.length ? { scopeOnly: true } : {}),
        })).then((reply) => (reply?.sessions || []).filter((item) => item.structuredSession).map((item) => ({
          ...item, sessionId: item.sessionId || item.structuredSession.sessionId,
        }))).catch(() => {
          if (listCache === entry) listCache = null
          return []
        })
        listCache = entry
        return entry.promise
      }
      const openHit = async (hit) => {
        if (!hit || !active || opening) return
        opening = true
        const toast = (title) => notify({ title, compact: true, autoCloseMs: 2500 })
        try {
          let structured = hit.structuredSession
          if (!structured && hit.fromSqlite) {
            const entries = await lookupSessions(getContext(scope).scopePaths)
            structured = findSession(hit, entries)?.structuredSession
          }
          if (!active) return
          if (structured) {
            const orca = features.history?.orca
            const initial = state()
            let result
            const status = await orca?.open?.(structured, {
              current: () => active,
              initialize: () => true,
              present: (_, detail) => { result = detail },
            })
            if (!active) return
            if (result?.kind === 'opened' || (!result && status === 'activated')) {
              const current = state()
              const workspaceId = structured.workspaceId
              if (workspaceId && current?.activeWorktreeId === initial?.activeWorktreeId &&
                  current?.activeWorkspaceExecutionHostId === initial?.activeWorkspaceExecutionHostId &&
                  (current?.activeWorktreeId !== workspaceId ||
                    (hostOf(hit) !== localHost && current?.activeWorkspaceExecutionHostId !== hostOf(hit)))) {
                if (hostOf(hit) === localHost) current?.setActiveWorktree?.(workspaceId)
                else current?.setActiveWorktree?.(workspaceId, hostOf(hit))
              }
              return
            }
          } else if (hit.resumeCommand) {
            if (window.api?.ui?.writeClipboardText) await window.api.ui.writeClipboardText(hit.resumeCommand)
            else await navigator.clipboard.writeText(hit.resumeCommand)
            if (active) toast(t('再開コマンドをコピーしました', 'Copied resume command'))
            return
          }
          toast(t('セッションを開けませんでした', 'Could not open session'))
        } catch {
          if (active) toast(t('セッションを開けませんでした', 'Could not open session'))
        } finally {
          opening = false
        }
      }
      const selectRow = (index, scroll = false) => {
        const update = (row, on) => {
          row?.classList.toggle('cue-vs-row-selected', on)
          row?.setAttribute('aria-selected', String(on))
        }
        update(rows[selected], false)
        selected = index
        const row = rows[index]
        update(row, true)
        if (row) input.setAttribute('aria-activedescendant', row.id)
        else input.removeAttribute('aria-activedescendant')
        if (scroll) row?.scrollIntoView?.({ block: 'nearest' })
      }
      const render = (hits, loading, terms, failed = false) => {
        const previous = renderedHits[selected]
        results.replaceChildren(header)
        results.setAttribute('aria-busy', String(loading))
        header.textContent = loading ? t('検索中…', 'Searching…') : hits.length ? t(hits.length + ' 件の結果', hits.length + (hits.length === 1 ? ' result' : ' results')) : ''
        renderedHits = hits
        if (!loading && !hits.length) {
          append(results, 'div', 'cue-vs-empty', failed ? t('検索できませんでした', 'Search failed') : t('一致するセッションがありません', 'No matching sessions'))
        }
        rows = hits.map((hit, index) => {
          const row = append(results, 'button', 'cue-vs-row')
          row.type = 'button'
          row.tabIndex = -1
          row.id = id + '-' + index
          row.dataset.index = String(index)
          row.setAttribute('role', 'option')
          row.setAttribute('aria-selected', 'false')
          const top = append(row, 'div', 'cue-vs-row-top')
          const agent = String(hit.agent || '')
          const name = agentNames.get(agent) || agent
          const badge = append(top, 'span', 'cue-vs-agent')
          agentIcon(badge, agent)
          badge.title = name
          badge.setAttribute('aria-label', name)
          const title = hit.title || hit.sessionId || t('無題のセッション', 'Untitled session')
          append(top, 'span', 'cue-vs-title', title).title = title
          const at = sessionActivityAt(hit)
          append(top, 'span', 'cue-vs-time', at ? formatDate(new Date(at)) : '')
          if (typeof hit.snippet === 'string' && hit.snippet) {
            highlight(append(row, 'div', 'cue-vs-snippet'), hit.snippet, terms)
          }
          const folder = hit.cwd?.split(/[\\/]/).filter(Boolean).at(-1)
          const meta = [folder, hit.branch].filter(Boolean).join(' · ')
          if (meta) append(row, 'div', 'cue-vs-meta', meta)
          return row
        })
        selected = -1
        const retained = previous && findSession(previous, hits)
        selectRow(retained ? hits.indexOf(retained) : -1)
      }
      const updateSearch = (delay) => {
        const nextQuery = input.value.trim()
        const context = getContext(scope)
        const nextKey = JSON.stringify(context)
        clear.hidden = input.value.length === 0
        const scopeChanged = nextKey !== contextKey
        if (nextQuery === query && !scopeChanged) return
        query = nextQuery
        contextKey = nextKey
        const request = ++reqId
        resources.clear(timer)
        resources.clear(mergeTimer)
        mergeTimer = null
        panel.hidden = !query
        input.setAttribute('aria-expanded', String(Boolean(query)))
        syncSidebar()
        const terms = searchTerms(query)
        if (!query) {
          resultsStale = false
          render([], false, terms)
          return
        }
        if (renderedHits.length && !scopeChanged) {
          resultsStale = true
          results.setAttribute('aria-busy', 'true')
          header.textContent = t('検索中…', 'Searching…')
        } else {
          resultsStale = false
          render([], true, terms)
        }
        const run = () => {
          let pending = 2
          const parts = [undefined, undefined]
          const current = () => active && request === reqId
          const flush = () => {
            mergeTimer = null
            if (!current()) return
            resultsStale = false
            const merged = mergeHits(parts[0] || [], parts[1] || [], terms)
            if (merged.some((hit) => hit.fromSqlite && !hit.structuredSession)) void lookupSessions(context.scopePaths)
            render(merged, pending > 0, terms, parts.includes(null) && !parts.some(Array.isArray))
          }
          const complete = (index, hits) => {
            if (!current()) return
            parts[index] = hits
            pending--
            if (pending > 0) {
              if (Array.isArray(hits)) {
                resources.clear(mergeTimer)
                mergeTimer = resources.timeout(flush, 40)
              }
            } else {
              resources.clear(mergeTimer)
              flush()
            }
          }
          searchNative(nextQuery, context).then((hits) => complete(0, hits), () => complete(0, null))
          searchSqlite(nextQuery, context, current).then((hits) => complete(1, hits), () => complete(1, null))
        }
        if (delay) timer = resources.timeout(run, delay)
        else run()
      }
      const clearQuery = () => {
        input.value = ''
        composing = false
        updateSearch(0)
        input.focus()
      }
      const setScope = (button) => {
        if (scope !== button.dataset.scope) {
          scope = button.dataset.scope
          paintScope()
          updateSearch(0)
        }
      }
      resources.listen(input, 'input', (event) => {
        clear.hidden = input.value.length === 0
        if (!composing && !event.isComposing) updateSearch(180)
      }, { signal })
      resources.listen(input, 'compositionstart', () => { composing = true }, { signal })
      resources.listen(input, 'compositionend', () => { composing = false; updateSearch(180) }, { signal })
      resources.listen(clear, 'click', clearQuery, { signal })
      resources.listen(scopeGroup, 'click', (event) => {
        const button = event.target.closest('.cue-vs-scope-btn')
        if (button) setScope(button)
      }, { signal })
      resources.listen(results, 'click', (event) => {
        if (resultsStale) return
        const row = event.target.closest('.cue-vs-row')
        if (!row) return
        selectRow(Number(row.dataset.index))
        void openHit(renderedHits[selected])
      }, { signal })
      const onKey = (event) => {
        if (composing || event.isComposing || event.keyCode === 229) return
        const scopeIndex = scopeButtons.indexOf(event.target)
        if (event.key === 'Escape' && input.value) clearQuery()
        else if (scopeIndex >= 0) {
          const offset = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 :
            ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 0
          if (!offset) return
          const next = scopeButtons[(scopeIndex + offset + scopeButtons.length) % scopeButtons.length]
          setScope(next)
          next.focus()
        } else if (event.key === 'ArrowDown' && rows.length) {
          selectRow(Math.min(selected + 1, rows.length - 1), true)
          input.focus()
        } else if (event.key === 'ArrowUp' && rows.length) {
          selectRow(selected <= 0 ? rows.length - 1 : selected - 1, true)
          input.focus()
        } else if (event.key === 'Enter' && event.target === input && rows.length && !resultsStale) {
          if (selected < 0) selectRow(0)
          void openHit(renderedHits[selected])
        } else return
        event.preventDefault()
        event.stopPropagation()
      }
      resources.listen(box, 'keydown', onKey, { signal })
      resources.listen(panel, 'keydown', onKey, { signal })
      const transferFocus = document.activeElement === nativeButton
      updateSearch(0)
      if (transferFocus) input.focus()
      const syncContext = () => { if (query && scope !== 'all' && !composing) updateSearch(0) }
      return {
        nativeButton, viewport, searchBlock, box, panel,
        mounted: () => box.isConnected && panel.isConnected,
        owns: (node) => box.contains(node) || panel.contains(node),
        panelOpen: () => !panel.hidden,
        syncContext,
        sync: () => {
          syncSidebar()
          syncContext()
        },
        stop: () => {
          active = false
          reqId++
          resources.clear(timer)
          resources.clear(mergeTimer)
          mergeTimer = null
          listeners.abort()
          const transfer = box.contains(document.activeElement) || panel.contains(document.activeElement)
          box.remove()
          panel.remove()
          for (const element of hidden) element.classList.remove(hideClass)
          if (transfer && nativeButton.isConnected) nativeButton.focus()
        },
      }
    }

    const watchContext = () => {
      const source = features.history?.orca?.store
      if (source === observedStore) return
      unsubscribeStore?.()
      observedStore = source
      const snapshot = (current) => [current?.activeWorktreeId, current?.activeWorkspaceExecutionHostId,
        current?.activeRepoId, current?.worktreesByRepo, current?.repos, current?.projectHostSetups]
      let previous = snapshot(source?.getState?.())
      unsubscribeStore = source?.subscribe?.((current) => {
        const next = snapshot(current)
        if (next.some((value, index) => value !== previous[index])) mount?.syncContext()
        previous = next
      })
      mount?.syncContext()
    }
    let scanFrame = null
    const scheduleScan = () => {
      if (scanFrame !== null || !enabled || stopped) return
      scanFrame = resources.frame(() => {
        scanFrame = null
        scan()
      })
    }
    const cleanupOrphans = (keepMount = null) => {
      for (const el of document.querySelectorAll('.cue-vs-box')) {
        if (!keepMount || el !== keepMount.box) el.remove()
      }
      for (const el of document.querySelectorAll('.cue-vs-panel')) {
        if (!keepMount || el !== keepMount.panel) el.remove()
      }
      if (!keepMount) {
        for (const el of document.querySelectorAll('.cue-vs-native-hidden')) {
          el.classList.remove('cue-vs-native-hidden')
        }
      }
    }
    const scan = () => {
      if (scanFrame !== null) resources.cancelFrame(scanFrame)
      scanFrame = null
      if (!enabled || stopped) return
      const shell = document.querySelector(shellSelector)
      const viewport = shell?.querySelector(viewportSelector)
      const nativeButton = viewport?.querySelector(sidebarSearchSelector)
      let searchBlock = nativeButton
      while (searchBlock && searchBlock.parentElement !== viewport) searchBlock = searchBlock.parentElement
      if (mount && (mount.nativeButton !== nativeButton || mount.viewport !== viewport ||
          mount.searchBlock !== searchBlock || !mount.mounted())) {
        mount.stop()
        mount = null
      }
      cleanupOrphans(mount)
      if (searchBlock && !mount) mount = mountSearch(viewport, searchBlock, nativeButton)
      else mount?.sync()
      if (mount) watchContext()
    }
    const ensureWatcher = () => {
      if (watcher || !enabled || stopped) return
      const searchMutationSelector = `${viewportSelector}, ${sidebarSearchSelector}, [data-worktree-id]`
      watcher = watchMountedTargets(
        () => [document.querySelector(shellSelector)],
        shellSelector,
        { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current', 'data-worktree-id'] },
        (records) => {
          if (!mount || !mount.mounted() || mount.panelOpen()) {
            if (records.some((record) => !mount?.owns(record.target))) scheduleScan()
            return
          }
          const relevant = records.filter((record) => !mount.owns(record.target))
          if (relevant.some((record) => record.type === 'attributes' || affectsSelector([record], searchMutationSelector, false))) {
            scheduleScan()
          }
        },
        () => scan(),
      )
    }
    const teardown = () => {
      if (scanFrame !== null) resources.cancelFrame(scanFrame)
      scanFrame = null
      watcher?.disconnect()
      watcher = null
      unsubscribeStore?.()
      observedStore = unsubscribeStore = null
      mount?.stop()
      mount = null
      cleanupOrphans(null)
    }
    cleanupOrphans(null)
    const applyPref = () => {
      const next = pref('enableJapaneseSearch')
      if (stopped || enabled === next) return
      enabled = next
      if (!enabled) { teardown(); return }
      ensureWatcher()
      scan()
      void features.history?.ready?.then(() => {
        if (enabled && !stopped && mount) watchContext()
      })
    }
    const unsubscribe = onPrefChange(applyPref)
    features.vaultSearch = {
      stop: () => {
        stopped = true
        unsubscribe()
        teardown()
      },
    }
    const prefsReady = features.prefs?.ready
    if (prefsReady) void Promise.resolve(prefsReady).then(applyPref, applyPref)
    else applyPref()
  })
}
function mountNewChat({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  sidebarSearchSelector,
  dismiss,
  notify,
  affectsSelector,
  isLiveOutput,
  watchMountedTargets,
  fiberPropsOf,
  t,
  isProjectWorktreeBlocked,
  syncFlatRepoClasses,
  agentIcon,
  motionMs,
  exitAnimation,
  createTab,
  paintTab,
  tabMenuItem,
  invokeWorker,
}) {
  // 9. 左上とワークツリー行から、Orca の新規エージェントタブを開く。
  whenReady(() => {
    const { parseRowHost, workspaceKindOf } = window.UIRuntime.orca

    const shellSelector = '[data-sidebar-content-shell]'
    const worktreeSelector = '[data-sidebar-projects-list] [data-worktree-id][role="option"]'
    const surfaceSelector = '[data-worktree-card-surface]'
    const timeSelector = '[data-worktree-card-hover-trigger] [data-worktree-card-slot="time"]'
    const paneHostSelector = '[data-retained-pane-host], [data-workspace-shell-content]'
    const homeGroupSelector = '[data-workspace-shell-content]'
    const tabStripSelector = '[data-tab-group-strip-id] .terminal-tab-strip'
    const titlebarTabsSelector = '.titlebar #titlebar-tabs'
    const navigationSelector = '.compact-agent-row, .terminal-tab-strip [data-tab-id], [data-thread-target]'
    const navigationIgnore = '[data-tab-close-button], .cue-row-actions, .cue-row-btn'
    const byWorktreeKey = 'cue:last-agent-by-wt'
    const lastAgentKey = 'cue:last-agent'
    const draftKey = 'cue:new-chat-draft'
    const newChatLabel = () => t('新しいチャット', 'New chat')
    // 24 の格子の square-pen を 16px に縮めると縦横の線が画素の境目に乗ってにじみ、太く見える。
    // 16 の格子で描き、縦横の線を .5 に置いて 1px で出す。
    const penIcon = (size) => `<svg class="cue-pen" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 2.5h-3a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-3"/><path d="m11.5 2.5 2 2L8 10l-2.5.5L6 8z"/></svg>`
    const icon =(size, paths) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
    const folder = icon(14, '<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2Z"/>')
    const plus = icon(14, '<path d="M12 5v14M5 12h14"/>')
    const folderPlus = icon(14, '<path d="M20 20H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2ZM12 10v6m-3-3h6"/>')
    const read = (key, fallback) => {
      try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
    }
    // 入力欄は Orca の部品をそのまま使う。添付・権限・モデル・@・/・音声入力・下書きはすべて純正が持つ。
    const composerScope = 'cue:new-chat'
    let composerPromise = null
    const loadComposer = () => composerPromise ??= Promise.resolve()
      .then(() => window.UIRuntime.orca.loadChatComposer(invokeWorker))
      .catch((cause) => { console.warn('[cue:new-chat] composer', cause); return { missing: ['composer'] } })
      .then((composer) => {
        if (!composer?.missing?.length) return composer
        composerPromise = null
        console.warn('[Chat UI Enhance] new-chat composer missing:', composer.missing.join(', '))
        notify({
          key: 'cue-missing-new-chat',
          title: t('Chat UI Enhance: 一部の内部フックが未接続です', 'Chat UI Enhance: Some Orca hooks are missing'),
          body: `composer: ${composer.missing.join(', ')}`,
          autoCloseMs: 8000,
        })
        return null
      })
    let launchSequence = 0, lastRemembered = 0, memoryDraft = ''
    const lastRememberedByWorktree = new Map()
    const readDraft = () => {
      try { return localStorage.getItem(draftKey) ?? '' } catch { return memoryDraft }
    }
    const writeDraft = (value) => {
      const next = typeof value === 'string' ? value : ''
      memoryDraft = next
      try {
        if (next) localStorage.setItem(draftKey, next)
        else localStorage.removeItem(draftKey)
      } catch {}
    }
    const clearSubmittedDraft = (view) => {
      if (view && typeof view.submittingDraft === 'string' && readDraft() === view.submittingDraft) writeDraft('')
    }
    const lastAgent = () => {
      try { return localStorage.getItem(lastAgentKey) } catch { return null }
    }
    const remember = (wid, agent, sequence) => {
      try {
        if (sequence > (lastRememberedByWorktree.get(wid) || 0)) {
          localStorage.setItem(byWorktreeKey, JSON.stringify({ ...read(byWorktreeKey, {}), [wid]: agent }))
          lastRememberedByWorktree.set(wid, sequence)
        }
        if (sequence > lastRemembered) {
          localStorage.setItem(lastAgentKey, agent)
          lastRemembered = sequence
        }
      } catch {}
    }
    const error = (title = t('新しいチャットを開けませんでした', 'Could not open new chat')) => notify({ title, compact: true, autoCloseMs: 2500 })
    const quickLaunch = () => features.prefs?.get?.('enableNewChatQuickLaunch') === true

    const loadOrca = async () => {
      const { resolved, hasPreloads } = await window.UIRuntime.orca.loadNewChat()
      const requiredKeys = Object.keys(resolved)
      diagnostics.missing = requiredKeys.filter((k) => !resolved[k])
      diagnostics.ready = diagnostics.missing.length === 0
      if (hasPreloads && diagnostics.missing.length > 0) {
        console.warn('[Chat UI Enhance] new-chat loadOrca missing:', diagnostics.missing.join(', '))
        notify({
          key: 'cue-missing-new-chat',
          title: t('Chat UI Enhance: 一部の内部フックが未接続です', 'Chat UI Enhance: Some Orca hooks are missing'),
          body: `new-chat: ${diagnostics.missing.join(', ')}`,
          autoCloseMs: 8000,
        })
      }
      return resolved
    }

    const diagnostics = { ready: false, missing: [] }

    let stopped = false
    let lifetime = null, adapterPromise, orca, unsubscribeStore, observer
    let topRow, home, menu, lastWorktree, pendingFocus, pendingActivation, quickMode
    let queued = false, frame = null
    const pens = new Map()
    let flatPairs
    const state = () => orca?.store?.getState()
    const treeHost = (tree) => tree?.hostId || tree?.executionHostId
    let indexedWorktrees, treesById
    const findTree = (current, wid, host) => {
      if (host) {
        const known = current?.getKnownWorktreeById?.(wid, host)
        if (known) return known
      }
      const groups = current?.worktreesByRepo
      if (!treesById || groups !== indexedWorktrees) {
        indexedWorktrees = groups
        treesById = new Map()
        for (const tree of Object.values(groups ?? {}).flat()) {
          const matches = treesById.get(tree.id)
          if (matches) matches.push(tree)
          else treesById.set(tree.id, [tree])
        }
      }
      const matches = treesById.get(wid) ?? []
      if (host) return matches.find((item) => (treeHost(item) || 'local') === host)
      if (matches.length === 1) return matches[0]
      if (!matches.length) return current?.getKnownWorktreeById?.(wid)
    }
    const rowInfo = (row, current) => {
      const wid = row.dataset.worktreeId
      const identity = row.dataset.worktreeHostIdentity
      const rowHost = (identity && parseRowHost(identity)) || undefined
      const tree = findTree(current, wid, rowHost) ??
        fiberPropsOf(row.querySelector(surfaceSelector), (props) => props.worktree?.id === wid)?.worktree
      const host = rowHost || treeHost(tree)
      return { wid, host, tree, row }
    }
    const worktreeRows = (root, current) => [...root.querySelectorAll(worktreeSelector)].map((row) => rowInfo(row, current))
    const worktree = (target, current = state()) => {
      const { wid, host, row } = target
      const tree = target.tree ?? findTree(current, wid, host)
      if (!tree && !row?.isConnected) return null
      const branch = tree?.branch?.replace(/^refs\/heads\//, '')
      const fallback = tree?.path || wid.split('::').at(-1)
      const repo = current?.repos?.find((item) => item.id === tree?.repoId)?.displayName
      const name = tree?.displayName || branch || row?.querySelector('[data-worktree-title-inline-rename]')?.textContent?.trim() ||
        fallback.split(/[\\/]/).filter(Boolean).at(-1) || repo || wid
      return { wid, host: host || treeHost(tree), row, name, repo, repoId: tree?.repoId ?? target.repoId }
    }
    const targetDisplayName = (target) => (target && isProjectWorktreeBlocked(target.repoId) && target.repo) ? target.repo : (target?.name || '')
    const worktreeKey = ({ wid, host }) => JSON.stringify([wid, host ?? 'local'])
    const isVirtualWorktree = (id) => !id || id === 'global-floating-terminal' || id === 'orca:thread-home'
    const worktrees = () => {
      const current = state()
      const rows = worktreeRows(document, current)
      const stored = Object.values(current?.worktreesByRepo ?? {}).flat()
        .filter((tree) => !isVirtualWorktree(tree.id))
        .map((tree) => ({ wid: tree.id, host: treeHost(tree), tree }))
      const entries = new Map()
      for (const entry of [...rows, ...stored]) {
        const target = worktree(entry, current)
        if (target && !entries.has(worktreeKey(target))) entries.set(worktreeKey(target), target)
      }
      return [...entries.values()]
    }
    const destination = (rows, current = state()) => {
      const currentId = current?.activeWorktreeId
      if (!isVirtualWorktree(currentId)) {
        const host = current.activeWorkspaceExecutionHostId ?? undefined
        const row = rows.find((item) => item.wid === currentId && (!host || item.host === host)) ??
          rows.find((item) => item.wid === currentId && item.row.matches('[aria-current="page"]'))
        const active = worktree({ wid: currentId, host, row: row?.row, tree: row?.tree }, current)
        if (active) {
          lastWorktree = { wid: active.wid, host: active.host }
          return active
        }
      }
      const previous = lastWorktree && worktree({
        ...lastWorktree, ...rows.find((item) => item.wid === lastWorktree.wid &&
          (!lastWorktree.host || item.host === lastWorktree.host || !item.host)),
      }, current)
      const stored = Object.values(current?.worktreesByRepo ?? {}).flat()
        .find((tree) => !isVirtualWorktree(tree?.id))
      return previous || (rows.length ? worktree(rows[0], current) :
        stored ? worktree({ wid: stored.id, tree: stored }, current) : null)
    }
    const workspaceState = (current, target) =>
      target.host && target.host !== current.activeWorkspaceExecutionHostId
        ? { ...current, activeWorktreeId: target.wid, activeWorkspaceExecutionHostId: target.host }
        : current
    const choices = (target, current = state()) => {
      const empty = { agents: [], terminalOnly: [], initial: null, immediate: null, detected: null }
      if (!target || !current || !orca.detectedIds || !orca.preferences) return empty
      const context = workspaceState(current, target)
      const detected = orca.detectedIds(context, target.wid) ?? null
      const found = Array.isArray(detected) ? detected : []
      const workspace = { kind: workspaceKindOf(target.wid), worktreeId: target.wid }
      const prefs = orca.preferences(context, target.wid)
      const disabled = new Set(prefs?.disabledTuiAgents ?? current.settings?.disabledTuiAgents)
      const availability = orca.nativeAvailability
      const endpoint = availability?.availabilityTarget(context, workspace)
      const candidates = new Set(found)
      if (availability) {
        for (const agent of orca.available?.(context, workspace, detected) ?? []) candidates.add(agent)
        // Orca's launchable-agent list can omit a provider until its first snapshot.
        const statuses = context.hostStatuses ?? orca.hostStatuses?.()
        if (endpoint && statuses) {
          for (const agent of orca.hostAgents?.(endpoint.executionHostId, statuses) ?? []) candidates.add(agent)
        }
      }
      let needsAvailability = false
      const installed = [...candidates].filter((agent) => {
        if (typeof agent !== 'string' || agent === 'auto' || agent === 'blank' || disabled.has(agent)) return false
        const program = availability?.programStatus(context, agent, workspace, detected)?.program
        if (program === 'unlearned' || program === 'unknown') needsAvailability = true
        return program === 'available' || found.includes(agent)
      })
      const agents = installed.includes('opencode2') ? installed.filter((agent) => agent !== 'opencode') : installed
      // 純正の切り替えに出てこない、端末だけで動くエージェント
      const terminalOnly = availability ? agents.filter((agent) =>
        availability.programStatus(context, agent, workspace, detected)?.chatEligibility === 'no') : agents
      const active = activeTabAgent(current, target)
      const activeHere = target.wid === current.activeWorktreeId ? active : null
      const previous = read(byWorktreeKey, {})
      const perWorktree = Object.hasOwn(previous, target.wid) ? previous[target.wid] : null
      const globalAgent = lastAgent()
      const initial = [activeHere, perWorktree, active, prefs?.defaultTuiAgent, globalAgent].find((agent) => agents.includes(agent)) ?? agents[0]
      const immediate = [prefs?.defaultTuiAgent, perWorktree, globalAgent].find((agent) => agents.includes(agent)) ?? agents[0]
      return { agents, terminalOnly, initial, immediate, detected, endpoint, needsAvailability }
    }
    const waitForAvailability = async ({ endpoint, needsAvailability }, signal) => {
      const availability = orca.nativeAvailability
      if (!availability || !needsAvailability || !endpoint?.target || endpoint.runtimeId === undefined || signal.aborted) return
      if (Array.isArray(endpoint.hostCapabilities) &&
          !endpoint.hostCapabilities.includes('agent-session.structured.availability.v1')) return
      const readModel = () => availability.availabilityModel?.(endpoint.executionHostId, endpoint.runtimeId, endpoint.pairingRevision)
      const initial = readModel()
      if (initial?.state === 'received') return
      const { promise, resolve } = Promise.withResolvers()
      let unsubscribe, release, timer
      signal.addEventListener('abort', resolve, { once: true })
      try {
        unsubscribe = availability.onAvailabilityChange(() => {
          if (!availability.availabilityModel || readModel() !== initial) resolve()
        })
        release = availability.watchAvailability(endpoint)
        timer = resources.timeout(resolve, 1200, resolve)
        await promise
      } finally {
        resources.clear(timer)
        signal.removeEventListener('abort', resolve)
        try { unsubscribe?.() } finally { release?.() }
      }
    }
    const agentName = (agent) => orca?.agentLabel?.(agent) ||
      ({ claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode', opencode2: 'OpenCode 2', pi: 'Pi' })[agent] || agent
    const titleFor = (target, agent) => {
      const loc = target && isProjectWorktreeBlocked(target.repoId) && target.repo
        ? targetDisplayName(target)
        : [...new Set([target?.repo, target?.name].filter(Boolean))].join(' / ')
      return [newChatLabel(), loc, agent && agentName(agent)].filter(Boolean).join(' · ')
    }

    const activeTabAgent = (current, target) => {
      const groups = current?.unifiedTabsByWorktree
      if (groups && typeof groups === 'object') {
        const wid = current.activeWorktreeId || target?.wid
        const list = Array.isArray(groups[wid]) ? groups[wid] : Object.values(groups).flat()
        const tab = (current.activeTabId && list.find((item) => item?.id === current.activeTabId)) ||
          (target?.wid && Array.isArray(groups[target.wid]) ? groups[target.wid].find((item) => item?.isActive || item?.active) : null)
        const agent = tab?.agentSessionAgent || tab?.agent
        if (typeof agent === 'string' && agent) return agent
      }
      const focused = document?.querySelector('.compact-agent-row[data-focused-agent-pane="true"] [data-agent-icon]')
        ?? document?.querySelector('.terminal-tab-strip [data-tab-id][data-active="true"] [data-agent-icon]')
      return focused?.dataset?.agentIcon || null
    }
    const closeMenu = (restoreFocus = false) => {
      if (!menu) return
      const { element, button, onChoice } = menu
      menu = null
      element.removeEventListener('click', onChoice)
      dismiss(element)
      button.setAttribute('aria-expanded', 'false')
      if (restoreFocus && button.isConnected) button.focus({ preventScroll: true })
    }
    // 送信したあと、入力欄が会話の入力欄の場所へそのまま降りる。動くのは見た目だけの面で、本物の入力欄はすぐ使える。
    // 会話の画面が 0.5 秒以内に出ないときは、面をその場で消すだけにする。
    const composers = () => [...document.querySelectorAll('[data-native-chat-root] .native-chat-composer-card')]
    const carryComposer = (view) => {
      const duration = motionMs('--cue-dur-morph')
      const from = duration && view.root.isConnected && view.root.querySelector('.native-chat-composer-card')?.getBoundingClientRect()
      if (!from?.width || !view.knownComposers) return
      const surface = document.createElement('div')
      surface.className = 'cue-home-carry'
      surface.setAttribute('aria-hidden', 'true')
      const place = ({ left, top, width, height }) => ({ left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' })
      Object.assign(surface.style, place(from))
      document.body.append(surface)
      const deadline = Date.now() + 500
      const step = () => {
        if (!surface.isConnected) return
        const target = composers().find((el) => !view.knownComposers.has(el) && el.getBoundingClientRect().width &&
          el.checkVisibility?.({ visibilityProperty: true }) !== false)
        if (!target) {
          if (Date.now() < deadline) resources.frame(step)
          else dismiss(surface)
          return
        }
        const easing = 'cubic-bezier(.2, .8, .2, 1)'
        // 着くまで本物を隠し、重なってから面だけを消す（二重に見せない）
        target.animate([{ opacity: 0 }, { opacity: 0, offset: .6 }, { opacity: 1, offset: .62 }, { opacity: 1 }], { duration })
        surface.animate([{ opacity: 1 }, { opacity: 1, offset: .65 }, { opacity: 0 }], { duration, fill: 'forwards' })
        const animation = surface.animate([place(from), place(target.getBoundingClientRect())], { duration, easing, fill: 'forwards' })
        const remove = () => surface.remove()
        animation.finished.then(remove, remove)
      }
      resources.frame(step)
    }
    const markTrigger = ({ anchor, trigger }, open) => {
      anchor?.classList.toggle('cue-nc-open', open)
      trigger?.setAttribute('aria-expanded', String(open))
    }
    // launched には、送信で開いた会話のタブ ID（わからなければ true）を渡す。
    const closeHome = (restoreFocus = false, launched = false) => {
      if (!home) return
      if (launched) carryComposer(home)
      const { root, tab, trigger, controller, switching, active, composer } = home
      markTrigger(home, false)
      home = null
      closeMenu()
      switching?.abort()
      controller.abort()
      // 送信の途中で閉じることがあるので、部品を外すのは純正の処理が一区切りしてから
      const unmount = () => composer?.unmount()
      const release = () => { resources.timeout(unmount, 0, unmount) }
      if (root.isConnected) dismiss(root, release)
      else release()
      if (features.globalTabs?.enabled) features.globalTabs.settleDraft(launched ? (typeof launched === 'string' ? launched : state()?.activeTabId) : null)
      tab.remove()
      observer?.refresh()
      if (restoreFocus && active && trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
    // ほかのタブへ移ったときは閉じずに裏へ回す。入力・選択・読み込みはそのまま続く。
    const parkHome = () => {
      if (!home?.active) return
      const view = home
      closeMenu()
      view.active = false
      view.awaitingProject = null
      view.waitingPane = false
      markTrigger(view, false)
      view.root.remove()
      attachHomeTab(view)
      syncHome(view)
      observer?.refresh()
    }
    const focusHome = (view) => { if (view.active && view.ready) view.composer?.focus() }
    const showHome = (view) => {
      if (!view.active) {
        const current = state()
        if (current?.activeView && current.activeView !== 'terminal') current.setActiveView?.('terminal')
        view.active = true
        view.root.dataset.resumed = 'true'   // 出し直すときは登場の動きを付けない（ほかのタブと同じ）
        markTrigger(view, true)
        const pane = homePane()
        view.waitingPane = !pane
        pane?.append(view.root)
        view.navigation = navigation()
        attachHomeTab(view)
        syncHome(view)
        observer?.refresh()
      }
      focusHome(view)
    }
    const finishLaunch = (target, agent, sequence, signal) => {
      if (signal.aborted) return
      remember(target.wid, agent, sequence)
      const rows = worktreeRows(document, state())
      const row = rows.find((item) => item.wid === target.wid &&
        (item.host === target.host || item.row === target.row))?.row ??
        (rows.filter((item) => item.wid === target.wid).length === 1 ? rows.find((item) => item.wid === target.wid).row : null)
      if (!features.history?.expandWorktree?.(target.wid, row)) {
        row?.querySelector('.compact-agent-summary-button[aria-expanded="false"]')?.click()
      }
      sync()
    }
    const tabCount = (current, wid) => {
      const tabs = current?.unifiedTabsByWorktree?.[wid]
      return Array.isArray(tabs) ? tabs.length : 0
    }
    const surfaceReady = (current, { wid, host, tabId, beforeTabId, beforeCount }) => {
      if (wid && current?.activeWorktreeId && current.activeWorktreeId !== wid) return false
      if (host && (current?.activeWorkspaceExecutionHostId || 'local') !== host) return false
      if (tabId) {
        if (current?.activeTabId === tabId) return true
        const tabs = current?.unifiedTabsByWorktree?.[wid]
        return Array.isArray(tabs) && tabs.some((entry) => (entry?.id ?? entry?.tabId ?? entry) === tabId)
      }
      return current?.activeTabId !== beforeTabId || tabCount(current, wid) > beforeCount
    }
    // チャットで開くときの起動計画に、添付と選んだスキルを載せる。端末で開くエージェントなら null（呼び出し側がパスを文章に添える）。
    const planWithExtras = (current, target, agent, { requestId, prompt, options, files, skills }) => {
      if (!orca.planLaunch || !orca.sealPlan) return null
      const chosen = Object.keys(options).length ? { launchOptions: options, chatLaunchOptions: options } : {}
      const plan = orca.planLaunch(workspaceState(current, target), {
        requestId, agent, workspace: { kind: workspaceKindOf(target.wid), worktreeId: target.wid },
        prompt: prompt ?? '', promptDelivery: 'auto-submit', ...chosen,
      })
      if (plan?.route !== 'structured-native-chat') return null
      return orca.sealPlan({
        ...plan,
        ...(files.length ? { promptAttachments: files.map(({ path, connectionId }) => ({ path, previewUri: '', ...(connectionId ? { connectionId } : {}) })) } : {}),
        ...(skills.length ? { promptSkills: skills } : {}),
      })
    }
    const launch = async (target, agent, { prompt, files = [], skills = [], options = {}, onSurfaceReady, onSurfacePending } = {}) => {
      const signal = lifetime.signal
      let focusIntent
      try {
        const current = state()
        if (!orca?.launch || !orca.focus || typeof current?.setActiveWorktree !== 'function' ||
            !worktree(target, current) || !choices(target, current).agents.includes(agent)) {
          error()
          return false
        }
        const sequence = ++launchSequence
        const choicesArgs = Object.keys(options).length ? { sessionOptions: options, chatSessionOptions: options } : {}
        const requestId = window.crypto.randomUUID()
        const plan = files.length || skills.length ? planWithExtras(current, target, agent, { requestId, prompt, options, files, skills }) : null
        // 端末で開く場合は添付の仕組みがないので、パスを文章に添える。
        const text = files.length ? [prompt, files.map(({ path }) => (/\s/.test(path) ? `"${path}"` : path)).join(' ')].filter(Boolean).join('\n\n') : prompt
        focusIntent = pendingFocus = orca.focus()
        const before = { wid: target.wid, host: target.host || 'local', tabId: null, beforeTabId: current.activeTabId, beforeCount: tabCount(current, target.wid) }
        const outcome = orca.launch({
          agent, worktreeId: target.wid, focusIntent, ...(plan ? { agentSessionLaunchPlan: plan } : { requestId }),
          launchSource: 'tab_bar_quick_launch', workspaceExecutionHostId: target.host,
          ...(text ? { prompt: text, promptDelivery: 'auto-submit' } : {}),
          ...choicesArgs,
        })
        if (!outcome?.surface || 'refused' in outcome) {
          focusIntent.cancel()
          if (!outcome?.refused?.failureNotified) error()
          return false
        }
        before.tabId = outcome.surface.tabId ?? null
        // Native tab creation selects the tab in its group. Switch the visible workspace
        // without spawning its default tab, which would compete with the new surface.
        const active = state()
        if (active.activeView !== 'terminal') active.setActiveView?.('terminal')
        if (active.activeWorktreeId !== target.wid ||
            (target.host && (active.activeWorkspaceExecutionHostId || 'local') !== target.host)) {
          if (target.repoId && active.activeRepoId !== target.repoId) active.setActiveRepo?.(target.repoId)
          active.setActiveWorktree(target.wid, target.host, { skipActivationSpawn: true })
        }
        if (outcome.surface.kind === 'local-terminal' || surfaceReady(state(), before)) onSurfaceReady?.(outcome.surface.kind, before.tabId)
        else onSurfacePending?.(before)
        if (outcome.surface.kind === 'local-terminal') {
          state()?.setActiveTabType?.('terminal', target.wid)
          orca.terminalFocus?.(outcome.surface.tabId, undefined, {
            shouldFocus: () => !signal.aborted && state()?.activeWorktreeId === target.wid,
          })
        }
        if (outcome.structuredSettlement) {
          const result = await outcome.structuredSettlement
          if (result?.kind !== 'structured' && result?.kind !== 'terminal') {
            if (!signal.aborted && !result?.notified) error()
            return false
          }
        } else if (outcome.terminalCompletion) {
          const result = await outcome.terminalCompletion
          if (result?.outcome?.status !== 'created') {
            if (!signal.aborted) error()
            return false
          }
        }
        finishLaunch(target, agent, sequence, signal)
        return !signal.aborted
      } catch {
        focusIntent?.cancel()
        if (!signal.aborted) error()
        return false
      }
    }
    const prepareChoices = async (target, signal) => {
      let options = choices(target)
      if (options.detected === null && orca.detect) {
        let timer
        try {
          await Promise.race([
            orca.detect(workspaceState(state(), target), target.wid),
            new Promise((resolve) => { timer = resources.timeout(resolve, 1500, resolve) }),
          ])
        } catch (cause) {
          console.warn('[cue:new-chat] agent detection', cause)
        } finally {
          resources.clear(timer)
        }
        if (signal.aborted) return null
        options = choices(target)
      }
      if (options.needsAvailability) {
        await waitForAvailability(options, signal)
        if (signal.aborted) return null
        options = choices(target)
      }
      return options
    }
    // 選択肢の表示は純正の計算に任せ、この画面で選んだもの（picks）だけを起動時に渡す（既定の解決は Orca）。
    const refreshOptions = (view) => {
      view.options = view.host.optionsFor({
        agent: view.agent, target: view.endpoint?.target, settings: state()?.settings, catalog: view.catalog, picks: view.picks,
      })
    }
    const setOption = (view, id, value) => {
      if (view.busy) return
      view.picks = { ...view.picks, [id]: value }
      refreshOptions(view)
      if (id === 'model') {   // 新しいモデルにない推論などは既定へ戻す
        const usable = ([key, picked]) => key === 'model' || view.options.some((option) => option.id === key &&
          (!Array.isArray(option.kind?.choices) || option.kind.choices.some((choice) => choice.value === picked)))
        view.picks = Object.fromEntries(Object.entries(view.picks).filter(usable))
        refreshOptions(view)
      }
      syncHome(view)
    }
    const switchAgent = (view, agent, picks) => {
      if (view.busy || view.switching) return false
      if (!view.agents.includes(agent)) { error(t('このエージェントは利用できません', 'This agent is not available')); return false }
      if (view.agent === agent && !picks) return true
      const changed = view.agent !== agent
      view.agent = agent
      view.picks = { ...picks }
      if (changed) void loadCatalog(view)
      else { refreshOptions(view); syncHome(view) }
      return true
    }
    const canAttach = (view) => (view.endpoint?.target?.kind ?? 'local') === 'local' &&
      (view.endpoint?.executionHostId ?? view.target.host ?? 'local') === 'local'
    const refuseRemote = () => error(t('ローカル添付ファイルはリモートセッションでは使用できません', 'Local attachments are not available for remote sessions'))
    const closeIcon = icon(24, '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>').replace('stroke-width="1.75"', 'stroke-width="2"')
    const createHomeTab = (view) => {
      const tab = createTab({
        activate: () => showHome(view),
        close: () => closeHome(true),
        menu: (x, y) => {
          const element = document.createElement('div')
          element.className = 'cue-ctx cue-gt-menu'
          element.setAttribute('role', 'menu')
          tab.classList.add('cue-menu-open')
          const release = () => tab.classList.remove('cue-menu-open')
          const handle = window.UIRuntime?.ui?.openContextMenu?.({
            x, y, menu: element, exit: exitAnimation, trigger: tab, onClose: release,
            groups: [[tabMenuItem(closeIcon, t('閉じる', 'Close'), () => { handle?.close(true); if (home === view) closeHome(true) })]],
          })
          if (!handle) release()
        },
      })
      tab.classList.add('cue-home-tab')
      tab.setAttribute('data-cue-home-tab', '')
      return tab
    }
    const isUsablePane = (el) => {
      if (!el || !el.isConnected) return false
      for (let cur = el; cur && cur !== document.body; cur = cur.parentElement) {
        if (cur.hidden || cur.inert === true || cur.hasAttribute?.('inert') || cur.getAttribute?.('aria-hidden') === 'true') return false
        const style = cur.style
        if (style?.display === 'none' || style?.visibility === 'hidden' || style?.pointerEvents === 'none' || style?.opacity === '0') return false
        if (typeof getComputedStyle === 'function') {
          const cs = getComputedStyle(cur)
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none' || cs.opacity === '0') return false
        }
      }
      return true
    }
    const isUsableTitlebarSlot = (el) => {
      const bar = el?.closest?.('.titlebar')
      return Boolean(bar && isUsablePane(bar))
    }
    const attachHomeTab = (view) => {
      if (features.globalTabs?.enabled) {   // 横断タブでは、ほかのタブと同じ一覧に並べる
        features.globalTabs.render()
        return
      }
      delete view.tab.dataset.tabId
      const group = (view.root.isConnected ? view.root : homePane())?.closest(homeGroupSelector)
      const strip = (group && [...group.querySelectorAll(tabStripSelector)].find(isUsablePane))
        ?? (group && [...group.querySelectorAll(titlebarTabsSelector)].find(isUsableTitlebarSlot))
        ?? [...document.querySelectorAll(titlebarTabsSelector)].find(isUsableTitlebarSlot)
        ?? [...document.querySelectorAll(tabStripSelector)].find(isUsablePane)
        ?? null
      if (strip) {
        if (strip.lastElementChild !== view.tab) {
          strip.append(view.tab)
          view.tab.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
        }
      } else if (view.tab.isConnected) {
        view.tab.remove()
      }
    }
    const syncHome = (view) => {
      const { pills, root, tab, busy, switching, agent, target } = view
      pills.worktree.querySelector('.cue-home-pill-label').textContent = targetDisplayName(target)
      pills.worktree.disabled = busy
      const name = agent ? agentName(agent) : t('エージェント', 'Agent')
      pills.agent.querySelector('.cue-home-pill-label').textContent = name
      pills.agent.disabled = busy || !!switching || !view.agents.length
      pills.agent.hidden = !view.terminalOnly.length
      if (switching) pills.agent.dataset.loading = 'true'
      else delete pills.agent.dataset.loading
      agentIcon(view.headIcon ?? root.querySelector('.cue-home-head-icon'), agent, true)
      agentIcon(pills.agent.querySelector('.cue-home-pill-icon'), agent, true)
      const tabIcon = tab.querySelector('.cue-gt-icon')
      agentIcon(tabIcon, agent, false)
      if (!tabIcon.firstElementChild) tabIcon.innerHTML = penIcon(14)
      paintTab(tab, { title: newChatLabel(), status: busy ? 'working' : '', active: view.active })
      if (busy) tab.dataset.busy = 'true'
      else delete tab.dataset.busy
      // 入力欄は、見えているものが変わったときだけ描き直す
      const shown = [view.options, agent, target.wid, view.endpoint, busy, switching]
      if (!view.composer || (view.shown && shown.every((value, index) => value === view.shown[index]))) return
      view.shown = shown
      view.composer.update()
    }
    const loadCatalog = async (view) => {
      const generation = ++view.generation
      const { target, agent, endpoint } = view
      const current = () => home === view && generation === view.generation
      view.catalog = null
      refreshOptions(view)
      syncHome(view)
      if (!agent || !orca.rpc) return
      let catalog
      try {
        const rpcTarget = endpoint?.target ?? { kind: 'local' }
        const baseParams = { agent, ...(target.wid ? { worktree: 'id:' + target.wid } : {}) }
        catalog = await orca.rpc(rpcTarget, 'agentSession.modelCatalog', baseParams)
        for (let attempt = 0; attempt < 2 && catalog && (catalog.listingInProgress || catalog.waitExpired) &&
            !(Array.isArray(catalog.models) && catalog.models.length); attempt++) {
          if (!current()) return
          catalog = await orca.rpc(rpcTarget, 'agentSession.modelCatalog', { ...baseParams, waitForListing: true })
        }
      } catch {}
      if (!current() || !Array.isArray(catalog?.models)) return
      view.catalog = catalog
      refreshOptions(view)
      syncHome(view)
    }
    const setHomeTarget = (view, target) => {
      view.switching?.abort()
      const attempt = view.switching = new AbortController()
      view.generation++
      view.target = target
      syncHome(view)
      const run = async () => {
        let options
        try { options = await prepareChoices(target, attempt.signal) } catch {}
        if (home !== view || attempt.signal.aborted) return
        view.switching = null
        view.agents = options?.agents ?? []
        view.terminalOnly = options?.terminalOnly ?? []
        view.endpoint = options?.endpoint
        const agent = options?.initial
        if (view.agent !== agent) view.picks = {}   // 選んだモデルや権限は、同じエージェントのときだけ引き継ぐ
        view.agent = agent
        if (!agent) error(t('利用できるエージェントがありません', 'No available agents'))
        void loadCatalog(view)
      }
      return view.switched = run()
    }
    // どの画面・どのタブを見ているか。tabs はその時点で開いていたタブ（後で閉じられたかを見分ける）。
    const navigation = (current = state()) => {
      const wid = current?.activeWorktreeId
      const groups = current?.groupsByWorktree?.[wid]
      const groupTab = Array.isArray(groups) ? groups.find((group) => group.id === current.activeGroupIdByWorktree?.[wid])?.activeTabId : null
      return { at: [current?.activeTabId, groupTab, wid, current?.activeView], tabs: [current?.activeTabId, groupTab].filter((id) => isOpenTab(current, id)) }
    }
    const isOpenTab = (current, id) => Boolean(id) && Object.values(current?.unifiedTabsByWorktree ?? {})
      .some((tabs) => Array.isArray(tabs) && tabs.some((tab) => tab?.id === id || tab?.entityId === id))
    const followNavigation = (view, current) => {
      const next = navigation(current)
      if (next.at.every((value, index) => value === view.navigation.at[index])) return
      // 裏のタブが閉じられただけなら、新しいチャットは表示したままにする。
      if (view.navigation.tabs.some((id) => !isOpenTab(current, id))) view.navigation = next
      else parkHome()
    }
    // 純正の入力欄からの送信。false を返すと、純正が文章と添付を入力欄へ戻す（画面を閉じたあとでも戻る）。
    const submitHome = async (view, { text = '', files = [], skills = [] } = {}) => {
      if (view.busy) return false
      if (view.switching) await view.switched   // 行き先を変えた直後なら、エージェントが決まるまで待つ
      if (home !== view || view.busy) return false
      if (!view.agent) { error(t('利用できるエージェントがありません', 'No available agents')); return false }
      if (files.length && !canAttach(view) && !files.every((item) => item.connectionId)) { refuseRemote(); return false }
      const draft = view.submittingDraft = text ? readDraft() || text : ''
      closeMenu()
      view.busy = true
      view.knownComposers = new Set(composers())
      syncHome(view)
      const success = await launch(view.target, view.agent, {
        prompt: text.trim(), files, skills, options: view.picks,
        onSurfaceReady: (kind, tabId) => {
          if (home === view) {
            clearSubmittedDraft(view)
            closeHome(false, kind !== 'local-terminal' && (tabId || true))
          }
        },
        onSurfacePending: (before) => { if (home === view) view.pendingLaunch = before },
      })
      if (success) {
        clearSubmittedDraft(view)
        if (home === view) closeHome(false, view.pendingLaunch?.tabId || true)
        return true
      }
      if (home === view) {
        writeDraft(draft)
        view.navigation = navigation()
        view.pendingLaunch = null
        view.busy = false
        syncHome(view)
        resources.timeout(() => focusHome(view), 0)
      } else if (!home && (draft.trim() || files.length) && !lifetime?.signal.aborted) {
        // 会話が開いたあとで失敗したときは、純正が下書きを戻してから開き直す
        writeDraft(draft)
        resources.timeout(() => {
          if (!home && lifetime && !lifetime.signal.aborted) openHome(view.target, view.trigger?.isConnected ? view.trigger : null, {
            agents: view.agents, terminalOnly: view.terminalOnly, initial: view.agent, endpoint: view.endpoint, picks: view.picks,
          }, view.host)
        }, 0)
      }
      return false
    }
    const choose = (index) => {
      const entry = menu?.entries[index]
      if (!entry || !home) return
      const { kind } = menu
      const view = home
      if (entry.action) {
        const current = state()
        closeMenu()
        if (typeof current?.openModal !== 'function') return
        if (entry.action === 'new-worktree') {
          const { agent, target } = view
          if (isProjectWorktreeBlocked(target.repoId)) return
          closeHome()
          current.openModal('new-workspace-composer', {
            ...(target?.repoId ? { initialRepoId: target.repoId } : {}),
            ...(agent ? { recovery: { agent } } : {}), telemetrySource: 'sidebar',
          })
        } else {
          view.awaitingProject = { beforeKeys: new Set(worktrees().map(worktreeKey)), sawModal: false }
          current.openModal('add-repo', {})
        }
        return
      }
      closeMenu(true)
      if (kind === 'worktree') {
        if (worktreeKey(view.target) !== entry.value) void setHomeTarget(view, entry.target)
      } else switchAgent(view, entry.value)
    }
    const openMenu = (view, button) => {
      const toggle = menu?.button === button
      closeMenu(toggle)
      if (toggle || view.busy || button.disabled) return
      const kind = button.dataset.cueHomePicker
      const selected = kind === 'worktree' ? worktreeKey(view.target) : view.agent
      const entries = kind === 'worktree' ? (() => {
        const targets = worktrees()
        const repoCounts = new Map()
        for (const target of targets) {
          if (target.repoId) repoCounts.set(target.repoId, (repoCounts.get(target.repoId) || 0) + 1)
        }
        return targets.map((target) => {
          const useProjectName = Boolean(isProjectWorktreeBlocked(target.repoId) && target.repo)
          const label = useProjectName ? target.repo : target.name
          const sub = useProjectName
            ? ((repoCounts.get(target.repoId) || 0) > 1 && target.name && target.name !== target.repo ? target.name : undefined)
            : target.repo
          return { value: worktreeKey(target), label, sub, target }
        })
      })() : view.agents.map((agent) => ({ value: agent, label: agentName(agent) }))
      const workspaceCount = entries.length
      if (kind === 'worktree' && typeof state()?.openModal === 'function') {
        if (!isProjectWorktreeBlocked(view.target.repoId)) entries.push({ action: 'new-worktree', label: t('新しいワークツリー…', 'New worktree…'), icon: plus })
        entries.push({ action: 'new-project', label: t('新しいプロジェクト…', 'New project…'), icon: folderPlus })
      }
      if (!entries.length) return
      const element = document.createElement('div')
      element.className = 'uir-menu uir-context cue-ctx cue-home-pop'
      element.setAttribute('role', 'menu')
      const items = entries.map((entry, index) => {
        if (entry.action && workspaceCount && index === workspaceCount) {
          const separator = document.createElement('div')
          separator.className = 'uir-menu-separator cue-home-pop-sep'
          separator.setAttribute('role', 'separator')
          element.append(separator)
        }
        const item = document.createElement('button')
        item.type = 'button'
        item.className = 'uir-menu-item cue-ctx-item cue-home-pop-item'
        item.tabIndex = -1
        item.innerHTML = '<span class="cue-home-pop-icon" aria-hidden="true" hidden></span><span class="cue-home-pop-name"></span>'
        if (entry.action) {
          item.classList.add('cue-home-pop-action')
          item.dataset.cueHomeAction = entry.action
          item.setAttribute('role', 'menuitem')
        } else {
          item.setAttribute('role', 'menuitemradio')
          item.setAttribute('aria-checked', String(entry.value === selected))
          item.insertAdjacentHTML('beforeend', '<span class="cue-home-pop-check" aria-hidden="true"></span>')
        }
        if (kind === 'agent') agentIcon(item.firstElementChild, entry.value, true)
        else { item.firstElementChild.innerHTML = entry.icon ?? folder; item.firstElementChild.hidden = false }
        item.querySelector('.cue-home-pop-name').textContent = entry.label
        if (entry.sub) {
          const sub = document.createElement('span')
          sub.className = 'cue-home-pop-sub'
          sub.textContent = entry.sub
          item.lastElementChild.before(sub)
        }
        element.append(item)
        return item
      })
      const onChoice = (event) => choose(items.indexOf(event.target.closest('.cue-home-pop-item')))
      element.addEventListener('click', onChoice)
      menu = { element, button, items, entries, kind, onChoice }
      button.setAttribute('aria-expanded', 'true')
      document.body.append(element)
      const rect = button.getBoundingClientRect()
      element.style.left = Math.max(4, Math.min(rect.left, innerWidth - element.offsetWidth - 4)) + 'px'
      const below = rect.bottom + 4
      const above = rect.top - element.offsetHeight - 4
      const upward = below + element.offsetHeight > innerHeight - 4 && above >= 4
      element.style.top = (upward ? above : Math.max(4, Math.min(below, innerHeight - element.offsetHeight - 4))) + 'px'
      if (upward) {
        // 上に開くときは出方もボタン側から。測った時点で下向きの出方が始まっているので、置き直して始め直す。
        element.dataset.side = 'top'
        element.remove()
        document.body.append(element)
      }
      ;(items[entries.findIndex((entry) => !entry.action && entry.value === selected)] || items[0]).focus({ preventScroll: true })
    }
    const homePane = () =>
      [...document.querySelectorAll('[data-retained-pane-host]')].find(isUsablePane) ??
      [...document.querySelectorAll('[data-workspace-shell-content] > .relative')].find(isUsablePane) ??
      [...document.querySelectorAll('[data-workspace-shell-content]')].find(isUsablePane) ??
      null
    const anchorOf = (trigger) => trigger?.closest('.cue-nc-row, [data-repo-header-id], ' + surfaceSelector)
    const openHome = (target, trigger, options, host) => {
      const pane = homePane()
      if (!pane) { error(); return }
      const root = document.createElement('div')
      root.className = 'cue-home'
      root.setAttribute('data-cue-home', '')
      root.setAttribute('role', 'dialog')
      root.setAttribute('aria-label', newChatLabel())
      const pill = (kind, logo) => `<button type="button" class="cue-home-pill" data-cue-home-picker="${kind}" aria-haspopup="menu" aria-expanded="false"><span class="cue-home-pill-icon" aria-hidden="true">${logo}</span><span class="cue-home-pill-label"></span><span class="cue-home-pill-caret" aria-hidden="true"></span></button>`
      // 行き先の行は純正の入力欄と同じ左右の余白・幅（.native-chat-composer-gutter と --chat-content-max-width）に置く
      root.innerHTML = `<div class="cue-home-panel"><div class="cue-home-inner">
        <div class="cue-home-head"><span class="cue-home-head-icon" aria-hidden="true" hidden></span><h1 class="cue-home-title">${t('何に取り組みましょうか？', 'What would you like to work on?')}</h1></div>
        <div class="cue-home-composer"></div>
        <div class="cue-home-place native-chat-composer-gutter"><div class="cue-home-place-row">${pill('worktree', folder)}${pill('agent', '')}</div></div>
      </div></div>`
      const headIcon = root.querySelector('.cue-home-head-icon')
      const pills = Object.fromEntries([...root.querySelectorAll('[data-cue-home-picker]')].map((button) =>
        [button.dataset.cueHomePicker, button]))
      const anchor = anchorOf(trigger)
      const controller = resources.controller()
      const view = home = {
        root, headIcon, trigger, anchor, controller, pills, host, target, agents: options.agents, terminalOnly: options.terminalOnly,
        agent: options.initial, endpoint: options.endpoint, picks: options.picks ?? {}, options: [], catalog: null,
        navigation: navigation(), opening: true, generation: 0, active: true,
      }
      view.tab = createHomeTab(view)
      const listeners = { signal: controller.signal }
      for (const button of Object.values(pills)) resources.listen(button, 'click', () => openMenu(view, button), listeners)
      markTrigger(view, true)
      try {
        pane.append(root)
        if (features.globalTabs?.enabled) features.globalTabs.placeDraft()
        else attachHomeTab(view)
        observer?.refresh()
        refreshOptions(view)
        view.composer = host.mount(root, {
          content: root.firstElementChild, slot: root.querySelector('.cue-home-composer'), className: 'cue-home-zone',
          initialText: readDraft(),
          read: () => ({
            scope: composerScope, agent: view.agent ?? view.agents[0] ?? options.initial, worktreeId: view.target.wid,
            target: view.endpoint?.target ?? { kind: 'local' }, environmentId: view.endpoint?.target?.environmentId ?? null,
            options: view.options, canSwitchAgent: !view.busy && !view.switching,
          }),
          send: (text, files, extra) => submitHome(view, { text, files, skills: extra?.skills }),
          setOption: (id, value) => setOption(view, id, value),
          switchAgent: async (agent, picks) => switchAgent(view, agent, picks),
          onDraftChange: writeDraft,
          onReady: () => { view.ready = true; focusHome(view) },
          onFail: () => { composerPromise = null; if (home === view) closeHome(true); error() },
        })
        focusHome(view)
      } finally {
        view.navigation = navigation()
        view.opening = false
      }
      void loadCatalog(view)
    }
    const cancelActivation = () => {
      pendingActivation?.abort()
      pendingActivation = null
    }
    const bindAdapter = (adapter, signal) => {
      if (!adapter?.store || !adapter?.launch) adapterPromise = null
      if (signal?.aborted || !document?.body) return adapter
      orca = adapter
      if (orca?.store && !unsubscribeStore) {
        let previous = sidebarSnapshot(state())
        unsubscribeStore = orca.store.subscribe((current = state()) => {
          if (home) {
            if (home.active) syncAddedProject()
            if (home?.busy && home.pendingLaunch && surfaceReady(current, home.pendingLaunch)) {
              clearSubmittedDraft(home)
              closeHome(false, home.pendingLaunch.tabId || true)
            }
            if (home?.active && !home.opening && !home.busy && !home.awaitingProject) followNavigation(home, current)
          }
          const next = sidebarSnapshot(current)
          if (next.length !== previous.length || next.some((value, index) => value !== previous[index])) schedule()
          previous = next
        })
      }
      sync()
      return adapter
    }
    const ensureAdapter = (signal) => {
      if (orca?.store && orca?.launch) return Promise.resolve(orca)
      adapterPromise ??= loadOrca().catch(() => null)
      return adapterPromise.then((adapter) => bindAdapter(adapter, signal))
    }
    const activate = async (button) => {
      cancelActivation()
      if (quickLaunch()) closeHome()
      // 新しいチャットは 1 つだけ。左上のボタンか、開いたときと同じペンなら、そのまま表示する。
      else if (home && (home.trigger === button || button === topRow?.firstElementChild)) { showHome(home); return }
      const attempt = pendingActivation = new AbortController()
      const { signal } = attempt
      const repoHeader = button.closest('[data-repo-header-id].cue-flat-repo')
      const clickedRepoId = repoHeader?.getAttribute('data-repo-header-id') || null
      const row = button.closest(worktreeSelector)
      try {
        await ensureAdapter(lifetime?.signal)
        if (signal.aborted) return
        const current = state()
        const livePair = repoHeader ? syncFlatRepoClasses(document, current).byRepo.get(repoHeader) : null
        const target = livePair ? worktree({ ...livePair, row: livePair.wtRow }, current)
          : row ? worktree(rowInfo(row, current), current) : destination(worktreeRows(document, current), current)
        if (!target) return
        if (!orca?.launch || !orca.focus || !orca.detectedIds || !orca.preferences) {
          error()
          return
        }
        const [options, composer] = await Promise.all([prepareChoices(target, signal), quickLaunch() ? null : loadComposer()])
        if (signal.aborted) return
        sync()
        const verified = worktree(target, state())
        if (!verified) return
        if (!options.agents.length) error(t('利用できるエージェントがありません', 'No available agents'))
        else if (quickLaunch()) void launch(verified, options.immediate)
        else if (!composer) void launch(verified, options.initial)   // 部品が見つからなければ、空のチャットをそのまま開く
        else {
          const sameHeader = button.isConnected && (!clickedRepoId ||
            button.closest('[data-repo-header-id]')?.getAttribute('data-repo-header-id') === clickedRepoId)
          const fallbackTrigger = [...(flatPairs?.byRepo ?? [])].find(([, entry]) =>
            entry.repoId === verified.repoId && entry.wid === verified.wid &&
            entry.host === (verified.host || 'local'))?.[0]?.querySelector('.cue-wt-newchat')
          const trigger = sameHeader ? button : fallbackTrigger ?? topRow?.firstElementChild
          if (home) {   // 別のプロジェクトのペンなら、開いている新しいチャットの行き先を移す
            markTrigger(home, false)
            home.trigger = trigger
            home.anchor = anchorOf(trigger)
            markTrigger(home, home.active)
            showHome(home)
            if (!home.busy && worktreeKey(home.target) !== worktreeKey(verified)) void setHomeTarget(home, verified)
          } else openHome(verified, trigger, options, composer)
        }
      } catch (cause) {
        console.warn('[cue:new-chat]', cause)
        if (!signal.aborted) error()
      } finally {
        if (pendingActivation === attempt) pendingActivation = null
      }
    }
    const onButton = (event) => {
      event.stopPropagation()
      if (event.type === 'click' && event.button === 0) void activate(event.currentTarget)
      else if (event.type === 'contextmenu') event.preventDefault()
    }
    const buttonEvents = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'click', 'contextmenu']
    const bindButton = (button, add) => {
      for (const type of buttonEvents) {
        if (add) resources.listen(button, type, onButton)
        else button.removeEventListener(type, onButton)
      }
    }
    const createTop = () => {
      const row = document.createElement('div')
      row.className = 'cue-nc-row'
      row.setAttribute('data-cue-new-chat-top', '')
      const topLabel = newChatLabel()
      row.innerHTML = `<button type="button" class="cue-nc-main" aria-label="${topLabel}"><span class="cue-nc-icon" aria-hidden="true">${penIcon(16)}</span><span class="cue-nc-label">${topLabel}</span><span class="cue-nc-dest"><span class="cue-nc-dest-agent" aria-hidden="true" hidden></span><span class="cue-nc-dest-wt"></span></span></button>`
      bindButton(row.firstElementChild, true)
      return row
    }
    const removePen = (slot, button) => {
      bindButton(button, false)
      button.remove()
      pens.delete(slot)
    }
    const syncMenuAria = (button) => {
      if (quickMode) {
        button.removeAttribute('aria-haspopup')
        button.removeAttribute('aria-expanded')
      } else if (!button.hasAttribute('aria-haspopup')) {
        button.setAttribute('aria-haspopup', 'dialog')
        button.setAttribute('aria-expanded', 'false')
      }
    }
    const syncAddedProject = () => {
      const view = home
      const waiting = view?.awaitingProject
      if (!waiting && !view?.projectModalOpen) return
      const modal = state()?.activeModal
      view.projectModalOpen = !!modal && modal !== 'none'
      view.navigation = navigation()
      if (!waiting) return
      if (view.projectModalOpen) waiting.sawModal = true
      const added = worktrees().find((item) => !waiting.beforeKeys.has(worktreeKey(item)))
      if (added || (waiting.sawModal && !view.projectModalOpen)) {
        view.awaitingProject = null
        if (added) void setHomeTarget(view, added)
      }
    }
    const sync = () => {
      const shell = document?.querySelector(shellSelector)
      if (!shell && !topRow && pens.size === 0 && !home) return
      const current = state()
      const rows = shell ? worktreeRows(shell, current) : []
      const native = shell?.querySelector(sidebarSearchSelector)
      const replacement = shell?.querySelector('.cue-vs-box')
      const search = replacement && replacement.nextElementSibling !== native ? replacement : native || replacement
      const nav = search?.closest?.('[data-contextual-tour-target="sidebar-navigation"]')
      let searchRow = search
      while (nav && searchRow?.parentElement && searchRow.parentElement !== nav) searchRow = searchRow.parentElement
      if (searchRow) {
        for (const extra of shell.querySelectorAll('.cue-nc-row')) {
          if (extra !== topRow) extra.remove()
        }
        topRow ??= createTop()
        // Vault Search keeps its hidden native button adjacent to the replacement input;
        // place the New Chat row directly under the search row inside sidebar-navigation.
        if (searchRow.nextElementSibling !== topRow) searchRow.after(topRow)
        const target = destination(rows, current)
        const agent = quickMode ? choices(target, current).immediate : null
        const main = topRow.firstElementChild
        syncMenuAria(main)
        const name = main.querySelector('.cue-nc-dest-wt')
        const nextTitle = quickMode ? titleFor(target, agent) : newChatLabel()
        if (main.title !== nextTitle) main.title = nextTitle
        if (main.disabled !== !target) main.disabled = !target
        const dest = main.querySelector('.cue-nc-dest')
        const hideDest = !quickMode || !target
        if (dest.hidden !== hideDest) dest.hidden = hideDest
        const destLabel = targetDisplayName(target)
        if (name.textContent !== destLabel) name.textContent = destLabel
        agentIcon(main.querySelector('.cue-nc-dest-agent'), agent, true)
      } else topRow?.remove()
      const slots = new Set()
      flatPairs = syncFlatRepoClasses(shell || document, current)
      // Flat mode hides the worktree heading. Keep its native conversations reachable without history.
      if (!pref('enableLeftHistory')) {
        for (const row of flatPairs.byWorktree.keys()) {
          row.querySelector('.compact-agent-summary-button[aria-expanded="false"]')?.click()
        }
      }
      const ensurePen = (slot, target) => {
        slots.add(slot)
        let button = pens.get(slot)
        if (!button) {
          button = document.createElement('button')
          button.type = 'button'
          button.className = 'cue-wt-newchat'
          button.setAttribute('aria-label', newChatLabel())
          button.innerHTML = penIcon(14)
          bindButton(button, true)
          pens.set(slot, button)
        }
        syncMenuAria(button)
        const title = titleFor(target, quickMode ? choices(target, current).immediate : null)
        if (button.title !== title) button.title = title
        return button
      }
      for (const [header, pair] of flatPairs.byRepo) {
        const target = worktree({ ...pair, row: pair.wtRow }, current)
        const button = ensurePen(header, target)
        const actions = header.querySelector('[data-repo-header-actions]')
        if (actions) {
          if (actions.firstElementChild !== button) actions.prepend(button)
        } else if (button.parentElement !== header) header.append(button)
      }
      for (const entry of rows) {
        if (flatPairs.byWorktree.has(entry.row)) continue
        const surface = entry.row.querySelector(surfaceSelector)
        if (entry.row.matches('[data-repo-header-id]') || !surface) continue
        const time = surface.querySelector(timeSelector)
        if (!time) continue
        const target = worktree(entry, current)
        const button = ensurePen(time, target)
        if (time.nextElementSibling !== button) time.after(button)
      }
      for (const [slot, button] of pens) if (!slots.has(slot)) removePen(slot, button)
      if (home) {
        if (home.active) syncAddedProject()
        if (home.active && (!home.root.isConnected || !isUsablePane(home.root.parentElement))) {
          const pane = homePane()
          if (pane) {
            pane.append(home.root)
            if (home.waitingPane) {
              home.waitingPane = false
              home.navigation = navigation()
              focusHome(home)
            }
          } else if (!home.waitingPane && !home.awaitingProject && !home.projectModalOpen) parkHome()
        }
        if (!home.busy) {
          attachHomeTab(home)
          syncHome(home)
        }
        observer?.refresh()
      }
    }
    const schedule = () => {
      if (!lifetime || queued) return
      queued = true
      const signal = lifetime.signal
      const run = () => {
        if (signal.aborted) return
        frame = null
        queued = false
        if (document?.body) sync()
      }
      if (typeof requestAnimationFrame === 'function') frame = resources.frame(run)
      else queueMicrotask(run)
    }
    const sidebarSnapshot = (current) => [
      current?.activeWorktreeId, current?.activeWorkspaceExecutionHostId, current?.worktreesByRepo, current?.repos,
      current?.settings?.defaultTuiAgent, current?.settings?.disabledTuiAgents,
      ...(quickMode ? [
        current?.hostStatuses, current?.detectedAgentIds, current?.localDetectedAgentIdsByContext,
        current?.remoteDetectedAgentIds, current?.runtimeDetectedAgentIds, current?.settings?.agentDefaultSurface,
        current?.settings?.nativeChatProviders,
      ] : []),
    ]
    const outside = (event) => {
      if (event.target.closest?.('.cue-home-tab')) return
      if (event.button === 0 && event.target.closest?.(navigationSelector) && !event.target.closest(navigationIgnore)) {
        cancelActivation()
        parkHome()
        return
      }
      if (menu?.element.contains(event.target) || menu?.button.contains(event.target)) return
      if (event.target.closest?.('.cue-nc-main, .cue-wt-newchat')) return
      // History opens the native summary with click() after a launch.
      if (!event.isTrusted && event.target.closest?.('.compact-agent-summary-button')) return
      cancelActivation()
      closeMenu()
    }
    const contextmenu = (event) => {
      if (event.target.closest?.('[data-repo-header-actions], button')) return
      const header = event.target.closest?.('[data-repo-header-id].cue-flat-repo')
      if (!header) return
      // The virtualizer can recycle a row before the scheduled sync runs.
      const pair = syncFlatRepoClasses(document, state()).byRepo.get(header)
      const surface = pair?.wtRow?.querySelector(surfaceSelector)
      if (!surface) return
      event.preventDefault()
      event.stopPropagation()
      surface.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, button: 2, clientX: event.clientX, clientY: event.clientY,
      }))
    }
    const blur = () => { cancelActivation(); closeMenu() }
    // 純正の候補（@・/）やメニューが開いている間の Escape は、純正に任せる
    const nativeLayerOpen = (view) => !!view.root.querySelector('.cue-home-composer [aria-expanded="true"]') ||
      !!document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"][data-state="open"]')
    const keydown = (event) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape' && (home?.active || pendingActivation)) {
        const modal = state()?.activeModal
        if (modal && modal !== 'none') return
        if (!menu && home?.active && nativeLayerOpen(home)) return
        event.preventDefault()
        event.stopPropagation()
        cancelActivation()
        if (menu) closeMenu(true)
        else if (home?.active) closeHome(true)
        return
      }
      if (!home?.active) return
      // 文章の送信は純正が受ける。空のまま Ctrl/Cmd+Enter を押すと、空のチャットを開く
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && home.root.contains(event.target) && home.composer?.isEmpty()) {
        event.preventDefault()
        event.stopPropagation()
        void submitHome(home)
        return
      }
      if (!menu || !menu.element.contains(event.target)) return
      const { items } = menu
      const index = items.indexOf(document.activeElement)
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab', 'Enter'].includes(event.key)) return
      event.stopPropagation()
      if (event.key !== 'Tab') event.preventDefault()
      if (event.key === 'Tab') closeMenu(true)
      else if (event.key === 'Enter') choose(index)
      else if (event.key === 'Home') items[0].focus()
      else if (event.key === 'End') items.at(-1).focus()
      else items[(index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length].focus()
    }
    const cleanupOrphans = () => {
      document.querySelectorAll('.cue-nc-row, .cue-wt-newchat, .cue-home, .cue-home-tab, .cue-home-pop, .cue-home-carry').forEach((el) => el.remove())
    }
    const teardown = () => {
      try {
        cancelActivation()
        closeHome(true)
      } catch {}
      try { pendingFocus?.cancel() } catch {}
      pendingFocus = null
      try { lifetime?.abort() } catch {}
      lifetime = null
      if (frame !== null && typeof cancelAnimationFrame === 'function') resources.cancelFrame(frame)
      frame = null
      try { observer?.disconnect() } catch {}
      observer = null
      try { unsubscribeStore?.() } catch {}
      unsubscribeStore = null
      if (topRow) {
        for (const button of topRow.querySelectorAll('button')) bindButton(button, false)
        topRow.remove()
        topRow = null
      }
      for (const [slot, button] of pens) removePen(slot, button)
      cleanupOrphans()
      flatPairs = syncFlatRepoClasses(document, null, () => false)
      queued = false
    }
    cleanupOrphans()
    const applyPref = () => {
      if (stopped || !document?.body) return
      const nextMode = quickLaunch()
      if (lifetime) {
        if (quickMode !== nextMode) {
          quickMode = nextMode
          cancelActivation()
          closeHome(true)
          observer?.refresh()
        }
        closeMenu()
        sync()
        return
      }
      quickMode = nextMode
      lifetime = resources.controller()
      const { signal } = lifetime
      resources.listen(document, 'pointerdown', outside, { capture: true, signal })
      resources.listen(document, 'click', outside, { capture: true, signal })
      resources.listen(document, 'contextmenu', contextmenu, { capture: true, signal })
      resources.listen(window, 'blur', blur, { signal })
      resources.listen(window, 'keydown', keydown, { capture: true, signal })
      observer = watchMountedTargets(() => {
        const group = home ? (home.root.isConnected ? home.root.closest(homeGroupSelector) ?? home.root.parentElement : homePane()) : false
        const rawStrip = (home || quickMode) ? (group?.querySelector?.(tabStripSelector) ?? document.querySelector(tabStripSelector)) : false
        const strip = rawStrip ? (!group?.contains?.(rawStrip) ? rawStrip : false) : rawStrip
        const rawTitlebar = home ? document.querySelector('.titlebar') : false
        const titlebar = rawTitlebar ? (!group?.contains?.(rawTitlebar) ? rawTitlebar : false) : rawTitlebar
        return [
          document.querySelector(shellSelector),
          group,
          strip,
          titlebar,
        ]
      }, `${shellSelector}, ${paneHostSelector}, ${tabStripSelector}, .titlebar, ${titlebarTabsSelector}`, { childList: true, subtree: true, attributes: true,
        attributeFilter: ['aria-current', 'data-worktree-id', 'data-agent-icon', 'data-sidebar-content-shell', 'data-index', 'data-repo-header-id', 'data-worktree-virtual-row-key'],
      }, (records) => {
        const relevant = records.filter(({ target }) => !isLiveOutput(target) && (target === home?.root || !home?.root.contains(target)))
        if (affectsSelector(relevant, shellSelector) ||
            ((quickMode || home) && affectsSelector(relevant, '[data-agent-icon]')) ||
            (home && ((home.active && !home.root.isConnected) || !home.tab.isConnected || affectsSelector(relevant, paneHostSelector, false) ||
              // 横断タブの帯は自分で描き直すので、ここでは純正の帯だけを見る
              (!features.globalTabs?.enabled && (affectsSelector(relevant, tabStripSelector) || affectsSelector(relevant, '.titlebar')))))) schedule()
      }, schedule)
      void ensureAdapter(signal)
      sync()
    }
    const unsubscribePref = onPrefChange(applyPref)
    features.newChat = { diagnostics, park: parkHome, refresh: schedule,
      draft: () => home && { el: home.tab, active: home.active, agent: home.agent }, stop: () => {
      stopped = true
      unsubscribePref()
      teardown()
    } }
    const prefsReady = features.prefs?.ready
    if (prefsReady) void Promise.resolve(prefsReady).then(applyPref, applyPref)
    else applyPref()
  })
}
function mountGlobalTabs({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  fiberPropsOf,
  watchMountedTargets,
  t,
  agentFallbackIcons,
  readCachedIcons: sharedReadCachedIcons,
  rewriteSvgIds: sharedRewriteSvgIds,
  exitAnimation,
  notify,
  motionOffset,
  slideFrom,
  trackMoves,
  loadTabCommands,
  closeTab,
  createTab,
  paintTab,
  tabMenuItem,
}) {
  // 10. プロジェクトを跨いで「開いている会話」をタブバーへ一覧表示するモード
  whenReady(() => {
    const TITLEBAR_TABS_SEL = '.titlebar #titlebar-tabs'
    const TAB_GROUP_STRIP_SEL = '[data-tab-group-strip-id]'
    const ORDER_KEY = 'cue:global-tab-order'
    const DRAFT_ID = 'cue-new-chat'   // 新しいチャットのタブ。並び順は会話のタブと同じ一覧で持つ
    const FALLBACK_ICONS = agentFallbackIcons
    const PLUS_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
    const STATUS_FRESH_MS = 30 * 60 * 1000
    // 純正タブの右クリックメニュー（SortableTabContextMenu）と同じ印・文言・色。
    const lucide = (name, body) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-${name}" aria-hidden="true">${body}</svg>`
    const MENU_ICON = {
      pin: lucide('pin', '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>'),
      unpin: lucide('pin-off', '<path d="M12 17v5"/><path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89"/><path d="m2 2 20 20"/><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11"/>'),
      copy: lucide('copy', '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'),
      close: lucide('x', '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
      closeOthers: lucide('copy-x', '<line x1="12" x2="18" y1="12" y2="18"/><line x1="12" x2="18" y1="18" y2="12"/><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'),
      rename: lucide('pencil', '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>'),
    }
    const TAB_COLORS = [
      [null, 'なし', 'None'], ['#3b82f6', '青', 'Blue'], ['#a855f7', '紫', 'Purple'], ['#ec4899', 'ピンク', 'Pink'],
      ['#ef4444', '赤', 'Red'], ['#f97316', 'オレンジ', 'Orange'], ['#eab308', '黄色', 'Yellow'], ['#22c55e', '緑', 'Green'],
      ['#14b8a6', 'ティール', 'Teal'], ['#9ca3af', 'グレー', 'Gray'],
    ]
    // ホバーカードの 2 行目（純正の tabHoverCard）。エージェント名は Orca の表示名に合わせる。
    const AGENT_NAMES = {
      claude: 'Claude', codex: 'Codex', gemini: 'Gemini', antigravity: 'Antigravity', opencode: 'OpenCode', opencode2: 'OpenCode 2',
      pi: 'Pi', omp: 'OMP', grok: 'Grok', cursor: 'Cursor', copilot: 'GitHub Copilot', cline: 'Cline', kimi: 'Kimi', qoder: 'Qoder',
      hermes: 'Hermes', devin: 'Devin', droid: 'Droid', kiro: 'Kiro', codebuddy: 'CodeBuddy', rovo: 'Rovo Dev', zcode: 'ZCode',
    }
    const programNameOf = (tab) => {
      if (tab.contentType === 'agent-session') {
        const agent = tab.agentSessionAgent || tab.agent || ''
        return AGENT_NAMES[agent] || (agent ? agent[0].toUpperCase() + agent.slice(1) : t('チャット', 'Chat'))
      }
      if (tab.contentType === 'editor') return t('エディター', 'Editor')
      if (tab.contentType === 'browser') return t('ブラウザ', 'Browser')
      return t('ターミナル', 'Terminal')
    }
    const HOVER_DELAY_MS = 600
    const DRAG_THRESHOLD_PX = 5
    const NATIVE_TAB_SEL = '.terminal-tab-strip [data-testid="sortable-tab"][data-tab-id]'
    const cssEscape = (value) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&'))

    const readJson = (key, fallback) => {
      try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v) } catch { return fallback }
    }
    const writeJson = (key, value) => {
      try { localStorage.setItem(key, JSON.stringify(value)) } catch {}
    }

    let tabOrder = Array.isArray(readJson(ORDER_KEY, [])) ? readJson(ORDER_KEY, []) : []
    const saveOrder = (next) => {
      if (next.length === tabOrder.length && next.every((id, i) => id === tabOrder[i])) return
      tabOrder = next
      writeJson(ORDER_KEY, tabOrder)
    }

    const readCachedIcons = sharedReadCachedIcons
    const resolveIconMarkup = (tab) => {
      if (tab.contentType !== 'agent-session') {
        return FALLBACK_ICONS[tab.contentType] || FALLBACK_ICONS.chat
      }
      const rawAgent = tab.agentSessionAgent || tab.agent || ''
      const keys = rawAgent === 'opencode2' ? ['opencode2', 'opencode'] : rawAgent ? [rawAgent] : []
      const cached = readCachedIcons()
      for (const k of keys) {
        if (typeof cached[k] === 'string' && cached[k]) return cached[k]
      }
      for (const k of keys) {
        const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(k) : k.replace(/["\\]/g, '\\$&')
        const live = [...document.querySelectorAll(`[data-agent-icon="${escaped}"]`)]
          .find((el) => !el.closest('.cue-gt-bar') && el.querySelector('svg, img'))
        if (live?.innerHTML) return live.innerHTML
      }
      for (const k of keys) {
        if (FALLBACK_ICONS[k]) return FALLBACK_ICONS[k]
      }
      return FALLBACK_ICONS.chat
    }

    const rewriteIconSvgIds = sharedRewriteSvgIds
    const updateIcon = (rec, item, domIcons) => {
      const agent = item.agentSessionAgent || item.agent || ''
      const live = item.contentType === 'agent-session' && domIcons.get(item.id)
      const same = rec.data.contentType === item.contentType && rec.agent === agent
      // 純正タブはプロジェクト切替中に消える。同じ会話の取得済みアイコンを保持する。
      if (same && rec.liveAgent && (!live || live.dataset.agentIcon === rec.liveAgent)) return
      const markup = live ? live.innerHTML : resolveIconMarkup(item)
      rec.agent = agent
      rec.liveAgent = live?.dataset?.agentIcon
      if (rec.iconKey === markup) return
      rec.iconKey = markup
      const host = rec.el.querySelector('.cue-gt-icon')
      host.innerHTML = markup
      // 純正の SVG と複製のグラデーション・クリップ等が同じ ID を参照しないようにする。
      rewriteIconSvgIds(host, 'cue-gt-gradient-')
    }

    const getStore = () => features.history?.orca?.store || window.UIRuntime?.orca?.getStore?.() || null
    const readState = () => {
      try { return getStore()?.getState?.() } catch { return undefined }
    }

    let naming = { getSavedName: null, getStatusFeed: null }
    let namingPromise = null
    let unsubNaming = null
    const ensureNaming = () => {
      if (naming.getSavedName) return
      const loader = window.UIRuntime?.orca?.loadTabNaming
      if (typeof loader !== 'function' || namingPromise) return
      namingPromise = Promise.resolve(loader()).then((res) => {
        if (stopped || !enabled || !res) return
        naming = res
        if (typeof res.getStatusFeed === 'function') {
          try {
            const feed = res.getStatusFeed({ kind: 'local' })
            if (typeof feed?.subscribe === 'function') {
              unsubNaming?.()
              unsubNaming = feed.subscribe(() => { if (enabled && !stopped) scheduleRender() })
            }
          } catch {}
        }
        if (enabled && !stopped) scheduleRender()
      }).catch(() => {}).finally(() => { namingPromise = null })
    }

    // 左サイドバーと純正タブバー DOM から、開いているタブの実際の表示タイトル・アイコンを収集（再起動前フォールバック兼補完）
    const titleCacheByTabId = new Map()
    const rowPaneKeyCache = new WeakMap()
    const collectDomTabMeta = () => {
      const titles = new Map()
      const domIcons = new Map()
      const statuses = new Map()
      if (typeof fiberPropsOf === 'function') {
        for (const row of document.querySelectorAll('[data-sidebar-projects-list] [data-workspace-agent-row]')) {
          if (row.closest('.cue-closed-row')) continue
          let pk = rowPaneKeyCache.get(row)
          if (pk === undefined) {
            pk = fiberPropsOf(row, (p) => typeof p?.paneKey === 'string', 40)?.paneKey || ''
            if (pk) rowPaneKeyCache.set(row, pk)
          }
          if (!pk) continue
          const tabId = pk.includes(':') ? pk.slice(0, pk.lastIndexOf(':')) : pk
          const text = (row.querySelector('.truncate > span:first-child') || row.querySelector('.truncate'))?.textContent?.trim()
          if (text) {
            titles.set(tabId, text)
            titleCacheByTabId.set(tabId, text)
          }
          const iconEl = row.querySelector('[data-agent-icon]')
          if (iconEl?.querySelector('svg, img')) domIcons.set(tabId, iconEl)
        }
      }
      for (const el of document.querySelectorAll('.terminal-tab-strip [data-tab-id]')) {
        const tabId = el.getAttribute('data-tab-id')
        if (!tabId) continue
        const fullTitle = el.getAttribute('data-tab-title')?.trim()
        const text = fullTitle || (el.querySelector('.truncate') || el).textContent?.trim()
        if (text && (fullTitle || !titles.has(tabId))) {
          titles.set(tabId, text)
          titleCacheByTabId.set(tabId, text)
        }
        const iconEl = el.querySelector('[data-agent-icon]')
        if (iconEl?.querySelector('svg, img') && !domIcons.has(tabId)) domIcons.set(tabId, iconEl)
        // 表示中のプロジェクトは純正タブが出している状態をそのまま使う。
        const indicator = el.querySelector('[data-testid="tab-agent-activity-indicator"]')
        statuses.set(tabId, indicator?.getAttribute('data-agent-activity-status')
          || (el.querySelector('[data-testid="tab-activity-bell"]') ? 'unread' : ''))
      }
      return { titles, domIcons, statuses }
    }

    const findWorktreeInfo = (state, wid) => {
      if (!state || !wid) return { tree: null, repo: null, host: undefined }
      let tree = state.getKnownWorktreeById?.(wid) || null
      if (!tree) {
        for (const list of Object.values(state.worktreesByRepo || {})) {
          if (!Array.isArray(list)) continue
          const hit = list.find((item) => item?.id === wid)
          if (hit) { tree = hit; break }
        }
      }
      const repoId = tree?.repoId || (wid.includes('::') ? wid.split('::')[0] : null)
      const repo = repoId && Array.isArray(state.repos) ? state.repos.find((r) => r.id === repoId) : null
      const host = tree?.hostId || tree?.executionHostId || undefined
      return { tree, repo, host }
    }

    const isTabActive = (state, tab) => {
      if (!state || state.activeWorktreeId !== tab.worktreeId) return false
      if (state.activeTabId === tab.id) return true
      if (tab.contentType === 'terminal' && state.activeTabId === tab.entityId) return true
      if (tab.contentType === 'editor' && state.activeFileId === tab.entityId) return true
      const groupId = state.activeGroupIdByWorktree?.[tab.worktreeId]
      const groups = state.groupsByWorktree?.[tab.worktreeId]
      const activeGroup = Array.isArray(groups) ? groups.find((g) => g.id === groupId) : null
      if (activeGroup && activeGroup.activeTabId === tab.id) return true
      return false
    }

    // agentStatusByPaneKey のキーは「タブ ID:ペイン ID」。純正タブと同じく、タブに属する全ペインの状態をまとめる。
    const ownsPaneKey = (tabId, key) => key === tabId || (typeof key === 'string' && key.startsWith(tabId + ':'))
    const STATUS_ORDER = ['permission', 'failed', 'working', 'monitoring', 'unconfirmed', 'interrupted']
    const paneStatusOf = (entry) => {
      const st = entry?.state
      if (st === 'blocked' || st === 'waiting') return 'permission'
      if (st === 'working') return entry.workingMode === 'monitoring' ? 'monitoring' : 'working'
      return st === 'failed' || st === 'interrupted' || st === 'unconfirmed' ? st : ''
    }
    const hasUnreadCompletion = (state, tabId) => {
      if (state.unreadTerminalTabs?.[tabId]) return true
      const panes = state.unreadAgentCompletionPanes
      if (!panes || typeof panes !== 'object') return false
      const keys = panes instanceof Map || panes instanceof Set ? [...panes.keys()] : Object.keys(panes).filter((k) => panes[k])
      return keys.some((k) => ownsPaneKey(tabId, k))
    }
    const tabStatusOf = (state, tab, nativeStatuses) => {
      if (nativeStatuses?.has(tab.id)) return nativeStatuses.get(tab.id)
      if (!state || tab.contentType !== 'agent-session') return ''
      let best = -1
      const map = state.agentStatusByPaneKey
      if (map && typeof map.entries === 'function') {
        const now = Date.now()
        for (const [key, entry] of map.entries()) {
          if (!ownsPaneKey(tab.id, entry?.paneKey || key) || entry.restoredUnconfirmed) continue
          if (entry.structuredHostOwned !== true && !(now - (entry.updatedAt || 0) <= STATUS_FRESH_MS)) continue
          const rank = STATUS_ORDER.indexOf(paneStatusOf(entry))
          if (rank !== -1 && (best === -1 || rank < best)) best = rank
        }
      }
      const status = best === -1 ? '' : STATUS_ORDER[best]
      if (status === 'working' || status === 'permission' || status === 'monitoring') return status
      return hasUnreadCompletion(state, tab.id) ? 'unread' : status
    }
    const tabTitleOf = (state, tab, wid, domTitles) => {
      const custom = (tab.customLabel || tab.customTitle || '').trim()
      if (custom) return custom
      if (tab.contentType === 'agent-session') {
        if (typeof naming.getSavedName === 'function') {
          try {
            const saved = naming.getSavedName(tab, state)?.trim()
            if (saved) {
              titleCacheByTabId.set(tab.id, saved)
              return saved
            }
          } catch {}
        }
        const fromDom = domTitles?.get(tab.id) || titleCacheByTabId.get(tab.id)
        if (fromDom) return fromDom
        if (tab.entityId) {
          const fromHistory = features.history?.getSessionTitle?.(wid, tab.entityId)
          if (fromHistory) return fromHistory
        }
      }
      const direct = (tab.title || tab.label || '').trim()
      if (direct) return direct
      if (tab.contentType === 'editor') {
        const file = Array.isArray(state?.openFiles) ? state.openFiles.find((f) => f.id === tab.entityId) : null
        if (file?.name || file?.path) return file.name || file.path.split(/[\\/]/).filter(Boolean).at(-1) || t('ファイル', 'File')
      }
      if (tab.contentType === 'terminal') return t('ターミナル', 'Terminal')
      if (tab.contentType === 'browser') return t('ブラウザ', 'Browser')
      return t('チャット', 'Chat')
    }

    const knownProjectFolders = new Set()
    const isProjectWorktree = (state, wid) => {
      if (!wid || wid === 'global-floating-terminal' || wid.startsWith('bot:') || wid.startsWith('group:')) return false
      const byRepo = state?.worktreesByRepo
      if (byRepo && Object.keys(byRepo).length > 0) {
        for (const list of Object.values(byRepo)) {
          if (Array.isArray(list) && list.some((tree) => tree?.id === wid)) return true
        }
        // フォルダワークスペースは左サイドバーのプロジェクト一覧に属するものだけ含め、Bot 専用 folder:* を除外する
        // 仮想スクロールで一時的に DOM 外へ出た場合も保持できるよう確認済み ID を記憶する
        if (wid.startsWith('folder:')) {
          const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(wid) : wid.replace(/["\\]/g, '\\$&')
          if (document.querySelector(`[data-sidebar-projects-list] [data-worktree-id="${escaped}"]`)) {
            knownProjectFolders.add(wid)
            return true
          }
          return knownProjectFolders.has(wid)
        }
        return false
      }
      return true
    }

    const sortTabs = (list) => {
      const orderPos = new Map(tabOrder.map((id, i) => [id, i]))
      return list.sort((a, b) => (orderPos.get(a.id) ?? 1e9) - (orderPos.get(b.id) ?? 1e9))
    }
    const collectTabs = (state) => {
      const groups = state?.unifiedTabsByWorktree
      if (!groups || typeof groups !== 'object') return []
      const raw = []
      const seen = new Set()
      for (const [wid, list] of Object.entries(groups)) {
        if (!wid || wid === 'global-floating-terminal' || !Array.isArray(list)) continue
        const inProjects = isProjectWorktree(state, wid)
        const groupMeta = Array.isArray(state.groupsByWorktree?.[wid]) ? state.groupsByWorktree[wid] : []
        const orderIndex = new Map()
        let idx = 0
        for (const g of groupMeta) {
          for (const tid of g?.tabOrder || []) orderIndex.set(tid, idx++)
        }
        const sortedList = [...list].sort((a, b) => (orderIndex.get(a?.id) ?? 9999) - (orderIndex.get(b?.id) ?? 9999))
        for (const tab of sortedList) {
          if (!tab || !tab.id || seen.has(tab.id)) continue
          const tabWid = tab.worktreeId || wid
          const active = isTabActive(state, { ...tab, worktreeId: tabWid })
          if ((!inProjects || tab.contentType !== 'agent-session') && !active) continue
          seen.add(tab.id)
          raw.push({ ...tab, worktreeId: tabWid, active })
        }
      }
      return sortTabs(raw)
    }

    const activateGlobalTab = (tab) => {
      const store = getStore()
      const state = store?.getState?.()
      if (!state || !tab) return
      features.newChat?.park?.()
      const wid = tab.worktreeId
      const { repo, host } = findWorktreeInfo(state, wid)
      if (state.activeView && state.activeView !== 'terminal') {
        try { state.setActiveView?.('terminal') } catch {}
      }
      if (wid && (state.activeWorktreeId !== wid || (host && (state.activeWorkspaceExecutionHostId || 'local') !== host))) {
        if (repo?.id && state.activeRepoId !== repo.id) {
          try { state.setActiveRepo?.(repo.id) } catch {}
        }
        try { state.setActiveWorktree?.(wid, host, { skipActivationSpawn: true }) } catch {}
      }
      const next = store.getState?.() || state
      if (tab.groupId) {
        try { next.focusGroup?.(wid, tab.groupId) } catch {}
      }
      try { next.activateTab?.(tab.id, { worktreeId: wid }) } catch {}
      if (tab.contentType === 'agent-session') {
        try { next.setActiveTabType?.('agent-session', wid) } catch {}
      } else if (tab.contentType === 'terminal') {
        try { next.setActiveTab?.(tab.entityId) } catch {}
        try { next.setActiveTabType?.('terminal', wid) } catch {}
      } else if (tab.contentType === 'editor') {
        try { next.setActiveFile?.(tab.entityId) } catch {}
        try { next.setActiveTabType?.('editor', wid) } catch {}
      } else if (tab.contentType === 'simulator') {
        try { next.setActiveTab?.(tab.id) } catch {}
        try { next.setActiveTabType?.('simulator', wid) } catch {}
      }
    }

    const closeGlobalTab = (tab, options) => Boolean(tab && readState()) && closeTab(tab.worktreeId, tab.id, options)

    // ---- 純正タブと同じ操作（右クリックメニュー・名前変更・色・ピン留め） ----
    // 表示中のプロジェクトのタブは、隠れている純正タブがそのまま残っているので純正のメニューを開く。
    const nativeTabOf = (id) => document.querySelector(`.terminal-tab-strip [data-testid="sortable-tab"][data-tab-id="${cssEscape(id)}"]`)
    const groupTabsOf = (state, tab) => (state?.unifiedTabsByWorktree?.[tab.worktreeId] || [])
      .filter((item) => item && (item.groupId ?? null) === (tab.groupId ?? null))
    const togglePin = (tab) => {
      const state = readState()
      try {
        if (tab.isPinned) state?.unpinTab?.(tab.id)
        else state?.pinTab?.(tab.id)
      } catch (e) { console.warn('[Chat UI Enhance] tab pin failed:', e) }
    }
    const setTabColor = (tab, color) => {
      try { readState()?.setTabColor?.(tab.id, color) } catch (e) { console.warn('[Chat UI Enhance] tab color failed:', e) }
    }
    const setTabTitle = (tab, title) => {
      try { readState()?.setTabCustomTitle?.(tab.id, title) } catch (e) { console.warn('[Chat UI Enhance] tab rename failed:', e) }
    }
    // 純正（CopyTabIdMenuItem）と同じ形の文字列をコピーする。
    const copyTabId = async (tab) => {
      const kind = tab.contentType === 'agent-session' ? 'chat' : tab.contentType || 'terminal'
      const lines = [`orcaTabId: ${tab.id}`, `tabKind: ${kind}`]
      if (kind === 'chat' && tab.entityId) lines.push(`orcaSessionId: ${tab.entityId}`)
      if (kind === 'terminal' && tab.entityId && tab.entityId !== tab.id) lines.push(`terminalTabId: ${tab.entityId}`)
      try {
        const write = window.api?.ui?.writeClipboardText
        if (typeof write === 'function') await write(lines.join('\n'))
        else await navigator.clipboard.writeText(lines.join('\n'))
        notify?.({ title: t('タブ ID をコピーしました', 'Tab ID copied'), compact: true, autoCloseMs: 2000 })
      } catch {
        notify?.({ title: t('タブ ID をコピーできませんでした', 'Could not copy tab ID'), compact: true, autoCloseMs: 2500 })
      }
    }
    const visibleChat = item => item.contentType === 'agent-session' && tabEls.has(item.id)
    const otherChats = tab => {
      const group = groupTabsOf(readState(), tab)
      if (!group.some(item => item.id === tab.id && visibleChat(item))) return []
      return group.filter(item => item.id !== tab.id && !item.isPinned && visibleChat(item))
    }
    const closeOthers = (tab) => {
      for (const other of otherChats(tab)) {
        if (!closeGlobalTab({ ...other, worktreeId: tab.worktreeId }, { bulk: true })) break
      }
    }

    let menuHandle = null
    const closeMenu = () => menuHandle?.close(false)
    const openOwnMenu = (rec, x, y) => {
      const tab = rec.data
      const menu = document.createElement('div')
      menu.className = 'cue-ctx cue-gt-menu'
      menu.setAttribute('role', 'menu')
      const item = (icon, label, run, options) => tabMenuItem(icon, label, () => { menuHandle?.close(true); run() }, options)
      const colors = document.createElement('div')
      colors.className = 'cue-gt-colors'
      const head = document.createElement('div')
      head.className = 'cue-gt-colors-head'
      head.innerHTML = '<span></span><span></span>'
      head.firstChild.textContent = t('タブの色', 'Tab Color')
      const current = TAB_COLORS.find(([value]) => value === (tab.color ?? null))
      if (current?.[0]) head.lastChild.textContent = t(current[1], current[2])
      const track = document.createElement('div')
      track.className = 'cue-gt-swatches'
      for (const [value, ja, en] of TAB_COLORS) {
        const swatch = document.createElement('button')
        swatch.type = 'button'
        swatch.className = 'cue-gt-swatch'
        swatch.setAttribute('role', 'menuitem')
        swatch.setAttribute('aria-label', t(ja, en))
        swatch.dataset.selected = String((tab.color ?? null) === value)
        if (value) swatch.style.backgroundColor = value
        else swatch.dataset.empty = 'true'
        swatch.addEventListener('click', () => { menuHandle?.close(true); setTabColor(tab, value) })
        track.append(swatch)
      }
      colors.append(head, track)
      const groups = [
        [item(tab.isPinned ? MENU_ICON.unpin : MENU_ICON.pin, tab.isPinned ? t('タブの固定を解除する', 'Unpin Tab') : t('ピンタブ', 'Pin Tab'), () => togglePin(tab)),
          item(MENU_ICON.copy, t('タブ ID をコピー', 'Copy Tab ID'), () => { void copyTabId(tab) })],
        [item(MENU_ICON.close, t('閉じる', 'Close'), () => closeGlobalTab(tab), { shortcut: 'Ctrl+W' }),
          item(MENU_ICON.closeOthers, t('その他を閉じる', 'Close Others'), () => closeOthers(tab), { disabled: !otherChats(tab).length })],
        [item(MENU_ICON.rename, t('タイトルの変更', 'Change Title'), () => startRename(rec)), colors],
      ]
      rec.el.classList.add('cue-menu-open')
      menuHandle = window.UIRuntime?.ui?.openContextMenu?.({
        x, y, menu, groups, exit: exitAnimation, trigger: rec.el,
        onClose() {
          menuHandle = null
          rec.el.classList.remove('cue-menu-open')
        },
      }) || null
      if (!menuHandle) rec.el.classList.remove('cue-menu-open')
    }
    const openTabMenu = (rec, x, y) => {
      closeMenu()
      hideHoverCard()
      const native = nativeTabOf(rec.data.id)
      if (native && groupTabsOf(readState(), rec.data).every(visibleChat)) {
        native.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2, buttons: 2 }))
        return
      }
      openOwnMenu(rec, x, y)
    }

    // ---- 名前変更（純正と同じく、空にすると自動の題名へ戻す） ----
    let renaming = null
    const finishRename = (commit) => {
      const current = renaming
      if (!current) return
      renaming = null
      const { rec, input, initial, custom } = current
      const value = input.value.trim()
      input.remove()
      rec.el.classList.remove('cue-gt-renaming')
      if (commit && (custom || value !== initial.trim())) setTabTitle(rec.data, value || null)
      scheduleRender()
    }
    const startRename = (rec) => {
      if (renaming?.rec === rec) return
      finishRename(true)
      hideHoverCard()
      const custom = (rec.data.customLabel || rec.data.customTitle || '').trim()
      const initial = custom || rec.el.querySelector('.cue-gt-title').textContent
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'cue-gt-rename'
      input.value = initial
      input.setAttribute('aria-label', t(`タブ ${initial} の名前を変更します`, `Rename tab ${initial}`))
      for (const ev of ['pointerdown', 'mousedown', 'click', 'dblclick', 'auxclick']) input.addEventListener(ev, (e) => e.stopPropagation())
      input.addEventListener('keydown', (e) => {
        e.stopPropagation()
        if (e.isComposing || e.keyCode === 229 || (e.key !== 'Enter' && e.key !== 'Escape')) return
        e.preventDefault()
        finishRename(e.key === 'Enter')
        rec.el.focus()
      })
      input.addEventListener('blur', () => { if (renaming?.input === input) finishRename(true) })
      renaming = { rec, input, initial, custom }
      rec.el.classList.add('cue-gt-renaming')
      rec.el.querySelector('.cue-gt-title').after(input)
      resources.frame(() => { if (renaming?.input === input) { input.focus(); input.select() } })
    }
    // 純正の名前変更（ショートカット・純正メニュー）は隠れた純正タブの中で始まるので、こちらの入力欄へ引き取る。
    const adoptNativeRename = () => {
      const input = document.querySelector(`${NATIVE_TAB_SEL} input`)
      if (!input || input.getClientRects().length) return
      const rec = tabEls.get(input.closest('[data-tab-id]')?.dataset.tabId)
      if (!rec) return
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      startRename(rec)
    }

    // ---- ホバーカード（純正と同じく題名が切れているときだけ、題名と種類を出す） ----
    let hoverTimer = null
    let hoverCard = null
    const hideHoverCard = () => {
      resources.clear(hoverTimer)
      hoverTimer = null
      hoverCard?.remove()
      hoverCard = null
    }
    const showHoverCard = (rec) => {
      hideHoverCard()
      const titleEl = rec.el.querySelector('.cue-gt-title')
      if (!rec.el.isConnected || renaming || dragging || menuHandle || titleEl.scrollWidth <= titleEl.clientWidth) return
      const card = document.createElement('div')
      card.className = 'cue-gt-hovercard'
      card.setAttribute('role', 'tooltip')
      card.innerHTML = '<div class="cue-gt-hovercard-title"></div><div class="cue-gt-hovercard-program"><span class="cue-gt-hovercard-icon" aria-hidden="true"></span><span></span></div>'
      card.firstChild.textContent = titleEl.textContent
      card.querySelector('.cue-gt-hovercard-icon').innerHTML = rec.el.querySelector('.cue-gt-icon').innerHTML
      rewriteIconSvgIds(card, 'cue-gt-card-gradient-')
      card.lastChild.lastChild.textContent = programNameOf(rec.data)
      document.body.append(card)
      const box = rec.el.getBoundingClientRect()
      const left = Math.max(4, Math.min(box.left, window.innerWidth - card.offsetWidth - 4))
      card.style.left = left + 'px'
      card.style.top = (box.bottom + 4) + 'px'
      hoverCard = card
    }
    const queueHoverCard = (rec) => {
      hideHoverCard()
      hoverTimer = resources.timeout(() => { hoverTimer = null; showHoverCard(rec) }, HOVER_DELAY_MS)
    }

    // ---- ドラッグで並べ替え（横断タブの並びとして保存する） ----
    let dragging = null
    let suppressClick = false
    const moveDrag = (e) => {
      const d = dragging
      if (!d) return
      if (!d.el.isConnected || !strip?.contains(d.el)) { endDrag(false); return }
      if (d.hadButtons && (e.buttons & 1) === 0) { endDrag(true); return }
      const dx = e.clientX - d.startX
      if (!d.active) {
        if (Math.abs(dx) < DRAG_THRESHOLD_PX) return
        d.active = true
        hideHoverCard()
        closeMenu()
        slideFrom(d.el, 0, 0)
        d.el.classList.add('cue-gt-dragging')
      }
      const siblings = [...strip.querySelectorAll(':scope > .cue-gt-tab')].filter((el) => el !== d.el)
      const target = siblings.find((el) => {
        // 動いている途中の見た目ではなく、収まる先の位置で判定する（隣と行き来して震えないように）。
        const box = el.getBoundingClientRect()
        return e.clientX < box.left - motionOffset(el).x + box.width / 2
      })
      const ref = target || siblings.at(-1)?.nextSibling || null
      if (d.el.nextSibling !== ref && d.el !== ref) {
        const play = trackMoves(() => siblings, { clip: strip, changes: false })
        strip.insertBefore(d.el, ref)
        play()
      }
      // 並べ替えで元の位置がずれても、タブが指の位置に付いてくるように差し引く。
      const naturalLeft = d.el.getBoundingClientRect().left - d.shift
      d.shift = dx - (naturalLeft - d.startLeft)
      d.el.style.transform = `translateX(${d.shift}px)`
    }
    const endDrag = (commit = true) => {
      const d = dragging
      if (!d) return
      dragging = null
      if (!d.active) return
      const held = d.el.getBoundingClientRect().left
      d.el.classList.remove('cue-gt-dragging')
      d.el.style.transform = ''
      if (d.el.isConnected) slideFrom(d.el, held - d.el.getBoundingClientRect().left, 0)
      if (!commit) { scheduleRender(); return }
      suppressClick = true
      resources.timeout(() => { suppressClick = false }, 0)
      const ids = [...strip.querySelectorAll(':scope > .cue-gt-tab')].map((el) => el.dataset.tabId)
      saveOrder([...ids, ...tabOrder.filter((id) => !ids.includes(id))])
      scheduleRender()
    }

    let stopped = false
    let enabled = false
    let bar = null
    let strip = null
    let addBtn = null
    let observer = null
    let observedStore = null
    let unsubStore = null
    let frame = null
    let lastActiveId = null
    const tabEls = new Map() // tabId -> { el, data, iconKey }

    const cleanupOrphans = (keepBar = null) => {
      for (const el of document?.querySelectorAll?.('.cue-gt-bar') || []) {
        if (el !== keepBar) el.remove()
      }
    }

    const isVisibleEl = (el) => {
      if (!el || !el.isConnected) return false
      for (let cur = el; cur && cur !== document.body; cur = cur.parentElement) {
        if (cur.hidden || cur.hasAttribute?.('inert') || cur.getAttribute?.('aria-hidden') === 'true') return false
        if (cur.classList?.contains('invisible') || cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false
      }
      return true
    }
    const findHostSlot = () => {
      const strips = [...document.querySelectorAll(TAB_GROUP_STRIP_SEL)]
        .filter((el) => !el.closest('[data-floating-terminal-panel]') && isVisibleEl(el))
      if (strips.length) {
        const host = strips.find((el) => el.hasAttribute('data-shell-top-strip')) || strips[0]
        return { host, kind: 'strip' }
      }
      const titlebar = document.querySelector(TITLEBAR_TABS_SEL)
      if (titlebar && isVisibleEl(titlebar)) return { host: titlebar, kind: 'titlebar' }
      return null
    }

    const ensureBar = ({ host, kind }) => {
      if (!bar) {
        bar = document.createElement('div')
        bar.className = 'cue-gt-bar'
        bar.setAttribute('data-cue-global-tabs', '')
        bar.setAttribute('data-terminal-focus-release-surface', 'true')
        strip = document.createElement('div')
        strip.className = 'cue-gt-strip'
        strip.setAttribute('role', 'tablist')
        strip.setAttribute('aria-label', t('開いている会話', 'Open chats'))
        strip.addEventListener('wheel', (e) => {
          if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
          if (strip.scrollWidth <= strip.clientWidth) return
          e.preventDefault()
          strip.scrollLeft += e.deltaY
        }, { passive: false })
        addBtn = document.createElement('button')
        addBtn.type = 'button'
        addBtn.className = 'cue-gt-add'
        const addLabel = t('新しいチャット', 'New chat')
        addBtn.setAttribute('aria-label', addLabel)
        addBtn.title = addLabel
        addBtn.innerHTML = PLUS_SVG
        addBtn.addEventListener('click', (e) => {
          e.preventDefault()
          e.stopPropagation()
          const trigger = document.querySelector('.cue-nc-main')
          if (trigger) trigger.click()
        })
        const dragSpace = document.createElement('div')
        dragSpace.className = 'workspace-tab-drag-handle cue-gt-drag-space'
        dragSpace.setAttribute('aria-hidden', 'true')
        bar.append(strip, addBtn, dragSpace)
      }
      cleanupOrphans(bar)
      bar.dataset.hostKind = kind
      if (kind === 'strip') {
        // Native Orca wraps the tab row and the right-side window-controls/closed-sidebar inset
        // inside a [data-terminal-focus-release-surface="true"] flex container. Mount inside that
        // container next to the native tab row so the trailing right inset stays visible.
        const surface = [...host.children].find((c) =>
          c !== bar && c.matches?.('[data-terminal-focus-release-surface="true"]') && c.querySelector?.('.terminal-tab-strip'))
        const container = surface || host
        const nativeStripChild = [...container.children].find((c) =>
          c !== bar && (c.matches?.('.terminal-tab-strip') || c.querySelector?.('.terminal-tab-strip')))
        if (nativeStripChild) {
          if (bar.parentElement !== container || bar.nextElementSibling !== nativeStripChild) nativeStripChild.before(bar)
        } else if (bar.parentElement !== container) {
          container.prepend(bar)
        }
      } else if (bar.parentElement !== host) {
        host.prepend(bar)
      }
      return bar
    }

    // 帯の中での並べ替えとホバーカード。新しいチャットのタブにも同じものを付ける。
    const stripBound = new WeakSet()
    const bindStripEvents = (el) => {
      if (stripBound.has(el)) return
      stripBound.add(el)
      el.addEventListener('click', (e) => { if (suppressClick) { e.preventDefault(); e.stopImmediatePropagation() } }, true)
      el.addEventListener('pointerdown', (e) => {
        hideHoverCard()
        if (!strip?.contains(el) || e.button !== 0 || e.target.closest('.cue-gt-close, .cue-gt-rename') || renaming?.rec?.el === el) return
        if (dragging || e.isPrimary === false) return
        dragging = { el, pointerId: e.pointerId, startX: e.clientX, startLeft: el.getBoundingClientRect().left, shift: 0, active: false, hadButtons: Boolean(e.buttons & 1) }
      })
      el.addEventListener('pointerenter', (e) => {
        const rec = tabEls.get(el.dataset.tabId)
        if (rec && e.pointerType !== 'touch' && !dragging?.active) queueHoverCard(rec)
      })
      el.addEventListener('pointerleave', hideHoverCard)
    }
    const createTabEl = () => {
      const withRec = (run) => (...args) => {
        const rec = tabEls.get(el.dataset.tabId)
        if (rec) run(rec, ...args)
      }
      const el = createTab({
        activate: withRec((rec) => activateGlobalTab(rec.data)),
        close: withRec((rec) => closeGlobalTab(rec.data)),
        menu: withRec((rec, x, y) => { if (renaming?.rec !== rec) openTabMenu(rec, x, y) }),
        rename: withRec(startRename),
      })
      return el
    }

    // 新しいチャットを開いた時点の並びを決めておき、後から開いた会話はその右に並べる。
    const placeDraft = () => {
      const shown = strip ? [...strip.querySelectorAll(':scope > .cue-gt-tab')].map((el) => el.dataset.tabId) : []
      const ids = shown.length ? shown : collectTabs(readState()).map((tab) => tab.id)
      const rest = tabOrder.filter((id) => !ids.includes(id)).slice(-200)
      saveOrder([...rest, ...ids].filter((id) => id !== DRAFT_ID).concat(DRAFT_ID))
      render()
    }
    // 送信したら、新しいチャットのあった位置をそのまま会話のタブに譲る。
    let replacing = null
    const settleDraft = (tabId = null) => {
      saveOrder(tabOrder.flatMap((id) => id === DRAFT_ID ? (tabId ? [tabId] : []) : id === tabId ? [] : [id]))
      replacing = tabId && new Set([DRAFT_ID, tabId])
      render()
      replacing = null
    }

    const render = () => {
      if (!enabled || stopped || dragging?.active) return
      const slot = findHostSlot()
      if (!slot) {
        if (bar?.isConnected) bar.remove()
        return
      }
      const mountedIn = bar?.isConnected ? bar.parentElement : null
      ensureBar(slot)
      const state = readState()
      const { titles: domTitles, domIcons, statuses: nativeStatuses } = collectDomTabMeta()
      const items = collectTabs(state)
      const draft = features.newChat?.draft?.()
      if (draft) {
        if (draft.active) for (const item of items) item.active = false
        items.push({ id: DRAFT_ID, el: draft.el, active: draft.active, contentType: 'agent-session', agent: draft.agent })
        sortTabs(items)
      }
      const keep = new Set(items.map((item) => item.id))
      // タブの増減・並べ替えのときだけ動かす。帯ごと載せ替えたとき（プロジェクトの切り替えなど）は動かさない。
      const shown = [...strip.querySelectorAll(':scope > .cue-gt-tab')].map((el) => el.dataset.tabId)
      const moved = shown.length && mountedIn === bar.parentElement &&
        (shown.length !== items.length || items.some((item, i) => item.id !== shown[i]))
      const swap = replacing
      const playMoves = moved ? trackMoves(() => [...strip.querySelectorAll(':scope > .cue-gt-tab'), addBtn].filter((el) => !swap?.has(el.dataset.tabId)), { clip: bar }) : null
      for (const id of titleCacheByTabId.keys()) if (!keep.has(id)) titleCacheByTabId.delete(id)
      for (const [id, rec] of tabEls) {
        if (!keep.has(id) || (id === DRAFT_ID && rec.el !== draft.el)) {
          if (renaming?.rec === rec) finishRename(false)
          if (hoverCard && rec.el.matches(':hover')) hideHoverCard()
          rec.el.remove()
          tabEls.delete(id)
        }
      }
      let cursor = strip.firstElementChild
      let activeEl = null
      let activeId = null
      for (const item of items) {
        let rec = tabEls.get(item.id)
        if (!rec) {
          const el = item.el ?? createTabEl()
          el.dataset.tabId = item.id
          bindStripEvents(el)
          rec = { el, data: item, iconKey: '' }
          tabEls.set(item.id, rec)
        }
        const { el } = rec
        if (!item.el) {
          updateIcon(rec, item, domIcons)
          paintTab(el, {
            title: tabTitleOf(state, item, item.worktreeId, domTitles),
            status: tabStatusOf(state, item, nativeStatuses),
            pinned: item.isPinned === true,
            color: typeof item.color === 'string' ? item.color : '',
            active: item.active,
          })
        }
        rec.data = item
        if (item.active) {
          activeEl = el
          activeId = item.id
        }
        if (cursor !== el) strip.insertBefore(el, cursor)
        cursor = el.nextElementSibling
      }
      if (activeId && activeId !== lastActiveId && activeEl) {
        lastActiveId = activeId
        activeEl.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
      } else if (!activeId) {
        lastActiveId = null
      }
      addBtn.hidden = !document.querySelector('.cue-nc-main')
      playMoves?.()
      adoptNativeRename()
    }

    const scheduleRender = () => {
      if (frame !== null || !enabled || stopped) return
      frame = resources.frame(() => {
        frame = null
        render()
      })
    }

    // 閉じる操作の入口に依存せず、選択中の一覧が空になった時だけ隣へ移る。
    const followLastClose = (before, after) => {
      const wid = before?.activeWorktreeId
      if (!wid || (after.activeWorktreeId && after.activeWorktreeId !== wid)) return
      if (before.activeView !== 'terminal' || after.unifiedTabsByWorktree?.[wid]?.length) return
      const removed = before.unifiedTabsByWorktree?.[wid]
      if (!removed?.length || !isProjectWorktree(before, wid) || features.newChat?.draft?.()?.active) return
      const active = removed.find(tab => isTabActive(before, { ...tab, worktreeId: wid })) || removed[0]
      const order = collectTabs(before).map(tab => tab.id)
      if (!order.includes(active.id)) return
      // Orca の同期更新が完了してから再確認。別の選択や再オープンを上書きしない。
      queueMicrotask(() => {
        if (!enabled || stopped || observedStore !== getStore()) return
        const state = readState()
        if (!state || (state.activeWorktreeId && state.activeWorktreeId !== wid)
          || state.activeView !== 'terminal' || state.unifiedTabsByWorktree?.[wid]?.length) return
        const live = new Map(collectTabs(state).map(tab => [tab.id, tab]))
        const i = order.indexOf(active.id)
        const id = order.slice(i + 1).find(id => live.has(id))
          || order.slice(0, i).reverse().find(id => live.has(id))
        if (id) activateGlobalTab(live.get(id))
      })
    }

    const bindStore = () => {
      const store = getStore()
      if (!store || store === observedStore) return
      unsubStore?.()
      observedStore = store
      let prev = store.getState?.()
      unsubStore = store.subscribe?.((next) => {
        if (!enabled || stopped || !next) return
        const immediate = next.unifiedTabsByWorktree !== prev?.unifiedTabsByWorktree
          || next.activeTabId !== prev?.activeTabId
          || next.activeWorktreeId !== prev?.activeWorktreeId
          || next.activeGroupIdByWorktree !== prev?.activeGroupIdByWorktree
          || next.activeFileId !== prev?.activeFileId
          || next.activeView !== prev?.activeView
        const changed = immediate
          || next.groupsByWorktree !== prev?.groupsByWorktree
          || next.agentStatusByPaneKey !== prev?.agentStatusByPaneKey
          || next.agentStatusEpoch !== prev?.agentStatusEpoch
          || next.unreadTerminalTabs !== prev?.unreadTerminalTabs
          || next.unreadAgentCompletionPanes !== prev?.unreadAgentCompletionPanes
          || next.repos !== prev?.repos
          || next.worktreesByRepo !== prev?.worktreesByRepo
        if (next.unifiedTabsByWorktree !== prev?.unifiedTabsByWorktree) followLastClose(prev, next)
        prev = next
        if (changed) scheduleRender()
      })
      scheduleRender()
    }

    const teardown = () => {
      if (frame !== null) resources.cancelFrame(frame)
      frame = null
      closeMenu()
      hideHoverCard()
      finishRename(false)
      dragging = null
      observer?.disconnect()
      observer = null
      unsubStore?.()
      unsubStore = observedStore = null
      unsubNaming?.()
      unsubNaming = null
      knownProjectFolders.clear()
      tabEls.clear()
      bar?.remove()
      bar = strip = addBtn = null
      lastActiveId = null
      cleanupOrphans(null)
    }

    // DOM の並べ替えで元のタブがポインターから外れても追跡を続ける。
    resources.listen(window, 'pointermove', (e) => {
      if (dragging && dragging.pointerId === e.pointerId) moveDrag(e)
    }, true)
    for (const ev of ['pointerup', 'pointercancel']) {
      resources.listen(window, ev, (e) => {
        if (dragging && dragging.pointerId === e.pointerId) endDrag(ev === 'pointerup')
      }, true)
    }
    resources.listen(window, 'blur', () => endDrag(false))

    const applyPref = () => {
      const next = pref('enableGlobalTabs')
      if (stopped) return
      if (enabled === next) {
        if (enabled) scheduleRender()
        return
      }
      enabled = next
      if (!enabled) {
        teardown()
        features.newChat?.refresh?.()   // 新しいチャットのタブを純正の帯へ移す
        return
      }
      ensureNaming()
      loadTabCommands()
      const IGNORED_SIDEBAR_MUTATION = '.cue-closed-row, .cue-date-sep, .cue-hist-own, .tabular-nums, .cue-row-actions'
      const isRelevantMutation = (r) => {
        if (bar?.contains(r.target)) return false
        const el = r.target.nodeType === 1 ? r.target : r.target.parentElement
        if (el?.closest?.(IGNORED_SIDEBAR_MUTATION)) return false
        if (r.type === 'childList' && el?.closest?.('[data-sidebar-projects-list]')) {
          const allIgnored = (nodes) => [...nodes].every((n) => n.nodeType === 1 && n.matches?.(IGNORED_SIDEBAR_MUTATION))
          if ((r.addedNodes.length || r.removedNodes.length) && allIgnored(r.addedNodes) && allIgnored(r.removedNodes)) return false
        }
        return true
      }
      observer = watchMountedTargets(
        () => {
          const slot = findHostSlot()
          return [slot?.host || null, document.querySelector('[data-sidebar-projects-list]')]
        },
        `${TAB_GROUP_STRIP_SEL}, ${TITLEBAR_TABS_SEL}, [data-sidebar-projects-list]`,
        { childList: true, subtree: true, characterData: true },
        (records) => {
          if (records.some(isRelevantMutation)) scheduleRender()
        },
        scheduleRender,
      )
      bindStore()
      void features.history?.ready?.then(() => {
        if (enabled && !stopped) { bindStore(); ensureNaming(); loadTabCommands(); render() }
      })
      render()
    }

    cleanupOrphans(null)
    const unsubscribe = onPrefChange(applyPref)
    features.globalTabs = {
      get enabled() { return enabled && !stopped },
      render,
      placeDraft,
      settleDraft,
      stop: () => {
        stopped = true
        unsubscribe()
        teardown()
      },
    }
    const prefsReady = features.prefs?.ready
    if (prefsReady) void Promise.resolve(prefsReady).then(applyPref, applyPref)
    else applyPref()
  })
}
function mountUsage({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  affectsSelector,
  watchMountedTargets,
  uiLang,
  motionMs,
}) {
  // Runtime reads native usage windows.
  whenReady(() => {
    document.querySelectorAll('.cue-usage').forEach((el) => el.remove())
    const usageRow = w => window.UIRuntime.ui.usageChip({
      label: w.k, percent: w.v, usedPercent: w.used, countdown: w.t,
      classes: { chip: 'cue-u', label: 'cue-uk', track: 'cue-ut', value: 'cue-uv', time: 'cue-ur' },
    })
    const nativeRows = new Map()
    const clearRow = (host, row) => {
      row.mine.remove()
      row.sources.forEach(el => el.classList.remove('cue-usage-src'))
      nativeRows.delete(host)
    }
    const syncNative = enabled => {
      const ui = window.UIRuntime?.ui
      const active = new Set()
      const labels = { session: '5h', weekly: uiLang() === 'ja' ? '週' : '7d',
        fableWeekly: 'Fable', monthly: uiLang() === 'ja' ? '30日' : '30d' }
      if (enabled && ui?.readUsageRows) for (const trigger of document.querySelectorAll('[data-usage-trigger]')) {
        for (const { host, sources, windows } of ui.readUsageRows(trigger)) {
          const primaryGroup = windows.find(w => w.group)?.group || ''
          const visible = primaryGroup ? windows.filter(w => w.group === primaryGroup) : windows
          const items = visible.map(w => ({ k: Object.hasOwn(labels, w.key) ? labels[w.key] : w.key, v: w.percent,
            used: w.usedPercent, t: ui.formatResetCountdown(w.resetAt) }))
          let row = nativeRows.get(host)
          if (row && (row.mine.previousElementSibling !== sources.at(-1) ||
              row.sources.length !== sources.length || sources.some((el,i) => el !== row.sources[i]))) {
            clearRow(host, row)
            row = null
          }
          if (!row) {
            const mine = document.createElement('span')
            mine.className = 'cue-usage'
            mine.dataset.uirReplacement = ''
            sources.at(-1).after(mine)
            row = { mine, sources }
            nativeRows.set(host, row)
          }
          const signature = JSON.stringify(items)
          if (row.signature !== signature) {
            // 前の値から伸び縮みさせる。枠（5h・週など）の並びが変わったときは動かさない。
            const labels = items.map((item) => item.k).join()
            const before = row.labels === labels ? [...row.mine.querySelectorAll('.uir-usage-fill')].map((el) => el.getBoundingClientRect().width) : []
            row.mine.replaceChildren(...items.map(usageRow))
            row.signature = signature
            row.labels = labels
            const duration = before.length && motionMs('--cue-dur-morph')
            if (duration) row.mine.querySelectorAll('.uir-usage-fill').forEach((el, i) => {
              if (before[i] !== undefined) el.animate([{ offset: 0, width: before[i] + 'px' }], { duration, easing: 'cubic-bezier(.2, .8, .2, 1)' })
            })
          }
          sources.forEach(el => el.classList.add('cue-usage-src'))
          active.add(host)
        }
      }
      for (const [host,row] of nativeRows) if (!active.has(host)) clearRow(host,row)
      return active
    }
    let stopped = false
    const apply = () => {
      if (stopped) return
      const active = syncNative(pref('enableUsageFormat'))
      document.documentElement.classList.toggle('cue-meter-format', active.size > 0)
    }
    let rafId = null
    const schedule = () => {
      if (rafId !== null || stopped) return
      rafId = resources.frame(() => { rafId = null; apply() })
    }
    const statusSelector = '[data-orca-status-bar], [data-usage-trigger]'
    const statusTargets = () => {
      const bar = document.querySelector('[data-orca-status-bar]')
      if (bar) return [bar]
      return [...document.querySelectorAll('[data-usage-trigger]')].map((trigger) =>
        trigger.parentElement === document.body ? trigger : trigger.parentElement)
    }
    const observer = watchMountedTargets(statusTargets, statusSelector,
      { childList: true, subtree: true, characterData: true },
      (records) => { if (affectsSelector(records, '[data-usage-trigger], .cue-usage')) schedule() }, schedule)
    apply()
    const timer = resources.interval(schedule, 30000)
    const unsubUsagePref = onPrefChange(apply)
    features.usage = { usageRow, stop: () => {
      stopped = true
      if (rafId !== null) resources.cancelFrame(rafId)
      rafId = null
      resources.clear(timer)
      syncNative(false)
      document.documentElement.classList.remove('cue-meter-format')
      unsubUsagePref()
      observer.disconnect()
      document.querySelectorAll('.cue-usage').forEach((el) => el.remove())
      document.querySelectorAll('.cue-usage-src').forEach((el) => el.classList.remove('cue-usage-src'))
    } }
  })
}
function mountBoot({
  features,
  resources,
  VERSION,
  t,
}) {
  // 7. 起動直後に使用量を 1 回取り直す
  //    Orca は起動時に Claude の使用量だけをすぐ取り、残り（Codex など）は 1 秒後に「ウィンドウにフォーカスがあれば」取る作り。
  //    起動直後はまだフォーカスがないことが多く空振りし、次は 15 分後の定期更新まで Codex が出ない。
  //    そこで、起動後にウィンドウへフォーカスが入ったら、Orca の取り直し（↻ と同じもの）を 1 回だけ呼ぶ
  let startupTimer = null
  let startupFocusHandler = null
  let bootStopped = false
  if (!window.__cueStartupRefresh) {
    window.__cueStartupRefresh = true
    const run = () => {
      if (startupFocusHandler) {
        window.removeEventListener('focus', startupFocusHandler)
        startupFocusHandler = null
      }
      if (bootStopped) return
      const refresh = async (remaining) => {
        startupTimer = null
        if (bootStopped) return
        try {
          if (typeof window.api?.rateLimits?.refresh === 'function') { await window.api.rateLimits.refresh(); return }
        } catch {}
        if (!bootStopped && remaining > 0) startupTimer = resources.timeout(() => { void refresh(remaining - 1) }, 1000)
      }
      startupTimer = resources.timeout(() => { void refresh(3) }, 1500)
    }
    if (document.hasFocus()) run()
    else {
      startupFocusHandler = run
      resources.listen(window, 'focus', startupFocusHandler)
    }
  }

  const toast = features.toast || (({ actions = [], autoCloseMs = 0, ...opts }) => window.UIRuntime.ui.toast({
    ...opts, autoCloseMs, classPrefix: 'cue', closeLabel: t('閉じる', 'Close'),
    exitVariable: '--cue-dur-quick', dedupe: true,
    actions: actions.map(({ run, ...action }) => ({ ...action, onClick: run })),
  }))

  Object.assign(features, {
    version: VERSION,
    toast,
    stopUpdateCheck: () => {
      bootStopped = true
      const hadPending = startupFocusHandler !== null || startupTimer !== null
      if (startupFocusHandler) {
        window.removeEventListener('focus', startupFocusHandler)
        startupFocusHandler = null
      }
      if (startupTimer !== null) {
        resources.clear(startupTimer)
        startupTimer = null
      }
      if (hadPending) window.__cueStartupRefresh = false
      document.querySelector('.cue-toasts:empty')?.remove()
    },
  })
}
  const context = { features: instance, resources, moduleContext, VERSION, whenReady, recordError }
  try {
    Object.assign(context, mountPrefs(context))
    Object.assign(context, createCommon(context))
    for (const mount of [mountEdit, mountHistory, mountSearch, mountNewChat, mountGlobalTabs, mountUsage, mountBoot]) mount(context)
  } catch (error) { recordError('mount', error); instance.dispose(); throw error }
  }
  if (window.UIModuleLoader?.register) {
    window.UIModuleLoader.register({ id: 'chat-ui-enhance', mount: __cueRun, unmount: __cueStop })
  } else {
    __cueRun()
  }
})()
