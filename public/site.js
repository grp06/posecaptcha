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
  const command = document.querySelector('#install code').textContent
  try {
    await navigator.clipboard.writeText(command)
    copy.textContent = 'Copied. Run it in your project directory.'
  } catch {
    copy.textContent = command
  }
}

const prompt = document.querySelector('#agent-prompt')
const agentStatus = document.querySelector('#agent-status')
document.querySelector('#agent-copy').onclick = async () => {
  agentStatus.hidden = false
  try {
    await navigator.clipboard.writeText(prompt.textContent.trim().replace(/\s+/g, ' '))
    agentStatus.textContent = 'Copied. Paste it into your coding agent from the app directory.'
    prompt.hidden = true
  } catch {
    agentStatus.textContent = 'Select and copy the prompt below.'
    prompt.hidden = false
  }
}
