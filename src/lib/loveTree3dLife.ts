/**
 * 爱心树下的小生命：立体花丛、弯曲草簇、最多 3 只蝴蝶、1 只小兔子。
 * 兔子优先加载现成 GLB 模型；模型不可用时使用精修的程序化兔子兜底，
 * 保留「活动（蹦跳）/ 休息（静坐）/ 睡觉（趴下）」的行为循环。
 */

export interface LifeScenery {
  group: any
  update: (t: number) => void
  dispose: () => void
}

const GROUND_FLOWERS = 240
const GRASS_TUFTS = 220
const BUTTERFLY_COUNT = 3

/** 合并多个 BufferGeometry（position / normal / uv / index），用于组合成单个 InstancedMesh 单元 */
function mergeGeometries(THREE: any, geos: any[]): any {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (const g of geos) {
    const base = positions.length / 3
    const p = g.attributes.position
    const n = g.attributes.normal
    const u = g.attributes.uv
    for (let i = 0; i < p.count; i += 1) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i))
      normals.push(n ? n.getX(i) : 0, n ? n.getY(i) : 1, n ? n.getZ(i) : 0)
      uvs.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0)
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i += 1) indices.push(base + g.index.getX(i))
    } else {
      for (let i = 0; i < p.count; i += 1) indices.push(base + i)
    }
    g.dispose()
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  out.setIndex(indices)
  out.computeVertexNormals()
  return out
}

