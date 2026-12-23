/**
 * 3D 爱心树：Three.js 通过 CDN 动态加载，含程序化分形树干、InstancedMesh 树叶/立体爱心/花朵、
 * UnrealBloomPass 粉光辉光、OrbitControls 触屏旋转、多天气背景，以及树下花草、蝴蝶与小兔子。
 * 加载失败时上层组件会回退到原本的 SVG 树，不影响任何功能。
 */
import { createLifeScenery } from './loveTree3dLife'

export type WeatherId = 'night' | 'sunny' | 'rain' | 'snow' | 'storm'

export interface WeatherPreset {
  id: WeatherId
  label: string
  icon: string
  top: string
  bottom: string
  ambient: number
  sun: string
  sunIntensity: number
  bloom: number
  stars: boolean
}

export const WEATHER_PRESETS: WeatherPreset[] = [
  { id: 'night', label: '夜空', icon: '🌙', top: '#0b1026', bottom: '#3b1d4a', ambient: 0.55, sun: '#ffc8e4', sunIntensity: 1.5, bloom: 0.95, stars: true },
  { id: 'sunny', label: '晴天', icon: '☀️', top: '#5bb8f5', bottom: '#ffe2c6', ambient: 0.85, sun: '#fff2d6', sunIntensity: 2.0, bloom: 0.42, stars: false },
  { id: 'rain', label: '雨天', icon: '🌧️', top: '#334155', bottom: '#7c8ba1', ambient: 0.65, sun: '#dbeafe', sunIntensity: 1.1, bloom: 0.5, stars: false },
  { id: 'snow', label: '雪天', icon: '❄️', top: '#7c9bc4', bottom: '#eef2ff', ambient: 0.8, sun: '#ffffff', sunIntensity: 1.5, bloom: 0.55, stars: false },
  { id: 'storm', label: '风暴', icon: '⛈️', top: '#1b1730', bottom: '#4c3a5e', ambient: 0.45, sun: '#e9d5ff', sunIntensity: 0.9, bloom: 0.65, stars: false },
]

export interface TreeGrowth {
  size: number
  canopy: number
  dormant: boolean
  seed: boolean
}

export interface ThreeModules {
  THREE: any
  OrbitControls: any
  EffectComposer: any
  RenderPass: any
  UnrealBloomPass: any
}

export interface LoveTree3DHandle {
  setWeather: (id: WeatherId) => void
  setGrowth: (growth: TreeGrowth) => void
  destroy: () => void
}

const CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0'
let cached: Promise<ThreeModules> | null = null
let gltfLoaderCached: Promise<any | null> | null = null

/** 用变量形式的动态 import，绕过 Vite 的静态分析，交给浏览器 importmap 解析 */
function loadModule(url: string): Promise<any> {
  const specifier = url
  return import(/* @vite-ignore */ specifier)
}

/** GLTFLoader 单独容错加载，失败只影响兔子模型，不让整棵 3D 树回退 */
export function loadRabbitModel(): Promise<any | null> {
  if (!gltfLoaderCached) {
    gltfLoaderCached = loadModule(`${CDN}/examples/jsm/loaders/GLTFLoader.js`)
      .then((m) => m.GLTFLoader)
      .catch(() => null)
  }
  return gltfLoaderCached
}

export function loadThreeModules(): Promise<ThreeModules> {
  if (!cached) {
    cached = Promise.all([
      loadModule(`${CDN}/build/three.module.js`),
      loadModule(`${CDN}/examples/jsm/controls/OrbitControls.js`),
      loadModule(`${CDN}/examples/jsm/postprocessing/EffectComposer.js`),
      loadModule(`${CDN}/examples/jsm/postprocessing/RenderPass.js`),
      loadModule(`${CDN}/examples/jsm/postprocessing/UnrealBloomPass.js`),
    ]).then(([THREE, controls, composer, renderPass, bloomPass]) => ({
      THREE,
      OrbitControls: controls.OrbitControls,
      EffectComposer: composer.EffectComposer,
      RenderPass: renderPass.RenderPass,
      UnrealBloomPass: bloomPass.UnrealBloomPass,
    }))
  }
  return cached
}

