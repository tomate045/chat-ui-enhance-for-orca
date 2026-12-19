export default function mountGlobalTabs({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  fiberPropsOf,
  watchMountedTargets,
  t,
}) {
  // 10. プロジェクトを跨いで「開いている会話」をタブバーへ一覧表示するモード
  whenReady(() => {
    const TITLEBAR_TABS_SEL = '.titlebar #titlebar-tabs'
    const TAB_GROUP_STRIP_SEL = '[data-tab-group-strip-id]'
    const ORDER_KEY = 'cue:global-tab-order'
    const ICON_KEY = 'cue:agent-icons'
    const TAB_PREFIX = 'structured-agent-session-'
    const FALLBACK_ICONS = {
      claude: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#D97757" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z"/></svg>',
      codex: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z"/></svg>',
      opencode: '<svg viewBox="0 0 512 512" width="14" height="14" fill="none" aria-hidden="true"><path d="M320 224V352H192V224H320Z" fill="currentColor" fill-opacity="0.28"/><path fill-rule="evenodd" clip-rule="evenodd" d="M384 416H128V96H384V416ZM320 160H192V352H320V160Z" fill="currentColor"/></svg>',
      pi: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h14M9 7v11M15 7v8a3 3 0 0 0 3 3"/></svg>',
      terminal: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
      editor: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>',
      browser: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
      chat: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    }
    const CLOSE_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>'
    const PLUS_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'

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
    const readCachedIcons = () => {
      try {
        const raw = localStorage.getItem(ICON_KEY)
        if (raw !== cachedIconsRaw) {
          cachedIconsRaw = raw
          cachedIcons = raw ? (JSON.parse(raw) || {}) : {}
        }
      } catch {}
      return cachedIcons
    }
    const resolveIconMarkup = (tab, domIcons) => {
      if (tab.contentType !== 'agent-session') {
        return FALLBACK_ICONS[tab.contentType] || FALLBACK_ICONS.chat
      }
      if (domIcons?.has(tab.id)) return domIcons.get(tab.id)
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
        if (stopped || !res) return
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
    const collectDomTabMeta = () => {
      const titles = new Map()
      const domIcons = new Map()
      if (typeof fiberPropsOf === 'function') {
        for (const row of document.querySelectorAll('[data-sidebar-projects-list] [data-workspace-agent-row]')) {
          if (row.closest('.cue-closed-row')) continue
          const pk = fiberPropsOf(row, (p) => typeof p?.paneKey === 'string', 40)?.paneKey
          if (!pk) continue
          const tabId = pk.includes(':') ? pk.slice(0, pk.lastIndexOf(':')) : pk
          const text = (row.querySelector('.truncate > span:first-child') || row.querySelector('.truncate'))?.textContent?.trim()
          if (text) {
            titles.set(tabId, text)
            titleCacheByTabId.set(tabId, text)
          }
          const iconEl = row.querySelector('[data-agent-icon]')
          if (iconEl?.querySelector('svg, img')) domIcons.set(tabId, iconEl.innerHTML)
        }
      }
      for (const el of document.querySelectorAll('.terminal-tab-strip [data-tab-id]')) {
        const tabId = el.getAttribute('data-tab-id')
        if (!tabId) continue
        const text = (el.querySelector('.truncate') || el).textContent?.trim()
        if (text && !titles.has(tabId)) {
          titles.set(tabId, text)
          titleCacheByTabId.set(tabId, text)
        }
        const iconEl = el.querySelector('[data-agent-icon]')
        if (iconEl?.querySelector('svg, img') && !domIcons.has(tabId)) domIcons.set(tabId, iconEl.innerHTML)
      }
      return { titles, domIcons }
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

    const tabStatusOf = (state, tab) => {
      if (!state || tab.contentType !== 'agent-session' || !tab.entityId) return ''
      const map = state.agentStatusByPaneKey
      if (!map || typeof map.get !== 'function') return ''
      const entry = map.get(tab.id) || map.get(`${tab.id}:0`) || map.get(TAB_PREFIX + tab.entityId)
      if (!entry) return ''
      const st = entry.state || entry.payload?.state || ''
      if (st === 'running' || st === 'working' || st === 'streaming' || st === 'thinking' || st === 'tool_use') return 'working'
      if (st === 'failed' || st === 'error') return 'failed'
      if (st === 'interrupted') return 'interrupted'
      if (entry.unread || entry.payload?.unread) return 'unread'
      return ''
    }

    const tabTitleOf = (state, tab, wid, domTitles) => {
      const custom = (tab.customLabel || '').trim()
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

    const isProjectWorktree = (state, wid) => {
      if (!wid || wid === 'global-floating-terminal' || wid.startsWith('bot:') || wid.startsWith('group:')) return false
      const byRepo = state?.worktreesByRepo
      if (byRepo && Object.keys(byRepo).length > 0) {
        for (const list of Object.values(byRepo)) {
          if (Array.isArray(list) && list.some((tree) => tree?.id === wid)) return true
        }
        // フォルダワークスペースは左サイドバーのプロジェクト一覧に属するものだけ含め、Bot 専用 folder:* を除外する
        if (wid.startsWith('folder:')) {
          const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(wid) : wid.replace(/["\\]/g, '\\$&')
          return Boolean(document.querySelector(`[data-sidebar-projects-list] [data-worktree-id="${escaped}"]`))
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
      const liveIds = raw.map((item) => item.id)
      const liveSet = new Set(liveIds)
      for (const id of titleCacheByTabId.keys()) if (!liveSet.has(id)) titleCacheByTabId.delete(id)
      saveOrder(liveIds)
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

    const closeGlobalTab = (tab) => {
      const state = readState()
      if (!state || !tab) return
      try {
        if (typeof state.closeUnifiedTab === 'function') state.closeUnifiedTab(tab.id)
        else if (typeof state.closeTab === 'function') state.closeTab(tab.id)
      } catch {}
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
        bar.append(strip, addBtn)
      }
      cleanupOrphans(bar)
      bar.dataset.hostKind = kind
      if (kind === 'strip') {
        const nativeStripChild = [...host.children].find((c) => c !== bar && c.querySelector?.('.terminal-tab-strip'))
        if (nativeStripChild) {
          if (bar.nextElementSibling !== nativeStripChild) nativeStripChild.before(bar)
        } else if (bar.parentElement !== host) {
          host.prepend(bar)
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
      el.innerHTML = '<span class="cue-gt-dot" aria-hidden="true" hidden></span>'
        + '<span class="cue-gt-icon" aria-hidden="true"></span>'
        + '<span class="cue-gt-title"></span>'
        + `<button type="button" class="cue-gt-close" aria-label="${t('タブを閉じる', 'Close tab')}">${CLOSE_SVG}</button>`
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
        if (e.target.closest('.cue-gt-close')) return
        e.stopPropagation()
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
        if (e.target.closest('.cue-gt-close')) return
        e.preventDefault()
        const rec = tabEls.get(el.dataset.tabId)
        if (rec) activateGlobalTab(rec.data)
      })
      return el
    }

    const render = () => {
      if (!enabled || stopped) return
      const slot = findHostSlot()
      if (!slot) {
        if (bar?.isConnected) bar.remove()
        return
      }
      ensureBar(slot)
      const state = readState()
      const { titles: domTitles, domIcons } = collectDomTabMeta()
      const items = collectTabs(state)
      const keep = new Set(items.map((item) => item.id))
      for (const [id, rec] of tabEls) {
        if (!keep.has(id)) {
          rec.el.remove()
          tabEls.delete(id)
        }
      }
      const homeTab = strip.querySelector('.cue-home-tab')
      let activeEl = null
      let activeId = null
      for (const item of items) {
        let rec = tabEls.get(item.id)
        if (!rec) {
          const el = createTabEl()
          el.dataset.tabId = item.id
          rec = { el, data: item, iconKey: '' }
          tabEls.set(item.id, rec)
        } else {
          rec.data = item
        }
        const { el } = rec
        const title = tabTitleOf(state, item, item.worktreeId, domTitles)
        const status = tabStatusOf(state, item)
        const iconMarkup = resolveIconMarkup(item, domIcons)
        if (rec.iconKey !== iconMarkup) {
          rec.iconKey = iconMarkup
          el.querySelector('.cue-gt-icon').innerHTML = iconMarkup
        }
        const dotEl = el.querySelector('.cue-gt-dot')
        if (status) {
          dotEl.hidden = false
          dotEl.dataset.status = status
        } else {
          dotEl.hidden = true
          delete dotEl.dataset.status
        }
        const titleEl = el.querySelector('.cue-gt-title')
        if (titleEl.textContent !== title) titleEl.textContent = title
        if (el.title !== title) el.title = title
        const activeStr = String(item.active)
        if (el.getAttribute('aria-selected') !== activeStr) el.setAttribute('aria-selected', activeStr)
        if (el.dataset.active !== activeStr) el.dataset.active = activeStr
        if (item.active) {
          activeEl = el
          activeId = item.id
        }
        if (homeTab && homeTab.parentElement === strip) strip.insertBefore(el, homeTab)
        else strip.append(el)
      }
      if (activeId && activeId !== lastActiveId && activeEl) {
        lastActiveId = activeId
        activeEl.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
      } else if (!activeId) {
        lastActiveId = null
      }
      addBtn.hidden = !document.querySelector('.cue-nc-main')
    }

    const scheduleRender = () => {
      if (frame !== null || !enabled || stopped) return
      frame = resources.frame(() => {
        frame = null
        render()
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
          || next.repos !== prev?.repos
          || next.worktreesByRepo !== prev?.worktreesByRepo
        prev = next
        if (changed) scheduleRender()
      })
      scheduleRender()
    }

    const teardown = () => {
      if (frame !== null) resources.cancelFrame(frame)
      frame = null
      observer?.disconnect()
      observer = null
      unsubStore?.()
      unsubStore = observedStore = null
      unsubNaming?.()
      unsubNaming = null
      tabEls.clear()
      bar?.remove()
      bar = strip = addBtn = null
      lastActiveId = null
      cleanupOrphans(null)
    }

    const applyPref = () => {
      const next = pref('enableGlobalTabs')
      if (stopped || enabled === next) return
      enabled = next
      if (!enabled) { teardown(); return }
      ensureNaming()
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
        if (enabled && !stopped) { bindStore(); ensureNaming(); render() }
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
