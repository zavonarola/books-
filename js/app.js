// Сборка сайта: список книг, виды, цвета, название, заставка
import { S, changed, onChange, clamp, mixn, smooth, turn, QUARTER, SPINE } from './state.js'
import { LITE, loadList } from './load.js'
import { mountStage, mountBack, model, spines, glass, paintHooks, wake } from './stage.js'
import { LiveGlass } from './glass.js'
import { makeTitle } from './title.js'
import { bindInput } from './input.js'

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], root = document.documentElement, app = $('#app')
Object.assign(S, window.__lib || {})      // настройки для проверки сайта

// ——— Действия ———
const VIEWS = {
  front: { yaw: 0, pitch: 0, roll: 0, open: 0, leaf: 0, focus: 0 },
  spine: { yaw: 1.4, pitch: 0, roll: 0, open: 0, leaf: 0, focus: 0 },
  back: { yaw: Math.PI, pitch: 0, roll: 0, open: 0, leaf: 0, focus: 0 },
  open: { yaw: -.05, pitch: .1, roll: 0, open: 1, leaf: 0, focus: 0 },
  title: { yaw: 0, pitch: 0, roll: 0, open: 1, leaf: 1, focus: 1 },
}

const leaves = () => S.books[S.index].leaves || 1
const act = {
  leaves,
  // still: подойти или отойти под тем же углом, без поворота. Так работает колесо мыши
  mode(m, still) {
    if (S.mode === m) return
    if (m === 'look' && S.look < .02) for (const o of [S, S.to]) Object.assign(o, { pitch: 0, roll: 0, open: 0, leaf: 0, focus: 0 })
    S.mode = m; app.dataset.mode = m
    if (m !== 'look') {
      S.view = ''; Object.assign(S.to, { pitch: 0, roll: 0, open: 0, leaf: 0, focus: 0 }); if (!still) S.to.yaw = turn(S.yaw, QUARTER)
      act.zoom(1)
    }
    act.card(false); marks(); changed(); wake()
  },
  view(v) {
    act.mode('look'); S.view = v
    const p = VIEWS[v]; Object.assign(S.to, p, { yaw: turn(S.to.yaw, p.yaw) }); if (p.leaf) S.to.leaf = leaves()
    act.zoom(1); marks(); wake()
  },
  // Листаем раскрытую книгу: форзац, развороты перед титулом, титул
  page(d) {
    const last = leaves(), k = clamp(S.to.leaf + d, 0, last)
    if (k === last) return act.view('title')
    act.view('open'); S.to.leaf = k; marks(); wake()
  },
  free() { if (S.view) { S.view = ''; marks() } },
  // Колесо назад, когда всё уже видно целиком: от титула к развороту, от закрытой книги к полке
  away() {
    if (S.to.focus) { S.to.focus = 0; S.view = 'open'; marks(); wake() }
    else if (!S.to.open) act.mode('shelf', true)
  },
  go(i) {
    i = clamp(i, 0, S.books.length - 1)
    if (i !== S.index) {
      S.jump = Math.abs(i - S.pos) > 1.3; S.from = S.pos
      const b = S.books[i], near = Math.abs(i - S.pos) < .95      // прежняя книга уходит корешком вперёд с того угла, под которым стояла
      S.books[S.index].yaw = turn(SPINE, S.yaw); S.index = i
      Object.assign(S, { yaw: near && b.yaw || QUARTER, pitch: 0, open: 0, leaf: 0, focus: 0 }); Object.assign(S.to, { yaw: turn(S.yaw, QUARTER), pitch: 0, roll: 0, open: 0, leaf: 0, focus: 0 })
      if (S.mode === 'look') act.mode('shelf')
      about(); changed()
      clearTimeout(act.mark); act.mark = setTimeout(() => location.replace('#' + S.books[S.index].id), 700)
    }
    S.posTo = i; wake()
  },
  back() { if (!$('#card').hidden) act.card(false); else if (S.zoomTo > 1.04) act.zoom(1); else act.mode('shelf') },
  card(on = $('#card').hidden) { $('#card').hidden = !on; $('#meta').setAttribute('aria-expanded', on) },
  zoom() {},
}

