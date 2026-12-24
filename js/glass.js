// Стекло — класс Container из liquid-glass-js (dashersw), файл в vendor без изменений.
// Оригинал один раз фотографирует страницу. Здесь под стеклом всё движется,
// поэтому картинку ему каждый кадр подаёт сама сцена: фон и книги.
const px = n => Math.max(1, Math.round(n))

export class LiveGlass extends Container {
  constructor(options) {
    Container.pageSnapshot = {}
    super(options)
    this.look = { blur: 1.6, edge: .16, edgeAt: .075, rim: .04, rimAt: .35, corner: 0, ripple: .02, tint: .05 }
    this.center = { x: 0, y: 0 }
    this.box = [0, 0]
  }
  initWebGL() {}
  getPosition() { return this.center || { x: 0, y: 0 } }

  // Размер берём из вёрстки
  updateSizeFromDOM() {
    if (!this.element.isConnected) return
    const w = this.element.offsetWidth, h = this.element.offsetHeight
    if (!w || (w === this.width && h === this.height)) return
    this.width = w; this.height = h
    this.borderRadius = this.type === 'circle' ? w / 2 : this.type === 'pill' ? h / 2 : this.borderRadius
    this.element.style.borderRadius = this.canvas.style.borderRadius = this.borderRadius + 'px'
    this.canvas.width = px(w); this.canvas.height = px(h)
    if (this.gl_refs.gl) this.tune()
  }

  // Прогон по картинке в сотни выборок на точку для живого кадра слишком дорог: те же формулы, реже шаг
  compileShader(gl, type, source) {
    if (type === gl.FRAGMENT_SHADER) source = source
      .replace('for(float x = 0.0; x < 1.0; x += 0.05)', 'for(float x = 0.1; x < 1.0; x += 0.2)')
      .replace('yOffset = -5.0; yOffset <= 5.0; yOffset += 1.0', 'yOffset = -4.0; yOffset <= 4.0; yOffset += 4.0')
      .replaceAll('i <= 6.0; i += 1.0', 'i <= 6.0; i += 2.0')
      .replaceAll('j <= 6.0; j += 1.0', 'j <= 6.0; j += 2.0')
      .replace('textureCoord += totalRefraction;', 'textureCoord -= totalRefraction * vec2(u_textureSize.y / u_textureSize.x, 1.0);      // к середине: у кромки видно то, что под стеклом, а не выше него')
      .replace('gl_FragColor = vec4(color.rgb, mask);', 'gl_FragColor = vec4(color.rgb * mask, mask);')
    return super.compileShader(gl, type, source)
  }

  tune() {
    const r = this.gl_refs, gl = r.gl, l = this.look
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.uniform2f(r.resolutionLoc, this.canvas.width, this.canvas.height)
    gl.uniform1f(r.borderRadiusLoc, this.borderRadius)
    gl.uniform2f(r.textureSizeLoc, this.box[0], this.box[1])
    gl.uniform1f(r.blurRadiusLoc, l.blur)
    gl.uniform1f(r.edgeIntensityLoc, l.edge); gl.uniform1f(r.rimIntensityLoc, l.rim)
    gl.uniform1f(r.cornerBoostLoc, l.corner); gl.uniform1f(r.rippleEffectLoc, l.ripple)
    gl.uniform1f(r.edgeDistanceLoc, l.edgeAt); gl.uniform1f(r.rimDistanceLoc, l.rimAt)
    gl.uniform1f(r.tintOpacityLoc, l.tint)
  }

  // source — картинка куска экрана вокруг стекла, boxW и boxH — его размер в точках страницы
  paint(source, boxW, boxH, cx, cy) {
    if (!this.width || !this.gl) return
    const resized = this.box[0] !== boxW || this.box[1] !== boxH
    this.box = [boxW, boxH]
    this.center = { x: cx, y: cy }
    if (!this.webglInitialized) { this.setupShader(source); this.webglInitialized = true; this.tune() }
    else {
      const gl = this.gl_refs.gl
      if (resized) this.tune()
      gl.bindTexture(gl.TEXTURE_2D, this.gl_refs.texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    }
    this.render()
  }
}
