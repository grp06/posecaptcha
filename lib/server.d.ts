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
export interface Options {
  config?: Partial<Config>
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
export function validate(input?: Partial<Config>): Config
export function memoryStore(): Store
export function redisStore(url: string, token: string): Store
export function nodeHandler(
  handle: (request: Request) => Promise<Response>,
): (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>
