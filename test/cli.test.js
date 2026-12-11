import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'

const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url))
function fixture(t, pkg) {
  const dir = mkdtempSync(join(tmpdir(), 'posecaptcha-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg))
  const env = { ...process.env, CI: '', BROWSER: 'none', POSECAPTCHA_STUDIO_PORT: '0' }
  delete env.TYPESAFE_API_KEY
  return { cwd: dir, env }
}

test(
  'init selects the project manager even under npx, and --no-prompt exits',
  {
    skip: process.platform === 'win32',
  },
  (t) => {
    const { cwd, env } = fixture(t, {})
    for (const name of ['npm', 'pnpm']) {
      writeFileSync(join(cwd, name), '#!/bin/sh\necho ' + name + ' "$@" > manager.txt\n', {
        mode: 0o755,
      })
    }
    env.PATH = cwd + ':' + env.PATH
    env.npm_config_user_agent = 'npm/11'
    const run = (directory, expected) => {
      const result = spawnSync(process.execPath, [cli, 'init', '--no-prompt'], {
        cwd: directory,
        env,
        timeout: 4000,
        encoding: 'utf8',
      })
      assert.equal(result.status, 0, result.stderr)
      assert.match(readFileSync(join(directory, 'manager.txt'), 'utf8'), expected)
      assert.doesNotMatch(result.stdout, /Studio: http/)
    }
    run(cwd, /^npm install --save posecaptcha@/)
    writeFileSync(join(cwd, 'pnpm-lock.yaml'), '')
    run(cwd, /^pnpm add posecaptcha@/)
    const app = join(cwd, 'apps', 'web')
    mkdirSync(app, { recursive: true })
    writeFileSync(join(app, 'package.json'), '{}')
    writeFileSync(join(cwd, 'pnpm-workspace.yaml'), 'packages: ["apps/*"]')
    run(app, /^pnpm add posecaptcha@/)
    writeFileSync(join(app, 'package.json'), '{"packageManager":"npm@11.0.0"}')
    run(app, /^npm install /)
  },
)

test('init serves the saved project in Studio and can opt out', { timeout: 10000 }, async (t) => {
  const opts = fixture(t, { dependencies: { posecaptcha: '*' } })
  writeFileSync(join(opts.cwd, '.env.local'), 'TYPESAFE_API_KEY=local-test-only\n')
  const child = spawn(process.execPath, [cli, 'init'], {
    ...opts,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(() => child.kill())
  let output = ''
  for await (const chunk of child.stdout) {
    output += chunk
    const url = output.match(/Studio: (http:\/\/127\.0\.0\.1:\d+)/)?.[1]
    if (!url) continue
    const response = await fetch(url + '/config')
    const { key, config } = await response.json()
    assert.equal(key, true)
    assert.deepEqual(config, JSON.parse(readFileSync(join(opts.cwd, 'posecaptcha.config.json'))))
    const port = new URL(url).port
    const localhost = 'http://localhost:' + port
    const post = (origin) =>
      fetch(localhost + '/config', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify(config),
      })
    assert.equal((await post(localhost)).status, 200)
    assert.equal((await post(url)).status, 403)
    assert.equal((await post('https://example.org')).status, 403)
    const exit = once(child, 'exit')
    child.kill()
    await exit
    break
  }
  assert.match(output, /Studio: http/)
  for (const args of [['--no-studio'], []]) {
    const result = spawnSync(process.execPath, [cli, 'init', ...args], {
      ...opts,
      env: { ...opts.env, CI: args.length ? '' : 'true' },
      timeout: 3000,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout, /Studio: http/)
  }
})

test('doctor reports setup errors without secrets and isolates production settings', (t) => {
  const { cwd, env } = fixture(t, { dependencies: { posecaptcha: '*', next: '*' } })
  for (const key of Object.keys(env)) {
    if (/^(POSECAPTCHA_|KV_REST_|UPSTASH_REDIS_|TYPESAFE_)/.test(key)) delete env[key]
  }
  const secret = 'test-value-never-print'
  const run = (args, settings = {}) => {
    const result = spawnSync(process.execPath, [cli, 'doctor', '--json', ...args], {
      cwd,
      env: { ...env, ...settings },
      encoding: 'utf8',
    })
    assert.equal((result.stdout + result.stderr).includes(secret), false)
    const report = JSON.parse(result.stdout)
    assert.equal(result.status, report.ok ? 0 : 1)
    return report.checks.filter((c) => !c.ok).map((c) => c.name)
  }
  mkdirSync(join(cwd, 'app'))
  const pkgDir = join(cwd, 'node_modules/posecaptcha')
  mkdirSync(join(pkgDir, 'lib'), { recursive: true })
  writeFileSync(join(pkgDir, 'package.json'), readFileSync(join(dirname(cli), '../package.json')))
  writeFileSync(join(pkgDir, 'lib/server.js'), '')
  assert.deepEqual(run([]), [
    'Widget files',
    'Configuration',
    'Next.js challenge route',
    'TypeSafe key',
  ])
  writeFileSync(join(cwd, '.env.local'), 'TYPESAFE_API_KEY=' + secret + '\n')
  const setup = spawnSync(process.execPath, [cli, 'init', '--no-prompt'], { cwd, env })
  assert.equal(setup.status, 0)
  assert.deepEqual(run([]), [])
  assert.deepEqual(run(['--production']), [
    'Turnstile keys',
    'TypeSafe key',
    'App origin',
    'Shared store',
  ])
  assert.deepEqual(
    run(['--production'], {
      TURNSTILE_SITE_KEY: 'site',
      TURNSTILE_SECRET_KEY: secret,
      TYPESAFE_API_KEY: secret,
      POSECAPTCHA_ORIGIN: 'https://example.com',
      UPSTASH_REDIS_REST_URL: 'https://redis.example.com',
      UPSTASH_REDIS_REST_TOKEN: secret,
    }),
    [],
  )
  writeFileSync(join(cwd, 'posecaptcha.config.json'), '{"key":"' + secret + '",')
  assert.deepEqual(run([]), ['Configuration'])
  writeFileSync(join(cwd, 'posecaptcha.config.json'), '{"rounds":9}')
  assert.deepEqual(run([]), ['Configuration'])
})
