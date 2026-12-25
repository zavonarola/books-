// 3D-сцена на react-three-fiber: полка и выбранная книга
import { S, spring, clamp, mixn, smooth, onChange, QUARTER, SPINE } from './state.js'
import { LITE, bookUrl, loadModel, loadTexture, flatNormal, dull, paper, solid, shelfGeometry } from './load.js'
import { makeRig } from './rig.js'
import { LiveGlass } from './glass.js'

const T = window.THREE, h = React.createElement, { Canvas, useFrame, useThree } = window.Fiber
const FOV = 22, KEEP = LITE ? 5 : 4

// ——— Модели и текстуры ———
const models = new Map()
let wakeUntil = 0
export const wake = (ms = 250) => { wakeUntil = Math.max(wakeUntil, performance.now() + ms) }

// Картинки отдаём видеокарте по одной и только когда ничего не движется: иначе листание спотыкается
const uploads = []
let drained = 0
const texture = (...a) => loadTexture(...a).then(t => new Promise(ok => uploads.push(() => { S.gl?.initTexture(t); ok(t) })))
function drain(moving, now) {
  if (!uploads.length || (S.ready && moving && now - drained < 900)) return
  drained = now
  // хотя бы одну, а дальше пока не потратили 4 мс
  do uploads.shift()(); while (uploads.length && performance.now() - now < (S.ready ? 4 : 40))
}

// На телефоне у книги два набора картинок: лёгкий (…-m.webp) для полки и подробный, который едет,
// только когда книгу берут в руки. На компьютере сразу подробный
const LIGHT = ['cover', 'spine', 'spine-n', 'cover-n', 'edge', 'edge-n', 'leather']
export function model(book, onBytes) {
  let m = models.get(book.id); if (m) return m
  m = { book, maps: {}, fine: {}, data: null, subs: new Set() }
  models.set(book.id, m)
  const show = () => { m.subs.forEach(f => f()); wake(400) }
  const get = (n, into, file = n) => texture(bookUrl(book.id, file + '.webp'), !/-(n|mr)$/.test(n), into === m.maps ? onBytes : undefined).then(t => { if (m.gone || (into !== m.maps && into !== m.fine)) return t.dispose(); into[n]?.dispose(); into[n] = t; show() })
  const mesh = loadModel(book.id, onBytes).then(d => { if (!m.gone) { m.data = d; show() } })
  m.first = Promise.all([mesh, ...LIGHT.concat(book.gilt ? ['cover-mr', 'spine-mr'] : []).map(n => get(n, m.maps, LITE ? n + '-m' : n))])
  m.first.then(() => setTimeout(() => uploads.push(() => S.scene && S.gl.compile(S.scene, S.camera)), 80)).catch(() => {})      // шейдеры новой книги собираем в покое
  const need = into => [...new Set(m.data.parts.flatMap(p => [p.map, p.normal, p.mr]))].filter(n => n && !into[n])
  let pages, rest
  // страницы сначала приезжают маленькими, чтобы книга не открывалась пустой
  m.pages = () => pages ||= m.first.then(() => LITE && Promise.all(need(m.maps).filter(n => !/-n$/.test(n)).map(n => get(n, m.maps, n + '-m')))).catch(() => {})
  m.rest = () => rest ||= m.pages().then(() => {
    const into = LITE ? m.fine : m.maps, names = need(into)
    names.sort((a, b) => /^(cover|title|plate|fly|leaf)/.test(b) - /^(cover|title|plate|fly|leaf)/.test(a))
    return Promise.all(names.map(n => get(n, into)))
  }).catch(() => {})
  // книгу поставили обратно: подробные картинки больше не нужны
  m.lean = () => { if (!LITE || !rest) return; rest = null; Object.values(m.fine).forEach(t => t.dispose()); m.fine = {}; m.subs.forEach(f => f()) }
  return m
}
// Текстуры держим только у ближних книг, иначе 20 томов займут всю видеопамять
function trim() {
  for (const m of models.values()) if (m.book !== S.books[S.index]) m.lean()
  if (models.size <= KEEP) return
  const far = [...models.values()].sort((p, q) => Math.abs(S.books.indexOf(q.book) - S.index) - Math.abs(S.books.indexOf(p.book) - S.index))
  for (const m of far.slice(0, models.size - KEEP)) {
    if (Math.abs(S.books.indexOf(m.book) - S.index) <= 1) continue
    m.gone = true; Object.values(m.maps).concat(Object.values(m.fine)).forEach(t => t.dispose()); m.data?.parts.forEach(p => p.geometry.dispose()); m.data = null
    models.delete(m.book.id); m.subs.forEach(f => f())
  }
}

