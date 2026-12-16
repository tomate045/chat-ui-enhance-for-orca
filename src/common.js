  const sidebarSearchSelector = '[data-contextual-tour-target="sidebar-navigation"] button:has(> .lucide-search)'
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const waitFor = async (check, timeoutMs, intervalMs = 80) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const value = check()
      if (value) return value
      await sleep(intervalMs)
    }
    return null
  }
  // Release input immediately. Only transient surfaces remain for the short visual exit.
  const exitAnimation = el => window.UIRuntime.ui.exitAnimation(el, '--cue-dur-quick')
  const dismiss = (el, after) => window.UIRuntime.ui.dismiss(el, after, '--cue-dur-quick')
  const chunkCache = new Map()
  const importPreloadedChunk = (url) => {
    if (chunkCache.has(url)) return chunkCache.get(url)
    const pending = import(url).then((mod) => mod || null, () => {
      chunkCache.delete(url)
      return null
    })
    chunkCache.set(url, pending)
    return pending
  }
  const preloadedUrls = () =>
    [...new Set([...document.querySelectorAll('link[rel="modulepreload"]')].map((link) => link.href))]
  const importPreloadedBy = async (urls, pattern, matchPathname = false) => {
    const matched = urls.filter((url) => {
      try { return pattern.test(matchPathname ? new URL(url).pathname : url) } catch { return false }
    })
    return (await Promise.all(matched.map(importPreloadedChunk))).filter(Boolean)
  }
  const importPreloadedOr = async (urls, primary, fallback, matchPathname = false) => {
    const mods = await importPreloadedBy(urls, primary, matchPathname)
    return mods.length ? mods : importPreloadedBy(urls, fallback, matchPathname)
  }

  const workspaceStore = () => {
    const store = window.UIRuntime.orca.getStore()
    const state = store?.getState?.()
    return state && 'unifiedTabsByWorktree' in state && 'activeWorktreeId' in state ? store : null
  }

  const notify = (options) => window.__cue?.toast?.(options)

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
    const content = new MutationObserver((records) => {
      if (!stopped) onRecords(records)
    })
    const attachment = new MutationObserver((records) => {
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
  const uiLang = () => window.UIRuntime.i18n.isJa(window.__cueHist?.orca?.store?.getState?.()?.settings?.uiLanguage) ? 'ja' : 'en'
  const t = (ja, en) => (uiLang() === 'ja' ? ja : en)

  const isProjectWorktreeBlocked = (repoId) => Boolean(repoId &&
    (window.__cuePrefs?.isProjectWorktreeBlocked?.(repoId) ?? pref('enableNoWorktreeMode')))

  // Pure parsers matching Orca's execution-host / workspace-id formats (avoids importing internal chunks).
  const parseExecutionHost = (value) => {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    if (!trimmed) return null
    if (trimmed === 'local') return { kind: 'local', id: 'local' }
    const isSsh = trimmed.startsWith('ssh:')
    if (!isSsh && !trimmed.startsWith('runtime:')) return null
    const raw = trimmed.slice(isSsh ? 4 : 8)
    if (!raw || raw.includes('|')) return null
    try {
      const decoded = decodeURIComponent(raw)
      if (!decoded) return null
      return isSsh
        ? { kind: 'ssh', id: `ssh:${raw}`, targetId: decoded }
        : { kind: 'runtime', id: `runtime:${raw}`, environmentId: decoded }
    } catch { return null }
  }
  const parseRowHost = (identity) => {
    if (typeof identity !== 'string') return undefined
    const sep = identity.indexOf('|')
    if (sep <= 0) return undefined
    return parseExecutionHost(identity.slice(0, sep))?.id
  }
  const resolveRuntimeTarget = (hostId) => {
    const host = parseExecutionHost(hostId)
    if (!host || host.id === 'runtime:unresolved-owner') return null
    return host.kind === 'runtime'
      ? { kind: 'environment', environmentId: host.environmentId }
      : { kind: 'local' }
  }
  const workspaceKindOf = (wid) =>
    wid === 'global-floating-terminal' ? 'floating'
      : (typeof wid === 'string' && wid.startsWith('folder:') && wid.length > 7) ? 'folder'
      : 'git-worktree'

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
