import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createPoseCaptcha, defaults, validate, memoryStore, nodeHandler } from '../lib/server.js'
export async function studio(file) {
  let raw = await readFile(file, 'utf8').catch((err) => {
    if (err.code !== 'ENOENT') throw err
    return ''
  })
  let config = raw ? validate(JSON.parse(raw)) : defaults()
  const db = memoryStore()
  const port = Number(process.env.POSECAPTCHA_STUDIO_PORT || 4190)
  let saving = false
  const previews = new Map()
  const types = {
    js: 'text/javascript',
    html: 'text/html',
    css: 'text/css',
    svg: 'image/svg+xml',
    png: 'image/png',
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'",
    )
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=()')
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    const host = req.headers.host
    const boundPort = server.address().port
    if (
      !['127.0.0.1:' + boundPort, 'localhost:' + boundPort].includes(host) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return send(403, { error: 'Invalid host' })
    const origin = 'http://' + host
    const url = new URL(req.url, origin)
    if (url.pathname === '/api/posecaptcha') {
      if (!previews.has(origin)) {
        const captcha = createPoseCaptcha({ config, origin, action: 'studio', store: db })
        previews.set(origin, nodeHandler(captcha.handle))
      }
      return previews.get(origin)(req, res)
    }
    if (url.pathname === '/config' && req.method === 'GET')
      return send(200, { config, key: !!process.env.TYPESAFE_API_KEY })
    if (url.pathname === '/defaults' && req.method === 'GET') return send(200, defaults())
    if (url.pathname === '/config' && req.method === 'POST') {
      if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
        return send(403, { error: 'Invalid request' })
      if (saving) return send(409, { error: 'A save is already in progress.' })
      saving = true
      try {
        const parts = []
        let size = 0
        for await (const b of req) {
          if ((size += b.length) > 1000000)
            return send(413, { error: 'Configuration is too large.' })
          parts.push(b)
        }
        const next = validate(JSON.parse(Buffer.concat(parts).toString()))
        const disk = await readFile(file, 'utf8').catch((err) => {
          if (err.code !== 'ENOENT') throw err
          return ''
        })
        if (disk !== raw)
          return send(409, { error: 'The config changed on disk. Reload Studio before saving.' })
        const temp = file + '.' + crypto.randomUUID() + '.tmp'
        const text = JSON.stringify(next, null, 2) + '\n'
        await writeFile(temp, text, { flag: 'wx' })
        await rename(temp, file)
        raw = text
        config = next
        previews.clear()
        return send(200, { ok: true })
      } catch (e) {
        return send(400, { error: e.message })
      } finally {
        saving = false
      }
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    if (
      !/^\/(index.html|studio.js|studio.css|posecaptcha\/(index.html|app.js|style.css|seal.svg|signal.png))$/.test(
        path,
      )
    )
      return send(404, {})
    try {
      const body = await readFile(
        new URL((path.startsWith('/posecaptcha/') ? '../public' : '.') + path, import.meta.url),
      )
      res.writeHead(200, { 'content-type': types[path.split('.').pop()] })
      res.end(body)
    } catch {
      send(404, {})
    }
  })
  async function listen(number) {
    server.listen(number, '127.0.0.1')
    await once(server, 'listening')
  }
  try {
    await listen(port)
  } catch (error) {
    if (error.code !== 'EADDRINUSE' || process.env.POSECAPTCHA_STUDIO_PORT) throw error
    await listen(0)
  }
  const origin = 'http://127.0.0.1:' + server.address().port
  console.log('poseCAPTCHA Studio: ' + origin)
  if (process.env.BROWSER === 'none') return
  const command = { darwin: 'open', win32: 'explorer.exe', linux: 'xdg-open' }[process.platform]
  if (command) spawn(command, [origin], { stdio: 'ignore' }).on('error', () => {})
}
