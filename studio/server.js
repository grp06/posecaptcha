import { projectInfo } from '../bin/readiness.js'
import { trackingAsset } from '../bin/tracking.js'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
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
  const trials = []
  function expire() {
    const cutoff = Date.now() - config.retentionMinutes * 60000
    while (trials.at(-1)?.at <= cutoff) trials.pop()
    for (const id of previews.keys())
      if (!trials.some((t) => id.endsWith(':' + t.id))) previews.delete(id)
  }
  setInterval(expire, 30000).unref()
  const types = {
    mjs: 'text/javascript',
    wasm: 'application/wasm',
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
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com; connect-src 'self' https://storage.googleapis.com https://challenges.cloudflare.com; frame-src 'self' https://challenges.cloudflare.com; frame-ancestors 'self'; object-src 'none'; base-uri 'none'",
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
    if (url.pathname === '/project' && req.method === 'GET') {
      try {
        return send(200, projectInfo(dirname(file), config))
      } catch {
        return send(400, { error: 'Check package.json and app directory.' })
      }
    }
    if (url.pathname === '/api/posecaptcha') {
      // Simulation is local to this preview server. The installed API ignores these headers.
      const simulation = req.headers['x-studio-risk']
      const risk = ['low', 'medium', 'high'].includes(simulation) ? simulation : null
      const id = req.headers['x-studio-trial']
      const trial = trials.find((t) => t.id === id)
      const cacheKey = origin + ':' + (risk || 'auto') + ':' + (trial?.id || '')
      if (!previews.has(cacheKey)) {
        const captcha = createPoseCaptcha({
          localOnly: true,
          config,
          origin,
          action: 'studio',
          store: db,
          risk: risk ? () => risk : undefined,
          clientId: () => (risk ? cacheKey : origin),
          onEvent(event) {
            if (!trial || trial.outcome) return
            if (event.type === 'started') {
              trial.camera = ['standard', 'absurd'].includes(event.method)
              trial.mode = event.mode
              trial.starts++
            }
            if (event.type === 'frame') trial.frames++
            if (event.type === 'providerError') trial.errors++
            if (event.type === 'fallback') trial.fallback = true
            trial.method = event.method
            if (['passed', 'blocked', 'rejected'].includes(event.type)) {
              trial.outcome = event.type
              trial.elapsedMs = event.elapsedMs
            }
          },
        })
        if (previews.size >= 120) previews.clear()
        previews.set(cacheKey, nodeHandler(captcha.handle))
      }
      return previews.get(cacheKey)(req, res)
    }
    if (url.pathname === '/trials') {
      expire()
      if (req.method === 'GET')
        return send(
          200,
          trials.map(({ at, ...row }) => row),
        )
      if (
        req.method !== 'POST' ||
        req.headers.origin !== origin ||
        req.headers['content-type'] !== 'application/json'
      )
        return send(403, {})
      const parts = []
      let size = 0
      for await (const b of req) {
        if ((size += b.length) > 1024) return send(413, {})
        parts.push(b)
      }
      let data
      try {
        data = JSON.parse(Buffer.concat(parts).toString())
      } catch {
        return send(400, {})
      }
      if (data?.op === 'clear') {
        trials.length = 0
        previews.clear()
        return send(200, {})
      }
      if (data?.op === 'start') {
        const { sample, device, lighting } = data
        if (
          !['person', 'recording', 'synthetic', 'photo', 'unlabeled'].includes(sample) ||
          !['desktop', 'mobile', 'other'].includes(device) ||
          !['normal', 'dim', 'backlit', 'unknown'].includes(lighting)
        )
          return send(400, {})
        const trial = {
          at: Date.now(),
          id: crypto.randomUUID(),
          mode: config.mode,
          sample,
          device,
          lighting,
          starts: 0,
          frames: 0,
          errors: 0,
        }
        trials.unshift(trial)
        if (trials.length > 100) trials.pop()
        return send(200, trial)
      }
      const trial = trials.find((t) => t.id === data?.id)
      if (!trial) return send(404, {})
      if (trial.outcome) return send(200, trial)
      if (data.op === 'denied') trial.denied = true
      else if (['failed', 'abandoned'].includes(data.op)) trial.outcome = data.op
      else return send(400, {})
      return send(200, trial)
    }
    if (url.pathname === '/config' && req.method === 'GET')
      return send(200, {
        config,
        key: !!process.env.TYPESAFE_API_KEY,
        turnstile: !!(process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY),
      })
    if (url.pathname === '/defaults' && req.method === 'GET')
      return send(200, { ...defaults(), action: config.action })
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
        expire()
        previews.clear()
        return send(200, { ok: true })
      } catch (e) {
        return send(400, { error: e.message })
      } finally {
        saving = false
      }
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    const asset =
      path === '/posecaptcha/tracking/hand.task' && config.localModel
        ? join(dirname(file), 'public/posecaptcha/tracking/hand.task')
        : path.startsWith('/posecaptcha/tracking/') &&
          trackingAsset(path.slice('/posecaptcha/tracking/'.length))
    if (
      !asset &&
      !/^\/(index.html|studio.js|studio.css|metrics.js|posecaptcha\/(index.html|app.js|work.js|tracker.js|style.css|seal.svg|signal.png))$/.test(
        path,
      )
    )
      return send(404, {})
    try {
      const body = await readFile(
        asset ||
          new URL((path.startsWith('/posecaptcha/') ? '../public' : '.') + path, import.meta.url),
      )
      res.writeHead(200, { 'content-type': types[path.split('.').pop()] || 'text/plain' })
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
