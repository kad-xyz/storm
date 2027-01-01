import { useCallback, useEffect, useRef, useState } from 'react'
import { Excalidraw, CaptureUpdateAction } from '@excalidraw/excalidraw'
import { parse } from './core/format.js'
import { dropTarget, layout } from './core/layout.js'
import { pendingQuestions } from './core/chat.js'
import { zoomAt } from './core/zoom.js'
import { toElements } from './scene.js'
import { STICKERS } from './stickers.js'
import { answer, say, clientId, getBoard, postOps, putExtras, subscribe } from './api.js'
import ChatPanel from './ChatPanel.jsx'
import { elementId } from './ids.js'
import { sceneToOps } from './diff.js'

const signature = (els) => els.map((e) => `${e.id}:${e.version}`).join(',')

// A canvas is heavy: it is created only when its frame first scrolls into view.
function useSeen(ref) {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (seen || !ref.current) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: '200px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [seen, ref])
  return seen
}

// Excalidraw hears Safari's trackpad pinch on document, so every canvas of a page would zoom as one.
// The pinch is stopped on its way down and zooms only the canvas under the fingers.
function usePinch(box, apiRef) {
  useEffect(() => {
    let initial = null
    const onGesture = (e) => {
      e.preventDefault()
      e.stopPropagation()
      const api = apiRef.current
      if (e.type === 'gesturestart') initial = api && box.current?.contains(e.target) ? api.getAppState().zoom.value : null
      else if (e.type === 'gestureend') initial = null
      else if (initial) api.updateScene({ appState: zoomAt(api.getAppState(), e.clientX, e.clientY, initial * e.scale), captureUpdate: CaptureUpdateAction.NEVER })
    }
    const types = ['gesturestart', 'gesturechange', 'gestureend']
    types.forEach((t) => document.addEventListener(t, onGesture, true))
    return () => types.forEach((t) => document.removeEventListener(t, onGesture, true))
  }, [box, apiRef])
}

