import { connectGateway, gatewayHandler } from './hosted.js'
import { randomBytes, randomInt, createHash } from 'node:crypto'
import {
  route,
  nextGesture,
  beginWork,
  verifyWork,
  verifyTurnstile,
  turnstileKeys,
} from './policy.js'
import { newSession, decision, diditReady } from './didit.js'
import { validate } from './config.js'
import { classify, temporaryFailure } from './judge.js'
import { memoryStore, redisStore } from './store.js'
export { defaults, validate } from './config.js'
export { memoryStore, redisStore } from './store.js'

const nonce = () => randomBytes(32).toString('base64url')
const hash = (value) => createHash('sha256').update(value).digest('hex')
const valid = (s) => typeof s === 'string' && /^[\w-]{43}$/.test(s)
const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store', ...headers } })
const fail = (error, status = 400) => json({ error }, status)
// Frameworks may bundle the widget route and protected route separately.
const local = (globalThis[Symbol.for('posecaptcha.dev')] ??= new Map())
function defaultStore(scope) {
  const e = process.env
  if (e.UPSTASH_REDIS_REST_URL || e.KV_REST_API_URL)
    return redisStore(
      e.UPSTASH_REDIS_REST_URL || e.KV_REST_API_URL,
      e.UPSTASH_REDIS_REST_TOKEN || e.KV_REST_API_TOKEN,
    )
  if (e.NODE_ENV === 'production' || e.VERCEL) throw new Error('Shared store required')
  if (!local.has(scope)) local.set(scope, memoryStore())
  return local.get(scope)
}

// Bound reads before allocating the complete upload.
async function frame(req) {
  if (req.headers.get('content-type') !== 'image/jpeg' || !req.body) return
  let size = 0
  const chunks = []
  for await (const part of req.body) {
    size += part.length
    if (size > 450000) return
    chunks.push(part)
  }
  const b = Buffer.concat(chunks)
  if (size < 64 || b[0] !== 255 || b[1] !== 216 || b.at(-2) !== 255 || b.at(-1) !== 217) return
  // Accept the baseline/progressive JPEG sizes emitted by the widget only.
  for (let i = 2; i + 9 < size && b[i] === 255;) {
    const marker = b[i + 1],
      length = b.readUInt16BE(i + 2)
    if (length < 2 || i + length + 2 > size || marker === 218) return
    if (marker === 192 || marker === 194)
      return b.readUInt16BE(i + 5) === 640 && b.readUInt16BE(i + 7) === 640 ? b : undefined
    i += 2 + length
  }
}

function requestOrigin(req) {
  const url = new URL(req.url)
  // Next.js can normalize a loopback IP to localhost in the URL. Require the
  // browser's actual Host, the same scheme and port, and an exact Origin match.
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) return url.origin
  const loopback = ['localhost', '127.0.0.1', '[::1]']
  const host = req.headers.get('host')
  if (!host || !loopback.includes(url.hostname)) return url.origin
  const suffix = url.port ? ':' + url.port : ''
  if (!loopback.some((name) => host === name + suffix)) return null
  return url.protocol + '//' + host
}

