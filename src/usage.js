  // 5. 下の使用量表示を見やすくする（ラベル・細いメーター・%・残り時間）。クリック時のメニューなどは Orca のまま
  //    Orca の設定「使用量の表示形式」を、この処理用の印「«CUE»」付きの形式にしてある:
  //      «CUE»[ 5h={5h}][@({5h.reset})][ 週={7d}][@({7d.reset})][ Fable={fable}][ 30日={30d}]
  //    印のある文字だけを読み取って作り直し、元の文字は CSS で隠す。印がなければ何もしない（Orca の表示のまま）
  const USAGE_REV = 19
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
      label: w.k, percent: w.v, countdown: w.t,
      classes: { chip: 'cue-u', label: 'cue-uk', track: 'cue-ut', value: 'cue-uv', time: 'cue-ur' },
    })
    let stopped = false
    const apply = () => {
      if (stopped) return
      const enabled = pref('enableUsageFormat')
      const marked = enabled && [...document.querySelectorAll('[data-usage-trigger] span.whitespace-pre.tabular-nums')]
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
        const src = el.previousElementSibling
        if (!src || !src.matches('span.whitespace-pre.tabular-nums') || !src.textContent.includes(MARK) || !shown(el)) el.remove()
      }
      for (const src of document.querySelectorAll('[data-usage-trigger] span.whitespace-pre.tabular-nums')) {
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
    const unsubUsagePref = onPrefChange(apply)
    window.__cueUsage = { rev: USAGE_REV, usageRow, stop: () => {
      stopped = true
      document.documentElement.classList.remove('cue-meter-format')
      unsubUsagePref()
      observer.disconnect()
      document.querySelectorAll('.cue-usage, .cue-usage-plain').forEach((el) => el.remove())
      document.querySelectorAll('.cue-usage-src').forEach((el) => el.classList.remove('cue-usage-src'))
    } }
  }) }
  // 6. 設定画面の「使用量の表示形式」の横に「Chat UI Enhance の表示にする」ボタンを置く
  //    押すと、5. が読み取る印付きの書式を設定欄に入れる（元に戻すときは Orca の「リセット」）
  const FMT_REV = 7
  if (window.__cueFmt?.rev !== FMT_REV) { whenReady(() => {
    window.__cueFmt?.stop?.()
    document.querySelectorAll('.cue-fmt-btn').forEach((el) => el.remove())
    const TEMPLATE_JA = '«CUE»[ 5h={5h}][@({5h.reset})][ 週={7d}][@({7d.reset})][ Fable={fable}][ 30日={30d}]'
    const TEMPLATE_EN = '«CUE»[ 5h={5h}][@({5h.reset})][ 7d={7d}][@({7d.reset})][ Fable={fable}][ 30d={30d}]'
    const currentTemplate = () => (uiLang() === 'ja' ? TEMPLATE_JA : TEMPLATE_EN)
    const setValue = (input, v) => {
      const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, v)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      input.focus(); input.blur()
    }
    let stopped = false
    const decorate = () => {
      if (stopped) return
      const isUsageTitle = (text) => /^(?:使用量の表示形式|Usage(?:\s+display)?\s+format)$/i.test((text || '').trim())
      const title = [...document.querySelectorAll('[data-settings-row] :is(div, span, h3, h4, label, p), [data-settings-search-title]')]
        .find((e) => isUsageTitle(e.getAttribute('data-settings-search-title')) || (e.children.length === 0 && isUsageTitle(e.textContent)))
      const placeholderInput = !title ? document.querySelector('[data-settings-row] :is(input, textarea)[placeholder*="{5h}"]') : null
      const box = (title || placeholderInput)?.closest('[data-settings-row], [data-settings-search-title]')
      const input = placeholderInput || (box && box.querySelector('input, textarea'))
      if (!box || !input) return
      const reset = [...box.querySelectorAll('button')].find((b) => /^(?:リセット|Reset)$/i.test(b.textContent.trim()))
      let btn = box.querySelector('.cue-fmt-btn')
      if (!btn) {
        btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'cue-fmt-btn ' + (reset ? reset.className : '')
        btn.addEventListener('click', () => { setValue(input, currentTemplate()); decorate() })
        if (reset) reset.before(btn); else input.parentElement.after(btn)
      }
      const val = input.value.trim()
      const on = val === TEMPLATE_JA || val === TEMPLATE_EN
      const label = on
        ? t('Chat UI Enhance の表示を使用中', 'Using Chat UI Enhance format')
        : t('Chat UI Enhance の表示にする', 'Use Chat UI Enhance format')
      if (btn.textContent !== label) btn.textContent = label
      btn.disabled = on
    }
    let pend = false
    const settingsSelector = '.settings-view-shell, [data-settings-row], [data-settings-search-title]'
    const mo = new MutationObserver((records) => {
      if (pend) return
      const relevant = records.filter(({ target }) => !isLiveOutput(target))
      if (!affectsSelector(relevant, settingsSelector) || !document.querySelector(settingsSelector)) return
      pend = true
      requestAnimationFrame(() => { pend = false; decorate() })
    })
    mo.observe(document.body, { childList: true, subtree: true })
    const onInput = (e) => { if (e.target.closest?.('[data-settings-row]')) decorate() }
    document.addEventListener('input', onInput, true)
    decorate()
    window.__cueFmt = { rev: FMT_REV, stop: () => {
      stopped = true
      mo.disconnect()
      document.removeEventListener('input', onInput, true)
      document.querySelectorAll('.cue-fmt-btn').forEach((el) => el.remove())
    } }
  }) }
