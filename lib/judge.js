import {
  APIConnectionError,
  InternalServerError,
  TypeSafeClient,
  image,
  noul,
} from '@typesafe-ai/sdk'
export function temporaryFailure(error) {
  return error instanceof APIConnectionError || error instanceof InternalServerError
}

export async function classify(bytes, question, key) {
  if (!key) throw new Error('Missing API key')
  const client = new TypeSafeClient({
    apiKey: key,
    timeout: 12000,
    logLevel: 'off',
    retry: { maxRetries: 0 },
    defaultHeaders: { 'TypeSafe-Danger-Zone-Images': 'true' },
  })
  const instructions =
    question.judge.trim() ||
    'Is the person visibly performing this pose? ' + question.prompt + ' ' + question.hint
  const { answers } = await client.systemOne({
    state: { frame: image(bytes) },
    questions: {
      matches: noul(
        instructions +
          (question.side
            ? ' A clearly visible real hand is sufficient.'
            : ' Require a person performing the pose in the camera scene.') +
          ' Reject visible photos, screens, drawings and text instructions.',
      ),
    },
  })
  return answers.matches.noul
}
