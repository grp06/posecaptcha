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
let worker, detector, widgetId, providerScript
let state,
  stream,
  deadline,
  timer,
  requesting = false,
  paused = false,
  busy = false,
  turn = 0
const messages = {
  blocked: 'Too many attempts or elevated risk. Try again later.',
  liveness: 'A separate live presence check is required. Contact this site for help.',
  provider: 'Turnstile is unavailable. Check the site configuration.',
  verification: 'Verification failed. Please try again.',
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
  const live = state?.method === 'didit'
  const quiet = ['work', 'turnstile', 'didit'].includes(state?.method)
  const standard = state?.method === 'standard'
  const absurd = state?.method === 'absurd'
  document.body.classList.toggle('standard', standard)
  document.body.classList.toggle('quiet', quiet)
  $('#target').hidden = !standard || !stream || done
  $('#target').classList.toggle('right', state?.side === 'right')
  $('#step').textContent = state?.round ? state.round + ' of ' + state.rounds : ''
  $('#intro').textContent = done
    ? 'Verification complete'
    : quiet
      ? 'Browser check'
      : 'Using your webcam'
  $('#prompt').textContent = done
    ? absurd
      ? 'Human confirmed.'
      : 'Check passed.'
    : quiet
      ? 'Verifying your browser'
      : state?.prompt || 'Verify you’re human'
  $('#hint').textContent = done
    ? absurd
      ? 'Your application has been approved. Please continue to behave naturally.'
      : 'You can continue now.'
    : quiet
      ? 'No camera needed.'
      : state?.hint || 'Complete the check to continue.'
  $('#passed').hidden = !done
  $('#success').textContent = done ? 'Verified' : 'Check passed'
  $('.brand strong').textContent = state?.brand || 'poseCAPTCHA'
  document.documentElement.style.setProperty('--blue', state?.color || '#3579dd')
  const vendor = state?.customJudge ? 'this site’s verifier' : 'TypeSafe'
  const disclosure = quiet
    ? state.method === 'work'
      ? 'This browser solves a short computation locally.'
      : 'Cloudflare Turnstile checks this browser.'
    : standard
      ? (state.localModel
          ? 'Hand tracking runs locally. '
          : 'Hand tracking runs locally with a model from Google. ') +
        'Only the area around your hand goes to ' +
        vendor +
        '. Keep your face out of that area.'
      : state
        ? 'While active, a photo goes to ' +
          vendor +
          ' every ' +
          state.interval / 1000 +
          ' seconds. No audio is recorded.'
        : 'Camera off.'
  const info = live
    ? 'Didit uses your camera to check liveness. Return here when you finish.'
    : disclosure + (state?.didit ? ' Didit will also request camera access.' : '')
  $('#privacy').textContent =
    (state?.preview ? 'Local preview only. ' : '') +
    (done ? 'Verification expires after 90 seconds.' : info)
  $('#data').textContent = info
  $('#privacyPolicy').hidden = !state?.privacyUrl
  if (state?.privacyUrl) $('#privacyPolicy').href = state.privacyUrl
  $('#fallback').textContent = state?.didit
    ? 'Skip gestures (Didit still requires a camera)'
    : 'Verify without a camera'
  $('#liveLink').hidden = !live || done
  if (live && !done) {
    $('#liveLink').href = state.url
    $('#intro').textContent = 'Additional verification'
    $('#prompt').textContent = 'Complete a liveness check'
    $('#hint').textContent =
      'Open Didit, follow the camera instructions, then return to check your result.'
  } else $('#liveLink').removeAttribute('href')
  if (!done && state?.didit && !live)
    $('#hint').textContent = state.hint || 'A camera check follows this step.'
  $('#rules').textContent = quiet
    ? 'Wait for the browser check to finish.'
    : standard
      ? 'Move your hand into the highlighted area and hold each gesture. Use the side you see on screen.'
      : 'Hold each requested pose until the check passes. Use the headphones to hear instructions.'
  $('#fallback').hidden = done || !state?.fallback || state.fallback === 'none'
  $('#fallback').disabled = busy
  action.hidden = quiet && !live && !done && !paused
  $('#provider').hidden = state?.method !== 'turnstile' || done || paused
  alt.hidden = done || !state?.swap
  alt.disabled = busy || requesting
  action.disabled = requesting || (!stream && busy)
  action.textContent = done
    ? absurd
      ? 'Play again'
      : 'Check again'
    : stream
      ? 'Pause'
      : paused
        ? 'Resume'
        : state
          ? 'Enable camera'
          : 'Retry'
  if (live && !done) action.textContent = 'Check result'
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
  worker?.terminate()
  worker = null
  detector?.close()
  detector = null
  if (widgetId !== undefined) window.turnstile?.remove(widgetId)
  widgetId = undefined
  $('#provider').replaceChildren()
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
  if (state.method === 'standard' && !detector.capture(canvas, state.side)) {
    status('Hold your hand in the highlighted area.')
    return null
  }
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
function checkBrowser() {
  const current = turn
  const failed = () => {
    if (current !== turn) return
    state = null
    stop('Browser check unavailable. Please retry.', true)
  }
  const submit = (answer) => {
    if (current !== turn) return
    if (!answer) return failed()
    worker?.terminate()
    send('answer', answer)
  }
  if (state.method === 'work') {
    status('Checking browser…')
    worker = new Worker('./work.js')
    worker.onerror = failed
    worker.onmessage = (e) => submit(e.data)
    worker.postMessage({ bits: state.bits, challenge: state.challenge })
  } else {
    status('Loading Turnstile…')
    providerScript ??= new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.onload = resolve
      script.onerror = reject
      document.head.append(script)
    })
    providerScript
      .then(() => {
        if (current !== turn) return
        status()
        widgetId = window.turnstile.render($('#provider'), {
          sitekey: state.siteKey,
          action: 'posecaptcha',
          cData: state.challenge,
          size: 'compact',
          callback: submit,
          'error-callback': failed,
          'expired-callback': failed,
        })
      })
      .catch(() => {
        providerScript = null
        failed()
      })
  }
}
async function send(op, answer) {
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
    if (op === 'frame' && !body && detector) return schedule(140)
    if (op === 'frame' && !body) throw new Error(messages.frame)
    if (op === 'frame' && (turn !== current || document.hidden)) return
    const headers = { 'x-pose-op': op }
    const preview = new URLSearchParams(location.hash.slice(1))
    if (preview.has('trial')) {
      headers['x-studio-trial'] = preview.get('trial')
      headers['x-studio-risk'] = preview.get('risk') || 'auto'
    }
    if (answer) headers['x-pose-answer'] = answer
    if (old?.ticket) headers['x-pose-ticket'] = old.ticket
    const res = await fetch('/api/posecaptcha', {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(24000),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(messages[data.error] || messages.service)
    if (turn !== current && !paused) return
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
    if (data.method === 'didit' || (data.method === 'turnstile' && stream)) {
      paused = false
      stop()
      if (data.method === 'didit') {
        if (op === 'decision') status('Still pending. Finish the check and try again.')
      } else checkBrowser()
      return
    }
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
    if (['turnstile', 'work'].includes(data.method)) {
      draw()
      checkBrowser()
    }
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
    if (state.method === 'standard') {
      status('Loading hand tracking…')
      try {
        const model = await (await import('./tracker.js')).tracker(state.localModel)
        if (current !== turn) {
          model.close()
          return
        }
        detector = model
      } catch {
        if (current === turn)
          stop('Hand tracking unavailable. Check your connection or use another browser.', true)
        return
      }
    }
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
    if (current === turn && err.name === 'NotAllowedError') notify({ event: 'cameraDenied' })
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
  if (stream || requesting || (!state?.token && ['work', 'turnstile'].includes(state?.method))) {
    paused = true
    stop(message)
  }
}
action.onclick = () => {
  if (!state || state.token) reset()
  else if (state.method === 'didit') send('decision')
  else if (['work', 'turnstile'].includes(state.method)) reset()
  else if (stream) pause()
  else start()
}
$('#fallback').onclick = () => {
  if (busy) return
  paused = false
  stop()
  send('fallback')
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
  if (['work', 'turnstile', 'didit'].includes(state?.method)) return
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
