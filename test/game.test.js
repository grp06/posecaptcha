import test from 'node:test'
import assert from 'node:assert/strict'
import { createPoseCaptcha, defaults, memoryStore, validate } from '../lib/server.js'
import { randomBytes } from 'node:crypto'
const url = 'https://example.test/api/posecaptcha'
const origin = 'https://example.test'
function client(opts = {}) {
  let cookie = ''
  const store = memoryStore()
  const server = createPoseCaptcha({ store, judge: async () => 0.94, ...opts })
  const request = (extra = {}, body) =>
    new Request(url, { method: 'POST', headers: { origin, cookie, ...extra }, body })
  async function send(op, ticket, body, headers = {}) {
    const res = await server.handle(
      request(
        {
          'x-pose-op': op,
          'x-pose-ticket': ticket || '',
          'content-type': 'image/jpeg',
          ...headers,
        },
        body,
      ),
    )
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
    return { status: res.status, ...(await res.json()) }
  }
  return { send, request, server, store }
}
function jpeg() {
  return Buffer.concat([
    Buffer.from('ffd8ffc000110802800280', 'hex'),
    randomBytes(92),
    Buffer.from('ffd9', 'hex'),
  ])
}
const delay = () => new Promise((resolve) => setTimeout(resolve, 760))
test('five pools contain 25 unique poses, invalid settings fail closed', () => {
  const c = defaults()
  assert.equal(new Set(c.questions.map((q) => q.prompt)).size, 25)
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((i) => c.questions.filter((q) => q.level === i).length),
    [4, 4, 5, 6, 6],
  )
  assert.throws(() => validate({ rounds: 0 }))
  assert.throws(() => validate({ questions: [] }))
  assert.throws(() => validate({ threshold: 0 }))
  assert.throws(() => validate({ consecutive: 1 }))
})
test('server issues each pose once before recycling, no judging criteria exposed', async () => {
  const { send } = client()
  let t = await send('start')
  const seen = new Set()
  for (let i = 0; i < 4; i++) {
    assert.equal(t.judge, undefined)
    assert.equal(t.round, 1)
    seen.add(t.prompt)
    t = await send('swap', t.ticket)
  }
  assert.equal(seen.size, 4)
})
test('wrong origins, invalid bytes and fabricated tickets never reach the provider', async () => {
  let calls = 0
  const { send } = client({
    judge: async () => {
      calls++
      return 0.99
    },
  })
  assert.equal((await send('start', null, null, { origin: 'https://other.test' })).status, 403)
  const t = await send('start')
  assert.equal((await send('frame', 'invalid', jpeg())).status, 409)
  assert.equal((await send('frame', t.ticket, 'text')).status, 400)
  assert.equal(calls, 0)
})
test('a single concurrent turn wins and a proof is bound to session, action, origin and one use', async () => {
  const { send, server, store, request } = client()
  const t = await send('start')
  const race = await Promise.all([send('frame', t.ticket, jpeg()), send('frame', t.ticket, jpeg())])
  assert.deepEqual(race.map((x) => x.status).sort(), [200, 409])
  const next = race.find((x) => x.ticket)
  assert(!next.token)
  await delay()
  const { token } = await send('frame', next.ticket, jpeg())
  assert(token)
  assert(!(await server.verify(request({ cookie: '' }), token)))
  assert(!(await server.verify(request({ origin: 'https://else.test' }), token)))
  assert(!(await createPoseCaptcha({ store, action: 'other' }).verify(request(), token)))
  assert.deepEqual(
    (await Promise.all([server.verify(request(), token), server.verify(request(), token)])).sort(),
    [false, true],
  )
})
test('repeat bytes reset the streak and the daily cap blocks new calls', async () => {
  let calls = 0
  const { send } = client({
    config: { dailyFrames: 2 },
    judge: async () => {
      calls++
      return 0.95
    },
  })
  const a = jpeg()
  let t = await send('start')
  t = await send('frame', t.ticket, a)
  await delay()
  t = await send('frame', t.ticket, a)
  assert(!t.token)
  t = await send('frame', t.ticket, jpeg())
  assert(!t.token)
  await delay()
  assert.equal((await send('frame', t.ticket, jpeg())).error, 'budget')
  assert.equal(calls, 2)
})
test('a low score resets progress, five rounds cannot be skipped', async () => {
  const scores = [0.99, 0.2, 0.95, 0.98]
  const { send } = client({
    config: { rounds: 5, allowSwap: false },
    judge: async () => scores.shift(),
  })
  let t = await send('start')
  assert.equal(t.swap, false)
  for (let i = 0; i < 4; i++) {
    if (i) await delay()
    t = await send('frame', t.ticket, jpeg())
    assert(!t.token)
    assert.equal(t.round, i === 3 ? 2 : 1)
  }
})
test('production cannot silently fall back to local memory', async () => {
  const saved = process.env
  try {
    process.env = { NODE_ENV: 'production' }
    const server = createPoseCaptcha()
    const r = await server.handle(
      new Request(url, { method: 'POST', headers: { origin, 'x-pose-op': 'start' } }),
    )
    assert.equal(r.status, 503)
    assert.equal(await server.verify(new Request(url, { headers: { origin } }), 'fake'), false)
  } finally {
    process.env = saved
  }
})
test('two independent server instances can share a store and respect the rate limit', async () => {
  const store = memoryStore()
  const config = { framesPerMinute: 1 }
  const { send, request } = client({ store, config })
  const t = await send('start')
  const a = await send('frame', t.ticket, jpeg())
  const other = createPoseCaptcha({ store, config })
  const res = await other.handle(
    request(
      { 'x-pose-op': 'frame', 'x-pose-ticket': a.ticket, 'content-type': 'image/jpeg' },
      jpeg(),
    ),
  )
  assert.equal(res.status, 429)
})

