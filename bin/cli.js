#!/usr/bin/env node
import {
  existsSync as exists,
  readFileSync as read,
  writeFileSync as write,
  mkdirSync,
  cpSync,
  lstatSync,
  chmodSync,
} from 'node:fs'
import { resolve, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { Writable } from 'node:stream'
import { createInterface } from 'node:readline/promises'
import { copyTracking } from './tracking.js'
import { defaults } from '../lib/config.js'

const root = process.cwd()
const json = (file) => JSON.parse(read(file, 'utf8'))
const pkg = json(new URL('../package.json', import.meta.url))
const configFile = 'posecaptcha.config.json'
function create(file, text) {
  if (exists(file)) return
  mkdirSync(dirname(file), { recursive: true })
  write(file, text, { flag: 'wx' })
  console.log('Created ' + file)
}
async function configure() {
  create(
    configFile,
    JSON.stringify(
      {
        ...defaults(),
        mode: 'adaptive',
        protect: true,
        invisibleCheck: 'turnstile',
        fallback: 'turnstile',
      },
      null,
      2,
    ) + '\n',
  )
  if (!process.argv.includes('--key')) {
    console.log(
      'Try the localhost preview without keys. Run posecaptcha init --key to add TypeSafe.',
    )
    return
  }
  if (
    json(configFile).mode === 'invisible' ||
    process.env.TYPESAFE_API_KEY ||
    (exists('.env.local') && /^TYPESAFE_API_KEY=.+/m.test(read('.env.local', 'utf8')))
  )
    return
  if (!process.stdin.isTTY || process.argv.includes('--no-prompt')) {
    console.log('Set TYPESAFE_API_KEY in .env.local or the server environment.')
    return
  }
  console.log('Get your own key at https://console.typesafe.ai')
  const muted = new Writable({
    write(chunk, encoding, done) {
      done()
    },
  })
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true })
  process.stdout.write('TypeSafe key (hidden, press Enter to skip): ')
  const key = (await rl.question('')).trim()
  rl.close()
  console.log()
  if (!key) return
  if (!/^[A-Za-z0-9_.:-]{10,512}$/.test(key))
    throw new Error('Set the key directly in your server environment.')
  const tracked = spawnSync('git', ['ls-files', '--error-unmatch', '.env.local'], {
    stdio: 'ignore',
  })
  if (tracked.status === 0) throw new Error('Refusing to save a key in a tracked .env.local')
  if (!exists('.gitignore') || !read('.gitignore', 'utf8').split('\n').includes('.env.local'))
    write('.gitignore', '\n.env.local\n', { flag: 'a' })
  if (exists('.env.local') && !lstatSync('.env.local').isFile())
    throw new Error('Invalid environment file')
  write('.env.local', '\nTYPESAFE_API_KEY=' + key + '\n', { flag: 'a', mode: 0o600 })
  chmodSync('.env.local', 0o600)
}
function usePnpm() {
  // npx reports npm even when launched inside a pnpm workspace.
  for (let dir = root; ; dir = dirname(dir)) {
    const file = resolve(dir, 'package.json')
    const manager = exists(file) && json(file).packageManager?.split('@')[0]
    if (manager === 'npm' || manager === 'pnpm') return manager === 'pnpm'
    if (exists(resolve(dir, 'pnpm-lock.yaml')) || exists(resolve(dir, 'pnpm-workspace.yaml')))
      return true
    if (exists(resolve(dir, 'package-lock.json')) || exists(resolve(dir, '.git'))) break
    if (dir === dirname(dir)) break
  }
  return process.env.npm_config_user_agent?.startsWith('pnpm/')
}

function installDependency() {
  const spec = 'posecaptcha@' + pkg.version
  const pnpm = usePnpm()
  const command = pnpm ? 'pnpm' : 'npm'
  const args = pnpm ? ['add', spec] : ['install', '--save', spec, '--no-fund', '--no-audit']
  if (pnpm && exists('pnpm-workspace.yaml')) args.push('--workspace-root')
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.error?.code === 'ENOENT')
    throw new Error('Install ' + command + ' and run init again.')
  if (result.status !== 0) throw new Error(command + ' dependency installation failed.')
}

async function launchStudio() {
  if (exists('.env.local')) process.loadEnvFile('.env.local')
  const { studio } = await import('../studio/server.js')
  return studio(resolve(configFile))
}

