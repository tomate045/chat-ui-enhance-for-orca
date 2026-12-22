export default function mountHistory({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  waitFor,
  exitAnimation,
  dismiss,
  notify,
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
