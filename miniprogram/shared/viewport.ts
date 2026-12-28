// 纸张在地图窗口内使用左上角为原点，单位为逻辑像素。
export const PAPER_W = 1260,
  PAPER_H = 900
export interface Point {
  x: number
  y: number
}
export interface Camera extends Point {
  scale: number
}
export interface Size {
  width: number
  height: number
}
export const fit = (box: Size) => Math.min((box.width - 8) / PAPER_W, (box.height - 8) / PAPER_H)

export function clampCamera(box: Size, requested: Camera): Camera {
  const scale = Math.max(fit(box), Math.min(fit(box) * 6, requested.scale))
  const bound = (outer: number, inner: number, offset: number) =>
    inner <= outer ? (outer - inner) / 2 : Math.min(0, Math.max(outer - inner, offset))
  return {
    scale,
    x: bound(box.width, PAPER_W * scale, requested.x),
    y: bound(box.height, PAPER_H * scale, requested.y),
  }
}
export function zoomAt(box: Size, start: Camera, factor: number, from: Point, to: Point = from) {
  const scale = Math.max(fit(box), Math.min(fit(box) * 6, start.scale * factor))
  return clampCamera(box, {
    scale,
    x: to.x - ((from.x - start.x) * scale) / start.scale,
    y: to.y - ((from.y - start.y) * scale) / start.scale,
  })
}
export function focusGroup(box: Size, group: number) {
  const scale = Math.min(fit(box) * 6, box.width / 345, box.height / 206)
  const cx = 34 + 145 + group * (290 + (PAPER_W - 68 - 4 * 290) / 3)
  return clampCamera(box, { scale, x: box.width / 2 - cx * scale, y: box.height / 2 - 255 * scale })
}