// One block: canvas and its own agent. `full` fills the page, otherwise it is a frame in the project grid.
export default function Block({ slug, title, full }) {
  const [board, setBoard] = useState(null)
  const [missing, setMissing] = useState(false)
  const [chat, setChat] = useState('')
  const [agent, setAgent] = useState({ state: 'idle', label: null })
  const [chatOpen, setChatOpen] = useState(() => !full || localStorage.getItem('storm.chat') !== 'closed')
  const frame = useRef(null)
  const seen = useSeen(frame)
  const hovered = useRef(full)
  const apiRef = useRef(null)
  const canvas = useRef(null)
  usePinch(canvas, apiRef)
  const state = useRef({ text: null, extras: [], placed: [], pending: null, timer: null })

  const fit = () => apiRef.current?.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: full ? 0.82 : 0.92, maxZoom: 1 })

  const render = useCallback((text, extras = state.current.extras) => {
    const parsed = parse(text)
    const placed = layout(parsed)
    Object.assign(state.current, { text, extras, placed, board: parsed, extrasSig: signature(extras), pending: null })
    setBoard(parsed)
    apiRef.current?.updateScene({
      elements: [...toElements(placed), ...extras],
      captureUpdate: CaptureUpdateAction.NEVER,
    })
  }, [])

  // Push canvas edits back to the board file once a gesture or text edit is over.
  const sync = useCallback(async () => {
    const api = apiRef.current
    const st = state.current
    if (!api || st.text === null) return
    if (api.getAppState().editingTextElement) return
    const { ops, extras, moved } = sceneToOps(st.placed, api.getSceneElementsIncludingDeleted(), st.board)
    if (signature(extras) !== st.extrasSig) {
      st.extras = extras
      st.extrasSig = signature(extras)
      putExtras(slug, extras).catch(() => {})
    }
    if (ops.length) {
      const res = await postOps(slug, ops, st.text).catch(() => null)
      render(res ? res.text : st.pending ?? st.text)
    } else if (st.pending !== null) {
      render(st.pending)
    } else if (moved) {
      render(st.text)
    }
  }, [render, slug])

  const onChange = useCallback((_, appState) => {
    clearTimeout(state.current.timer)
    state.current.timer = null
    if (appState.editingTextElement || appState.cursorButton === 'down') return
    state.current.timer = setTimeout(() => { state.current.timer = null; sync() }, 300)
  }, [sync])

  const addSticker = useCallback(async (type) => {
    const api = apiRef.current
    const st = state.current
    if (!api || st.text === null) return
    const { scrollX, scrollY, zoom, width, height } = api.getAppState()
    const x = -scrollX + width / 2 / zoom.value
    const y = -scrollY + height / 2 / zoom.value
    const res = await postOps(slug, [{ op: 'add', type, text: STICKERS[type].placeholder, ...dropTarget(st.board, type, x, y) }], st.text).catch(() => null)
    if (res) render(res.text)
  }, [render, slug])

  // Option+1…8 adds a sticker to the block under the cursor (plain digits are Excalidraw tool shortcuts).
  useEffect(() => {
    const types = Object.keys(STICKERS)
    const onKey = (e) => {
      const n = /^Digit([1-8])$/.exec(e.code)
      if (!n || !e.altKey || !hovered.current || apiRef.current?.getAppState().editingTextElement) return
      e.preventDefault()
      e.stopPropagation()
      addSticker(types[Number(n[1]) - 1])
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [addSticker])

  useEffect(() => {
    let live = true
    getBoard(slug)
      .then(({ text, extras, chat, agent }) => {
        if (!live) return
        render(text, extras)
        setChat(chat ?? '')
        setAgent(agent ?? { state: 'idle', label: null })
        setTimeout(fit, 50)
      })
      .catch(() => { if (live) setMissing(true) })
    return () => { live = false }
  }, [slug, render])

  useEffect(() => subscribe({
    board: (msg) => {
      if (msg.slug !== slug || msg.origin === clientId) return
      if (msg.text === null) { setMissing(true); return }
      setMissing(false)
      const busy = apiRef.current?.getAppState()
      // While typing, dragging or with an edit not yet sent, the incoming text waits for sync().
      if (busy?.editingTextElement || busy?.cursorButton === 'down' || state.current.timer) state.current.pending = msg.text
      else render(msg.text)
    },
    chat: (msg) => { if (msg.slug === slug) setChat(msg.chat) },
    agent: (msg) => { if (msg.slug === slug) setAgent({ state: msg.state, label: msg.label }) },
  }), [render, slug])

  const toggleChat = (open) => {
    setChatOpen(open)
    localStorage.setItem('storm.chat', open ? 'open' : 'closed')
  }

  // Select and centre the sticker a comment is about.
  const showSticker = useCallback((ref) => {
    const api = apiRef.current
    const el = api?.getSceneElements().find((e) => e.id === elementId(ref))
    if (!el) return
    api.updateScene({ appState: { selectedElementIds: { [el.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER })
    api.scrollToContent(el, { animate: true })
  }, [])

  const onSay = (text) => say(slug, text).then((r) => setChat(r.chat)).catch(() => {})
  const onAnswer = (id, option) => answer(slug, id, option).then((r) => setChat(r.chat)).catch(() => {})
  const waiting = pendingQuestions(chat)

  return (
    <section ref={frame} className={`frame${full ? ' full' : ''}`} onMouseEnter={() => { hovered.current = true }} onMouseLeave={() => { hovered.current = full }}>
      <div className="top">
        {full ? <span className="name" /> : <a className="name" href={`#/${slug}`}>{title}</a>}
        <button className="tool" onClick={() => state.current.text !== null && (render(state.current.text), fit())}>Выровнять</button>
        {!full && <a className="tool" href={`#/${slug}`} title="Открыть на весь экран">⤢</a>}
        {full && !chatOpen && (
          <button className="tool" onClick={() => toggleChat(true)}>
            Агент{waiting > 0 && <span className="badge">{waiting}</span>}
          </button>
        )}
      </div>
      <div className="work">
        <div className="canvas" ref={canvas}>
          {missing ? (
            <div className="empty">Доска «{slug}» не найдена</div>
          ) : seen && (
            <>
              <Excalidraw
                excalidrawAPI={(api) => {
                  apiRef.current = api
                  if (import.meta.env.DEV) window.storm = { api, state: state.current }
                  if (state.current.text !== null) setTimeout(() => render(state.current.text), 0)
                  // The canvas measures itself a moment after mount.
                  setTimeout(fit, 150)
                }}
                onChange={onChange}
                langCode="ru-RU"
                initialData={{ appState: { viewBackgroundColor: '#ffffff' } }}
              />
              <div className="palette">
                {Object.entries(STICKERS).map(([type, s], i) => (
                  <button key={type} style={{ background: s.color }} title={`${s.label} (⌥${i + 1})`} onClick={() => addSticker(type)} />
                ))}
              </div>
            </>
          )}
        </div>
        {chatOpen && !missing && (
          <ChatPanel slug={slug} phase={board?.phase} chat={chat} agent={agent} onAnswer={onAnswer} onShow={showSticker} onSay={onSay} onClose={full ? () => toggleChat(false) : undefined} />
        )}
      </div>
    </section>
  )
}
