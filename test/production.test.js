import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  createVerificationGateway,
  createPoseCaptcha,
  memoryStore,
  validate,
} from '../lib/server.js'
import { verifyWork } from '../lib/policy.js'
import { benchmark } from '../studio/metrics.js'
import { protect, discover } from '../bin/forms.js'
import { projectInfo } from '../bin/readiness.js'
const config = {
  mode: 'adaptive',
  protect: true,
  invisibleCheck: 'turnstile',
  fallback: 'turnstile',
}
const local = 'http://localhost:3000'
const site = 'https://example.com'
function env(t, extra = {}) {
  const saved = process.env
  process.env = { ...extra }
  t.after(() => {
    process.env = saved
  })
}
function client(captcha, origin = site) {
  let cookie = 'private-app-cookie=do-not-send'
  const req = (op, ticket, answer) =>
    new Request(origin + '/api/posecaptcha', {
      method: 'POST',
      headers: {
        origin,
        cookie,
        'x-pose-op': op,
        'x-pose-ticket': ticket || '',
        'x-pose-answer': answer || '',
      },
    })
  return {
    async post(op, ticket, answer) {
      const r = await captcha.handle(req(op, ticket, answer))
      if (r.headers.has('set-cookie')) cookie += '; ' + r.headers.get('set-cookie').split(';')[0]
      return { status: r.status, ...(await r.json()) }
    },
    verify: (token) => captcha.verify(req('submit'), token),
  }
}
const keys = { TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret' }
function turnstile(options) {
  return Response.json({
    success: true,
    hostname: 'example.com',
    action: 'posecaptcha',
    cdata: options.body.get('response'),
  })
}
test('fresh setup works without a key only on loopback outside production', async (t) => {
  env(t)
  const captcha = createPoseCaptcha({ config, store: memoryStore() })
  const c = client(captcha, local)
  const s = await c.post('start')
  assert.equal(s.preview, true)
  assert.equal(s.method, 'work')
  let n = 0
  while (!verifyWork(s, String(n))) n++
  const pass = await c.post('answer', s.ticket, String(n))
  assert.ok(pass.token)
  assert.equal((await client(captcha).post('start')).status, 503)
  process.env.NODE_ENV = 'production'
  assert.equal((await c.post('start')).status, 503)
  assert.equal(await c.verify(pass.token), false)
  assert.throws(() => validate({ ...config, fallback: 'work' }))
})
test('gesture path and accessible alternative both require server-verified Turnstile', async (t) => {
  env(t, keys)
  t.mock.method(globalThis, 'fetch', async (_, opts) => turnstile(opts))
  const c = client(createPoseCaptcha({ config, store: memoryStore() }))
  const first = await c.post('start')
  assert.equal(first.method, 'standard')
  const fallback = await c.post('fallback', first.ticket)
  assert.equal(fallback.method, 'turnstile')
  const done = await c.post('answer', fallback.ticket, fallback.challenge)
  assert.equal(await c.verify(done.token), true)
  assert.equal(await c.verify(done.token), false)
})
test('Didit requires live approved results from the bound workflow, session and nonce', async (t) => {
  const workflow = '00000000-0000-4000-a000-000000000000'
  env(t, { ...keys, DIDIT_API_KEY: 'private', DIDIT_WORKFLOW_ID: workflow })
  let vendor, result
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.includes('cloudflare')) return turnstile(opts)
    assert.equal(opts.headers['x-api-key'], 'private')
    if (opts.method === 'POST') {
      vendor = JSON.parse(opts.body).vendor_data
      return Response.json({
        session_id: workflow,
        url: 'https://verify.didit.me/session/test',
        vendor_data: vendor,
      })
    }
    return Response.json({
      session_id: workflow,
      environment: 'live',
      workflow_id: workflow,
      vendor_data: vendor,
      status: 'Approved',
      liveness_checks: [{ status: 'Approved' }],
      ...result,
    })
  })
  for (const bad of [
    { environment: 'sandbox' },
    { vendor_data: 'wrong' },
    { workflow_id: 'other' },
    { session_id: 'wrong' },
    { liveness_checks: [] },
    { liveness_checks: [{ status: 'Declined' }] },
    {},
  ]) {
    const c = client(
      createPoseCaptcha({
        config: { ...config, didit: true },
        clientId: () => 'known',
        store: memoryStore(),
      }),
    )
    const start = await c.post('start')
    const live = await c.post('answer', start.ticket, start.challenge)
    assert.equal(live.method, 'didit')
    assert(!live.token)
    result = { status: 'In Progress' }
    const pending = await c.post('decision', live.ticket)
    assert.equal(pending.method, 'didit')
    result = bad
    const final = await c.post('decision', pending.ticket)
    assert.equal(final.status, Object.keys(bad).length ? 403 : 200)
    if (final.token) assert.ok(await c.verify(final.token))
    assert.equal((await c.post('decision', pending.ticket)).status, 409)
  }
})
test('gateway authenticates the site and strips unrelated cookies, verifies one use across services', async (t) => {
  const secret = 'x'.repeat(48),
    url = 'https://gateway.example/api/hosted'
  env(t, {
    ...keys,
    POSECAPTCHA_ORIGIN: site,
    POSECAPTCHA_GATEWAY: url,
    POSECAPTCHA_SITE_KEY: 'abc',
    POSECAPTCHA_SECRET: secret,
  })
  const gateway = createVerificationGateway(
    {
      abc: {
        origin: site,
        config,
        action: 'signup',
        secretHash: createHash('sha256').update(secret).digest('hex'),
      },
    },
    memoryStore(),
  )
  assert.equal((await gateway(new Request(url, { method: 'POST' }))).status, 403)
  t.mock.method(globalThis, 'fetch', async (target, opts) => {
    if (String(target).includes('cloudflare')) return turnstile(opts)
    assert.equal(String(target), url)
    assert(!opts.headers.get('cookie')?.includes('do-not-send'))
    return gateway(new Request(target, opts))
  })
  const c = client(createPoseCaptcha({ action: 'signup', clientId: () => 'user' }))
  const start = await c.post('start')
  assert.equal(start.method, 'turnstile')
  const done = await c.post('answer', start.ticket, start.challenge)
  assert.equal(await c.verify(done.token), true)
  assert.equal(await c.verify(done.token), false)
  assert.equal((await client(createPoseCaptcha({ action: 'elsewhere' })).post('start')).status, 403)
  process.env.POSECAPTCHA_SECRET = 'z'.repeat(40)
  assert.equal((await client(createPoseCaptcha({ action: 'signup' })).post('start')).status, 403)
})
test('form integration has a read-only preview, keeps directives, and guards before writing', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'pc-form-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const path of ['app/api/subscribe', 'app/api/posecaptcha'])
    mkdirSync(join(root, path), { recursive: true })
  const write = (file, s) => writeFileSync(join(root, file), s)
  const read = (file) => readFileSync(join(root, file), 'utf8')
  write('package.json', '{"dependencies":{"next":"latest"}}')
  write('posecaptcha.config.json', JSON.stringify({ ...config, action: 'example' }))
  write(
    'app/api/posecaptcha/route.ts',
    'const captcha=createPoseCaptcha({config,action:config.action})',
  )
  const file = 'app/page.tsx',
    route = 'app/api/subscribe/route.ts'
  const form =
    '"use client";\nexport default function Page(){return <form action="/api/subscribe" method="post"><button>Join</button></form>}'
  write(file, form)
  write(
    route,
    'export async function POST(req:Request){const data=await req.formData();return save(data)}',
  )
  assert.equal(discover(root).length, 1)
  assert.match(protect(file, false, root), /Review first/)
  assert.equal(read(file), form)
  write(file, form.replace('<form ', '<form onSubmit={go} '))
  assert.throws(() => protect(file, true, root))
  write(file, form)
  protect(file, true, root)
  assert(read(file).startsWith('"use client";'))
  assert(read(file).includes('<PoseCaptcha />'))
  assert(read(route).indexOf('poseGate.verify') < read(route).indexOf('return save('))
  assert.equal(JSON.parse(read('posecaptcha.config.json')).action, '/api/subscribe')
  assert.throws(() => protect(file, true, root))
  const info = projectInfo(root, JSON.parse(read('posecaptcha.config.json')), {
    TYPESAFE_API_KEY: 'do-not-print',
  })
  assert(!JSON.stringify(info).includes('do-not-print'))
  assert(info.checks.find((c) => c.name === 'Server guard detected').ok)
})
test('benchmark separates abandoned cases, alternative checks and each kind of input', () => {
  const row = { sample: 'person', camera: true, outcome: 'passed', elapsedMs: 750 }
  const [live, photo, recording] = benchmark([
    row,
    { ...row, outcome: 'failed' },
    { ...row, outcome: 'abandoned' },
    { ...row, sample: 'photo' },
    { ...row, sample: 'recording', fallback: true },
  ])
  assert.equal(live.errorRate, 0.5)
  assert.equal(live.p95PassMs, 750)
  assert.equal(live.incomplete, 1)
  assert.equal(photo.errorRate, 1)
  assert.equal(recording.errorRate, null)
})

import { provision } from '../bin/site.js'
import { statSync } from 'node:fs'
test('operator provisioning separates the server secret and host hash and rejects insecure origins', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'pc-key-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  assert.throws(() =>
    provision('http://example.org', 'signup', 'https://gateway.test/verify', root),
  )
  const folder = provision(site, 'signup', 'https://gateway.test/verify', root)
  const client = readFileSync(join(folder, 'client.env'), 'utf8')
  const secret = client.match(/POSECAPTCHA_SECRET=(.+)/)[1]
  const record = readFileSync(join(folder, 'site.json'), 'utf8')
  assert(!record.includes(secret))
  assert(record.includes(createHash('sha256').update(secret).digest('hex')))
  if (process.platform !== 'win32')
    assert.equal(statSync(join(folder, 'client.env')).mode & 0o077, 0)
})
