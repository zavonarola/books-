// Мышь, пальцы, колесо и клавиатура
import { S, clamp, turn, QUARTER } from './state.js'
import { pick, spots, wake, grab } from './stage.js'

export function bindInput(el, tag, act) {
  const P = new Map()
  let g = null, stepAt = 0
  const wheel = { at: 0, sum: 0, whole: false, off: false }
  const n = () => S.books.length
  const point = () => { const a = [...P.values()]; return a.length > 1 ? { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) } : a[0] }
  const begin = (e, moved) => { const p = point(); g = p && { ...p, moved, n: P.size, pos: S.posTo, yaw: S.to.yaw, pitch: S.to.pitch, zoom: S.zoomTo, cx: S.cxTo, cy: S.cyTo, t: performance.now(), vx: 0, pan: e.shiftKey || e.button > 0, touch: e.pointerType !== 'mouse' }; if (moved && P.size === 1) grab() }
  const step = () => clamp(S.W * .15, 84, 190)

  // Держим картинку в кадре при увеличении
  const frame = (z, cx, cy) => { S.anchor = null; const m = .5 / z; S.zoomTo = z; S.cxTo = z <= 1 ? .5 : clamp(cx, m * .4, 1 - m * .4); S.cyTo = z <= 1 ? .5 : clamp(cy, m * .4, 1 - m * .4); wake() }
  act.zoom = (z, x = S.W / 2, y = S.H / 2) => {
    z = clamp(z, 1, 7); const u = x / S.W - .5, v = y / S.H - .5
    frame(z, S.cxTo + u / S.zoomTo - u / z, S.cyTo + v / S.zoomTo - v / z)
  }

  el.addEventListener('pointerdown', e => {
    if (!S.ready) return
    act.card(false); el.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY }); begin(e, P.size > 1)
  })
  el.addEventListener('pointermove', e => {
    if (!S.ready) return
    S.mxTo = e.clientX / S.W * 2 - 1; S.myTo = 1 - e.clientY / S.H * 2
    if (!P.has(e.pointerId)) return hover(e.clientX, e.clientY)
    P.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const p = point(), dx = p.x - g.x, dy = p.y - g.y
    if (!g.moved && Math.hypot(dx, dy) < 6) return
    if (!g.moved) { grab(); g.moved = true; g.x = p.x; g.y = p.y; S.held = true; el.style.cursor = 'grabbing'; tag.style.opacity = 0; return }
    const now = performance.now(); g.vx = g.vx * .7 + (p.x - (g.lx ?? p.x)) / Math.max(1, now - (g.lt || now - 16)) * .3; g.lx = p.x; g.lt = now
    if (S.mode === 'shelf') {
      if (n() > 1) S.posTo = clamp(g.pos - dx / step(), -.35, n() - .65)
      else S.to.yaw = g.yaw + dx * .009
    } else if (P.size > 1) {
      const z = clamp(g.zoom * p.d / Math.max(20, g.d), 1, 7), u = g.x / S.W - .5, v = g.y / S.H - .5
      frame(z, g.cx + u / g.zoom - u / z - dx / S.W / z, g.cy + v / g.zoom - v / z - dy / S.H / z)
    } else if (!g.touch && (S.zoomTo > 1.04) !== g.pan) frame(Math.max(S.zoomTo, 1.0001), g.cx - dx / S.W / S.zoomTo, g.cy - dy / S.H / S.zoomTo)
    else { S.to.yaw = g.yaw + dx * .0072; S.to.pitch = clamp(g.pitch + dy * .0058, -1.35, 1.35); act.free() }
    wake()
  })
  const up = e => {
    if (!P.has(e.pointerId)) return
    P.delete(e.pointerId)
    const tap = g && !g.moved && e.type === 'pointerup', was = g
    if (P.size) return begin(e, true)
    S.held = false; g = null; el.style.cursor = ''
    if (tap) return click(e.clientX, e.clientY)
    if (S.mode !== 'shelf') return
    if (n() > 1) act.go(clamp(Math.round(S.posTo - clamp(was.vx * 1.1, -2.4, 2.4)), 0, n() - 1))
    else S.to.yaw = turn(S.yaw, QUARTER)
  }
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, up)
  el.addEventListener('pointerleave', () => { tag.style.opacity = 0 })
  el.addEventListener('contextmenu', e => e.preventDefault())

  function click(x, y) {
    const hit = pick(x, y)
    if (S.mode === 'shelf') { if (!hit) return; return hit.book === S.index ? act.view('front') : act.go(hit.book) }
    if (!hit) return S.zoomTo > 1.04 ? act.zoom(1) : act.mode('shelf')
    if (S.zoomTo > 1.04) return act.zoom(1)
    if (S.view === 'title') return act.page(-1)
    if (S.to.open < .5) return act.view('open')
    // правая страница листает к титулу, левая обратно
    if (hit.page) return act.page(1)
    return S.to.leaf > 0 ? act.page(-1) : act.zoom(2, x, y)
  }
  function hover(x, y) {
    const hit = pick(x, y)
    el.style.cursor = hit ? 'pointer' : ''
    const other = S.mode === 'shelf' && hit && hit.book !== S.index
    if (other) {
      const b = S.books[hit.book], s = spots[hit.book]
      tag.textContent = b.title.includes(b.surname.replace(/ъ$/, '')) ? b.title : b.surname + '. ' + b.title
      const w = tag.offsetWidth / 2 + 10
      tag.style.transform = `translate(${clamp((s.x0 + s.x1) / 2, w, S.W - w)}px, ${s.y0 - 44}px) translateX(-50%)`
    }
    tag.style.opacity = other ? 1 : 0
  }

  // Колесо только приближает и отдаляет, угол книги оно не меняет: поворачивают её мышью и кнопками.
  // Пока на полке одна книга, первый щелчок подводит к ней ближе. Когда книг несколько, колесо их листает
  el.addEventListener('wheel', e => {
    e.preventDefault(); if (!S.ready) return
    const d = clamp((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode ? 24 : 1), -260, 260), now = e.timeStamp
    if (now - wheel.at > 260) Object.assign(wheel, { sum: 0, whole: S.zoomTo <= 1, off: false })      // пауза: начинается новое движение
    wheel.at = now; if (d < 0) wheel.off = false; if (wheel.off) return      // отошли: остаток того же движения не считаем
    wheel.sum += d
    if (S.mode === 'shelf') {
      if (n() > 1) { if (Math.abs(wheel.sum) > 60 && now - stepAt > 140) { act.go(clamp(S.index + Math.sign(wheel.sum), 0, n() - 1)); wheel.sum = 0; stepAt = now } }
      else if (wheel.sum < -60) { wheel.sum = 0; act.mode('look') }
      return
    }
    if (d < 0 || S.zoomTo > 1) { wheel.sum = 0; wheel.whole = false; return act.zoom(S.zoomTo * Math.exp(-d * .0016), e.clientX, e.clientY) }
    // всё уже видно целиком. Если с этого и начали, хватает щелчка, а разогнавшись с увеличения, нужно прокрутить ещё
    if (wheel.sum > (wheel.whole ? 60 : 420)) { wheel.off = true; act.away() }
  }, { passive: false })

  addEventListener('keydown', e => {
    if (!S.ready || e.metaKey || e.ctrlKey || e.altKey) return
    const onButton = e.target.closest?.('button'), k = e.key
    if (k === 'Escape') { e.preventDefault(); return act.back() }
    if (onButton && (k === 'Enter' || k === ' ')) return
    const side = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0, tilt = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0
    if (side || tilt) {
      if (S.mode === 'look' && side && S.to.open > .5 && !e.shiftKey) { e.preventDefault(); return act.page(side) }
      if (S.mode === 'look') { e.preventDefault(); S.to.yaw += side * .22; S.to.pitch = clamp(S.to.pitch + tilt * .16, -1.35, 1.35); act.free(); return wake() }
      const d = side || (S.mode === 'list' ? tilt : 0)
      if (d) { e.preventDefault(); act.go(clamp(S.index + d, 0, n() - 1)) }
      return
    }
    if (k === 'Enter' || k === ' ') { e.preventDefault(); return act.view(S.mode !== 'look' ? 'front' : S.to.open < .5 ? 'open' : S.view === 'title' ? 'front' : 'title') }
    const views = { 1: 'front', 2: 'spine', 3: 'back', 4: 'open', 5: 'title' }
    if (views[k]) return act.view(views[k])
    if (k === '+' || k === '=') return S.mode === 'look' && act.zoom(S.zoomTo * 1.3)
    if (k === '-') return S.mode === 'look' && act.zoom(S.zoomTo / 1.3)
    if (k === '0') return act.zoom(1)
  })
}
