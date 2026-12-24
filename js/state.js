// Общее состояние сайта: какая книга выбрана, как она повёрнута, насколько раскрыта
export const QUARTER = .56, SPINE = Math.PI / 2      // углы на полке: выбранная книга стоит вполоборота, остальные корешком
export const S = {
  books: [], index: 0, mode: 'shelf', view: '', ready: false,
  W: 1, H: 1, narrow: false,
  pos: 0, posTo: 0,                 // положение полки, дробное во время листания
  a: 0, b: 0, mix: 0,               // между какими книгами идёт переход цвета и названия
  look: 0, list: 0, rise: 0,        // 0…1: просмотр книги, список, выход книги при загрузке
  yaw: QUARTER, pitch: 0, roll: 0, open: 0, leaf: 0, focus: 0,      // leaf: сколько листов перед титулом перевёрнуто; угол у книги один и на полке, и вблизи
  to: { yaw: QUARTER, pitch: 0, roll: 0, open: 0, leaf: 0, focus: 0 },
  zoom: 1, cx: .5, cy: .5, zoomTo: 1, cxTo: .5, cyTo: .5,   // какую часть кадра показывает камера
  mx: 0, my: 0, mxTo: 0, myTo: 0,   // свет идёт за курсором
  calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
}

const listeners = new Set()
export const onChange = f => { listeners.add(f); return () => listeners.delete(f) }
export const changed = () => listeners.forEach(f => f())

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const mixn = (a, b, t) => a + (b - a) * t
export const turn = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from))      // тот же угол to, ближайший к from
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }

// Пружина без раскачки: движение само разгоняется и мягко останавливается
const speed = new Map()
export function spring(o, key, target, w, dt) {
  if (S.calm) { o[key] = target; return 0 }
  let v = speed.get(o); if (!v) speed.set(o, v = {})
  const d = o[key] - target, vel = v[key] || 0, e = Math.exp(-w * dt), t = (vel + w * d) * dt
  o[key] = target + (d + t) * e
  v[key] = (vel - w * t) * e
  if (Math.abs(o[key] - target) < 1e-4 && Math.abs(v[key]) < 1e-3) { o[key] = target; v[key] = 0; return 0 }
  return 1
}
