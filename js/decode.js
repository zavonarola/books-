// Разбор картинок и сеток. Работает в отдельном потоке, чтобы листание не спотыкалось.
// Если поток недоступен, те же функции выполняются прямо на странице
async function bytes(url, onBytes) {
  const r = await fetch(url)
  if (!r.ok) throw Error(url)
  if (!onBytes || !r.body) { const b = await r.blob(); onBytes?.(b.size); return b }
  const reader = r.body.getReader(), chunks = []
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); onBytes(value.length) }
  return new Blob(chunks)
}

export async function image(url, max, onBytes) {
  const blob = await bytes(url, onBytes); let im
  try { im = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) }
  catch (e) { if (!self.document) throw e; im = new Image(); im.src = URL.createObjectURL(blob); await im.decode() }
  if (!max || im.height <= max || !(self.OffscreenCanvas || self.document)) return im
  const w = Math.round(im.width * max / im.height), c = self.OffscreenCanvas ? new OffscreenCanvas(w, max) : Object.assign(document.createElement('canvas'), { width: w, height: max })
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, max); im.close?.()
  return c.transferToImageBitmap ? c.transferToImageBitmap() : c
}

const unpack = (s, Type) => { const raw = atob(s), u = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i); return new Type(u.buffer) }
// Сетка хранится целыми числами, здесь она возвращается к метрам
export async function mesh(url, onBytes) {
  const m = JSON.parse(await (await bytes(url, onBytes)).text())
  for (const p of m.parts) {
    p.pos = Float32Array.from(unpack(p.pos, Uint16Array), (v, i) => p.origin[i % 3] + v / 65535 * p.scale[i % 3])
    p.nor = unpack(p.nor, Int8Array); p.ix = unpack(p.ix, Uint16Array)
    p.uv = Float32Array.from(unpack(p.uv, Uint16Array), (v, i) => p.uvOrigin[i % 2] + v / 65535 * p.uvScale[i % 2])
    if (p.col) p.col = unpack(p.col, Uint8Array)
    if (p.morph) p.morph = p.morph.map(t => unpack(t, Float32Array))
  }
  return m
}

if (!self.document) onmessage = async ({ data: { id, what, url, max, count } }) => {
  const on = count ? n => postMessage({ id, bytes: n }) : null
  try {
    const out = what === 'mesh' ? await mesh(url, on) : await image(url, max, on)
    const move = what === 'mesh' ? out.parts.flatMap(p => [p.pos, p.nor, p.uv, p.ix, p.col, ...(p.morph || [])]).filter(Boolean).map(a => a.buffer) : [out]
    postMessage({ id, out }, move)
  } catch (e) { postMessage({ id, error: String(e) }) }
}