/** 一簇 7 片自然弯曲、由宽到尖的草叶 */
function grassTuftGeometry(THREE: any): any {
  const positions: number[] = []
  const indices: number[] = []
  const blades = 7
  const segments = 5
  for (let b = 0; b < blades; b += 1) {
    const angle = (b / blades) * Math.PI * 2 + b * 0.37
    const height = 0.32 + (b % 3) * 0.09
    const bend = 0.12 + (b % 4) * 0.05
    const baseWidth = 0.034 + (b % 2) * 0.008
    const dx = Math.cos(angle)
    const dz = Math.sin(angle)
    const px = -dz
    const pz = dx
    const start = positions.length / 3
    for (let s = 0; s <= segments; s += 1) {
      const t = s / segments
      const w = baseWidth * (1 - t * 0.94)
      const y = height * t
      const cx = dx * bend * t * t
      const cz = dz * bend * t * t
      positions.push(cx - px * w, y, cz - pz * w)
      positions.push(cx + px * w, y, cz + pz * w)
    }
    for (let s = 0; s < segments; s += 1) {
      const a = start + s * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/** 5 片微卷立体花瓣：花心略低、瓣尖上翘 */
function flowerPetalsGeometry(THREE: any): any {
  const positions: number[] = []
  const indices: number[] = []
  const petals = 5
  const segments = 4
  for (let p = 0; p < petals; p += 1) {
    const angle = (p / petals) * Math.PI * 2
    const dx = Math.cos(angle)
    const dz = Math.sin(angle)
    const px = -dz
    const pz = dx
    const start = positions.length / 3
    for (let s = 0; s <= segments; s += 1) {
      const t = s / segments
      const r = 0.025 + t * 0.145
      const w = 0.082 * Math.sin(Math.PI * (0.12 + t * 0.82))
      const y = 0.19 + Math.sin(t * Math.PI * 0.85) * 0.045
      positions.push(dx * r - px * w, y, dz * r - pz * w)
      positions.push(dx * r + px * w, y, dz * r + pz * w)
    }
    for (let s = 0; s < segments; s += 1) {
      const a = start + s * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/** 花茎 + 花托 + 花蕊，与花瓣共用实例矩阵 */
function flowerStemGeometry(THREE: any): any {
  const stem = new THREE.CylinderGeometry(0.009, 0.013, 0.19, 5)
  stem.translate(0, 0.095, 0)
  const core = new THREE.SphereGeometry(0.038, 8, 6)
  core.scale(1, 0.65, 1)
  core.translate(0, 0.2, 0)
  const leaf = new THREE.SphereGeometry(0.045, 6, 5)
  leaf.scale(1.5, 0.22, 0.6)
  leaf.rotateZ(0.5)
  leaf.translate(0.045, 0.075, 0)
  return mergeGeometries(THREE, [stem, core, leaf])
}

/** 蝴蝶前翅 + 后翅的轮廓，带柔和渐变花纹 */
function wingTexture(THREE: any, hex: number): any {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const c = new THREE.Color(hex)
    const base = `#${c.getHexString()}`
    const light = `#${c.clone().lerp(new THREE.Color(0xffffff), 0.45).getHexString()}`
    const deep = `#${c.clone().lerp(new THREE.Color(0x4a2c5a), 0.35).getHexString()}`
    const grad = ctx.createLinearGradient(0, 64, 128, 32)
    grad.addColorStop(0, light)
    grad.addColorStop(0.55, base)
    grad.addColorStop(1, deep)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 128, 128)
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    for (const [x, y, r] of [[38, 42, 10], [70, 30, 8], [92, 56, 12], [50, 88, 7]]) {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.strokeStyle = 'rgba(74,44,90,0.45)'
    ctx.lineWidth = 4
    ctx.strokeRect(2, 2, 124, 124)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function wingGeometry(THREE: any): any {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.bezierCurveTo(0.18, 0.34, 0.54, 0.44, 0.62, 0.16)
  shape.bezierCurveTo(0.72, -0.06, 0.46, -0.12, 0.42, -0.22)
  shape.bezierCurveTo(0.38, -0.36, 0.1, -0.32, 0, 0)
  const geo = new THREE.ShapeGeometry(shape, 10)
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, uv.getX(i) / 0.72, (uv.getY(i) + 0.36) / 0.8)
  }
  uv.needsUpdate = true
  return geo
}

/** 精修程序化兔子：仅作 GLB 加载失败时的兜底 */
function buildProceduralRabbit(THREE: any, track: (obj: any) => any) {
  const rabbit = new THREE.Group()
  const furMat = track(new THREE.MeshStandardMaterial({ color: 0xfff7ef, roughness: 0.92 }))
  const pinkMat = track(new THREE.MeshStandardMaterial({ color: 0xffb3c6, roughness: 0.75 }))
  const eyeMat = track(new THREE.MeshStandardMaterial({ color: 0x261b22, roughness: 0.22, metalness: 0.05 }))
  const shineMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }))

  const body = new THREE.Mesh(track(new THREE.SphereGeometry(0.3, 20, 16)), furMat)
  body.scale.set(1.02, 0.88, 1.28)
  body.position.y = 0.28
  body.castShadow = true
  rabbit.add(body)

  const chest = new THREE.Mesh(track(new THREE.SphereGeometry(0.2, 16, 12)), furMat)
  chest.position.set(0, 0.3, 0.24)
  rabbit.add(chest)

  const head = new THREE.Mesh(track(new THREE.SphereGeometry(0.23, 20, 16)), furMat)
  head.position.set(0, 0.53, 0.27)
  head.castShadow = true
  rabbit.add(head)

  const ears: any[] = []
  for (const side of [-1, 1]) {
    const earPivot = new THREE.Group()
    earPivot.position.set(side * 0.105, 0.7, 0.23)
    const outer = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.058, 0.34, 6, 12)), furMat)
    outer.position.y = 0.19
    outer.rotation.z = side * -0.17
    const inner = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.033, 0.26, 5, 10)), pinkMat)
    inner.position.set(0, 0.19, 0.038)
    inner.rotation.z = side * -0.17
    earPivot.add(outer, inner)
    rabbit.add(earPivot)
    ears.push(earPivot)

    const cheek = new THREE.Mesh(track(new THREE.SphereGeometry(0.07, 10, 8)), pinkMat)
    cheek.scale.set(1, 0.6, 0.35)
    cheek.position.set(side * 0.155, 0.49, 0.42)
    rabbit.add(cheek)

    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.032, 12, 10)), eyeMat)
    eye.position.set(side * 0.1, 0.56, 0.47)
    rabbit.add(eye)
    const shine = new THREE.Mesh(track(new THREE.SphereGeometry(0.011, 6, 6)), shineMat)
    shine.position.set(side * 0.09, 0.573, 0.498)
    rabbit.add(shine)

    const foot = new THREE.Mesh(track(new THREE.SphereGeometry(0.095, 12, 10)), furMat)
    foot.scale.set(0.85, 0.52, 1.5)
    foot.position.set(side * 0.17, 0.065, 0.24)
    rabbit.add(foot)
    const pad = new THREE.Mesh(track(new THREE.SphereGeometry(0.045, 8, 8)), pinkMat)
    pad.scale.set(0.9, 0.35, 1.1)
    pad.position.set(side * 0.17, 0.03, 0.33)
    rabbit.add(pad)

    const paw = new THREE.Mesh(track(new THREE.SphereGeometry(0.07, 10, 8)), furMat)
    paw.scale.set(0.85, 1.1, 0.7)
    paw.position.set(side * 0.18, 0.24, 0.38)
    rabbit.add(paw)
  }

  const nose = new THREE.Mesh(track(new THREE.SphereGeometry(0.03, 10, 8)), pinkMat)
  nose.scale.set(1.15, 0.8, 0.8)
  nose.position.set(0, 0.49, 0.5)
  rabbit.add(nose)

  const tail = new THREE.Group()
  tail.position.set(0, 0.31, -0.37)
  for (const [x, y, z, r] of [[0, 0, 0, 0.11], [0.05, 0.03, -0.02, 0.065], [-0.05, 0.02, -0.02, 0.06], [0, 0.07, -0.01, 0.06]]) {
    const puff = new THREE.Mesh(track(new THREE.SphereGeometry(r, 10, 8)), furMat)
    puff.position.set(x, y, z)
    tail.add(puff)
  }
  rabbit.add(tail)

  return { rabbit, body, head, ears }
}

