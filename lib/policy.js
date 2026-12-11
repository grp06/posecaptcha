import { createHash, randomInt, randomBytes } from 'node:crypto'

const gestures = [
  ['palm', 'Open your hand', 'Spread all five fingers.', 'an open palm with fingers spread'],
  ['fist', 'Make a fist', 'Curl your fingers into your palm.', 'a closed fist with fingers curled'],
  [
    'peace',
    'Show a V sign',
    'Raise your index and middle fingers.',
    'only the index and middle fingers extended in a V',
  ],
  [
    'one',
    'Point up',
    'Extend only your index finger.',
    'a single raised index finger with other fingers folded',
  ],
  [
    'thumb',
    'Give a thumbs-up',
    'Make a fist with your thumb up.',
    'a closed hand with only the thumb pointing up',
  ],
]
export function nextGesture(state) {
  const choices = gestures.filter(([id]) => !state.used.includes(id))
  const [id, prompt, hint, shape] = choices[randomInt(choices.length)]
  state.used.push(id)
  // The camera preview is mirrored. The server receives the original orientation.
  const side = state.side
    ? state.side === 'left'
      ? 'right'
      : 'left'
    : randomInt(2)
      ? 'left'
      : 'right'
  state.side = side
  state.gesture = {
    id,
    side,
    prompt: prompt + ' on the ' + side + '.',
    hint,
    judge:
      'Does this image clearly show a human hand forming ' +
      shape +
      ' with the center of the hand in the ' +
      (side === 'left' ? 'right' : 'left') +
      ' half of the image? The rest of the image may be masked. A face is not required.',
    retry: 'Keep the entire hand inside the highlighted area.',
  }
  state.streak = 0
  state.misses = 0
}

// Decisions use server observations only. Missing client identity never earns the low-risk path.
export async function route(config, options, req, starts, identified) {
  const assessment = options.risk ? await options.risk(req, { starts }) : undefined
  if (options.risk && !['low', 'medium', 'high'].includes(assessment))
    throw new Error('Invalid risk decision')
  if (
    assessment === 'high' ||
    (config.mode === 'adaptive' && identified && starts > config.blockAfter)
  )
    return 'blocked'
  if (config.mode !== 'adaptive') return config.mode
  if (assessment === 'medium' || (identified && starts > config.challengeAfter)) return 'standard'
  return identified || assessment === 'low' ? 'invisible' : 'standard'
}

export function beginWork(state, method, difficulty) {
  state.method = method
  state.challenge = randomBytes(24).toString('hex')
  state.bits = { easy: 13, medium: 15, hard: 17 }[difficulty]
}

export function verifyWork(state, answer) {
  if (!/^(0|[1-9]\d{0,9})$/.test(answer)) return false
  const value = createHash('sha256')
    .update(state.challenge + ':' + answer)
    .digest()
    .readUInt32BE(0)
  return value < 2 ** (32 - state.bits)
}

export function turnstileKeys() {
  return { site: process.env.TURNSTILE_SITE_KEY, secret: process.env.TURNSTILE_SECRET_KEY }
}

export async function verifyTurnstile(state, answer, origin) {
  const { secret } = turnstileKeys()
  if (!secret || !answer || answer.length > 2048) return false
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: answer }),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    cache: 'no-store',
  })
  if (!res.ok) throw new Error('Verification unavailable')
  const data = await res.json()
  return (
    data.success === true &&
    data.hostname === new URL(origin).hostname &&
    data.action === 'posecaptcha' &&
    data.cdata === state.challenge
  )
}
