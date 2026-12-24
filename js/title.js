// Название книги во всю ширину экрана. Шрифт Science Gothic умеет сжиматься и расширяться,
// поэтому и «Демон», и «История Жиль Бласа из Сантильяны» встают ровно от края до края.
const NS = 'http://www.w3.org/2000/svg', CAP = .7
const axes = w => `"wdth" ${w.toFixed(2)}`
const above = s => /[ЙЁ]/.test(s) ? .21 : .02, below = s => /[ДЦЩ]/.test(s) ? .1 : .01

let probe
function measure(text, size, wdth) {
  if (!probe) {
    const svg = document.createElementNS(NS, 'svg'); svg.style.cssText = 'position:absolute;visibility:hidden;width:0;height:0'
    probe = document.createElementNS(NS, 'text'); probe.setAttribute('class', 'cap'); svg.append(probe); document.body.append(svg)
  }
  probe.textContent = text; probe.style.fontSize = size + 'px'; probe.style.fontVariationSettings = axes(wdth)
  return probe.getComputedTextLength()
}
function fit(text, size, width) {
  let a = 50, b = 200
  if (measure(text, size, a) > width) return null
  if (measure(text, size, b) < width) return 200
  for (let i = 0; i < 11; i++) { const m = (a + b) / 2; if (measure(text, size, m) > width) b = m; else a = m }
  return a
}
// Все способы разбить название на n строк; берём тот, где строки ближе всего по длине
function split(words, n) {
  if (n === 1) return [words.join(' ')]
  let best = null, score = Infinity
  const go = (from, left, acc) => {
    if (left === 1) { const all = [...acc, words.slice(from).join(' ')], m = Math.max(...all.map(l => l.length)); if (m < score) { score = m; best = all } return }
    for (let i = from + 1; i <= words.length - left + 1; i++) go(i, left - 1, [...acc, words.slice(from, i).join(' ')])
  }
  go(0, n, [])
  return best
}

export function makeTitle(title, width, height) {
  const words = title.toUpperCase().split(/ +/)
  let best = null
  for (let n = 1; n <= Math.min(3, words.length); n++) {
    const lines = split(words, n)
    const units = lines.reduce((s, l, i) => s + CAP + above(l) + (i < n - 1 ? below(l) + .05 : 0), 0)
    let size = height / units, w = lines.map(l => fit(l, size, width))
    while (w.includes(null) && size > 12) { size *= .94; w = lines.map(l => fit(l, size, width)) }
    // лучше всего выглядит средняя ширина букв, строка во всю высоту и без разрядки
    const loose = lines.some((l, i) => w[i] === 200 && measure(l, size, 200) < width - 1)
    const penalty = Math.max(...w.map(v => Math.abs(Math.log(v / 72)))) + (1 - size * units / height) * 1.6 + (loose ? .7 : 0)
    if (!best || penalty < best.penalty) best = { penalty, lines, w, size }
  }
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('aria-hidden', 'true')
  let y = 0
  best.lines.forEach((line, i) => {
    const t = document.createElementNS(NS, 'text')
    y += (above(line) + CAP) * best.size
    t.setAttribute('class', 'cap'); t.setAttribute('y', y); t.textContent = line
    t.style.fontSize = best.size + 'px'; t.style.fontVariationSettings = axes(best.w[i])
    // если буквам не хватило ширины, строка разгоняется пробелами между ними
    const len = measure(line, best.size, best.w[i]); if (len < width - 1) { t.setAttribute('textLength', width); t.setAttribute('lengthAdjust', 'spacing') }
    svg.append(t)
    y += (below(line) + .05) * best.size
  })
  svg.style.width = width + 'px'; svg.style.height = y + 'px'; svg.dataset.h = y
  return svg
}
