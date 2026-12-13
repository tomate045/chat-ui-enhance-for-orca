  // 7. 起動直後に使用量を 1 回取り直す
  //    Orca は起動時に Claude の使用量だけをすぐ取り、残り（Codex など）は 1 秒後に「ウィンドウにフォーカスがあれば」取る作り。
  //    起動直後はまだフォーカスがないことが多く空振りし、次は 15 分後の定期更新まで Codex が出ない。
  //    そこで、起動後にウィンドウへフォーカスが入ったら、Orca の取り直し（↻ と同じもの）を 1 回だけ呼ぶ
  const BOOT_REV = 5
  if (!window.__cueStartupRefresh) {
    window.__cueStartupRefresh = true
    const run = () => {
      window.removeEventListener('focus', run)
      const refresh = async (remaining) => {
        try {
          if (typeof window.api?.rateLimits?.refresh === 'function') { await window.api.rateLimits.refresh(); return }
        } catch {}
        if (remaining > 0) setTimeout(() => refresh(remaining - 1), 1000)
      }
      setTimeout(() => refresh(3), 1500)
    }
    if (document.hasFocus()) run(); else window.addEventListener('focus', run)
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
      document.querySelector('.cue-toasts:empty')?.remove()
    },
  }
