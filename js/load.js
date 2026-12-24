// Загрузка книг: список, сетки, текстуры
const T = window.THREE

export const bookUrl = (id, file) => `books/${id}/${file}`
const glue = s => s.replace(/(?<!\p{L})(\p{Lu}\.) (?=\p{Lu})/gu, '$1\u00a0').replace(/(\d-)(?=\p{L})/gu, '$1\u2060')      // инициалы не отрываем от фамилии
export const loadList = () => fetch('books.json').then(r => { if (!r.ok) throw Error('books.json'); return r.json() }).then(list => list.map(b => ({ ...b, title: glue(b.title), author: glue(b.author), publisher: glue(b.publisher || ''), edition: glue(b.edition || ''), surname: b.surname || b.author.split(' ').at(-1) })).sort((p, q) => q.size[1] - p.size[1]))      // на полке стоят по росту, от большей к меньшей

async function bytes(url, onBytes) {
  const r = await fetch(url)
  if (!r.ok) throw Error(url)
  if (!onBytes || !r.body) { const b = await r.blob(); onBytes?.(b.size); return b }
  const reader = r.body.getReader(), chunks = []
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); onBytes(value.length) }
  return new Blob(chunks)
}

async function picture(blob) {
  try { return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) }
  catch { const im = new Image(); im.src = URL.createObjectURL(blob); await im.decode(); return im }
}
// Телефону хватает текстур пониже, титул оставляем в полном размере: его приближают
const LIMIT = matchMedia('(pointer: coarse)').matches ? 1400 : 0
function shrink(im, url) {
  if (!LIMIT || im.height <= LIMIT || /title/.test(url)) return im
  const c = document.createElement('canvas'); c.height = LIMIT; c.width = Math.round(im.width * LIMIT / im.height)
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); im.close?.()
  return c
}

export async function loadTexture(url, color, onBytes) {
  const t = new T.Texture(shrink(await picture(await bytes(url, onBytes)), url))
  t.flipY = false; t.anisotropy = 8; t.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace; t.needsUpdate = true
  return t
}

const pixel = (r, g, b, color) => { const t = new T.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace; t.needsUpdate = true; return t }
export const flatNormal = pixel(128, 128, 255)
export const dull = pixel(255, 170, 0)      // ткань без золота, пока карта блеска едет
export const paper = pixel(240, 230, 210, true)      // чистый лист, пока едет страница
export const solid = hex => { const c = new T.Color(hex); c.convertLinearToSRGB(); return pixel(c.r * 255, c.g * 255, c.b * 255, true) }

const unpack = (s, Type) => { const raw = atob(s), u = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i); return new Type(u.buffer) }

// Сетка хранится целыми числами, здесь она возвращается к метрам
export async function loadModel(id, onBytes) {
  const m = JSON.parse(await (await bytes(bookUrl(id, 'model.json'), onBytes)).text())
  m.parts.forEach(p => {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(Float32Array.from(unpack(p.pos, Uint16Array), (v, i) => p.origin[i % 3] + v / 65535 * p.scale[i % 3]), 3))
    g.setAttribute('normal', new T.BufferAttribute(unpack(p.nor, Int8Array), 3, true))
    g.setAttribute('uv', new T.BufferAttribute(Float32Array.from(unpack(p.uv, Uint16Array), (v, i) => p.uvOrigin[i % 2] + v / 65535 * p.uvScale[i % 2]), 2))
    if (p.col) g.setAttribute('color', new T.BufferAttribute(unpack(p.col, Uint8Array), 3, true))
    g.setIndex(new T.BufferAttribute(unpack(p.ix, Uint16Array), 1))
    if (p.morph) { g.morphAttributes.position = p.morph.map(t => new T.BufferAttribute(unpack(t, Float32Array), 3)); g.morphTargetsRelative = true }
    p.geometry = g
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
