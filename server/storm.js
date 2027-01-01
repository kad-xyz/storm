// Board API over a folder of `<slug>.md` files: REST + server-sent events.
import fs from 'node:fs'
import path from 'node:path'
import { parse, applyOps } from '../src/core/format.js'
import { answerLine, parseChat, pendingQuestions } from '../src/core/chat.js'
import { createAgents } from './agent.js'
import { runClaude } from './claude.js'

const SEGMENT_RE = /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u
const CHAT = '.chat.md'
const isBoardFile = (n) => n.endsWith('.md') && !n.endsWith(CHAT)
// `board` or `project/block`: a project is a folder of blocks, each a board of its own.
const validSlug = (slug) => {
  const parts = slug.split('/')
  return parts.length <= 2 && parts.every((p) => SEGMENT_RE.test(p) && !p.includes('..') && !p.endsWith('.chat'))
}

export function createStorm({ boardsDir, runAgent = runClaude }) {
  fs.mkdirSync(boardsDir, { recursive: true })
  const clients = new Set()
  const knownChat = new Map() // slug -> last chat text seen or written
  const known = new Map() // slug -> last text seen or written; changes are broadcast only when it differs
  const timers = new Map()

  const file = (slug, ext = '.md') => path.join(boardsDir, slug + ext)
  const readChat = (slug) => {
    try { return fs.readFileSync(file(slug, CHAT), 'utf8') } catch { return '' }
  }
  const boardSlugs = () => fs.readdirSync(boardsDir, { withFileTypes: true }).flatMap((e) => {
    if (e.isFile() && isBoardFile(e.name)) return [e.name.slice(0, -3)]
    if (!e.isDirectory() || e.name.startsWith('.')) return []
    return fs.readdirSync(path.join(boardsDir, e.name)).filter(isBoardFile).map((n) => `${e.name}/${n.slice(0, -3)}`)
  }).sort()
  for (const slug of boardSlugs()) {
    known.set(slug, fs.readFileSync(file(slug), 'utf8'))
    knownChat.set(slug, readChat(slug))
  }
  const broadcast = (payload, type = 'board') => {
    const msg = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`
    clients.forEach((res) => res.write(msg))
  }

  const watcher = fs.watch(boardsDir, { recursive: true }, (_, name) => {
    if (!name || !name.endsWith('.md')) return
    const isChat = name.endsWith(CHAT)
    const slug = name.slice(0, isChat ? -CHAT.length : -3)
    if (!validSlug(slug)) return
    const timerKey = name
    clearTimeout(timers.get(timerKey))
    timers.set(timerKey, setTimeout(() => {
      timers.delete(timerKey)
      if (isChat) {
        const chat = readChat(slug)
        if (chat !== knownChat.get(slug)) {
          knownChat.set(slug, chat)
          broadcast({ slug, chat }, 'chat')
        }
        return
      }
      let text
      try { text = fs.readFileSync(file(slug), 'utf8') } catch { text = null }
      if (text === (known.get(slug) ?? null)) return
      if (text === null) known.delete(slug)
      else known.set(slug, text)
      broadcast({ slug, text, origin: 'file' })
    }, 50))
  })

  const json = (res, status, body) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(body))
  }
  const readBody = (req) => new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => {
      data += c
      if (data.length > 1e6) req.destroy(new Error('body too large'))
    })
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')) } catch (e) { reject(e) } })
    req.on('error', reject)
  })
  const appendChat = (slug, lines) => {
    if (!lines.length) return readChat(slug)
    const chat = readChat(slug)
    const next = chat + (chat && !chat.endsWith('\n') ? '\n' : '') + lines.join('\n') + '\n'
    fs.writeFileSync(file(slug, CHAT), next)
    knownChat.set(slug, next)
    broadcast({ slug, chat: next }, 'chat')
    return next
  }
  const agents = createAgents({
    boardsDir, runAgent, appendChat, readChat,
    onState: (slug, s) => broadcast({ slug, ...s }, 'agent'),
  })
  const readExtras = (slug) => {
    try { return JSON.parse(fs.readFileSync(file(slug, '.layout.json'), 'utf8')).extras ?? [] } catch { return [] }
  }

  async function middleware(req, res, next) {
    const url = new URL(req.url, 'http://x')
    if (!url.pathname.startsWith('/api/')) return next()
    // Only this page may write: other sites could otherwise post "simple" requests to localhost.
    if (req.method !== 'GET') {
      const origin = req.headers.origin
      if (origin && new URL(origin).host !== req.headers.host) return json(res, 403, { error: 'foreign origin' })
      if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'json only' })
    }
    try {
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
        res.write(': hi\n\n')
        clients.add(res)
        req.on('close', () => clients.delete(res))
        return
      }
      if (url.pathname === '/api/boards' && req.method === 'GET') {
        const list = boardSlugs().map((slug) => {
          const { title, phase } = parse(fs.readFileSync(file(slug), 'utf8'))
          return {
            slug, title: title || slug, phase,
            project: slug.includes('/') ? slug.split('/')[0] : null,
            waiting: pendingQuestions(readChat(slug)),
            agent: agents.state(slug),
          }
        })
        return json(res, 200, list)
      }
      const m = /^\/api\/boards\/([^/]+)(?:\/(ops|extras|answer|say))?$/.exec(url.pathname)
      if (!m) return json(res, 404, { error: 'not found' })
      const slug = decodeURIComponent(m[1])
      if (!validSlug(slug)) return json(res, 400, { error: 'bad slug' })
      if (!fs.existsSync(file(slug))) return json(res, 404, { error: 'board not found' })

      if (!m[2] && req.method === 'GET') {
        return json(res, 200, {
          text: fs.readFileSync(file(slug), 'utf8'), extras: readExtras(slug), chat: readChat(slug), agent: agents.state(slug),
        })
      }
      if (m[2] === 'ops' && req.method === 'POST') {
        const { ops = [], clientId = 'page', base } = await readBody(req)
        const current = fs.readFileSync(file(slug), 'utf8')
        const { text, assigned } = applyOps(current, ops, base ?? current)
        if (text !== current) {
          known.set(slug, text)
          fs.writeFileSync(file(slug), text)
          broadcast({ slug, text, origin: clientId })
        }
        return json(res, 200, { text, assigned })
      }
      if (m[2] === 'answer' && req.method === 'POST') {
        const { id, option } = await readBody(req)
        const chat = readChat(slug)
        const line = answerLine(chat, id, option)
        if (!line) return json(res, 400, { error: 'no such question or option' })
        const next = appendChat(slug, [line])
        const ask = parseChat(chat).find((q) => q.kind === 'ask' && q.id === id)
        agents.say(slug, `Ответ кнопкой на вопрос «${ask.text}»: ${option}`)
        return json(res, 200, { chat: next })
      }
      if (m[2] === 'say' && req.method === 'POST') {
        const { text } = await readBody(req)
        const msg = String(text ?? '').replace(/\s+/g, ' ').trim()
        if (!msg) return json(res, 400, { error: 'empty message' })
        const next = appendChat(slug, [`user: ${msg}`])
        agents.say(slug, msg)
        return json(res, 200, { chat: next })
      }
      if (m[2] === 'extras' && req.method === 'PUT') {
        const { extras = [] } = await readBody(req)
        fs.writeFileSync(file(slug, '.layout.json'), JSON.stringify({ extras }, null, 1))
        return json(res, 200, { ok: true })
      }
      return json(res, 405, { error: 'method not allowed' })
    } catch (e) {
      return json(res, 500, { error: String(e.message ?? e) })
    }
  }

  return {
    middleware,
    agentState: agents.state,
    close() {
      watcher.close()
      timers.forEach(clearTimeout)
      clients.forEach((res) => res.end())
    },
  }
}

export function stormPlugin({ boardsDir } = {}) {
  return {
    name: 'storm',
    configureServer(server) {
      if (process.env.VITEST) return
      const storm = createStorm({ boardsDir: boardsDir ?? path.join(server.config.root, 'boards') })
      server.middlewares.use(storm.middleware)
      server.httpServer?.on('close', storm.close)
    },
  }
}