export function createPoseCaptcha(options = {}) {
  if (process.env.POSECAPTCHA_GATEWAY && !options.localOnly) return connectGateway(options)
  const config = validate(options.config)
  function previewFor(origin) {
    const keys = turnstileKeys()
    return (
      config.protect &&
      !process.env.VERCEL &&
      process.env.NODE_ENV !== 'production' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname) &&
      !keys.site &&
      !keys.secret &&
      !config.didit &&
      !config.requireLiveness &&
      !options.verifyLiveness
    )
  }
  const report = (type, state) => {
    if (!options.onEvent) return
    try {
      const event = {
        type,
        mode: config.mode,
        method: state?.method || 'none',
        elapsedMs: state ? Math.max(0, Date.now() - state.started) : 0,
      }
      Promise.resolve(options.onEvent(event)).catch(() => {})
    } catch {
      /* Metrics cannot determine verification. */
    }
  }
  const action = options.action || 'default'
  const prefix = 'pc:' + hash(action).slice(0, 20) + ':'
  const scope =
    prefix +
    hash(JSON.stringify([config, !!options.verifyLiveness, !!options.risk, !!options.judge])).slice(
      0,
      20,
    ) +
    ':'
  const pools = [1, 2, 3, 4, 5]
    .map((n) => config.questions.filter((q) => q.enabled && q.level === n))
    .filter((p) => p.length)
  const store = () => options.store || defaultStore(scope)
  const originFor = (req) => options.origin || process.env.POSECAPTCHA_ORIGIN || requestOrigin(req)
  const cookieName = (origin) =>
    origin.startsWith('https:') ? '__Host-posecaptcha' : 'posecaptcha'
  function sessionCookie(req, origin) {
    const value = req.headers
      .get('cookie')
      ?.split(/;\s*/)
      .find((k) => k.startsWith(cookieName(origin) + '='))
      ?.split('=')[1]
    return valid(value) ? value : null
  }
  async function binding(req, origin, cookie) {
    const user = options.gateway
      ? req.headers.get('x-site-session') || ''
      : options.session
        ? await options.session(req)
        : ''
    if (options.session && !user) throw new Error('Missing session')
    return {
      key: scope + hash(JSON.stringify([origin, cookie, user, previewFor(origin)])) + ':',
      user,
    }
  }
  function choose(state) {
    const pool = pools[state.round]
    let choices = pool.filter((q) => !state.used.includes(q.id))
    if (!choices.length) {
      state.used = []
      choices = pool.filter((q) => q.id !== state.id)
    }
    const q = choices[randomInt(choices.length)]
    state.id = q.id
    state.used.push(q.id)
    state.streak = 0
    state.misses = 0
  }
  const roundsFor = (state) =>
    state.method === 'standard' ? { easy: 2, medium: 3, hard: 4 }[config.difficulty] : config.rounds
  function question(state) {
    return state.method === 'standard'
      ? state.gesture
      : pools[state.round].find((q) => q.id === state.id)
  }
  async function handle(req) {
    try {
      const origin = originFor(req)
      if (req.method !== 'POST' || !origin || req.headers.get('origin') !== origin)
        return fail('origin', 403)
      const preview = previewFor(origin)
      const keys = turnstileKeys()
      if (config.protect && !preview && (!keys.site || !keys.secret)) return fail('provider', 503)
      if (config.didit && !diditReady()) return fail('liveness', 503)
      const op = req.headers.get('x-pose-op')
      if (!['start', 'swap', 'frame', 'fallback', 'answer', 'decision'].includes(op))
        return fail('operation')
      const now = Date.now()
      const existing = sessionCookie(req, origin)
      if (!existing && op !== 'start') return fail('expired', 409)
      const sid = existing || nonce(),
        { key, user } = await binding(req, origin, sid),
        db = store()
      const ip = options.clientId
        ? await options.clientId(req)
        : process.env.VERCEL
          ? req.headers.get('x-vercel-forwarded-for')
          : null
      const bucket =
        prefix + 'rate:' + hash(String(ip || user || 'shared')) + ':' + Math.floor(now / 60000)
      const rate = await db.count(bucket + (op === 'frame' ? ':frames' : ':starts'), 90)
      if (rate > (op === 'frame' ? config.framesPerMinute : 30)) return fail('rate', 429)
      const identity = user || ip
      let state,
        retryAfterMs,
        passed = false
      const cookieHeaders = existing
        ? {}
        : {
            'set-cookie':
              cookieName(origin) +
              '=' +
              sid +
              '; Path=/; HttpOnly; SameSite=Strict; Max-Age=3600' +
              (origin.startsWith('https:') ? '; Secure' : ''),
          }
      async function nextCheck(method) {
        const ticket = nonce()
        const ttl = Math.ceil((state.expires - Date.now()) / 1000)
        if (ttl < 1) return fail('expired', 409)
        state.method = method
        await db.put(key + 'turn:' + hash(ticket), state, ttl)
        return json({
          method,
          ticket,
          brand: config.brand,
          color: config.color,
          privacyUrl: config.privacyUrl,
          ...(method === 'didit'
            ? { url: state.liveness.url }
            : { challenge: state.challenge, siteKey: keys.site }),
        })
      }
      async function issue() {
        if (state.expires <= Date.now()) return fail('expired', 409)
        if (config.protect && !preview && !state.browserVerified) {
          beginWork(state, 'turnstile', config.difficulty)
          return nextCheck('turnstile')
        }
        if (config.didit && !state.live) {
          state.liveness = await newSession()
          return nextCheck('didit')
        }
        if (
          (config.requireLiveness || options.verifyLiveness) &&
          (!options.verifyLiveness ||
            (await options.verifyLiveness(req, { action, startedAt: state.started })) !== true)
        ) {
          report('blocked', state)
          return fail('liveness', 403)
        }
        if (state.expires <= Date.now()) return fail('expired', 409)
        const token = nonce()
        await db.put(key + 'proof:' + hash(token), true, 90)
        report('passed', state)
        return json({ passed: true, token, expiresIn: 90 })
      }
      if (op === 'start') {
        const starts =
          config.mode === 'adaptive' || options.risk
            ? await db.count(
                prefix + 'starts:' + hash(String(identity || key)) + ':' + Math.floor(now / 60000),
                90,
              )
            : 0
        let method = await route(config, options, req, starts, !!identity)
        if (
          preview &&
          method !== 'blocked' &&
          !options.judge &&
          !options.apiKey &&
          !process.env.TYPESAFE_API_KEY
        )
          method = 'invisible'
        state = {
          method,
          round: 0,
          used: [],
          started: now,
          expires: now + 600000,
          last: 0,
          seen: [],
        }
        if (method === 'invisible')
          beginWork(state, preview ? 'work' : config.invisibleCheck, config.difficulty)
        report('started', state)
        if (method === 'blocked') {
          report('blocked', state)
          return fail('blocked', 403)
        }
        if (config.requireLiveness && !options.verifyLiveness) return fail('liveness', 503)
        if (method === 'standard') nextGesture(state)
        else if (method === 'absurd') choose(state)
      } else {
        const id = req.headers.get('x-pose-ticket')
        if (!valid(id)) return fail('expired', 409)
        // Exactly one concurrent request may advance a given step.
        state = await db.take(key + 'turn:' + hash(id))
        if (!state || state.expires <= now) return fail('expired', 409)
        if (op === 'decision') {
          if (state.method !== 'didit' || !state.liveness || !config.didit)
            return fail('operation', 403)
          const result = await decision(state.liveness)
          if (result === 'pending') return nextCheck('didit')
          if (result !== 'approved') {
            report('rejected', state)
            return fail('liveness', 403)
          }
          state.live = true
          return await issue()
        }
        if (op === 'fallback') {
          if (config.fallback === 'none' || !['standard', 'absurd'].includes(state.method))
            return fail('operation', 403)
          beginWork(state, preview ? 'work' : config.fallback, config.difficulty)
          report('fallback', state)
        } else if (op === 'answer') {
          const answer = req.headers.get('x-pose-answer') || ''
          const ok =
            state.method === 'work'
              ? verifyWork(state, answer)
              : state.method === 'turnstile'
                ? await verifyTurnstile(state, answer, origin)
                : false
          if (!ok) {
            report('rejected', state)
            return fail('verification', 403)
          }
          if (state.method === 'turnstile') state.browserVerified = true
          return await issue()
        } else if (!['standard', 'absurd'].includes(state.method)) return fail('operation', 403)
        else if (op === 'swap') {
          if (state.method !== 'absurd') return fail('swap', 403)
          if (!config.allowSwap || pools[state.round].length < 2) return fail('swap', 403)
          choose(state)
        } else if (now - state.last >= config.intervalMs * 0.65) {
          const bytes = await frame(req)
          if (!bytes) return fail('frame')
          const digest = hash(bytes)
          if (state.seen.includes(digest)) {
            state.streak = 0
            state.misses++
          } else {
            const day = Math.floor(now / 86400000)
            if ((await db.count(prefix + 'daily:' + day, 90000)) > config.dailyFrames)
              return fail('budget', 429)
            state.seen.push(digest)
            state.seen = state.seen.slice(-32)
            state.last = now
            const q = question(state)
            report('frame', state)
            let score
            try {
              score = await (options.judge || classify)(
                bytes,
                q,
                options.apiKey || process.env.TYPESAFE_API_KEY,
              )
            } catch (error) {
              report('providerError', state)
              // Keep completed rounds. Never resubmit the image or count it as a match.
              if (!temporaryFailure(error) || state.failures >= 2) return fail('service', 503)
              state.failures = (state.failures || 0) + 1
              state.streak = 0
              retryAfterMs = Math.max(config.intervalMs, 2000 * state.failures)
            }
            if (!retryAfterMs) {
              if (!Number.isFinite(score) || score < 0 || score > 1) return fail('service', 503)
              state.failures = 0
              state.streak = score >= config.threshold ? state.streak + 1 : 0
              state.misses = state.streak ? 0 : state.misses + 1
            }
            if (state.expires <= Date.now()) return fail('expired', 409)
            if (state.streak >= config.consecutive) {
              passed = true
              if (++state.round === roundsFor(state)) return await issue()
              if (state.method === 'standard') nextGesture(state)
              else {
                state.used = []
                choose(state)
              }
            }
          }
        }
      }
      const ticket = nonce()
      const ttl = Math.ceil((state.expires - Date.now()) / 1000)
      if (ttl < 1) return fail('expired', 409)
      await db.put(key + 'turn:' + hash(ticket), state, ttl)
      const common = {
        ticket,
        preview,
        didit: config.didit,
        privacyUrl: config.privacyUrl,
        method: state.method,
        brand: config.brand,
        color: config.color,
      }
      if (state.method === 'work')
        return json({ ...common, challenge: state.challenge, bits: state.bits }, 200, cookieHeaders)
      if (state.method === 'turnstile') {
        const keys = turnstileKeys()
        if (!keys.site || !keys.secret) return fail('provider', 503)
        return json(
          { ...common, challenge: state.challenge, siteKey: keys.site },
          200,
          cookieHeaders,
        )
      }
      const q = question(state)
      return json(
        {
          ...common,
          passed,
          gesture: state.gesture?.id,
          side: state.side,
          fallback: config.fallback,
          customJudge: !!options.judge,
          localModel: config.localModel,
          round: state.round + 1,
          rounds: roundsFor(state),
          interval: config.intervalMs,
          prompt: q.prompt,
          hint: q.hint,
          swap: state.method === 'absurd' && config.allowSwap && pools[state.round].length > 1,
          retryAfterMs,
          feedback: retryAfterMs
            ? 'Connection interrupted. Trying again…'
            : state.streak
              ? 'Hold still…'
              : state.misses >= 3
                ? q.retry
                : '',
        },
        200,
        cookieHeaders,
      )
    } catch {
      return fail('service', 503)
    }
  }
  async function verify(req, token) {
    const origin = originFor(req)
    if (!valid(token) || req.headers.get('origin') !== origin) return false
    const sid = sessionCookie(req, origin)
    if (!sid) return false
    try {
      const { key } = await binding(req, origin, sid)
      return (await store().take(key + 'proof:' + hash(token))) === true
    } catch {
      return false
    }
  }
  return { handle, verify }
}
export { nodeHandler } from './node.js'

export const createVerificationGateway = (sites, store) =>
  gatewayHandler(createPoseCaptcha, sites, store)