function marks() {
  const thumb = $('#thumb'); let any = null
  for (const b of $$('#views button')) { const on = b.dataset.view === S.view; b.setAttribute('aria-pressed', on); if (on) any = b }
  thumb.style.opacity = any ? 1 : 0
  if (any) { thumb.style.width = any.offsetWidth + 'px'; thumb.style.transform = `translateX(${any.offsetLeft}px)` }
  for (const b of $$('#rows button')) b.setAttribute('aria-current', +b.dataset.i === S.index)
  const last = leaves(), k = S.to.leaf
  app.toggleAttribute('data-spread', S.mode === 'look' && S.to.open > .5)
  $('#leaf-n').textContent = `${k + 1} из ${last + 1}`; $('#leaf-prev').disabled = k <= 0; $('#leaf-next').disabled = k >= last
}

// ——— Тексты о текущей книге ———
const place = b => [b.place, b.publisher, b.year].filter(Boolean).join(', ')
function about() {
  const b = S.books[S.index], cm = v => (v / 10).toLocaleString('ru', { maximumFractionDigits: 1 })
  $('#name').textContent = `${b.title}. ${b.author}`
  $('#author').textContent = b.author; $('#imprint').textContent = b.brief || place(b)
  $('#count').textContent = `${S.index + 1} из ${S.books.length}`
  $('#card-title').textContent = b.title
  const facts = [['Автор', b.author], ['Издание', b.edition], ['Часть', b.part], ['Издано', place(b)], ['Переплёт', b.binding], ['Размер', b.size && `${b.measured ? '' : 'примерно '}${(b.show || b.size).map(cm).join(' × ')} см`], ['Примечание', b.note]]
  const touch = matchMedia('(pointer: coarse)').matches, many = S.books.length > 1
  $('#how').textContent = touch
    ? 'Один палец поворачивает книгу, два приближают и двигают.' + (many ? ' Проведите по полке, чтобы листать.' : '') + ' Раскрытую книгу листают стрелки или касание страницы.'
    : 'Потяните книгу, чтобы повернуть. ' + (many ? 'Колесо мыши листает полку, а вблизи приближает.' : 'Колесо мыши приближает.') + ' Раскрытую книгу листают стрелки или щелчок по странице. Esc возвращает на полку.'
  $('#stage').setAttribute('aria-label', `Объёмная модель книги «${b.title}»`)
  $('#facts').replaceChildren(...facts.filter(f => f[1]).flatMap(([k, v]) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = k; d.textContent = v; return [t, d] }))
  marks()
}

let sort = 'shelf'
function rows() {
  const by = { shelf: () => 0, year: (p, q) => (p.b.year || 0) - (q.b.year || 0) }[sort]
  $('#rows').replaceChildren(...S.books.map((b, i) => ({ b, i })).sort(by).map(({ b, i }) => {
    const li = document.createElement('li'), btn = document.createElement('button'), t = document.createElement('span'), w = document.createElement('span'), y = document.createElement('span')
    btn.dataset.i = i; t.className = 't'; w.className = 'w'; y.className = 'y'; t.textContent = b.title; w.textContent = b.author; y.textContent = b.year || ''
    btn.append(t, w, y); li.append(btn)
    if (matchMedia('(hover: hover)').matches) btn.addEventListener('pointerenter', () => act.go(i))
    btn.addEventListener('focus', () => act.go(i))
    btn.addEventListener('click', () => { act.go(i); act.mode('shelf') })
    return li
  }))
  for (const b of $$('#sort button')) b.setAttribute('aria-pressed', b.dataset.sort === sort)
  marks()
}

