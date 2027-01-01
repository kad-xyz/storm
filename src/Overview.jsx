import { PHASES } from './phases.js'

function Card({ board, title = board.title }) {
  const step = board.phase && PHASES[board.phase - 1]
  const busy = board.agent.state === 'thinking'
  return (
    <a className="card" href={`#/${board.slug}`}>
      <b>{title}</b>
      <span className="meta">{step ? `Шаг ${board.phase}/${PHASES.length} · ${step.title}` : 'Шаг не задан'}</span>
      <span className="flags">
        <span className={`dot${busy ? ' busy' : ''}`} />
        {busy ? board.agent.label ?? 'думает…' : 'на связи'}
        {board.waiting > 0 && <span className="badge">{board.waiting}</span>}
      </span>
    </a>
  )
}

// Home: every project and loose board.
export default function Overview({ boards }) {
  const projects = [...new Set(boards.map((b) => b.project).filter(Boolean))]
  return (
    <div className="overview">
      <h2>Доски</h2>
      <div className="grid">
        {projects.map((p) => {
          const blocks = boards.filter((b) => b.project === p)
          const waiting = blocks.reduce((n, b) => n + b.waiting, 0)
          return (
            <a key={p} className="card" href={`#/${p}`}>
              <b>{p}</b>
              <span className="meta">Блоков: {blocks.length}</span>
              <span className="flags">{waiting > 0 && <>Ждут ответа <span className="badge">{waiting}</span></>}</span>
            </a>
          )
        })}
        {boards.filter((b) => !b.project).map((b) => <Card key={b.slug} board={b} />)}
      </div>
    </div>
  )
}
