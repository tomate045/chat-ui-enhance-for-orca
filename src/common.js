export default function createCommon({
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
