export interface Question {
  id: string
  level: number
  enabled: boolean
  prompt: string
  hint: string
  judge: string
  retry: string
}
export interface Config {
  mode: 'absurd' | 'standard' | 'adaptive' | 'invisible'
  difficulty: 'easy' | 'medium' | 'hard'
  fallback: 'none' | 'turnstile' | 'work'
  invisibleCheck: 'turnstile' | 'work'
  challengeAfter: number
  blockAfter: number
  requireLiveness: boolean
  action: string
  protect: boolean
  didit: boolean
  privacyUrl: string
  retentionMinutes: number
  localModel: boolean
  rounds: number
  threshold: number
  consecutive: number
  intervalMs: number
  dailyFrames: number
  framesPerMinute: number
  allowSwap: boolean
  brand: string
  color: string
  questions: Question[]
}
type Maybe<T> = T | Promise<T>
export interface Store {
  put(key: string, value: unknown, seconds: number): Maybe<void>
  take(key: string): Maybe<unknown>
  count(key: string, seconds: number): Maybe<number>
}
// JSON imports widen string literals. Runtime validation enforces the choices.
export type ConfigInput = Partial<{
  [K in keyof Config]: Config[K] extends string ? string : Config[K]
}>
export interface VerificationEvent {
  type: 'started' | 'frame' | 'blocked' | 'fallback' | 'passed' | 'rejected' | 'providerError'
  mode: Config['mode']
  method: 'didit' | 'none' | 'blocked' | 'invisible' | 'standard' | 'absurd' | 'work' | 'turnstile'
  elapsedMs: number
}
export interface Options {
  config?: ConfigInput
  risk?: (request: Request, context: { starts: number }) => Maybe<'low' | 'medium' | 'high'>
  verifyLiveness?: (
    request: Request,
    context: { action: string; startedAt: number },
  ) => Maybe<boolean>
  onEvent?: (event: VerificationEvent) => Maybe<void>
  judge?: (
    bytes: Uint8Array,
    question: Pick<Question, 'id' | 'prompt' | 'hint' | 'judge' | 'retry'> & {
      side?: 'left' | 'right'
    },
    apiKey?: string,
  ) => Maybe<number>
  apiKey?: string
  origin?: string
  action?: string
  session?: (request: Request) => Maybe<string>
  clientId?: (request: Request) => Maybe<string>
  store?: Store
}
export function createPoseCaptcha(options?: Options): {
  handle: (request: Request) => Promise<Response>
  verify: (request: Request, token: unknown) => Promise<boolean>
}
export function defaults(): Config
export function validate(input?: ConfigInput): Config
export function memoryStore(): Store
export function redisStore(url: string, token: string): Store
export function nodeHandler(
  handle: (request: Request) => Promise<Response>,
): (
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
) => Promise<void>

export function createVerificationGateway(
  sites: Record<
    string,
    { secretHash: string; origin: string; action: string; config: ConfigInput }
  >,
  store?: Store,
): (req: Request) => Promise<Response>
