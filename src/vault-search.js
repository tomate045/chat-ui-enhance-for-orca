export default function mountSearch({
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
