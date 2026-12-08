  // 8. 独立プラグイン（Chat Prompt Suggest）との薄い連携口:
  //    - プラグインが有効なときだけ動作（未導入・無効時は完全休止）
  //    - 表示中チャットの返答完了（data-native-chat-working: true -> false）を検知し、直近 2〜3 往復から 1 文候補を取得
  //    - 空の入力欄にゴーストテキスト＋[Tab] バッジを重ね、Tab（設定により → も）で確定
  //    - 設定の適用範囲に応じて Orca 標準の nativeChatPromptSuggestions を自動連動して二重消費を防ぐ
  //    - 設定画面の「指定モデル」「エージェント別設定」を動的 UI に置き換える
  const SUGGEST_REV = 4
  if (window.__cueSuggest?.rev !== SUGGEST_REV) { whenReady(() => {
    window.__cueSuggest?.stop?.()

    const PLUGIN_ID = 'chat-prompt-suggest'
    const AUTO_NATIVE_KEY = 'cue:suggest-auto-disabled-native'
    const ROOT_SEL = '[data-native-chat-root]'
    const COMPOSER_SEL = '[data-native-chat-composer-scope]'
    const EDITOR_SEL = '[data-native-chat-prompt-editor]'
    const MSG_SEL = '[data-native-chat-message-id]'
    const NATIVE_AGENTS = new Set(['codex', 'claude'])
    const KNOWN_AGENTS = [
      { id: 'codex', label: 'Codex' },
      { id: 'claude', label: 'Claude' },
      { id: 'antigravity', label: 'Antigravity' },
      { id: 'opencode', label: 'OpenCode' },
      { id: 'gemini', label: 'Gemini' },
      { id: 'cursor', label: 'Cursor' },
      { id: 'copilot', label: 'Copilot' },
    ]
    const AGENT_LABELS = new Map(KNOWN_AGENTS.map((a) => [a.id, a.label]))

    const DEFAULTS = {
      enabled: true,
      scopeMode: 'fallback',
      provider: 'codex',
      model: '',
      effort: 'low',
      acceptKeys: 'tab-and-right',
      syncNativeSetting: true,
      agentModes: {},
    }

    const normalizeAgent = (agent) => {
      const s = typeof agent === 'string' ? agent.trim().toLowerCase() : ''
      return s === 'opencode2' ? 'opencode' : s
    }
    const parseAgentModes = (raw) => {
      if (!raw) return {}
      let obj = raw
      if (typeof raw === 'string') {
        try { obj = JSON.parse(raw) } catch { return {} }
      }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {}
      const out = {}
      for (const [k, v] of Object.entries(obj)) {
        const id = normalizeAgent(k)
        if (id && (v === 'native' || v === 'plugin' || v === 'off')) out[id] = v
      }
      return out
    }
    const normalizeSettings = (raw) => {
      const s = raw && typeof raw === 'object' ? raw : {}
      return {
        enabled: s.enabled !== false,
        scopeMode: ['fallback', 'all', 'per-agent'].includes(s.scopeMode) ? s.scopeMode : DEFAULTS.scopeMode,
        provider: s.provider === 'codex' ? 'codex' : DEFAULTS.provider,
        model: typeof s.model === 'string' ? s.model.trim() : '',
        effort: ['low', 'medium'].includes(s.effort) ? s.effort : DEFAULTS.effort,
        acceptKeys: ['tab-and-right', 'tab-only'].includes(s.acceptKeys) ? s.acceptKeys : DEFAULTS.acceptKeys,
        syncNativeSetting: s.syncNativeSetting !== false,
        agentModes: parseAgentModes(s.agentModes),
      }
    }
    const resolvePolicy = (agent, cfg) => {
      const id = normalizeAgent(agent)
      if (!cfg.enabled) return NATIVE_AGENTS.has(id) ? 'native' : 'off'
      if (cfg.scopeMode === 'all') return 'plugin'
      if (cfg.scopeMode === 'per-agent' && cfg.agentModes[id]) return cfg.agentModes[id]
      return NATIVE_AGENTS.has(id) ? 'native' : 'plugin'
    }
    const computeNeedsNative = (cfg) => {
      if (!cfg.enabled) return true
      if (cfg.scopeMode === 'all') return false
      if (cfg.scopeMode === 'fallback') return true
      return resolvePolicy('codex', cfg) === 'native' || resolvePolicy('claude', cfg) === 'native'
    }
    const hasMixedNative = (cfg) => {
      if (!cfg.enabled || cfg.scopeMode !== 'per-agent') return false
      return (resolvePolicy('codex', cfg) === 'native') !== (resolvePolicy('claude', cfg) === 'native')
    }

    let stopped = false
    let pluginKey = null
    let pluginActive = false
    let settings = normalizeSettings(DEFAULTS)
    let syncingPlugin = null
    let modelsCache = null // { defaultModel, models, fetchedAt }
    let modelsPromise = null

    const getStore = () => window.__cueHist?.orca?.store || window.__cueTestOrca?.store || null
    const readOrcaNativeSuggest = () => {
      const st = getStore()?.getState?.()?.settings
      if (st && typeof st === 'object') return st.nativeChatPromptSuggestions !== false
      try {
        const synced = window.api?.settings?.getSync?.()
        if (synced && typeof synced === 'object') return synced.nativeChatPromptSuggestions !== false
      } catch {}
      return null
    }
    const writeOrcaNativeSuggest = async (enabled) => {
      const update = getStore()?.getState?.()?.updateSettings
      if (typeof update === 'function') {
        try { await update({ nativeChatPromptSuggestions: enabled }); return true } catch {}
      }
      if (typeof window.api?.settings?.set === 'function') {
        try { await window.api.settings.set({ nativeChatPromptSuggestions: enabled }); return true } catch {}
      }
      return false
    }

    const syncNativePromptSuggestions = async () => {
      if (stopped) return
      const shouldManage = pluginActive && settings.syncNativeSetting
      const wasAutoDisabled = (() => {
        try { return localStorage.getItem(AUTO_NATIVE_KEY) === '1' } catch { return false }
      })()

      if (!shouldManage) {
        if (wasAutoDisabled) {
          if (await writeOrcaNativeSuggest(true)) {
            try { localStorage.removeItem(AUTO_NATIVE_KEY) } catch {}
          }
        }
        return
      }

      const needsNative = computeNeedsNative(settings)
      const current = readOrcaNativeSuggest()
      if (!needsNative) {
        if (current !== false) {
          if (await writeOrcaNativeSuggest(false)) {
            try { localStorage.setItem(AUTO_NATIVE_KEY, '1') } catch {}
          }
        }
      } else if (wasAutoDisabled) {
        if (current !== true) {
          if (await writeOrcaNativeSuggest(true)) {
            try { localStorage.removeItem(AUTO_NATIVE_KEY) } catch {}
          }
        } else {
          try { localStorage.removeItem(AUTO_NATIVE_KEY) } catch {}
        }
      }
    }

    const invokeWorker = async (args, timeoutMs = 25000) => {
      if (!pluginActive || !pluginKey) return null
      const invoke = window.api?.plugins?.invokeCommand
      if (typeof invoke !== 'function') return null
      return invoke({ pluginKey, commandId: 'restart', args, timeoutMs })
    }

    const fetchModels = async (refresh = false) => {
      if (!refresh && modelsCache && Date.now() - modelsCache.fetchedAt < 120000) return modelsCache
      if (modelsPromise && !refresh) return modelsPromise
      modelsPromise = (async () => {
        try {
          const res = await invokeWorker({ op: 'list-models', refresh }, 15000)
          if (res?.ok && Array.isArray(res.models)) {
            modelsCache = {
              defaultModel: typeof res.defaultModel === 'string' ? res.defaultModel : '',
              models: res.models,
              fetchedAt: Date.now(),
            }
            return modelsCache
          }
        } catch {}
        return modelsCache || { defaultModel: '', models: [], fetchedAt: 0 }
      })().finally(() => { modelsPromise = null })
      return modelsPromise
    }

    // ---- Ghost suggestion state & UI ----
    let active = null // { root, ed, host, overlay, text, sessionId, msgId }
    let inFlightEd = null
    let reqSeq = 0
    let pendingDebounce = null
    const prevWorkingByRoot = new WeakMap()
    const lastPredictedBySession = new Map()
    const latestRowByEl = new WeakMap()

    const plainText = (ed) => {
      if (!ed) return ''
      try {
        if (typeof ed.editor?.getText === 'function') return ed.editor.getText({ blockSeparator: '\n' })
      } catch {}
      return (ed.textContent || '').replace(/\u200B/g, '')
    }

    const setEditorText = (ed, text) => {
      if (!ed?.editor?.commands?.setContent) return false
      const content = text.split('\n').map((line) => line
        ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
        : { type: 'paragraph' })
      ed.editor.commands.setContent({ type: 'doc', content }, true)
      ed.editor.commands.focus?.('end')
      return true
    }

    const clearGhost = (cancelRemote = false) => {
      if (pendingDebounce) { clearTimeout(pendingDebounce); pendingDebounce = null }
      if (active) {
        active.overlay.remove()
        active.host.classList.remove('cue-has-suggest')
        active = null
      }
      if (cancelRemote) {
        inFlightEd = null
        reqSeq++
        if (pluginActive) invokeWorker({ op: 'cancel' }, 4000).catch(() => {})
      }
    }

    const isPotentiallyVisible = (root) => {
      if (!root?.isConnected) return false
      const hidden = root.closest('[inert], [hidden]')
      return !hidden || hidden === document.body || hidden === document.documentElement
    }
    const isVisiblePane = (root) => {
      if (!isPotentiallyVisible(root)) return false
      const rects = root.getClientRects?.()
      if (rects && rects.length === 0) return false
      try {
        const cs = getComputedStyle(root)
        if (cs.display === 'none' || cs.visibility === 'hidden') return false
      } catch {}
      return true
    }

    const getPaneContext = (root) => {
      const ed = root.querySelector(EDITOR_SEL)
      const scope = ed?.closest(COMPOSER_SEL) || root.querySelector(COMPOSER_SEL)
      const composerProps = fiberPropsOf(scope || ed, (p) => typeof p?.agent === 'string' || typeof p?.sessionId === 'string' || typeof p?.isWorking === 'boolean', 40)
      const rootProps = fiberPropsOf(root, (p) => p?.session?.messages || typeof p?.agent === 'string' || typeof p?.activeAgent === 'string', 40)
      const agent = normalizeAgent(composerProps?.agent || rootProps?.agent || rootProps?.activeAgent || '')
      const sessionId = composerProps?.sessionId || scope?.dataset?.nativeChatComposerScope || rootProps?.sessionId || ''
      const attrWorking = root.getAttribute('data-native-chat-working')
      const working = attrWorking === 'true' ? true : attrWorking === 'false' ? false : composerProps?.isWorking === true
      const disabled = ed?.getAttribute('contenteditable') === 'false' || composerProps?.disabled === true
      return { root, ed, scope, agent, sessionId, working, disabled, composerProps, rootProps }
    }

    const extractTextFromBlocks = (message) => {
      if (!message || typeof message !== 'object') return ''
      if (typeof message.text === 'string' && message.text.trim()) return message.text.trim()
      if (!Array.isArray(message.blocks)) return ''
      const parts = []
      for (const b of message.blocks) {
        if (b && b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          parts.push(b.text.trim())
        }
      }
      return parts.join('\n').trim()
    }

    const extractRecentMessages = (root, rootProps) => {
      const out = []
      const domItems = [...root.querySelectorAll(MSG_SEL)]
      for (const item of domItems) {
        const props = fiberPropsOf(item, (p) => p?.message && (p.message.role === 'user' || p.message.role === 'assistant'), 30)
        const msg = props?.message
        if (!msg) continue
        const text = extractTextFromBlocks(msg)
        if (!text) continue
        out.push({ id: msg.id || item.getAttribute('data-native-chat-message-id') || '', role: msg.role, text })
      }
      if (out.length > 0) return out.slice(-6)

      const list = Array.isArray(rootProps?.session?.messages) ? rootProps.session.messages : []
      for (const msg of list) {
        if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) continue
        const text = extractTextFromBlocks(msg)
        if (!text) continue
        out.push({ id: msg.id || '', role: msg.role, text })
      }
      return out.slice(-6)
    }

    const findSuggestionHost = (ed) => ed.closest('.group\\/suggestion') || ed.parentElement

    const hasBlockerUi = (root, scope) => {
      if (root.querySelector('[data-native-chat-question-card], .cue-editbar')) return true
      if (scope?.querySelector('[data-native-chat-image-attachment], img')) return true
      const dialogs = document.querySelectorAll('[role="alertdialog"]')
      for (const d of dialogs) {
        if (d.getClientRects?.().length > 0) return true
      }
      return false
    }

    const acceptActiveGhost = () => {
      if (!active) return false
      const { ed, text } = active
      if (!ed.isConnected || plainText(ed) !== '') { clearGhost(false); return false }
      clearGhost(false)
      return setEditorText(ed, text)
    }

    const showGhost = (ctx, text, msgId) => {
      clearGhost(false)
      if (!ctx.ed?.isConnected || !isVisiblePane(ctx.root)) return
      if (plainText(ctx.ed) !== '' || ctx.working || ctx.disabled) return
      if (hasBlockerUi(ctx.root, ctx.scope)) return

      const host = findSuggestionHost(ctx.ed)
      if (!host) return
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative'

      const overlay = document.createElement('div')
      overlay.className = 'cue-ghost-suggest'
      overlay.setAttribute('dir', 'auto')

      const span = document.createElement('span')
      span.className = 'cue-ghost-text'
      span.textContent = text

      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'cue-ghost-tab'
      btn.tabIndex = -1
      btn.setAttribute('aria-label', '提案を確定')
      btn.title = '提案を確定'
      const kbd = document.createElement('kbd')
      kbd.textContent = 'Tab'
      btn.appendChild(kbd)
      btn.addEventListener('mousedown', (ev) => ev.preventDefault())
      btn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        acceptActiveGhost()
      })

      overlay.append(span, btn)
      host.classList.add('cue-has-suggest')
      host.appendChild(overlay)
      active = { root: ctx.root, ed: ctx.ed, host, overlay, text, sessionId: ctx.sessionId, msgId }
    }

    const panePolicyByHost = new WeakMap()
    const applyPanePolicyClass = (ctx) => {
      if (!ctx.ed) return
      const host = findSuggestionHost(ctx.ed)
      if (!host) return
      const hasClass = host.classList.contains('cue-hide-native-suggest')
      const previous = panePolicyByHost.get(host)
      if (previous?.settings === settings && previous.pluginActive === pluginActive &&
          previous.agent === ctx.agent && previous.hidden === hasClass) return
      const policy = pluginActive ? resolvePolicy(ctx.agent, settings) : 'native'
      const shouldHideNative = pluginActive && settings.enabled && (policy === 'off' || policy === 'plugin')
      if (hasClass !== shouldHideNative) host.classList.toggle('cue-hide-native-suggest', shouldHideNative)
      panePolicyByHost.set(host, { settings, pluginActive, agent: ctx.agent, hidden: shouldHideNative })
    }

    const requestPredictionFor = (ctx, messages, lastMsgId) => {
      if (!pluginActive || !settings.enabled) return
      const mySeq = ++reqSeq
      const sessionId = ctx.sessionId
      if (pendingDebounce) clearTimeout(pendingDebounce)
      pendingDebounce = setTimeout(async () => {
        pendingDebounce = null
        if (stopped || mySeq !== reqSeq || !isPotentiallyVisible(ctx.root)) return
        const fresh = getPaneContext(ctx.root)
        if (!isVisiblePane(fresh.root) || fresh.working || fresh.disabled) return
        if (fresh.sessionId !== sessionId || plainText(fresh.ed) !== '') return
        if (hasBlockerUi(fresh.root, fresh.scope)) return
        if (resolvePolicy(fresh.agent, settings) !== 'plugin') return

        lastPredictedBySession.set(sessionId, lastMsgId)
        inFlightEd = fresh.ed
        try {
          const res = await invokeWorker({
            op: 'predict',
            agent: fresh.agent,
            sessionId,
            messages: messages.map(({ role, text }) => ({ role, text })),
          }, 25000)
          if (inFlightEd === fresh.ed) inFlightEd = null
          if (stopped || mySeq !== reqSeq || !isPotentiallyVisible(ctx.root)) return
          const text = typeof res?.text === 'string' ? res.text.trim() : ''
          if (!text) return
          const after = getPaneContext(ctx.root)
          if (after.sessionId !== sessionId || after.working || after.disabled) return
          if (!isVisiblePane(after.root) || plainText(after.ed) !== '') return
          showGhost(after, text, lastMsgId)
        } catch {
          if (inFlightEd === fresh.ed) inFlightEd = null
        }
      }, 180)
    }

    const scanChats = () => {
      if (stopped) return
      // Measure all visible panes before applying any classes or removing an overlay.
      const roots = [...document.querySelectorAll(ROOT_SEL)].filter((root) => {
        if (isVisiblePane(root)) return true
        prevWorkingByRoot.delete(root)
        return false
      })
      if (active && !roots.includes(active.root)) clearGhost(false)
      const panes = roots.map(getPaneContext)
      for (const ctx of panes) {
        const { root } = ctx
        const prev = prevWorkingByRoot.get(root)
        prevWorkingByRoot.set(root, ctx.working)

        if (active && active.root === root) {
          if (ctx.working || ctx.disabled || active.sessionId !== ctx.sessionId || plainText(ctx.ed) !== '') {
            clearGhost(false)
          }
        }

        if (!pluginActive || !settings.enabled) continue
        if (ctx.working) {
          if (active?.root === root) clearGhost(true)
          continue
        }

        // Trigger strictly on working: true -> false transition
        if (prev !== true) continue
        if (resolvePolicy(ctx.agent, settings) !== 'plugin') continue
        if (!ctx.ed || ctx.disabled || plainText(ctx.ed) !== '') continue
        if (hasBlockerUi(root, ctx.scope)) continue

        const messages = extractRecentMessages(root, ctx.rootProps)
        const last = messages[messages.length - 1]
        if (!last || last.role !== 'assistant') continue
        const msgKey = last.id || last.text.slice(-48)
        if (lastPredictedBySession.get(ctx.sessionId) === msgKey) continue

        requestPredictionFor(ctx, messages, msgKey)
      }
      panes.forEach(applyPanePolicyClass)
    }

    // ---- Dynamic Settings UI (Settings -> Plugins -> Chat Prompt Suggest) ----
    const discoverKnownAgents = () => {
      const found = new Map(KNOWN_AGENTS.map((a) => [a.id, a.label]))
      for (const id of Object.keys(settings.agentModes)) {
        if (!found.has(id)) found.set(id, id)
      }
      try {
        const st = getStore()?.getState?.()
        const tabsMap = st?.unifiedTabsByWorktree
        if (tabsMap && typeof tabsMap === 'object') {
          for (const tabs of Object.values(tabsMap)) {
            if (!Array.isArray(tabs)) continue
            for (const tab of tabs) {
              const id = normalizeAgent(tab?.agent || tab?.agentType)
              if (id && !found.has(id)) found.set(id, AGENT_LABELS.get(id) || id)
            }
          }
        }
      } catch {}
      return [...found.entries()].map(([id, label]) => ({ id, label }))
    }

    const findPluginSettingRows = () => {
      if (!document.querySelector('.settings-view-shell')) return []
      const rows = []
      const seen = new Set()
      for (const el of document.querySelectorAll('.settings-view-shell [data-stacked]')) {
        const outer = el.parentElement
        if (!outer || seen.has(outer)) continue
        const props = fiberPropsOf(outer, (p) => p?.setting?.key && typeof p?.onWrite === 'function', 12)
        if (!props) continue
        seen.add(outer)
        rows.push({ el: outer, setting: props.setting, value: props.value, onWrite: props.onWrite })
      }
      return rows
    }

    const isSuggestSettingsGroup = (rows) => {
      const keys = new Set(rows.map((r) => r.setting.key))
      return keys.has('scopeMode') && keys.has('model') && keys.has('agentModes')
    }

    const populateModelSelect = (select, currentValue, data) => {
      const cur = typeof currentValue === 'string' ? currentValue.trim() : ''
      const defaultLabel = data?.defaultModel ? `自動（既定: ${data.defaultModel}）` : '自動（サービスの既定）'
      const options = [{ value: '', label: defaultLabel }]
      const seen = new Set([''])
      for (const m of data?.models || []) {
        if (!m?.id || seen.has(m.id)) continue
        seen.add(m.id)
        options.push({ value: m.id, label: m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id })
      }
      if (cur && !seen.has(cur)) {
        options.push({ value: cur, label: cur })
      }
      const sig = JSON.stringify(options) + '::' + cur
      if (select.dataset.sig === sig) return
      select.dataset.sig = sig
      select.replaceChildren(...options.map((opt) => {
        const o = document.createElement('option')
        o.value = opt.value
        o.textContent = opt.label
        return o
      }))
      select.value = cur
    }

    const enhanceModelRow = (row) => {
      const input = row.el.querySelector('input[type="text"], input:not([type])')
      if (!input) return
      input.classList.add('cue-ps-raw-hidden')

      let wrap = row.el.querySelector('.cue-ps-model-picker')
      if (!wrap) {
        wrap = document.createElement('div')
        wrap.className = 'cue-ps-model-picker'

        const select = document.createElement('select')
        select.className = 'cue-ps-select'
        select.setAttribute('aria-label', '指定モデル')
        select.addEventListener('change', () => {
          const currentRow = latestRowByEl.get(wrap)
          const next = select.value
          settings = normalizeSettings({ ...settings, model: next })
          currentRow?.onWrite?.(next || null)
        })

        const refreshBtn = document.createElement('button')
        refreshBtn.type = 'button'
        refreshBtn.className = 'cue-ps-icon-btn'
        refreshBtn.setAttribute('aria-label', 'モデル一覧を再取得')
        refreshBtn.title = 'モデル一覧を再取得'
        refreshBtn.textContent = '↻'
        refreshBtn.addEventListener('click', async () => {
          refreshBtn.disabled = true
          try {
            const data = await fetchModels(true)
            const currentRow = latestRowByEl.get(wrap)
            populateModelSelect(select, currentRow?.value ?? settings.model, data)
          } finally {
            refreshBtn.disabled = false
          }
        })

        wrap.append(select, refreshBtn)
        input.after(wrap)
      }
      latestRowByEl.set(wrap, row)

      const select = wrap.querySelector('select')
      populateModelSelect(select, row.value ?? settings.model, modelsCache)
      if (!modelsCache && !modelsPromise) {
        fetchModels(false).then((data) => {
          if (!stopped && select.isConnected) {
            const currentRow = latestRowByEl.get(wrap)
            populateModelSelect(select, currentRow?.value ?? settings.model, data)
          }
        })
      }
    }

    const enhanceAgentModesRow = (row) => {
      const isPerAgent = settings.scopeMode === 'per-agent'
      row.el.classList.toggle('cue-ps-row-hidden', !isPerAgent)
      if (!isPerAgent) return

      const input = row.el.querySelector('input[type="text"], input:not([type])')
      if (!input) return
      input.classList.add('cue-ps-raw-hidden')

      let box = row.el.querySelector('.cue-ps-agent-box')
      if (!box) {
        box = document.createElement('div')
        box.className = 'cue-ps-agent-box'
        row.el.appendChild(box)
      }
      latestRowByEl.set(box, row)

      const currentModes = parseAgentModes(row.value ?? settings.agentModes)
      const agents = discoverKnownAgents()
      const mixed = hasMixedNative({ ...settings, agentModes: currentModes })
      const sig = JSON.stringify({ agents, currentModes, mixed })
      if (box.dataset.sig === sig) return
      box.dataset.sig = sig

      const list = document.createElement('div')
      list.className = 'cue-ps-agent-list'
      for (const agent of agents) {
        const line = document.createElement('div')
        line.className = 'cue-ps-agent-row'

        const name = document.createElement('span')
        name.className = 'cue-ps-agent-name'
        name.textContent = agent.label

        const sel = document.createElement('select')
        sel.className = 'cue-ps-select cue-ps-select-sm'
        sel.setAttribute('aria-label', agent.label)
        const choices = NATIVE_AGENTS.has(agent.id)
          ? [
              { value: 'native', label: 'Orca 標準' },
              { value: 'plugin', label: 'プラグイン' },
              { value: 'off', label: 'オフ' },
            ]
          : [
              { value: 'plugin', label: 'プラグイン' },
              { value: 'off', label: 'オフ' },
            ]
        for (const c of choices) {
          const o = document.createElement('option')
          o.value = c.value
          o.textContent = c.label
          sel.appendChild(o)
        }
        sel.value = currentModes[agent.id] || (NATIVE_AGENTS.has(agent.id) ? 'native' : 'plugin')
        sel.addEventListener('change', () => {
          const currentRow = latestRowByEl.get(box)
          const latestModes = parseAgentModes(currentRow?.value ?? settings.agentModes)
          const next = { ...latestModes, [agent.id]: sel.value }
          settings = normalizeSettings({ ...settings, agentModes: next })
          currentRow?.onWrite?.(JSON.stringify(next))
          void syncNativePromptSuggestions()
        })

        line.append(name, sel)
        list.appendChild(line)
      }

      const children = [list]
      if (mixed) {
        const warn = document.createElement('div')
        warn.className = 'cue-ps-mixed-warn'
        warn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg><span>片方のみ標準のときは、もう片方の標準提案も裏で実行されます</span>'
        children.push(warn)
      }
      box.replaceChildren(...children)
    }

    const decorateSettings = () => {
      if (stopped || !pluginActive) return
      const rows = findPluginSettingRows()
      if (!rows.length || !isSuggestSettingsGroup(rows)) return

      const byKey = new Map(rows.map((r) => [r.setting.key, r]))
      // Keep live settings in sync with the Settings UI immediately
      const liveRaw = {}
      for (const [k, r] of byKey) {
        if (r.value !== undefined) liveRaw[k] = r.value
      }
      if (Object.keys(liveRaw).length > 0) {
        const next = normalizeSettings({ ...settings, ...liveRaw })
        const changed = JSON.stringify(next) !== JSON.stringify(settings)
        settings = next
        if (changed) void syncNativePromptSuggestions()
      }

      if (byKey.has('model')) enhanceModelRow(byKey.get('model'))
      if (byKey.has('agentModes')) enhanceAgentModesRow(byKey.get('agentModes'))
    }

    // ---- Plugin discovery & settings sync ----
    const syncPluginState = () => {
      if (stopped) return Promise.resolve()
      if (syncingPlugin) return syncingPlugin
      const listFn = window.api?.plugins?.list
      const getFn = window.api?.plugins?.getSettings
      if (typeof listFn !== 'function' || typeof getFn !== 'function') return Promise.resolve()

      syncingPlugin = (async () => {
        try {
          const listed = await listFn()
          const items = Array.isArray(listed) ? listed : Array.isArray(listed?.plugins) ? listed.plugins : []
          const match = items.find((p) => typeof p?.pluginKey === 'string' && (p.pluginKey === PLUGIN_ID || p.pluginKey.endsWith('.' + PLUGIN_ID)))
          const activeNow = Boolean(match && match.status !== 'disabled' && match.enabled !== false && match.status !== 'errored' && match.status !== 'invalid')
          pluginKey = match?.pluginKey || null
          pluginActive = activeNow
          syncObserverActive()
          if (!activeNow) {
            clearGhost(false)
            document.querySelectorAll('.cue-hide-native-suggest').forEach((el) => el.classList.remove('cue-hide-native-suggest'))
            await syncNativePromptSuggestions()
            return
          }
          const res = await getFn({ pluginKey })
          settings = normalizeSettings(res?.values || DEFAULTS)
          await syncNativePromptSuggestions()
          scanChats()
          decorateSettings()
        } catch {}
      })().finally(() => { syncingPlugin = null })
      return syncingPlugin
    }

    // ---- Event listeners ----
    const onKeyDown = (ev) => {
      if (!active) return
      if (ev.isComposing || ev.keyCode === 229) { clearGhost(false); return }
      if (!(ev.target instanceof Element) || ev.target.closest(EDITOR_SEL) !== active.ed) return
      if (ev.key === 'Escape') { clearGhost(false); return }
      if (ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey) return
      const acceptRight = settings.acceptKeys !== 'tab-only'
      if (ev.key !== 'Tab' && !(acceptRight && ev.key === 'ArrowRight')) return
      if (active.ed.getAttribute('aria-expanded') === 'true') return
      if (plainText(active.ed) !== '') { clearGhost(false); return }
      ev.preventDefault()
      ev.stopImmediatePropagation()
      acceptActiveGhost()
    }

    const onInputOrCompose = (ev) => {
      if (!(ev.target instanceof Element)) return
      const ed = ev.target.closest(EDITOR_SEL)
      if (!ed) return
      if ((active && active.ed === ed) || inFlightEd === ed || pendingDebounce) clearGhost(true)
    }

    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('beforeinput', onInputOrCompose, true)
    document.addEventListener('compositionstart', onInputOrCompose, true)
    document.addEventListener('paste', onInputOrCompose, true)

    let frame = null
    let observing = false
    const scheduleScan = () => {
      if (frame !== null || stopped || !pluginActive) return
      frame = requestAnimationFrame(() => {
        frame = null
        scanChats()
        if (document.querySelector('.settings-view-shell')) decorateSettings()
      })
    }

    const mo = new MutationObserver((records) => {
      if (stopped || !pluginActive || frame !== null) return
      const relevant = records.some((r) => {
        if (r.type === 'attributes') {
          if (r.attributeName === 'data-native-chat-working') return true
          if (r.target === document.body || r.target === document.documentElement) return false
          return r.target.matches(ROOT_SEL) || Boolean(r.target.querySelector?.(ROOT_SEL))
        }
        return r.target.closest?.('.settings-view-shell') ||
          affectsSelector([r], `${ROOT_SEL}, .settings-view-shell, [data-stacked]`, false)
      })
      if (relevant) scheduleScan()
    })
    const syncObserverActive = () => {
      if (stopped) return
      if (pluginActive && !observing) {
        mo.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-native-chat-working', 'inert', 'hidden'],
        })
        observing = true
      } else if (!pluginActive && observing) {
        mo.disconnect()
        observing = false
      }
    }

    const onFocus = () => { void syncPluginState() }
    const onVis = () => { if (document.visibilityState === 'visible') void syncPluginState() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVis)

    const unsubPluginsChanged = typeof window.api?.plugins?.onChanged === 'function'
      ? window.api.plugins.onChanged(() => { void syncPluginState() })
      : null
    const unsubAgentStatus = typeof window.api?.agentStatus?.onSet === 'function'
      ? window.api.agentStatus.onSet(() => { if (pluginActive) scheduleScan() })
      : null

    void syncPluginState()

    window.__cueSuggest = {
      rev: SUGGEST_REV,
      sync: syncPluginState,
      scan: scanChats,
      decorateSettings,
      stop: () => {
        stopped = true
        clearGhost(false)
        if (frame !== null) cancelAnimationFrame(frame)
        mo.disconnect()
        observing = false
        document.removeEventListener('keydown', onKeyDown, true)
        document.removeEventListener('beforeinput', onInputOrCompose, true)
        document.removeEventListener('compositionstart', onInputOrCompose, true)
        document.removeEventListener('paste', onInputOrCompose, true)
        window.removeEventListener('focus', onFocus)
        document.removeEventListener('visibilitychange', onVis)
        try { typeof unsubPluginsChanged === 'function' && unsubPluginsChanged() } catch {}
        try { typeof unsubAgentStatus === 'function' && unsubAgentStatus() } catch {}
        document.querySelectorAll('.cue-ps-model-picker, .cue-ps-agent-box').forEach((el) => el.remove())
        document.querySelectorAll('.cue-ps-raw-hidden').forEach((el) => el.classList.remove('cue-ps-raw-hidden'))
        document.querySelectorAll('.cue-ps-row-hidden').forEach((el) => el.classList.remove('cue-ps-row-hidden'))
        document.querySelectorAll('.cue-hide-native-suggest, .cue-has-suggest').forEach((el) => {
          el.classList.remove('cue-hide-native-suggest', 'cue-has-suggest')
        })
      },
    }
  }) }