const small = new Map(), coming = []
// Корешки соседей нужны сразу, когда полка выходит на экран
export const spines = () => { S.books.forEach((b, i) => Math.abs(i - S.index) < 8 && smallMap(b, 'spine-s', true)); return Promise.all(coming) }
function smallMap(book, name, want) {
  const k = book.id + name
  if (!small.has(k) && want) { small.set(k, null); coming.push(texture(bookUrl(book.id, name + '.webp'), true).then(t => { small.set(k, t); bumpAll(); wake() }).catch(() => {})) }
  return small.get(k) || null
}
let bumpAll = () => {}

// ——— Книга ———
const refs = []
const hold = (i, k) => r => { (refs[i] ||= {})[k] = r }

const inside = p => p.morph || p.moving > 1 || /^(title|plate|lining|fly|leaf)/.test(p.map)      // у закрытой книги этого не видно, значит, и рисовать не надо
const gilded = p => p.map === 'edge' && p.normal && p.metal > .1      // золочёный обрез
function Real({ m, i }) {
  const blank = React.useMemo(() => solid(m.book.leather), [m]), has = n => m.fine[n] || m.maps[n]
  const piece = (p, k) => h('mesh', { key: k, name: p.map || '', args: [p.geometry], castShadow: true, receiveShadow: true, ref: inside(p) ? hold(i, (p.morph ? 'bend-' + (p.track || 'cover') : 'page-') + k) : undefined },
    h('meshStandardMaterial', {
      map: p.map ? has(p.map) || (/^(cover|spine)$/.test(p.map) && smallMap(m.book, p.map + '-s')) || (/^(title|plate|lining|fly|leaf)/.test(p.map) ? paper : blank) : null,      // пока едет подробная, показываем маленькую
      normalMap: p.normal ? has(p.normal) || flatNormal : null, normalScale: [p.normalScale * 1.25, -p.normalScale * 1.25],
      color: new T.Color(...p.color), roughness: gilded(p) ? .4 : p.rough, metalness: gilded(p) ? .62 : p.metal,
      ...(p.mr ? { metalnessMap: has(p.mr) || dull, roughnessMap: has(p.mr) || dull } : {}),
      vertexColors: !!p.col, side: p.both ? T.DoubleSide : T.FrontSide,
    }))
  return h(React.Fragment, null,
    m.data.parts.filter(p => !p.moving).map(piece),
    h('group', { ref: hold(i, 'hinge'), position: m.data.hinge }, m.data.parts.filter(p => p.moving == 1).map(piece)),
    m.data.leaf && [[2, 'leaf'], [3, 'next']].map(([n, name]) => h('group', { key: name, ref: hold(i, name) }, m.data.parts.filter(p => p.moving === n).map(piece))))
}

function Simple({ book, i }) {
  const g = React.useMemo(() => shelfGeometry(book.size), [book]), near = Math.abs(i - S.index) < 3
  const spine = smallMap(book, 'spine-s', true), cover = smallMap(book, 'cover-s', S.ready && near), blank = React.useMemo(() => solid(book.leather), [book])
  const side = (geometry, map, rough = .62, color = '#fff') => h('mesh', { args: [geometry], castShadow: true, receiveShadow: true }, h('meshStandardMaterial', { map, roughness: rough, color }))
  return h(React.Fragment, null, side(g.spine, spine || blank), side(g.front, cover || blank), side(g.back, cover || blank), side(g.rim, blank), side(g.block, null, .6, book.edge || '#c98f45'))
}

