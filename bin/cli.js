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
  create(configFile, JSON.stringify(defaults(), null, 2) + '\n')
  if (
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
  const tracked = spawnSync('git', ['ls-files', '--error-unmatch', '.env.local'], { stdio: 'ignore' })
  if (tracked.status === 0) throw new Error('Refusing to save a key in a tracked .env.local')
  if (!exists('.gitignore') || !read('.gitignore', 'utf8').split('\n').includes('.env.local'))
    write('.gitignore', '\n.env.local\n', { flag: 'a' })
  if (exists('.env.local') && !lstatSync('.env.local').isFile())
    throw new Error('Invalid environment file')
  write('.env.local', '\nTYPESAFE_API_KEY=' + key + '\n', { flag: 'a', mode: 0o600 })
  chmodSync('.env.local', 0o600)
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
  if (!deps.posecaptcha) {
    const spec = 'https://codeload.github.com/grp06/posecaptcha/tar.gz/refs/tags/v' + pkg.version
    const result = spawnSync('npm', ['install', '--save', spec, '--no-fund', '--no-audit'], {
      stdio: 'inherit',
    })
    if (result.status !== 0) throw new Error('Dependency installation failed.')
  }
  await configure()
  cpSync(new URL('../public/posecaptcha/', import.meta.url), target, { recursive: true })
  write(target + '/.posecaptcha', pkg.version)
  if (next) {
    const rel = app === 'app' ? '../../../' : '../../../../'
    create(
      api,
      `import {createPoseCaptcha} from 'posecaptcha/server'
import config from '${rel}posecaptcha.config.json'
export const runtime = 'nodejs'
const captcha = createPoseCaptcha({config})
export const POST = captcha.handle
`,
    )
    create(
      app + '/api/posecaptcha-example/route.' + ext,
      `import {createPoseCaptcha} from 'posecaptcha/server'
import config from '${rel}posecaptcha.config.json'
const captcha = createPoseCaptcha({config})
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
  console.log("Use <PoseCaptcha /> from 'posecaptcha' or mountPoseCaptcha from 'posecaptcha/browser'.")
  console.log(
    'Run npx posecaptcha studio to edit poses. Check the server proof inside your protected action. Production requires a shared store.',
  )
}
async function main() {
  const command = process.argv[2]
  if (command === 'init') return init()
  if (exists('.env.local')) process.loadEnvFile('.env.local')
  if (command === 'studio') {
    const { studio } = await import('../studio/server.js')
    return studio(resolve(configFile))
  }
  if (command === 'dev') {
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
  console.log(
    'posecaptcha init [--no-prompt]   Install in an existing app\nposecaptcha studio               Edit settings locally\nposecaptcha dev                  Run Vite with the local API',
  )
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
