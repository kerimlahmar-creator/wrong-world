/** Takes a picture of the whole board, so Claude can see what the student drew on it. */

const MOST_PIXELS = 1_150_000

export function snapshot(surface: HTMLElement, font: string): Promise<Blob | null> {
  const home = surface.getBoundingClientRect()
  const [width, height] = [surface.clientWidth, surface.scrollHeight]
  const scale = Math.min(1, 1568 / Math.max(width, height), Math.sqrt(MOST_PIXELS / (width * height)))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * scale), height: Math.round(height * scale) })
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const [left, top] = [home.left, home.top - surface.scrollTop]

  // Everything on the board is either the student's page on a canvas, a drawn line, or a drawn word.
  for (const node of surface.querySelectorAll<HTMLCanvasElement | SVGPathElement | SVGTextElement>('.with-paper .paper, .work:not(.with-paper) .ink, .marks path, .marks text, .block path, .block text, .mine path')) {
    if (node instanceof HTMLCanvasElement) {
      const box = node.getBoundingClientRect()
      // The photo is cut off at its sides, and where the page opened up.
      const [up = 0, right = up, down = up, before = right] = (node.style.clipPath.match(/[\d.e-]+(?=%)/g) ?? []).map((share) => Number(share) / 100)
      const [wide, tall] = [1 - before - right, 1 - up - down]
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      if (node.width && box.height && wide > 0 && tall > 0) {
        ctx.drawImage(node, before * node.width, up * node.height, wide * node.width, tall * node.height, box.left - left + before * box.width, box.top - top + up * box.height, wide * box.width, tall * box.height)
      }
      continue
    }
    const at = node.getScreenCTM()
    if (!at || node.closest('clipPath, #marker')) continue
    ctx.setTransform(at.a * scale, at.b * scale, at.c * scale, at.d * scale, (at.e - left) * scale, (at.f - top) * scale)
    const [fill, stroke] = [node.getAttribute('fill'), node.getAttribute('stroke')]
    ctx.globalAlpha = Number(node.getAttribute('opacity') ?? 1)
    if (node instanceof SVGTextElement) {
      const place = [node.textContent ?? '', Number(node.getAttribute('x')), Number(node.getAttribute('y'))] as const
      ctx.font = `${node.getAttribute('font-size')}px ${font}`
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Number(node.getAttribute('stroke-width')); ctx.lineJoin = 'round'; ctx.strokeText(...place) }
      if (fill && fill !== 'none') { ctx.fillStyle = fill; ctx.fillText(...place) }
    } else {
      const path = new Path2D(node.getAttribute('d') ?? '')
      if (fill && fill !== 'none') { ctx.fillStyle = fill; ctx.fill(path) }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Number(node.getAttribute('stroke-width')); ctx.lineCap = ctx.lineJoin = 'round'; ctx.stroke(path) }
    }
    ctx.globalAlpha = 1
  }
  return new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.88))
}
