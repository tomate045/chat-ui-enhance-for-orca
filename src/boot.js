  // 7. 起動直後に使用量を 1 回取り直す
  //    Orca は起動時に Claude の使用量だけをすぐ取り、残り（Codex など）は 1 秒後に「ウィンドウにフォーカスがあれば」取る作り。
  //    起動直後はまだフォーカスがないことが多く空振りし、次は 15 分後の定期更新まで Codex が出ない。
  //    そこで、起動後にウィンドウへフォーカスが入ったら、Orca の取り直し（↻ と同じもの）を 1 回だけ呼ぶ
  const BOOT_REV = 4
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

  // 画面の中に出すお知らせ（右下）。UI Runtime の共通 toast があればそちらに委譲しつつ CUE 互換の actions を維持する
  const prevCue = window.__cue
  const defaultToast = ({ title, body, actions = [], key, compact = false, autoCloseMs = 0 }) => {
    if (key && document.querySelector(`.cue-toast[data-key="${key}"]`)) return
    let stack = document.querySelector('.cue-toasts')
    if (!stack) { stack = document.createElement('div'); stack.className = 'cue-toasts'; document.body.appendChild(stack) }
    const el = document.createElement('div')
    el.className = compact ? 'cue-toast cue-toast-compact' : 'cue-toast'
    el.setAttribute('role', 'status')
    if (key) el.dataset.key = key
    let timer = null
    const close = () => {
      if (timer) { clearTimeout(timer); timer = null }
      el.remove()
      if (!stack.firstElementChild) stack.remove()
    }
    const h = document.createElement('div'); h.className = 'cue-toast-title'; h.textContent = title; el.appendChild(h)
    if (body) { const b = document.createElement('div'); b.className = 'cue-toast-body'; b.textContent = body; el.appendChild(b) }
    if (!compact || actions.length > 0) {
      const row = document.createElement('div'); row.className = 'cue-toast-actions'
      for (const a of [{ label: t('閉じる', 'Close') }, ...actions]) {
        const btn = document.createElement('button')
        btn.type = 'button'; btn.textContent = a.label
        if (a.primary) btn.dataset.primary = ''
        btn.onclick = async () => {
          btn.disabled = true
          try { await a.run?.(); close() }
          catch { btn.disabled = false }
        }
        row.appendChild(btn)
      }
      el.appendChild(row)
    }
    stack.appendChild(el)
    if (autoCloseMs > 0) timer = setTimeout(close, autoCloseMs)
  }

  const toast = typeof prevCue?.toast === 'function' ? prevCue.toast : defaultToast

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
