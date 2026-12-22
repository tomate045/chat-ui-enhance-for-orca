export default function mountNewChat({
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
  uiLang,
  t,
  isProjectWorktreeBlocked,
  syncFlatRepoClasses,
  agentIcon,
  motionMs,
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
    const globalTabStripSelector = '.cue-gt-strip'
    const titlebarTabsSelector = '.titlebar #titlebar-tabs'
    const navigationSelector = '.compact-agent-row, .terminal-tab-strip [data-tab-id], .cue-gt-tab'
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
    const arrow = icon(16, '<path d="M12 19V5m-7 7 7-7 7 7"/>')
    const effortLabelsJa = { off: 'オフ', minimal: '最小', low: '低', medium: '中', high: '高', xhigh: '最高', max: '最大', default: '既定' }
    const effortLabelsEn = { off: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Max', max: 'Max', default: 'Default' }
    const effortLabels = () => (uiLang() === 'ja' ? effortLabelsJa : effortLabelsEn)
    const read = (key, fallback) => {
      try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
    }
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
    const worktrees = () => {
      const current = state()
      const rows = worktreeRows(document, current)
      const stored = Object.values(current?.worktreesByRepo ?? {}).flat()
        .filter((tree) => tree.id && tree.id !== 'global-floating-terminal')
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
      if (currentId && currentId !== 'global-floating-terminal') {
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
        .find((tree) => tree?.id && tree.id !== 'global-floating-terminal')
      return previous || (rows.length ? worktree(rows[0], current) :
        stored ? worktree({ wid: stored.id, tree: stored }, current) : null)
    }
    const workspaceState = (current, target) =>
      target.host && target.host !== current.activeWorkspaceExecutionHostId
        ? { ...current, activeWorktreeId: target.wid, activeWorkspaceExecutionHostId: target.host }
        : current
    const choices = (target, current = state()) => {
      const empty = { agents: [], initial: null, immediate: null, detected: null }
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
      const active = activeTabAgent(current, target)
      const activeHere = target.wid === current.activeWorktreeId ? active : null
      const previous = read(byWorktreeKey, {})
      const perWorktree = Object.hasOwn(previous, target.wid) ? previous[target.wid] : null
      const globalAgent = lastAgent()
      const initial = [activeHere, perWorktree, active, prefs?.defaultTuiAgent, globalAgent].find((agent) => agents.includes(agent)) ?? agents[0]
      const immediate = [prefs?.defaultTuiAgent, perWorktree, globalAgent].find((agent) => agents.includes(agent)) ?? agents[0]
      return { agents, initial, immediate, detected, endpoint, needsAvailability }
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
      const from = duration && view.root.isConnected && view.root.querySelector('.cue-home-card').getBoundingClientRect()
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
    const closeHome = (restoreFocus = false, launched = false) => {
      if (!home) return
      if (launched) carryComposer(home)
      const { root, tab, trigger, anchor, controller, switching } = home
      home = null
      closeMenu()
      switching?.abort()
      controller.abort()
      dismiss(root)
      tab?.remove()
      observer?.refresh()
      if (restoreFocus && trigger?.isConnected) trigger.focus({ preventScroll: true })
      anchor?.classList.remove('cue-nc-open')
      trigger?.setAttribute('aria-expanded', 'false')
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
    const launch = async (target, agent, { prompt, model, effort, onSurfaceReady, onSurfacePending } = {}) => {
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
        const options = { ...(model ? { model } : {}), ...(effort ? { effort } : {}) }
        focusIntent = pendingFocus = orca.focus()
        const before = { wid: target.wid, host: target.host || 'local', tabId: null, beforeTabId: current.activeTabId, beforeCount: tabCount(current, target.wid) }
        const outcome = orca.launch({
          agent, worktreeId: target.wid, requestId: window.crypto.randomUUID(), focusIntent,
          launchSource: 'tab_bar_quick_launch', workspaceExecutionHostId: target.host,
          ...(prompt ? { prompt, promptDelivery: 'auto-submit' } : {}),
          ...(model || effort ? { sessionOptions: options, chatSessionOptions: options } : {}),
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
        if (outcome.surface.kind === 'local-terminal' || surfaceReady(state(), before)) onSurfaceReady?.(outcome.surface.kind)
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
    const effortChoices = (model) => {
      const entries = model?.efforts ?? model?.thinkingLevels
      if (!Array.isArray(entries)) return []
      const labels = effortLabels()
      return entries.flatMap((entry) => {
        const value = entry?.value ?? entry?.id
        if (typeof value !== 'string' || !value) return []
        return [{ value, label: Object.hasOwn(labels, value) ? labels[value] : entry.label ?? value }]
      })
    }
    const savedOptions = (view) => state()?.settings?.nativeChatSessionOptions?.[view.agent]
    const selectModel = (view, model, fallbackEffort) => {
      const effort = savedOptions(view)?.valuesByModel?.[model?.id]?.effort ?? fallbackEffort
      view.model = model
      view.effort = !view.models.length || effortChoices(model).some((entry) => entry.value === effort) ? effort : undefined
    }
    const createHomeTab = (view) => {
      const tab = document.createElement('div')
      tab.className = 'cue-home-tab'
      tab.setAttribute('data-cue-home-tab', '')
      tab.setAttribute('role', 'tab')
      tab.setAttribute('aria-selected', 'true')
      const tabLabel = newChatLabel()
      tab.title = tabLabel
      tab.innerHTML = `<span class="cue-home-tab-icon" aria-hidden="true"></span><span class="cue-home-tab-label">${tabLabel}</span>
        <button type="button" class="cue-home-tab-close" aria-label="${t('新しいチャットを閉じる', 'Close new chat')}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>`
      const close = tab.querySelector('.cue-home-tab-close')
      const listeners = { signal: view.controller.signal }
      for (const type of ['pointerdown', 'mousedown']) resources.listen(close, type, (event) => event.stopPropagation(), listeners)
      resources.listen(close, 'click', (event) => {
        event.stopPropagation()
        if (event.button === 0) closeHome(true)
      }, listeners)
      resources.listen(tab, 'auxclick', (event) => {
        if (event.button !== 1) return
        event.preventDefault()
        event.stopPropagation()
        closeHome(true)
      }, listeners)
      resources.listen(tab, 'click', (event) => {
        event.stopPropagation()
        view.input.focus({ preventScroll: true })
      }, listeners)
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
      const group = view.root.closest(homeGroupSelector)
      const globalStrip = [...document.querySelectorAll(globalTabStripSelector)].find(isUsablePane) ?? null
      const strip = globalStrip
        ?? (group && [...group.querySelectorAll(tabStripSelector)].find(isUsablePane))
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
      const { pills, root, tab, input, send, busy, switching, agent, model, effort, loading, target } = view
      const efforts = effortChoices(model)
      const text = { worktree: targetDisplayName(target), agent: agent ? agentName(agent) : t('エージェント', 'Agent'),
        model: model?.label ?? model?.id ?? t('モデル', 'Model'), effort: efforts.find((entry) => entry.value === effort)?.label ?? t('既定', 'Default') }
      for (const [kind, pill] of Object.entries(pills)) {
        pill.querySelector('.cue-home-pill-label').textContent = text[kind]
        pill.disabled = busy || (kind !== 'worktree' && !!switching) ||
          (kind === 'agent' && !view.agents.length) || (kind === 'model' && !view.models.length)
      }
      pills.model.hidden = !loading && !model
      pills.effort.hidden = !efforts.length
      if (loading) pills.model.dataset.loading = 'true'
      else delete pills.model.dataset.loading
      if (switching) pills.agent.dataset.loading = 'true'
      else delete pills.agent.dataset.loading
      agentIcon(root.querySelector('.cue-home-head-icon'), agent, true)
      agentIcon(pills.agent.querySelector('.cue-home-pill-icon'), agent, true)
      const tabIcon = tab.querySelector('.cue-home-tab-icon')
      agentIcon(tabIcon, agent, false)
      if (!tabIcon.firstElementChild) tabIcon.innerHTML = penIcon(14)
      if (busy) tab.dataset.busy = 'true'
      else delete tab.dataset.busy
      input.disabled = busy
      send.disabled = busy || !!switching || !agent
      if (busy) send.dataset.busy = 'true'
      else delete send.dataset.busy
      const empty = !input.value.trim()
      if (empty) send.dataset.empty = 'true'
      else delete send.dataset.empty
      send.setAttribute('aria-label', empty ? t('新しいチャットを開く', 'Open new chat') : t('送信', 'Send'))
    }
    const loadModels = async (view, preferredModel = null, preferredEffort = undefined) => {
      const generation = ++view.modelGeneration
      const { target, agent, endpoint } = view
      const saved = savedOptions(view)
      view.models = []
      const initialModel = preferredModel ?? (saved?.model ? { id: saved.model, label: saved.model } : null)
      selectModel(view, initialModel, preferredEffort)
      if (preferredEffort !== undefined && initialModel) view.effort = preferredEffort
      view.loading = !!(agent && orca.rpc)
      syncHome(view)
      if (!view.loading) return
      let models = []
      let configured = null
      try {
        const rpcTarget = endpoint?.target ?? { kind: 'local' }
        const baseParams = { agent, ...(target.wid ? { worktree: 'id:' + target.wid } : {}) }
        let catalog = await orca.rpc(rpcTarget, 'agentSession.modelCatalog', baseParams)
        for (let attempt = 0; attempt < 2 && catalog && (catalog.listingInProgress || catalog.waitExpired) &&
            !(Array.isArray(catalog.models) && catalog.models.length); attempt++) {
          if (home !== view || generation !== view.modelGeneration) return
          catalog = await orca.rpc(rpcTarget, 'agentSession.modelCatalog', { ...baseParams, waitForListing: true })
        }
        if (Array.isArray(catalog?.models)) models = catalog.models.filter((model) => typeof model?.id === 'string' && model.id)
        if (catalog?.configured && typeof catalog.configured === 'object') configured = catalog.configured
      } catch {}
      if (home !== view || generation !== view.modelGeneration) return
      if (models.length) {
        view.models = models
        const preferred = (preferredModel?.id ? models.find((model) => model.id === preferredModel.id) : null) ??
          models.find((model) => model.id === saved?.model) ??
          (configured?.model ? models.find((model) => model.id === configured.model) : null) ??
          models.find((model) => model.isDefault) ?? models[0]
        const fallbackEffort = preferredModel?.id && preferred?.id === preferredModel.id && preferredEffort !== undefined
          ? preferredEffort
          : (configured?.model === preferred?.id ? configured?.effort : undefined)
        selectModel(view, preferred, fallbackEffort)
        if (preferredModel?.id && preferred?.id === preferredModel.id && preferredEffort !== undefined &&
            effortChoices(preferred).some((entry) => entry.value === preferredEffort)) {
          view.effort = preferredEffort
        }
      }
      view.loading = false
      syncHome(view)
    }
    const setHomeTarget = async (view, target) => {
      view.switching?.abort()
      const attempt = view.switching = new AbortController()
      view.modelGeneration++
      Object.assign(view, { target, agent: null, agents: [], model: null, models: [], effort: null, loading: false })
      syncHome(view)
      let options
      try { options = await prepareChoices(target, attempt.signal) } catch {}
      if (home !== view || attempt.signal.aborted) return
      view.switching = null
      view.agents = options?.agents ?? []
      view.agent = options?.initial
      view.endpoint = options?.endpoint
      if (!view.agent) error(t('利用できるエージェントがありません', 'No available agents'))
      void loadModels(view)
    }
    const navigation = (current = state()) => [current?.activeTabId, current?.activeWorktreeId, current?.activeView]
    const submitHome = async (view) => {
      if (view.busy || view.switching || !view.agent) return
      const draft = view.input.value
      view.submittingDraft = draft
      closeMenu()
      view.busy = true
      view.knownComposers = new Set(composers())
      syncHome(view)
      const success = await launch(view.target, view.agent, {
        prompt: draft.trim(), model: view.model?.id, effort: view.effort,
        onSurfaceReady: (kind) => {
          if (home === view) {
            clearSubmittedDraft(view)
            closeHome(false, kind !== 'local-terminal')
          }
        },
        onSurfacePending: (before) => { if (home === view) view.pendingLaunch = before },
      })
      if (success) {
        clearSubmittedDraft(view)
        if (home === view) closeHome(false, true)
        return
      }
      if (home === view) {
        writeDraft(draft)
        view.navigation = navigation()
        view.pendingLaunch = null
        view.busy = false
        syncHome(view)
        view.input.focus({ preventScroll: true })
      } else if (!home && draft.trim() && !lifetime?.signal.aborted) {
        writeDraft(draft)
        openHome(view.target, view.trigger?.isConnected ? view.trigger : null, {
          agents: view.agents,
          initial: view.agent,
          endpoint: view.endpoint,
          preferredModel: view.model,
          preferredEffort: view.effort,
        })
        if (home) {
          home.input.value = draft
          syncHome(home)
          home.input.focus({ preventScroll: true })
        }
      }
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
      } else if (kind === 'agent') {
        if (view.agent !== entry.value) {
          view.agent = entry.value
          void loadModels(view)
        }
      } else {
        if (kind === 'model') selectModel(view, entry.model)
        else view.effort = entry.value
        syncHome(view)
      }
    }
    const openMenu = (view, button) => {
      const toggle = menu?.button === button
      closeMenu(toggle)
      if (toggle || view.busy || button.disabled) return
      const kind = button.dataset.cueHomePicker
      const selected = { worktree: worktreeKey(view.target), agent: view.agent, model: view.model?.id, effort: view.effort }[kind]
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
      })() : kind === 'agent'
        ? view.agents.map((agent) => ({ value: agent, label: agentName(agent) }))
        : kind === 'model' ? view.models.map((model) =>
          ({ value: model.id, label: model.label ?? model.id, sub: model.description, model }))
          : effortChoices(view.model)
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
        else if (kind === 'worktree') { item.firstElementChild.innerHTML = entry.icon ?? folder; item.firstElementChild.hidden = false }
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
    const openHome = (target, trigger, options) => {
      const pane = homePane()
      if (!pane) { error(); return }
      const root = document.createElement('div')
      root.className = 'cue-home'
      root.setAttribute('data-cue-home', '')
      root.setAttribute('role', 'dialog')
      root.setAttribute('aria-label', newChatLabel())
      const pill = (kind, logo) => `<button type="button" class="cue-home-pill" data-cue-home-picker="${kind}" aria-haspopup="menu" aria-expanded="false">${logo === undefined ? '' : `<span class="cue-home-pill-icon" aria-hidden="true">${logo}</span>`}<span class="cue-home-pill-label"></span><span class="cue-home-pill-caret" aria-hidden="true"></span></button>`
      root.innerHTML = `<div class="cue-home-panel"><div class="cue-home-inner">
        <div class="cue-home-head"><span class="cue-home-head-icon" aria-hidden="true" hidden></span><h1 class="cue-home-title">${t('何に取り組みましょうか？', 'What would you like to work on?')}</h1></div>
        <div class="cue-home-card"><textarea class="cue-home-input" rows="2" placeholder="${t('メッセージを入力…', 'Type a message…')}" aria-label="${t('メッセージ', 'Message')}"></textarea>
          <div class="cue-home-bar"><div class="cue-home-bar-left">${pill('worktree', folder)}</div>
            <div class="cue-home-bar-right">${pill('agent', '')}${pill('model')}${pill('effort')}<button type="button" class="cue-home-send" data-empty="true" aria-label="${t('新しいチャットを開く', 'Open new chat')}">${arrow}</button></div>
          </div>
        </div>
      </div></div>`
      // 会話の入力欄と同じ文字の大きさにする（Orca の文字サイズの設定は会話の画面だけが持つ）
      const appearance = document.querySelector('.native-chat-appearance')
      if (appearance) for (const name of ['--chat-font-size', '--chat-line-height']) {
        const value = getComputedStyle(appearance).getPropertyValue(name).trim()
        if (value) root.style.setProperty(name, value)
      }
      const input = root.querySelector('.cue-home-input')
      const send = root.querySelector('.cue-home-send')
      const pills = Object.fromEntries([...root.querySelectorAll('[data-cue-home-picker]')].map((button) =>
        [button.dataset.cueHomePicker, button]))
      const anchor = trigger?.closest('.cue-nc-row, [data-repo-header-id], ' + surfaceSelector)
      const controller = resources.controller()
      const view = home = {
        root, trigger, anchor, controller, input, send, pills, target, agents: options.agents,
        agent: options.initial, endpoint: options.endpoint, navigation: navigation(), opening: true, modelGeneration: 0, models: [],
      }
      view.tab = createHomeTab(view)
      const savedDraft = readDraft()
      if (savedDraft) input.value = savedDraft
      const listeners = { signal: controller.signal }
      resources.listen(input, 'input', () => {
        writeDraft(view.input.value)
        syncHome(view)
      }, listeners)
      resources.listen(send, 'click', () => { void submitHome(view) }, listeners)
      for (const button of Object.values(pills)) resources.listen(button, 'click', () => openMenu(view, button), listeners)
      anchor?.classList.add('cue-nc-open')
      trigger?.setAttribute('aria-expanded', 'true')
      try {
        pane.append(root)
        attachHomeTab(view)
        observer?.refresh()
        input.focus({ preventScroll: true })
        if (savedDraft) input.setSelectionRange?.(savedDraft.length, savedDraft.length)
      } finally {
        view.navigation = navigation()
        view.opening = false
      }
      void loadModels(view, options.preferredModel ?? null, options.preferredEffort)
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
            syncAddedProject()
            if (home?.busy && home.pendingLaunch && surfaceReady(current, home.pendingLaunch)) {
              clearSubmittedDraft(home)
              closeHome(false, true)
            }
            if (home && !home.opening && !home.busy && !home.awaitingProject &&
                navigation(current).some((value, index) => value !== home.navigation[index])) closeHome()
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
      const toggle = home?.trigger === button
      closeHome(toggle)
      if (toggle) return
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
        const options = await prepareChoices(target, signal)
        if (signal.aborted) return
        sync()
        const verified = worktree(target, state())
        if (!verified) return
        if (!options.agents.length) error(t('利用できるエージェントがありません', 'No available agents'))
        else if (quickLaunch()) void launch(verified, options.immediate)
        else {
          const sameHeader = button.isConnected && (!clickedRepoId ||
            button.closest('[data-repo-header-id]')?.getAttribute('data-repo-header-id') === clickedRepoId)
          const fallbackTrigger = [...(flatPairs?.byRepo ?? [])].find(([, entry]) =>
            entry.repoId === verified.repoId && entry.wid === verified.wid &&
            entry.host === (verified.host || 'local'))?.[0]?.querySelector('.cue-wt-newchat')
          openHome(verified, sameHeader ? button : fallbackTrigger ?? topRow?.firstElementChild, options)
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
      if (search) {
        for (const extra of shell.querySelectorAll('.cue-nc-row')) {
          if (extra !== topRow) extra.remove()
        }
        topRow ??= createTop()
        // Vault Search keeps its hidden native button adjacent to the replacement input.
        if (search.nextElementSibling !== topRow) search.after(topRow)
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
        syncAddedProject()
        if (!home.root.isConnected || !isUsablePane(home.root.parentElement)) {
          const pane = homePane()
          if (pane) pane.append(home.root)
          else if (!home.awaitingProject && !home.projectModalOpen) closeHome()
        }
        if (home?.root.isConnected && !home.busy) {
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
      if (event.target.closest?.('.cue-home-tab, .cue-gt-close')) return
      if (event.target.closest?.(navigationSelector)) {
        cancelActivation()
        closeHome()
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
    const keydown = (event) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape' && (home || pendingActivation)) {
        const modal = state()?.activeModal
        if (modal && modal !== 'none') return
        event.preventDefault()
        event.stopPropagation()
        cancelActivation()
        if (menu) closeMenu(true)
        else closeHome(true)
        return
      }
      if (!home) return
      if (event.key === 'Enter' && home.root.contains(event.target) &&
          ((event.ctrlKey || event.metaKey) || (event.target === home.input && !event.shiftKey && home.input.value.trim()))) {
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
        const rawGlobalStrip = home ? document.querySelector(globalTabStripSelector) : false
        const globalStrip = (rawGlobalStrip && !group?.contains?.(rawGlobalStrip)) ? rawGlobalStrip : false
        const rawTitlebar = home ? document.querySelector('.titlebar') : false
        const titlebar = rawTitlebar ? (!group?.contains?.(rawTitlebar) ? rawTitlebar : false) : rawTitlebar
        return [
          document.querySelector(shellSelector),
          group,
          strip,
          globalStrip,
          titlebar,
        ]
      }, `${shellSelector}, ${paneHostSelector}, ${tabStripSelector}, ${globalTabStripSelector}, .cue-gt-bar, .titlebar, ${titlebarTabsSelector}`, { childList: true, subtree: true, attributes: true,
        attributeFilter: ['aria-current', 'data-worktree-id', 'data-agent-icon', 'data-sidebar-content-shell', 'data-index', 'data-repo-header-id', 'data-worktree-virtual-row-key'],
      }, (records) => {
        const relevant = records.filter(({ target }) => !isLiveOutput(target))
        if (affectsSelector(relevant, shellSelector) ||
            ((quickMode || home) && affectsSelector(relevant, '[data-agent-icon]')) ||
            (home && (!home.root.isConnected || !home.tab.isConnected || affectsSelector(relevant, paneHostSelector, false) ||
              affectsSelector(relevant, tabStripSelector) || affectsSelector(relevant, globalTabStripSelector) ||
              affectsSelector(relevant, '.cue-gt-bar') || affectsSelector(relevant, '.titlebar') ||
              affectsSelector(relevant, titlebarTabsSelector)))) schedule()
      }, schedule)
      void ensureAdapter(signal)
      sync()
    }
    const unsubscribePref = onPrefChange(applyPref)
    features.newChat = { diagnostics, stop: () => {
      stopped = true
      unsubscribePref()
      teardown()
    } }
    const prefsReady = features.prefs?.ready
    if (prefsReady) void Promise.resolve(prefsReady).then(applyPref, applyPref)
    else applyPref()
  })
}