// Мягкое пятно под книгой там, где она касается полки
let spot
function blob() {
  if (spot) return spot
  const c = document.createElement('canvas'); c.width = 256; c.height = 96; const x = c.getContext('2d')
  x.filter = 'blur(11px)'; x.fillStyle = '#fff'; x.fillRect(30, 30, 196, 36)
  return spot = new T.CanvasTexture(c)
}

// Верхняя грань полки: прозрачное стекло, светлее у переднего ребра, с тонкой линией сзади.
// Тень берётся из того же размытого силуэта, что и на стене, поэтому на стыке она не ломается
function ShelfTop({ rig }) {
  const glassy = React.useMemo(() => refs.glassTop = new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { power: { value: 1 }, map: rig.wall.material.uniforms.map, light: rig.wall.material.uniforms.view, tone: rig.wall.material.uniforms.tone },
    vertexShader: 'uniform mat4 light; varying vec2 u; varying vec4 p; void main(){ u = uv; vec4 w = modelMatrix * vec4(position, 1.); p = light * w; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec2 u; varying vec4 p; uniform float power; uniform sampler2D map; uniform vec3 tone;
      void main() {
        float f = 1. - u.y, w = fwidth(u.y), rear = smoothstep(1. - w * 2.2, 1. - w, u.y), ends = smoothstep(0., .09, min(u.x, 1. - u.x));
        float shine = (.05 + .16 * f * f + .34 * rear) * ends, shade = .5 * texture2D(map, p.xy / p.w * .5 + .5).r * ends;
        float a = shine + shade * (1. - shine);
        gl_FragColor = vec4((vec3(1., .97, .93) * shine + tone * shade * (1. - shine)) / max(a, .001), a * power);
      }`,
  }), [rig])
  return h('group', { ref: r => { refs.top = r } }, h('mesh', { 'rotation-x': -Math.PI / 2, renderOrder: 1, layers: 1 }, h('planeGeometry'), h('primitive', { object: glassy, attach: 'material' })))
}

function Book({ book, i }) {
  const [, bump] = React.useReducer(x => x + 1, 0)
  const near = Math.abs(i - S.index) <= (S.ready ? 1 : 0)
  if (S.ready && S.books.length > 1) for (const n of ['spine-s', ...(Math.abs(i - S.index) < 3 ? ['cover-s'] : [])]) smallMap(book, n, true)      // маленькие снимки держим у всех: они нужны, когда книга вернётся на полку
  const m = near ? model(book) : models.get(book.id)
  React.useEffect(() => { if (!m) return; m.subs.add(bump); return () => m.subs.delete(bump) }, [m])
  // титул, форзац и оборот только у выбранной книги; на телефоне подробные едут, когда её взяли в руки
  React.useEffect(() => {
    if (!m || i !== S.index) return
    if (!LITE || S.mode === 'look') return void m.rest()
    const t = setTimeout(() => m.pages(), 900); return () => clearTimeout(t)
  })
  return h('group', { ref: hold(i, 'outer') }, h('group', { ref: hold(i, 'turn') },
    h('mesh', { ref: hold(i, 'touch'), 'rotation-x': -Math.PI / 2, scale: [book.size[0] / 1000 + .05, book.size[2] / 1000 + .05, 1], renderOrder: 2, layers: 1 }, h('planeGeometry'), h('meshBasicMaterial', { map: blob(), color: '#0b0b0d', transparent: true, depthWrite: false })),
    h('group', { ref: hold(i, 'shift') }, m?.data ? h(Real, { m, i }) : h(Simple, { book, i }))))
}

// ——— Расстановка. 100 пикселей экрана = 1 единица сцены ———
export const spots = []      // где книга сейчас на экране: нужно для нажатий
const mix3 = (a, b, t) => ({ x: mixn(a.x, b.x, t), y: mixn(a.y, b.y, t), z: mixn(a.z, b.z, t), s: mixn(a.s, b.s, t), yaw: mixn(a.yaw, b.yaw, t), pitch: mixn(a.pitch, b.pitch, t), roll: mixn(a.roll, b.roll, t) })

const along = (list, k, c) => { const i = Math.min(list.length - 2, Math.floor(k)), f = k - i, p = list[i], q = list[i + 1]; return c === undefined ? mixn(p, q, f) : mixn(p[c], q[c], f) }
const bend = (r, track, w) => { for (const k in r) if (r[k] && k.startsWith('bend-' + track)) { const to = r[k].morphTargetInfluences; if (to) { to[0] = w[0]; to[1] = w[1] } } }
function arrange(D) {
  const { books, W, H, pos, narrow } = S, n = books.length, f = clamp(Math.floor(pos), 0, n - 1)
  const tall = Math.max(...books.map(b => b.size[1])), across = (b, yaw) => b.size[0] * Math.abs(Math.cos(yaw)) + b.size[2] * Math.abs(Math.sin(yaw)), quarter = b => across(b, QUARTER)
  const px = Math.min((S.barTop - 4 - S.stageTop) / tall, W * (narrow ? .66 : .5) / Math.max(...books.map(quarter)))
  const air = narrow ? 20 : 30, centres = []
  // near — самый близкий к нам угол повёрнутой книги, перед ним проходит переднее ребро полки
  const u = px / 100, wide = Math.max(...books.map(b => b.size[0])) * u, near = wide / 2 * Math.sin(QUARTER) + .12, lip = near + .1
  const floor = (H / 2 - S.barTop) / 100 * (D - lip) / D
  let edge = 0
  const turned = books.map((b, i) => { const e = smooth(1 - Math.abs(i - pos)), w = mixn(b.size[2] * px + 2, quarter(b) * px + air * 2, e); centres.push(edge + w / 2); edge += w; return e })
  const mid = mixn(centres[f], centres[Math.min(f + 1, n - 1)], pos - f)

  books.forEach((b, i) => {
    const r = refs[i]; if (!r?.outer) return
    const [bw, bh, bt] = b.size, e = turned[i], active = i === S.index
    const x = centres[i] - mid, back = near - bw * u / 2 - wide * .2, yaw = active ? S.yaw : b.yaw ?? QUARTER
    const deeper = Math.max(0, Math.abs(Math.sin(yaw)) - Math.sin(QUARTER)) * bw * u / 2      // книга, повёрнутая боком, встаёт чуть глубже, чтобы не выйти за край полки
    const shelf = { x: x / 100, z: mixn(back, -deeper, e), s: px * 10, yaw: mixn(SPINE, yaw, e), pitch: 0, roll: 0, y: floor + bh * u / 2 }
    const late = Math.min(.6, Math.abs(i - pos) * .07), rise = clamp((S.rise - late) / (1 - late), 0, 1)      // дальние книги выходят чуть позже
    shelf.y -= (1 - rise) * (bh * px + H - S.barTop + 60) / 100
    if (rise < 1) shelf.yaw += (1 - rise) * 1.1
    let p = shelf

    const open = active ? S.open : 0, data = models.get(b.id)?.data, angle = (data?.angle || 168) * Math.PI / 180, a = open * angle
    const half = clamp(-Math.cos(a), 0, 1) / -Math.cos(angle), focus = active ? S.focus : 0
    if (active && S.look > 0) {
      const top = S.short ? 12 : narrow ? 78 : 40, bottom = S.barTop - (S.short ? 8 : narrow ? 20 + 44 * open : 26), A = bottom - top, B = W - (narrow ? 28 : 150)
      const shut = Math.min(A / bh, B / bw) * .95, wide = Math.min(A / bh, B / (bw * 1.95)) * .96, page = Math.min(A / (bh - 6), B / (bw - 9)) * .99
      const s = mixn(mixn(shut, wide, half), page, focus) * (1 - .07 * Math.sin(open * Math.PI))
      p = mix3(p, { x: 0, y: (H / 2 - (top + bottom) / 2) / 100, z: 0, s: s * 10, yaw: S.yaw, pitch: S.pitch, roll: S.roll }, S.look)
    }
    if (!active && S.look > 0) p = { ...p, x: p.x + Math.sign(i - S.index) * S.look * W * .0066 }
    if (S.list > 0) {
      const s = Math.min(H * .6 / bh, W * .28 / bw) * 10
      p = mix3(p, narrow ? { ...p, y: p.y - H * .012 } : { x: W * .0026, y: (H / 2 - (H * .47 + (i - pos) * H * 1.35)) / 100, z: 0, s, yaw: .5 + (i - pos) * .5, pitch: 0, roll: 0 }, S.list)
    }

    r.outer.position.set(p.x, p.y, p.z); r.outer.scale.setScalar(p.s)
    r.turn.rotation.set(p.pitch, p.yaw, p.roll, 'ZXY')
    r.shift.position.set(.08 * half * (1 - focus), 0, -.01 * half)
    if (r.hinge) r.hinge.rotation.y = -a
    bend(r, 'cover', [.5 - .5 * Math.cos(a), Math.sin(a)])
    // листы перед титулом: S.leaf 0…1 переворачивает первый, 1…2 второй. Лист не обгоняет крышку
    if (r.leaf && data?.leaf) for (const [n, name, tracks] of [[0, 'leaf', ['leaf', 'guard']], [1, 'next', ['next']]]) {
      const L = data.leaf, last = L.turn.length - 1, most = Math.abs(L.turn[last]) * a / angle, on = clamp((active ? S.leaf : 0) - n, 0, 1)
      let k = on * last; while (k > 0 && Math.abs(along(L.turn, k)) > most + 1e-4) k = Math.max(0, k - .25)
      const at = [0, 1, 2].map(c => along(L.at, k, c)); if (n) at[2] += mixn(-.00011, .00022, on)      // второй лежит под первым, а перевёрнутый — поверх него
      r[name].position.fromArray(at); r[name].rotation.y = along(L.turn, k)
      for (const t of tracks) bend(r, t, [0, 1].map(c => along(L[t === 'guard' ? 'guard' : 'leaf'], k, c)))
    }
    for (const k in r) if (r[k] && /^(bend|page)-/.test(k)) r[k].visible = open > .002 || !S.ready
    r.outer.visible = !S.ready || Math.abs(p.x * 100) < W / 2 + bw * p.s / 9 && Math.abs(p.y * 100) < H / 2 + bh * p.s / 18
    const w = mixn(bt, across(b, yaw), e) * px
    spots[i] = { x0: W / 2 + x - w / 2 - 1, x1: W / 2 + x + w / 2 + 1, y0: S.barTop - 6 - bh * px, y1: S.barTop, size: Math.max(bw, bh) / 1000 * p.s }
    if (r.touch) { r.touch.position.y = -bh / 2000 + .0004; r.touch.material.opacity = .85 * (1 - S.look) * (1 - S.list) * smooth(S.rise * 1.6 - .6) }
  })
  if (refs.top) {
    const deep = wide * 1.12, half = (S.bar.w / 2 - S.bar.h / 2) / 100 * (D - lip) / D, show = (1 - smooth(S.look * 1.6)) * (1 - smooth(S.list * 1.6)) * smooth(S.rise * 3)
    refs.top.position.set(0, floor, lip - deep / 2); refs.top.scale.set(half * 2, 1, deep); refs.top.visible = show > .01
    refs.glassTop.uniforms.power.value = show
    if (S.rig) S.rig.wall.position.z = lip - deep - .25
  }
}

// ——— Кадр ———
let signature = 0
export const paintHooks = []
export const glass = { bar: null }
const sheet = () => { const c = document.createElement('canvas'); return c.getContext('2d', { alpha: false }) }
const barSheet = sheet()

function view(camera) {
  const z = S.zoom
  camera.setViewOffset(S.W, S.H, S.cx * S.W - S.W / (2 * z), S.cy * S.H - S.H / (2 * z), S.W / z, S.H / z)
}
// Вблизи книга поворачивается вокруг того места, которое сейчас посередине экрана: оно не убегает из кадра
const spot3 = new T.Vector3()
function onScreen(p, D) {
  const t = refs[S.index]?.turn; if (!t) return null
  t.updateWorldMatrix(true, false); spot3.copy(p).applyMatrix4(t.matrixWorld)
  const k = D / (D - spot3.z) * 100
  return [.5 + spot3.x * k / S.W, .5 - spot3.y * k / S.H]
}
// Где на экране сейчас точка страницы: name — картинка страницы, u и v — доли её ширины и высоты
export function locate(name, u, v) {
  const r = refs[S.index]; if (!r?.outer) return null
  r.outer.updateWorldMatrix(true, true); let at = null
  r.outer.traverse(o => {
    if (at || !o.isMesh || o.name !== name) return
    const uv = o.geometry.attributes.uv, ix = o.geometry.index.array, w = new T.Vector3(), p = new T.Vector3(), sum = new T.Vector3(), q = new T.Vector3(u, v, 0), t3 = i => new T.Vector3(uv.getX(i), uv.getY(i), 0)
    for (let i = 0; i < ix.length && !at; i += 3) {
      const A = t3(ix[i]), B = t3(ix[i + 1]), C = t3(ix[i + 2])
      if (!T.Triangle.getBarycoord(q, A, B, C, w) || w.x < -1e-4 || w.y < -1e-4 || w.z < -1e-4) continue
      sum.set(0, 0, 0); [w.x, w.y, w.z].forEach((k, n) => sum.addScaledVector(o.getVertexPosition(ix[i + n], p), k)); sum.applyMatrix4(o.matrixWorld)
      const k = far() / (far() - sum.z) * 100; at = [.5 + sum.x * k / S.W, .5 - sum.y * k / S.H]
    }
  })
  return at
}
export const settled = () => Math.abs(S.look - 1) < .02 && ['yaw', 'pitch', 'open', 'leaf', 'focus', 'pos'].every(k => Math.abs(S[k] - (k === 'pos' ? S.posTo : S.to[k])) < .01)
const far = () => S.H / 200 / Math.tan(FOV * Math.PI / 360)
export function grab() {
  S.anchor = null; const r = refs[S.index]
  if (S.mode !== 'look' || S.zoomTo <= 1.04 || !r?.turn || !S.camera) return
  ndc.set(0, 0); ray.setFromCamera(ndc, S.camera)
  const hit = ray.intersectObject(r.outer, true)[0]; if (!hit) return
  const p = r.turn.worldToLocal(hit.point.clone()), at = onScreen(p, far())
  S.anchor = { p, dx: S.cx - at[0], dy: S.cy - at[1] }
}
function follow(D) {
  if (!S.anchor) return
  const at = onScreen(S.anchor.p, D), m = .2 / S.zoomTo; if (!at) return
  S.cx = S.cxTo = clamp(at[0] + S.anchor.dx, m, 1 - m); S.cy = S.cyTo = clamp(at[1] + S.anchor.dy, m, 1 - m)
}
// Кусок экрана: сначала живой фон, поверх него книги. Ниже края экрана картинки нет,
// поэтому там продолжаем последнюю строку: стеклу у нижней кромки есть что преломлять
function layer(ctx, im, x, y, bw, bh) {
  const { width: w, height: h } = ctx.canvas, k = im.width / S.W, q = im.height / S.H, over = y + bh - S.H
  const sx = Math.max(0, x * k), sw = Math.min(im.width - sx, bw * k)
  if (over > 0) ctx.drawImage(im, sx, im.height - 2, sw, 1, 0, h * (1 - over / bh) - 1, w, h * over / bh + 1)
  ctx.drawImage(im, sx, y * q, sw, bh * q, 0, 0, w, h)
}
function under(ctx, w, h, x, y, bw, bh, draw) {
  const c = ctx.canvas, back = document.querySelector('#bg canvas')
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
  ctx.fillStyle = S.deep || '#111'; ctx.fillRect(0, 0, w, h)
  if (back) layer(ctx, back, x, y, bw, bh)
  draw(ctx)
}

// Следим за темпом: если кадры тяжёлые, снижаем чёткость, а не плавность
const pace = { n: 0, sum: 0, level: 0 }
function govern(dt, setDpr) {
  if (S.fixed || S.calm || dt > .3) return
  pace.sum += dt; if (++pace.n < 40) return
  const mean = pace.sum / pace.n; pace.n = pace.sum = 0
  if (mean > (LITE ? .023 : .03) && pace.level < 3) { setDpr(startDpr() * [1, .78, .6, .45][++pace.level]); wake(400) }
}
const startDpr = () => Math.min(window.devicePixelRatio || 1, S.maxDpr || 2, Math.max(1, Math.sqrt(4.6e6 / (innerWidth * innerHeight))))

function frame({ gl, scene, camera, rig, setDpr }, dt) {
  const real = dt
  dt = Math.min(dt, .05)
  const D = S.H / 200 / Math.tan(FOV * Math.PI / 360), to = S.to
  let live = 0
  live += spring(S, 'pos', S.posTo, S.held ? 24 : S.jump ? 5 : 8.5, dt)
  live += spring(S, 'look', S.mode === 'look' ? 1 : 0, 6, dt)
  live += spring(S, 'list', S.mode === 'list' ? 1 : 0, 6, dt)
  live += spring(S, 'rise', S.ready ? 1 : 0, 3.4, dt)
  live += spring(S, 'yaw', to.yaw, S.held ? 30 : 6, dt) + spring(S, 'pitch', to.pitch, S.held ? 30 : 6, dt) + spring(S, 'roll', to.roll, 6, dt)
  live += spring(S, 'open', to.open, 3.7, dt) + spring(S, 'leaf', S.open > .85 ? to.leaf : 0, to.leaf ? 3.4 : 7, dt) + spring(S, 'focus', to.focus, 4.6, dt)
  live += spring(S, 'zoom', S.zoomTo, 11, dt) + spring(S, 'cx', S.cxTo, 11, dt) + spring(S, 'cy', S.cyTo, 11, dt)
  live += spring(S, 'mx', S.mxTo, 5, dt) + spring(S, 'my', S.myTo, 5, dt)
  if (S.jump && Math.abs(S.pos - S.posTo) < .02) S.jump = false

  camera.position.set(0, 0, D); camera.near = 1; camera.far = D + 14; camera.fov = FOV
  arrange(D); follow(D)
  view(camera)
  paintHooks.forEach(f => f())

  const moving = S.held || Math.abs(S.pos - S.posTo) > .01 || Math.abs(S.zoom - S.zoomTo) > .01 || Math.abs(S.look - (S.mode === 'look')) > .02 || Math.abs(S.list - (S.mode === 'list')) > .02 || ['yaw', 'pitch', 'open', 'leaf', 'focus'].some(k => Math.abs(S[k] - to[k]) > .015)
  const now = performance.now(), sum = S.W + S.H * 3 + S.barTop * 7, busy = live || now < wakeUntil || sum !== signature
  signature = sum
  drain(moving, now)
  const stage = gl.domElement
  if (busy) {
    govern(real, setDpr)
    const big = spots[S.index]?.size || 5, reach = mixn(S.books.length > 1 ? Math.max(big, S.W / 200) : big * .8, big * (.72 + .22 * S.open), smooth(S.look))
    rig.light(S.mx, S.my, reach, S.W, S.H, smooth(S.look), S.narrow ? 0 : smooth(S.list) * S.W * .0026)
    rig.shadow(.58)
    gl.setClearColor(0, 0); gl.render(scene, camera)
  }
  // фону хватает 30 кадров в секунду, на быстрых экранах это заметно экономит батарею
  // телефону хватает 15, а пока книга движется, фон ждёт
  const fresh = S.tick && (LITE ? (S.toned || !moving) && !S.calm && now - S.ticked > 64 || S.calm && busy && now - S.ticked > 200 : live || (S.calm ? busy : now - S.ticked > 31))
  if (fresh) { S.ticked = now; S.toned = false; S.tick() }
  if (glass.bar && S.bar && (busy || fresh || !S.tick)) {
    const r = S.bar, mx = Math.min(40, r.x), m = 40, w = r.w + mx * 2, q = r.h + m * 2
    under(barSheet, Math.round(w * .6), Math.round(q * .6), r.x - mx, r.y - m, w, q, x => layer(x, stage, r.x - mx, r.y - m, w, q))
    glass.bar.paint(barSheet.canvas, w, q, mx + r.w / 2, m + r.h / 2)
  }
}

function Stage() {
  const { gl, scene, camera, setDpr } = useThree(), [, bump] = React.useReducer(x => x + 1, 0)
  const rig = React.useMemo(() => makeRig(gl, scene, LITE ? 1024 : 2048), [gl, scene])
  React.useEffect(() => { bumpAll = bump; S.rig = rig; camera.layers.enable(1); const off = onChange(() => { bump(); setTimeout(trim, 900) }); S.camera = camera; S.gl = gl; S.scene = scene; gl.domElement.addEventListener('webglcontextrestored', () => S.relight?.()); S.started?.(); return off }, [])
  useFrame((_, dt) => frame({ gl, scene, camera, rig, setDpr }, dt), 1)
  return h(React.Fragment, null, h(ShelfTop, { rig }), S.books.map((book, i) => h(Book, { key: book.id, book, i, v: S.index })))
}

export function mountStage(el) {
  window.createRoot(el).render(h(Canvas, {
    dpr: startDpr(), shadows: { type: T.PCFSoftShadowMap }, camera: { fov: FOV }, frameloop: S.manual ? 'never' : 'always',
    gl: { alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance', toneMapping: T.NeutralToneMapping },
    onCreated: ({ gl }) => { gl.toneMapping = T.NeutralToneMapping; gl.toneMappingExposure = 1 },
  }, h(Stage)))
}

// ——— Живой фон: ShaderGradient. Цвета берутся у текущей книги и плавно перетекают при листании ———
function Dye() {
  const { gl, scene, setFrameloop, invalidate } = useThree()
  React.useEffect(() => { if (S.manual) return; setFrameloop('demand'); S.ticked = 0; S.tick = () => invalidate() }, [])
  useFrame(() => {
    const mesh = scene.getObjectByName('shadergradient-mesh'), u = mesh && gl.properties.get(mesh.material).uniforms, c = S.tone
    if (!u?.uC1r || !c) return
    for (const [k, v] of [[1, c.a], [2, c.b], [3, c.c]]) ['r', 'g', 'b'].forEach((q, n) => { u[`uC${k}${q}`].value = v[n] })
  })
  return null
}
export function mountBack(el, colors) {
  window.createRoot(el).render(h(window.ShaderGradientCanvas, { style: { position: 'absolute', inset: 0 }, pixelDensity: S.backDensity || (LITE ? .5 : .7), fov: 45, pointerEvents: 'none', lazyLoad: false, preserveDrawingBuffer: true },
    h(window.ShaderGradient, {
      control: 'props', shader: 'defaults', type: 'waterPlane', animate: S.calm ? 'off' : 'on', grain: 'off', lightType: '3d', brightness: 1.05, reflection: .1, enableTransition: false,
      color1: colors.a, color2: colors.b, color3: colors.c, uDensity: 1.1, uStrength: 1.7, uSpeed: .1, uFrequency: 5.5, uAmplitude: 1, uTime: 0,
      cAzimuthAngle: 180, cPolarAngle: 80, cDistance: 3.2, cameraZoom: 1, positionX: 0, positionY: 0, positionZ: 0, rotationX: 20, rotationY: 0, rotationZ: -120,
    }), h(Dye)))
}

// Что под курсором: книга на полке или часть раскрытой книги
const ray = new T.Raycaster(), ndc = new T.Vector2()
export function pick(x, y) {
  if (S.look > .5) {
    const r = refs[S.index]; if (!r?.outer || !S.camera) return null
    ndc.set(x / S.W * 2 - 1, 1 - y / S.H * 2); ray.setFromCamera(ndc, S.camera)
    const hit = ray.intersectObject(r.outer, true)[0]
    return hit ? { book: S.index, page: hit.point.x > r.outer.position.x } : null
  }
  const order = spots.map((s, i) => i).sort((a, b) => (b === S.index) - (a === S.index))
  const i = order.find(i => { const s = spots[i]; return s && x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1 + 14 })
  return i == null ? null : { book: i }
}
