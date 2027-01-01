import { useEffect, useState } from 'react'
import { listBoards, subscribe } from './api.js'
import Block from './Block.jsx'
import Overview from './Overview.jsx'

const slugFromHash = () => decodeURIComponent(location.hash.replace(/^#\/?/, ''))

export default function App() {
  const [boards, setBoards] = useState(null)
  const [slug, setSlug] = useState(slugFromHash)
  const [online, setOnline] = useState(true)

  useEffect(() => {
    const onHash = () => setSlug(slugFromHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const refresh = () => listBoards().then(setBoards)
    refresh()
    return subscribe({ board: refresh, chat: refresh, agent: refresh, link: setOnline })
  }, [])

  const list = boards ?? []
  const isProject = list.some((b) => b.project === slug)
  const project = isProject ? slug : slug.includes('/') ? slug.split('/')[0] : null
  const siblings = list.filter((b) => b.project === project)
  const scope = project ? siblings : list
  const nextWaiting = scope.find((b) => b.waiting > 0)
  const totalWaiting = scope.reduce((n, b) => n + b.waiting, 0)
  const single = slug && !isProject

  return (
    <div className="app">
      <header className="bar">
        <nav className="crumbs">
          <a href="#/">Доски</a>
          {project && <><i>/</i><a href={`#/${project}`}>{project}</a></>}
          {single && <i>/</i>}
          {single && (project ? (
            <select value={slug} onChange={(e) => { location.hash = `#/${e.target.value}` }}>
              {siblings.map((b) => <option key={b.slug} value={b.slug}>{b.title}</option>)}
            </select>
          ) : <b>{list.find((b) => b.slug === slug)?.title ?? slug}</b>)}
        </nav>
        <span className="spacer" />
        <span className="link"><span className={`dot${online ? '' : ' off'}`} />{online ? 'на связи' : 'нет связи'}</span>
        <a className="bell" href={nextWaiting ? `#/${nextWaiting.slug}` : undefined} title="Вопросы агентов, ждущие ответа">
          🔔{totalWaiting > 0 && <span className="badge">{totalWaiting}</span>}
        </a>
      </header>
      {!slug && <Overview boards={list} />}
      {isProject && (
        <div className="blocks">
          {siblings.map((b) => <Block key={b.slug} slug={b.slug} title={b.title} />)}
        </div>
      )}
      {single && boards && <Block key={slug} slug={slug} full />}
    </div>
  )
}