export function createLifeScenery(
  THREE: any,
  loadRabbitModel?: () => Promise<any | null>,
  rabbitUrls: string[] = []
): LifeScenery {
  const group = new THREE.Group()
  const disposables: any[] = []
  const track = (obj: any) => {
    disposables.push(obj)
    return obj
  }
  const dummy = new THREE.Object3D()
  const color = new THREE.Color()

  // 草簇：每株 7 片弯曲渐变草叶，围绕树下自然分布
  const grassGeo = track(grassTuftGeometry(THREE))
  const grassMat = track(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, side: THREE.DoubleSide })
  )
  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_TUFTS)
  grassMesh.castShadow = true
  const grassColors = [0x4ade80, 0x22c55e, 0x86efac, 0x16a34a, 0x65a30d]
  for (let i = 0; i < GRASS_TUFTS; i += 1) {
    const angle = Math.random() * Math.PI * 2
    const radius = 1.8 + Math.random() * 5.4
    dummy.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius)
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0)
    dummy.scale.setScalar(0.7 + Math.random() * 0.85)
    dummy.updateMatrix()
    grassMesh.setMatrixAt(i, dummy.matrix)
    color.setHex(grassColors[Math.floor(Math.random() * grassColors.length)])
    grassMesh.setColorAt(i, color)
  }
  grassMesh.instanceMatrix.needsUpdate = true
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true
  group.add(grassMesh)

  // 立体小花：花瓣与花茎花蕊分两层 InstancedMesh，共用同一组变换
  const petalGeo = track(flowerPetalsGeometry(THREE))
  const petalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x3b2233,
      emissiveIntensity: 0.18,
      roughness: 0.52,
      side: THREE.DoubleSide,
    })
  )
  const petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, GROUND_FLOWERS)
  const stemGeo = track(flowerStemGeometry(THREE))
  const stemMat = track(new THREE.MeshStandardMaterial({ color: 0x5ea35a, roughness: 0.82 }))
  const stemMesh = new THREE.InstancedMesh(stemGeo, stemMat, GROUND_FLOWERS)
  const coreMat = track(
    new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xffb703, emissiveIntensity: 0.35, roughness: 0.5 })
  )
  const coreGeo = track(new THREE.SphereGeometry(0.032, 8, 6))
  coreGeo.scale(1, 0.6, 1)
  coreGeo.translate(0, 0.2, 0)
  const coreMesh = new THREE.InstancedMesh(coreGeo, coreMat, GROUND_FLOWERS)
  const flowerColors = [0xff8fb3, 0xffd166, 0xffffff, 0xd8b4fe, 0xffb4a2, 0xf9a8d4, 0xfde68a]
  for (let i = 0; i < GROUND_FLOWERS; i += 1) {
    const angle = Math.random() * Math.PI * 2
    const radius = 1.65 + Math.random() * 5.4
    dummy.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius)
    dummy.rotation.set((Math.random() - 0.5) * 0.16, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.16)
    dummy.scale.setScalar(0.75 + Math.random() * 0.7)
    dummy.updateMatrix()
    petalMesh.setMatrixAt(i, dummy.matrix)
    stemMesh.setMatrixAt(i, dummy.matrix)
    coreMesh.setMatrixAt(i, dummy.matrix)
    color.setHex(flowerColors[Math.floor(Math.random() * flowerColors.length)])
    petalMesh.setColorAt(i, color)
  }
  for (const mesh of [petalMesh, stemMesh, coreMesh]) {
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    group.add(mesh)
  }

  // 最多 3 只蝴蝶：前/后翅、渐变花纹、分节身体与触角
  const leftWingGeo = track(wingGeometry(THREE))
  const rightWingGeo = track(wingGeometry(THREE))
  rightWingGeo.scale(-1, 1, 1)
  const butterflyColors = [0xff8fb3, 0xc4b5fd, 0xffd166]
  const butterflies: any[] = []

  for (let i = 0; i < BUTTERFLY_COUNT; i += 1) {
    const root = new THREE.Group()
    const wingTex = track(wingTexture(THREE, butterflyColors[i]))
    const wingMat = track(
      new THREE.MeshStandardMaterial({
        map: wingTex,
        color: 0xffffff,
        emissive: butterflyColors[i],
        emissiveIntensity: 0.22,
        roughness: 0.42,
        side: THREE.DoubleSide,
      })
    )
    const left = new THREE.Group()
    const right = new THREE.Group()
    const leftMain = new THREE.Mesh(leftWingGeo, wingMat)
    const rightMain = new THREE.Mesh(rightWingGeo, wingMat)
    const leftHind = new THREE.Mesh(leftWingGeo, wingMat)
    leftHind.scale.setScalar(0.58)
    leftHind.rotation.z = -0.95
    const rightHind = new THREE.Mesh(rightWingGeo, wingMat)
    rightHind.scale.setScalar(0.58)
    rightHind.rotation.z = -0.95
    left.add(leftMain, leftHind)
    right.add(rightMain, rightHind)
    root.add(left, right)

    const body = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.022, 0.17, 5, 8)),
      track(new THREE.MeshStandardMaterial({ color: 0x4a2c2a, roughness: 0.65 }))
    )
    body.rotation.x = Math.PI / 2
    root.add(body)
    for (const side of [-1, 1]) {
      const antenna = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.004, 0.006, 0.14, 4)),
        track(new THREE.MeshStandardMaterial({ color: 0x4a2c2a, roughness: 0.7 }))
      )
      antenna.position.set(side * 0.028, 0.03, 0.12)
      antenna.rotation.set(0.6, 0, side * -0.35)
      root.add(antenna)
    }
    group.add(root)
    butterflies.push({
      root, left, right,
      phase: i * 2.1,
      cx: (i - 1) * 1.8,
      cz: (i % 2 === 0 ? 1 : -1) * 1.4,
      cy: 1.3 + i * 0.65,
      rx: 2.4 + i * 0.45,
      rz: 1.9 + i * 0.35,
      speed: 0.55 + i * 0.12,
    })
  }

  // 兔子：先放程序化兜底，GLB 加载成功后无缝替换
  const fallback = buildProceduralRabbit(THREE, track)
  const rabbit = new THREE.Group()
  rabbit.add(fallback.rabbit)
  group.add(rabbit)
  let bodyRef = fallback.body
  let headRef = fallback.head
  let earsRef: any[] = fallback.ears
  let glbModel: any = null
  let glbBaseScale = 1
  let disposed = false

  const loadGlbAt = (loader: any, url: string): Promise<any> =>
    new Promise((resolve, reject) => {
      let settled = false
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true
          reject(new Error(`加载超时: ${url}`))
        }
      }, 25000)
      loader.load(
        url,
        (gltf: any) => {
          if (settled) return
          settled = true
          window.clearTimeout(timer)
          resolve(gltf)
        },
        undefined,
        (error: unknown) => {
          if (settled) return
          settled = true
          window.clearTimeout(timer)
          reject(error)
        }
      )
    })

  if (loadRabbitModel && rabbitUrls.length > 0) {
    loadRabbitModel()
      .then(async (GLTFLoader) => {
        if (disposed || !GLTFLoader) return
        const loader = new GLTFLoader()
        for (const url of rabbitUrls) {
          if (disposed) return
          try {
            const gltf = await loadGlbAt(loader, url)
            if (disposed) return
            const model = gltf.scene
            const box = new THREE.Box3().setFromObject(model)
            const size = new THREE.Vector3()
            const center = new THREE.Vector3()
            box.getSize(size)
            box.getCenter(center)
            const targetHeight = 0.85
            const scale = size.y > 0.001 ? targetHeight / size.y : 1
            model.scale.setScalar(scale)
            model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale)
            model.traverse((obj: any) => {
              if (obj.isMesh) {
                obj.castShadow = true
                obj.receiveShadow = true
              }
            })
            rabbit.remove(fallback.rabbit)
            glbModel = model
            glbBaseScale = scale
            rabbit.add(model)
            bodyRef = null
            headRef = null
            earsRef = []
            group.userData.rabbitModel = 'glb'
            console.info('[爱心树] 可爱兔子 GLB 模型已启用', url)
            return
          } catch (error) {
            console.warn('[爱心树] 兔子 GLB 加载失败，尝试下一个路径', url, error)
          }
        }
        group.userData.rabbitModel = 'procedural'
      })
      .catch((error: unknown) => {
        console.warn('[爱心树] 兔子 GLTFLoader 不可用，使用程序化兔子', error)
        group.userData.rabbitModel = 'procedural'
      })
  }

  // 行为循环：活动（蹦跳）→ 休息（静坐）→ 睡觉（趴下）
  const cycle = 30
  const update = (t: number) => {
    const p = t % cycle
    const roaming = p < 14
    const sleeping = p >= 21
    const angle = t * 0.16
    const radius = 3.2 + Math.sin(t * 0.24) * 0.7
    const x = roaming ? Math.cos(angle) * radius : 2.6
    const z = roaming ? Math.sin(angle) * radius : -1.8
    const hop = roaming ? Math.abs(Math.sin(t * 3.4)) * 0.16 : 0
    rabbit.position.set(x, hop, z)
    rabbit.rotation.y = roaming ? Math.atan2(Math.cos(angle), -Math.sin(angle)) : -0.6

    if (bodyRef) {
      const breath = sleeping ? 0.015 * Math.sin(t * 1.3) : 0.008 * Math.sin(t * 2.4)
      bodyRef.scale.set(1 + breath, (sleeping ? 0.62 : 0.88) + breath, 1.28)
      if (headRef) headRef.position.y = sleeping ? 0.34 : 0.53
      earsRef.forEach((ear, i) => {
        ear.rotation.x = sleeping ? 1.15 : roaming ? -0.12 + Math.sin(t * 3.4 + i) * 0.12 : 0.05
      })
    } else if (glbModel) {
      // GLB 模型无骨骼动画时，用整体姿态近似三种状态
      const breath = sleeping ? 0.02 * Math.sin(t * 1.3) : 0.008 * Math.sin(t * 2.2)
      glbModel.scale.y = glbBaseScale * (sleeping ? 0.74 : 1) * (1 + breath)
      glbModel.rotation.z = sleeping ? 0.32 : 0
      glbModel.rotation.x = roaming ? Math.sin(t * 3.4) * 0.06 : 0
    }

    butterflies.forEach((b) => {
      const bx = b.cx + Math.sin(t * b.speed + b.phase) * b.rx
      const bz = b.cz + Math.cos(t * b.speed * 0.8 + b.phase) * b.rz
      const by = b.cy + Math.sin(t * b.speed * 1.7 + b.phase) * 0.42
      b.root.position.set(bx, by, bz)
      b.root.rotation.y = t * b.speed + b.phase
      const flap = Math.sin(t * 15 + b.phase) * 0.95
      b.left.rotation.y = flap
      b.right.rotation.y = -flap
    })
  }

  return {
    group,
    update,
    dispose: () => {
      disposed = true
      disposables.forEach((d) => d.dispose?.())
    },
  }
}
