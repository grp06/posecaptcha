const frame = document.querySelector('iframe')
window.addEventListener('message', (e) => {
  if (
    e.origin === location.origin &&
    e.source === frame.contentWindow &&
    e.data?.source === 'posecaptcha' &&
    Number.isFinite(e.data.height)
  ) {
    frame.style.height = Math.min(1400, e.data.height + 3) + 'px'
  }
})
const copy = document.querySelector('#copy')
document.querySelector('#install').onclick = async () => {
  const command = document.querySelector('button code').textContent
  try {
    await navigator.clipboard.writeText(command)
    copy.textContent = 'Copied. Run it in your project directory.'
  } catch {
    copy.textContent = command
  }
}
