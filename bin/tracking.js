import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const files = [
  'vision_bundle.mjs',
  'LICENSE',
  'NOTICE',
  ...['vision_wasm_internal', 'vision_wasm_module_internal'].flatMap((name) =>
    ['js', 'wasm'].map((ext) => 'wasm/' + name + '.' + ext),
  ),
]
export function trackingAsset(name) {
  if (!files.includes(name)) return
  return fileURLToPath(new URL(name, import.meta.resolve('@mediapipe/tasks-vision')))
}
export function copyTracking(target) {
  for (const file of files) {
    const dest = join(target, 'tracking', file)
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(trackingAsset(file), dest)
  }
}
