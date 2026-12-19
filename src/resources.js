// One resource owner per mount. Short-lived views can release their resources earlier.
export default function createResources() {
  const owner = new AbortController()
  const { signal } = owner
  const timers = new Map()
  const frames = new Set()
  const observers = new Set()
  const children = new Set()

  function controller() {
    const child = new AbortController()
    if (signal.aborted) child.abort()
    else {
      children.add(child)
      child.signal.addEventListener('abort', () => children.delete(child), { once: true })
    }
    return child
  }
  function listen(target, type, fn, options = {}) {
    if (signal.aborted) return
    const opts = typeof options === 'boolean' ? { capture: options } : options
    target.addEventListener(type, fn, { ...opts, signal: opts.signal || signal })
  }
  function observer(fn) {
    const mo = new MutationObserver(records => { if (!signal.aborted) fn(records) })
    return {
      observe(target, options) {
        if (signal.aborted) return
        mo.observe(target, options)
        observers.add(mo)
      },
      disconnect() { observers.delete(mo); mo.disconnect() },
      takeRecords: () => mo.takeRecords(),
    }
  }
  function timeout(fn, ms, onStop) {
    if (signal.aborted) { onStop?.(); return null }
    const id = setTimeout(() => {
      timers.delete(id)
      if (!signal.aborted) fn()
    }, ms)
    timers.set(id, { kind: 'timeout', onStop })
    return id
  }
  function interval(fn, ms) {
    if (signal.aborted) return null
    const id = setInterval(() => { if (!signal.aborted) fn() }, ms)
    timers.set(id, { kind: 'interval' })
    return id
  }
  function clear(id) {
    const timer = timers.get(id)
    if (!timer) return
    timers.delete(id)
    if (timer.kind === 'interval') clearInterval(id)
    else clearTimeout(id)
  }
  function frame(fn) {
    if (signal.aborted) return null
    const id = requestAnimationFrame(time => {
      frames.delete(id)
      if (!signal.aborted) fn(time)
    })
    frames.add(id)
    return id
  }
  function cancelFrame(id) {
    if (frames.delete(id)) cancelAnimationFrame(id)
  }
  function dispose() {
    if (signal.aborted) return
    owner.abort()
    for (const child of children) child.abort()
    for (const mo of observers) mo.disconnect()
    observers.clear()
    for (const id of frames) cancelFrame(id)
    for (const [id, timer] of timers) { clear(id); timer.onStop?.() }
  }
  return { signal, controller, listen, observer, timeout, interval, clear, frame, cancelFrame, dispose }
}
