/** The name with the world in it, from the same lines as at the top of the page. */
export function drawLogo(ctx: CanvasRenderingContext2D, logo: Element, x: number, y: number, size: number) {
  const shape = (name: string) => new Path2D(logo.querySelector(`.${name}`)!.getAttribute('d')!)
  const sea = new Path2D()
  sea.arc(50, 50, 40, 0, 2 * Math.PI)
  ctx.save()
  ctx.font = `800 ${size}px "Commissioner Variable", sans-serif`
  ctx.fillStyle = '#22282a'
  const [before, after] = ['Wrong W', 'rld']
  const world = x + ctx.measureText(before).width + 0.09 * size
  ctx.fillText(before, x, y)
  ctx.fillText(after, world + 0.86 * size, y)
  ctx.translate(world, y - 0.64 * size)
  ctx.scale((0.74 * size) / 100, (0.74 * size) / 100)
  ctx.lineCap = 'round'
  ctx.fillStyle = '#2f7de1'
  ctx.fill(sea)
  ctx.fillStyle = '#23a05a'
  ctx.fill(shape('land'))
  ctx.lineWidth = 7
  ctx.strokeStyle = '#22282a'
  ctx.stroke(sea)
  ctx.lineWidth = 8
  ctx.strokeStyle = '#d92f2b'
  ctx.stroke(shape('ring'))
  ctx.restore()
}
