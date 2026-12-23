/**
 * 爱心树下的小生命：多色小花、草丛、最多 3 只蝴蝶、1 只在草丛活动/休息/睡觉的小兔子。
 * 全部用 Three.js 基础几何程序化拼出，不依赖外部模型文件。
 */

export interface LifeScenery {
  group: any
  update: (t: number) => void
  dispose: () => void
}

const GROUND_FLOWERS = 260
const GRASS_TUFTS = 200
const BUTTERFLY_COUNT = 3

function wingGeometry(THREE: any): any {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.bezierCurveTo(0.28, 0.34, 0.58, 0.26, 0.46, 0.02)
  shape.bezierCurveTo(0.58, -0.24, 0.24, -0.3, 0, 0)
  return new THREE.ShapeGeometry(shape, 8)
}

function smallFlowerGeometry(THREE: any): any {
  const shape = new THREE.Shape()
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2
    const r = i % 2 === 0 ? 0.12 : 0.05
    const x = Math.cos(angle) * r
    const y = Math.sin(angle) * r
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  return new THREE.ShapeGeometry(shape)
}

export function createLifeScenery(THREE: any): LifeScenery {
  const group = new THREE.Group()
  const disposables: any[] = []
  const track = (obj: any) => {
    disposables.push(obj)
    return obj
  }
  const dummy = new THREE.Object3D()
  const color = new THREE.Color()

  // 草丛：细长三角草叶，围绕树下不规则分布
  const grassGeo = track(new THREE.ConeGeometry(0.045, 0.36, 3))
  const grassMat = track(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide })
  )
  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_TUFTS)
  const grassColors = [0x4ade80, 0x22c55e, 0x86efac, 0x16a34a]
  for (let i = 0; i < GRASS_TUFTS; i += 1) {
    const angle = Math.random() * Math.PI * 2
    const radius = 1.9 + Math.random() * 5.2
    dummy.position.set(Math.cos(angle) * radius, 0.17, Math.sin(angle) * radius)
    dummy.rotation.set((Math.random() - 0.5) * 0.35, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.35)
    dummy.scale.setScalar(0.65 + Math.random() * 0.8)
    dummy.updateMatrix()
    grassMesh.setMatrixAt(i, dummy.matrix)
    color.setHex(grassColors[Math.floor(Math.random() * grassColors.length)])
    grassMesh.setColorAt(i, color)
  }
  grassMesh.instanceMatrix.needsUpdate = true
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true
  group.add(grassMesh)

  // 树下多色小花：粉 / 黄 / 白 / 淡紫 / 珊瑚，朝上微微倾斜
  const flowerGeo = track(smallFlowerGeometry(THREE))
  const flowerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x3b2233,
      emissiveIntensity: 0.25,
      roughness: 0.55,
      side: THREE.DoubleSide,
    })
  )
  const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, GROUND_FLOWERS)
  const flowerColors = [0xff8fb3, 0xffd166, 0xffffff, 0xd8b4fe, 0xffb4a2, 0xf9a8d4, 0xfde68a]
  for (let i = 0; i < GROUND_FLOWERS; i += 1) {
    const angle = Math.random() * Math.PI * 2
    const radius = 1.7 + Math.random() * 5.4
    dummy.position.set(Math.cos(angle) * radius, 0.06 + Math.random() * 0.1, Math.sin(angle) * radius)
    dummy.rotation.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.4, Math.random() * Math.PI * 2, 0)
    dummy.scale.setScalar(0.7 + Math.random() * 0.7)
    dummy.updateMatrix()
    flowerMesh.setMatrixAt(i, dummy.matrix)
    color.setHex(flowerColors[Math.floor(Math.random() * flowerColors.length)])
    flowerMesh.setColorAt(i, color)
  }
  flowerMesh.instanceMatrix.needsUpdate = true
  if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true
  group.add(flowerMesh)

  // 最多 3 只蝴蝶：翅膀扑动 + 绕树飞舞
  const leftWingGeo = track(wingGeometry(THREE))
  const rightWingGeo = track(wingGeometry(THREE))
  rightWingGeo.scale(-1, 1, 1)
  const butterflyColors = [0xff8fb3, 0xc4b5fd, 0xffd166]
  const butterflies: { root: any; left: any; right: any; phase: number; cx: number; cz: number; cy: number; rx: number; rz: number; speed: number }[] = []

  for (let i = 0; i < BUTTERFLY_COUNT; i += 1) {
    const root = new THREE.Group()
    const wingMat = track(
      new THREE.MeshStandardMaterial({
        color: butterflyColors[i],
        emissive: butterflyColors[i],
        emissiveIntensity: 0.35,
        roughness: 0.45,
        side: THREE.DoubleSide,
      })
    )
    const left = new THREE.Mesh(leftWingGeo, wingMat)
    const right = new THREE.Mesh(rightWingGeo, wingMat)
    root.add(left, right)
    const body = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.025, 0.16, 4, 6)),
      track(new THREE.MeshStandardMaterial({ color: 0x4a2c2a, roughness: 0.7 }))
    )
    body.rotation.x = Math.PI / 2
    root.add(body)
    group.add(root)
    butterflies.push({
      root,
      left,
      right,
      phase: i * 2.1,
      cx: (i - 1) * 1.8,
      cz: (i % 2 === 0 ? 1 : -1) * 1.4,
      cy: 1.3 + i * 0.65,
      rx: 2.4 + i * 0.45,
      rz: 1.9 + i * 0.35,
      speed: 0.55 + i * 0.12,
    })
  }

  // 1 只小兔子：身体 / 头 / 长耳 / 眼睛 / 鼻子 / 尾巴，全部基础几何
  const rabbit = new THREE.Group()
  const furMat = track(new THREE.MeshStandardMaterial({ color: 0xfff8f0, roughness: 0.9 }))
  const pinkMat = track(new THREE.MeshStandardMaterial({ color: 0xffb6c7, roughness: 0.8 }))
  const eyeMat = track(new THREE.MeshStandardMaterial({ color: 0x2b1d1d, roughness: 0.4 }))

  const body = new THREE.Mesh(track(new THREE.SphereGeometry(0.3, 14, 12)), furMat)
  body.scale.set(1, 0.85, 1.25)
  body.position.y = 0.26
  body.castShadow = true
  rabbit.add(body)

  const head = new THREE.Mesh(track(new THREE.SphereGeometry(0.22, 14, 12)), furMat)
  head.position.set(0, 0.48, 0.28)
  head.castShadow = true
  rabbit.add(head)

  const ears: any[] = []
  for (const side of [-1, 1]) {
    const earPivot = new THREE.Group()
    earPivot.position.set(side * 0.1, 0.64, 0.24)
    const outer = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.055, 0.32, 4, 8)), furMat)
    outer.position.y = 0.18
    outer.rotation.z = side * -0.16
    const inner = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.03, 0.24, 4, 8)), pinkMat)
    inner.position.set(0, 0.18, 0.035)
    inner.rotation.z = side * -0.16
    earPivot.add(outer, inner)
    rabbit.add(earPivot)
    ears.push(earPivot)

    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.028, 8, 8)), eyeMat)
    eye.position.set(side * 0.095, 0.52, 0.47)
    rabbit.add(eye)
  }

  const nose = new THREE.Mesh(track(new THREE.SphereGeometry(0.028, 8, 8)), pinkMat)
  nose.position.set(0, 0.44, 0.49)
  rabbit.add(nose)

  const tail = new THREE.Mesh(track(new THREE.SphereGeometry(0.1, 10, 10)), furMat)
  tail.position.set(0, 0.28, -0.36)
  rabbit.add(tail)

  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(track(new THREE.SphereGeometry(0.085, 8, 8)), furMat)
    foot.scale.set(0.8, 0.55, 1.4)
    foot.position.set(side * 0.16, 0.06, 0.2)
    rabbit.add(foot)
  }
  group.add(rabbit)

  // 行为循环：活动（蹦跳）→ 休息（静坐）→ 睡觉（趴下、耳朵垂下）
  const cycle = 30
  const update = (t: number) => {
    const p = t % cycle
    const roaming = p < 14
    const sleeping = p >= 21
    const angle = t * 0.16
    const radius = 3.2 + Math.sin(t * 0.24) * 0.7
    const x = roaming ? Math.cos(angle) * radius : Math.cos(angle) * 0 + 2.6
    const z = roaming ? Math.sin(angle) * radius : -1.8
    const hop = roaming ? Math.abs(Math.sin(t * 3.4)) * 0.16 : 0
    rabbit.position.set(x, hop, z)
    if (roaming) {
      rabbit.rotation.y = Math.atan2(Math.cos(angle), -Math.sin(angle))
    } else {
      rabbit.rotation.y = -0.6
    }
    // 睡觉时身体压低、耳朵放平；休息时轻微呼吸
    const breath = sleeping ? 0.015 * Math.sin(t * 1.3) : 0.008 * Math.sin(t * 2.4)
    body.scale.set(1 + breath, (sleeping ? 0.62 : 0.85) + breath, 1.28)
    head.position.y = sleeping ? 0.34 : 0.48
    ears.forEach((ear, i) => {
      ear.rotation.x = sleeping ? 1.15 : roaming ? -0.12 + Math.sin(t * 3.4 + i) * 0.12 : 0.05
    })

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
    dispose: () => disposables.forEach((d) => d.dispose?.()),
  }
}
