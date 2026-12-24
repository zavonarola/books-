// Загрузка книг: список, сетки, текстуры
import { image, mesh } from './decode.js'
const T = window.THREE

export const bookUrl = (id, file) => `books/${id}/${file}`
const glue = s => s.replace(/(?<!\p{L})(\p{Lu}\.) (?=\p{Lu})/gu, '$1\u00a0').replace(/(\d-)(?=\p{L})/gu, '$1\u2060')      // инициалы не отрываем от фамилии
export const loadList = () => fetch('books.json').then(r => { if (!r.ok) throw Error('books.json'); return r.json() }).then(list => list.map(b => ({ ...b, title: glue(b.title), author: glue(b.author), publisher: glue(b.publisher || ''), edition: glue(b.edition || ''), surname: b.surname || b.author.split(' ').at(-1) })).sort((p, q) => q.size[1] - p.size[1]))      // на полке стоят по росту, от большей к меньшей

// Телефон: картинки поменьше, стекло и фон попроще (подробности в stage.js)
export const LITE = matchMedia('(pointer: coarse)').matches

// Помощник в отдельном потоке. Если браузер его не дал, всё делаем здесь же
let helper = null, last = 0
const jobs = new Map()
try {
  helper = new Worker(new URL('./decode.js', import.meta.url), { type: 'module' })
  helper.onmessage = ({ data }) => { const j = jobs.get(data.id); if (!j) return; if (data.bytes) return j.onBytes?.(data.bytes); jobs.delete(data.id); data.error ? j.no(Error(data.error)) : j.ok(data.out) }
  helper.onerror = () => { helper = null; for (const j of jobs.values()) j.no(Error('поток')); jobs.clear() }
} catch { helper = null }
async function decode(what, url, max, onBytes) {
  if (helper) {
    let seen = 0
    try { return await new Promise((ok, no) => { jobs.set(++last, { ok, no, onBytes: n => { seen += n; onBytes?.(n) } }); helper.postMessage({ id: last, what, url: new URL(url, document.baseURI).href, max, count: !!onBytes }) }) }
    catch { onBytes?.(-seen) }
  }
  return what === 'mesh' ? mesh(url, onBytes) : image(url, max, onBytes)
}

// Телефону хватает 1400 точек по высоте, титулу даём больше: его приближают
export async function loadTexture(url, color, onBytes) {
  const t = new T.Texture(await decode('image', url, LITE ? (/title/.test(url) ? 1900 : 1400) : 0, onBytes))
  t.flipY = false; t.anisotropy = LITE ? 4 : 8; t.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace; t.needsUpdate = true
  return t
}

const pixel = (r, g, b, color) => { const t = new T.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace; t.needsUpdate = true; return t }
export const flatNormal = pixel(128, 128, 255)
export const dull = pixel(255, 170, 0)      // ткань без золота, пока карта блеска едет
export const paper = pixel(240, 230, 210, true)      // чистый лист, пока едет страница
export const solid = hex => { const c = new T.Color(hex); c.convertLinearToSRGB(); return pixel(c.r * 255, c.g * 255, c.b * 255, true) }

export async function loadModel(id, onBytes) {
  const m = await decode('mesh', bookUrl(id, 'model.json'), 0, onBytes)
  m.parts.forEach(p => {
    const g = p.geometry = new T.BufferGeometry(), set = (name, a, n, norm) => a && g.setAttribute(name, new T.BufferAttribute(a, n, norm))
    set('position', p.pos, 3); set('normal', p.nor, 3, true); set('uv', p.uv, 2); set('color', p.col, 3, true)
    g.setIndex(new T.BufferAttribute(p.ix, 1))
    if (p.morph) { g.morphAttributes.position = p.morph.map(t => new T.BufferAttribute(t, 3)); g.morphTargetsRelative = true }
  })
  return m
}

// Простая книга для полки: корешок дугой, две крышки и блок. Пока видны одни корешки, больше и не нужно
export function shelfGeometry([w, h, t]) {
  const m = .001, x0 = -(w * m) / 2 + .0072, H = h * m / 2, Z = t * m / 2, W = w * m - .0072, bow = Math.min(.0074, Z * .8)
  const quad = (a, b, c, d, n, uv) => ({ p: [...a, ...b, ...c, ...a, ...c, ...d], n: Array(6).fill(n).flat(), uv })
  const join = list => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(list.flatMap(q => q.p), 3)); g.setAttribute('normal', new T.Float32BufferAttribute(list.flatMap(q => q.n), 3)); g.setAttribute('uv', new T.Float32BufferAttribute(list.flatMap(q => q.uv), 2)); return g }
  const spine = [], N = 14, at = k => { const f = (k / N - .5) * Math.PI; return [x0 - bow * Math.cos(f), Z * Math.sin(f), -Math.cos(f), Math.sin(f) * .9] }
  for (let k = 0; k < N; k++) {
    const [xa, za, na, nb] = at(k), [xb, zb, nc, nd] = at(k + 1), u = k / N, v = (k + 1) / N, l1 = Math.hypot(na, nb), l2 = Math.hypot(nc, nd)
    spine.push({ p: [xa, H, za, xa, -H, za, xb, -H, zb, xa, H, za, xb, -H, zb, xb, H, zb], n: [na / l1, 0, nb / l1, na / l1, 0, nb / l1, nc / l2, 0, nd / l2, na / l1, 0, nb / l1, nc / l2, 0, nd / l2, nc / l2, 0, nd / l2], uv: [u, 0, u, 1, v, 1, u, 0, v, 1, v, 0] })
  }
  const X = x0 + W, uvF = [0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0], b = .0028
  const front = [quad([x0, H, Z], [x0, -H, Z], [X, -H, Z], [X, H, Z], [0, 0, 1], uvF)]
  const back = [quad([X, H, -Z], [X, -H, -Z], [x0, -H, -Z], [x0, H, -Z], [0, 0, -1], uvF)]
  const rim = []
  for (const [z1, z2] of [[Z - b, Z], [-Z, -Z + b]]) {
    rim.push(quad([X, H, z2], [X, -H, z2], [X, -H, z1], [X, H, z1], [1, 0, 0], uvF), quad([x0, H, z1], [x0, H, z2], [X, H, z2], [X, H, z1], [0, 1, 0], uvF), quad([x0, -H, z2], [x0, -H, z1], [X, -H, z1], [X, -H, z2], [0, -1, 0], uvF))
  }
  rim.push(quad([X, H, -Z + b], [X, -H, -Z + b], [x0, -H, -Z + b], [x0, H, -Z + b], [0, 0, 1], uvF), quad([x0, H, Z - b], [x0, -H, Z - b], [X, -H, Z - b], [X, H, Z - b], [0, 0, -1], uvF))
  const i = .0034, zz = Z - b, block = [
    quad([X - i, H - i, zz], [X - i, -H + i, zz], [X - i, -H + i, -zz], [X - i, H - i, -zz], [1, 0, 0], uvF),
    quad([x0 - bow * .6, H - i, -zz], [x0 - bow * .6, H - i, zz], [X - i, H - i, zz], [X - i, H - i, -zz], [0, 1, 0], uvF),
    quad([x0 - bow * .6, -H + i, zz], [x0 - bow * .6, -H + i, -zz], [X - i, -H + i, -zz], [X - i, -H + i, zz], [0, -1, 0], uvF)]
  return { spine: join(spine), front: join(front), back: join(back), rim: join(rim), block: join(block) }
}
