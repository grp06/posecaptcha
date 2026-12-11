import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { diditReady } from '../lib/didit.js'
import { discover } from './forms.js'

export function projectInfo(root, config, env = process.env) {
  const read = (name) => {
    try {
      return readFileSync(join(root, name), 'utf8')
    } catch {
      return ''
    }
  }
  const pkg = JSON.parse(read('package.json') || '{}')
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  const framework = deps.next ? 'Next.js App Router' : deps.vite ? 'Vite' : 'Node'
  const manager = existsSync(join(root, 'pnpm-lock.yaml')) ? 'pnpm' : 'npm'
  const forms = discover(root).map(({ file, action, line, ready }) => ({
    file,
    action,
    line,
    ready,
  }))
  const checks = []
  const add = (name, ok, fix) => checks.push({ name, ok: !!ok, fix })
  const origin = env.POSECAPTCHA_ORIGIN
  const db = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL
  const remote = !!env.POSECAPTCHA_GATEWAY
  const cloud = !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY)
  add(
    'HTTPS origin',
    URL.canParse(origin) && origin.startsWith('https://') && new URL(origin).origin === origin,
    'Set POSECAPTCHA_ORIGIN to the exact HTTPS origin.',
  )
  if (remote)
    add(
      'Hosted verification',
      env.POSECAPTCHA_GATEWAY.startsWith('https://') &&
        env.POSECAPTCHA_SITE_KEY &&
        env.POSECAPTCHA_SECRET?.length >= 32,
      'Check the gateway URL, site key and secret. Review the host policy separately.',
    )
  else {
    add(
      'Shared storage',
      db?.startsWith('https://') && (env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN),
      'Configure Redis REST storage or connect a gateway.',
    )
    add(
      'Browser protection',
      config.protect && cloud,
      'Enable protected mode and set both Turnstile keys.',
    )
    if (config.mode !== 'invisible')
      add(
        'Pose classifier',
        env.TYPESAFE_API_KEY,
        'Set TYPESAFE_API_KEY or review your custom judge.',
      )
    if (config.didit)
      add(
        'Didit liveness',
        diditReady(env),
        'Set DIDIT_API_KEY and DIDIT_WORKFLOW_ID for a live liveness-only workflow.',
      )
    if (config.requireLiveness)
      add(
        'Custom liveness',
        false,
        'Test your application callback manually. Studio cannot verify it.',
      )
    add(
      'Camera-free path',
      !config.didit &&
        !config.requireLiveness &&
        (config.mode === 'invisible' || config.fallback === 'turnstile'),
      'Choose Turnstile or provide a separately reviewed accessible path.',
    )
  }
  add(
    'Privacy notice',
    config.privacyUrl,
    'Link a policy that covers your providers and retention in Settings.',
  )
  const bound = typeof config.action === 'string' && /^\/api\/[\w/-]+$/.test(config.action)
  const linked =
    bound &&
    ['app', 'src/app'].some((dir) =>
      ['ts', 'js'].some((ext) =>
        read(dir + config.action + '/route.' + ext).includes('poseGate.verify('),
      ),
    )
  add(
    'Server guard detected',
    linked,
    'Connect a real POST form and test missing, valid and reused proofs. Custom guards require manual review.',
  )
  return {
    framework,
    manager,
    forms,
    checks,
    action: config.action,
    mode: config.mode,
    cloud,
    hosted: remote,
  }
}
