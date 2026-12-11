import { levels } from './questions.js'

export function defaults() {
  return {
    mode: 'absurd',
    difficulty: 'medium',
    fallback: 'none',
    invisibleCheck: 'work',
    challengeAfter: 3,
    blockAfter: 10,
    requireLiveness: false,
    localModel: false,
    rounds: 1,
    threshold: 0.76,
    consecutive: 2,
    intervalMs: 1100,
    dailyFrames: 1500,
    framesPerMinute: 75,
    allowSwap: true,
    brand: 'poseCAPTCHA',
    color: '#3579dd',
    questions: levels.flatMap((group, level) =>
      group.map(([prompt, hint, judge, retry], i) => ({
        id: level + 1 + '-' + (i + 1),
        level: level + 1,
        enabled: true,
        prompt,
        hint,
        judge,
        retry,
      })),
    ),
  }
}

export function validate(input = {}) {
  const config = { ...defaults(), ...input }
  const fail = (field) => {
    throw new Error('Invalid setting: ' + field)
  }
  if (!['absurd', 'standard', 'invisible', 'adaptive'].includes(config.mode)) fail('mode')
  if (!['easy', 'medium', 'hard'].includes(config.difficulty)) fail('difficulty')
  if (!['none', 'work', 'turnstile'].includes(config.fallback)) fail('fallback')
  if (!['work', 'turnstile'].includes(config.invisibleCheck)) fail('invisibleCheck')
  if (typeof config.localModel !== 'boolean') fail('localModel')
  if (typeof config.requireLiveness !== 'boolean') fail('requireLiveness')
  if (config.challengeAfter >= config.blockAfter) fail('risk thresholds')
  for (const [name, min, max] of [
    ['challengeAfter', 0, 29],
    ['blockAfter', 1, 30],
    ['rounds', 1, 5],
    ['intervalMs', 800, 5000],
    ['consecutive', 2, 5],
    ['dailyFrames', 1, 1000000],
    ['framesPerMinute', 1, 600],
  ]) {
    if (!Number.isInteger(config[name]) || config[name] < min || config[name] > max) fail(name)
  }
  if (!Number.isFinite(config.threshold) || config.threshold < 0.5 || config.threshold > 1)
    fail('threshold')
  if (typeof config.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(config.color)) fail('color')
  if (
    typeof config.allowSwap !== 'boolean' ||
    typeof config.brand !== 'string' ||
    !config.brand.trim() ||
    config.brand.length > 24
  )
    fail('branding or swap')
  if (!Array.isArray(config.questions) || config.questions.length > 200) fail('questions')
  const ids = new Set()
  for (const q of config.questions) {
    if (!q || typeof q.id !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(q.id) || ids.has(q.id))
      fail('question ID')
    ids.add(q.id)
    if (![1, 2, 3, 4, 5].includes(q.level) || typeof q.enabled !== 'boolean')
      fail('level or enabled')
    for (const [field, size] of Object.entries({
      prompt: 120,
      hint: 220,
      judge: 600,
      retry: 160,
    })) {
      if (
        typeof q[field] !== 'string' ||
        q[field].length > size ||
        (field === 'prompt' && !q[field].trim())
      )
        fail(field)
    }
  }
  const active = new Set(config.questions.filter((q) => q.enabled).map((q) => q.level))
  if (config.mode === 'absurd' && active.size < config.rounds)
    throw new Error('Enable at least one pose in each of ' + config.rounds + ' different levels.')
  return config
}
