  // Runtime reads native usage windows. Old marked templates remain readable.
  const USAGE_REV = 20
  if (window.__cueUsage?.rev !== USAGE_REV) { whenReady(() => {
    window.__cueUsage?.stop?.()
    document.querySelectorAll('.cue-usage, .cue-usage-plain').forEach((el) => el.remove())
    const MARK = '«CUE»'
    const parse = (text) => {
      if (!text.includes(MARK)) return []
      const out = []
      const re = /(5h|週|7d|Week|Fable|30日|30d)=(\d+)%?(?:@\(([^)]*)\))?/g
      let m
      while ((m = re.exec(text))) out.push({ k: m[1], v: +m[2], t: (m[3] || '').replace(/\s+/g, '') })
      return out
    }
    const usageRow = w => window.UIRuntime.ui.usageChip({
      label: w.k, percent: w.v, usedPercent: w.used, countdown: w.t,
      classes: { chip: 'cue-u', label: 'cue-uk', track: 'cue-ut', value: 'cue-uv', time: 'cue-ur' },
    })
    const nativeRows = new Map()
    const clearRow = (host, row) => {
      row.mine.remove()
      row.sources.forEach(el => el.classList.remove('cue-usage-src'))
      nativeRows.delete(host)
    }
    const syncNative = enabled => {
      const ui = window.UIRuntime?.ui
      const active = new Set()
      const labels = { session: '5h', weekly: uiLang() === 'ja' ? '週' : '7d',
        fableWeekly: 'Fable', monthly: uiLang() === 'ja' ? '30日' : '30d' }
      if (enabled && ui?.readUsageRows) for (const trigger of document.querySelectorAll('[data-usage-trigger]')) {
        for (const { host, sources, windows } of ui.readUsageRows(trigger)) {
          const items = windows.map(w => ({ k: Object.hasOwn(labels, w.key) ? labels[w.key] : w.key, v: w.percent,
            used: w.usedPercent, t: ui.formatResetCountdown(w.resetAt) }))
          let row = nativeRows.get(host)
          if (row && (row.mine.previousElementSibling !== sources.at(-1) ||
              row.sources.length !== sources.length || sources.some((el,i) => el !== row.sources[i]))) {
            clearRow(host, row)
            row = null
          }
          if (!row) {
            const mine = document.createElement('span')
            mine.className = 'cue-usage'
            mine.dataset.uirReplacement = ''
            sources.at(-1).after(mine)
            row = { mine, sources }
            nativeRows.set(host, row)
          }
          const signature = JSON.stringify(items)
          if (row.signature !== signature) {
            row.mine.replaceChildren(...items.map(usageRow))
            row.signature = signature
          }
          sources.forEach(el => el.classList.add('cue-usage-src'))
          active.add(host)
        }
      }
      for (const [host,row] of nativeRows) if (!active.has(host)) clearRow(host,row)
      return active
    }
    let stopped = false
    const apply = () => {
      if (stopped) return
      const enabled = pref('enableUsageFormat')
      const active = syncNative(enabled)
      const marked = active.size > 0 || enabled && [...document.querySelectorAll('[data-usage-trigger] span.whitespace-pre.tabular-nums')]
        .some(src => src.textContent.includes(MARK))
      document.documentElement.classList.toggle('cue-meter-format', marked)
      // 元の文字と整形済みの表示は同じ親を持つため、可視性の読み取りを共有する。
      const visibility = new WeakMap()
      const shown = (el) => {
        const parent = el.parentElement
        if (!parent) return false
        if (!visibility.has(parent)) {
          visibility.set(parent, parent.getClientRects().length > 0 && getComputedStyle(parent).visibility !== 'hidden')
        }
        return visibility.get(parent)
      }
      // 元の文字が入れ替わったあとに残った表示を片付ける（作り直した表示は、元の文字のすぐ後ろにだけ置く）
      for (const el of document.querySelectorAll('.cue-usage, .cue-usage-plain')) {
        if (el.hasAttribute("data-uir-replacement")) continue
        if (active.has(el.parentElement)) { el.remove(); continue }
        const src = el.previousElementSibling
        if (!src || !src.matches('span.whitespace-pre.tabular-nums') || !src.textContent.includes(MARK) || !shown(el)) el.remove()
      }
      for (const src of document.querySelectorAll('[data-usage-trigger] span.whitespace-pre.tabular-nums')) {
        if (active.has(src.parentElement)) continue
        if (!src.textContent.includes(MARK)) { src.classList.remove('cue-usage-src'); continue }
        if (!shown(src)) continue // Orca が隠している版（幅が足りないとき用の短い版など）は扱わない
        const items = parse(src.textContent)
        let mine = src.nextElementSibling
        if (!mine || !mine.matches('.cue-usage, .cue-usage-plain')) {
          if (!items.length) { src.classList.remove('cue-usage-src'); continue } // 読み取れなければ元の表示を出す
          mine = document.createElement('span'); mine.className = 'cue-usage'
          src.after(mine)
        }
        if (!items.length) { mine.remove(); src.classList.remove('cue-usage-src'); continue }
        src.classList.add('cue-usage-src')
        mine.className = enabled ? 'cue-usage' : 'cue-usage-plain'
        if (!enabled) {
          const text = items.map(({ k, v, t }) => k + ' ' + v + '%' + (t ? ' (' + t + ')' : '')).join('  ')
          if (mine.textContent !== text) mine.textContent = text
          delete mine.dataset.h
          continue
        }
        const signature = JSON.stringify(items)
        if (mine.dataset.h !== signature) { mine.replaceChildren(...items.map(usageRow)); mine.dataset.h = signature }
      }
    }
    let pend = false
    const schedule = () => {
      if (pend) return
      pend = true
      requestAnimationFrame(() => { pend = false; apply() })
    }
    const statusSelector = '[data-orca-status-bar], [data-usage-trigger]'
    const statusTargets = () => {
      const bar = document.querySelector('[data-orca-status-bar]')
      if (bar) return [bar]
      return [...document.querySelectorAll('[data-usage-trigger]')].map((trigger) =>
        trigger.parentElement === document.body ? trigger : trigger.parentElement)
    }
    const observer = watchMountedTargets(statusTargets, statusSelector,
      { childList: true, subtree: true, characterData: true },
      (records) => { if (affectsSelector(records, '[data-usage-trigger], .cue-usage, .cue-usage-plain')) schedule() }, schedule)
    apply()
    const timer = setInterval(schedule, 30000)
    const unsubUsagePref = onPrefChange(apply)
    window.__cueUsage = { rev: USAGE_REV, usageRow, stop: () => {
      stopped = true
      clearInterval(timer)
      syncNative(false)
      document.documentElement.classList.remove('cue-meter-format')
      unsubUsagePref()
      observer.disconnect()
      document.querySelectorAll('.cue-usage, .cue-usage-plain').forEach((el) => el.remove())
      document.querySelectorAll('.cue-usage-src').forEach((el) => el.classList.remove('cue-usage-src'))
    } }
  }) }