async function init() {
  if (!exists('package.json')) throw new Error('Run init from an application with package.json.')
  const project = json('package.json')
  const deps = { ...project.dependencies, ...project.devDependencies }
  const next = !!deps.next,
    app = ['src/app', 'app'].find(exists)
  if (next && !app) throw new Error('Next.js App Router required. Create app/ or src/app/ first.')
  const ts = exists('tsconfig.json'),
    ext = ts ? 'ts' : 'js'
  const api = next ? app + '/api/posecaptcha/route.' + ext : 'posecaptcha.server.mjs'
  const target = 'public/posecaptcha'
  if (exists(target) && !exists(target + '/.posecaptcha'))
    throw new Error('Refusing to replace an existing ' + target + ' directory.')
  if (
    next &&
    ['ts', 'js', 'tsx', 'jsx'].some(
      (e) =>
        exists(app + '/api/posecaptcha/route.' + e) &&
        !read(app + '/api/posecaptcha/route.' + e, 'utf8').includes('createPoseCaptcha'),
    )
  )
    throw new Error('Existing posecaptcha route. Nothing overwritten.')
  if (!deps.posecaptcha) installDependency()
  await configure()
  cpSync(new URL('../public/posecaptcha/', import.meta.url), target, { recursive: true })
  copyTracking(target)
  write(target + '/.posecaptcha', pkg.version)
  if (next) {
    const rel = app === 'app' ? '../../../' : '../../../../'
    const actionField = Object.hasOwn(json(configFile), 'action') ? 'config.action' : "'example'"
    create(
      api,
      `import {createPoseCaptcha} from 'posecaptcha/server'
import config from '${rel}posecaptcha.config.json'
export const runtime = 'nodejs'
const captcha = createPoseCaptcha({config,action:${actionField}})
export const POST = captcha.handle
`,
    )
    create(
      app + '/api/posecaptcha-example/route.' + ext,
      `import {createPoseCaptcha} from 'posecaptcha/server'
import config from '${rel}posecaptcha.config.json'
const captcha = createPoseCaptcha({config,action:'example'})
export async function POST(request${ts ? ': Request' : ''}){
  const data = await request.formData()
  if (!await captcha.verify(request, data.get('posecaptcha'))) {
    return Response.json({error:'Verification required'}, {status:403})
  }
  // Perform your protected action here, in this request.
  return Response.json({verified:true})
}
`,
    )
    create(
      app + '/posecaptcha-example/page.' + (ts ? 'tsx' : 'jsx'),
      `import {PoseCaptcha} from 'posecaptcha'
export default function Example(){
  return <form method="post" action="/api/posecaptcha-example">
    <PoseCaptcha />
    <button type="submit">Test verification</button>
  </form>
}
`,
    )
    console.log('Run your Next.js dev server and open /posecaptcha-example.')
  } else {
    create(
      api,
      `import {createPoseCaptcha,nodeHandler} from 'posecaptcha/server'
import {readFileSync} from 'node:fs'
const config=JSON.parse(readFileSync(new URL('./posecaptcha.config.json',import.meta.url),'utf8'))
export const captcha=createPoseCaptcha({config})
export default nodeHandler(captcha.handle)
`,
    )
    console.log(
      deps.vite
        ? 'Run npx posecaptcha dev for Vite with the server endpoint.'
        : 'Mount the default export from posecaptcha.server.mjs on POST /api/posecaptcha before any body parser.',
    )
  }
  console.log(
    "Use <PoseCaptcha /> from 'posecaptcha' or mountPoseCaptcha from 'posecaptcha/browser'.",
  )
  console.log(
    'Check the server proof inside your protected action. Production requires a shared store.',
  )
  if (
    process.argv.includes('--no-studio') ||
    process.argv.includes('--no-prompt') ||
    (process.env.CI && process.env.CI !== 'false' && process.env.CI !== '0')
  ) {
    console.log('Run npx posecaptcha studio to edit poses and settings.')
    return
  }
  console.log('Run npx posecaptcha doctor to check your setup.')
  console.log('Press Ctrl+C to stop Studio. Reopen it with npx posecaptcha studio.')
  return launchStudio()
}
async function main() {
  const command = process.argv[2]
  if (command === 'site') {
    const { provision } = await import('./site.js')
    const dir = provision(...process.argv.slice(3, 6))
    console.log(
      'Saved credentials outside your project in ' +
        dir +
        '. Add site.json to the operator registry and install client.env on the site server. Do not commit these files.',
    )
    return
  }
  if (command === 'protect') {
    const { protect } = await import('./forms.js')
    const file = process.argv.slice(3).find((v) => !v.startsWith('--'))
    console.log(protect(file, process.argv.includes('--apply')))
    return
  }
  if (command === 'benchmark') {
    const { benchmark } = await import('../studio/metrics.js')
    const rows = json(process.argv[3])
    console.log(JSON.stringify(benchmark(rows), null, 2))
    return
  }
  if (command === 'doctor') {
    const { doctor } = await import('./doctor.js')
    return doctor({
      production: process.argv.includes('--production'),
      json: process.argv.includes('--json'),
    })
  }
  if (command === 'init') return init()
  if (command === 'studio') return launchStudio()
  if (command === 'dev') {
    if (exists('.env.local')) process.loadEnvFile('.env.local')
    const { createServer } = await import(createRequire(resolve('package.json')).resolve('vite'))
    const { default: handler } = await import(resolve('posecaptcha.server.mjs'))
    const vite = await createServer({
      plugins: [
        {
          name: 'posecaptcha',
          configureServer(server) {
            server.middlewares.use('/api/posecaptcha', handler)
          },
        },
      ],
    })
    await vite.listen()
    vite.printUrls()
    return
  }
  if (command && !['--help', '-h', 'help'].includes(command)) {
    console.error('Unknown command. Run posecaptcha --help for usage.')
    process.exitCode = 1
    return
  }
  console.log(
    'posecaptcha init                 Install and open Studio (no key needed locally)\n  --key                          Prompt for TypeSafe key\nposecaptcha protect [file] [--apply]  Detect or connect one supported form\nposecaptcha benchmark <export.json>   Summarize labeled trials\nposecaptcha site <origin> <action> <gateway-url>   Provision hosted credentials\n  --no-studio                    Skip Studio\n  --no-prompt                    Skip the key prompt and Studio\nposecaptcha doctor [--json] [--production]   Check setup offline\nposecaptcha studio               Edit settings locally\nposecaptcha dev                  Run Vite with the local API',
  )
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
