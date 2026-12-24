// Добавляет книгу в библиотеку: node add-book.mjs <файл .html или .glb> <папка сайта> <описание .json>
// Берёт из файла 3D-модель, упрощает сетку, сжимает текстуры и записывает книгу в books/<id>/ и в books.json
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { NodeIO } from '@gltf-transform/core'
import { MeshoptSimplifier } from 'meshoptimizer'

const [, , src, site, infoFile] = process.argv
const info = JSON.parse(fs.readFileSync(infoFile, 'utf8'))
const id = info.id, dir = path.join(site, 'books', id)
fs.mkdirSync(dir, { recursive: true })
await MeshoptSimplifier.ready

// 1. Модель: .glb как есть или base64 внутри страницы
let glb = fs.readFileSync(src)
if (glb.toString('latin1', 0, 4) !== 'glTF') {
  const s = glb.toString('utf8'), open = '<script id="data" type="application/octet-stream">'
  const a = s.indexOf(open) + open.length
  glb = Buffer.from(s.slice(a, s.indexOf('</script>', a)).trim(), 'base64')
}
const jsonLen = glb.readUInt32LE(12), g = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen)), meta = g.extras.book
const doc = await new NodeIO().readBinary(new Uint8Array(glb)), root = doc.getRoot()
const nodes = root.listNodes(), images = root.listTextures(), mats = root.listMaterials()

// 2. Роли текстур: имя изображения в файле книги -> имя на сайте
const roles = { recto: 'cover', 'recto-n': 'cover-n', verso: 'back', 'verso-n': 'back-n', spine: 'spine', 'spine-n': 'spine-n', binding: 'leather', bookplate: 'plate', title: 'title', gilt: 'edge', 'gilt-n': 'edge-n', vellum: 'lining', cloth: 'leather', paste: 'plate', pastedown: 'plate', marble: 'edge', 'marble-n': 'edge-n', 'recto-mr': 'cover-mr', 'spine-mr': 'spine-mr' }
const nameOf = t => t && (roles[g.images[images.indexOf(t)].name] || g.images[images.indexOf(t)].name)
const sizes = {}
for (const t of images) {
  const n = nameOf(t), buf = Buffer.from(t.getImage()), normal = n.endsWith('-n')
  const out = path.join(dir, n + '.webp')
  await sharp(buf).webp({ quality: normal ? 84 : n === 'title' ? 88 : 83, smartSubsample: true, effort: 6 }).toFile(out)
  const m = await sharp(buf).metadata()
  sizes[n] = [m.width, m.height, fs.statSync(out).size]
}
await sharp(Buffer.from(images.find(t => nameOf(t) === 'spine').getImage())).resize({ height: 1180 }).webp({ quality: 84, effort: 6 }).toFile(path.join(dir, 'spine-s.webp'))
await sharp(Buffer.from(images.find(t => nameOf(t) === 'cover').getImage())).resize({ height: 700 }).webp({ quality: 76, effort: 6 }).toFile(path.join(dir, 'cover-s.webp'))

