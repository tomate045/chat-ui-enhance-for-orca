export default function mountPrefs({
  features,
  moduleContext,
}) {
  // 0. プラグイン設定の同期（取得できない環境では各設定の既定値を使う）
  const PREF_DEFAULTS = {
    enableEditRewrite: true,
    enableLeftHistory: true,
    hideArchivedSessions: false,
    enableDateDividers: true,
    enableStatusDismiss: true,
    enableHoverActions: true,
    enableUsageFormat: true,
    enableJapaneseSearch: true,
    enableNewChatQuickLaunch: false,
    enableNoWorktreeMode: true,
    enableGlobalTabs: false,
  }
  {
    const DEFAULTS = PREF_DEFAULTS
    const PLUGIN_ID = 'chat-ui-enhance'
    const DEFAULT_PLUGIN_KEY = 'tomate045.chat-ui-enhance'
    const values = { ...DEFAULTS }
    const listeners = new Set()
    let prefsStopped = false, pendingSync = null
    const resolvedPluginKey = moduleContext?.pluginKey?.endsWith('.' + PLUGIN_ID)
      ? moduleContext.pluginKey
      : DEFAULT_PLUGIN_KEY
    const getPref = (key) => values[key] !== false
    const applyRootFlags = () => {
      document.documentElement?.classList.toggle('cue-no-hover-actions', !getPref('enableHoverActions'))
      document.documentElement?.classList.toggle('cue-no-worktree', getPref('enableNoWorktreeMode'))
      document.documentElement?.classList.toggle('cue-global-tabs', getPref('enableGlobalTabs'))
    }
    const notifyPrefs = () => {
      applyRootFlags()
      for (const fn of listeners) { try { fn() } catch {} }
    }
    const readSettings = async () => {
      try {
        const raw = await window.UIRuntime.settings.get(resolvedPluginKey)
        return raw && typeof raw === 'object' ? raw : null
      } catch {
        return null
      }
    }
    const syncPrefs = () => {
      if (pendingSync) return pendingSync
      if (prefsStopped) return
      pendingSync = readSettings().then((raw) => {
        if (prefsStopped || !raw || typeof raw !== 'object') return
        let changed = false
        for (const key of Object.keys(DEFAULTS)) {
          const val = raw[key]
          const next = val === undefined ? DEFAULTS[key] : val === true
          if (values[key] !== next) { values[key] = next; changed = true }
        }
        if (changed) notifyPrefs()
      }).catch(() => {}).finally(() => { pendingSync = null })
      return pendingSync
    }
    let exceptions = { blocked: new Set(), allowed: new Set() }
    let pendingExceptions
    const syncExceptions = () => {
      const plugins = window.api?.plugins
      if (prefsStopped || !plugins?.invokeCommand) return
      if (pendingExceptions) return pendingExceptions
      pendingExceptions = Promise.resolve().then(async () => {
        if (!resolvedPluginKey || prefsStopped) return
        const reply = await window.UIRuntime.invoke(resolvedPluginKey, 'search-cjk-sessions', { op: 'worktree-policy' }, 1500)
        if (prefsStopped || !Array.isArray(reply?.blocked) || !Array.isArray(reply?.allowed)) return
        const next = { blocked: new Set(reply.blocked), allowed: new Set(reply.allowed) }
        if (Object.keys(next).some((key) => next[key].size !== exceptions[key].size ||
            [...next[key]].some((id) => !exceptions[key].has(id)))) {
          exceptions = next
          notifyPrefs()
        }
      }).catch(() => {}).finally(() => { pendingExceptions = null })
      return pendingExceptions
    }
    const unsubscribe = window.UIRuntime.settings.onRefresh(() => { void syncPrefs(); void syncExceptions() })
    applyRootFlags()
    const initialPrefs = syncPrefs()
    const initialExceptions = Promise.resolve(initialPrefs).then(syncExceptions)
    features.prefs = {
      get: getPref,
      pluginKey: () => resolvedPluginKey,
      sync: syncPrefs,
      ready: initialPrefs,
      exceptionsReady: initialExceptions,
      isProjectWorktreeBlocked: (id) => getPref('enableNoWorktreeMode') ? !exceptions.allowed.has(id) : exceptions.blocked.has(id),
      onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
      stop: () => {
        prefsStopped = true
        unsubscribe()
        listeners.clear()
        document.documentElement?.classList.remove('cue-no-hover-actions', 'cue-no-worktree', 'cue-global-tabs')
      },
    }
  }
  const pref = (key) => {
    const val = features.prefs?.get?.(key)
    return typeof val === 'boolean' ? val : PREF_DEFAULTS[key] !== false
  }
  const onPrefChange = (fn) => features.prefs?.onChange?.(fn) || (() => {})
  return { pref, onPrefChange }
}
