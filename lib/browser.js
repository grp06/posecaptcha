export function mountPoseCaptcha(container, { onVerify, onReset } = {}) {
  const frame = document.createElement('iframe')
  frame.src = '/posecaptcha/index.html'
  frame.title = 'Human verification'
  frame.allow = 'camera'
  frame.style.cssText = 'border:0;width:100%;height:720px;display:block'
  const field = document.createElement('input')
  field.type = 'hidden'
  field.name = 'posecaptcha'
  function receive(event) {
    if (
      event.source !== frame.contentWindow ||
      event.origin !== location.origin ||
      event.data?.source !== 'posecaptcha'
    )
      return
    const { height, token } = event.data
    if (Number.isFinite(height)) frame.style.height = Math.max(105, Math.min(height + 2, 1400)) + 'px'
    if (typeof token === 'string' && /^[\w-]{43}$/.test(token)) {
      field.value = token
      onVerify?.(token)
    }
    if (token === null) {
      field.value = ''
      onReset?.()
    }
  }
  window.addEventListener('message', receive)
  container.append(frame, field)
  return () => {
    window.removeEventListener('message', receive)
    frame.remove()
    field.remove()
  }
}
