export default function mountGlobalTabs({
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
}) {
  // 10. プロジェクトを跨いで「開いている会話」をタブバーへ一覧表示するモード
  whenReady(() => {
    const TITLEBAR_TABS_SEL = '.titlebar #titlebar-tabs'
    const TAB_GROUP_STRIP_SEL = '[data-tab-group-strip-id]'
    const ORDER_KEY = 'cue:global-tab-order'
    const ICON_KEY = 'cue:agent-icons'
    const FALLBACK_ICONS = agentFallbackIcons
    const CLOSE_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>'
    const PLUS_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'
    const PIN_SVG = '<svg class="cue-gt-pin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>'
    // 純正タブの状態表示（client の AgentStatusIndicator）と同じ要素。回転は純正の agent-working-spinner に任せる。
    const SPINNER_HTML = '<span aria-hidden="true" data-agent-spinner="" class="agent-working-spinner"></span>'
    const BELL_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></svg>'
    const STATUS_LABEL = {
      working: ['作業中', 'Working'],
      monitoring: ['バックグラウンド作業を監視中', 'Monitoring background tasks'],
      permission: ['承認待ち', 'Needs approval'],
      unread: ['未読の完了', 'Unread agent completion'],
      failed: ['失敗', 'Failed'],
      interrupted: ['中断', 'Interrupted'],
      unconfirmed: ['確認できません', 'Couldn’t confirm'],
    }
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

    let cachedIconsRaw = null
    let cachedIcons = {}
    const readCachedIcons = sharedReadCachedIcons || (() => {
      try {
        const raw = localStorage.getItem(ICON_KEY)
        if (raw !== cachedIconsRaw) {
          cachedIconsRaw = raw
          cachedIcons = raw ? (JSON.parse(raw) || {}) : {}
        }
      } catch {}
      return cachedIcons
    })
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

    let iconSerial = 0
    const rewriteIconSvgIds = sharedRewriteSvgIds || ((root, prefix) => {
      for (const def of root.querySelectorAll('svg linearGradient[id], svg radialGradient[id], svg clipPath[id], svg mask[id], svg filter[id]')) {
        const oldId = def.id
        if (!oldId) continue
        const newId = prefix + (++iconSerial)
        def.id = newId
        const svg = def.ownerSVGElement
        if (!svg?.querySelectorAll) continue
        const escaped = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const re = new RegExp(`url\\((['"]?)#${escaped}\\1\\)`, 'g')
        for (const part of svg.querySelectorAll('[fill], [stroke], [clip-path], [mask], [filter], [style]')) {
          for (const attr of ['fill', 'stroke', 'clip-path', 'mask', 'filter', 'style']) {
            const val = part.getAttribute(attr)
            if (val && val.includes('#' + oldId)) part.setAttribute(attr, val.replace(re, `url(#${newId})`))
          }
        }
      }
    })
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
    const STATUS_MARKUP = { working: SPINNER_HTML, unread: BELL_SVG }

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
      const orderPos = new Map(tabOrder.map((id, i) => [id, i]))
      raw.sort((a, b) => {
        const pa = orderPos.has(a.id) ? orderPos.get(a.id) : 1e9
        const pb = orderPos.has(b.id) ? orderPos.get(b.id) : 1e9
        return pa - pb
      })
      return raw
    }

    const activateGlobalTab = (tab) => {
      const store = getStore()
      const state = store?.getState?.()
      if (!state || !tab) return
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

    // 純正のタブ操作（Ctrl+W と同じ入口）。実行中のチャットやピン留めの確認、閉じた後の後始末まで純正に任せる。
    let tabCommands = null
    let tabCommandsPromise = null
    const ensureTabCommands = () => {
      const loader = window.UIRuntime?.orca?.loadTabCommands
      if (tabCommands || tabCommandsPromise || typeof loader !== 'function') return
      tabCommandsPromise = Promise.resolve().then(() => loader()).then((res) => {
        if (typeof res?.dispatch === 'function') tabCommands = res
      }).catch(() => {}).finally(() => { tabCommandsPromise = null })
    }
    const closeGlobalTab = (tab, { bulk = false } = {}) => {
      if (!tab || !readState()) return false
      try {
        const cmd = { type: 'close', target: { kind: 'tab', worktreeId: tab.worktreeId, tabId: tab.id } }
        if (bulk) cmd.bulk = true
        if (tabCommands?.dispatch(cmd)) return true
      } catch (e) { console.warn('[Chat UI Enhance] native tab close failed:', e) }
      // 確認ダイアログを迂回しない。読み込み中のクリックも後から自動実行しない。
      ensureTabCommands()
      notify?.({ title: t('タブを閉じられませんでした。再度お試しください', 'Could not close tab. Please try again.'), compact: true, autoCloseMs: 2500 })
      return false
    }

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
      const item = (icon, label, run, { disabled = false, shortcut = '' } = {}) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'uir-menu-item cue-ctx-item'
        b.setAttribute('role', 'menuitem')
        b.innerHTML = icon + '<span></span>' + (shortcut ? '<kbd class="uir-menu-shortcut"></kbd>' : '')
        b.children[1].textContent = label
        if (shortcut) b.lastChild.textContent = shortcut
        if (disabled) { b.disabled = true; b.setAttribute('aria-disabled', 'true') }
        b.addEventListener('click', () => { menuHandle?.close(true); run() })
        return b
      }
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
        if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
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
      const dx = e.clientX - d.startX
      if (!d.active) {
        if (Math.abs(dx) < DRAG_THRESHOLD_PX) return
        d.active = true
        hideHoverCard()
        closeMenu()
        d.el.classList.add('cue-gt-dragging')
      }
      const siblings = [...strip.querySelectorAll(':scope > .cue-gt-tab')].filter((el) => el !== d.el)
      const target = siblings.find((el) => {
        const box = el.getBoundingClientRect()
        return e.clientX < box.left + box.width / 2
      })
      const ref = target || siblings.at(-1)?.nextSibling || null
      if (d.el.nextSibling !== ref && d.el !== ref) strip.insertBefore(d.el, ref)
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
      d.el.classList.remove('cue-gt-dragging')
      d.el.style.transform = ''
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
        resources.listen(strip, 'wheel', (e) => {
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
        resources.listen(addBtn, 'click', (e) => {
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

    const createTabEl = () => {
      const el = document.createElement('div')
      el.className = 'cue-gt-tab'
      el.setAttribute('role', 'tab')
      el.tabIndex = 0
      el.innerHTML = '<span class="cue-gt-unread" aria-hidden="true" hidden></span>'
        + '<span class="cue-gt-status" hidden></span>'
        + '<span class="cue-gt-icon" aria-hidden="true"></span>'
        + '<span class="cue-gt-title"></span>'
        + '<span class="cue-gt-color" aria-hidden="true" hidden></span>'
        + `<button type="button" class="cue-gt-close" aria-label="${t('タブを閉じる', 'Close tab')}">${PIN_SVG}${CLOSE_SVG}</button>`
      const recOf = () => tabEls.get(el.dataset.tabId)
      resources.listen(el, 'contextmenu', (e) => {
        e.preventDefault()
        e.stopPropagation()
        const rec = recOf()
        if (!rec || renaming?.rec === rec) return
        const box = el.getBoundingClientRect()
        // キーボードから開いたとき（座標 0）はタブの左下に出す。
        const keyboard = e.clientX === 0 && e.clientY === 0
        openTabMenu(rec, keyboard ? box.left : e.clientX, keyboard ? box.bottom : e.clientY)
      })
      resources.listen(el, 'dblclick', (e) => {
        if (e.target.closest('.cue-gt-close, .cue-gt-rename')) return
        e.preventDefault()
        e.stopPropagation()
        const rec = recOf()
        if (rec) startRename(rec)
      })
      resources.listen(el, 'pointerdown', (e) => {
        hideHoverCard()
        if (e.button !== 0 || e.target.closest('.cue-gt-close, .cue-gt-rename') || renaming?.rec?.el === el) return
        if (dragging || e.isPrimary === false) return
        dragging = { el, pointerId: e.pointerId, startX: e.clientX, startLeft: el.getBoundingClientRect().left, shift: 0, active: false }
      })
      resources.listen(el, 'pointerenter', (e) => {
        const rec = recOf()
        if (rec && e.pointerType !== 'touch' && !dragging?.active) queueHoverCard(rec)
      })
      resources.listen(el, 'pointerleave', hideHoverCard)
      const closeBtn = el.querySelector('.cue-gt-close')
      for (const ev of ['pointerdown', 'mousedown']) {
        resources.listen(closeBtn, ev, (e) => e.stopPropagation())
      }
      resources.listen(closeBtn, 'click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        const rec = tabEls.get(el.dataset.tabId)
        if (rec) closeGlobalTab(rec.data)
      })
      resources.listen(el, 'click', (e) => {
        if (e.target.closest('.cue-gt-close, .cue-gt-rename')) return
        e.stopPropagation()
        if (suppressClick) return
        const rec = tabEls.get(el.dataset.tabId)
        if (rec) activateGlobalTab(rec.data)
      })
      resources.listen(el, 'auxclick', (e) => {
        if (e.button !== 1) return
        e.preventDefault()
        e.stopPropagation()
        const rec = tabEls.get(el.dataset.tabId)
        if (rec) closeGlobalTab(rec.data)
      })
      resources.listen(el, 'keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        if (e.target.closest('.cue-gt-close, .cue-gt-rename')) return
        e.preventDefault()
        const rec = tabEls.get(el.dataset.tabId)
        if (rec) activateGlobalTab(rec.data)
      })
      return el
    }

    const render = () => {
      if (!enabled || stopped || dragging?.active) return
      const slot = findHostSlot()
      if (!slot) {
        if (bar?.isConnected) bar.remove()
        return
      }
      ensureBar(slot)
      const state = readState()
      const { titles: domTitles, domIcons, statuses: nativeStatuses } = collectDomTabMeta()
      const items = collectTabs(state)
      const keep = new Set(items.map((item) => item.id))
      for (const id of titleCacheByTabId.keys()) if (!keep.has(id)) titleCacheByTabId.delete(id)
      for (const [id, rec] of tabEls) {
        if (!keep.has(id)) {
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
          const el = createTabEl()
          el.dataset.tabId = item.id
          rec = { el, data: item, iconKey: '' }
          tabEls.set(item.id, rec)
        }
        updateIcon(rec, item, domIcons)
        rec.data = item
        const { el } = rec
        const title = tabTitleOf(state, item, item.worktreeId, domTitles)
        const rawStatus = tabStatusOf(state, item, nativeStatuses)
        const status = STATUS_LABEL[rawStatus] ? rawStatus : ''
        const statusEl = el.querySelector('.cue-gt-status')
        if ((statusEl.dataset.status || '') !== status) {
          statusEl.hidden = !status
          if (status) {
            statusEl.dataset.status = status
            statusEl.setAttribute('aria-label', t(...STATUS_LABEL[status]))
            statusEl.setAttribute('role', 'img')
          } else {
            delete statusEl.dataset.status
            statusEl.removeAttribute('aria-label')
            statusEl.removeAttribute('role')
          }
          statusEl.innerHTML = STATUS_MARKUP[status] || ''
        }
        const pinned = String(item.isPinned === true)
        if (el.dataset.pinned !== pinned) el.dataset.pinned = pinned
        const titleEl = el.querySelector('.cue-gt-title')
        if (titleEl.textContent !== title) titleEl.textContent = title
        if (el.dataset.tabTitle !== title) el.dataset.tabTitle = title
        const colorEl = el.querySelector('.cue-gt-color')
        const color = typeof item.color === 'string' ? item.color : ''
        if ((colorEl.dataset.color || '') !== color) {
          colorEl.hidden = !color
          colorEl.dataset.color = color
          colorEl.style.backgroundColor = color
        }
        el.querySelector('.cue-gt-unread').hidden = !(status === 'unread' && !item.active)
        const closeLabel = t(`タブ ${title} を閉じる`, `Close tab ${title}`)
        const closeEl = el.querySelector('.cue-gt-close')
        if (closeEl.getAttribute('aria-label') !== closeLabel) closeEl.setAttribute('aria-label', closeLabel)
        const activeStr = String(item.active)
        if (el.getAttribute('aria-selected') !== activeStr) el.setAttribute('aria-selected', activeStr)
        if (el.dataset.active !== activeStr) el.dataset.active = activeStr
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
      if (!removed?.length || !isProjectWorktree(before, wid)) return
      const active = removed.find(tab => isTabActive(before, { ...tab, worktreeId: wid })) || removed[0]
      const order = tabOrder.includes(active.id)
        ? tabOrder
        : collectTabs(before).map(tab => tab.id)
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
        const changed = next.unifiedTabsByWorktree !== prev?.unifiedTabsByWorktree
          || next.activeTabId !== prev?.activeTabId
          || next.activeWorktreeId !== prev?.activeWorktreeId
          || next.activeGroupIdByWorktree !== prev?.activeGroupIdByWorktree
          || next.groupsByWorktree !== prev?.groupsByWorktree
          || next.activeFileId !== prev?.activeFileId
          || next.activeView !== prev?.activeView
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
      if (!enabled) { teardown(); return }
      ensureNaming()
      ensureTabCommands()
      observer = watchMountedTargets(
        () => {
          const slot = findHostSlot()
          return [slot?.host || null, document.querySelector('[data-sidebar-projects-list]')]
        },
        `${TAB_GROUP_STRIP_SEL}, ${TITLEBAR_TABS_SEL}, [data-sidebar-projects-list]`,
        { childList: true, subtree: true, characterData: true },
        (records) => {
          if (records.some((r) => !bar?.contains(r.target))) scheduleRender()
        },
        scheduleRender,
      )
      bindStore()
      void features.history?.ready?.then(() => {
        if (enabled && !stopped) { bindStore(); ensureNaming(); ensureTabCommands(); render() }
      })
      render()
    }

    cleanupOrphans(null)
    const unsubscribe = onPrefChange(applyPref)
    features.globalTabs = {
      render,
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
