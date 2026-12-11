export interface Callbacks {
  onVerify?: (token: string) => void
  onReset?: () => void
}
export function mountPoseCaptcha(container: HTMLElement, callbacks?: Callbacks): () => void