// ——— Цвета и название: при листании перетекают от книги к книге ———
const rgb = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16) / 255), css = c => `rgb(${c.map(v => Math.round(v * 255)).join(', ')})`
const blend = (p, q, t) => rgb(p).map((v, i) => mixn(v, rgb(q)[i], t))
let painted = '', dyed = '', lit = null
const titles = new Map()
function titleOf(i) {
  if (!titles.has(i)) { const el = makeTitle(S.books[i].title, S.wallW, S.wallH); titles.set(i, el); $('#wall').append(el) }
  return titles.get(i)
}
function paint() {
  const last = S.books.length - 1
  const pos = clamp(S.pos, 0, last)      // за крайнюю книгу полку можно потянуть, а название при этом стоит
  let a = Math.floor(pos), b = Math.min(a + 1, last), t = pos - a
  if (S.jump) { a = clamp(Math.round(S.from), 0, last); b = S.index; t = clamp((S.pos - S.from) / ((S.posTo - S.from) || 1), 0, 1) }
  t = smooth(t); if (t > .996) { a = b; t = 0 } else if (t < .004) t = 0      // почти доехали: второе название убираем совсем, иначе от него остаётся тонкая полоска
  const mark = a + ' ' + b + ' ' + t.toFixed(3) + ' ' + S.wallW + ' ' + S.wallH
  if (mark === painted) return
  painted = mark
  // цвета трогаем, только если они и правда меняются: отражения комнаты пересчитывать дорого
  const p = S.books[a].colors, q = S.books[b].colors, same = Object.keys(p).every(k => p[k] === q[k]), mix = k => blend(p[k], q[k], t), hue = Object.values(p).join() + (same ? '' : Object.values(q).join() + t.toFixed(3))
  if (hue !== dyed) {
    dyed = hue; S.toned = true
    S.tone = { a: mix('a'), b: mix('b'), c: mix('c') }; S.deep = css(mix('deep'))
    root.style.setProperty('--deep', S.deep); root.style.setProperty('--ink', css(mix('ink'))); root.style.setProperty('--hot', css(S.tone.b)); root.style.setProperty('--mid', css(S.tone.a)); root.style.setProperty('--low', css(S.tone.c))
  }
  if (S.rig && hue !== lit?.hue && (!lit || same || Math.abs(lit.t - t) > .14 || t === 0)) { S.rig.paint({ a: css(S.tone.a), b: css(S.tone.b), c: css(S.tone.c), deep: S.deep }); lit = { hue, t }; wake() }
  // два названия делят стену, как книги полку: одно сжимается, другое раздвигается
  const one = titleOf(a), two = t ? titleOf(b) : null
  for (const el of titles.values()) if (el !== one && el !== two) el.style.display = 'none'
  one.style.display = ''; one.style.transformOrigin = '0 0'; one.style.transform = two ? `scaleX(${Math.max(.001, 1 - t * 1.02)})` : ''
  if (two && 1 - t < .03) one.style.display = 'none'
  if (two) { two.style.display = t < .04 ? 'none' : ''; two.style.transformOrigin = '100% 0'; two.style.transform = `scaleX(${Math.max(.001, t * 1.02 - .02)})` }
}
paintHooks.push(paint, () => app.classList.toggle('zoomed', S.zoomTo > 1.04))
S.relight = () => { painted = dyed = ''; lit = null; paint(); wake(600) }

// ——— Размеры ———
function measure() {
  const W = app.clientWidth, H = app.clientHeight, n = S.books.length
  S.W = W; S.H = H; S.narrow = W < 1180; S.short = H < 520
  const wall = $('#wall'), phone = W < 700, top = wall.offsetTop
  S.wallW = wall.clientWidth
  S.wallH = S.short ? H * .36 : phone ? Math.min(H * .19, 176) : S.narrow ? Math.min(H * .2, 210) : clamp(H * .28, 90, 330)
  titles.forEach(t => t.remove()); titles.clear(); painted = ''
  const bar = $('#bar'); S.barTop = bar.offsetTop; S.bar = { x: bar.offsetLeft, y: bar.offsetTop, w: bar.offsetWidth, h: bar.offsetHeight }
  if (S.short) S.stageTop = top + S.wallH * .55
  else if (S.narrow) {
    const h = Math.max(...S.books.map((_, i) => +titleOf(i).dataset.h))      // место под самое высокое название, чтобы при листании ничего не прыгало
    root.style.setProperty('--under', top + Math.min(h, S.wallH) + 12 + 'px')
    S.stageTop = top + Math.min(h, S.wallH) + 12 + $('#meta').offsetHeight + (phone ? 14 : 40)
  } else S.stageTop = top + S.wallH * (n > 1 ? .86 : .7)
  glass.bar?.updateSizeFromDOM(); marks(); wake(700)
}

