export default function mountUsage({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  affectsSelector,
  watchMountedTargets,
  uiLang,
  motionMs,
}) {
  // Runtime reads native usage windows.
  whenReady(() => {
    document.querySelectorAll('.cue-usage').forEach((el) => el.remove())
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
          const primaryGroup = windows.find(w => w.group)?.group || ''
          const visible = primaryGroup ? windows.filter(w => w.group === primaryGroup) : windows
          const items = visible.map(w => ({ k: Object.hasOwn(labels, w.key) ? labels[w.key] : w.key, v: w.percent,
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
            // 前の値から伸び縮みさせる。枠（5h・週など）の並びが変わったときは動かさない。
            const labels = items.map((item) => item.k).join()
            const before = row.labels === labels ? [...row.mine.querySelectorAll('.uir-usage-fill')].map((el) => el.getBoundingClientRect().width) : []
            row.mine.replaceChildren(...items.map(usageRow))
            row.signature = signature
            row.labels = labels
            const duration = before.length && motionMs('--cue-dur-morph')
            if (duration) row.mine.querySelectorAll('.uir-usage-fill').forEach((el, i) => {
              if (before[i] !== undefined) el.animate([{ offset: 0, width: before[i] + 'px' }], { duration, easing: 'cubic-bezier(.2, .8, .2, 1)' })
            })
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
      const active = syncNative(pref('enableUsageFormat'))
      document.documentElement.classList.toggle('cue-meter-format', active.size > 0)
    }
    let rafId = null
    const schedule = () => {
      if (rafId !== null || stopped) return
      rafId = resources.frame(() => { rafId = null; apply() })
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
      (records) => { if (affectsSelector(records, '[data-usage-trigger], .cue-usage')) schedule() }, schedule)
    apply()
    const timer = resources.interval(schedule, 30000)
    const unsubUsagePref = onPrefChange(apply)
    features.usage = { usageRow, stop: () => {
      stopped = true
      if (rafId !== null) resources.cancelFrame(rafId)
      rafId = null
      resources.clear(timer)
      syncNative(false)
      document.documentElement.classList.remove('cue-meter-format')
      unsubUsagePref()
      observer.disconnect()
      document.querySelectorAll('.cue-usage').forEach((el) => el.remove())
      document.querySelectorAll('.cue-usage-src').forEach((el) => el.classList.remove('cue-usage-src'))
    } }
  })
}
