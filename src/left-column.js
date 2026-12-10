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
  const HIST_REV = 48
  if (window.__cueHist?.rev !== HIST_REV) { whenReady(() => {
    const previousHistory = window.__cueHist
    previousHistory?.stop?.()
    const store = {
      get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v) } catch (e) { return d } },
      set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} },
    }
    // 旧名（orcajp:）で保存した値を新しい名前へ移す（ピン留め・アーカイブ・折りたたみ・既読など）
    try {
      const legacyPrefix = 'orca' + 'jp:'
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith(legacyPrefix)) continue
        const nk = 'cue:' + k.slice(legacyPrefix.length)
        if (localStorage.getItem(nk) == null) localStorage.setItem(nk, localStorage.getItem(k))
        localStorage.removeItem(k)
      }
    } catch (e) {}

    const sessionsByWt = new Map() // worktree id -> [{ id, title, agent, at, ss }]（新しい順。ss は Orca の structuredSession）
    // サービスの印（svg）。タブ 0 件で起動しても出せるよう覚えておく
    const ICON_KEY = 'cue:agent-icons'
    const icons = new Map(Object.entries(store.get(ICON_KEY, {})))
    const iconKey = (a) => (a === 'opencode2' ? 'opencode' : a)
    const FOLD_KEY = 'cue:worktree-folds'
    const previousFolds = store.get(FOLD_KEY, null)
    const folded = new Set(previousFolds ?? [
      ...store.get('cue:collapsed-agent-lists', []), ...store.get('cue:hist-collapsed', []),
    ])
    const saveFolded = () => store.set(FOLD_KEY, [...folded])
    if (previousFolds === null) saveFolded()
    const requestedFold = new WeakMap()
    const SUMMARY = '.compact-agent-summary-button[aria-expanded]'


    const WT_SEL = '[data-sidebar-projects-list] [data-worktree-id][role="option"]'
    const ROW_SEL = '[data-workspace-agent-row]'
    const TAB_PREFIX = 'structured-agent-session-'
    const ago = (t) => {
      const s = Math.max(0, (Date.now() - t) / 1000)
      return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'
    }
    const wtPath = (id) => id.split('::').slice(1).join('::')
    const titleOf = (row) => (row.querySelector('.truncate > span:first-child') || row.querySelector('.truncate') || row).textContent.trim()
    const setText = (el, v) => { if (el && el.textContent !== v) el.textContent = v }
    const setOrder = (el, v) => { if (el.style.order !== v) el.style.order = v }
    const originalOrders = new Map()
    const setOpenOrder = (item, order) => {
      if (item.style.order === order) return
      if (!originalOrders.has(item)) originalOrders.set(item, item.style.order)
      setOrder(item, order)
    }

    // Orca の modulepreload から、チャンクのハッシュや短縮 export 名に依存せず探す。
    const pickUniqueExport = (modules, pred) => {
      const hits = new Set()
      for (const m of modules) {
        for (const v of Object.values(m)) {
          try { if (pred(v)) hits.add(v) } catch {}
        }
      }
      return hits.size === 1 ? hits.values().next().value : null
    }
    const pickUnique = (modules, pred) => pickUniqueExport(modules, (v) =>
      typeof v === 'function' && pred(v, Function.prototype.toString.call(v)))
    const pickStore = (modules) => pickUniqueExport(modules, (v) =>
      typeof v?.getState === 'function' && 'unifiedTabsByWorktree' in v.getState())
    const isHistoryOpener = (v, s) =>
      v.length === 2 && /kind\s*:\s*[`'"]history[`'"]\s*,\s*structuredSession\s*:/.test(s)
    const isCapabilityCheck = (v, s) => v.length >= 2 && /\{\s*supported\s*:/.test(s) && /return\s+[A-Za-z_$][\w$]*\[0\]\s*\}/.test(s)
    const isSessionRpc = (v, s) => v.length === 3 && /agentSession\.rewind/.test(s) && /timeoutMs/.test(s)
    const isCurrentRevision = (v, s) => v.length === 1 && (
      (s.length < 80 && /return\s+[A-Za-z_$][\w$]*\.get\([^)]+\)\?\.revision\s*\}/.test(s))
      || (/return\s+[\w$]+\.get\([^)]+\)\?\.revision\s*\?\?/.test(s) && /kind\s*:\s*[`'"]environment[`'"]\s*,\s*environmentId\s*:/.test(s))
    )
    const resolveSessionAdapter = (targetMods, rpcMods, repoMods) => ({
      resolveTarget: pickUnique(targetMods, (v, s) => v.length === 1 && /kind\s*===\s*[`'"]runtime[`'"]\s*\?\s*\{\s*kind\s*:\s*[`'"]environment[`'"]/.test(s)),
      currentRevision: pickUnique(rpcMods, isCurrentRevision),
      matchRevision: pickUnique(rpcMods, (v, s) => v.length === 2 && /new Set/.test(s) && /\.has\(/.test(s) && /\.add\(/.test(s)),
      hasCapability: pickUnique(rpcMods, isCapabilityCheck),
      callRpc: pickUnique(repoMods, isSessionRpc)
        || pickUnique(rpcMods, (v, s) => v.length === 3 && /\)\.result\b/.test(s) && s.length < 120),
    })
    // client チャンクに統合された、Orca の会話削除と同じホスト解決・リビジョン・RPC。
    const resolveIntegratedSessionAdapter = (modules) => ({
      // 解決できないホストで null を返す版だけを選ぶ。local に落とす別の export も存在する。
      resolveTarget: pickUnique(modules, (v, s) => v.length === 1
        && /return\s+([\w$]+)\s*\?\s*\1\.kind\s*===\s*[`'"]runtime[`'"]\s*\?\s*\{\s*kind\s*:\s*[`'"]environment[`'"]\s*,\s*environmentId\s*:\s*\1\.environmentId\s*\}\s*:\s*\{\s*kind\s*:\s*[`'"]local[`'"]\s*\}\s*:\s*null\b/.test(s)),
      currentRevision: pickUnique(modules, (v, s) => v.length === 1
        && /return\s+[\w$]+\.get\([^)]+\)\?\.revision\s*\?\?/.test(s)
        && /kind\s*:\s*[`'"]environment[`'"]\s*,\s*environmentId\s*:/.test(s)),
      matchRevision: pickUnique(modules, (v, s) => v.length === 2
        && /new Set\b/.test(s)
        && /(?:for|while)\s*\(\s*;?\s*[\w$]+\?\.has\(([\w$]+)\)\s*&&\s*![\w$]+\.has\(\1\)/.test(s)
        && /\.add\(/.test(s) && /\.get\([^)]+\)\s*\?\?/.test(s)),
      hasCapability: pickUnique(modules, isCapabilityCheck),
      callRpc: pickUnique(modules, isSessionRpc),
    })
    const buildSessionOps = (adapter) => {
      if (!adapter || ['resolveTarget', 'currentRevision', 'matchRevision', 'hasCapability', 'callRpc'].some((k) => typeof adapter[k] !== 'function')) {
        return { deleteSession: null, renameSession: null }
      }
      const resolveRemoteOptions = async (target, session, capability) => {
        if (target.kind !== 'environment') return undefined
        const environmentId = target.environmentId
        const revision = session.pairingRevision === undefined
          ? adapter.currentRevision(environmentId) : adapter.matchRevision(environmentId, session.pairingRevision)
        if (revision === undefined) throw new Error('host-unavailable')
        if (capability && !await adapter.hasCapability(environmentId, capability)) throw new Error('host-unavailable')
        return { expectedEnvironmentPairingRevision: revision }
      }
      return {
        deleteSession: async (session) => {
          if (!session?.id || !session?.hostId) throw new Error('host-unavailable')
          const target = adapter.resolveTarget(session.hostId)
          if (!target) throw new Error('host-unavailable')
          const options = await resolveRemoteOptions(target, session, 'agentSession.delete.v1')
          return adapter.callRpc(target, 'agentSession.delete', { sessionId: session.id }, options)
        },
        renameSession: async (session, name) => {
          const trimmed = typeof name === 'string' ? name.trim() : ''
          if (!trimmed) throw new Error('empty-name')
          if (!session?.id || !session?.hostId) throw new Error('host-unavailable')
          const target = adapter.resolveTarget(session.hostId)
          if (!target) throw new Error('host-unavailable')
          const options = await resolveRemoteOptions(target, session, null)
          return adapter.callRpc(target, 'agentSession.rename', { sessionId: session.id, name: trimmed }, options)
        },
      }
    }
    const importAll = async (urls) => (await Promise.all(urls.map((u) => import(u).catch(() => null)))).filter(Boolean)
    const orca = { store: null, open: null, deleteSession: null, renameSession: null }
    const diagnostics = {
      mode: 'pending',
      store: false,
      open: false,
      resolveTarget: false,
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
      diagnostics.resolveTarget = typeof adapter?.resolveTarget === 'function' || hasDirectOps
      diagnostics.currentRevision = typeof adapter?.currentRevision === 'function' || hasDirectOps
      diagnostics.matchRevision = typeof adapter?.matchRevision === 'function' || hasDirectOps
      diagnostics.hasCapability = typeof adapter?.hasCapability === 'function' || hasDirectOps
      diagnostics.callRpc = typeof adapter?.callRpc === 'function' || hasDirectOps
      diagnostics.mode = diagnostics.store ? 'id' : 'fallback'
      diagnostics.missing = ['store', 'open', 'resolveTarget', 'currentRevision', 'matchRevision', 'hasCapability', 'callRpc'].filter((k) => !diagnostics[k])
      if (warnOnMissing && diagnostics.missing.length > 0) {
        console.warn('[Chat UI Enhance] loadOrca missing:', diagnostics.missing.join(', '))
      }
    }
    const loadOrca = async () => {
      let adapter = null
      if (window.__cueTestOrca) {
        Object.assign(orca, window.__cueTestOrca)
        if (window.__cueTestOrca.deleteAdapter) {
          adapter = window.__cueTestOrca.deleteAdapter
          Object.assign(orca, buildSessionOps(adapter))
        }
        updateDiagnostics(adapter, false)
        return
      }
      const hrefs = [...document.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.href)
      const load = (pattern) => importAll(hrefs.filter((href) => pattern.test(href)))
      const [storeMods, openMods, targetMods, rpcMods, repoMods, clientMods, appMods] = await Promise.all([
        load(/\/store-[^/]+\.js$/),
        load(/\/open-existing-structured-session-[^/]+\.js$/),
        load(/\/runtime-client-target-[^/]+\.js$/),
        load(/\/runtime-(?:rpc-call-(?!queue-)|capability-proof-)[^/]+\.js$/),
        load(/\/repo-removal-[^/]+\.js$/),
        load(/\/client-[^/]+\.js$/),
        load(/\/App-[^/]+\.js$/),
      ])
      orca.store = pickStore(storeMods) || pickStore(clientMods) || pickStore(appMods)
      // App では Automations と同じ、present(status, detail) を呼ぶ互換関数を使う。
      orca.open = pickUnique(openMods, isHistoryOpener)
        || pickUnique(appMods, (v, s) => isHistoryOpener(v, s) && /\.present\(/.test(s))
      adapter = resolveSessionAdapter(targetMods, rpcMods, repoMods)
      if (clientMods.length && Object.values(adapter).some((fn) => !fn)) {
        adapter = resolveIntegratedSessionAdapter(clientMods)
      }
      Object.assign(orca, buildSessionOps(adapter))
      updateDiagnostics(adapter, hrefs.length > 0)
    }
    // 開いている会話タブ（tab id -> { sid, wid }）
    const agentTabs = (tabGroups = readOrcaState()?.unifiedTabsByWorktree) => {
      const m = new Map()
      for (const [wid, list] of Object.entries(tabGroups || {})) {
        if (!Array.isArray(list)) continue
        for (const t of list) if (t && t.contentType === 'agent-session' && t.entityId) m.set(t.id, { sid: t.entityId, wid: t.worktreeId || wid })
      }
      return m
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
    let fetching = false, again = false
    let workerSessionIds = new Set()
    const worktreeIds = () => [...new Set([...document.querySelectorAll(WT_SEL)].map((e) => e.dataset.worktreeId))]
    const refreshWorkerSessions = async (isCurrent) => {
      const plugins = window.api?.plugins
      const prefs = window.__cuePrefs
      const run = typeof plugins?.runCommand === 'function'
      if ((!run && typeof plugins?.invokeCommand !== 'function') || !prefs?.resolvePluginKey) return
      let timer, expired = false
      const request = async () => {
        const key = await prefs.resolvePluginKey()
        if (!key || expired || !isCurrent()) return
        const args = { op: 'list-worker-sessions' }
        return run ? plugins.runCommand(key, 'search-cjk-sessions', args)
          : plugins.invokeCommand({ pluginKey: key, commandId: 'search-cjk-sessions', args, timeoutMs: 3000 })
      }
      try {
        const result = await Promise.race([request(), new Promise((resolve) => { timer = setTimeout(resolve, 3000) })])
        if (isCurrent() && result?.ok && Array.isArray(result.sessionIds)) {
          workerSessionIds = new Set(result.sessionIds.filter((id) => typeof id === 'string'))
        }
      } catch {} finally {
        expired = true
        clearTimeout(timer)
      }
    }
    const fetchAll = async () => {
      const api = window.api?.aiVault
      if (!historyActive() || !api || document.visibilityState !== 'visible') return
      if (fetching) { again = true; return }
      const generation = historyGeneration
      const isCurrent = () => historyActive() && generation === historyGeneration
      fetching = true; again = false
      try {
        await refreshWorkerSessions(isCurrent)
        for (const id of worktreeIds().filter((id) => id?.includes('::'))) {
          if (!isCurrent() || document.visibilityState !== 'visible') break
          try {
            const r = await api.listSessions({ limit: 200, scopePaths: [wtPath(id)], includeAntigravityIdeSessions: false })
            if (!isCurrent()) break
            const list = (r.sessions || []).filter((x) => x.structuredSession?.workspaceId === id &&
              !workerSessionIds.has(x.structuredSession.sessionId))
              .map((x) => ({ id: x.structuredSession.sessionId, title: (x.title || '').trim(), agent: x.agent, hostId: x.executionHostId, pairingRevision: x.hostPairingRevision, at: Date.parse(x.updatedAt || x.modifiedAt || x.createdAt) || 0, ss: x.structuredSession }))
              .filter((x) => x.title)
              .sort((a, b) => b.at - a.at)
            sessionsByWt.set(id, list)
          } catch (e) {}
        }
      } finally {
        fetching = false
        if (isCurrent()) render()
        if (again) void fetchAll()
      }
    }
    let fetchTimer = null
    const scheduleFetch = (delay) => {
      if (!historyActive()) return
      clearTimeout(fetchTimer)
      fetchTimer = setTimeout(() => { fetchTimer = null; void fetchAll() }, delay)
    }

    // ---- 閉じた会話の行（Orca の行と同じ形を自前で組む。Orca の行は複製しない）----
    // 行を包む div の class は、同じ一覧にある Orca の行に合わせる（字下げを揃えるため）。0 件のとき用に覚えておく
    const WRAP_KEY = 'cue:agent-row-wrap'
    let wrapClass = store.get(WRAP_KEY, 'min-w-0 ms-2')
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

    // ---- ピン留め・アーカイブ・日付区切り・折りたたみ・異常終了ドットの既読管理 ----
    const PIN_KEY = 'cue:pinned-sessions'
    const pinnedSet = new Set(store.get(PIN_KEY, []))
    const pinKey = (wid, sid) => `${wid}::${sid}`
    const isPinned = (wid, sid) => pinnedSet.has(pinKey(wid, sid))
    const togglePin = (wid, sid) => {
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
      if (expandedArchiveWts.has(wid)) expandedArchiveWts.delete(wid); else expandedArchiveWts.add(wid)
      render()
    }
    const justArchived = new Map()
    const isJustArchived = (k) => {
      const at = justArchived.get(k)
      if (!at) return false
      if (Date.now() - at > 3000) { justArchived.delete(k); return false }
      return true
    }
    const unarchiveSession = (wid, sid, opts = {}) => {
      const k = archiveKey(wid, sid)
      justArchived.delete(k)
      if (!archivedSet.delete(k) && !opts.restorePin) return
      store.set(ARCHIVE_KEY, [...archivedSet])
      if (opts.restorePin) {
        pinnedSet.add(pinKey(wid, sid))
        store.set(PIN_KEY, [...pinnedSet])
      }
      render()
    }
    const archiveSession = (wid, sid, openTabId) => {
      if (!wid || !sid) return
      const k = archiveKey(wid, sid)
      archivedSet.add(k)
      store.set(ARCHIVE_KEY, [...archivedSet])
      const pk = pinKey(wid, sid)
      const wasPinned = pinnedSet.delete(pk)
      if (wasPinned) store.set(PIN_KEY, [...pinnedSet])
      if (openTabId) {
        justArchived.set(k, Date.now())
        closeSessionTab(openTabId)
      }
      render()
      notify({
        title: t('アーカイブしました', 'Archived'),
        compact: true,
        autoCloseMs: 5000,
        actions: [{
          label: t('元に戻す', 'Undo'),
          primary: true,
          run: () => { unarchiveSession(wid, sid, { restorePin: wasPinned }) },
        }],
      })
    }
    const FOLD_BUCKET_KEY = 'cue:folded-buckets'
    const foldedBuckets = new Set(store.get(FOLD_BUCKET_KEY, []))
    const bucketFoldKey = (wid, bucket) => `${wid}::${bucket}`
    const isBucketFolded = (wid, bucket) => foldedBuckets.has(bucketFoldKey(wid, bucket))
    const toggleBucketFold = (wid, bucket) => {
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
    const rowStatusInfo = (row, tabs) => {
      const pk = paneKeyOf(row)
      const tab = pk ? (tabs?.get(pk.slice(0, pk.lastIndexOf(':'))) || tabs?.get(pk) || null) : null
      if (!tab?.sid) return null
      let state = null, unread = false, stamp = null, queued = false
      const dot = row.querySelector(':scope > span.inline-flex:first-child')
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
          if (e.queuedMessageCount > 0 || e.pendingQueueCount > 0 || e.rateLimitRetryAt) queued = true
        }
      }
      try {
        const st = orca.store?.getState?.()
        const entry = (pk && st?.agentStatusByPaneKey?.get?.(pk)) || st?.agentStatusByPaneKey?.get?.(TAB_PREFIX + tab.sid)
        if (entry) {
          if (!state) state = entry.state || entry.payload?.state || null
          if (stamp === null) stamp = entry.stateStartedAt ?? entry.mainAgent?.stateStartedAt ?? entry.payload?.mainAgent?.stateStartedAt ?? entry.updatedAt ?? entry.timing?.updatedAt ?? null
          if (entry.queuedMessageCount > 0 || entry.pendingQueueCount > 0 || entry.rateLimitRetryAt) queued = true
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

    const cleanupDom = (clearLegacyOrder = false) => {
      cancelModal?.()
      closeMenu()
      document.querySelectorAll('.cue-closed-row, .cue-date-sep, .cue-hist-own, .cue-history-menu, .cue-confirm, .cue-row-actions').forEach((el) => el.remove())
      const classes = ['cue-flat-folded', 'cue-own-fold', 'cue-own-folded', 'cue-flat-repo', 'cue-flat-wt', 'cue-flat-active', 'cue-worktree-blocked',
        'cue-pinned', 'cue-status-seen', 'cue-status-shown', 'cue-bucket-hidden', 'cue-archived-hidden', 'cue-menu-open']
      for (const el of document.querySelectorAll(classes.map((name) => '.' + name).join(', '))) {
        el.classList.remove(...classes)
        delete el.dataset.cueFlatWorktreeId
      }
      for (const [item, order] of originalOrders) setOrder(item, order)
      originalOrders.clear()
      if (!clearLegacyOrder) return
      for (const wt of document.querySelectorAll(WT_SEL)) {
        const list = wt.querySelector('[data-compact-agent-list]')
        const box = list && placeOf(list).box
        if (box) for (const { item } of orcaItemsOf(box)) setOrder(item, '')
      }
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
      const nowDate = new Date()
      const todayStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime()
      let currentFocusedSid = null
      syncFlatRepoClasses(document, orca.store?.getState?.())

      for (const wt of document.querySelectorAll(WT_SEL)) {
        const wid = wt.getAttribute('data-worktree-id')
        const isFlat = wt.classList.contains('cue-flat-wt')
        const sessions = sessionsByWt.get(wid)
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
        } else if (sessions && sessions.length) {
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
        card?.classList.toggle('cue-own-fold', customFold)
        card?.classList.toggle('cue-own-folded', customFold && folded.has(wid))
        if (!sessions || !box) continue

        // Orca 本体の履歴から再度開かれたアーカイブ会話は自動で解除する（直前にアーカイブしてタブ閉じ待ちのものは除く）
        const openIds = new Set()
        if (tabs) {
          let archivedChanged = false
          for (const t of tabs.values()) {
            if (t.wid !== wid) continue
            openIds.add(t.sid)
            const ak = archiveKey(wid, t.sid)
            if (archivedSet.has(ak) && !isJustArchived(ak)) {
              archivedSet.delete(ak)
              archivedChanged = true
            }
          }
          if (archivedChanged) store.set(ARCHIVE_KEY, [...archivedSet])
        }
        const activeSessions = []
        const archivedSessions = []
        for (const s of sessions) {
          if (workerSessionIds.has(s.id)) continue
          const ak = archiveKey(wid, s.id)
          if (archivedSet.has(ak)) {
            if (!openIds.has(s.id)) justArchived.delete(ak)
            archivedSessions.push(s)
          } else {
            activeSessions.push(s)
          }
        }

        // ピン留めを先頭に並べ、日付区切りを計算する（ピン留めがあるとき、または 4 件以上かつ 2 期間以上のときに出す）
        const pinnedList = [], unpinnedList = []
        for (const s of activeSessions) (isPinned(wid, s.id) ? pinnedList : unpinnedList).push(s)
        const ordered = [...pinnedList, ...unpinnedList]
        const bucketStarts = []
        const bucketOfSid = new Map()
        const bucketCounts = new Map()
        const allowDividers = pref('enableDateDividers')
        if (allowDividers) {
          if (pinnedList.length) {
            bucketStarts.push(['ピン留め', 0])
            bucketCounts.set('ピン留め', pinnedList.length)
            for (const s of pinnedList) bucketOfSid.set(s.id, 'ピン留め')
            let prevBucket = null
            unpinnedList.forEach((s, j) => {
              const b = dateBucket(s.at, todayStart)
              bucketOfSid.set(s.id, b)
              bucketCounts.set(b, (bucketCounts.get(b) || 0) + 1)
              if (b !== prevBucket) { bucketStarts.push([b, pinnedList.length + j]); prevBucket = b }
            })
          } else if (ordered.length >= 4) {
            let prevBucket = null
            ordered.forEach((s, i) => {
              const b = dateBucket(s.at, todayStart)
              bucketOfSid.set(s.id, b)
              bucketCounts.set(b, (bucketCounts.get(b) || 0) + 1)
              if (b !== prevBucket) { bucketStarts.push([b, i]); prevBucket = b }
            })
          }
        }
        const useDateSeps = allowDividers && (pinnedList.length > 0 ? (unpinnedList.length > 0 || bucketStarts.length >= 1) : bucketStarts.length >= 2)
        const orderFor = (idx) => (idx < 0 ? '-1' : String(useDateSeps ? idx * 2 + 1 : idx))

        // 開いている会話（Orca の行）を特定して、同じ順に並べ替える
        const rank = new Map(ordered.map((s, i) => [s.id, i]))
        const items = orcaItemsOf(box)
        if (items.length) {
          const wc = items[0].item.matches(ROW_SEL) ? '' : items[0].item.className.trim()
          if (wc !== wrapClass) {
            wrapClass = wc; store.set(WRAP_KEY, wc)
            for (const r of box.querySelectorAll(':scope > .cue-closed-row')) r.className = (wc ? wc + ' ' : '') + 'cue-closed-row' + (r.classList.contains('cue-archived-row') ? ' cue-archived-row' : '')
          }
        }
        const canCloseTabs = (() => {
          try {
            const st = orca.store?.getState?.()
            return typeof st?.closeUnifiedTab === 'function' || typeof st?.closeTab === 'function'
          } catch { return false }
        })()
        const uniqueSessionIds = new Set()
        const idCounts = new Map()
        for (const s of sessions) idCounts.set(s.id, (idCounts.get(s.id) || 0) + 1)
        for (const [id, c] of idCounts) if (c === 1) uniqueSessionIds.add(id)
        let want
        if (tabs) {
          for (const { item, row } of items) {
            const t = sessionIdOfRow(row, tabs)
            const archived = !!(t?.sid && isArchived(wid, t.sid))
            if (item.classList.contains('cue-archived-hidden') !== archived) item.classList.toggle('cue-archived-hidden', archived)
            setOpenOrder(item, orderFor(t && rank.has(t.sid) ? rank.get(t.sid) : -1))
            const pinned = !!(t?.sid && !archived && isPinned(wid, t.sid))
            if (row.classList.contains('cue-pinned') !== pinned) row.classList.toggle('cue-pinned', pinned)
            const focused = row.getAttribute('data-focused-agent-pane') === 'true'
            if (focused && t?.sid) currentFocusedSid = t.sid
            const b = t?.sid ? bucketOfSid.get(t.sid) : null
            const bucketHidden = !!(useDateSeps && b && !focused && isBucketFolded(wid, b))
            if (item.classList.contains('cue-bucket-hidden') !== bucketHidden) item.classList.toggle('cue-bucket-hidden', bucketHidden)
            const info = rowStatusInfo(row, tabs)
            if (info && focused && t?.sid && (t.sid !== lastFocusedSid || isRecentlyReopened(t.sid))) markStatusSeen(info)
            const hideDot = shouldHideDot(info, focused)
            if (row.classList.contains('cue-status-seen') !== hideDot) row.classList.toggle('cue-status-seen', hideDot)
            // 作業中などの印が見えている行: 印をサービスの印の列に置き、題名の位置を他の行とそろえる（CSS）
            const dotEl = row.firstElementChild
            const showDot = Boolean(info && !hideDot &&
              dotEl?.matches('span.inline-flex:not([data-agent-icon], [hidden], .hidden, [aria-label="完了"], [aria-label="処理完了"], [aria-label="Done"], [aria-label="Completed"])') &&
              dotEl.style.display !== 'none')
            if (row.classList.contains('cue-status-shown') !== showDot) row.classList.toggle('cue-status-shown', showDot)
            const hasUnique = !!(t?.sid && t.wid === wid && uniqueSessionIds.has(t.sid))
            syncRowActions(row, hasUnique ? (canCloseTabs ? 'open' : 'closed') : null)
          }
          want = ordered.map((s, i) => [s, useDateSeps ? i * 2 + 1 : i, false]).filter(([s]) => !openIds.has(s.id))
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
            setOrder(el, String(idx * 2))
          }
        }

        // アーカイブ折りたたみ見出し（0 件のときは非表示、起動時は常に折りたたみ）
        let archSep = box.querySelector(':scope > .cue-archive-sep')
        if (archivedSessions.length > 0) {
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
    }

    // ---- 閉じた会話を開き直す ----
    let reopening = false
    let cancelReopen
    // ID で開く。互換関数は文字列を返し、現行版では present に詳細な結果も渡す。
    // 開いたあと、その ID のタブがストアにできたことまで確かめる。接続先（ローカル・リモート）は Orca に決めさせる（target は渡さない）
    // 戻り値：true（開けた）/ 'gone' / false（開けなかった）。失敗しても題名で開く方式には切り替えない（同名の別の会話を開かないため）
    const hasTab = (sid, wid) => [...agentTabs().values()].some((t) => t.sid === sid && t.wid === wid)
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
      const found = await waitFor(() => isCancelled() || hasTab(s.id, wid), 5000, 60)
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
            timeoutId = setTimeout(() => { timedOut = true; resolve('timeout') }, 20000)
            cancelReopen = () => { clearTimeout(timeoutId); resolve('cancelled') }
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
        clearTimeout(timeoutId)
        cancelReopen = null
        if (!opened) recentlyReopened.delete(s.id)
        reopening = false
        if (generation === historyGeneration) scheduleFetch(1500)
      }
    }

    // ---- 右クリック →「この会話を削除」（Orca 自身の削除 agentSession.delete を呼ぶ）----
    let menuReturnFocus = null
    let menuAnchorRow = null
    const closeMenu = (restoreFocus = false) => {
      document.querySelector('.cue-history-menu')?.remove()
      if (menuAnchorRow) {
        menuAnchorRow.classList.remove('cue-menu-open')
        menuAnchorRow = null
      }
      if (restoreFocus && menuReturnFocus?.isConnected) {
        if (menuReturnFocus.tabIndex < 0 && !menuReturnFocus.hasAttribute('tabindex')) menuReturnFocus.tabIndex = -1
        menuReturnFocus.focus({ preventScroll: true })
      }
      menuReturnFocus = null
    }
    // 削除対象をワークツリーの履歴から一意に特定する。
    const sessionOfRow = (row) => {
      const closed = row.closest('.cue-closed-row')
      const wt = row.closest(WT_SEL)
      if (!wt) return null
      const wid = wt.getAttribute('data-worktree-id')
      const list = sessionsByWt.get(wid) || []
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
        wrap.remove()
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
          if (archivedSet.delete(archiveKey(wid, s.id))) store.set(ARCHIVE_KEY, [...archivedSet])
          if (pinnedSet.delete(pinKey(wid, s.id))) store.set(PIN_KEY, [...pinnedSet])
        }
        if (!historyStopped) render()
      } catch (e) {
        const fixed = ['group', 'home', 'workers'].includes(e.message)
        if (!historyStopped) notify({ title: t('会話を削除できませんでした', 'Could not delete chat'), body: fixed ? t('この会話は Orca の仕組み上、削除できません。', 'This chat cannot be deleted in Orca.') : t('右サイドバーの「Agent」から削除してください。', 'Delete it from the Agent panel in the right sidebar.') })
      }
      scheduleFetch(800)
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
        wrap.remove()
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
      scheduleFetch(800)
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
          if (openTabId) closeSessionTab(openTabId)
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
        const s = (sessionsByWt.get(wid) || []).find((x) => x.id === closed.dataset.session)
        if (s) {
          if (wid && isArchived(wid, s.id)) unarchiveSession(wid, s.id)
          reopen(s, wid)
        }
        return
      }
      // 開閉ボタンのない一覧では、ワークツリー名で切り替える。
      const head = e.target.closest('[data-worktree-card-hover-trigger]')
      if (!head || e.target.closest('button, a, input, [role="button"]')) return
      const wt = head.closest(WT_SEL)
      if (!wt || !head.closest('.cue-own-fold')) return
      const wid = wt.getAttribute('data-worktree-id')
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
    const closeSessionTab = (tabId) => {
      try {
        const st = orca.store?.getState?.()
        if (typeof st?.closeUnifiedTab === 'function') st.closeUnifiedTab(tabId)
        else if (typeof st?.closeTab === 'function') st.closeTab(tabId)
      } catch {}
      if (!unsubStore) scheduleFetch(200)
    }
    const appendMenuGroups = (menu, groups) => {
      for (const group of groups) {
        if (!group.length) continue
        if (menu.childElementCount) {
          const sep = document.createElement('div')
          sep.className = 'cue-ctx-sep'
          sep.setAttribute('role', 'separator')
          menu.appendChild(sep)
        }
        menu.append(...group)
      }
    }
    const showOwnMenu = (x, y, s, wid, openTabId, row, returnFocusEl = row) => {
      closeMenu()
      const m = document.createElement('div'); m.className = 'cue-ctx cue-history-menu'; m.setAttribute('role', 'menu')
      const menuItem = (cls, iconSvg, label, onRun) => {
        const b = document.createElement('button')
        b.type = 'button'; b.className = 'cue-ctx-item ' + cls; b.setAttribute('role', 'menuitem')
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
      if (!archived && openTabId) {
        const st = orca.store?.getState?.()
        if (typeof st?.closeUnifiedTab === 'function' || typeof st?.closeTab === 'function') {
          closeAndArchive.push(menuItem('cue-ctx-close', CLOSE_ICON, t('タブを閉じる', 'Close tab'), () => closeSessionTab(openTabId)))
        }
      }
      if (!archived && wid) {
        closeAndArchive.push(menuItem('cue-ctx-archive', ARCHIVE_ICON, t('アーカイブ', 'Archive'), () => archiveSession(wid, s.id, openTabId)))
      }
      if (!archived && orca.renameSession && s.hostId) {
        rename.push(menuItem('cue-ctx-rename', PENCIL_ICON, t('タイトルを変更', 'Rename'), () => renameSessionItem(s)))
      }
      if (orca.deleteSession && s.hostId) {
        deleteItems.push(menuItem('cue-ctx-danger', TRASH, t('この会話を削除', 'Delete chat'), () => removeSession(s)))
      }
      appendMenuGroups(m, [primaryActions, closeAndArchive, rename, deleteItems])
      if (!m.childElementCount) return
      menuReturnFocus = returnFocusEl
      menuAnchorRow = row || null
      menuAnchorRow?.classList.add('cue-menu-open')
      document.body.appendChild(m)
      m.style.left = Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 4)) + 'px'
      m.style.top = Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 4)) + 'px'
      m.querySelector('button')?.focus()
    }
    const cancelContext = () => { closeMenu() }
    const onContext = (e) => {
      if (!historyActive()) return
      cancelContext()
      if (!pref('enableLeftHistory')) return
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
    const onDown = (e) => { if (!e.target.closest?.('.cue-ctx, .cue-row-menu')) cancelContext() }
    const onKey = (e) => {
      if (!historyActive()) return
      const menu = document.querySelector('.cue-history-menu')
      if (!menu) {
        if (e.key === 'Enter' || e.key === ' ') toggleDateDivider(e)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation()
        closeMenu(true)
        return
      }
      if (!menu.contains(e.target)) return
      if (e.key === 'Tab') { closeMenu(true); return }
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
      e.preventDefault(); e.stopPropagation()
      const items = [...menu.querySelectorAll('button:not(:disabled)')]
      const index = items.indexOf(document.activeElement)
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
        : (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
      items[next]?.focus()
    }
    const onVisible = () => {
      if (!historyActive() || document.visibilityState !== 'visible') return
      refreshQueued = false
      void fetchAll()
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('contextmenu', onContext, true)
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('blur', cancelContext)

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
    let frame = null, refreshQueued = false
    const queueRender = (refresh = false) => {
      refreshQueued ||= refresh
      if (frame !== null) return
      const generation = historyGeneration
      frame = requestAnimationFrame(() => {
        if (generation !== historyGeneration) return
        frame = null
        const refresh = refreshQueued
        refreshQueued = false
        render()
        if (refresh) void fetchAll()
      })
    }
    let unsubStore, sigTimer, slowTimer, sidebarObserver
    let updating = false
    const onSidebarMutations = (records) => {
      if (!historyActive()) return
      const sidebarChanged = affectsSelector(records, SIDEBAR)
      const worktreeChanged = sidebarChanged &&
        (affectsSelector(records, `${SIDEBAR}, [data-worktree-id][role="option"]`, false)
          || records.some((record) => record.attributeName === 'data-worktree-id')) && worktreesChanged()
      const tabChanged = !idMode() &&
        (affectsSelector(records, DOM_TAB, false)
          || records.some((record) => record.attributeName === 'data-tab-id')) && tabsChanged()
      if (sidebarChanged || tabChanged) queueRender(worktreeChanged || tabChanged)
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
          if (refresh || state.agentStatusByPaneKey !== previous?.agentStatusByPaneKey
            || state.agentStatusEpoch !== previous?.agentStatusEpoch
            || state.activeWorktreeId !== previous?.activeWorktreeId) queueRender(refresh)
        })
      } catch {}
      sidebarObserver = watchMountedTargets(() => [
        document.querySelector(SIDEBAR_SHELL) ?? document.querySelector(SIDEBAR),
        !idMode() && document.querySelector(TAB_STRIP),
      ], `${SIDEBAR_SHELL}, ${SIDEBAR}, ${TAB_STRIP}`, { childList: true, subtree: true, attributes: true,
        attributeFilter: ['aria-expanded', 'data-focused-agent-pane', 'aria-label', 'data-worktree-id', 'data-tab-id'],
      }, onSidebarMutations, () => queueRender(worktreesChanged() || (!idMode() && tabsChanged())))
      if (typeof unsubStore !== 'function') {
        unsubStore = null
        sigTimer = setInterval(() => {
          if (!historyActive()) return
          const worktrees = worktreesChanged()
          const tabs = tabsChanged()
          if (worktrees || tabs) queueRender(true)
        }, 1500)
      }
      slowTimer = setInterval(fetchAll, 60000) // 他の場所で増えた会話と、経過時間の表示を更新する
      void fetchAll()
    }
    const stopUpdates = () => {
      updating = false
      historyGeneration++
      again = false
      clearInterval(sigTimer)
      clearInterval(slowTimer)
      clearTimeout(fetchTimer)
      fetchTimer = null
      cancelReopen?.()
      unsubStore?.()
      unsubStore = null
      sidebarObserver?.disconnect()
      sidebarObserver = null
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      refreshQueued = false
      cleanupDom()
    }
    cleanupDom(previousHistory?.rev < HIST_REV)
    const unsubHistPref = onPrefChange(() => {
      if (historyActive()) {
        if (updating) render()
        else startUpdates()
      } else if (updating) stopUpdates()
    })
    const ready = Promise.all([loadOrca().catch(() => {}), window.__cuePrefs?.ready]).then(() => {
      historyReady = true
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
    window.__cueHist = { rev: HIST_REV, orca, ready, diagnostics, expandWorktree, stop: () => {
      historyStopped = true
      unsubHistPref()
      stopUpdates()
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('contextmenu', onContext, true)
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('blur', cancelContext)
    } }
  }) }
