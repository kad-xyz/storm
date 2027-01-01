import { useEffect, useRef, useState } from 'react'
import { parseChat } from './core/chat.js'
import { PHASES } from './phases.js'

const clock = (ms) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

// Time on the current step, kept per block so it survives a reload.
function useStepClock(slug, phase) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const key = `storm.step.${slug}.${phase}`
  const start = Number(localStorage.getItem(key)) || now
  if (!localStorage.getItem(key)) localStorage.setItem(key, String(start))
  return clock(Math.max(0, now - start))
}

function StepCard({ slug, phase, busy, onDone }) {
  const time = useStepClock(slug, phase)
  const step = PHASES[phase - 1]
  const from = Math.max(0, phase - 2)
  const shown = PHASES.slice(from, phase + 1)
  return (
    <section className="step">
      <div className="head">
        <b>Шаг {phase}/{PHASES.length} · {step.title}</b>
        <time>{time}</time>
      </div>
      <div className="trail" title={step.hint}>
        {shown.map((p, i) => `${from + i + 1} ${p.title}${from + i + 1 < phase ? ' ✓' : ''}`).join(' · ')}
        {phase + 1 < PHASES.length && ' …'}
      </div>
      <button className="done" disabled={busy} onClick={() => onDone(`Шаг ${phase} «${step.title}» готов, переходим дальше`)}>Готово ›</button>
    </section>
  )
}

// One block's agent: its step, its chat, its questions.
export default function ChatPanel({ slug, phase, chat, agent, onAnswer, onShow, onSay, onClose }) {
  const msgs = parseChat(chat)
  const list = useRef(null)
  const [draft, setDraft] = useState('')
  // Scroll the list itself: scrollIntoView would also drag the project grid around it.
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight }, [chat, agent?.state])
  const busy = agent?.state === 'thinking'
  const submit = (e) => {
    e.preventDefault()
    if (!draft.trim()) return
    onSay(draft.trim())
    setDraft('')
  }

  return (
    <aside className="chat">
      <header>
        <span className={`dot${busy ? ' busy' : ''}`} />
        <b>Агент блока</b>
        <span className="status">{busy ? agent.label ?? 'думает…' : 'на связи'}</span>
        {onClose && <button className="close" onClick={onClose} title="Свернуть">›</button>}
      </header>
      {phase && PHASES[phase - 1] && <StepCard slug={slug} phase={phase} busy={busy} onDone={onSay} />}
      <div className="msgs" ref={list}>
        {!msgs.length && <div className="none">Напишите агенту, что разбираем в этом блоке</div>}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.kind}${m.ref ? ' linked' : ''}`} onClick={() => m.ref && onShow(m.ref)}>
            <div className="who">{m.kind === 'user' ? 'вы' : 'агент'}{m.ref && <span className="ref"> · к стикеру</span>}</div>
            <div>{m.text}</div>
            {m.kind === 'ask' && (
              <div className="opts">
                {m.options.map((o) => (
                  <button
                    key={o}
                    className={m.answer === o ? 'chosen' : ''}
                    disabled={m.answer !== null}
                    onClick={(e) => { e.stopPropagation(); onAnswer(m.id, o) }}
                  >{o}</button>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="msg agent typing">{agent.label ?? 'думает'}…</div>}
      </div>
      <form className="say" onSubmit={submit}>
        <textarea
          value={draft}
          placeholder="Написать агенту…"
          rows={1}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e) }}
        />
      </form>
    </aside>
  )
}
