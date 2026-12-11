const $ = (selector) => document.querySelector(selector)
const video = $('video'),
  action = $('#action'),
  feedback = $('#feedback'),
  alt = $('#alternative')
const canvas = document.createElement('canvas')
canvas.width = canvas.height = 640
const ctx = canvas.getContext('2d')
const claim = $('#claim'),
  challenge = $('#challenge')
let state,
  stream,
  deadline,
  timer,
  requesting = false,
  paused = false,
  busy = false,
  turn = 0
const messages = {
  rate: 'Too many checks. Try again next minute.',
  budget: 'The daily check limit has been reached. Try again tomorrow.',
  expired: 'This challenge expired. Start again.',
  service: 'Verification unavailable. Check the server configuration or try again.',
  origin: 'This site is not authorized.',
  frame: 'Camera frame rejected. Try again.',
}
function notify(data) {
  if (parent !== window) parent.postMessage({ source: 'posecaptcha', ...data }, location.origin)
}
const resize = () => notify({ height: document.body.offsetHeight })
new ResizeObserver(resize).observe(document.body)
function status(message = '', error = false) {
  feedback.hidden = !message
  feedback.textContent = message
  feedback.classList.toggle('error', error)
}
function draw() {
  const done = !!state?.token
  document.body.classList.toggle('complete', done)
  document.body.classList.toggle('live', !!stream)
  document.body.classList.toggle('requesting', requesting)
  $('#step').textContent = state ? state.round + ' of ' + state.rounds : ''
  $('#intro').textContent = done ? 'Verification complete' : 'Using your webcam'
  $('#prompt').textContent = done ? 'Human confirmed.' : state?.prompt || 'Verify you’re human'
  $('#hint').textContent = done
    ? 'Your application has been approved. Please continue to behave naturally.'
    : state?.hint || 'Complete the requested pose to continue.'
  $('#passed').hidden = !done
  $('#success').textContent = done ? 'Verified' : 'Check passed'
  $('.brand strong').textContent = state?.brand || 'poseCAPTCHA'
  document.documentElement.style.setProperty('--blue', state?.color || '#3579dd')
  $('#privacy').textContent = done
    ? 'Camera disconnected. Verification expires after 90 seconds.'
    : state
      ? 'While active, a photo goes to TypeSafe every ' +
        state.interval / 1000 +
        ' seconds. This app saves no photos and records no audio.'
      : 'This app sends photos to TypeSafe for verification only while the camera is active.'
  alt.hidden = done || !state?.swap
  alt.disabled = busy || requesting
  action.disabled = requesting || (!stream && busy)
  action.textContent = done
    ? 'Play again'
    : stream
      ? 'Pause'
      : paused
        ? 'Resume'
        : state
          ? 'Enable camera'
          : 'Retry'
  claim.title = challenge.hidden
    ? 'Open challenge'
    : done
      ? 'Human verified'
      : stream
        ? 'Pause and close challenge'
        : 'Continue to camera verification'
  claim.setAttribute('aria-expanded', String(!challenge.hidden))
}
function stop(message = '', error = false) {
  turn++
  clearTimeout(timer)
  clearTimeout(deadline)
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
  video.srcObject = null
  video.hidden = true
  $('#portrait').hidden = false
  ctx.clearRect(0, 0, 640, 640)
  status(message, error)
  draw()
}
function snapshot() {
  const w = video.videoWidth,
    h = video.videoHeight,
    side = Math.min(w, h)
  ctx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 640, 640)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.79))
}
function schedule(ms) {
  clearTimeout(timer)
  if (stream) timer = setTimeout(() => send('frame'), ms)
}
function limit() {
  clearTimeout(deadline)
  deadline = setTimeout(() => pause('Paused after two minutes. Resume when ready.'), 120000)
}
async function send(op) {
  if (busy || (op === 'frame' && (!stream || document.hidden))) return
  busy = true
  const current = turn,
    start = performance.now()
  const old = state
  if (op !== 'frame') draw()
  try {
    if (op === 'frame' && video.readyState < 2) {
      schedule(300)
      return
    }
    const body = op === 'frame' ? await snapshot() : undefined
    if (op === 'frame' && !body) throw new Error(messages.frame)
    if (op === 'frame' && (turn !== current || document.hidden)) return
    const headers = { 'x-pose-op': op }
    if (old?.ticket) headers['x-pose-ticket'] = old.ticket
    const res = await fetch('/api/posecaptcha', {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(24000),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(messages[data.error] || messages.service)
    if (data.token) {
      state = { ...old, ...data }
      paused = false
      stop()
      notify({ token: data.token })
      timer = setTimeout(() => {
        notify({ token: null })
        state = null
        stop('Verification expired. Start again.')
      }, data.expiresIn * 1000)
      return
    }
    state = data
    if (turn !== current) return
    if (data.passed && stream) {
      $('#passed').hidden = false
      alt.hidden = true
      status()
      clearTimeout(deadline)
      timer = setTimeout(() => {
        draw()
        limit()
        schedule(900)
      }, 1050)
      return
    }
    if (op !== 'frame') status()
    if (stream) {
      status(data.feedback || 'Waiting for the requested pose…')
      schedule(
        data.retryAfterMs ??
          (op === 'swap' ? 900 : Math.max(180, data.interval - (performance.now() - start))),
      )
    }
  } catch (err) {
    state = null
    paused = false
    stop(Object.values(messages).includes(err.message) ? err.message : messages.service, true)
  } finally {
    busy = false
    if ($('#passed').hidden || !stream) draw()
  }
}
function reset() {
  notify({ token: null })
  state = null
  paused = false
  challenge.hidden = false
  stop()
  send('start')
}
async function start() {
  if (requesting || busy) return
  if (!navigator.mediaDevices?.getUserMedia)
    return status('Camera access requires localhost or HTTPS.', true)
  requesting = true
  const current = ++turn
  draw()
  status('Waiting for camera access…')
  try {
    const camera = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } },
      audio: false,
    })
    if (current !== turn || document.hidden) {
      camera.getTracks().forEach((t) => t.stop())
      return
    }
    stream = camera
    camera.getVideoTracks()[0].onended = () => {
      if (current === turn) stop('Camera disconnected. Reconnect it and resume.', true)
    }
    video.srcObject = camera
    await video.play()
    if (current !== turn) return
    video.hidden = false
    $('#portrait').hidden = true
    status('Waiting for the requested pose…')
    limit()
    schedule(450)
  } catch (err) {
    if (current === turn)
      stop(
        err.name === 'NotAllowedError'
          ? 'Camera blocked. Allow camera access and try again.'
          : 'Camera unavailable. Check that it is connected.',
        true,
      )
  } finally {
    requesting = false
    draw()
  }
}
function pause(message = 'Paused. Your camera is off.') {
  window.speechSynthesis?.cancel()
  if (stream || requesting) {
    paused = true
    stop(message)
  }
}
action.onclick = () => {
  if (!state || state.token) reset()
  else if (stream) pause()
  else start()
}
alt.onclick = () => {
  if (!busy) {
    clearTimeout(timer)
    send('swap')
  }
}
function collapse() {
  pause()
  challenge.hidden = true
  draw()
  claim.focus()
}
claim.onclick = () => {
  if (!challenge.hidden && (stream || state?.token)) return collapse()
  challenge.hidden = false
  draw()
  if (!state?.token && !feedback.classList.contains('error')) status('Enable your camera to begin.')
  action.focus()
}
$('#portrait').onclick = () => {
  if (!requesting && !feedback.classList.contains('error'))
    status('The traffic light is exempt. Please enable your camera.')
}
function showInfo(privacy) {
  pause()
  $('#about').textContent = privacy ? 'Camera privacy' : 'How to play'
  $('#rules').hidden = privacy
  $('dialog').showModal()
}
$('#info').onclick = $('#helpLink').onclick = () => showInfo(false)
$('#privacyLink').onclick = () => showInfo(true)
const read = $('#read')
read.hidden = !window.speechSynthesis
read.onclick = () => {
  speechSynthesis.cancel()
  const spoken = new SpeechSynthesisUtterance(
    $('#prompt').textContent + ' ' + $('#hint').textContent,
  )
  spoken.lang = 'en-US'
  speechSynthesis.speak(spoken)
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('dialog').open && !challenge.hidden) collapse()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
window.addEventListener('pagehide', () => pause())
window.addEventListener('message', (e) => {
  if (e.origin === location.origin && e.source === parent && e.data?.posecaptcha === 'pause')
    pause()
})
reset()