// ——— Заставка ———
async function start() {
  const wait = $('#wait'), mark = $('#mark')
  S.books = await loadList()
  const want = S.books.findIndex(b => '#' + b.id === location.hash)
  S.index = S.pos = S.posTo = want >= 0 ? want : Math.floor((S.books.length - 1) / 2)      // по умолчанию открыта средняя книга полки
  app.classList.toggle('one', S.books.length === 1); document.body.classList.toggle('lite', LITE)
  await document.fonts.load('500 100px "Science Gothic"', S.books.map(b => b.title.toUpperCase()).join(' ')).catch(() => {})
  about(); rows(); measure(); paint()

  if (!webgl()) return flat()
  let got = 0; const book = S.books[S.index], total = (LITE ? book.light : book.weight) || 1.35e6
  mountBack($('#bg'), book.colors)
  setTimeout(() => document.body.classList.add('lit'), 60)
  mountStage($('#stage'))
  const first = model(book, b => {
    got += b; if (S.ready) return
    const part = Math.min(99, Math.round(got / total * 100))
    wait.textContent = `Достаю книгу с полки, ${part} %`; mark.style.setProperty('--load', part + '%')
  }).first
  await Promise.all([first, S.books.length > 1 && spines(), new Promise(r => { S.started = () => { S.relight(); r() } }), new Promise(r => setTimeout(r, S.calm || S.fast ? 0 : 1500))])

  // шейдеры собираем до выхода полки, чтобы первое открытие книги не споткнулось
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); try { S.gl.compile(S.scene, S.camera) } catch {}

  // стекло библиотеки каждый кадр копирует картинку сцены. Телефону это тяжело, там стекло рисует сам браузер
  if (LITE) { const g = document.createElement('div'); g.className = 'glass-container'; $('#bar').prepend(g) }
  else { glass.bar = new LiveGlass({ type: 'pill' }); $('#bar').prepend(glass.bar.element) }
  bindInput($('#stage'), $('#tag'), act)
  const from = mark.getBoundingClientRect()
  mark.style.setProperty('--load', '100%'); S.ready = true; app.classList.add('open'); measure(); changed()
  const to = mark.getBoundingClientRect()
  if (!S.calm) mark.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.height / to.height})` }, { transform: 'none' }], { duration: 1100, easing: 'cubic-bezier(.6, 0, .15, 1)' })
}

// Без WebGL показываем обычные снимки: обложку, корешок, оборот и титул
function webgl() {
  try {
    const gl = !S.flat && document.createElement('canvas').getContext('webgl2'); if (!gl) return false
    const info = gl.getExtension('WEBGL_debug_renderer_info'), name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : ''
    // видеоускорителя нет, картинку считает процессор: без движения и с меньшей чёткостью, зато отзывчиво
    if (/swiftshader|llvmpipe|software|basic render/i.test(name) && !S.fixed) Object.assign(S, { calm: true, fast: true, maxDpr: .9, backDensity: .3 })
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch { return false }
}
function flat() {
  const img = new Image(), files = { front: 'cover', spine: 'spine', back: 'back', open: 'title', title: 'title' }
  const show = () => { const b = S.books[S.index]; img.src = `books/${b.id}/${files[S.view] || 'cover'}.webp`; img.alt = b.title; S.pos = S.posTo; paint() }
  $('#stage').append(img); $('#mark').style.setProperty('--load', '100%'); app.classList.add('flat', 'open'); S.ready = true
  onChange(show); const view = act.view; act.view = v => { view(v); show() }
  act.zoom = () => {}; measure(); show()
  $('#stage').onclick = () => act.view(S.mode === 'look' ? (S.view === 'front' ? 'title' : 'front') : 'front')
  addEventListener('keydown', e => { if (e.key === 'Escape') act.back(); if (e.key === 'ArrowRight') act.go(S.index + 1); if (e.key === 'ArrowLeft') act.go(S.index - 1) })
}

// ——— Кнопки ———
$('#views').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.view; if (v && S.ready) act.view(v) })
$('#leaf-prev').onclick = () => act.page(-1); $('#leaf-next').onclick = () => act.page(1)
$('#list').onclick = () => act.mode('list'); $('#close').onclick = () => act.mode('shelf'); $('#home').onclick = () => act.mode('shelf')
$('#prev').onclick = () => act.go(S.index - 1); $('#next').onclick = () => act.go(S.index + 1)
$('#meta').onclick = () => act.card(); $('#card-close').onclick = () => act.card(false)
$('#sort').addEventListener('click', e => { const s = e.target.closest('button')?.dataset.sort; if (s) { sort = s; rows() } })
$('#full').hidden = !document.fullscreenEnabled
$('#full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => { $('#full').hidden = true })
addEventListener('resize', () => S.books.length && (app.clientWidth !== S.W || app.clientHeight !== S.H) && measure())
addEventListener('hashchange', () => { const i = S.books.findIndex(b => '#' + b.id === location.hash); if (i >= 0) act.go(i) })
S.act = act; S.glass = glass; window.library = S

start().catch(e => { console.error(e); $('#wait').textContent = 'Книга не загрузилась. Обновите страницу.' })
