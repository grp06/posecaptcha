import { parse } from '@babel/parser'
import {
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  renameSync,
  rmSync,
  lstatSync,
  realpathSync,
} from 'node:fs'
import { join, relative, resolve, dirname, sep } from 'node:path'
import { randomUUID } from 'node:crypto'

const read = (path) => readFileSync(path, 'utf8')
const ast = (s) => parse(s, { sourceType: 'module', plugins: ['jsx', 'typescript'] }).program
const clean = (p) => p.split(sep).join('/')
function scan(dir, files) {
  if (files.length >= 400) return
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    if (
      f.isSymbolicLink() ||
      f.name.startsWith('.') ||
      ['node_modules', 'posecaptcha-example', 'dist', 'build'].includes(f.name)
    )
      continue
    const file = join(dir, f.name)
    if (f.isDirectory()) scan(file, files)
    else if (f.isFile() && /\.[jt]sx?$/.test(file) && files.length < 400) files.push(file)
  }
}
function inspect(root, file, app) {
  const path = join(root, file)
  if (lstatSync(path).size > 500000) return []
  const source = read(path)
  if (!/<form\b/.test(source)) return []
  const tree = ast(source),
    nodes = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'JSXElement' && node.openingElement.name.name === 'form') nodes.push(node)
    for (const child of Object.values(node)) if (typeof child === 'object') walk(child)
  }
  walk(tree)
  return nodes.map((node) => {
    const attrs = node.openingElement.attributes
    const field = (k) => attrs.find((a) => a.name?.name === k)?.value?.value
    const action = field('action')
    const label =
      typeof action === 'string' && /^\/api\/[a-zA-Z0-9_/-]+$/.test(action) ? action : null
    const entry = { file: clean(file), action: label, line: node.loc.start.line, ready: false }
    if (
      !label ||
      !app ||
      label.includes('//') ||
      label.startsWith('/api/posecaptcha') ||
      field('method')?.toLowerCase() !== 'post' ||
      nodes.length !== 1 ||
      !node.closingElement ||
      attrs.some((a) => a.type === 'JSXSpreadAttribute' || a.name?.name === 'onSubmit') ||
      /formAction|formMethod|\bPoseCaptcha\b|\bposecaptcha\b/.test(source)
    )
      return entry
    const route = ['ts', 'js']
      .map((ext) => join(app, label.slice(1), 'route.' + ext))
      .find((p) => existsSync(join(root, p)))
    if (!route || !safe(root, route)) return entry
    const handler = read(join(root, route))
    const fn = ast(handler).body.find(
      (n) =>
        n.type === 'ExportNamedDeclaration' &&
        n.declaration?.type === 'FunctionDeclaration' &&
        n.declaration.id?.name === 'POST',
    )?.declaration
    if (
      !fn?.async ||
      fn.params[0]?.type !== 'Identifier' ||
      !handler.includes(fn.params[0].name + '.formData(') ||
      /\bposecaptcha\b|\bposeGate\b|runtime\s*=\s*['"]edge/i.test(handler)
    )
      return entry
    return {
      ...entry,
      route: clean(route),
      ready: true,
      insert: node.closingElement.start,
      importAt: tree.directives.at(-1)?.end || 0,
      guardAt: fn.body.start + 1,
      request: fn.params[0].name,
    }
  })
}
function safe(root, file) {
  const full = resolve(root, file)
  return (
    full.startsWith(resolve(root) + sep) && realpathSync(full) === full && lstatSync(full).isFile()
  )
}
export function discover(dir = process.cwd()) {
  const root = realpathSync(dir),
    app = ['src/app', 'app'].find((a) => existsSync(join(root, a)))
  const files = []
  for (const base of ['app', 'src', 'components', 'pages']) {
    const start = join(root, base)
    if (existsSync(start) && lstatSync(start).isDirectory()) scan(start, files)
  }
  const forms = files.flatMap((p) => {
    try {
      return inspect(root, relative(root, p), app)
    } catch {
      return []
    }
  })
  for (const row of forms)
    if (row.ready && forms.filter((f) => f.action === row.action).length !== 1) row.ready = false
  return forms
}
export function protect(file, apply = false, dir = process.cwd()) {
  const root = realpathSync(dir)
  const forms = discover(root)
  if (!file)
    return (
      forms
        .map(
          (f) =>
            f.file +
            ':' +
            f.line +
            ' · ' +
            (f.action || 'custom action') +
            ' · ' +
            (f.ready ? 'supported' : 'use the agent prompt'),
        )
        .join('\n') || 'No static forms found. Use the Studio integration prompt.'
    )
  const form = forms.find((f) => f.file === file && f.ready)
  if (!form)
    throw Error('Choose a single supported POST form. Run posecaptcha protect to list candidates.')
  const cfg = 'posecaptcha.config.json'
  const config = JSON.parse(read(join(root, cfg)))
  const app = form.route.startsWith('src/') ? 'src/app' : 'app'
  const issuer = ['ts', 'js']
    .map((ext) => app + '/api/posecaptcha/route.' + ext)
    .find((f) => existsSync(join(root, f)))
  if (
    !issuer ||
    !safe(root, issuer) ||
    !read(join(root, issuer)).includes('createPoseCaptcha({config,action:config.action})') ||
    config.action !== 'example'
  )
    throw Error(
      'Requires a fresh generated issuer with no connected form. Use the agent prompt for customized routes.',
    )
  const files = [form.file, form.route, cfg]
  for (const name of files)
    if (!safe(root, name)) throw Error('Cannot edit a linked or missing file.')
  const original = files.map((f) => read(join(root, f)))
  const [source, handler] = original
  const insert = (s, i, addition) => s.slice(0, i) + addition + s.slice(i)
  const ui = insert(
    insert(source, form.insert, '\n<PoseCaptcha />\n'),
    form.importAt,
    "\nimport { PoseCaptcha } from 'posecaptcha'\n",
  )
  const rel = clean(relative(dirname(form.route), cfg))
  const guard =
    '\n  const poseData = await ' +
    form.request +
    '.clone().formData()\n  if (!await poseGate.verify(' +
    form.request +
    ", poseData.get('posecaptcha'))) return Response.json({error:'Verification required'},{status:403})\n"
  const server =
    "import {createPoseCaptcha as createPoseGate} from 'posecaptcha/server'\nimport posePolicy from '" +
    rel +
    "'\nconst poseGate=createPoseGate({config:posePolicy,action:posePolicy.action})\n" +
    insert(handler, form.guardAt, guard)
  ast(ui)
  ast(server)
  const summary =
    'Protect ' +
    form.file +
    ' → ' +
    form.route +
    ' before POST runs. Bind the issuer to ' +
    form.action +
    '.'
  if (!apply) return summary + ' Review first. Add --apply to edit these files and the config.'
  const edits = [ui, server, JSON.stringify({ ...config, action: form.action }, null, 2) + '\n']
  if (JSON.stringify(JSON.parse(original[2])) !== JSON.stringify(config))
    throw Error('Files changed. Retry after review.')
  const temps = files.map((f) => join(root, f) + '.' + randomUUID() + '.tmp')
  let done = 0
  try {
    files.forEach((f, i) =>
      writeFileSync(temps[i], edits[i], { flag: 'wx', mode: lstatSync(join(root, f)).mode }),
    )
    for (const [i, f] of files.entries()) {
      if (read(join(root, f)) !== original[i]) throw Error('Files changed during setup')
      renameSync(temps[i], join(root, f))
      done++
    }
  } catch (e) {
    for (let i = 0; i < done; i++)
      if (read(join(root, files[i])) === edits[i]) writeFileSync(join(root, files[i]), original[i])
    throw e
  } finally {
    for (const temp of temps) rmSync(temp, { force: true })
  }
  return (
    summary +
    ' Review the diff and test your form. The example route no longer accepts these tokens.'
  )
}
