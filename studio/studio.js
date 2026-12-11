const $ = (s) => document.querySelector(s)
const edit = $('#edit'),
  controls = $('#controls')
const names = ['All', 'Basics', 'Coordination', 'Expressions', 'Imagination', 'Final inspection']
let { config, key } = await (await fetch('/config')).json()
let selected = config.questions[0],
  level = 0,
  dirty = false
$('#key').textContent = key ? 'API key configured' : 'No TypeSafe key configured'
function notice(message, error = false) {
  $('#notice').textContent = message
  $('#notice').classList.toggle('error', error)
}
function change() {
  dirty = true
  notice('Unsaved changes')
}
function fill(form, data) {
  for (const el of form.elements) {
    if (!el.name) continue
    if (el.type === 'checkbox') el.checked = data[el.name]
    else el.value = data[el.name]
  }
}
function button(text, active, click) {
  const node = document.createElement('button')
  node.textContent = text
  node.classList.toggle('active', active)
  node.onclick = click
  return node
}
function list() {
  $('#groups').replaceChildren(
    ...names.map((name, n) =>
      button((n ? n + ' · ' : '') + name, n === level, () => {
        level = n
        selected = config.questions.find((q) => !level || q.level === level)
        render()
      }),
    ),
  )
  $('#list').replaceChildren(
    ...config.questions
      .filter((q) => !level || q.level === level)
      .map((q) => {
        const node = button(q.prompt || 'Untitled pose', q === selected, () => {
          selected = q
          render()
        })
        node.classList.toggle('off', !q.enabled)
        return node
      }),
  )
}
function render() {
  list()
  edit.hidden = !selected
  if (selected) fill(edit, selected)
  fill(controls, config)
}
for (const form of [edit, controls]) {
  form.onsubmit = (e) => e.preventDefault()
  form.oninput = (event) => {
    const el = event.target,
      target = form === edit ? selected : config
    target[el.name] =
      el.type === 'checkbox'
        ? el.checked
        : el.type === 'number' || el.name === 'level'
          ? Number(el.value)
          : el.value
    if (el.name === 'level') level = target.level
    change()
    list()
  }
}
$('#add').onclick = () => {
  selected = {
    id: crypto.randomUUID(),
    level: level || 1,
    enabled: true,
    prompt: '',
    hint: '',
    judge: '',
    retry: 'Please try again.',
  }
  config.questions.unshift(selected)
  change()
  render()
  edit.elements.prompt.focus()
}
$('#remove').onclick = () => {
  config.questions = config.questions.filter((q) => q !== selected)
  selected = config.questions.find((q) => !level || q.level === level)
  change()
  render()
}
$('#restore').onclick = async () => {
  if (!confirm('Replace all settings and questions with the defaults? Save to apply.')) return
  config = await (await fetch('/defaults')).json()
  level = 0
  selected = config.questions[0]
  change()
  render()
}
function preview() {
  $('#summary').textContent = !key
    ? 'Set TYPESAFE_API_KEY and restart Studio to test your poses.'
    : dirty
      ? 'This preview uses the last saved settings. Save to apply your changes.'
      : 'These checks use your TypeSafe key and count toward your API usage.'
  $('#frame').hidden = !key
  $('#setup').hidden = key
  if (!key) return
  const iframe = document.createElement('iframe')
  iframe.src = '/posecaptcha/index.html'
  iframe.title = 'Saved challenge preview'
  iframe.allow = 'camera'
  $('#frame').replaceChildren(iframe)
}
$('#save').onclick = async () => {
  const incomplete = config.questions.find((q) => !q.prompt.trim())
  if (incomplete) {
    selected = incomplete
    level = 0
    $('#poses').click()
    render()
    edit.elements.prompt.focus()
    return notice('Give this pose a question before saving.', true)
  }
  const active = new Set(config.questions.filter((q) => q.enabled).map((q) => q.level))
  if (active.size < config.rounds) {
    return notice(
      'Enable poses at ' + config.rounds + ' difficulty levels or reduce the number of rounds.',
      true,
    )
  }
  if (!controls.checkValidity()) {
    $('#settings').click()
    controls.reportValidity()
    return notice('Check the highlighted setting.', true)
  }
  const snapshot = JSON.stringify(config)
  $('#save').disabled = true
  try {
    const r = await fetch('/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: snapshot,
    })
    const data = await r.json()
    if (!r.ok) return notice(data.error, true)
    dirty = snapshot !== JSON.stringify(config)
    notice(dirty ? 'Unsaved changes' : 'Saved locally')
    if (!$('#play').hidden) preview()
  } catch {
    notice('Unable to save. Is Studio still running?', true)
  } finally {
    $('#save').disabled = false
  }
}
const tabs = { poses: 'questions', settings: 'options', preview: 'play' }
for (const name of Object.keys(tabs))
  $('#' + name).onclick = () => {
    for (const [id, page] of Object.entries(tabs)) {
      $('#' + id).classList.toggle('active', id === name)
      $('#' + page).hidden = id !== name
    }
    $('#frame').replaceChildren()
    if (name === 'preview') preview()
  }
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault()
    e.returnValue = true
  }
}
render()