test('Next development uses the browser loopback host and still binds proofs to that origin', async () => {
  const saved = process.env
  try {
    process.env = { NODE_ENV: 'development' }
    const server = createPoseCaptcha({ store: memoryStore(), judge: async () => 1 })
    const host = '127.0.0.1:3000'
    const local = 'http://' + host
    const route = 'http://localhost:3000/api/posecaptcha'
    let cookie = ''
    const request = (origin, extra = {}, body) =>
      new Request(route, {
        method: 'POST',
        headers: { host, origin, cookie, 'x-pose-op': 'start', ...extra },
        body,
      })
    for (const wrong of [
      'http://localhost:3000',
      'https://127.0.0.1:3000',
      'http://127.0.0.1:3001',
      'https://else.test',
    ])
      assert.equal((await server.handle(request(wrong))).status, 403)
    assert.equal(
      (await server.handle(request('http://else.test:3000', { host: 'else.test:3000' }))).status,
      403,
    )
    assert.equal(
      (await server.handle(request('http://127.0.0.1:3001', { host: '127.0.0.1:3001' }))).status,
      403,
    )
    const start = await server.handle(request(local))
    assert.equal(start.status, 200)
    cookie = start.headers.get('set-cookie').split(';')[0]
    let state = await start.json()
    for (let i = 0; i < 2; i++) {
      if (i) await delay()
      state = await (
        await server.handle(
          request(
            local,
            {
              'x-pose-op': 'frame',
              'x-pose-ticket': state.ticket,
              'content-type': 'image/jpeg',
            },
            jpeg(),
          ),
        )
      ).json()
    }
    assert(state.token)
    assert.equal(
      await server.verify(
        request('http://localhost:3000', { host: 'localhost:3000' }),
        state.token,
      ),
      false,
    )
    assert.equal(await server.verify(request(local), state.token), true)
    process.env.POSECAPTCHA_ORIGIN = 'https://example.test'
    assert.equal((await server.handle(request(local))).status, 403)
    process.env = { NODE_ENV: 'production' }
    assert.equal((await server.handle(request(local))).status, 403)
  } finally {
    process.env = saved
  }
})

test('temporary provider errors keep earlier rounds and require a new streak', async (t) => {
  const { APITimeoutError, InternalServerError } = await import('@typesafe-ai/sdk')
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  let calls = 0
  const { send } = client({
    config: { rounds: 2 },
    judge: async () => {
      calls++
      if (calls === 4) throw new APITimeoutError(12000)
      if (calls === 5) throw new InternalServerError(503, {}, new Headers())
      return 1
    },
  })
  let state = await send('start')
  for (let i = 1; i <= 7; i++) {
    t.mock.timers.tick(state.retryAfterMs || 1200)
    const before = state
    state = await send('frame', state.ticket, jpeg())
    assert.equal(state.status, 200)
    if (i === 4 || i === 5) {
      assert.equal(state.round, 2)
      assert.equal(state.prompt, before.prompt)
      assert.equal(state.retryAfterMs, i === 4 ? 2000 : 4000)
      assert.equal((await send('frame', before.ticket, jpeg())).status, 409)
    }
    if (i < 7) assert(!state.token)
  }
  assert(state.token)
  assert.equal(calls, 7)
})
test('persistent failures stop after two retries and invalid credentials fail immediately', async (t) => {
  const { APIConnectionError, AuthenticationError } = await import('@typesafe-ai/sdk')
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const { send } = client({
    judge: async () => {
      throw new APIConnectionError()
    },
  })
  let result = await send('start')
  for (const expected of [200, 200, 503]) {
    t.mock.timers.tick(5000)
    result = await send('frame', result.ticket, jpeg())
    assert.equal(result.status, expected)
    assert(!result.token)
  }
  const auth = client({
    judge: async () => {
      throw new AuthenticationError(401, {}, new Headers())
    },
  })
  const start = await auth.send('start')
  assert.equal((await auth.send('frame', start.ticket, jpeg())).status, 503)
})
