  // 7. 起動直後に使用量を 1 回取り直す
  //    Orca は起動時に Claude の使用量だけをすぐ取り、残り（Codex など）は 1 秒後に「ウィンドウにフォーカスがあれば」取る作り。
  //    起動直後はまだフォーカスがないことが多く空振りし、次は 15 分後の定期更新まで Codex が出ない。
  //    そこで、起動後にウィンドウへフォーカスが入ったら、Orca の取り直し（↻ と同じもの）を 1 回だけ呼ぶ
  const BOOT_REV = 3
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
  // 画面の中に出すお知らせ（右下）。Windows の通知は使わない
  const toast = ({ title, body, actions = [], key, compact = false, autoCloseMs = 0 }) => {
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

  const previous = window.__cue
  if (previous) {
    previous.latest = VERSION
    previous.latestBootRev = BOOT_REV
    if (previous.stopUpdateCheck) previous.toast = toast
    // 旧版からの移行は 1 回の再起動で古いタイマーを取り除く。
    if (previous.bootRev === BOOT_REV || !previous.stopUpdateCheck) return
    previous.stopUpdateCheck()
  }
  if (!document.currentScript?.src) return
  const DIR = new URL('.', document.currentScript.src).href
  const api = (window.__cue = {
    version: VERSION, latest: VERSION, latestBootRev: BOOT_REV, bootRev: BOOT_REV,
    appliedCss: previous?.appliedCss ?? null,
    appliedJs: new URL(document.currentScript.src).searchParams.get('rev'),
  })

  api.toast = toast

  // file: のレンダラーでは fetch に頼らず、同期時に書いた小さな指紋ファイルだけを確認する。
  let revisions = null
  let checking = false
  let stopped = false
  api.receiveAssetVersions = (value) => { revisions = value }
  const loadAsset = (element, keep = false) => new Promise((resolve) => {
    const finish = (ok) => {
      clearTimeout(timer)
      element.onload = element.onerror = null
      if (!ok || !keep || stopped) element.remove()
      resolve(ok && !stopped)
    }
    const timer = setTimeout(() => finish(false), 8000)
    element.onload = () => finish(true)
    element.onerror = () => finish(false)
    document.head.appendChild(element)
  })
  const loadScript = (src) => {
    const script = document.createElement('script')
    script.src = src
    return loadAsset(script)
  }
  const checkAssets = async () => {
    if (stopped || checking || document.visibilityState !== 'visible') return
    checking = true
    try {
      revisions = null
      if (!await loadScript(DIR + 'asset-revisions.js?t=' + Date.now()) || !revisions) return
      const { css, js, version } = revisions
      if (!/^[a-f0-9]{16}$/.test(css) || !/^[a-f0-9]{16}$/.test(js) || typeof version !== 'string') return
      if (api.latest.localeCompare(version, 'en', { numeric: true }) > 0) return
      // 旧名の <link> は、旧版の CSS なので「当て済み」とみなさず、新しい CSS に差し替える
      const legacyLink = document.getElementById('orca' + 'jp-css-file')
      const current = document.getElementById('cue-css-file') || legacyLink
      if (api.appliedCss === null && current && current !== legacyLink) api.appliedCss = css
      if (api.appliedJs === null && api.latest === version) api.appliedJs = js
      if (api.appliedCss !== css) {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = DIR + 'chat-ui-enhance.css?rev=' + css
        if (await loadAsset(link, true)) {
          current?.remove()
          link.id = 'cue-css-file'
          api.appliedCss = css
        }
      }
      if (!stopped && api.appliedJs !== js) {
        if (await loadScript(DIR + 'chat-ui-enhance.js?rev=' + js) && api.latest === version) api.appliedJs = js
      }
    } finally { checking = false }
  }
  const checkTimer = setInterval(checkAssets, 45000)
  window.addEventListener('focus', checkAssets)
  document.addEventListener('visibilitychange', checkAssets)
  api.stopUpdateCheck = () => {
    stopped = true
    clearInterval(checkTimer)
    window.removeEventListener('focus', checkAssets)
    document.removeEventListener('visibilitychange', checkAssets)
    document.querySelector('[data-key="boot-updated"]')?.remove()
    document.querySelector('.cue-toasts:empty')?.remove()
  }
  whenReady(checkAssets)
