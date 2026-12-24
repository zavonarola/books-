// Свет, отражения и мягкая тень книг на стене
const T = window.THREE

export function makeRig(gl, scene, sharp = 2048) {
  // Лампа стоит близко, поэтому свет заметно спадает от верхнего угла книги к нижнему
  const key = new T.SpotLight('#fff1dd', 1, 0, .62, .5, 2)
  key.castShadow = true; key.shadow.mapSize.set(sharp, sharp); key.shadow.bias = -.0006; key.shadow.normalBias = .015; key.shadow.radius = 4
  const glowA = new T.DirectionalLight('#fff', 1), glowB = new T.DirectionalLight('#fff', 1)
  glowA.position.set(8, -1, -3.2); glowB.position.set(-7, 3, -4)
  const day = new T.HemisphereLight('#ffffff', '#efe8dc', 0)      // ровный дневной свет для просмотра страниц
  scene.add(key, key.target, glowA, glowB, day)
  const lamp = new T.Color('#fff9f0'), noon = new T.Color('#fbfaff')

  // Комната с двумя софтбоксами, стены окрашены в цвет текущей книги: на коже появляются её рефлексы
  const room = new T.Scene(), pmrem = new T.PMREMGenerator(gl)
  const walls = new T.Mesh(new T.SphereGeometry(20, 24, 16), new T.MeshBasicMaterial({ side: T.BackSide }))
  const floor = new T.Mesh(new T.CircleGeometry(16, 32), new T.MeshBasicMaterial()); floor.rotation.x = -Math.PI / 2; floor.position.y = -9
  const box = (w, h, x, y, z, power) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color('#fff6ea').multiplyScalar(power), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m) }
  room.add(walls, floor)
  box(9, 7, -8, 9, 9, 7.5); box(2.2, 11, 13, 2, 5, 5); box(10, 3, 2, 14, -2, 3); box(5, 5, 3, 1, 17, 1.1)
  let env = null
  const a = new T.Color()

  // Тень на стене: силуэт книг со стороны лампы, размытый и спроецированный на плоскость позади
  const R = 300, target = () => new T.WebGLRenderTarget(R, R, { depthBuffer: false })
  const t1 = target(), t2 = target(), cam = new T.OrthographicCamera(-6, 6, 6, -6, .1, 90)
  const flat = new T.MeshBasicMaterial({ color: '#fff', side: T.DoubleSide })
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { map: { value: null }, step: { value: new T.Vector2() } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'varying vec2 u; uniform sampler2D map; uniform vec2 step; void main(){ float s = 0., w = 0.; for (float i = -7.; i <= 7.; i++) { float k = exp(-i * i / 22.); s += texture2D(map, u + step * i).r * k; w += k; } gl_FragColor = vec4(vec3(s / w), 1.); }',
  }))
  const quadScene = new T.Scene(), quadCam = new T.Camera(); quadScene.add(quad)
  const wall = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({
    // рисуется раньше книг и без проверки глубины, чтобы стена никогда не разрезала повёрнутую книгу
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false,
    uniforms: { map: { value: t1.texture }, view: { value: new T.Matrix4() }, tone: { value: new T.Color('#200') }, power: { value: .5 } },
    vertexShader: 'uniform mat4 view; varying vec4 p; void main(){ vec4 w = modelMatrix * vec4(position, 1.); p = view * w; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform sampler2D map; uniform vec3 tone; uniform float power; varying vec4 p; void main(){ vec2 u = p.xy / p.w * .5 + .5; float e = min(min(u.x, 1. - u.x), min(u.y, 1. - u.y)); float s = texture2D(map, u).r * smoothstep(0., .08, e); gl_FragColor = vec4(tone, power * s); }',
  }))
  wall.renderOrder = -5; wall.frustumCulled = false; scene.add(wall)
  const dir = new T.Vector3()

  return {
    key, wall,
    paint(colors) {
      a.set(colors.a)
      // стены почти нейтральные, цвет книги только подмешан: иначе светлая кожа розовеет
      walls.material.color.set('#d6cfc6').lerp(a, .1).multiplyScalar(.66); floor.material.color.set('#a39a90').lerp(a, .55).multiplyScalar(.5)
      const next = pmrem.fromScene(room, .035); scene.environment = next.texture; env?.dispose(); env = next
      glowA.color.set(colors.b); glowB.color.set(colors.a)
      wall.material.uniforms.tone.value.set(colors.deep).convertLinearToSRGB()
    },
    // mx, my: курсор от -1 до 1. Свет скользит вдоль кожи, и слепое тиснение видно по-разному
    light(mx, my, half, W, H, close, side) {
      const r = half * 1.9
      // на полке лампа справа, чтобы светилась крышка; при просмотре слева и сбоку, чтобы читалось тиснение
      key.position.set((.5 - 1.28 * close + mx * .9) * r, (.8 + my * .5) * r, r * (1.06 - .3 * close))
      const d = key.position.length(); key.position.x += side; key.target.position.x = side      // в списке книга стоит справа, лампа идёт за ней
      key.intensity = (3.55 - close * .15) * d * d; key.color.lerpColors(lamp, noon, close)
      day.intensity = close * 1.15; scene.environmentIntensity = .62 - close * .42; glowA.intensity = glowB.intensity = .9 - close * .65
      key.angle = Math.min(1.1, Math.atan(half * 1.25 / d) + .06)
      key.shadow.camera.near = d * .3; key.shadow.camera.far = d * 2.2
      wall.scale.set(W / 100 * 1.7, H / 100 * 1.7, 1)
      const w = Math.max(W, H) / 200 * 1.25
      if (cam.top !== w) { cam.left = cam.bottom = -w; cam.right = cam.top = w; cam.updateProjectionMatrix() }
      dir.set(.4 - .92 * close + mx * .16, .6 + my * .12, 1).multiplyScalar(24); cam.position.copy(dir); cam.lookAt(0, 0, 0); cam.updateMatrixWorld()
    },
    shadow(power) {
      const u = wall.material.uniforms, bg = scene.background, old = gl.getRenderTarget(), auto = gl.shadowMap.autoUpdate
      wall.visible = false; scene.overrideMaterial = flat; gl.shadowMap.autoUpdate = false
      gl.setRenderTarget(t1); gl.setClearColor(0, 0); gl.clear(); gl.render(scene, cam)
      scene.overrideMaterial = null; scene.background = bg
      const m = quad.material.uniforms
      for (const r of [1, 2.1]) {
        m.map.value = t1.texture; m.step.value.set(r / R, 0); gl.setRenderTarget(t2); gl.render(quadScene, quadCam)
        m.map.value = t2.texture; m.step.value.set(0, r / R); gl.setRenderTarget(t1); gl.render(quadScene, quadCam)
      }
      gl.setRenderTarget(old); gl.shadowMap.autoUpdate = auto; wall.visible = true
      u.view.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.power.value = power
    },
  }
}
