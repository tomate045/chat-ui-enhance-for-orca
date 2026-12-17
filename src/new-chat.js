  // 9. 左上とワークツリー行から、Orca の新規エージェントタブを開く。
  const NEW_CHAT_REV = 22
  if (window.__cueNewChat?.rev !== NEW_CHAT_REV) { whenReady(() => {
    window.__cueNewChat?.stop?.()

    const shellSelector = '[data-sidebar-content-shell]'
    const worktreeSelector = '[data-sidebar-projects-list] [data-worktree-id][role="option"]'
    const surfaceSelector = '[data-worktree-card-surface]'
    const timeSelector = '[data-worktree-card-hover-trigger] [data-worktree-card-slot="time"]'
    const paneHostSelector = '[data-retained-pane-host], [data-workspace-shell-content]'
    const homeGroupSelector = '[data-workspace-shell-content]'
    const tabStripSelector = '[data-tab-group-strip-id] .terminal-tab-strip'
    const titlebarTabsSelector = '.titlebar #titlebar-tabs'
    const navigationSelector = '.compact-agent-row, .terminal-tab-strip [data-tab-id]'
    const byWorktreeKey = 'cue:last-agent-by-wt'
    const lastAgentKey = 'cue:last-agent'
    const draftKey = 'cue:new-chat-draft'
    const newChatLabel = () => t('新しいチャット', 'New chat')
    const pen = '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M16.376 3.622a1 1 0 0 1 4.002 4.002L12.368 15.634a2 2 0 0 1-.843.497l-2.51.742a.5.5 0 0 1-.621-.621l.742-2.51a2 2 0 0 1 .497-.843z"/>'
    const icon = (size, paths) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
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
    const quickLaunch = () => window.__cuePrefs?.get?.('enableNewChatQuickLaunch') === true

    const pickUnique = (values, matches) => {
      const hits = new Set(values.filter((value) => {
        try { return matches(value) } catch { return false }
      }))
      return hits.size === 1 ? hits.values().next().value : null
    }
    const fnSource = (value) => Function.prototype.toString.call(value)
    const fnWith = (values, ...patterns) => pickUnique(values, (value) =>
      typeof value === 'function' && patterns.every((pattern) => typeof pattern === 'function' ? pattern(value, fnSource(value)) : pattern.test(fnSource(value))))

    const loadOrca = async () => {
      const urls = preloadedUrls()
      const importBy = (pattern) => importPreloadedBy(urls, pattern, true)
      const exportsOf = (mods) => mods.flatMap((mod) => Object.values(mod))
      const importOr = (primary, fallback) => importPreloadedOr(urls, primary, fallback, true)
      const [storeMods, launchMods, repoMods, detectMods, prefMods, availMods, providerMods, statusMods, catalogMods] = await Promise.all([
        importBy(/\/client-[\w$-]+\.js$/),
        importOr(/\/launch-agent-in-new-tab-[\w$-]+\.js$/, /\/worktree-activation-[\w$-]+\.js$/),
        importOr(/\/repo-removal-[\w$-]+\.js$/, /\/client-[\w$-]+\.js$/),
        importOr(/\/agent-detection-target-inventory-[\w$-]+\.js$/, /\/worktree-activation-[\w$-]+\.js$/),
        importOr(/\/use-host-agent-launch-preferences-[\w$-]+\.js$/, /\/worktree-activation-[\w$-]+\.js$/),
        importOr(/\/host-chat-program-acquisition-[\w$-]+\.js$/, /\/worktree-activation-[\w$-]+\.js$/),
        importOr(/\/chat-provider-agents-[\w$-]+\.js$/, /\/worktree-activation-[\w$-]+\.js$/),
        importBy(/\/runtime-status-owner-[\w$-]+\.js$/),
        importBy(/\/agent-catalog-[\w$-]+\.js$/),
      ])
      const storeExports = exportsOf(storeMods)
      const launchExports = exportsOf(launchMods)
      const repoExports = exportsOf(repoMods)
      const detectExports = exportsOf(detectMods)
      const prefExports = exportsOf(prefMods)
      const availabilityExports = exportsOf(availMods)
      const providerExports = exportsOf(providerMods)
      const statusExports = exportsOf(statusMods)
      const catalogExports = exportsOf(catalogMods)

      const store = workspaceStore() || pickUnique(storeExports, (value) =>
        typeof value?.subscribe === 'function' && typeof value?.getState === 'function' &&
        'activeWorktreeId' in value.getState() && 'unifiedTabsByWorktree' in value.getState())
      // launch-agent-in-new-tab-*.js in modulepreload exports launchAgentInNewTabWithOutcome under a minified name.
      const launch = fnWith(launchExports, (v) => v.length === 1, /\.agent\b/, /\btry\s*\{/, /\bcatch\b/)
      const rpc = fnWith(repoExports, (v) => v.length === 3, /agentSession\.rewind/, /timeoutMs/)
      const focus = fnWith(storeExports, /\.cancel\(\)/, /\.reclaim\(/, /pointerdown/, /\brequest\s*:/)
      const terminalFocus = fnWith(storeExports, /requestAnimationFrame\(/, /data-terminal-chat-view/, /\.xterm-helper-textarea/, /shouldFocus/)
      const detectedIdsFallback = fnWith(detectExports, (v) => v.length === 2, /return\s+[\w$]+\?[\w$]+\([\w$]+,[\w$]+\):null/)
      const detectedInventory = fnWith(detectExports, (v) => v.length === 2, /\bids\s*:\s*null/, /[`'"]unresolved[`'"]/)
        || (detectedIdsFallback ? (context, wid) => ({ ids: detectedIdsFallback(context, wid) ?? null }) : null)
      const detect = fnWith(detectExports, (v) => v.length === 2, /Promise\.resolve\(\[\]\)/, (v, s) => !/listSessions/.test(s))
      // The host selector also returns {kind, worktreeId}. Preferences delegates with that object.
      const preferences = fnWith(prefExports, (v) => v.length === 2, /\breturn\s+[\w$]+\(\s*[\w$]+\s*,\s*\{\s*kind\s*:/, /\bworktreeId\b/, (v, s) => !/JSON\.stringify/.test(s))
      const available = fnWith(availabilityExports, /\bexecutionHostId\b/, /\.filter\(/, /\bnew Set\b/)
      const programStatus = fnWith(availabilityExports, /\bprogram\s*:/, /\bchatEligibility\s*:/, /\bcatalogReady\s*:/)
      const availabilityTarget = fnWith(availabilityExports, /\bowner\s*:/, /\.worktreeId\b/, /[`'"]ssh:[`'"]/)
      const watchAvailability = fnWith(availabilityExports, /\.executionHostId\b/, /\.runtimeId\b/,
        /\.pairingRevision\b/, /\.holders\b/, /queueMicrotask\(/)
      const availabilityModel = fnWith(availabilityExports, /\.get\(/, /\?\.model\b/)
      const availListeners = [...new Set(availabilityExports)].filter((v) => typeof v === 'function' && v.length === 1 && /\.add\(/.test(fnSource(v)) && /\.delete\(/.test(fnSource(v)))
      const onAvailabilityChange = fnWith(availabilityExports, (v) => v.length === 1, /\.add\(/, /\.delete\(/)
        || (availListeners.length ? (cb) => { const unsubs = availListeners.map((fn) => fn(cb)); return () => { for (const u of unsubs) if (typeof u === 'function') u() } } : null)
      const nativeAvailability = programStatus && availabilityTarget && watchAvailability && onAvailabilityChange
        ? { programStatus, availabilityTarget, watchAvailability, availabilityModel, onAvailabilityChange }
        : null
      const hostAgents = fnWith(providerExports, (v) => v.length === 2, /\bnew Set\b/, /\.map\(/, /\.agent\b/, (v, s) => !/managedRuntime/.test(s))
      const hostStatuses = fnWith(statusExports, (v) => v.length === 0, /\.readStatuses\(\)/)
      const agentLabel = fnWith(catalogExports, (v) => v.length === 1, /\.find\(/, /\?\.label\b/)
      const resolved = {
        store, launch, rpc, focus, terminalFocus, detectedInventory, detect, preferences, available,
        nativeAvailability, hostAgents, hostStatuses, agentLabel,
      }
      const requiredKeys = Object.keys(resolved)
      diagnostics.missing = requiredKeys.filter((k) => !resolved[k])
      diagnostics.ready = diagnostics.missing.length === 0
      if (urls.length > 0 && diagnostics.missing.length > 0) {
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
    const iconMarkup = new WeakMap()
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
      if (!target || !current || !orca.detectedInventory || !orca.preferences) return empty
      const context = workspaceState(current, target)
      const detected = orca.detectedInventory(context, target.wid)?.ids ?? null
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
        timer = setTimeout(resolve, 1200)
        await promise
      } finally {
        clearTimeout(timer)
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
    const fallbackAgentIcons = {
      claude: "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" aria-hidden=\"true\"><path fill=\"#D97757\" d=\"M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z\"/></svg>",
      codex: "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"currentColor\" fill-rule=\"evenodd\" aria-hidden=\"true\"><path d=\"M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z\"/></svg>",
      opencode: "<svg viewBox=\"0 0 512 512\" width=\"14\" height=\"14\" fill=\"none\" aria-hidden=\"true\"><path d=\"M320 224V352H192V224H320Z\" fill=\"currentColor\" fill-opacity=\"0.28\"/><path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M384 416H128V96H384V416ZM320 160H192V352H320V160Z\" fill=\"currentColor\"/></svg>",
      opencode2: "<svg viewBox=\"0 0 512 512\" width=\"14\" height=\"14\" fill=\"none\" aria-hidden=\"true\"><path d=\"M320 224V352H192V224H320Z\" fill=\"currentColor\" fill-opacity=\"0.28\"/><path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M384 416H128V96H384V416ZM320 160H192V352H320V160Z\" fill=\"currentColor\"/></svg>",
      pi: "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 7h14M9 7v11M15 7v8a3 3 0 0 0 3 3\"/></svg>",
      antigravity: "<img src=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAABYlBMVEVHcEw5iPw2i/IziPztaDo3ifeJwGA6iPhkhug3ifjtVEg6ivgujO00h/8wivRztHQ0iftrgdLrhy41ifA0iPs+mMJNrp7rWEgwifjgryrcVmJ4wXDiUlmPeMCGxWK3w0FhprPZVmJato0pktxVjflCqKqjbqeLxWKQeL/opSZBp6z1Uj3Xuy01ifwwiPg1h/87if8wh/wvivRCiv4vi+8zktxNjPsvjek1ltEwj+Q5nMTwV0BDpK9Rg+hZifJ5e8tMq6C7ZHk+h/k2h/nOW2lXsJBAn7mGdrx1vG9dgd1Jh/SebZ3lU07meDlitoKuZo1kfszdWlOgvlBWk69wgttBhe/Ia14/iOTaZ01Cj87gpSxzfbOHdqeVcaxMh9O7uz90loxwiKFah77GelWfrVdToKGSe4uud2+kcIXlky6Sm22+qENyp37Mh0iHq2pfpo6tmVeuh2LSszGJhonJlkKWi3VeO12PAAAALXRSTlMARBro/o/8f/1lxVMt8q79vAf6/cv6i23YVBo4QcePmg6TzuC5S3QaM6re4bufpM1dAAADxklEQVRYhZ2X+T9iURTAXz2VVIQYxowxY4wxM7wShWwVSrIvlchStopR+P/n3O0t3tqcH933/d5zzj339sFxBjE40dOz3dbxwegbI/z09AEE221tsf9STJyC4IEIYh2t83+aTVEAht+t8l+aRPC4TVJoNYfBi4tms3b6+voIhjw2fG1JcAFRq9WwoJxv2wdB7GMrBcgE5e18Pr8fy7ZSxPgBRKVSe35+fmyUy2VsiMU+WU8A85UKCBpIcAKCbDZrOYURkkDlqfpcbSDDyUl+HxmspjB84HQ6nyCq1epbo3F3d0INVlNwyniIO2RYW0OGbkv8kNOZTnd1ddXr9cvLt5e3WzDEicHanRjGfB3zl5cvL7e39/fxeBwMFmvA/E79LwQIrmSGtX0rwzSUTqd3dtYBv7k5PLyCOEOGXWywUEP3MObXAUcCMBSvzs62qMFKDV0if4ji+rpYLIJhaxcbzPlxzK+uLi5ubBz2AS8z7MbXzGepX+L7+gqFAjLsIcM5TsL8Un9T8oVSqbS3t7dSTFGDqYDxCwtzc8DnmCGVOscGs4MckvjC3OzsbC6XWyqVNsFAFLs/zFog7Y/w+RwyLG1Khs9mLZDx8/PRaDSHFZugoAZjvlvOR6Mzvb29x8fHS0s4CWRInf80FIwp+RlqOMaGoxWkMG5Cv5Kfnp5KJpMJ0QCKlHETfsl5wKeQIJkARYYYQGHEj0j8DOGxAAyZDBja25HAqAlj8v0RHgqFiAAZlrHhyGXUAjUPIYiG5XZQGDWhT1F/iPKCMCk3tOs/rXbF/qGQz+9wu12dvDAZDCbCCSRACpuuwE3nj/C8h/3dFhCCwWA4HIlEkMGhK+iU56/4zI0F4Qwx6AogAbw/4t3KJRsxkBzsOrxXxqvOSm5wa9EQDjpAwHeqV11YgAyR7zqCUfEAfFrLAZZCJKJ9kHapgZoHZReLiHi01jmX2AC/doYu0aBdwyi7QSG9LvvENmiterUnQB50GsLaNTjEG6A/6zwzaBXJTlA9AlLYBGYYUa15WAJJfZ7jBphBvcsAK0BvzHB4BWRACtUKK4A34jnOzwzv9/GzBPQvOw67QA3vNvIyPmDMw2ERQTCsPMkA8NPoDdObISl8NAdFCh46gkZHyMImCEQh/7aX8gPmPLxbzCBl20l+RKwUwIpACrFfbsZr31JVeAVqoJfGy34E9F/bd+GhBgEPg53xGs+YXriYAU0NT/PXeUW0w8EM3Zyr9f3lOTg4fqq1+lm4icDHEd7kBmiFF58mz9n40IDL2r8yqiQCvN/+D+aPcPZ+RgT3AAAAAElFTkSuQmCC\" width=\"14\" height=\"14\" alt=\"\" aria-hidden=\"true\">",
    }
    const ownIconSelector = '[data-cue-home], .cue-home-pop, [data-cue-home-tab], [data-cue-new-chat-top]'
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
        keys.map((key) => fallbackAgentIcons[key]).find((value) => typeof value === 'string') || ''
      if (existing !== markup) {
        iconMarkup.set(container, markup)
        container.innerHTML = markup
      }
      if (hideWhenMissing && container.hidden !== !markup) container.hidden = !markup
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
    const closeHome = (restoreFocus = false) => {
      if (!home) return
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
      if (!window.__cueHist?.expandWorktree?.(target.wid, row)) {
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
        if (outcome.surface.kind === 'local-terminal' || surfaceReady(state(), before)) onSurfaceReady?.()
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
            new Promise((resolve) => { timer = setTimeout(resolve, 1500) }),
          ])
        } catch (cause) {
          console.warn('[cue:new-chat] agent detection', cause)
        } finally {
          clearTimeout(timer)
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
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>`
      const close = tab.querySelector('.cue-home-tab-close')
      const listeners = { signal: view.controller.signal }
      for (const type of ['pointerdown', 'mousedown']) close.addEventListener(type, (event) => event.stopPropagation(), listeners)
      close.addEventListener('click', (event) => {
        event.stopPropagation()
        if (event.button === 0) closeHome(true)
      }, listeners)
      tab.addEventListener('auxclick', (event) => {
        if (event.button !== 1) return
        event.preventDefault()
        event.stopPropagation()
        closeHome(true)
      }, listeners)
      tab.addEventListener('click', (event) => {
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
      if (!tabIcon.firstElementChild) tabIcon.innerHTML = icon(14, pen)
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
      syncHome(view)
      const success = await launch(view.target, view.agent, {
        prompt: draft.trim(), model: view.model?.id, effort: view.effort,
        onSurfaceReady: () => {
          if (home === view) {
            clearSubmittedDraft(view)
            closeHome()
          }
        },
        onSurfacePending: (before) => { if (home === view) view.pendingLaunch = before },
      })
      if (success) {
        clearSubmittedDraft(view)
        if (home === view) closeHome()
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
      element.className = 'cue-ctx cue-home-pop'
      element.setAttribute('role', 'menu')
      const items = entries.map((entry, index) => {
        if (entry.action && workspaceCount && index === workspaceCount) {
          const separator = document.createElement('div')
          separator.className = 'cue-ctx-sep cue-home-pop-sep'
          separator.setAttribute('role', 'separator')
          element.append(separator)
        }
        const item = document.createElement('button')
        item.type = 'button'
        item.className = 'cue-ctx-item cue-home-pop-item'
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
      element.style.top = Math.max(4, Math.min(rect.bottom + 4, innerHeight - element.offsetHeight - 4)) + 'px'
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
      const input = root.querySelector('.cue-home-input')
      const send = root.querySelector('.cue-home-send')
      const pills = Object.fromEntries([...root.querySelectorAll('[data-cue-home-picker]')].map((button) =>
        [button.dataset.cueHomePicker, button]))
      const anchor = trigger?.closest('.cue-nc-row, [data-repo-header-id], ' + surfaceSelector)
      const controller = new AbortController()
      const view = home = {
        root, trigger, anchor, controller, input, send, pills, target, agents: options.agents,
        agent: options.initial, endpoint: options.endpoint, navigation: navigation(), opening: true, modelGeneration: 0, models: [],
      }
      view.tab = createHomeTab(view)
      const savedDraft = readDraft()
      if (savedDraft) input.value = savedDraft
      const listeners = { signal: controller.signal }
      input.addEventListener('input', () => {
        writeDraft(view.input.value)
        syncHome(view)
      }, listeners)
      send.addEventListener('click', () => { void submitHome(view) }, listeners)
      for (const button of Object.values(pills)) button.addEventListener('click', () => openMenu(view, button), listeners)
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
              closeHome()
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
        if (!orca?.launch || !orca.focus || !orca.detectedInventory || !orca.preferences) {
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
        if (add) button.addEventListener(type, onButton)
        else button.removeEventListener(type, onButton)
      }
    }
    const createTop = () => {
      const row = document.createElement('div')
      row.className = 'cue-nc-row'
      row.setAttribute('data-cue-new-chat-top', '')
      const topLabel = newChatLabel()
      row.innerHTML = `<button type="button" class="cue-nc-main" aria-label="${topLabel}"><span class="cue-nc-icon" aria-hidden="true">${icon(16, pen)}</span><span class="cue-nc-label">${topLabel}</span><span class="cue-nc-dest"><span class="cue-nc-dest-agent" aria-hidden="true" hidden></span><span class="cue-nc-dest-wt"></span></span></button>`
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
          button.innerHTML = icon(14, pen)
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
      if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(run)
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
    const teardown = () => {
      cancelActivation()
      closeHome(true)
      pendingFocus?.cancel()
      pendingFocus = null
      lifetime?.abort()
      lifetime = null
      if (frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
      frame = null
      observer?.disconnect()
      observer = null
      unsubscribeStore?.()
      unsubscribeStore = null
      if (topRow) {
        for (const button of topRow.querySelectorAll('button')) bindButton(button, false)
        topRow.remove()
        topRow = null
      }
      for (const [slot, button] of pens) removePen(slot, button)
      flatPairs = syncFlatRepoClasses(document, null, () => false)
      queued = false
    }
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
      lifetime = new AbortController()
      const { signal } = lifetime
      document.addEventListener('pointerdown', outside, { capture: true, signal })
      document.addEventListener('click', outside, { capture: true, signal })
      document.addEventListener('contextmenu', contextmenu, { capture: true, signal })
      window.addEventListener('blur', blur, { signal })
      window.addEventListener('keydown', keydown, { capture: true, signal })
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
        const relevant = records.filter(({ target }) => !isLiveOutput(target))
        if (affectsSelector(relevant, shellSelector) ||
            ((quickMode || home) && affectsSelector(relevant, '[data-agent-icon]')) ||
            (home && (!home.root.isConnected || !home.tab.isConnected || affectsSelector(relevant, paneHostSelector, false) ||
              affectsSelector(relevant, tabStripSelector) || affectsSelector(relevant, '.titlebar') ||
              affectsSelector(relevant, titlebarTabsSelector)))) schedule()
      }, schedule)
      void ensureAdapter(signal)
      sync()
    }
    const unsubscribePref = onPrefChange(applyPref)
    window.__cueNewChat = { rev: NEW_CHAT_REV, diagnostics, stop: () => {
      stopped = true
      unsubscribePref()
      teardown()
    } }
    const prefsReady = window.__cuePrefs?.ready
    if (prefsReady) void Promise.resolve(prefsReady).then(applyPref, applyPref)
    else applyPref()
  }) }
