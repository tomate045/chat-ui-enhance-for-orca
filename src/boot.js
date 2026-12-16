  // 7. 起動直後に使用量を 1 回取り直す
  //    Orca は起動時に Claude の使用量だけをすぐ取り、残り（Codex など）は 1 秒後に「ウィンドウにフォーカスがあれば」取る作り。
  //    起動直後はまだフォーカスがないことが多く空振りし、次は 15 分後の定期更新まで Codex が出ない。
  //    そこで、起動後にウィンドウへフォーカスが入ったら、Orca の取り直し（↻ と同じもの）を 1 回だけ呼ぶ
  const BOOT_REV = 6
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
        if (!bootStopped && remaining > 0) startupTimer = setTimeout(() => { void refresh(remaining - 1) }, 1000)
      }
      startupTimer = setTimeout(() => { void refresh(3) }, 1500)
    }
    if (document.hasFocus()) run()
    else {
      startupFocusHandler = run
      window.addEventListener('focus', startupFocusHandler)
    }
  }

  const toast = window.__cue?.toast || (({ actions = [], autoCloseMs = 0, ...opts }) => window.UIRuntime.ui.toast({
    ...opts, autoCloseMs, classPrefix: 'cue', closeLabel: t('閉じる', 'Close'),
    exitVariable: '--cue-dur-quick', dedupe: true,
    actions: actions.map(({ run, ...action }) => ({ ...action, onClick: run })),
  }))

  window.__cue = {
    version: VERSION,
    latest: VERSION,
    latestBootRev: BOOT_REV,
    bootRev: BOOT_REV,
    toast,
    stopUpdateCheck: () => {
      bootStopped = true
      if (startupFocusHandler) {
        window.removeEventListener('focus', startupFocusHandler)
        startupFocusHandler = null
      }
      if (startupTimer !== null) {
        clearTimeout(startupTimer)
        startupTimer = null
      }
      document.querySelector('.cue-toasts:empty')?.remove()
    },
  }
