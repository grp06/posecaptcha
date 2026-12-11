import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { diditReady } from '../lib/didit.js'
import { validate } from '../lib/config.js'

const read = (file) => readFileSync(file, 'utf8')
const readJson = (file) => JSON.parse(read(file))

// Local checks only. Report known labels and remedies, never file contents or raw exceptions.
export function doctor({ production, json }) {
  const checks = []
  function check(name, passed, fix) {
    checks.push({ name, ok: !!passed, ...(!passed && { fix }) })
  }
  let project
  try {
    project = readJson('package.json')
  } catch {}
  check(
    'Project',
    project?.constructor === Object,
    'Run this from an app with a valid package.json.',
  )
  const deps = { ...project?.dependencies, ...project?.devDependencies }
  let version
  try {
    const entry = createRequire(resolve('package.json')).resolve('posecaptcha/server')
    version = readJson(resolve(entry, '../../package.json')).version
  } catch {}
  check(
    'Dependency',
    deps.posecaptcha && version,
    'Install posecaptcha in this app with npm or pnpm.',
  )
  const setup = 'Run npx posecaptcha init --no-prompt from the app directory.'
  const assets = 'public/posecaptcha/'
  let installed
  try {
    installed = read(assets + '.posecaptcha').trim()
  } catch {}
  check(
    'Widget files',
    installed &&
      installed === version &&
      [
        'index.html',
        'app.js',
        'style.css',
        'signal.png',
        'seal.svg',
        'work.js',
        'tracker.js',
        'tracking/vision_bundle.mjs',
        'tracking/wasm/vision_wasm_internal.wasm',
      ].every((name) => existsSync(assets + name)),
    setup,
  )

  let config
  try {
    config = readJson('posecaptcha.config.json')
  } catch {}
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    check(
      'Configuration',
      false,
      existsSync('posecaptcha.config.json') ? 'Fix the JSON in posecaptcha.config.json.' : setup,
    )
  } else {
    try {
      validate(config)
      check('Configuration', true)
    } catch (error) {
      check(
        'Configuration',
        false,
        /^(Invalid setting: [a-zA-Z ]+|Enable at least one pose in each of \d+ different levels\.)$/.test(
          error.message,
        )
          ? error.message
          : 'Check the question fields in posecaptcha.config.json.',
      )
    }
  }
  if (deps.next) {
    check(
      'Next.js challenge route',
      ['src/app', 'app'].some((dir) =>
        ['ts', 'js', 'tsx', 'jsx'].some((ext) => existsSync(dir + '/api/posecaptcha/route.' + ext)),
      ),
      setup,
    )
  } else {
    check('Node handler', existsSync('posecaptcha.server.mjs'), setup)
  }

  let local = {}
  if (!production && existsSync('.env.local')) {
    try {
      local = parseEnv(read('.env.local'))
    } catch {
      check('Local environment', false, 'Check that .env.local is readable.')
    }
  }
  const env = { ...local, ...process.env }
  const hosted = !!env.POSECAPTCHA_GATEWAY
  const preview =
    !production &&
    config?.protect &&
    !env.TURNSTILE_SITE_KEY &&
    !env.TURNSTILE_SECRET_KEY &&
    !config.didit &&
    !config.requireLiveness
  if (hosted)
    check(
      'Hosted verification',
      env.POSECAPTCHA_GATEWAY.startsWith('https://') &&
        env.POSECAPTCHA_SITE_KEY &&
        env.POSECAPTCHA_SECRET?.length >= 32,
      'Configure a valid HTTPS gateway, site key and server secret.',
    )
  if (!hosted && config?.didit)
    check('Didit liveness', diditReady(env), 'Set DIDIT_API_KEY and DIDIT_WORKFLOW_ID.')
  if (
    !hosted &&
    !preview &&
    (config?.protect ||
      (config?.invisibleCheck === 'turnstile' && ['adaptive', 'invisible'].includes(config.mode)) ||
      (config?.fallback === 'turnstile' && config.mode !== 'invisible'))
  )
    check(
      'Turnstile keys',
      env.TURNSTILE_SITE_KEY?.trim() && env.TURNSTILE_SECRET_KEY?.trim(),
      'Set TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY on the server.',
    )
  if (config?.localModel && ['adaptive', 'standard'].includes(config.mode))
    check(
      'Hand model',
      existsSync(assets + 'tracking/hand.task'),
      'Install the pinned hand.task model or disable local-only loading in Studio.',
    )
  if (!hosted && !preview && config?.mode !== 'invisible')
    check(
      'TypeSafe key',
      env.TYPESAFE_API_KEY?.trim(),
      production
        ? 'Set TYPESAFE_API_KEY in the server environment.'
        : 'Set TYPESAFE_API_KEY in .env.local or the server environment, then restart the app.',
    )
  function isOrigin(value) {
    try {
      const url = new URL(value)
      return (
        url.origin === value &&
        (url.protocol === 'https:' || (!production && url.protocol === 'http:'))
      )
    } catch {
      return false
    }
  }
  if (production || env.POSECAPTCHA_ORIGIN)
    check(
      'App origin',
      isOrigin(env.POSECAPTCHA_ORIGIN),
      'Set POSECAPTCHA_ORIGIN to the app origin, e.g. https://example.com without a trailing slash.',
    )
  const redisUrl = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN
  if (!hosted && (production || redisUrl || token))
    check(
      'Shared store',
      redisUrl?.startsWith('https://') && URL.canParse(redisUrl) && token?.trim(),
      'Set both the Redis REST URL and token. If you use a custom store, verify it separately.',
    )

  const ok = checks.every((item) => item.ok)
  if (json) console.log(JSON.stringify({ ok, production, checks }))
  else {
    console.log('poseCAPTCHA • ' + (production ? 'production environment' : 'local setup'))
    for (const item of checks)
      console.log(item.ok ? '✓ ' + item.name : '✗ ' + item.name + ' · ' + item.fix)
    console.log('Offline checks only. Test your form and server verification separately.')
  }
  if (!ok) process.exitCode = 1
}
