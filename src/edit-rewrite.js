export default function mountEdit({
  features,
  resources,
  whenReady,
  pref,
  onPrefChange,
  sleep,
  waitFor,
  notify,
  affectsSelector,
  fiberPropsOf,
  t,
}) {
  // 3. 自分のメッセージを書き換えてやり直す（Claude・Codex のみ。Orca の巻き戻しに対応したエージェントだけ）
  //    鉛筆を押すと元の文が入力欄に入るだけで、会話はまだ消さない。送信した時点で巻き戻しを確定し、書き換えた文を送る
  //    Orca の「ここに巻き戻す」ボタンは CSS で隠し、裏で使う
  whenReady(() => {
    const REWIND = 'button:has(> svg.lucide-history)'
    const ITEM = '[data-native-chat-rewind-item]'
    const EDITOR = '[data-native-chat-prompt-editor]'
    const ROOT = '[data-native-chat-root]'
    const COMPOSER = '[data-native-chat-composer-scope]'
    const CHAT = `${ROOT}, ${ITEM}, ${COMPOSER}`
    const EDIT_PARTS = `${CHAT}, ${EDITOR}, svg.lucide-history`
    const PENCIL = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-pencil size-3.5" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>'
    const LABEL = () => t('書き換えてやり直す', 'Edit and resend')
    const editTarget = (item) => {
      const root = item?.closest(ROOT)
      const ed = root?.querySelector(EDITOR)
      const scope = ed?.closest(COMPOSER)
      const key = scope?.dataset.nativeChatComposerScope
      if (!key || !ed.editor?.getJSON || !ed.editor.getText || !ed.editor.commands?.setContent) return null
      const props = fiberPropsOf(item, ({ message }) => message?.id === item.dataset.nativeChatMessageId
        && message?.role === 'user', Infinity)
      // A single text block can be edited without discarding attachments or guessing separators.
      const blocks = props?.message.blocks
      if (blocks?.length !== 1 || blocks[0].type !== 'text' || typeof blocks[0].text !== 'string') return null
      return { root, ed, scope, key, text: blocks[0].text }
    }
    const itemById = (root, id) => [...root.querySelectorAll(ITEM)].find((item) => item.dataset.nativeChatMessageId === id)
    const setText = (ed, text) => {
      const content = text.split('\n').map((line) => line
        ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
        : { type: 'paragraph' })
      ed.editor.commands.setContent({ type: 'doc', content }, true)
      ed.editor.commands.focus('end')
    }
    const plain = (ed) => ed.editor.getText({ blockSeparator: '\n' })

    let edit = null // { id, ed, draft, bar }
    const endEdit = (restore) => {
      if (!edit) return
      const e = edit; edit = null
      e.bar.remove()
      document.querySelectorAll('.cue-editing').forEach((el) => el.classList.remove('cue-editing'))
      if (restore && e.ed.isConnected && e.scope.contains(e.ed) && e.root.contains(e.scope) && e.scope.dataset.nativeChatComposerScope === e.key) e.ed.editor.commands.setContent(e.draft, true)
    }
    const startEdit = (item) => {
      const target = editTarget(item)
      if (!target || committing) return
      const { root, ed, scope, key, text } = target
      endEdit(true)
      const id = item.getAttribute('data-native-chat-message-id')
      const draft = ed.editor.getJSON()
      const bar = document.createElement('div')
      bar.className = 'cue-editbar'
      bar.innerHTML = `<span>${t('送信すると、このメッセージ以降が消えます。', 'Sending will remove this message and later ones.')}</span><button type="button">${t('キャンセル', 'Cancel')}</button>`
      bar.querySelector('button').onclick = () => endEdit(true)
      const box = ed.closest('[class*="rounded"][class*="border"]') || ed.parentElement
      box.parentElement.insertBefore(bar, box)
      item.classList.add('cue-editing')
      edit = { id, ed, draft, bar, root, scope, key }
      setText(ed, text)
    }
    // 送信の確定：巻き戻し → Orca が戻した文を書き換えた文に差し替え → 送信
    let committing = false
    let editStopped = false
    // The rewind dialog is portalled. Its React owner renders both this pane and the controller.
    const ownsPrompt = (button, e) => {
      const owner = fiberPropsOf(button, p => p.prompt && p.controller, Infinity)
      if (!owner || owner.prompt.itemId !== e.id || typeof owner.controller.settle !== 'function') return false
      return !!fiberPropsOf(e.root, p => Array.isArray(p.children)
        && p.children.some(child => child?.props?.controller === owner.controller), Infinity)
    }
    const commit = async () => {
      const e = edit
      if (!e || committing || editStopped) return
      const text = plain(e.ed)
      if (!text.trim()) return
      const samePane = () => e.root.isConnected && e.root.contains(e.scope) && e.scope.contains(e.ed)
        && e.scope.dataset.nativeChatComposerScope === e.key && e.ed.getClientRects().length > 0
      const recover = () => notify({ title: t('編集文を送信できませんでした', 'Could not send edited message'), body: text,
        actions: [{ label: t('編集文をコピー', 'Copy text'), run: () => navigator.clipboard.writeText(text) }] })
      if (!samePane()) { endEdit(false); recover(); return }
      committing = true
      try {
        const item = itemById(e.root, e.id)
        const rw = item && item.querySelector(REWIND)
        if (!rw || !e.root.contains(rw) || rw.disabled || rw.getAttribute('aria-disabled') === 'true') { notify({ title: t('巻き戻せませんでした', 'Could not rewind'), body: t('エージェントが動いている間や、巻き戻しに対応していない会話では使えません。', 'Unavailable while the agent is running or in unsupported chats.') }); return }
        const confirmSelector = '[role="dialog"] button, [role="alertdialog"] button'
        const existing = new Set([...document.querySelectorAll(confirmSelector)].filter((b) => b.offsetParent !== null))
        rw.click()
        const ok = await waitFor(() => {
          if (editStopped || edit !== e || !samePane() || !item.isConnected) return 'abort'
          return [...document.querySelectorAll(confirmSelector)]
            .find((b) => !existing.has(b)
              && /^(?:巻き戻す|Rewind)$/.test(b.textContent.trim())
              && ownsPrompt(b, e)
              && b.offsetParent !== null
              && !b.disabled
              && b.getAttribute('aria-disabled') !== 'true')
        }, 15000)
        if (editStopped || edit !== e) return
        if (!samePane() || !item.isConnected) { endEdit(false); recover(); return }
        if (!ok || ok === 'abort') { notify({ title: t('巻き戻しを確認できませんでした', 'Could not confirm rewind') }); return }
        if (!ok.isConnected || !ownsPrompt(ok, e) || !item.contains(rw)) return
        ok.click()
        endEdit(false)
        const removed = await waitFor(() => editStopped || !itemById(e.root, e.id) || !samePane(), 15000)
        if (editStopped) return
        if (!removed || !samePane()) { recover(); return }
        const ed = e.ed
        // Orca は巻き戻した元の文を少し遅れて入力欄に戻すので、戻り終わるのを待ってから差し替える
        await waitFor(() => editStopped || plain(ed).trim(), 2500)
        if (editStopped) return
        let last = null, same = 0
        await waitFor(() => { if (editStopped) return true; const v = plain(ed); same = v === last ? same + 1 : 0; last = v; return same >= 4 }, 2500)
        if (editStopped) return
        for (let i = 0; i < 3 && !editStopped && samePane() && plain(ed) !== text; i++) { setText(ed, text); await sleep(150) }
        if (editStopped) return
        if (!samePane() || plain(ed) !== text) { recover(); return }
        const send = [...e.scope.querySelectorAll('button')].find((b) => b.querySelector('svg[class*="arrow-up"]'))
        if (!send || send.disabled) { recover(); return }
        sending = true
        try { send.click() } finally { sending = false }
      } catch {
        if (!editStopped) recover()
      } finally { committing = false }
    }
    let sending = false
    const isSendButton = (el) => {
      const b = el instanceof Element ? el.closest('button') : null
      return b && edit && b.querySelector('svg[class*="arrow-up"]') && b.closest(COMPOSER) === edit.scope ? b : null
    }
    const onKey = (ev) => {
      if (!edit || sending || ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.keyCode === 229) return
      if (!(ev.target instanceof Element) || ev.target.closest(EDITOR) !== edit.ed) return
      ev.preventDefault(); ev.stopImmediatePropagation()
      commit()
    }
    const onClick = (ev) => {
      if (!isSendButton(ev.target)) return
      ev.preventDefault(); ev.stopImmediatePropagation()
      commit()
    }
    const onEsc = (ev) => { if (edit && ev.key === 'Escape' && ev.target instanceof Element && ev.target.closest(EDITOR) === edit.ed) endEdit(true) }
    resources.listen(document, 'keydown', onKey, true)
    resources.listen(document, 'keydown', onEsc, true)
    resources.listen(document, 'click', onClick, true)

    const cleanupDom = () => {
      document.querySelectorAll('.cue-edit, .cue-editbar').forEach((el) => el.remove())
      document.querySelectorAll('.cue-editing, .cue-actrow, .cue-time, .cue-rewind-hidden').forEach((el) =>
        el.classList.remove('cue-editing', 'cue-actrow', 'cue-time', 'cue-rewind-hidden'))
    }
    cleanupDom()
    const decorate = () => {
      if (editStopped || !pref('enableEditRewrite')) return
      const roots = [...document.querySelectorAll(ROOT)]
      const panes = roots.length ? roots.filter((root) => !root.closest('[inert], [hidden]')) : [document]
      const rewinds = panes.flatMap((pane) => [...pane.querySelectorAll(ITEM + ' :is(' + REWIND + ')')])
      for (const rewind of rewinds) {
        const row = rewind.parentElement
        const mine = row.querySelectorAll(':scope > .cue-edit')
        for (let i = 1; i < mine.length; i++) mine[i].remove()
        let btn = mine[0] || null
        if (!editTarget(rewind.closest(ITEM))) {
          btn?.remove()
          if (rewind.classList.contains('cue-rewind-hidden')) rewind.classList.remove('cue-rewind-hidden')
          continue
        }
        if (!btn) {
          btn = document.createElement('button')
          btn.type = 'button'
          btn.className = rewind.className + ' cue-edit'
          btn.classList.remove('cue-rewind-hidden')
          const label = LABEL()
          btn.setAttribute('aria-label', label)
          btn.title = label
          btn.innerHTML = PENCIL
          btn.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation()
            const item = btn.closest(ITEM)
            if (item) startEdit(item)
          })
          // コピーの隣に置く
          let copy = row.querySelector('button:has(> svg.lucide-copy)')
          while (copy && copy.parentElement !== row) copy = copy.parentElement
          if (copy) copy.after(btn); else rewind.before(btn)
        }
        if (!rewind.classList.contains('cue-rewind-hidden')) rewind.classList.add('cue-rewind-hidden')
        // 並びを他メッセージと揃えて「コピー・書き換え・時刻」にする（時刻を末尾へ。並べ替えと余白は CSS）
        if (!row.classList.contains('cue-actrow')) {
          row.classList.add('cue-actrow')
          for (const c of row.children) if (c.tagName !== 'BUTTON' && !c.querySelector('button')) c.classList.add('cue-time')
        }
        const off = rewind.disabled || rewind.getAttribute('aria-disabled') === 'true'
        if (btn.disabled !== off) btn.disabled = off
      }
      if (edit && (!edit.ed.isConnected || !itemById(edit.root, edit.id)) && !committing) endEdit(false) // 別のタブへ移った・会話が変わった
    }
    const affectsEdit = (records) => records.some((record) => {
      if (!affectsControls(record)) return false
      // Reveal events refresh the pane. Keep tracking detached editors during edits.
      return edit || !record.target.closest(ROOT)?.closest('[inert], [hidden]')
    })
    const IGNORED_SUBTREE = '[data-terminal-tab-id], [data-sidebar-projects-list], [data-orca-status-bar], .titlebar'
    const hasElementNode = (nodes) => {
      for (const node of nodes) if (node.nodeType === 1) return true
      return false
    }
    const affectsControls = (record) => {
      const { target, type, attributeName } = record
      if (!target || target.nodeType !== 1) return false
      if (type === 'attributes') {
        if (attributeName === 'disabled' || attributeName === 'aria-disabled') {
          return target.matches(REWIND) && target.closest(ITEM)
        }
        if (attributeName === 'hidden' || attributeName === 'inert') {
          return target.matches(ROOT) || Boolean(target.querySelector(ROOT))
        }
        return Boolean(target.closest(CHAT))
      }
      if (!hasElementNode(record.addedNodes) && !hasElementNode(record.removedNodes)) return false
      if (target.closest(IGNORED_SUBTREE)) return false
      // Text and tool output can stream inside the chat without changing the composer or rewind controls.
      const parts = target.closest(CHAT) ? EDIT_PARTS : CHAT
      return affectsSelector([record], parts, false)
    }
    let frame = null
    const mo = resources.observer((records) => {
      if (frame !== null || !pref('enableEditRewrite') || !affectsEdit(records)) return
      frame = resources.frame(() => { frame = null; decorate() })
    })
    mo.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['disabled', 'aria-disabled', 'data-native-chat-composer-scope', 'data-native-chat-message-id', 'hidden', 'inert'] })
    decorate()
    const unsubEditPref = onPrefChange(() => {
      if (pref('enableEditRewrite')) decorate()
      else {
        try { endEdit(true) } finally { cleanupDom() }
      }
    })
    features.edit = { stop: () => {
      editStopped = true
      unsubEditPref()
      mo.disconnect()
      if (frame !== null) resources.cancelFrame(frame)
      try { endEdit(true) } finally {
        document.removeEventListener('keydown', onKey, true)
        document.removeEventListener('keydown', onEsc, true)
        document.removeEventListener('click', onClick, true)
        cleanupDom()
      }
    } }
  })
}