// 3. Сетка: упрощаем, склеиваем одинаковые материалы, храним целыми числами
const b64 = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
const groups = new Map()
nodes.forEach((node, ni) => {
  const mesh = node.getMesh(); if (!mesh) return
  // 0 стоит на месте, 1 открывается с крышкой, 2 переворачивается вместе с листом форзаца
  const moving = meta.moving.includes(ni) ? 1 : ni === meta.flyleaf ? 2 : 0, track = moving === 2 ? 'leaf' : meta.flyleaf && ni > meta.flyleaf ? 'guard' : 'cover'
  for (const p of mesh.listPrimitives()) {
    const pos = new Float32Array(p.getAttribute('POSITION').getArray()), nor = p.getAttribute('NORMAL').getArray()
    const uv = p.getAttribute('TEXCOORD_0').getArray(), col = p.getAttribute('COLOR_0')?.getArray(), n = pos.length / 3
    const targets = p.listTargets().map(t => t.getAttribute('POSITION').getArray())
    let ix = new Uint32Array(p.getIndices().getArray())
    if (!targets.length) {
      const st = 5 + (col ? 3 : 0), at = new Float32Array(n * st), w = [.35, .35, .35, 1, 1, ...(col ? [.5, .5, .5] : [])]
      for (let i = 0; i < n; i++) { at.set([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]], i * st); if (col) at.set([col[i * 3], col[i * 3 + 1], col[i * 3 + 2]], i * st + 5) }
      ix = MeshoptSimplifier.simplifyWithAttributes(ix, pos, 3, at, st, w, null, 0, info.detail || .0009, ['LockBorder'])[0]
    }
    const map = new Map(); ix = Array.from(ix, i => { if (!map.has(i)) map.set(i, map.size); return map.get(i) })
    const pick = (a, k) => [...map.keys()].flatMap(i => Array.from(a.slice(i * k, i * k + k)))
    const mi = mats.indexOf(p.getMaterial()), key = [moving, mi, targets.length ? track : ''].join()
    if (!groups.has(key)) groups.set(key, { moving, mi, track, name: node.getName(), pos: [], nor: [], uv: [], col: [], ix: [], morph: targets.map(() => []) })
    const G = groups.get(key), base = G.pos.length / 3
    G.pos.push(...pick(pos, 3)); G.nor.push(...pick(nor, 3)); G.uv.push(...pick(uv, 2)); G.col.push(...(col ? pick(col, 3) : Array(map.size * 3).fill(1)))
    G.ix.push(...ix.map(i => i + base)); targets.forEach((t, k) => G.morph[k].push(...pick(t, 3)))
  }
})
let verts = 0, tris = 0
const parts = [...groups.values()].map(G => {
  const m = mats[G.mi], n = G.pos.length / 3; verts += n; tris += G.ix.length / 3
  const o = [0, 1, 2].map(k => Math.min(...G.pos.filter((_, i) => i % 3 === k))), s = [0, 1, 2].map(k => Math.max(...G.pos.filter((_, i) => i % 3 === k)) - o[k] || 1e-9)
  const nm = m.getNormalTexture(), mr = m.getMetallicRoughnessTexture()
  const part = {
    moving: G.moving, map: nameOf(m.getBaseColorTexture()) || null, normal: nameOf(nm) || null, normalScale: nm ? m.getNormalScale() : 0,
    ...(mr ? { mr: nameOf(mr) } : {}), rough: m.getRoughnessFactor(), metal: m.getMetallicFactor(), color: m.getBaseColorFactor().slice(0, 3), both: m.getDoubleSided(),
    origin: o, scale: s,
    pos: b64(Uint16Array.from(G.pos, (v, i) => Math.round((v - o[i % 3]) / s[i % 3] * 65535))),
    nor: b64(Int8Array.from(G.nor, v => Math.round(Math.max(-1, Math.min(1, v)) * 127))),
    uvOrigin: [0, 1].map(k => Math.min(...G.uv.filter((_, i) => i % 2 === k))), uvScale: [0, 1].map(k => (Math.max(...G.uv.filter((_, i) => i % 2 === k)) - Math.min(...G.uv.filter((_, i) => i % 2 === k))) || 1e-9),
    ix: b64(Uint16Array.from(G.ix)),
  }
  part.uv = b64(Uint16Array.from(G.uv, (v, i) => Math.round((v - part.uvOrigin[i % 2]) / part.uvScale[i % 2] * 65535)))
  if (G.col.some(v => v < .999)) part.col = b64(Uint8Array.from(G.col, v => Math.round(Math.min(1, v) * 255)))
  if (G.morph.length) { part.morph = G.morph.map(t => b64(Float32Array.from(t))); part.track = G.track }
  return part
})
const model = { hinge: nodes[meta.hinge].getTranslation(), angle: meta.angle, parts }
// Свободный лист форзаца: его движение снимаем с анимации книги, 41 положение от закрытого до перевёрнутого
if (meta.flyleaf) {
  const chan = root.listAnimations()[0].listChannels(), N = 40
  const track = (ni, what) => {
    const s = chan.find(c => c.getTargetNode() === nodes[ni] && c.getTargetPath() === what).getSampler(), t = s.getInput().getArray(), v = s.getOutput().getArray(), k = v.length / t.length, end = t[t.length - 1]
    return Array.from({ length: N + 1 }, (_, q) => { const at = meta.turnStart + (end - meta.turnStart) * q / N; let i = 0; while (i < t.length - 2 && t[i + 1] < at) i++; const f = Math.max(0, Math.min(1, (at - t[i]) / (t[i + 1] - t[i]))); return Array.from({ length: k }, (_, c) => +(v[i * k + c] * (1 - f) + v[(i + 1) * k + c] * f).toFixed(5)) })
  }
  model.leaf = { at: track(meta.leafHinge, 'translation'), turn: track(meta.leafHinge, 'rotation').map(q => +(2 * Math.atan2(q[1], q[3])).toFixed(5)), leaf: track(meta.flyleaf, 'weights'), guard: track(meta.flyleaf + 1, 'weights') }
}
fs.writeFileSync(path.join(dir, 'model.json'), JSON.stringify(model))

// 4. Запись в список
const avg = async f => { const { channels } = await sharp(path.join(dir, f)).stats(); return '#' + channels.slice(0, 3).map(c => Math.round(c.mean).toString(16).padStart(2, '0')).join('') }
const entry = { id, title: info.title || meta.title, author: info.author || meta.author, ...info, size: [meta.width, meta.height, meta.thickness].map(v => Math.round(v * 1e4) / 10), leather: await avg('cover.webp'), weight: ['model.json', 'cover.webp', 'cover-n.webp', 'spine.webp', 'spine-n.webp', 'edge.webp', 'edge-n.webp', 'leather.webp', ...(sizes['cover-mr'] ? ['cover-mr.webp', 'spine-mr.webp'] : [])].reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0) }
delete entry.detail; if (sizes['cover-mr']) entry.gilt = true      // золото задано картами блеска
const listFile = path.join(site, 'books.json'), list = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')) : []
const at = list.findIndex(b => b.id === id); if (at < 0) list.push(entry); else list[at] = entry
fs.writeFileSync(listFile, '[\n' + list.map(b => JSON.stringify(b)).join(',\n') + '\n]\n')
console.log('вершин', verts, 'треугольников', tris, 'сетка КБ', Math.round(fs.statSync(path.join(dir, 'model.json')).size / 1024))
for (const f of fs.readdirSync(dir)) console.log(f.padEnd(16), Math.round(fs.statSync(path.join(dir, f)).size / 1024) + ' КБ', sizes[f.replace('.webp', '')]?.slice(0, 2).join('x') || '')
