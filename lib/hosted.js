import { createHash, timingSafeEqual } from 'node:crypto'
const sha = (s) => createHash('sha256').update(s).digest('hex')
const error = (status) =>
  Response.json(
    { error: status === 403 ? 'origin' : 'service' },
    { status, headers: { 'cache-control': 'no-store' } },
  )
const fields = ['content-type', 'x-pose-op', 'x-pose-ticket', 'x-pose-answer']
function forwarded(req) {
  const headers = new Headers()
  for (const k of fields) if (req.headers.has(k)) headers.set(k, req.headers.get(k))
  const cookie = req.headers
    .get('cookie')
    ?.split(/;\s*/)
    .find((x) => /^__Host-posecaptcha=[\w-]{43}$/.test(x))
  if (cookie) headers.set('cookie', cookie)
  return headers
}
function cleanURL(url) {
  const u = new URL(url)
  if (u.protocol !== 'https:' || u.username || u.password || u.hash || u.search)
    throw Error('Invalid gateway URL')
  return u
}
export function connectGateway(options) {
  const {
    POSECAPTCHA_GATEWAY: endpoint,
    POSECAPTCHA_SITE_KEY: site,
    POSECAPTCHA_SECRET: secret,
    POSECAPTCHA_ORIGIN: origin,
  } = process.env
  if (cleanURL(origin).origin !== origin || !site || !secret || secret.length < 32)
    throw Error('Incomplete hosted configuration')
  const url = cleanURL(endpoint)
  if (options.risk || options.verifyLiveness || options.judge || options.store)
    throw Error('Configure custom verification on the gateway')
  async function send(req, token) {
    if (req.method !== 'POST' || req.headers.get('origin') !== origin) return error(403)
    const headers = forwarded(req)
    headers.set('authorization', 'Bearer ' + secret)
    headers.set('x-site', site)
    headers.set('x-site-origin', origin)
    headers.set('x-site-action', options.action || 'default')
    const user = options.session ? await options.session(req) : null
    if (options.session && !user) return error(403)
    if (user) headers.set('x-site-session', sha(site + ':' + user))
    const client = options.clientId
      ? await options.clientId(req)
      : process.env.VERCEL
        ? req.headers.get('x-vercel-forwarded-for')
        : null
    if (client) headers.set('x-site-client', sha(site + ':' + client))
    if (token) headers.set('x-consume', token)
    const body = !token && headers.get('x-pose-op') === 'frame' ? req.body : null
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body,
      ...(body ? { duplex: 'half' } : {}),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    })
    const out = { 'cache-control': 'no-store', 'content-type': 'application/json' }
    const cookie = res.headers.get('set-cookie')?.match(/^__Host-posecaptcha=([\w-]{43});/)
    if (cookie)
      out['set-cookie'] =
        '__Host-posecaptcha=' +
        cookie[1] +
        '; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=3600'
    return new Response(res.body, { status: res.status, headers: out })
  }
  return {
    async handle(req) {
      try {
        return await send(req)
      } catch {
        return error(503)
      }
    },
    async verify(req, token) {
      if (typeof token !== 'string' || !/^[-\w]{43}$/.test(token)) return false
      try {
        const res = await send(req, token)
        return res.ok && (await res.json()).verified === true
      } catch {
        return false
      }
    },
  }
}
export function gatewayHandler(create, sites, store) {
  const clients = new Map()
  return async (req) => {
    try {
      if (req.method !== 'POST') return error(403)
      const site = req.headers.get('x-site')
      const entry = site && Object.hasOwn(sites, site) ? sites[site] : null
      const auth = req.headers.get('authorization') || ''
      if (
        !entry ||
        !/^Bearer .{32,}$/.test(auth) ||
        !/^[\da-f]{64}$/.test(entry.secretHash) ||
        !timingSafeEqual(
          Buffer.from(sha(auth.slice(7)), 'hex'),
          Buffer.from(entry.secretHash, 'hex'),
        ) ||
        cleanURL(entry.origin).origin !== entry.origin ||
        req.headers.get('x-site-origin') !== entry.origin ||
        !entry.action ||
        entry.action !== req.headers.get('x-site-action')
      )
        return error(403)
      if (!clients.has(site)) {
        if (!entry.config?.protect) throw Error('Protected policy required')
        clients.set(
          site,
          create({
            localOnly: true,
            origin: entry.origin,
            action: JSON.stringify([site, entry.action]),
            config: entry.config,
            store,
            clientId: (r) => r.headers.get('x-site-client'),
            gateway: true,
          }),
        )
      }
      const captcha = clients.get(site)
      const headers = forwarded(req)
      headers.set('origin', entry.origin)
      for (const name of ['x-site-client', 'x-site-session']) {
        const value = req.headers.get(name)
        if (value && /^[a-f0-9]{64}$/.test(value)) headers.set(name, value)
      }
      const token = req.headers.get('x-consume')
      const body = !token && headers.get('x-pose-op') === 'frame' ? req.body : null
      const local = new Request(entry.origin + '/api/posecaptcha', {
        method: 'POST',
        headers,
        body,
        ...(body ? { duplex: 'half' } : {}),
      })
      if (token)
        return Response.json(
          { verified: await captcha.verify(local, token) },
          { headers: { 'cache-control': 'no-store' } },
        )
      return await captcha.handle(local)
    } catch {
      return error(503)
    }
  }
}
