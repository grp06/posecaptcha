// Keep the coordinates in the same square, unmirrored space as the submitted JPEG.
export function locate(points, side) {
  if (!points?.length) return null
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys)
  const x = (left + right) / 2,
    y = (top + bottom) / 2
  const size = Math.max(right - left, bottom - top)
  if (
    size < 0.16 ||
    left < 0.01 ||
    top < 0.01 ||
    right > 0.99 ||
    bottom > 0.99 ||
    (side === 'left' ? x < 0.56 : x > 0.44)
  )
    return null
  const pad = size * 0.12
  return {
    x,
    y,
    rect: [left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad].map((v) =>
      Math.round(v * 640),
    ),
  }
}
async function load(local) {
  const { FilesetResolver, HandLandmarker } = await import('./tracking/vision_bundle.mjs')
  const options = {
    signal: AbortSignal.timeout(30000),
    integrity: 'sha256-+8KjAIDDxVcJO13fwzRpgTLrNBBEzO4yLM+LzzYHzeE=',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  }
  const response = await fetch(
    local
      ? './tracking/hand.task'
      : 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    options,
  )
  if (!response.ok) throw Error('Model unavailable')
  const vision = await FilesetResolver.forVisionTasks(
    new URL('./tracking/wasm', import.meta.url).href,
  )
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetBuffer: new Uint8Array(await response.arrayBuffer()) },
    numHands: 1,
    runningMode: 'VIDEO',
  })
}
export async function tracker(local) {
  const model = await load(local)
  let previous
  return {
    close: () => model.close(),
    capture(canvas, side) {
      const hand = locate(model.detectForVideo(canvas, performance.now()).landmarks[0], side)
      const last = previous
      previous = hand
      if (!hand || !last || Math.hypot(hand.x - last.x, hand.y - last.y) > 0.075) return false
      const ctx = canvas.getContext('2d')
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, 640, 640)
      ctx.rect(...hand.rect)
      ctx.clip('evenodd')
      ctx.fillStyle = 'black'
      ctx.fillRect(0, 0, 640, 640)
      ctx.restore()
      return true
    },
  }
}
