export default function mountBoot({
  features,
  resources,
  VERSION,
  t,
}) {
  // 7. 起動直後に使用量を 1 回取り直す
  //    Orca は起動時に Claude の使用量だけをすぐ取り、残り（Codex など）は 1 秒後に「ウィンドウにフォーカスがあれば」取る作り。
  //    起動直後はまだフォーカスがないことが多く空振りし、次は 15 分後の定期更新まで Codex が出ない。
  //    そこで、起動後にウィンドウへフォーカスが入ったら、Orca の取り直し（↻ と同じもの）を 1 回だけ呼ぶ
  let startupTimer = null
  let startupFocusHandler = null
  let bootStopped = false
  if (!window.__cueStartupRefresh) {
    window.__cueStartupRefresh = true
    const run = () => {
      if (startupFocusHandler) {
        window.removeEventListener('focus', startupFocusHandler)
        startupFocusHandler = null
      }
      if (bootStopped) return
      const refresh = async (remaining) => {
        startupTimer = null
        if (bootStopped) return
        try {
          if (typeof window.api?.rateLimits?.refresh === 'function') { await window.api.rateLimits.refresh(); return }
        } catch {}
        if (!bootStopped && remaining > 0) startupTimer = resources.timeout(() => { void refresh(remaining - 1) }, 1000)
      }
      startupTimer = resources.timeout(() => { void refresh(3) }, 1500)
    }
    if (document.hasFocus()) run()
    else {
      startupFocusHandler = run
      resources.listen(window, 'focus', startupFocusHandler)
    }
  }

  const toast = features.toast || (({ actions = [], autoCloseMs = 0, ...opts }) => window.UIRuntime.ui.toast({
    ...opts, autoCloseMs, classPrefix: 'cue', closeLabel: t('閉じる', 'Close'),
    exitVariable: '--cue-dur-quick', dedupe: true,
    actions: actions.map(({ run, ...action }) => ({ ...action, onClick: run })),
  }))

  Object.assign(features, {
    version: VERSION,
    toast,
    stopUpdateCheck: () => {
      bootStopped = true
      const hadPending = startupFocusHandler !== null || startupTimer !== null
      if (startupFocusHandler) {
        window.removeEventListener('focus', startupFocusHandler)
        startupFocusHandler = null
      }
      if (startupTimer !== null) {
        resources.clear(startupTimer)
        startupTimer = null
      }
      if (hadPending) window.__cueStartupRefresh = false
      document.querySelector('.cue-toasts:empty')?.remove()
    },
  })
}