/** 3D 心形隐式曲面内部判定（z 为竖直方向） */
function insideHeart(x: number, y: number, z: number): boolean {
  const a = x * x + 2.25 * y * y + z * z - 1
  return a * a * a - x * x * z * z * z - 0.1125 * y * y * z * z * z <= 0
}

const LEAVES_MAX = 5200
const HEARTS_MAX = 180
const FLOWERS_MAX = 720
const SPARKLES_MAX = 220
const WEATHER_PARTICLES = 460
const CROWN_Y = 3.9
const CROWN_SCALE = 2.1

function makeBarkTexture(THREE: any): any {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const base = ctx.createLinearGradient(0, 0, 512, 0)
    base.addColorStop(0, '#5d3c2b')
    base.addColorStop(0.5, '#78513a')
    base.addColorStop(1, '#5d3c2b')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, 512, 512)
    // 细密纵向木纤维
    for (let i = 0; i < 520; i += 1) {
      const x = Math.random() * 512
      const w = 0.6 + Math.random() * 2.4
      ctx.fillStyle = Math.random() > 0.48 ? 'rgba(38,22,14,0.32)' : 'rgba(198,158,118,0.24)'
      ctx.fillRect(x, 0, w, 512)
    }
    // 深浅交错的树皮纵裂沟壑，带亮边高光
    for (let i = 0; i < 150; i += 1) {
      const x = Math.random() * 512
      const y = Math.random() * 512
      const len = 40 + Math.random() * 140
      ctx.strokeStyle = 'rgba(28,15,10,0.52)'
      ctx.lineWidth = 1 + Math.random() * 2.6
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x + 7, y + len * 0.3, x - 8, y + len * 0.7, x + (Math.random() - 0.5) * 10, y + len)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(208,170,132,0.22)'
      ctx.lineWidth = 0.8
      ctx.beginPath()
      ctx.moveTo(x + 2.5, y)
      ctx.bezierCurveTo(x + 9.5, y + len * 0.3, x - 5.5, y + len * 0.7, x + 2.5, y + len)
      ctx.stroke()
    }
    // 横向皮孔
    for (let i = 0; i < 160; i += 1) {
      ctx.fillStyle = 'rgba(42,24,16,0.35)'
      ctx.beginPath()
      ctx.ellipse(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 5, 0.8 + Math.random() * 1.4, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    // 少量苔藓斑驳
    for (let i = 0; i < 26; i += 1) {
      ctx.fillStyle = 'rgba(96,132,78,0.16)'
      ctx.beginPath()
      ctx.ellipse(Math.random() * 512, Math.random() * 512, 6 + Math.random() * 16, 10 + Math.random() * 24, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(1, 2)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function makeGroundTexture(THREE: any): any {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#d6e3cf'
    ctx.fillRect(0, 0, 512, 512)
    const glow = ctx.createRadialGradient(256, 256, 24, 256, 256, 256)
    glow.addColorStop(0, 'rgba(255,255,255,0.25)')
    glow.addColorStop(1, 'rgba(60,88,62,0.34)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 3600; i += 1) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(78,124,74,0.2)' : 'rgba(236,248,224,0.16)'
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 2 + Math.random() * 6)
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(3, 3)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** 真实叶片：带叶柄、尖头、微卷的柳叶形，中脉折角与纵向拱起让每片叶有独立受光面 */
function leafGeometry(THREE: any): any {
  const shape = new THREE.Shape()
  shape.moveTo(0, -0.27)
  shape.bezierCurveTo(0.035, -0.24, 0.04, -0.19, 0.055, -0.16)
  shape.bezierCurveTo(0.19, -0.04, 0.2, 0.16, 0, 0.33)
  shape.bezierCurveTo(-0.2, 0.16, -0.19, -0.04, -0.055, -0.16)
  shape.bezierCurveTo(-0.04, -0.19, -0.035, -0.24, 0, -0.27)
  const geo = new THREE.ShapeGeometry(shape, 10)
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    // 沿中脉 V 形折起 + 叶尖轻微下垂，形成立体叶面
    const fold = -Math.abs(x) * 0.52
    const arch = Math.sin(((y + 0.27) / 0.6) * Math.PI) * 0.045
    pos.setZ(i, fold + arch)
  }
  pos.needsUpdate = true
  geo.computeVertexNormals()
  return geo
}

/** 立体爱心：带厚度与倒角，作为树冠上稀疏点缀的爱心挂饰 */
function heart3DGeometry(THREE: any): any {
  const shape = new THREE.Shape()
  shape.moveTo(0, -0.28)
  shape.bezierCurveTo(-0.42, 0.04, -0.46, 0.42, -0.2, 0.48)
  shape.bezierCurveTo(-0.05, 0.5, 0, 0.36, 0, 0.3)
  shape.bezierCurveTo(0, 0.36, 0.05, 0.5, 0.2, 0.48)
  shape.bezierCurveTo(0.46, 0.42, 0.42, 0.04, 0, -0.28)
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
    curveSegments: 8,
  })
}

/** 立体 5 瓣小花：花瓣带弧度与卷边，中心微微拱起，比平面星形更有层次 */
function flowerGeometry(THREE: any): any {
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
      const r = 0.02 + t * 0.16
      const w = 0.09 * Math.sin(Math.PI * (0.12 + t * 0.84))
      const y = Math.sin(t * Math.PI * 0.85) * 0.055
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

/** 沿曲线生成由粗到细、自然弯曲的枝干，替代拼接圆柱 */
function taperedBranchGeometry(THREE: any, points: any[], rStart: number, rEnd: number, radial: number): any {
  const curve = new THREE.CatmullRomCurve3(points)
  const tubular = Math.max(6, points.length * 4)
  const frames = curve.computeFrenetFrames(tubular, false)
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (let i = 0; i <= tubular; i += 1) {
    const t = i / tubular
    const center = curve.getPointAt(t)
    const N = frames.normals[i]
    const B = frames.binormals[i]
    const r = rStart + (rEnd - rStart) * Math.pow(t, 0.85)
    // 树干基部略微隆起，模拟根盘
    const flare = t < 0.12 ? 1 + (1 - t / 0.12) * 0.35 : 1
    for (let j = 0; j <= radial; j += 1) {
      const a = (j / radial) * Math.PI * 2
      const nx = N.x * Math.cos(a) + B.x * Math.sin(a)
      const ny = N.y * Math.cos(a) + B.y * Math.sin(a)
      const nz = N.z * Math.cos(a) + B.z * Math.sin(a)
      positions.push(center.x + nx * r * flare, center.y + ny * r * flare, center.z + nz * r * flare)
      normals.push(nx, ny, nz)
      uvs.push(j / radial, t * 2)
    }
  }
  for (let i = 0; i < tubular; i += 1) {
    for (let j = 0; j < radial; j += 1) {
      const a = i * (radial + 1) + j
      const b = a + radial + 1
      indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

interface InstanceBase {
  x: number
  y: number
  z: number
  rx: number
  ry: number
  rz: number
  scale: number
  phase: number
}

function sampleHeartPoint(): [number, number, number] {
  for (let i = 0; i < 800; i += 1) {
    const x = (Math.random() * 2 - 1) * 1.3
    const y = (Math.random() * 2 - 1) * 0.82
    const z = (Math.random() * 2 - 1) * 1.3 - 0.05
    if (insideHeart(x, y, z)) {
      return [x * CROWN_SCALE, z * CROWN_SCALE + CROWN_Y, y * CROWN_SCALE]
    }
  }
  return [0, CROWN_Y, 0]
}

export function createLoveTree3D(
  host: HTMLElement,
  modules: ThreeModules,
  weather: WeatherId,
  growth: TreeGrowth
): LoveTree3DHandle {
  const { THREE, OrbitControls, EffectComposer, RenderPass, UnrealBloomPass } = modules
  const width = Math.max(host.clientWidth, 280)
  const height = Math.max(host.clientHeight, 260)

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(width, height)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.outputColorSpace = THREE.SRGBColorSpace
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 120)
  camera.position.set(0, 4, 16)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 3.6, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.06
  controls.enablePan = false
  controls.minDistance = 6.5
  controls.maxDistance = 24
  controls.minPolarAngle = Math.PI * 0.16
  controls.maxPolarAngle = Math.PI * 0.52
  controls.autoRotate = true
  controls.autoRotateSpeed = 0.45
  let userInteracted = false
  controls.addEventListener('start', () => {
    controls.autoRotate = false
    userInteracted = true
  })

  /** 按当前树高自适应取景，默认把整棵树连同草地完整放在画布中间 */
  function frameTree(g: TreeGrowth): void {
    const scale = 0.55 + g.size * 0.62
    const treeHeight = g.seed ? 2.2 : 8.4 * scale
    const targetY = g.seed ? 0.7 : treeHeight * 0.46
    const dist = Math.max(9.5, treeHeight * 1.75)
    controls.target.set(0, targetY, 0)
    camera.position.set(0, targetY + dist * 0.1, dist)
    camera.lookAt(controls.target)
    controls.maxDistance = Math.max(18, dist * 1.6)
  }

  // 渐变夜空 / 天气背景：反面球体 + 自定义着色器，随天气实时换色
  const skyUniforms = {
    topColor: { value: new THREE.Color('#0b1026') },
    bottomColor: { value: new THREE.Color('#3b1d4a') },
  }
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(60, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: 'varying vec3 vPos; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: 'uniform vec3 topColor; uniform vec3 bottomColor; varying vec3 vPos; void main(){ float h = normalize(vPos).y; gl_FragColor = vec4(mix(bottomColor, topColor, smoothstep(-0.25, 0.75, h)), 1.0); }',
    })
  )
  scene.add(sky)

  const ambient = new THREE.AmbientLight(0xffffff, 0.55)
  scene.add(ambient)
  const hemi = new THREE.HemisphereLight(0xffd6e7, 0x2a1b34, 0.55)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xffc8e4, 1.5)
  sun.position.set(6, 12, 8)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 35
  sun.shadow.camera.left = -9
  sun.shadow.camera.right = 9
  sun.shadow.camera.top = 11
  sun.shadow.camera.bottom = -5
  sun.shadow.bias = -0.0005
  scene.add(sun)
  const crownLight = new THREE.PointLight(0xff6fa8, 2.2, 14, 2)
  crownLight.position.set(0, CROWN_Y, 0)
  scene.add(crownLight)

  const groundTexture = makeGroundTexture(THREE)
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(14, 48),
    new THREE.MeshStandardMaterial({ map: groundTexture, color: 0x7d9b84, roughness: 0.95, metalness: 0 })
  )
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  // 程序化分形树干与枝条：弯曲渐细的枝干 + 根须，末端构成心形树冠骨架
  const barkTexture = makeBarkTexture(THREE)
  const barkMaterial = new THREE.MeshStandardMaterial({
    map: barkTexture,
    bumpMap: barkTexture,
    bumpScale: 0.28,
    roughness: 0.94,
    metalness: 0,
    color: 0xb98a68,
  })
  const treeGroup = new THREE.Group()
  scene.add(treeGroup)
  const life = createLifeScenery(THREE, loadRabbitModel, `${(import.meta as any).env?.BASE_URL ?? '/'}models/rabbit.glb`)
  scene.add(life.group)
  const canopyClusters: any[] = []

  function growBranch(start: any, dir: any, length: number, radius: number, depth: number): void {
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize()
    const bend = depth === 0 ? 0.12 : 0.16 + Math.random() * 0.14
    const p1 = start.clone().addScaledVector(dir, length * 0.35).addScaledVector(side, bend * 0.5)
    const p2 = start.clone().addScaledVector(dir, length * 0.72).addScaledVector(side, bend)
    const end = start.clone().addScaledVector(dir, length).addScaledVector(side, bend * 1.25)
    const rEnd = radius * 0.62
    const geo = taperedBranchGeometry(THREE, [start, p1, p2, end], radius, rEnd, depth === 0 ? 12 : 7)
    const mesh = new THREE.Mesh(geo, barkMaterial)
    mesh.castShadow = true
    mesh.receiveShadow = true
    treeGroup.add(mesh)
    if (depth >= 2) canopyClusters.push(end.clone())
    if (depth >= 3) return
    const count = depth === 0 ? 3 : depth === 1 ? 3 : 2
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + depth * 0.95 + Math.random() * 0.55
      const spread = depth === 0 ? 0.62 : 0.78
      const nextDir = new THREE.Vector3(
        dir.x * 0.42 + Math.cos(angle) * spread,
        dir.y * 0.7 + 0.3 + Math.random() * 0.22,
        dir.z * 0.42 + Math.sin(angle) * spread
      ).normalize()
      growBranch(end, nextDir, length * (0.72 + Math.random() * 0.1), rEnd, depth + 1)
    }
  }
  growBranch(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), 2.35, 0.36, 0)

  // 扎地根须：从根盘向四周舒展，消除树干插在地面上的生硬感
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2 + Math.random() * 0.4
    const reach = 0.85 + Math.random() * 0.55
    const root = taperedBranchGeometry(
      THREE,
      [
        new THREE.Vector3(0, 0.34, 0),
        new THREE.Vector3(Math.cos(angle) * reach * 0.45, 0.16, Math.sin(angle) * reach * 0.45),
        new THREE.Vector3(Math.cos(angle) * reach, 0.02, Math.sin(angle) * reach),
      ],
      0.14, 0.025, 6
    )
    const rootMesh = new THREE.Mesh(root, barkMaterial)
    rootMesh.castShadow = true
    rootMesh.receiveShadow = true
    treeGroup.add(rootMesh)
  }

  /** 枝梢簇生采样：叶片聚成一团团自然的叶簇，整体仍收束在心形树冠轮廓内 */
  function sampleCanopyPoint(): [number, number, number] {
    const c = canopyClusters[Math.floor(Math.random() * canopyClusters.length)]
    if (!c) return sampleHeartPoint()
    const g = () => Math.random() + Math.random() + Math.random() - 1.5
    let x = c.x + g() * 1.05
    let y = c.y + g() * 0.85
    let z = c.z + g() * 1.05
    for (let i = 0; i < 8; i += 1) {
      if (insideHeart(x / CROWN_SCALE, z / CROWN_SCALE, (y - CROWN_Y) / CROWN_SCALE)) {
        return [x, y, z]
      }
      x *= 0.82
      y = CROWN_Y + (y - CROWN_Y) * 0.82
      z *= 0.82
    }
    return sampleHeartPoint()
  }

  // 树叶 / 立体爱心 / 花朵：全部 InstancedMesh 批量渲染，满级 5200 + 180 + 720 实例
  const leafMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x3f7d5a,
    emissiveIntensity: 0.18,
    roughness: 0.68,
    metalness: 0,
    side: THREE.DoubleSide,
  })
  const leafMesh = new THREE.InstancedMesh(leafGeometry(THREE), leafMaterial, LEAVES_MAX)
  leafMesh.castShadow = true
  leafMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  treeGroup.add(leafMesh)

  // 立体爱心稀疏点缀：带厚度的倒角心形，在绿叶与花之间散发柔和粉光
  const heartMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xff4d8d,
    emissiveIntensity: 0.75,
    roughness: 0.32,
    metalness: 0.08,
  })
  const heartMesh = new THREE.InstancedMesh(heart3DGeometry(THREE), heartMaterial, HEARTS_MAX)
  heartMesh.castShadow = true
  heartMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  treeGroup.add(heartMesh)

  const flowerMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffd1e8,
    emissiveIntensity: 0.45,
    roughness: 0.45,
    side: THREE.DoubleSide,
  })
  const flowerMesh = new THREE.InstancedMesh(flowerGeometry(THREE), flowerMaterial, FLOWERS_MAX)
  flowerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  treeGroup.add(flowerMesh)

  // 参考蚂蚁森林山桃 / 紫薇树皮肤：以自然绿叶打底，点缀少量粉樱与立体爱心，而非整树密集红心
  const leafPalette = [0x4ade80, 0x34d399, 0x6ee7b7, 0x22c55e, 0x86efac, 0xa7f3d0, 0xf9a8d4, 0xfbcfe8]
  const heartPalette = [0xff5c95, 0xff85ad, 0xf43f72, 0xffb3c9, 0xffd1e0]
  const leafBases: InstanceBase[] = []
  const heartBases: InstanceBase[] = []
  const flowerBases: InstanceBase[] = []
  const dummy = new THREE.Object3D()
  const color = new THREE.Color()

  for (let i = 0; i < LEAVES_MAX; i += 1) {
    const [x, y, z] = sampleCanopyPoint()
    const base: InstanceBase = {
      x, y, z,
      rx: (Math.random() - 0.5) * 1.1,
      ry: Math.random() * Math.PI * 2,
      rz: (Math.random() - 0.5) * 1.2,
      scale: 0.85 + Math.random() * 0.75,
      phase: Math.random() * Math.PI * 2,
    }
    leafBases.push(base)
    dummy.position.set(x, y, z)
    dummy.rotation.set(base.rx, base.ry, base.rz)
    dummy.scale.setScalar(base.scale)
    dummy.updateMatrix()
    leafMesh.setMatrixAt(i, dummy.matrix)
    // 上冠粉樱更密、下冠深绿打底，形成自然的光照与花色层次
    const pinkChance = y > CROWN_Y + 0.15 ? 0.24 : 0.06
    const hex = Math.random() < pinkChance
      ? leafPalette[6 + Math.floor(Math.random() * 2)]
      : leafPalette[Math.floor(Math.random() * 6)]
    color.setHex(hex)
    leafMesh.setColorAt(i, color)
  }
  leafMesh.instanceMatrix.needsUpdate = true
  if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true

  for (let i = 0; i < HEARTS_MAX; i += 1) {
    const [x, y, z] = sampleCanopyPoint()
    const base: InstanceBase = {
      x: x * 1.06, y: y * 1.06, z: z * 1.06,
      rx: (Math.random() - 0.5) * 0.5,
      ry: (Math.random() - 0.5) * 0.9,
      rz: (Math.random() - 0.5) * 0.6,
      scale: 0.55 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
    }
    heartBases.push(base)
    dummy.position.set(base.x, base.y, base.z)
    dummy.rotation.set(base.rx, base.ry, base.rz)
    dummy.scale.setScalar(base.scale)
    dummy.updateMatrix()
    heartMesh.setMatrixAt(i, dummy.matrix)
    color.setHex(heartPalette[Math.floor(Math.random() * heartPalette.length)])
    heartMesh.setColorAt(i, color)
  }
  heartMesh.instanceMatrix.needsUpdate = true
  if (heartMesh.instanceColor) heartMesh.instanceColor.needsUpdate = true

  for (let i = 0; i < FLOWERS_MAX; i += 1) {
    const [x, y, z] = sampleCanopyPoint()
    const base: InstanceBase = {
      x: x * 1.04, y: y * 1.04, z: z * 1.04,
      rx: (Math.random() - 0.5) * 0.6,
      ry: Math.random() * Math.PI * 2,
      rz: 0,
      scale: 0.55 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
    }
    flowerBases.push(base)
    dummy.position.set(base.x, base.y, base.z)
    dummy.rotation.set(base.rx, base.ry, base.rz)
    dummy.scale.setScalar(base.scale)
    dummy.updateMatrix()
    flowerMesh.setMatrixAt(i, dummy.matrix)
    const flowerPalette = [0xfff5fa, 0xffd1e0, 0xffe4a3, 0xfbcfe8, 0xffffff]
    color.setHex(flowerPalette[Math.floor(Math.random() * flowerPalette.length)])
    flowerMesh.setColorAt(i, color)
  }
  flowerMesh.instanceMatrix.needsUpdate = true
  if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true

  // 星点 / 萤火：加色混合，给树冠撒一层梦幻粉光
  const sparklePositions = new Float32Array(SPARKLES_MAX * 3)
  for (let i = 0; i < SPARKLES_MAX; i += 1) {
    const [x, y, z] = sampleHeartPoint()
    sparklePositions[i * 3] = x * 1.12
    sparklePositions[i * 3 + 1] = y * 1.08 + (Math.random() - 0.5) * 0.8
    sparklePositions[i * 3 + 2] = z * 1.12
  }
  const sparkleGeo = new THREE.BufferGeometry()
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sparklePositions, 3))
  const sparkleMat = new THREE.PointsMaterial({
    color: 0xffd6e8,
    size: 0.085,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const sparkles = new THREE.Points(sparkleGeo, sparkleMat)
  treeGroup.add(sparkles)

  // 天气粒子：雨 / 雪 / 风暴共用一组 Points，按天气切换颜色与下落速度
  const weatherPositions = new Float32Array(WEATHER_PARTICLES * 3)
  for (let i = 0; i < WEATHER_PARTICLES; i += 1) {
    weatherPositions[i * 3] = (Math.random() - 0.5) * 20
    weatherPositions[i * 3 + 1] = Math.random() * 13
    weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 16
  }
  const weatherGeo = new THREE.BufferGeometry()
  weatherGeo.setAttribute('position', new THREE.BufferAttribute(weatherPositions, 3))
  const weatherMat = new THREE.PointsMaterial({
    color: 0xcbd5e1,
    size: 0.09,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  })
  const weatherPoints = new THREE.Points(weatherGeo, weatherMat)
  scene.add(weatherPoints)

  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.95, 0.55, 0.68)
  composer.addPass(bloom)

  let currentWeather: WeatherId = 'night'
  let lightning = 0

  function setWeather(id: WeatherId): void {
    const preset = WEATHER_PRESETS.find((p) => p.id === id) ?? WEATHER_PRESETS[0]
    currentWeather = preset.id
    skyUniforms.topColor.value.set(preset.top)
    skyUniforms.bottomColor.value.set(preset.bottom)
    ambient.intensity = preset.ambient
    sun.color.set(preset.sun)
    sun.intensity = preset.sunIntensity
    bloom.strength = preset.bloom
    sparkles.visible = preset.stars || preset.id === 'snow'
    weatherPoints.visible = preset.id === 'rain' || preset.id === 'snow' || preset.id === 'storm'
    weatherMat.color.set(preset.id === 'snow' ? 0xffffff : 0xbfdbfe)
    weatherMat.size = preset.id === 'snow' ? 0.14 : 0.07
    weatherMat.opacity = preset.id === 'snow' ? 0.9 : 0.55
    ground.material.color.set(preset.id === 'sunny' ? 0xa9cfa4 : 0x75917c)
    lightning = 0
  }

  function setGrowth(g: TreeGrowth): void {
    treeGroup.visible = !g.seed
    life.group.visible = !g.seed
    weatherPoints.visible = weatherPoints.visible && !g.seed
    const scale = 0.55 + g.size * 0.62
    treeGroup.scale.setScalar(scale)
    const leafRatio = g.dormant ? 0.35 : 0.12 + g.canopy * 0.88
    leafMesh.count = Math.max(0, Math.min(LEAVES_MAX, Math.floor(LEAVES_MAX * leafRatio)))
    heartMesh.count = Math.max(0, Math.min(HEARTS_MAX, Math.floor(HEARTS_MAX * (g.dormant ? 0.15 : g.canopy))))
    flowerMesh.count = Math.max(0, Math.min(FLOWERS_MAX, Math.floor(FLOWERS_MAX * (g.dormant ? 0.1 : g.canopy))))
    crownLight.intensity = (g.dormant ? 0.6 : 2.2) * (0.4 + g.canopy * 0.6)
    leafMaterial.emissiveIntensity = g.dormant ? 0.06 : 0.18
    heartMaterial.emissiveIntensity = g.dormant ? 0.15 : 0.75
    sparkles.visible = sparkles.visible && g.canopy > 0.3
    if (!userInteracted) frameTree(g)
  }

  setWeather(weather)
  setGrowth(growth)

  const resize = () => {
    const w = Math.max(host.clientWidth, 280)
    const h = Math.max(host.clientHeight, 260)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
    composer.setSize(w, h)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)

  const clock = new THREE.Clock()
  let raf = 0
  const animate = () => {
    raf = window.requestAnimationFrame(animate)
    const t = clock.getElapsedTime()

    for (let i = 0; i < leafMesh.count; i += 1) {
      const b = leafBases[i]
      dummy.position.set(
        b.x + Math.sin(t * 1.15 + b.phase) * 0.055,
        b.y + Math.cos(t * 0.85 + b.phase) * 0.032,
        b.z + Math.sin(t * 0.95 + b.phase * 1.3) * 0.045
      )
      dummy.rotation.set(
        b.rx + Math.sin(t + b.phase) * 0.12,
        b.ry + Math.cos(t * 0.7 + b.phase) * 0.16,
        b.rz + Math.sin(t * 1.2 + b.phase) * 0.1
      )
      dummy.scale.setScalar(b.scale)
      dummy.updateMatrix()
      leafMesh.setMatrixAt(i, dummy.matrix)
    }
    leafMesh.instanceMatrix.needsUpdate = true

    for (let i = 0; i < heartMesh.count; i += 1) {
      const b = heartBases[i]
      dummy.position.set(
        b.x + Math.sin(t * 0.95 + b.phase) * 0.04,
        b.y + Math.cos(t * 0.75 + b.phase) * 0.03,
        b.z + Math.sin(t * 0.85 + b.phase * 1.2) * 0.035
      )
      dummy.rotation.set(b.rx, b.ry + Math.sin(t * 0.6 + b.phase) * 0.15, b.rz)
      dummy.scale.setScalar(b.scale)
      dummy.updateMatrix()
      heartMesh.setMatrixAt(i, dummy.matrix)
    }
    heartMesh.instanceMatrix.needsUpdate = true

    for (let i = 0; i < flowerMesh.count; i += 1) {
      const b = flowerBases[i]
      dummy.position.set(
        b.x + Math.sin(t * 1.05 + b.phase) * 0.045,
        b.y + Math.cos(t * 0.9 + b.phase) * 0.028,
        b.z + Math.sin(t + b.phase * 1.2) * 0.04
      )
      dummy.rotation.set(b.rx, b.ry + t * 0.15, b.rz)
      dummy.scale.setScalar(b.scale)
      dummy.updateMatrix()
      flowerMesh.setMatrixAt(i, dummy.matrix)
    }
    flowerMesh.instanceMatrix.needsUpdate = true

    if (weatherPoints.visible) {
      const arr = weatherGeo.attributes.position.array as Float32Array
      const speed = currentWeather === 'snow' ? 0.9 : currentWeather === 'storm' ? 7.5 : 4.6
      for (let i = 0; i < WEATHER_PARTICLES; i += 1) {
        arr[i * 3 + 1] -= speed * 0.016
        if (currentWeather === 'snow') arr[i * 3] += Math.sin(t + i) * 0.006
        if (arr[i * 3 + 1] < 0) {
          arr[i * 3 + 1] = 13
          arr[i * 3] = (Math.random() - 0.5) * 20
        }
      }
      weatherGeo.attributes.position.needsUpdate = true
    }

    if (currentWeather === 'storm') {
      lightning = lightning > 0 ? lightning - 0.016 : Math.random() < 0.004 ? 1 : 0
      ambient.intensity = (WEATHER_PRESETS[4]?.ambient ?? 0.45) + lightning * 1.4
    }

    life.update(t)
    controls.update()
    composer.render()
  }
  animate()

  return {
    setWeather,
    setGrowth,
    destroy: () => {
      window.cancelAnimationFrame(raf)
      observer.disconnect()
      controls.dispose()
      composer.dispose()
      scene.traverse((obj: any) => {
        obj.geometry?.dispose?.()
        if (Array.isArray(obj.material)) obj.material.forEach((m: any) => m.dispose?.())
        else obj.material?.dispose?.()
      })
      barkTexture.dispose()
      groundTexture.dispose()
      life.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
