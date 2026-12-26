import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { loadBlenderPrototypes } from './blenderAssets.js'
import { applyBlenderToScene, instantiateBlender } from './blenderSceneAdapters.js'
import { solveRobotPoseForPhase, TOOL_LENGTH_M } from './robotKinematics.js'
import {
  PLANT,
  WORKSHOPS,
  LINES,
  DEVICES,
  LINE_WIP_SLOTS,
  WORKSHOP_BY_ID,
  LINE_BY_ID,
  STATUS_COLORS,
  STATUS_LABELS,
} from '../data/factoryTwinModel.js'
import {
  TRANSFER_LINKS,
  PART_MODEL_DIMS,
  SHUTTLE_DIMS,
  AGV_LOOPS,
  AGV_FLEET,
  DOORWAY_INDEX,
  wallSegmentsForOpenings,
  FLOOR_Y,
  BELT_TOP_Y,
  endHoodBoxes,
  deviceMountTransform,
  beltTextureOffsetForPhase,
  beltTextureOffsetForMileage,
  beltTextureSurfaceWorldX,
} from '../data/factoryTransferLayout.js'

const PRESS_STROKE_M = 0.95 // 冲压滑块行程：配合实测 Ram 底面 -1.0m 与基准 3.15m，最低点仍高于冲压件顶面 ≥0.15m

// 各产线工件实测半宽（Z 向），供 IK 计算工具尖水平净距
const STAGE_CAR_HALF_WIDTH = {
  stamping: PART_MODEL_DIMS.stamped_panel.halfZ,
  welding: PART_MODEL_DIMS.weld_frame.halfZ,
  paint: PART_MODEL_DIMS.car_shell.halfZ,
  assembly: PART_MODEL_DIMS.car_vehicle.halfZ,
}

const SHUTTLE_STATE_LABEL = {
  loading: { zh: '装料接驳', en: 'Loading' },
  moving: { zh: '横移转运', en: 'Moving' },
  unloading: { zh: '回转/卸料', en: 'Unloading' },
  returning: { zh: '空车返回', en: 'Returning' },
  standby: { zh: '源线故障停靠', en: 'Standby' },
}

const STATUS_HEX = {
  running: 0x22c55e,
  warning: 0xf59e0b,
  fault: 0xef4444,
  idle: 0x64748b,
}

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

const statusLabel = (status, en = false) => {
  const item = STATUS_LABELS[status] || STATUS_LABELS.idle
  return en ? item.en : item.zh
}

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2)

export function createFactoryScene({
  container,
  simulator,
  mode = 'full',
  onHover,
  onSelect,
  onReady,
  onStats,
}) {
  const width = Math.max(320, container.clientWidth || 640)
  const height = Math.max(220, container.clientHeight || 420)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x050b14)
  scene.fog = new THREE.Fog(0x050b14, 700, 1900)

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 4000)
  const GLOBAL_PRESET = {
    position: new THREE.Vector3(390, 320, 460),
    target: new THREE.Vector3(0, 0, 0),
  }
  camera.position.copy(GLOBAL_PRESET.position)

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mode === 'card' ? 1.25 : 1.75))
  renderer.setSize(width, height, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  // 厂区体量大、静态网格多，实时阴影贴图会把 draw call 翻倍；用建筑接触阴影替代，
  // 把算力留给机器人动作与工件流转，保证卡片与全屏都能流畅交互。
  renderer.shadowMap.enabled = false
  renderer.localClippingEnabled = true // 产线两端上下料棚口裁剪平面：工件平滑进出棚体，循环回绕零瞬移
  renderer.domElement.className = 'ft-canvas'
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.style.outline = 'none'
  container.appendChild(renderer.domElement)

  const labelRenderer = new CSS2DRenderer()
  labelRenderer.setSize(width, height)
  labelRenderer.domElement.className = 'ft-label-layer'
  labelRenderer.domElement.style.position = 'absolute'
  labelRenderer.domElement.style.inset = '0'
  labelRenderer.domElement.style.pointerEvents = 'none'
  container.appendChild(labelRenderer.domElement)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  scene.environment = pmrem.fromScene(room, 0.04).texture
  scene.environmentIntensity = 0.5 // 平衡金属漆/镀铬辊筒反射与室内补光，避免过曝
  room.dispose?.()
  pmrem.dispose()

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.rotateSpeed = 0.55
  controls.zoomSpeed = 0.85
  controls.panSpeed = 0.8
  controls.minDistance = 7
  controls.maxDistance = 1300
  controls.maxPolarAngle = Math.PI * 0.49
  controls.target.copy(GLOBAL_PRESET.target)
  controls.update()

  const hemi = new THREE.HemisphereLight(0xb9dcff, 0x07101c, 1.1)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xffffff, 2.35)
  sun.position.set(220, 360, 180)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -340
  sun.shadow.camera.right = 340
  sun.shadow.camera.top = 280
  sun.shadow.camera.bottom = -280
  sun.shadow.camera.near = 10
  sun.shadow.camera.far = 900
  sun.shadow.bias = -0.0004
  scene.add(sun)
  const fill = new THREE.DirectionalLight(0x38bdf8, 0.75)
  fill.position.set(-260, 150, -220)
  scene.add(fill)
  const rim = new THREE.DirectionalLight(0xfbbf24, 0.35)
  rim.position.set(200, 120, 260)
  scene.add(rim)

  const createSurfaceTextures = () => {
    const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
    const makeTexture = (width, height, draw, repeatX = 2, repeatY = 2) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      draw(ctx, width, height)
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = THREE.RepeatWrapping
      texture.wrapT = THREE.RepeatWrapping
      texture.repeat.set(repeatX, repeatY)
      texture.anisotropy = anisotropy
      return texture
    }
    const addNoise = (ctx, w, h, count, alpha) => {
      let seed = 31
      const rand = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        return seed / 0x7fffffff
      }
      for (let i = 0; i < count; i += 1) {
        ctx.fillStyle = rand() > 0.5
          ? `rgba(255,255,255,${alpha * rand()})`
          : `rgba(0,0,0,${alpha * rand()})`
        ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 2)
      }
    }

    const painted = makeTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#f7f7f9'
      ctx.fillRect(0, 0, w, h)
      addNoise(ctx, w, h, 700, 0.09)
      for (let x = 0; x <= w; x += 64) {
        ctx.fillStyle = 'rgba(0,0,0,0.14)'
        ctx.fillRect(x, 0, 2, h)
        ctx.fillStyle = 'rgba(255,255,255,0.25)'
        ctx.fillRect(x + 2, 0, 1, h)
      }
      for (let i = 0; i < 12; i += 1) {
        ctx.strokeStyle = 'rgba(255,255,255,0.12)'
        ctx.beginPath()
        ctx.moveTo((i * 47) % w, 12 + i * 13)
        ctx.lineTo((i * 47) % w + 36, 12 + i * 13 + 6)
        ctx.stroke()
      }
    }, 2, 2)

    const brushed = makeTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#e8edf3'
      ctx.fillRect(0, 0, w, h)
      for (let y = 0; y < h; y += 2) {
        ctx.fillStyle = `rgba(255,255,255,${0.03 + (y % 7) * 0.012})`
        ctx.fillRect(0, y, w, 1)
        if (y % 6 === 0) {
          ctx.fillStyle = 'rgba(20,30,45,0.08)'
          ctx.fillRect(0, y + 1, w, 1)
        }
      }
      addNoise(ctx, w, h, 450, 0.08)
    }, 3, 2)

    const concrete = makeTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#ccd3dc'
      ctx.fillRect(0, 0, w, h)
      addNoise(ctx, w, h, 1500, 0.12)
      ctx.strokeStyle = 'rgba(25,35,50,0.18)'
      ctx.lineWidth = 1
      for (let i = 0; i < 8; i += 1) {
        ctx.beginPath()
        ctx.moveTo((i * 61) % w, (i * 37) % h)
        ctx.lineTo((i * 61 + 50) % w, (i * 37 + 28) % h)
        ctx.stroke()
      }
    }, 3, 3)

    const rubber = makeTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#7b818a'
      ctx.fillRect(0, 0, w, h)
      addNoise(ctx, w, h, 900, 0.22)
      for (let y = 0; y < h; y += 8) {
        ctx.fillStyle = 'rgba(0,0,0,0.18)'
        ctx.fillRect(0, y, w, 2)
      }
    }, 4, 4)

    const hazard = makeTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#f3c546'
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#15181d'
      for (let i = -h; i < w + h; i += 36) {
        ctx.beginPath()
        ctx.moveTo(i, 0)
        ctx.lineTo(i + 18, 0)
        ctx.lineTo(i + 18 + h, h)
        ctx.lineTo(i + h, h)
        ctx.closePath()
        ctx.fill()
      }
      addNoise(ctx, w, h, 260, 0.1)
    }, 1, 1)

    const panel = makeTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#cbd5e1'
      ctx.fillRect(0, 0, w, h)
      for (let x = 0; x <= w; x += 64) {
        ctx.fillStyle = 'rgba(20,30,45,0.2)'
        ctx.fillRect(x, 0, 2, h)
        ctx.fillStyle = 'rgba(255,255,255,0.28)'
        ctx.fillRect(x + 2, 0, 1, h)
      }
      for (let y = 0; y <= h; y += 64) {
        ctx.fillStyle = 'rgba(20,30,45,0.16)'
        ctx.fillRect(0, y, w, 2)
        ctx.fillStyle = 'rgba(255,255,255,0.22)'
        ctx.fillRect(0, y + 2, w, 1)
      }
      for (let x = 8; x < w; x += 64) {
        for (let y = 8; y < h; y += 64) {
          ctx.fillStyle = 'rgba(20,30,45,0.28)'
          ctx.fillRect(x, y, 2, 2)
        }
      }
    }, 2, 2)

    const grating = makeTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#727d8a'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = 'rgba(10,18,28,0.55)'
      ctx.lineWidth = 3
      for (let x = 0; x <= w; x += 16) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, h)
        ctx.stroke()
      }
      for (let y = 0; y <= h; y += 16) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }
      addNoise(ctx, w, h, 350, 0.16)
    }, 4, 4)

    return { painted, brushed, concrete, rubber, hazard, panel, grating }
  }

  const surfaces = createSurfaceTextures()

  const materials = {
    ground: new THREE.MeshStandardMaterial({ color: 0x081321, map: surfaces.concrete, roughness: 0.96, metalness: 0.08 }),
    road: new THREE.MeshStandardMaterial({ color: 0x111f32, map: surfaces.concrete, roughness: 0.9, metalness: 0.05 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x172a42, map: surfaces.concrete, roughness: 0.86, metalness: 0.12 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x102033, map: surfaces.grating, roughness: 0.82, metalness: 0.18 }),
    wall: new THREE.MeshStandardMaterial({
      color: 0x1d3654,
      map: surfaces.panel,
      transparent: true,
      opacity: 0.34,
      roughness: 0.46,
      metalness: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.12,
      roughness: 0.15,
      metalness: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    steel: new THREE.MeshStandardMaterial({ color: 0x60738b, map: surfaces.brushed, roughness: 0.42, metalness: 0.68 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: 0x26364c, map: surfaces.brushed, roughness: 0.5, metalness: 0.58 }),
    conveyor: new THREE.MeshStandardMaterial({ color: 0x1c2d43, map: surfaces.brushed, roughness: 0.58, metalness: 0.45 }),
    robotYellow: new THREE.MeshStandardMaterial({ color: 0xf2b705, map: surfaces.painted, roughness: 0.38, metalness: 0.32 }),
    robotWhite: new THREE.MeshStandardMaterial({ color: 0xdbeafe, map: surfaces.painted, roughness: 0.38, metalness: 0.24 }),
    robotBlue: new THREE.MeshStandardMaterial({ color: 0x4aa3df, map: surfaces.painted, roughness: 0.38, metalness: 0.34 }),
    carBody: new THREE.MeshStandardMaterial({ color: 0xdbeafe, map: surfaces.painted, roughness: 0.28, metalness: 0.55 }),
    carDark: new THREE.MeshStandardMaterial({ color: 0x0b1626, map: surfaces.brushed, roughness: 0.32, metalness: 0.5 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x0a0f17, map: surfaces.rubber, roughness: 0.85, metalness: 0.05 }),
    glassDark: new THREE.MeshStandardMaterial({ color: 0x081827, roughness: 0.12, metalness: 0.75 }),
    rack: new THREE.MeshStandardMaterial({ color: 0x6b4a1f, map: surfaces.painted, roughness: 0.58, metalness: 0.35 }),
    cargo: new THREE.MeshStandardMaterial({ color: 0x2b5f8f, map: surfaces.painted, roughness: 0.55, metalness: 0.25 }),
    green: new THREE.MeshStandardMaterial({ color: 0x0f766e, map: surfaces.painted, roughness: 0.8, metalness: 0.05 }),
    water: new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.3, metalness: 0.2 }),
    contactShadow: new THREE.MeshBasicMaterial({ color: 0x02060c, transparent: true, opacity: 0.34, depthWrite: false }),
    white: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, map: surfaces.painted, roughness: 0.5, metalness: 0.2 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xfacc15, map: surfaces.painted, roughness: 0.45, metalness: 0.25 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x2563eb, map: surfaces.painted, roughness: 0.4, metalness: 0.35 }),
    purple: new THREE.MeshStandardMaterial({ color: 0x7c3aed, map: surfaces.painted, roughness: 0.4, metalness: 0.3 }),
    emissiveCyan: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.1,
      roughness: 0.35,
      metalness: 0.3,
    }),
    emissiveAmber: new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.1,
      roughness: 0.35,
      metalness: 0.3,
    }),
    glassBlue: new THREE.MeshPhysicalMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.2,
      roughness: 0.08,
      metalness: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    glassWhite: new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.18,
      roughness: 0.12,
      metalness: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    roofGlass: new THREE.MeshPhysicalMaterial({
      color: 0x2b5f8f,
      map: surfaces.panel,
      transparent: true,
      opacity: 0.34,
      roughness: 0.3,
      metalness: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    interiorWall: new THREE.MeshStandardMaterial({
      color: 0x172b43,
      map: surfaces.concrete,
      roughness: 0.86,
      metalness: 0.12,
      side: THREE.DoubleSide,
    }),
    metalLight: new THREE.MeshStandardMaterial({ color: 0x9fb0c6, map: surfaces.brushed, roughness: 0.32, metalness: 0.72 }),
    steelLight: new THREE.MeshStandardMaterial({ color: 0xb7c5d6, map: surfaces.brushed, roughness: 0.3, metalness: 0.72 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x131e2d, map: surfaces.brushed, roughness: 0.42, metalness: 0.68 }),
    safetyYellow: new THREE.MeshStandardMaterial({ color: 0xfbbf24, map: surfaces.painted, roughness: 0.45, metalness: 0.2 }),
    safetyOrange: new THREE.MeshStandardMaterial({ color: 0xf97316, map: surfaces.painted, roughness: 0.45, metalness: 0.2 }),
    copper: new THREE.MeshStandardMaterial({ color: 0xb87333, roughness: 0.3, metalness: 0.85 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x111827, map: surfaces.rubber, roughness: 0.9, metalness: 0.02 }),
    solar: new THREE.MeshStandardMaterial({ color: 0x0b2b4a, roughness: 0.18, metalness: 0.55 }),
    concreteLight: new THREE.MeshStandardMaterial({ color: 0x26384f, map: surfaces.concrete, roughness: 0.88, metalness: 0.08 }),
    red: new THREE.MeshStandardMaterial({ color: 0xef4444, map: surfaces.painted, roughness: 0.42, metalness: 0.2 }),
    foliage: new THREE.MeshStandardMaterial({ color: 0x0e7a63, roughness: 0.82, metalness: 0.04 }),
    foliageLight: new THREE.MeshStandardMaterial({ color: 0x159c7f, roughness: 0.8, metalness: 0.04 }),
    hazard: new THREE.MeshStandardMaterial({ map: surfaces.hazard, roughness: 0.55, metalness: 0.2 }),
    emissiveRed: new THREE.MeshStandardMaterial({
      color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.5, roughness: 0.3, metalness: 0.1,
    }),
    emissiveGreen: new THREE.MeshStandardMaterial({
      color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 1.5, roughness: 0.3, metalness: 0.1,
    }),
    emissiveWhite: new THREE.MeshStandardMaterial({
      color: 0xf8fafc, emissive: 0xdbeafe, emissiveIntensity: 1.0, roughness: 0.3, metalness: 0.1,
    }),
    emissiveOrange: new THREE.MeshStandardMaterial({
      color: 0xfb923c, emissive: 0xfb923c, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.1,
    }),
  }

  const geometryCache = new Map()
  const cachedGeometries = new Set()
  const boxGeometry = (w, h, d) => {
    const key = `b:${w}:${h}:${d}`
    if (!geometryCache.has(key)) {
      const geometry = new THREE.BoxGeometry(w, h, d)
      geometryCache.set(key, geometry)
      cachedGeometries.add(geometry)
    }
    return geometryCache.get(key)
  }
  const cylinderGeometry = (radiusTop, radiusBottom, height, segments = 12) => {
    const key = `c:${radiusTop}:${radiusBottom}:${height}:${segments}`
    if (!geometryCache.has(key)) {
      const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments)
      geometryCache.set(key, geometry)
      cachedGeometries.add(geometry)
    }
    return geometryCache.get(key)
  }

  const addBox = (parent, w, h, d, x, y, z, material, options = {}) => {
    const mesh = new THREE.Mesh(boxGeometry(w, h, d), material)
    mesh.position.set(x, y, z)
    if (options.rotationY) mesh.rotation.y = options.rotationY
    if (options.rotationZ) mesh.rotation.z = options.rotationZ
    if (options.castShadow !== false) mesh.castShadow = true
    if (options.receiveShadow !== false) mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  // 静态几何按材质合并：厂区外壳、道路、货架、龙门架数量大，逐块绘制会拖垮移动端。
  const staticBoxBatches = new Map()
  const addBatchedBox = (parent, w, h, d, x, y, z, material, options = {}) => {
    const geometry = boxGeometry(w, h, d).clone()
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, options.rotationY || 0, options.rotationZ || 0)),
      new THREE.Vector3(1, 1, 1),
    )
    parent.updateWorldMatrix(true, false)
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(parent.matrixWorld, local))
    if (!staticBoxBatches.has(material)) staticBoxBatches.set(material, [])
    staticBoxBatches.get(material).push(geometry)
  }

  const flushStaticBatches = () => {
    for (const [material, geometries] of staticBoxBatches) {
      if (!geometries.length) continue
      const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false)
      if (merged) {
        const mesh = new THREE.Mesh(merged, material)
        mesh.frustumCulled = true
        scene.add(mesh)
      }
      if (geometries.length > 1) geometries.forEach((geometry) => geometry.dispose())
    }
    staticBoxBatches.clear()
  }

  const addCylinder = (parent, radiusTop, radiusBottom, h, x, y, z, material, options = {}) => {
    const mesh = new THREE.Mesh(cylinderGeometry(radiusTop, radiusBottom, h, options.segments || 12), material)
    mesh.position.set(x, y, z)
    if (options.rotationX) mesh.rotation.x = options.rotationX
    if (options.rotationY) mesh.rotation.y = options.rotationY
    if (options.rotationZ) mesh.rotation.z = options.rotationZ
    if (options.castShadow !== false) mesh.castShadow = true
    if (options.receiveShadow !== false) mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  const addEdges = (parent, w, h, d, x, y, z, color, opacity = 0.55) => {
    const geometry = new THREE.EdgesGeometry(boxGeometry(w, h, d))
    const line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    }))
    line.position.set(x, y, z)
    parent.add(line)
    return line
  }

  const addBatchedCylinder = (parent, radiusTop, radiusBottom, h, x, y, z, material, options = {}) => {
    const geometry = cylinderGeometry(radiusTop, radiusBottom, h, options.segments || 12).clone()
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(options.rotationX || 0, options.rotationY || 0, options.rotationZ || 0)),
      new THREE.Vector3(1, 1, 1),
    )
    parent.updateWorldMatrix(true, false)
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(parent.matrixWorld, local))
    if (!staticBoxBatches.has(material)) staticBoxBatches.set(material, [])
    staticBoxBatches.get(material).push(geometry)
  }

  const partBox = (w, h, d, x = 0, y = 0, z = 0, options = {}) => ({
    type: 'box', w, h, d, x, y, z, ...options,
  })
  const partCyl = (radiusTop, radiusBottom, h, x = 0, y = 0, z = 0, options = {}) => ({
    type: 'cyl', radiusTop, radiusBottom, h, x, y, z, ...options,
  })
  const addMerged = (parent, material, parts) => {
    if (!parts || !parts.length) return null
    const geometries = parts.map((part) => {
      const base = part.type === 'cyl'
        ? cylinderGeometry(part.radiusTop, part.radiusBottom, part.h, part.segments || 12)
        : boxGeometry(part.w, part.h, part.d)
      const geometry = base.clone()
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(part.x || 0, part.y || 0, part.z || 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(part.rx || 0, part.ry || 0, part.rz || 0)),
        new THREE.Vector3(part.sx ?? 1, part.sy ?? 1, part.sz ?? 1),
      )
      geometry.applyMatrix4(matrix)
      return geometry
    })
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false)
    if (geometries.length > 1) geometries.forEach((geometry) => geometry.dispose())
    if (!merged) return null
    const mesh = new THREE.Mesh(merged, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  const addFence = (parent, x, z, width, depth, height = 2.4, material = materials.safetyYellow) => {
    const baseY = 0.675
    const step = 4.5
    const halfW = width / 2
    const halfD = depth / 2
    for (const side of [-1, 1]) {
      for (let px = -halfW; px <= halfW + 0.01; px += step) {
        addBatchedBox(parent, 0.16, height, 0.16, x + px, baseY + height / 2, z + side * halfD, material)
      }
      for (let pz = -halfD; pz <= halfD + 0.01; pz += step) {
        addBatchedBox(parent, 0.16, height, 0.16, x + side * halfW, baseY + height / 2, z + pz, material)
      }
      addBatchedBox(parent, width, 0.12, 0.12, x, baseY + height, z + side * halfD, materials.steel)
      addBatchedBox(parent, width, 0.12, 0.12, x, baseY + height * 0.55, z + side * halfD, materials.steel)
      addBatchedBox(parent, 0.12, 0.12, depth, x + side * halfW, baseY + height, z, materials.steel)
      addBatchedBox(parent, 0.12, 0.12, depth, x + side * halfW, baseY + height * 0.55, z, materials.steel)
    }
  }

  // 单边直围栏段（用于 U 型开口安全围栏，避免整圈围栏横穿机械臂与皮带）
  const addFenceRun = (parent, x0, z0, x1, z1, height = 2.15, material = materials.safetyYellow) => {
    const baseY = FLOOR_Y
    const dx = x1 - x0
    const dz = z1 - z0
    const len = Math.hypot(dx, dz)
    if (len < 0.05) return
    const yaw = Math.atan2(-dz, dx)
    const posts = Math.max(1, Math.ceil(len / 2.2))
    for (let i = 0; i <= posts; i += 1) {
      const t = i / posts
      addBatchedBox(parent, 0.14, height, 0.14, x0 + dx * t, baseY + height / 2, z0 + dz * t, material)
    }
    for (const hy of [baseY + height, baseY + height * 0.55]) {
      addBatchedBox(parent, len, 0.1, 0.1, (x0 + x1) / 2, hy, (z0 + z1) / 2, materials.steel, { rotationY: yaw })
    }
  }

  const addLightTower = (parent, x, z, height = 6.5) => {
    const baseY = 0.675
    addBatchedBox(parent, 0.28, height, 0.28, x, baseY + height / 2, z, materials.darkSteel)
    addBatchedBox(parent, 0.9, 0.32, 0.9, x, baseY + height + 0.1, z, materials.emissiveGreen)
    addBatchedBox(parent, 0.9, 0.28, 0.9, x, baseY + height + 0.42, z, materials.emissiveAmber)
    addBatchedBox(parent, 0.9, 0.28, 0.9, x, baseY + height + 0.72, z, materials.emissiveRed)
  }

  const addControlCabinet = (parent, x, z, rotationY = 0, scale = 1) => {
    const group = new THREE.Group()
    group.position.set(x, 0.675, z)
    group.rotation.y = rotationY
    parent.add(group)
    addBatchedBox(group, 1.25 * scale, 1.9 * scale, 0.75 * scale, 0, 0.95 * scale, 0, materials.darkSteel)
    addBatchedBox(group, 1.02 * scale, 1.5 * scale, 0.08 * scale, 0, 1.02 * scale, 0.42 * scale, materials.metalLight)
    addBatchedBox(group, 0.56 * scale, 0.36 * scale, 0.04 * scale, -0.16 * scale, 1.35 * scale, 0.48 * scale, materials.emissiveCyan)
    addBatchedBox(group, 0.18 * scale, 0.18 * scale, 0.05 * scale, 0.28 * scale, 1.42 * scale, 0.48 * scale, materials.emissiveGreen)
    addBatchedBox(group, 0.18 * scale, 0.18 * scale, 0.05 * scale, 0.28 * scale, 1.18 * scale, 0.48 * scale, materials.emissiveAmber)
    addBatchedBox(group, 0.18 * scale, 0.18 * scale, 0.05 * scale, 0.28 * scale, 0.94 * scale, 0.48 * scale, materials.emissiveRed)
    return group
  }

  const addPipe = (parent, length, radius, x, y, z, axis = 'x', material = materials.steel) => {
    if (axis === 'x') addBatchedCylinder(parent, radius, radius, length, x, y, z, material, { rotationZ: Math.PI / 2, segments: 10 })
    else if (axis === 'z') addBatchedCylinder(parent, radius, radius, length, x, y, z, material, { rotationX: Math.PI / 2, segments: 10 })
    else addBatchedCylinder(parent, radius, radius, length, x, y, z, material, { segments: 10 })
  }

  const addFloorStripe = (parent, width, depth, x, z, material = materials.safetyYellow, y = 0.69) => {
    addBatchedBox(parent, width, 0.035, depth, x, y, z, material)
  }

  const createBeltTexture = () => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const ctx = canvas.getContext('2d')
    const gradient = ctx.createLinearGradient(0, 0, 0, 128)
    gradient.addColorStop(0, '#222831')
    gradient.addColorStop(0.5, '#2b323d')
    gradient.addColorStop(1, '#1b2028')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 512, 128)

    let seed = 17
    const rand = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    for (let i = 0; i < 900; i += 1) {
      const x = rand() * 512
      const y = rand() * 128
      const alpha = 0.015 + rand() * 0.04
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`
      ctx.fillRect(x, y, 1 + rand() * 3, 1 + rand() * 2)
    }

    for (let x = 0; x < 512; x += 32) {
      ctx.fillStyle = 'rgba(5, 8, 12, 0.72)'
      ctx.fillRect(x, 0, 5, 128)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.09)'
      ctx.fillRect(x + 5, 0, 2, 128)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)'
      ctx.fillRect(x + 12, 0, 3, 128)
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)'
    ctx.fillRect(0, 16, 512, 3)
    ctx.fillRect(0, 108, 512, 3)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
    ctx.fillRect(0, 22, 512, 2)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'
    ctx.fillRect(0, 0, 512, 7)
    ctx.fillRect(0, 121, 512, 7)
    ctx.fillStyle = 'rgba(180, 196, 214, 0.08)'
    ctx.fillRect(244, 0, 8, 128)
    for (let i = 0; i < 8; i += 1) {
      ctx.strokeStyle = `rgba(255,255,255,${0.05 + i * 0.006})`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(rand() * 512, 8 + rand() * 100)
      ctx.lineTo(rand() * 512, 8 + rand() * 100)
      ctx.stroke()
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.wrapS = THREE.RepeatWrapping
    texture.wrapT = THREE.RepeatWrapping
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
    return texture
  }

  const baseBeltTexture = createBeltTexture()

  const createBeltMaterial = (line) => {
    const map = baseBeltTexture.clone()
    map.needsUpdate = true
    map.wrapS = THREE.RepeatWrapping
    map.wrapT = THREE.RepeatWrapping
    map.repeat.set(Math.max(2, line.length / 4.2), 1)
    return new THREE.MeshStandardMaterial({
      map,
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.14,
    })
  }

  // ===== 厂区地面、道路、绿化与边界 =====
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(660, 460), materials.ground)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.06
  ground.receiveShadow = true
  scene.add(ground)

  const grid = new THREE.GridHelper(620, 62, 0x1d4ed8, 0x10233d)
  grid.position.y = 0.005
  grid.material.transparent = true
  grid.material.opacity = 0.24
  scene.add(grid)

  const boundaryPoints = [
    new THREE.Vector3(PLANT.bounds.minX, 0.12, PLANT.bounds.minZ),
    new THREE.Vector3(PLANT.bounds.maxX, 0.12, PLANT.bounds.minZ),
    new THREE.Vector3(PLANT.bounds.maxX, 0.12, PLANT.bounds.maxZ),
    new THREE.Vector3(PLANT.bounds.minX, 0.12, PLANT.bounds.maxZ),
    new THREE.Vector3(PLANT.bounds.minX, 0.12, PLANT.bounds.minZ),
  ]
  const boundary = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(boundaryPoints),
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.5 }),
  )
  scene.add(boundary)

  addBatchedBox(scene, 540, 0.07, 15, 0, 0.02, 0, materials.road)
  addBatchedBox(scene, 540, 0.07, 10, 0, 0.02, -150, materials.road)
  addBatchedBox(scene, 540, 0.07, 10, 0, 0.02, 150, materials.road)
  addBatchedBox(scene, 10, 0.07, 300, -270, 0.02, 0, materials.road)
  addBatchedBox(scene, 10, 0.07, 300, 270, 0.02, 0, materials.road)
  addBatchedBox(scene, 10, 0.07, 140, -150, 0.02, 80, materials.road)

  const dashGeometry = new THREE.BoxGeometry(8, 0.025, 0.45)
  const dashMaterial = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.5 })
  const dashes = new THREE.InstancedMesh(dashGeometry, dashMaterial, 34)
  const dummy = new THREE.Object3D()
  for (let i = 0; i < 34; i += 1) {
    dummy.position.set(-264 + i * 16, 0.07, 0)
    dummy.updateMatrix()
    dashes.setMatrixAt(i, dummy.matrix)
  }
  dashes.instanceMatrix.needsUpdate = true
  scene.add(dashes)

  // 厂区绿化与停车区，给数字孪生一个可辨识的厂区轮廓
  const treeCount = 26
  const trunk = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.42, 0.55, 3.6, 6),
    new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 0.9 }),
    treeCount,
  )
  const crown = new THREE.InstancedMesh(
    new THREE.ConeGeometry(2.8, 8.5, 7),
    materials.green,
    treeCount,
  )
  for (let i = 0; i < treeCount; i += 1) {
    const row = i % 2
    const x = row === 0 ? -255 + (i / 2) * 42 : 255 - (i / 2) * 42
    const z = row === 0 ? 164 : -164
    dummy.position.set(x, 1.8, z)
    dummy.updateMatrix()
    trunk.setMatrixAt(i, dummy.matrix)
    dummy.position.set(x, 7.4, z)
    dummy.updateMatrix()
    crown.setMatrixAt(i, dummy.matrix)
  }
  trunk.instanceMatrix.needsUpdate = true
  crown.instanceMatrix.needsUpdate = true
  trunk.castShadow = true
  crown.castShadow = true
  scene.add(trunk)
  scene.add(crown)

  addBatchedBox(scene, 62, 0.06, 30, 232, 0.02, -138, materials.road)
  for (let i = 0; i < 10; i += 1) {
    const carMats = [materials.carBody, materials.blue, materials.white, materials.red, materials.metalLight]
    const carMat = carMats[i % carMats.length]
    const cx = 208 + (i % 5) * 10.5
    const cz = -146 + Math.floor(i / 5) * 14
    addBatchedBox(scene, 4.2, 0.75, 1.8, cx, 0.62, cz, carMat)
    addBatchedBox(scene, 2.1, 0.55, 1.6, cx - 0.2, 1.22, cz, materials.glassDark)
    addBatchedBox(scene, 0.5, 0.2, 1.9, cx - 1.8, 0.45, cz, materials.tire)
    addBatchedBox(scene, 0.5, 0.2, 1.9, cx + 1.8, 0.45, cz, materials.tire)
  }

  // 周界围栏：立柱 + 上下横杆
  const fencePostCount = 34
  for (let i = 0; i <= fencePostCount; i += 1) {
    const x = -280 + (i / fencePostCount) * 560
    addBatchedBox(scene, 0.22, 2.2, 0.22, x, 1.1, -179, materials.steel)
    addBatchedBox(scene, 0.22, 2.2, 0.22, x, 1.1, 179, materials.steel)
  }
  for (let i = 0; i <= 22; i += 1) {
    const z = -180 + (i / 22) * 360
    addBatchedBox(scene, 0.22, 2.2, 0.22, -279, 1.1, z, materials.steel)
    addBatchedBox(scene, 0.22, 2.2, 0.22, 279, 1.1, z, materials.steel)
  }
  addBatchedBox(scene, 560, 0.12, 0.12, 0, 2.05, -179, materials.steel)
  addBatchedBox(scene, 560, 0.12, 0.12, 0, 2.05, 179, materials.steel)
  addBatchedBox(scene, 560, 0.12, 0.12, 0, 0.55, -179, materials.steel)
  addBatchedBox(scene, 560, 0.12, 0.12, 0, 0.55, 179, materials.steel)
  addBatchedBox(scene, 0.12, 0.12, 360, -279, 2.05, 0, materials.steel)
  addBatchedBox(scene, 0.12, 0.12, 360, 279, 2.05, 0, materials.steel)

  // 主入口门岗、道闸、品牌标识塔与访客车道
  addBatchedBox(scene, 9, 4.2, 7, 18, 2.1, 166, materials.metalLight)
  addBatchedBox(scene, 7, 1.2, 5.4, 18, 4.75, 166, materials.darkSteel)
  addBatchedBox(scene, 4.2, 1.5, 0.12, 18, 3.4, 162.45, materials.glassBlue)
  addBatchedBox(scene, 0.6, 7.4, 0.6, -22, 3.7, 166, materials.darkSteel)
  addBatchedBox(scene, 0.36, 3.4, 0.36, -10, 5.2, 166, materials.darkSteel)
  addBatchedBox(scene, 0.36, 3.4, 0.36, 10, 5.2, 166, materials.darkSteel)
  addBatchedBox(scene, 20.4, 0.36, 0.36, 0, 6.9, 166, materials.darkSteel)
  addBatchedBox(scene, 9.0, 0.3, 0.45, -5.2, 1.15, 167, materials.safetyYellow, { rotationZ: 0.04 })
  addBatchedBox(scene, 9.0, 0.3, 0.45, 5.2, 1.15, 167, materials.safetyYellow, { rotationZ: -0.04 })
  addBatchedBox(scene, 2.4, 5.4, 0.45, -22, 7.8, 166, materials.safetyAmber || materials.emissiveAmber)
  addBatchedBox(scene, 2.0, 4.8, 0.18, -22, 7.8, 166.35, materials.emissiveCyan)
  // 斑马线与入口导向线
  for (let i = 0; i < 7; i += 1) {
    addBatchedBox(scene, 0.9, 0.04, 5.4, -8 + i * 2.6, 0.08, 158, materials.white)
  }
  addBatchedBox(scene, 0.28, 0.04, 28, 0, 0.08, 170, materials.safetyYellow)

  // 厂区货车、集装箱与成品堆场
  const addTruck = (x, z, rotationY = 0, trailerMat = materials.white) => {
    const group = new THREE.Group()
    group.position.set(x, 0, z)
    group.rotation.y = rotationY
    scene.add(group)
    addBatchedBox(group, 10.5, 2.8, 2.6, -1.6, 2.0, 0, trailerMat)
    addBatchedBox(group, 3.0, 2.5, 2.5, 5.2, 1.9, 0, materials.blue)
    addBatchedBox(group, 2.6, 1.0, 2.3, 5.0, 3.2, 0, materials.darkSteel)
    for (const wx of [-4.6, -1.2, 4.6]) {
      addBatchedCylinder(group, 0.55, 0.55, 0.34, wx, 0.58, -1.25, materials.tire, { rotationX: Math.PI / 2 })
      addBatchedCylinder(group, 0.55, 0.55, 0.34, wx, 0.58, 1.25, materials.tire, { rotationX: Math.PI / 2 })
    }
  }
  addTruck(226, -86, 0, materials.white)
  addTruck(245, -86, Math.PI, materials.blue)
  addTruck(-230, 140, Math.PI / 2, materials.metalLight)
  for (let i = 0; i < 5; i += 1) {
    addBatchedBox(scene, 6.2, 2.6, 2.6, 238 + (i % 2) * 7.2, 1.5, -110 + Math.floor(i / 2) * 3.2, i % 2 ? materials.cargo : materials.safetyOrange)
    addBatchedBox(scene, 6.3, 0.18, 2.7, 238 + (i % 2) * 7.2, 2.86, -110 + Math.floor(i / 2) * 3.2, materials.steel)
  }

  // 能源中心外部储罐与跨厂区管廊
  for (const tx of [-136, -122]) {
    addBatchedCylinder(scene, 4.8, 4.8, 9.0, tx, 4.5, 146, materials.steel)
    addBatchedCylinder(scene, 4.95, 4.95, 0.4, tx, 9.15, 146, materials.darkSteel)
    addBatchedCylinder(scene, 4.85, 4.85, 0.35, tx, 1.0, 146, materials.blue)
  }
  addBatchedCylinder(scene, 0.55, 0.55, 28, -129, 3.0, 132, materials.steel, { rotationZ: Math.PI / 2 })
  addBatchedCylinder(scene, 0.42, 0.42, 28, -129, 2.4, 132, materials.blue, { rotationZ: Math.PI / 2 })
  for (let i = 0; i < 8; i += 1) {
    const px = -145 + i * 20
    addBatchedBox(scene, 0.35, 5.2, 0.35, px, 2.6, 132, materials.steel)
    addBatchedBox(scene, 0.35, 5.2, 0.35, px, 2.6, 138, materials.steel)
    addBatchedBox(scene, 0.35, 0.35, 6.8, px, 5.2, 135, materials.steel)
  }
  addBatchedCylinder(scene, 0.5, 0.5, 120, 0, 5.55, 135, materials.steel, { rotationZ: Math.PI / 2 })
  addBatchedCylinder(scene, 0.36, 0.36, 120, 0, 4.9, 135, materials.blue, { rotationZ: Math.PI / 2 })

  // ===== 交互与选中辅助 =====
  const pickables = { global: [], workshop: [], line: [] }
  const buildingGroups = {}
  const roofGroups = {}
  const contextGroups = {}
  const lineGroups = {}
  const lineGlow = {}
  const lineBeacons = {}
  const lineBeltTextures = {}
  const lineWorkpieces = {}
  const lineBoothMaterials = {}
  const lineBoothRoofGroups = {}
  const lineClipPlanes = {}
  const lineClipMatCache = {}

  // 产线工件裁剪材质（按线缓存基础材质克隆，挂载棚口双裁剪面，不修改共享基础材质供其它对象正常使用）
  const applyLineClipping = (rootObj, lineId) => {
    const planes = lineClipPlanes[lineId]
    if (!planes) return
    if (!lineClipMatCache[lineId]) lineClipMatCache[lineId] = new Map()
    const cache = lineClipMatCache[lineId]
    rootObj.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return
      const base = Array.isArray(obj.material) ? obj.material[0] : obj.material
      if (!base || base.userData?.isLineClipped) return
      if (!cache.has(base.uuid)) {
        const cloned = base.clone()
        cloned.clippingPlanes = planes
        cloned.clipShadows = false
        cloned.userData = { ...cloned.userData, isLineClipped: true }
        cache.set(base.uuid, cloned)
      }
      obj.material = cache.get(base.uuid)
    })
  }

  // 产线工件循环路径端点（隐藏于线首/线尾棚内部，由裁剪面在棚口精确裁切）
  const lineWrapPathX = (line) => ({
    start: -line.length / 2 - 0.3,
    end: line.length / 2 - 1.2,
  })
  const deviceVisuals = {}
  const labelRefs = { workshops: {}, lines: {}, devices: {} }
  const buildingOutlines = {}
  const lineLabels = {}
  const deviceLabels = {}
  const pickMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  })

  const makePickBox = (w, h, d, x, y, z, info, parent) => {
    const mesh = new THREE.Mesh(boxGeometry(w, h, d), pickMaterial)
    mesh.position.set(x, y, z)
    mesh.userData.pick = info
    parent.add(mesh)
    return mesh
  }

  const makeLabel = (className, parent, position, html) => {
    const el = document.createElement('div')
    el.className = `ft-label ${className}`
    el.innerHTML = html
    const object = new CSS2DObject(el)
    object.position.copy(position)
    parent.add(object)
    return { el, object }
  }

  // ===== 车间建筑外壳 =====
  const buildWorkshopShell = (workshop) => {
    const group = new THREE.Group()
    group.position.set(workshop.x, 0, workshop.z)
    group.userData.workshopId = workshop.id
    scene.add(group)
    buildingGroups[workshop.id] = group

    addBatchedBox(group, workshop.width - 4, 0.35, workshop.depth - 4, 0, 0.5, 0, materials.floor)
    addBatchedBox(group, workshop.width, 0.7, workshop.depth, 0, 0.25, 0, materials.concrete)
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(workshop.width + 18, workshop.depth + 18),
      materials.contactShadow,
    )
    contactShadow.rotation.x = -Math.PI / 2
    contactShadow.position.y = 0.03
    group.add(contactShadow)

    const wallHeight = workshop.height
    const sideDefs = [
      { side: 'north', isZ: true, alongLen: workshop.width, fixed: -workshop.depth / 2 },
      { side: 'south', isZ: true, alongLen: workshop.width, fixed: workshop.depth / 2 },
      { side: 'west', isZ: false, alongLen: workshop.depth, fixed: -workshop.width / 2 },
      { side: 'east', isZ: false, alongLen: workshop.depth, fixed: workshop.width / 2 },
    ]
    const localOpsFor = (side) => (DOORWAY_INDEX[workshop.id]?.[side] || []).map((d) => ({
      center: side === 'north' || side === 'south' ? d.center - workshop.x : d.center - workshop.z,
      width: d.width,
      topY: d.topY,
    }))
    // 车间外墙按门洞分段（门洞两侧墙段 + 门洞顶过梁），跨车间连廊真实穿洞而不穿墙
    for (const sd of sideDefs) {
      const segs = wallSegmentsForOpenings(sd.alongLen, wallHeight, localOpsFor(sd.side), 0)
      for (const sg of segs) {
        if (sd.isZ) addBatchedBox(group, sg.span, sg.heightY, 0.9, sg.center, sg.centerY, sd.fixed, materials.wall)
        else addBatchedBox(group, 0.9, sg.heightY, sg.span, sd.fixed, sg.centerY, sg.center, materials.wall)
      }
    }

    // 下钻到产线/设备时显示的实体围护墙（同样开对应门洞，避免内墙截断连廊）
    const contextGroup = new THREE.Group()
    contextGroup.visible = false
    group.add(contextGroup)
    contextGroups[workshop.id] = contextGroup
    const contextWallParts = []
    for (const sd of sideDefs) {
      const innerFixed = sd.fixed > 0 ? sd.fixed - 0.5 : sd.fixed + 0.5
      const segs = wallSegmentsForOpenings(sd.alongLen, wallHeight, localOpsFor(sd.side), 0)
      for (const sg of segs) {
        if (sd.isZ) contextWallParts.push(partBox(sg.span, sg.heightY, 0.55, sg.center, sg.centerY, innerFixed))
        else contextWallParts.push(partBox(0.55, sg.heightY, sg.span, innerFixed, sg.centerY, sg.center))
      }
    }
    addMerged(contextGroup, materials.interiorWall, contextWallParts)
    addMerged(contextGroup, materials.steel, [
      partBox(workshop.width - 1.4, 0.4, 0.62, 0, wallHeight * 0.78, -workshop.depth / 2 + 0.55),
      partBox(workshop.width - 1.4, 0.4, 0.62, 0, wallHeight * 0.78, workshop.depth / 2 - 0.55),
      partBox(0.62, 0.4, workshop.depth - 1.4, -workshop.width / 2 + 0.55, wallHeight * 0.78, 0),
      partBox(0.62, 0.4, workshop.depth - 1.4, workshop.width / 2 - 0.55, wallHeight * 0.78, 0),
    ])

    // 屋顶单独成组：下钻到车间/产线/设备时隐藏屋顶做剖切展示，避免遮挡内部设备。
    const roofGroup = new THREE.Group()
    group.add(roofGroup)
    roofGroups[workshop.id] = roofGroup
    const roofParts = new Map()
    const addRoofPart = (w, h, d, x, y, z, material) => {
      const geometry = boxGeometry(w, h, d).clone()
      geometry.translate(x, y, z)
      if (!roofParts.has(material)) roofParts.set(material, [])
      roofParts.get(material).push(geometry)
    }
    const addRoofCylinder = (radiusTop, radiusBottom, h, x, y, z, material, rotation = [0, 0, 0]) => {
      const geometry = cylinderGeometry(radiusTop, radiusBottom, h, 12).clone()
      geometry.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2])),
        new THREE.Vector3(1, 1, 1),
      ))
      if (!roofParts.has(material)) roofParts.set(material, [])
      roofParts.get(material).push(geometry)
    }
    addRoofPart(workshop.width - 2, 0.16, workshop.depth - 2, 0, wallHeight + 0.05, 0, materials.roofGlass)
    // 屋脊采光带 + 女儿墙
    addRoofPart(workshop.width * 0.52, 0.12, 4.2, 0, wallHeight + 0.28, -workshop.depth * 0.18, materials.glassBlue)
    addRoofPart(workshop.width * 0.52, 0.12, 4.2, 0, wallHeight + 0.28, workshop.depth * 0.18, materials.glassBlue)
    addRoofPart(workshop.width + 0.4, 0.55, 0.45, 0, wallHeight + 0.55, -workshop.depth / 2, materials.steel)
    addRoofPart(workshop.width + 0.4, 0.55, 0.45, 0, wallHeight + 0.55, workshop.depth / 2, materials.steel)
    addRoofPart(0.45, 0.55, workshop.depth, -workshop.width / 2, wallHeight + 0.55, 0, materials.steel)
    addRoofPart(0.45, 0.55, workshop.depth, workshop.width / 2, wallHeight + 0.55, 0, materials.steel)
    // 屋顶空调机组 / 排风帽 / 光伏 / 排风塔
    const roofUnitCount = workshop.kind === 'production' ? 3 : 2
    for (let i = 0; i < roofUnitCount; i += 1) {
      const ux = -workshop.width * 0.28 + i * (workshop.width * 0.28)
      const uz = i % 2 ? workshop.depth * 0.22 : -workshop.depth * 0.2
      addRoofPart(5.4, 1.7, 3.6, ux, wallHeight + 1.68, uz, materials.metalLight)
      addRoofPart(4.2, 0.18, 2.6, ux, wallHeight + 2.62, uz, materials.darkSteel)
      addRoofPart(0.55, 0.1, 0.55, ux - 1.2, wallHeight + 2.74, uz, materials.steel)
      addRoofPart(0.55, 0.1, 0.55, ux + 1.2, wallHeight + 2.74, uz, materials.steel)
    }
    if (workshop.id === 'assembly' || workshop.id === 'logistics') {
      for (let row = 0; row < 2; row += 1) {
        for (let col = 0; col < 4; col += 1) {
          const px = -workshop.width * 0.28 + col * (workshop.width * 0.18)
          const pz = -workshop.depth * 0.32 + row * 7
          addRoofPart(9.5, 0.12, 4.4, px, wallHeight + 0.92, pz, materials.solar)
          addRoofPart(9.7, 0.08, 0.16, px, wallHeight + 1.02, pz - 2.2, materials.steel)
          addRoofPart(9.7, 0.08, 0.16, px, wallHeight + 1.02, pz + 2.2, materials.steel)
        }
      }
    }
    if (workshop.id === 'paint' || workshop.id === 'energy') {
      const stackCount = workshop.id === 'paint' ? 2 : 1
      for (let i = 0; i < stackCount; i += 1) {
        const sx = workshop.width * (stackCount === 1 ? 0.12 : -0.12 + i * 0.24)
        const sz = workshop.depth * 0.28
        addRoofCylinder(0.85, 1.05, 5.2, sx, wallHeight + 2.8, sz, materials.steel)
        addRoofCylinder(0.98, 0.98, 0.35, sx, wallHeight + 5.45, sz, materials.darkSteel)
      }
    }
    const beamCountX = Math.max(4, Math.round(workshop.width / 28))
    for (let i = 0; i <= beamCountX; i += 1) {
      const x = -workshop.width / 2 + (i / beamCountX) * workshop.width
      addRoofPart(0.55, 0.55, workshop.depth, x, wallHeight + 0.3, 0, materials.steel)
    }
    const beamCountZ = Math.max(3, Math.round(workshop.depth / 24))
    for (let i = 0; i <= beamCountZ; i += 1) {
      const z = -workshop.depth / 2 + (i / beamCountZ) * workshop.depth
      addRoofPart(workshop.width, 0.55, 0.55, 0, wallHeight + 0.3, z, materials.steel)
    }
    for (const [material, geometries] of roofParts) {
      const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false)
      if (merged) roofGroup.add(new THREE.Mesh(merged, material))
      if (geometries.length > 1) geometries.forEach((geometry) => geometry.dispose())
    }

    // 结构柱：角柱保留；有门洞墙面的边中柱让位给门洞两侧门框柱，确保没有任何立柱侵入连廊门洞净空
    const columnPositions = [
      [-workshop.width / 2, -workshop.depth / 2],
      [workshop.width / 2, -workshop.depth / 2],
      [-workshop.width / 2, workshop.depth / 2],
      [workshop.width / 2, workshop.depth / 2],
    ]
    for (const sd of sideDefs) {
      const ops = localOpsFor(sd.side)
      const midC = sd.isZ ? 0 : 0
      if (!ops.some((o) => Math.abs(midC - o.center) < o.width / 2 + 0.75)) {
        columnPositions.push(sd.isZ ? [0, sd.fixed] : [sd.fixed, 0])
      }
      for (const op of ops) {
        for (const sgn of [-1, 1]) {
          const along = op.center + sgn * (op.width / 2 + 0.68)
          const cx = sd.isZ ? along : sd.fixed
          const cz = sd.isZ ? sd.fixed : along
          const nearExisting = columnPositions.some(([ox, oz]) => Math.abs(ox - cx) < 1.35 && Math.abs(oz - cz) < 1.35)
          const intrudes = ops.some((o) => Math.abs((sd.isZ ? cx : cz) - o.center) < o.width / 2 + 0.625)
          if (!nearExisting && !intrudes) columnPositions.push([cx, cz])
        }
      }
    }
    columnPositions.forEach(([x, z]) => {
      addBatchedBox(group, 1.25, wallHeight, 1.25, x, wallHeight / 2, z, materials.steel)
    })

    // 外立面幕墙窗带、竖向龙骨与水平腰线
    const bandY = wallHeight * 0.62
    addBatchedBox(group, workshop.width - 6, 2.1, 0.12, 0, bandY, -workshop.depth / 2 - 0.52, materials.glassBlue)
    addBatchedBox(group, workshop.width - 6, 2.1, 0.12, 0, bandY, workshop.depth / 2 + 0.52, materials.glassBlue)
    addBatchedBox(group, 0.12, 2.1, workshop.depth - 6, -workshop.width / 2 - 0.52, bandY, 0, materials.glassBlue)
    addBatchedBox(group, 0.12, 2.1, workshop.depth - 6, workshop.width / 2 + 0.52, bandY, 0, materials.glassBlue)
    const mullionCount = Math.max(5, Math.round(workshop.width / 12))
    for (let i = 0; i <= mullionCount; i += 1) {
      const mx = -workshop.width / 2 + 3 + (i / mullionCount) * (workshop.width - 6)
      addBatchedBox(group, 0.16, 3.4, 0.22, mx, bandY, -workshop.depth / 2 - 0.58, materials.steel)
      addBatchedBox(group, 0.16, 3.4, 0.22, mx, bandY, workshop.depth / 2 + 0.58, materials.steel)
    }
    const sideMullionCount = Math.max(4, Math.round(workshop.depth / 12))
    for (let i = 0; i <= sideMullionCount; i += 1) {
      const mz = -workshop.depth / 2 + 3 + (i / sideMullionCount) * (workshop.depth - 6)
      addBatchedBox(group, 0.22, 3.4, 0.16, -workshop.width / 2 - 0.58, bandY, mz, materials.steel)
      addBatchedBox(group, 0.22, 3.4, 0.16, workshop.width / 2 + 0.58, bandY, mz, materials.steel)
    }
    addBatchedBox(group, workshop.width + 0.2, 0.45, 0.36, 0, wallHeight * 0.82, -workshop.depth / 2 - 0.56, materials.steel)
    addBatchedBox(group, workshop.width + 0.2, 0.45, 0.36, 0, wallHeight * 0.82, workshop.depth / 2 + 0.56, materials.steel)

    // 南侧装卸门：门框 + 卷帘门 + 防撞柱
    if (workshop.kind === 'production') {
      const doorCount = workshop.id === 'assembly' ? 4 : 2
      for (let i = 0; i < doorCount; i += 1) {
        const dx = -workshop.width * 0.3 + i * (workshop.width * 0.6 / Math.max(1, doorCount - 1))
        addBatchedBox(group, 7.2, 5.6, 0.24, dx, 3.05, workshop.depth / 2 + 0.62, materials.darkSteel)
        addBatchedBox(group, 0.28, 5.8, 0.36, dx - 3.75, 3.1, workshop.depth / 2 + 0.66, materials.safetyYellow)
        addBatchedBox(group, 0.28, 5.8, 0.36, dx + 3.75, 3.1, workshop.depth / 2 + 0.66, materials.safetyYellow)
        addBatchedBox(group, 7.8, 0.28, 0.36, dx, 5.98, workshop.depth / 2 + 0.66, materials.safetyYellow)
        addBatchedBox(group, 0.42, 1.1, 0.42, dx - 4.2, 0.8, workshop.depth / 2 + 1.1, materials.safetyYellow)
        addBatchedBox(group, 0.42, 1.1, 0.42, dx + 4.2, 0.8, workshop.depth / 2 + 1.1, materials.safetyYellow)
      }
    }

    // 室内地坪分区线与安全通道
    addFloorStripe(group, workshop.width - 10, 0.18, 0, -workshop.depth / 2 + 5, materials.safetyYellow)
    addFloorStripe(group, workshop.width - 10, 0.18, 0, workshop.depth / 2 - 5, materials.safetyYellow)
    addFloorStripe(group, 0.18, workshop.depth - 10, -workshop.width / 2 + 5, 0, materials.safetyYellow)
    addFloorStripe(group, 0.18, workshop.depth - 10, workshop.width / 2 - 5, 0, materials.safetyYellow)
    addFloorStripe(group, workshop.width - 16, 0.34, 0, 0, materials.green)
    for (let i = 0; i < 3; i += 1) {
      const lx = -workshop.width * 0.3 + i * workshop.width * 0.3
      // 天花照明灯管必须归入 roofGroup：下钻剖切隐藏屋顶时同步隐藏，避免悬浮在半空遮挡产线/设备镜头
      addRoofPart(workshop.width * 0.22, 0.1, 0.22, lx, wallHeight - 1.1, 0, materials.emissiveWhite)
    }

    const outline = addEdges(group, workshop.width, wallHeight, workshop.depth, 0, wallHeight / 2, 0, workshop.accent, 0.65)
    buildingOutlines[workshop.id] = outline

    const label = makeLabel(
      'ft-label--workshop',
      group,
      new THREE.Vector3(0, wallHeight + 13, 0),
      `<b>${escapeHtml(workshop.name)}</b><span data-kpi></span>`,
    )
    labelRefs.workshops[workshop.id] = { el: label.el, object: label.object, kpi: label.el.querySelector('[data-kpi]') }

    const pick = makePickBox(
      workshop.width,
      wallHeight + 4,
      workshop.depth,
      0,
      (wallHeight + 4) / 2,
      0,
      {
        level: 'workshop',
        id: workshop.id,
        workshopId: workshop.id,
        name: workshop.name,
        nameEn: workshop.nameEn,
      },
      group,
    )
    pickables.global.push(pick)
    return group
  }

  // ===== 设备模型 =====
  const createStatusLed = (parent, y, x = 0, z = 0) => {
    const material = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.1,
    })
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 12), material)
    led.position.set(x, y, z)
    parent.add(led)
    return led
  }

  const createRobot = (device) => {
    const group = new THREE.Group()
    const body = device.stepKind === 'spray'
      ? materials.robotWhite
      : device.stepKind === 'assembly'
        ? materials.robotBlue
        : materials.robotYellow

    // 底座、地脚螺栓与回转台
    addMerged(group, materials.darkSteel, [
      partCyl(1.35, 1.55, 0.45, 0, 0.22, 0, { segments: 20 }),
      partCyl(1.15, 1.25, 0.24, 0, 0.57, 0, { segments: 20 }),
      partCyl(0.12, 0.12, 0.28, -1.1, 0.72, -1.1, { segments: 8 }),
      partCyl(0.12, 0.12, 0.28, 1.1, 0.72, -1.1, { segments: 8 }),
      partCyl(0.12, 0.12, 0.28, -1.1, 0.72, 1.1, { segments: 8 }),
      partCyl(0.12, 0.12, 0.28, 1.1, 0.72, 1.1, { segments: 8 }),
    ])
    addMerged(group, body, [
      partBox(1.72, 0.86, 1.72, 0, 1.05, 0),
      partBox(1.28, 0.46, 1.28, 0, 1.65, 0),
      partBox(0.5, 0.2, 1.92, 0, 0.9, 0),
    ])

    const shoulder = new THREE.Group()
    shoulder.position.set(0, 1.72, 0)
    group.add(shoulder)
    addMerged(shoulder, materials.darkSteel, [
      partCyl(0.7, 0.82, 0.55, 0, 0.12, 0, { rz: Math.PI / 2, segments: 18 }),
    ])
    addMerged(shoulder, body, [
      partBox(0.86, 2.9, 0.86, 0, 1.55, 0),
      partBox(0.55, 1.0, 0.55, 0, 0.72, 0),
      partBox(0.2, 2.4, 1.0, -0.5, 1.55, 0),
      partBox(0.2, 2.4, 1.0, 0.5, 1.55, 0),
      partBox(0.64, 0.45, 0.64, 0, 3.05, 0),
    ])
    addMerged(shoulder, materials.rubber, [
      partCyl(0.09, 0.09, 2.3, -0.55, 1.6, 0.46, { segments: 8 }),
      partCyl(0.08, 0.08, 1.7, 0.55, 1.45, -0.42, { segments: 8 }),
    ])

    const elbow = new THREE.Group()
    elbow.position.set(0, 3.2, 0)
    shoulder.add(elbow)
    addMerged(elbow, materials.darkSteel, [
      partCyl(0.55, 0.64, 0.5, 0, 0.08, 0, { rz: Math.PI / 2, segments: 16 }),
    ])
    addMerged(elbow, body, [
      partBox(0.68, 2.2, 0.68, 0, 1.15, 0),
      partBox(0.5, 0.9, 0.5, 0, 2.25, 0),
      partBox(0.16, 1.7, 0.86, -0.4, 1.15, 0),
      partBox(0.16, 1.7, 0.86, 0.4, 1.15, 0),
    ])
    addMerged(elbow, materials.rubber, [
      partCyl(0.075, 0.075, 1.6, 0.42, 1.2, 0.36, { segments: 8 }),
    ])

    const wrist = new THREE.Group()
    wrist.position.set(0, 2.55, 0)
    elbow.add(wrist)
    addMerged(wrist, materials.darkSteel, [
      partCyl(0.4, 0.47, 0.42, 0, 0.06, 0, { segments: 14 }),
    ])
    addMerged(wrist, body, [
      partCyl(0.34, 0.42, 0.52, 0, 0.34, 0, { segments: 14 }),
      partBox(0.56, 0.4, 0.56, 0, 0.64, 0),
    ])

    const toolGroup = new THREE.Group()
    wrist.add(toolGroup)
    let spark = null
    let mist = null
    if (device.stepKind === 'spray') {
      addMerged(toolGroup, materials.metalLight, [
        partCyl(0.18, 0.3, 1.2, 0, 1.0, 0, { segments: 12 }),
        partCyl(0.4, 0.12, 0.48, 0, 1.78, 0, { segments: 16 }),
        partBox(0.46, 0.55, 0.46, 0, 0.52, 0),
      ])
      addMerged(toolGroup, body, [
        partCyl(0.22, 0.22, 0.62, 0.42, 0.86, 0, { segments: 10 }),
        partBox(0.24, 0.3, 0.24, 0.42, 1.2, 0),
      ])
      mist = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.34, depthWrite: false }),
      )
      mist.position.set(0, 2.2, 0)
      toolGroup.add(mist)
    } else if (device.stepKind === 'assembly') {
      addMerged(toolGroup, materials.steel, [
        partCyl(0.16, 0.2, 1.0, 0, 0.95, 0, { segments: 12 }),
        partBox(0.32, 0.45, 0.8, 0, 1.5, 0),
        partBox(0.14, 0.55, 0.2, -0.26, 1.52, 0),
        partBox(0.14, 0.55, 0.2, 0.26, 1.52, 0),
      ])
      addMerged(toolGroup, materials.copper, [
        partCyl(0.08, 0.1, 0.36, 0, 1.05, 0, { segments: 8 }),
      ])
    } else {
      addMerged(toolGroup, materials.darkSteel, [
        partBox(0.44, 0.75, 0.44, 0, 0.95, 0),
        partBox(0.2, 1.5, 0.2, -0.58, 1.0, 0),
        partBox(0.2, 0.35, 0.2, -0.58, 1.8, 0),
        partBox(0.2, 0.35, 0.2, 0.48, 1.8, 0),
        partBox(1.3, 0.22, 0.22, 0, 1.96, 0),
      ])
      addMerged(toolGroup, materials.copper, [
        partCyl(0.1, 0.12, 0.42, -0.58, 2.2, 0, { segments: 8 }),
        partCyl(0.1, 0.12, 0.42, 0.48, 2.2, 0, { segments: 8 }),
      ])
      spark = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffb86b, transparent: true, opacity: 0.9 }),
      )
      spark.position.set(-0.05, 2.45, 0)
      spark.visible = false
      toolGroup.add(spark)
    }

    const led = createStatusLed(group, 2.35, 0.95, 0.72)
    return { group, led, joints: { shoulder, elbow, wrist }, kind: 'robot', spark, mist, toolKind: device.stepKind }
  }

  const createPress = (device) => {
    const group = new THREE.Group()
    addMerged(group, materials.concreteLight, [
      partBox(8.2, 0.55, 6.4, 0, 0.28, 0),
    ])
    addMerged(group, materials.darkSteel, [
      partBox(7.0, 1.0, 5.6, 0, 0.95, 0),
      partBox(5.8, 0.42, 4.8, 0, 1.62, 0),
      partBox(5.4, 0.36, 4.4, 0, 1.95, 0),
      partBox(0.5, 2.1, 0.5, -3.32, 3.2, 2.72, {}),
      partBox(0.5, 2.1, 0.5, 3.32, 3.2, 2.72, {}),
      partBox(6.9, 0.32, 0.32, 0, 4.15, 2.72, {}),
    ])
    addMerged(group, materials.steel, [
      partBox(1.0, 6.0, 1.0, -2.9, 4.1, -2.1),
      partBox(1.0, 6.0, 1.0, 2.9, 4.1, -2.1),
      partBox(1.0, 6.0, 1.0, -2.9, 4.1, 2.1),
      partBox(1.0, 6.0, 1.0, 2.9, 4.1, 2.1),
      partBox(7.2, 1.75, 5.8, 0, 7.85, 0),
      partBox(6.2, 0.45, 4.9, 0, 8.9, 0),
      partBox(0.36, 5.0, 4.7, -3.25, 4.2, 0),
      partBox(0.36, 5.0, 4.7, 3.25, 4.2, 0),
    ])
    addMerged(group, materials.metalLight, [
      partCyl(0.52, 0.52, 2.1, -1.8, 7.25, -1.2, { segments: 14 }),
      partCyl(0.52, 0.52, 2.1, 1.8, 7.25, -1.2, { segments: 14 }),
      partCyl(0.52, 0.52, 2.1, -1.8, 7.25, 1.2, { segments: 14 }),
      partCyl(0.52, 0.52, 2.1, 1.8, 7.25, 1.2, { segments: 14 }),
    ])
    addMerged(group, materials.darkSteel, [
      partCyl(1.5, 1.5, 0.85, -2.2, 8.8, 0, { rz: Math.PI / 2, segments: 20 }),
      partBox(2.4, 1.25, 2.4, 2.4, 8.75, 0),
      partBox(2.6, 0.4, 2.2, 2.4, 9.55, 0),
    ])
    const ram = new THREE.Group()
    ram.position.set(0, 5.15, 0)
    group.add(ram)
    addMerged(ram, materials.robotBlue, [
      partBox(4.8, 1.65, 4.0, 0, 0, 0),
      partBox(0.4, 1.2, 0.4, -2.25, 0.75, -1.75),
      partBox(0.4, 1.2, 0.4, 2.25, 0.75, -1.75),
      partBox(0.4, 1.2, 0.4, -2.25, 0.75, 1.75),
      partBox(0.4, 1.2, 0.4, 2.25, 0.75, 1.75),
    ])
    addMerged(ram, materials.steelLight, [
      partBox(4.45, 0.3, 3.6, 0, 0.95, 0),
    ])
    addMerged(group, materials.darkSteel, [
      partBox(2.6, 1.35, 2.0, -4.5, 0.9, 2.9),
      partBox(2.2, 0.2, 1.8, -4.5, 1.68, 2.9),
    ])
    const led = createStatusLed(group, 9.95, 2.4, 0)
    return { group, led, ram, baseRamY: 5.15, kind: 'press' }
  }

  const createFeeder = (device) => {
    const group = new THREE.Group()
    addMerged(group, materials.darkSteel, [
      partBox(4.6, 0.8, 3.8, 0, 0.55, 0),
      partBox(1.4, 1.5, 1.4, 0.9, 1.55, 0),
      partBox(2.8, 0.5, 2.4, 1.35, 1.25, 0),
    ])
    addMerged(group, materials.steel, [
      partCyl(1.5, 1.5, 2.4, -1.0, 2.45, 0, { rz: Math.PI / 2, segments: 20 }),
      partCyl(0.45, 0.45, 2.7, -1.0, 2.45, 0, { rz: Math.PI / 2, segments: 12 }),
      partBox(0.8, 2.5, 0.8, 1.9, 1.7, 0),
      partBox(2.4, 0.16, 2.2, 1.25, 1.55, 0),
    ])
    addMerged(group, materials.metalLight, [
      partCyl(0.22, 0.22, 2.0, 1.45, 1.95, -0.7, { rz: Math.PI / 2, segments: 10 }),
      partCyl(0.22, 0.22, 2.0, 1.45, 2.35, -0.7, { rz: Math.PI / 2, segments: 10 }),
      partCyl(0.22, 0.22, 2.0, 1.45, 2.75, -0.7, { rz: Math.PI / 2, segments: 10 }),
      partCyl(0.22, 0.22, 2.0, 1.45, 1.95, 0.7, { rz: Math.PI / 2, segments: 10 }),
      partCyl(0.22, 0.22, 2.0, 1.45, 2.35, 0.7, { rz: Math.PI / 2, segments: 10 }),
      partCyl(0.22, 0.22, 2.0, 1.45, 2.75, 0.7, { rz: Math.PI / 2, segments: 10 }),
    ])
    addMerged(group, materials.steelLight, [
      partBox(3.6, 0.12, 1.1, 0.6, 1.62, 0),
    ])
    const led = createStatusLed(group, 4.15, 1.9, 0)
    return { group, led, kind: 'feeder' }
  }

  const createAgv = () => {
    const group = new THREE.Group()
    addMerged(group, materials.darkSteel, [
      partBox(3.9, 0.25, 2.2, 0, 0.42, 0),
      partBox(3.6, 0.62, 1.9, 0, 0.86, 0),
      partBox(2.9, 0.18, 1.7, -0.1, 1.25, 0),
    ])
    addMerged(group, materials.hazard, [
      partBox(0.5, 0.18, 1.8, -1.95, 0.62, 0),
      partBox(0.5, 0.18, 1.8, 1.95, 0.62, 0),
    ])
    addMerged(group, materials.yellow, [
      partBox(3.0, 0.5, 1.72, -0.1, 1.55, 0),
      partBox(0.32, 0.22, 1.4, 1.95, 0.78, 0),
    ])
    addMerged(group, materials.tire, [
      partCyl(0.38, 0.38, 0.28, -1.2, 0.38, -1.0, { rx: Math.PI / 2, segments: 14 }),
      partCyl(0.38, 0.38, 0.28, 1.2, 0.38, -1.0, { rx: Math.PI / 2, segments: 14 }),
      partCyl(0.38, 0.38, 0.28, -1.2, 0.38, 1.0, { rx: Math.PI / 2, segments: 14 }),
      partCyl(0.38, 0.38, 0.28, 1.2, 0.38, 1.0, { rx: Math.PI / 2, segments: 14 }),
    ])
    addMerged(group, materials.metalLight, [
      partCyl(0.18, 0.18, 0.3, -1.2, 0.38, -1.0, { rx: Math.PI / 2, segments: 10 }),
      partCyl(0.18, 0.18, 0.3, 1.2, 0.38, -1.0, { rx: Math.PI / 2, segments: 10 }),
      partCyl(0.18, 0.18, 0.3, -1.2, 0.38, 1.0, { rx: Math.PI / 2, segments: 10 }),
      partCyl(0.18, 0.18, 0.3, 1.2, 0.38, 1.0, { rx: Math.PI / 2, segments: 10 }),
      partCyl(0.2, 0.24, 0.35, 1.0, 1.95, -0.55, { segments: 12 }),
      partCyl(0.08, 0.08, 1.0, 1.2, 2.1, 0.6, { segments: 8 }),
    ])
    addMerged(group, materials.cargo, [
      partBox(1.7, 0.75, 1.2, -0.4, 2.1, 0),
    ])
    addMerged(group, materials.emissiveCyan, [
      partBox(0.12, 0.1, 0.7, 2.12, 0.95, 0),
    ])
    const led = createStatusLed(group, 2.85, 1.2, 0.6)
    return { group, led, kind: 'agv' }
  }

  const createCrane = () => {
    const group = new THREE.Group()
    addMerged(group, materials.steel, [
      partBox(0.55, 8.5, 0.55, -4.2, 4.25, 0),
      partBox(0.55, 8.5, 0.55, 4.2, 4.25, 0),
      partBox(9.0, 0.55, 0.75, 0, 8.65, 0),
      partBox(0.22, 8.5, 0.22, -4.2, 4.25, -0.4),
      partBox(0.22, 8.5, 0.22, 4.2, 4.25, 0.4),
      partBox(0.18, 3.4, 0.18, -3.4, 6.4, 0, { rz: -0.45 }),
      partBox(0.18, 3.4, 0.18, 3.4, 6.4, 0, { rz: 0.45 }),
    ])
    addMerged(group, materials.safetyYellow, [
      partBox(9.2, 0.18, 0.2, 0, 8.95, 0),
      partBox(2.6, 1.4, 1.7, 3.0, 7.55, 0),
      partBox(2.2, 0.9, 1.4, 3.0, 8.55, 0),
    ])
    addMerged(group, materials.darkSteel, [
      partBox(1.2, 0.5, 1.2, 0, 8.4, 0),
      partBox(0.9, 0.55, 1.3, 3.0, 7.9, 0.3),
      partCyl(0.45, 0.45, 1.5, 0, 8.0, 0, { rz: Math.PI / 2, segments: 14 }),
    ])
    const hook = new THREE.Group()
    hook.position.set(0, 7.5, 0)
    group.add(hook)
    addMerged(hook, materials.darkSteel, [
      partBox(0.18, 2.4, 0.18, 0, -1.2, 0),
      partCyl(0.25, 0.25, 0.35, 0, -2.35, 0, { segments: 10 }),
      partBox(1.4, 0.35, 0.6, 0, -2.55, 0),
    ])
    addMerged(hook, materials.safetyYellow, [
      partBox(1.6, 0.2, 0.75, 0, -2.2, 0),
    ])
    const led = createStatusLed(group, 9.4, 0, 0.6)
    return { group, led, hook, baseHookY: 7.5, kind: 'crane' }
  }

  const createCooling = () => {
    const group = new THREE.Group()
    addMerged(group, materials.water, [
      partCyl(2.7, 3.0, 4.4, 0, 2.2, 0, { segments: 24 }),
      partCyl(3.15, 3.2, 0.55, 0, 0.3, 0, { segments: 24 }),
    ])
    addMerged(group, materials.darkSteel, [
      partCyl(2.25, 2.25, 0.4, 0, 4.6, 0, { segments: 24 }),
      partCyl(0.8, 0.8, 0.7, 0, 5.2, 0, { segments: 16 }),
    ])
    // 百叶格栅
    for (let i = 0; i < 7; i += 1) {
      addMerged(group, materials.steel, [
        partBox(4.8, 0.14, 0.18, 0, 1.1 + i * 0.42, 2.55, { ry: 0.02 }),
      ])
    }
    const fan = new THREE.Group()
    fan.position.set(0, 4.95, 0)
    group.add(fan)
    const blades = []
    for (let i = 0; i < 5; i += 1) {
      const blade = addBox(fan, 0.42, 0.14, 2.25, 0, 0, 0, materials.steel, { castShadow: false })
      blade.rotation.y = (i * Math.PI * 2) / 5
      blades.push(blade)
    }
    addMerged(group, materials.steel, [
      partBox(0.5, 2.2, 0.5, 3.4, 1.1, 0),
      partCyl(0.22, 0.22, 4.8, 3.8, 2.6, 0, { segments: 10 }),
      partCyl(0.22, 0.22, 2.2, 3.8, 1.1, 0, { rz: Math.PI / 2, segments: 10 }),
    ])
    const mist = new THREE.Group()
    for (let i = 0; i < 6; i += 1) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.5 + (i % 3) * 0.15, 7, 7),
        new THREE.MeshBasicMaterial({ color: 0xcfefff, transparent: true, opacity: 0.12, depthWrite: false }),
      )
      puff.position.set(Math.sin(i * 1.7) * 1.2, 5.4 + i * 0.55, Math.cos(i * 1.3) * 1.0)
      mist.add(puff)
    }
    group.add(mist)
    const led = createStatusLed(group, 5.7, 0, 2.1)
    return { group, led, fan, mist, kind: 'cooling' }
  }

  const createDeviceVisual = (device) => {
    if (device.kind === 'press') return createPress(device)
    if (device.kind === 'feeder') return createFeeder(device)
    if (device.kind === 'agv') return createAgv(device)
    if (device.kind === 'crane') return createCrane(device)
    if (device.kind === 'cooling') return createCooling(device)
    return createRobot(device)
  }

  // ===== 工件与整车 =====
  const createCar = (colorMaterial = materials.carBody) => {
    const group = new THREE.Group()
    addMerged(group, colorMaterial, [
      partBox(4.7, 0.55, 2.0, 0, 1.08, 0),
      partBox(1.4, 0.28, 1.86, 1.55, 1.4, 0),
      partBox(1.0, 0.26, 1.86, -1.85, 1.4, 0),
      partBox(2.2, 0.18, 1.68, -0.2, 2.12, 0),
      partBox(0.16, 0.62, 0.18, 0.9, 1.7, -0.86),
      partBox(0.16, 0.62, 0.18, 0.9, 1.7, 0.86),
      partBox(0.16, 0.62, 0.18, -1.35, 1.7, -0.86),
      partBox(0.16, 0.62, 0.18, -1.35, 1.7, 0.86),
      partBox(2.7, 0.18, 0.18, -0.2, 0.84, -1.0),
      partBox(2.7, 0.18, 0.18, -0.2, 0.84, 1.0),
      partBox(0.34, 0.16, 0.16, 1.15, 1.72, -1.1),
      partBox(0.34, 0.16, 0.16, 1.15, 1.72, 1.1),
    ])
    addMerged(group, materials.glassDark, [
      partBox(0.1, 0.56, 1.48, 0.98, 1.78, 0, { rz: -0.22 }),
      partBox(0.1, 0.56, 1.48, -1.42, 1.78, 0, { rz: 0.22 }),
      partBox(1.9, 0.4, 0.08, -0.2, 1.78, -0.86),
      partBox(1.9, 0.4, 0.08, -0.2, 1.78, 0.86),
    ])
    addMerged(group, materials.carDark, [
      partBox(0.38, 0.34, 1.9, 2.3, 0.85, 0),
      partBox(0.38, 0.34, 1.9, -2.3, 0.85, 0),
      partBox(4.6, 0.12, 1.8, 0, 0.72, 0),
    ])
    addMerged(group, materials.tire, [
      partCyl(0.46, 0.46, 0.28, -1.45, 0.5, -0.98, { rx: Math.PI / 2, segments: 16 }),
      partCyl(0.46, 0.46, 0.28, 1.45, 0.5, -0.98, { rx: Math.PI / 2, segments: 16 }),
      partCyl(0.46, 0.46, 0.28, -1.45, 0.5, 0.98, { rx: Math.PI / 2, segments: 16 }),
      partCyl(0.46, 0.46, 0.28, 1.45, 0.5, 0.98, { rx: Math.PI / 2, segments: 16 }),
    ])
    addMerged(group, materials.metalLight, [
      partCyl(0.23, 0.23, 0.31, -1.45, 0.5, -0.98, { rx: Math.PI / 2, segments: 12 }),
      partCyl(0.23, 0.23, 0.31, 1.45, 0.5, -0.98, { rx: Math.PI / 2, segments: 12 }),
      partCyl(0.23, 0.23, 0.31, -1.45, 0.5, 0.98, { rx: Math.PI / 2, segments: 12 }),
      partCyl(0.23, 0.23, 0.31, 1.45, 0.5, 0.98, { rx: Math.PI / 2, segments: 12 }),
    ])
    addMerged(group, materials.emissiveWhite, [
      partBox(0.08, 0.16, 0.55, 2.38, 1.12, -0.58),
      partBox(0.08, 0.16, 0.55, 2.38, 1.12, 0.58),
    ])
    addMerged(group, materials.emissiveRed, [
      partBox(0.08, 0.16, 0.55, -2.38, 1.12, -0.58),
      partBox(0.08, 0.16, 0.55, -2.38, 1.12, 0.58),
    ])
    addMerged(group, materials.steel, [
      partCyl(0.04, 0.04, 0.55, -0.7, 2.46, 0, { segments: 6 }),
    ])
    return group
  }

  const createCarBody = () => {
    const group = new THREE.Group()
    addMerged(group, materials.carBody, [
      partBox(4.5, 0.58, 1.9, 0, 1.02, 0),
      partBox(2.3, 0.18, 1.62, -0.2, 1.98, 0),
      partBox(1.3, 0.22, 1.78, 1.55, 1.32, 0),
      partBox(0.95, 0.22, 1.78, -1.8, 1.32, 0),
      partBox(0.18, 0.72, 0.18, 0.9, 1.62, -0.84),
      partBox(0.18, 0.72, 0.18, 0.9, 1.62, 0.84),
      partBox(0.18, 0.72, 0.18, -1.35, 1.62, -0.84),
      partBox(0.18, 0.72, 0.18, -1.35, 1.62, 0.84),
    ])
    addMerged(group, materials.glassDark, [
      partBox(0.08, 0.52, 1.45, 0.95, 1.66, 0, { rz: -0.22 }),
      partBox(0.08, 0.52, 1.45, -1.42, 1.66, 0, { rz: 0.22 }),
      partBox(1.9, 0.36, 0.07, -0.2, 1.66, -0.84),
      partBox(1.9, 0.36, 0.07, -0.2, 1.66, 0.84),
    ])
    addMerged(group, materials.darkSteel, [
      partBox(4.2, 0.2, 1.7, 0, 0.72, 0),
    ])
    return group
  }

  const createWeldingFrame = () => {
    const group = new THREE.Group()
    addMerged(group, materials.darkSteel, [
      partBox(4.4, 0.22, 1.9, 0, 0.9, 0),
      partBox(4.0, 0.16, 0.18, 0, 1.28, -0.86),
      partBox(4.0, 0.16, 0.18, 0, 1.28, 0.86),
      partBox(0.18, 1.25, 0.18, -1.5, 1.55, -0.84),
      partBox(0.18, 1.25, 0.18, -1.5, 1.55, 0.84),
      partBox(0.18, 1.25, 0.18, 1.3, 1.55, -0.84),
      partBox(0.18, 1.25, 0.18, 1.3, 1.55, 0.84),
    ])
    addMerged(group, materials.steel, [
      partBox(2.5, 0.18, 0.18, -0.2, 2.12, -0.84),
      partBox(2.5, 0.18, 0.18, -0.2, 2.12, 0.84),
      partBox(0.18, 0.18, 1.7, 0.9, 1.78, 0),
      partBox(0.18, 0.18, 1.7, -1.35, 1.78, 0),
      partBox(0.18, 0.18, 1.7, -0.2, 1.25, 0),
      partBox(3.6, 0.14, 0.16, 0, 1.05, -0.55),
      partBox(3.6, 0.14, 0.16, 0, 1.05, 0.55),
    ])
    addMerged(group, materials.copper, [
      partCyl(0.08, 0.08, 0.12, -1.5, 2.15, -0.84, { segments: 6 }),
      partCyl(0.08, 0.08, 0.12, 1.3, 2.15, -0.84, { segments: 6 }),
      partCyl(0.08, 0.08, 0.12, -1.5, 2.15, 0.84, { segments: 6 }),
      partCyl(0.08, 0.08, 0.12, 1.3, 2.15, 0.84, { segments: 6 }),
    ])
    return group
  }

  const createWorkpiece = (stage, index) => {
    if (stage === 'stamping') {
      const group = new THREE.Group()
      addMerged(group, index % 2 ? materials.steelLight : materials.white, [
        partBox(4.4, 0.12, 2.8, 0, 0.08, 0),
        partBox(3.8, 0.08, 0.18, 0, 0.17, -0.85),
        partBox(3.8, 0.08, 0.18, 0, 0.17, 0),
        partBox(3.8, 0.08, 0.18, 0, 0.17, 0.85),
        partBox(0.18, 0.08, 2.3, -1.5, 0.17, 0),
        partBox(0.18, 0.08, 2.3, 1.5, 0.17, 0),
      ])
      return group
    }
    if (stage === 'welding') return createWeldingFrame()
    if (stage === 'paint') return createCarBody()
    const palette = [materials.carBody, materials.blue, materials.white]
    return createCar(palette[index % palette.length])
  }

  // ===== 车间内部：产线、设备、工件 =====
  const buildLine = (line) => {
    const workshopGroup = buildingGroups[line.workshopId]
    if (!workshopGroup) return
    const lineGroup = new THREE.Group()
    // line.x/z 是世界坐标，lineGroup 挂在车间组下，必须换算成相对车间的局部坐标。
    lineGroup.position.set(line.x - WORKSHOP_BY_ID[line.workshopId].x, 0, line.z - WORKSHOP_BY_ID[line.workshopId].z)
    lineGroup.userData.lineId = line.id
    workshopGroup.add(lineGroup)
    lineGroups[line.id] = lineGroup

    // 输送机机架与侧梁：真实皮带线由下方机架、金属侧梁、橡胶带面和驱动端组成。
    addBatchedBox(lineGroup, line.length, 0.3, line.width * 0.62, 0, 1.16, 0, materials.darkSteel)
    addBatchedBox(lineGroup, line.length, 0.34, 0.26, 0, 1.34, -line.width * 0.31, materials.steel)
    addBatchedBox(lineGroup, line.length, 0.34, 0.26, 0, 1.34, line.width * 0.31, materials.steel)
    addBatchedBox(lineGroup, line.length, 0.16, 0.1, 0, 1.24, -line.width * 0.32, materials.rubber)
    addBatchedBox(lineGroup, line.length, 0.16, 0.1, 0, 1.24, line.width * 0.32, materials.rubber)
    const beltMaterial = createBeltMaterial(line)
    const belt = new THREE.Mesh(
      new THREE.PlaneGeometry(line.length - 1.6, line.width * 0.52),
      beltMaterial,
    )
    belt.rotation.x = -Math.PI / 2
    belt.position.set(0, 1.405, 0)
    lineGroup.add(belt)
    lineBeltTextures[line.id] = beltMaterial.map
    // 带面两侧压边
    addBatchedBox(lineGroup, line.length - 1.6, 0.06, 0.12, 0, 1.44, -line.width * 0.27, materials.darkSteel)
    addBatchedBox(lineGroup, line.length - 1.6, 0.06, 0.12, 0, 1.44, line.width * 0.27, materials.darkSteel)
    // 侧梁螺栓
    const boltCount = Math.max(6, Math.round(line.length / 4))
    for (let i = 0; i <= boltCount; i += 1) {
      const bx = -line.length / 2 + (i / boltCount) * line.length
      addBatchedBox(lineGroup, 0.16, 0.1, 0.16, bx, 1.52, -line.width * 0.31, materials.steelLight)
      addBatchedBox(lineGroup, 0.16, 0.1, 0.16, bx, 1.52, line.width * 0.31, materials.steelLight)
    }
    const glowMaterial = new THREE.MeshStandardMaterial({
      color: line.color,
      emissive: line.color,
      emissiveIntensity: 1.2,
      roughness: 0.32,
      metalness: 0.2,
    })
    addBox(lineGroup, line.length - 2.0, 0.06, 0.08, 0, 1.54, -line.width * 0.32, glowMaterial, { castShadow: false, receiveShadow: false })
    lineGlow[line.id] = glowMaterial

    // 输送线细节：支腿、驱动电机/减速机、张紧端、安全通道线、控制柜与三色灯柱
    const driveX = line.length / 2 - 3.2
    addBatchedBox(lineGroup, 1.5, 1.15, 1.15, driveX, 1.25, -line.width / 2 - 0.85, materials.metalLight)
    addBatchedCylinder(lineGroup, 0.56, 0.56, 1.35, driveX, 1.25, -line.width / 2 - 1.8, materials.darkSteel, { rotationZ: Math.PI / 2 })
    addBatchedCylinder(lineGroup, 0.2, 0.2, 0.55, driveX, 1.25, -line.width / 2 - 1.1, materials.steel, { rotationZ: Math.PI / 2 })
    addBatchedBox(lineGroup, 0.8, 0.45, 0.7, -line.length / 2 + 2.8, 0.9, line.width / 2 + 0.55, materials.darkSteel)
    const legCount = Math.max(3, Math.round(line.length / 12))
    for (let i = 0; i <= legCount; i += 1) {
      const lx = -line.length / 2 + (i / legCount) * line.length
      addBatchedBox(lineGroup, 0.24, 0.5, 0.24, lx, 0.925, -line.width * 0.28, materials.darkSteel)
      addBatchedBox(lineGroup, 0.24, 0.5, 0.24, lx, 0.925, line.width * 0.28, materials.darkSteel)
    }
    addFloorStripe(lineGroup, line.length + 4, 0.18, 0, -line.width / 2 - 1.3, materials.safetyYellow)
    addFloorStripe(lineGroup, line.length + 4, 0.18, 0, line.width / 2 + 1.3, materials.safetyYellow)
    addFloorStripe(lineGroup, line.length + 4, 0.28, 0, line.width / 2 + 4.2, materials.green)
    addControlCabinet(lineGroup, -line.length / 2 + 6, line.width / 2 + 2.4, Math.PI, 1)
    addControlCabinet(lineGroup, line.length / 2 - 6, line.width / 2 + 2.4, Math.PI, 1)
    addLightTower(lineGroup, -line.length / 2 + 2.5, line.width / 2 + 3.1, 6.2)

    const beaconMaterial = new THREE.MeshStandardMaterial({
      color: line.color,
      emissive: line.color,
      emissiveIntensity: 1.6,
      roughness: 0.25,
      metalness: 0.15,
    })
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 12), beaconMaterial)
    beacon.position.set(-line.length / 2 + 2.5, 7.95, line.width / 2 + 3.1)
    lineGroup.add(beacon)
    lineBeacons[line.id] = beaconMaterial

    // 线体工位标识：白车身/整车通过同一相位推进，保证与仿真节拍一致
    const workpieces = []
    const workpieceCount = LINE_WIP_SLOTS[line.stage] || 4
    const workpieceBaseY = {
      stamping: 1.385,
      welding: 0.61,
      paint: 0.785,
      assembly: 1.36,
    }[line.stage] ?? 1.4
    for (let i = 0; i < workpieceCount; i += 1) {
      const piece = createWorkpiece(line.stage, i)
      piece.position.y = workpieceBaseY
      piece.userData.baseY = workpieceBaseY
      lineGroup.add(piece)
      workpieces.push(piece)
    }
    lineWorkpieces[line.id] = workpieces

    // 线首上料棚 / 线尾下料接驳棚（外置侧墙+顶盖，侧墙落在机架外侧地面，不碰皮带与附件；与裁剪面配合隐藏回绕）
    const wPath = lineWrapPathX(line)
    lineClipPlanes[line.id] = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), -(line.x + (-line.length / 2 + 5.0))), // 保留 x >= 线首棚口
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), line.x + (line.length / 2 - 5.2)), // 保留 x <= 线尾棚口
    ]
    // 线首/线尾上下料棚：几何盒由纯函数 endHoodBoxes 统一推导（与静态防穿模测试同源），
    // 侧墙避让侧梁/胶条/灯带，涂装线尾棚侧墙避让烘干炉侧壁且顶盖高于炉顶板，立柱位于侧墙外与棚口外。
    const hoodMatByKind = { sideWall: materials.darkSteel, roof: materials.darkSteel, roofStrip: materials.emissiveCyan, bollard: materials.safetyYellow }
    const buildEndHood = (isTail) => {
      for (const b of endHoodBoxes(line, isTail)) {
        addBatchedBox(lineGroup, b.w, b.h, b.d, b.cx, b.cy, b.cz, hoodMatByKind[b.kind] || materials.darkSteel)
      }
    }
    buildEndHood(false) // 线首上料棚（内侧开口精确对齐线首裁剪面 -L/2+5.0）
    buildEndHood(true)  // 线尾下料接驳棚（内侧开口精确对齐线尾裁剪面 +L/2-5.2）
    for (const p of workpieces) applyLineClipping(p, line.id)

    if (line.stage === 'stamping') {
      // 冲压线：上料台与板料垛放在线侧料车上（不压在皮带机架上），取消横跨皮带端墙的整圈围栏
      const half = line.length / 2
      addBatchedBox(lineGroup, 6.2, 0.55, 3.6, -half + 13, 0.92, -line.width / 2 - 3.4, materials.darkSteel)
      addBatchedBox(lineGroup, 6.2, 0.55, 3.6, half - 13, 0.92, line.width / 2 + 3.4, materials.darkSteel)
      for (let i = 0; i < 3; i += 1) {
        addBatchedBox(lineGroup, 4.8, 0.12, 2.4, half - 13, 1.26 + i * 0.15, line.width / 2 + 3.4, materials.steelLight)
      }
      addBatchedBox(lineGroup, 3.2, 2.2, 3.2, half - 4, 1.25, line.width / 2 + 3.2, materials.darkSteel)
      addBatchedBox(lineGroup, 3.0, 0.25, 3.0, half - 4, 2.42, line.width / 2 + 3.2, materials.safetyOrange)
      addBatchedBox(lineGroup, 4.6, 0.7, 2.8, -half + 4, 0.9, -line.width / 2 - 3.0, materials.steel)
      addBatchedBox(lineGroup, 0.5, 0.5, 3.4, -half + 2, 0.75, -line.width / 2 - 3.0, materials.darkSteel)
      addBatchedBox(lineGroup, 0.5, 0.5, 3.4, -half + 6, 0.75, -line.width / 2 - 3.0, materials.darkSteel)
      // 线首开卷机出料口到皮带西端的无缝衔接桥板（底面高于机架主箱顶面 1.31m 不穿插，顶面精确 1.405m 与皮带面平齐）
      const beltWestLocal = -half + 0.8
      const bridgeStartX = -half - 0.04
      const bridgeEndX = beltWestLocal - 0.03
      if (bridgeEndX > bridgeStartX + 0.02) {
        addBatchedBox(lineGroup, bridgeEndX - bridgeStartX, 0.07, 2.0, (bridgeStartX + bridgeEndX) / 2, BELT_TOP_Y - 0.035, 0, materials.metalLight)
      }
      for (const side of [-1, 1]) {
        addBatchedBox(lineGroup, line.length - 8, 0.55, 0.55, 0, 9.4, side * (line.width / 2 + 3.2), materials.steel)
      }
      const craneX = -half + 6
      addBatchedBox(lineGroup, 0.7, 0.7, line.width + 7, craneX, 10.7, 0, materials.hazard)
      addBatchedBox(lineGroup, 0.16, 4.6, 0.16, craneX, 8.4, 0, materials.darkSteel)
      addBatchedBox(lineGroup, 1.6, 0.45, 0.55, craneX, 6.1, 0, materials.safetyYellow)
    }

    // 机器人安全岛：U 型三面围栏（左/右/后侧，朝皮带作业侧完全敞开 + 光栅柱），彻底消除栏杆与机械臂干涉
    if (line.stage === 'welding' || line.stage === 'assembly') {
      const robots = DEVICES.filter((item) => item.lineId === line.id && item.kind === 'robot')
      robots.forEach((robot) => {
        const rx = robot.x - line.x
        const rz = robot.z - line.z
        const side = Math.sign(rz) || 1
        const zBack = rz + side * 2.65
        const zFrontSide = rz - side * 1.25 // 侧栏前端距线中心仍 ≥ sideOffset-1.25，不越过输送机机架
        addFenceRun(lineGroup, rx - 2.45, zBack, rx + 2.45, zBack, 2.1, materials.safetyYellow)
        addFenceRun(lineGroup, rx - 2.45, zBack, rx - 2.45, zFrontSide, 2.1, materials.safetyYellow)
        addFenceRun(lineGroup, rx + 2.45, zBack, rx + 2.45, zFrontSide, 2.1, materials.safetyYellow)
        // 朝工件侧两根橙色安全光栅柱（中间完全敞开）
        addBatchedBox(lineGroup, 0.14, 2.2, 0.14, rx - 2.45, FLOOR_Y + 1.1, zFrontSide, materials.safetyOrange)
        addBatchedBox(lineGroup, 0.14, 2.2, 0.14, rx + 2.45, FLOOR_Y + 1.1, zFrontSide, materials.safetyOrange)
      })
    }

    if (line.stage === 'welding') {
      // 焊装线：线尾外侧的工具/电缆架（避开线间接驳通道 X 区）
      addBatchedBox(lineGroup, 5.2, 2.0, 2.2, -line.length / 2 + 6, 1.15, -line.width / 2 - 3.2, materials.darkSteel)
      addBatchedCylinder(lineGroup, 0.85, 0.85, 2.0, -line.length / 2 + 6, 2.7, -line.width / 2 - 3.2, materials.steel, { rotationZ: Math.PI / 2 })
      addBatchedBox(lineGroup, 4.8, 1.2, 2.0, line.length / 2 - 14, 0.85, -line.width / 2 - 3.1, materials.rack)
      for (let i = 0; i < 4; i += 1) {
        addBatchedBox(lineGroup, 0.8, 0.8, 1.2, line.length / 2 - 15.6 + i * 1.1, 1.75, -line.width / 2 - 3.1, materials.darkSteel)
      }
    }

    if (line.stage === 'paint') {
      const booth = new THREE.Group()
      booth.position.set(0, 0, 0)
      lineGroup.add(booth)
      const boothLength = line.length * 0.76
      const boothHeight = 9.0
      const boothDepth = line.width + 5
      const boothShellMat = materials.glassWhite.clone()
      boothShellMat.transparent = true
      boothShellMat.opacity = 0.72
      boothShellMat.depthWrite = true
      lineBoothMaterials[line.id] = boothShellMat
      // 喷房改空心围护（两侧壁 + 两端带中央物料门洞的门墙，物料从门洞自由穿行不穿实体墙）
      const portalHalfW = 2.3
      const portalTopY = 4.8
      const sideWallSegDepth = (boothDepth - portalHalfW * 2) / 2
      addBatchedBox(booth, boothLength, boothHeight, 0.14, 0, boothHeight / 2, -boothDepth / 2, boothShellMat)
      addBatchedBox(booth, boothLength, boothHeight, 0.14, 0, boothHeight / 2, boothDepth / 2, boothShellMat)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const segZ = sz * (portalHalfW + sideWallSegDepth / 2)
          addBatchedBox(booth, 0.16, boothHeight, sideWallSegDepth, sx * (boothLength / 2), boothHeight / 2, segZ, boothShellMat)
        }
        addBatchedBox(
          booth,
          0.16,
          boothHeight - portalTopY,
          portalHalfW * 2,
          sx * (boothLength / 2),
          (portalTopY + boothHeight) / 2,
          0,
          boothShellMat,
        )
      }
      addEdges(booth, boothLength, boothHeight, boothDepth, 0, boothHeight / 2, 0, 0xa78bfa, 0.42)
      // 喷房钢柱外移至侧壁外侧，避开机械臂工作包络
      for (let i = 0; i <= 6; i += 1) {
        const px = -boothLength / 2 + (i / 6) * boothLength
        addBatchedBox(booth, 0.3, boothHeight, 0.3, px, boothHeight / 2, -boothDepth / 2 - 0.2, materials.steel)
        addBatchedBox(booth, 0.3, boothHeight, 0.3, px, boothHeight / 2, boothDepth / 2 + 0.2, materials.steel)
      }
      // 顶板与送风管改为独立 Mesh（不进静态合批），以便产线/设备级剖切时整组隐藏
      const boothRoof = new THREE.Group()
      booth.add(boothRoof)
      lineBoothRoofGroups[line.id] = boothRoof
      const slabGeo = new THREE.BoxGeometry(boothLength, 0.38, boothDepth)
      const slab = new THREE.Mesh(slabGeo, materials.steel)
      slab.position.set(0, boothHeight + 0.2, 0)
      boothRoof.add(slab)
      for (const side of [-1, 1]) {
        addBatchedBox(booth, boothLength - 3, 3.2, 0.14, 0, 4.8, side * (boothDepth / 2 + 0.12), materials.glassBlue)
        addBatchedBox(booth, boothLength - 3, 0.35, 0.24, 0, 3.1, side * (boothDepth / 2 + 0.12), materials.steel)
      }
      for (let i = 0; i < 3; i += 1) {
        const dx = -boothLength * 0.28 + i * boothLength * 0.28
        const duct = new THREE.Mesh(cylinderGeometry(0.85, 0.85, 6.2, 12), materials.steel)
        duct.rotation.z = Math.PI / 2
        duct.position.set(dx, boothHeight + 3.1, 0)
        boothRoof.add(duct)
        addBatchedBox(booth, 1.6, 0.5, 1.6, dx, boothHeight + 0.65, 0, materials.metalLight)
      }
      // 烘干炉改空心隧道：两侧保温壁在皮带机架外侧，顶板远高于工件，两端敞口让车身自由通过
      const ovenLength = line.length * 0.2
      const ovenX = line.length / 2 - ovenLength / 2 - 1.5
      const tunnelHalfZ = 4.9
      addBatchedBox(booth, ovenLength, 4.4, 0.24, ovenX, 2.875, -tunnelHalfZ, materials.darkSteel)
      addBatchedBox(booth, ovenLength, 4.4, 0.24, ovenX, 2.875, tunnelHalfZ, materials.darkSteel)
      addBatchedBox(booth, ovenLength + 0.4, 0.35, tunnelHalfZ * 2 + 0.5, ovenX, 5.25, 0, materials.darkSteel)
      // 加热灯管贴侧壁内侧布置（Z=±4.55m，远离皮带与车身），不再横穿输送通道
      for (const sz of [-1, 1]) {
        addBatchedBox(booth, ovenLength - 1.6, 0.16, 0.1, ovenX, 2.5, sz * (tunnelHalfZ - 0.28), materials.emissiveAmber)
        addBatchedBox(booth, ovenLength - 1.6, 0.16, 0.1, ovenX, 3.3, sz * (tunnelHalfZ - 0.28), materials.emissiveAmber)
      }
      // 前处理药剂供给柜移到线侧（原实心箱曾压在皮带首端与工件干涉）
      addBatchedBox(booth, 5.2, 2.4, 2.4, -line.length / 2 + 12, 1.6, line.width / 2 + 4.8, materials.metalLight)
      addBatchedCylinder(booth, 0.5, 0.5, 3.0, -line.length / 2 + 10.5, 3.3, line.width / 2 + 4.8, materials.steel)
      addBatchedBox(booth, 2.2, 2.6, 1.8, line.length / 2 - 12, 1.4, -line.width / 2 - 3.2, materials.rack)
      addBatchedBox(booth, line.length - 4, 0.24, 0.34, 0, 7.9, 0, materials.steel)
    }

    if (line.stage === 'assembly') {
      for (let i = 0; i < 6; i += 1) {
        const x = -line.length / 2 + 18 + i * ((line.length - 36) / 5)
        addBatchedBox(lineGroup, 0.45, 8.6, 0.45, x, 4.3, -line.width / 2 - 4.6, materials.steel)
        addBatchedBox(lineGroup, 0.45, 8.6, 0.45, x, 4.3, line.width / 2 + 4.6, materials.steel)
        addBatchedBox(lineGroup, 0.6, 0.5, line.width + 10, x, 8.75, 0, materials.steel)
        addBatchedBox(lineGroup, 1.0, 0.35, 1.0, x, 8.45, 0, materials.darkSteel)
      }
      // 轮胎架 / 座椅料架 / 工具平衡器
      for (let i = 0; i < 5; i += 1) {
        const tx = -line.length / 2 + 24 + i * 48
        for (let stack = 0; stack < 4; stack += 1) {
          addBatchedCylinder(lineGroup, 0.62, 0.62, 0.32, tx, 1.05 + stack * 0.34, -line.width / 2 - 6.8, materials.tire)
        }
        addBatchedBox(lineGroup, 3.4, 1.0, 2.0, tx + 4, 0.9, line.width / 2 + 6.4, materials.rack)
        addBatchedBox(lineGroup, 2.8, 1.1, 1.6, tx + 4, 1.9, line.width / 2 + 6.4, materials.cargo)
      }
      // 下线检测灯门
      const archX = line.length / 2 - 10
      addBatchedBox(lineGroup, 0.5, 5.4, 0.5, archX, 2.7, -line.width / 2 - 2.6, materials.steel)
      addBatchedBox(lineGroup, 0.5, 5.4, 0.5, archX, 2.7, line.width / 2 + 2.6, materials.steel)
      addBatchedBox(lineGroup, 0.65, 0.55, line.width + 6, archX, 5.45, 0, materials.steel)
      addBatchedBox(lineGroup, 0.12, 0.28, line.width + 3.5, archX, 5.08, 0, materials.emissiveWhite)
      addBatchedBox(lineGroup, 0.18, 0.18, line.width + 2, archX, 4.6, 0, materials.emissiveCyan)
    }

    const lineLabel = makeLabel(
      'ft-label--line',
      lineGroup,
      new THREE.Vector3(0, 13, 0),
      `<b>${escapeHtml(line.name)}</b><span data-kpi></span>`,
    )
    lineLabels[line.id] = { el: lineLabel.el, object: lineLabel.object, kpi: lineLabel.el.querySelector('[data-kpi]') }

    const linePick = makePickBox(
      line.length,
      9,
      line.width + 4,
      0,
      4.5,
      0,
      {
        level: 'line',
        id: line.id,
        workshopId: line.workshopId,
        name: line.name,
        nameEn: line.nameEn,
      },
      lineGroup,
    )
    pickables.workshop.push(linePick)

    for (const device of DEVICES.filter((item) => item.lineId === line.id)) {
      const visual = createDeviceVisual(device)
      const localX = device.x - line.x
      const localZ = device.z - line.z
      const mount = deviceMountTransform(device)
      const deviceFloorY = mount.floorY
      visual.group.position.set(localX, deviceFloorY, localZ)
      visual.baseY = deviceFloorY
      if (device.kind === 'robot') {
        const side = Math.sign(localZ) || 1
        // 机器人本地 +Z 指向产线中心：IK 沿本地 +Z 精确伸向工件侧围
        visual.group.rotation.y = side > 0 ? Math.PI : 0
        visual.sideOffset = Math.abs(localZ) || 5.6
      } else {
        // 开卷机/压力机等跨皮带设备安装位姿由 deviceMountTransform 统一给定（feeder/press 偏航恒 0，无旋转侵入）
        visual.group.rotation.y = mount.rotationY
      }
      visual.group.userData.deviceId = device.id
      lineGroup.add(visual.group)
      deviceVisuals[device.id] = visual

      const deviceLabel = makeLabel(
        'ft-label--device',
        visual.group,
        new THREE.Vector3(0, {
          press: 11.6,
          robot: 9.2,
          feeder: 5.4,
          agv: 4.6,
          crane: 10.6,
          cooling: 7.4,
        }[device.kind] || 8.4, 0),
        `<b>${escapeHtml(device.name)}</b><span data-kpi></span>`,
      )
      deviceLabels[device.id] = { el: deviceLabel.el, object: deviceLabel.object, kpi: deviceLabel.el.querySelector('[data-kpi]') }

      const pick = makePickBox(
        5.2,
        8.8,
        5.2,
        localX,
        4.4,
        localZ,
        {
          level: 'device',
          id: device.id,
          lineId: line.id,
          workshopId: line.workshopId,
          name: device.name,
          nameEn: device.nameEn,
        },
        lineGroup,
      )
      pickables.line.push(pick)
    }
  }

  const buildSupportDevice = (device) => {
    const workshopGroup = buildingGroups[device.workshopId]
    if (!workshopGroup) return
    const visual = createDeviceVisual(device)
    const baseY = device.kind === 'cooling' ? 0.65 : 0.675
    visual.group.position.set(device.x - WORKSHOP_BY_ID[device.workshopId].x, baseY, device.z - WORKSHOP_BY_ID[device.workshopId].z)
    visual.baseY = baseY
    visual.group.rotation.y = (device.index % 4) * 0.25
    visual.group.userData.deviceId = device.id
    workshopGroup.add(visual.group)
    deviceVisuals[device.id] = visual
  }

  const buildLogisticsRacks = () => {
    const group = buildingGroups.logistics
    if (!group) return
    // 高位货架：立柱 + 横梁 + 托盘货物，三层层高
    for (let row = 0; row < 4; row += 1) {
      const z = -30 + row * 20
      for (let bay = 0; bay <= 14; bay += 1) {
        const x = -28 + bay * 4
        addBatchedBox(group, 0.28, 9.2, 0.28, x, 4.6, z, materials.rack)
        addBatchedBox(group, 0.28, 9.2, 0.28, x, 4.6, z + 2.8, materials.rack)
      }
      for (let level = 0; level < 3; level += 1) {
        const y = 1.0 + level * 3.1
        addBatchedBox(group, 60, 0.32, 0.32, 0, y, z, materials.rack)
        addBatchedBox(group, 60, 0.32, 0.32, 0, y, z + 2.8, materials.rack)
        for (let j = 0; j < 8; j += 1) {
          const cargoMat = (j + level + row) % 3 === 0 ? materials.cargo : (j + row) % 2 ? materials.rack : materials.metalLight
          addBatchedBox(group, 4.4, 2.1, 2.2, -25 + j * 7.2, y + 1.25, z + 1.4, cargoMat)
          addBatchedBox(group, 4.7, 0.16, 2.5, -25 + j * 7.2, y + 0.24, z + 1.4, materials.rack)
        }
      }
    }
    // 分拣输送线与托盘区
    addBatchedBox(group, 54, 0.5, 3.2, 0, 1.1, 0, materials.conveyor)
    for (let i = 0; i < 16; i += 1) {
      addBatchedBox(group, 0.22, 0.1, 2.8, -25 + i * 3.3, 1.4, 0, materials.steelLight)
    }
    addBatchedBox(group, 3.4, 2.6, 3.0, -28, 1.5, 12, materials.cargo)
    addBatchedBox(group, 3.4, 2.2, 3.0, 27, 1.3, 12, materials.cargo)
    addBatchedBox(group, 6.0, 3.2, 4.0, -28, 1.8, -24, materials.metalLight)
    // 叉车
    for (const fx of [-18, 22]) {
      addBatchedBox(group, 2.4, 1.2, 1.4, fx, 0.9, 36, materials.safetyYellow)
      addBatchedBox(group, 0.4, 3.0, 0.4, fx - 0.9, 2.2, 36, materials.darkSteel)
      addBatchedBox(group, 0.4, 3.0, 0.4, fx + 0.9, 2.2, 36, materials.darkSteel)
      addBatchedBox(group, 0.28, 0.22, 1.8, fx - 0.9, 0.55, 37.4, materials.darkSteel)
      addBatchedBox(group, 0.28, 0.22, 1.8, fx + 0.9, 0.55, 37.4, materials.darkSteel)
      addBatchedBox(group, 1.8, 0.8, 1.2, fx, 1.8, 36, materials.darkSteel)
    }
    // 月台与货车
    for (let i = 0; i < 4; i += 1) {
      const dx = -24 + i * 16
      addBatchedBox(group, 8.0, 1.0, 4.0, dx, 0.7, 43.0, materials.concreteLight)
      addBatchedBox(group, 6.2, 4.2, 0.18, dx, 3.2, 44.2, materials.darkSteel)
      addBatchedBox(group, 6.8, 0.24, 0.28, dx, 5.35, 44.2, materials.safetyYellow)
      addBatchedBox(group, 8.0, 2.6, 2.6, dx, 2.0, 49.5, materials.white)
      addBatchedBox(group, 3.4, 2.2, 2.4, dx + 0.6, 1.8, 52.5, materials.blue)
      addBatchedCylinder(group, 0.5, 0.5, 0.3, dx - 1.4, 0.55, 49.5, materials.tire, { rotationX: Math.PI / 2 })
      addBatchedCylinder(group, 0.5, 0.5, 0.3, dx + 1.4, 0.55, 49.5, materials.tire, { rotationX: Math.PI / 2 })
    }
    addFloorStripe(group, 62, 0.2, 0, -38, materials.safetyYellow)
    addFloorStripe(group, 62, 0.2, 0, 38, materials.safetyYellow)
    addFloorStripe(group, 0.2, 76, -32, 0, materials.safetyYellow)
    addFloorStripe(group, 0.2, 76, 32, 0, materials.safetyYellow)
  }

  const buildEnergyPlant = () => {
    const group = buildingGroups.energy
    if (!group) return
    // 冷水机组与冷却塔配套
    for (const cx of [14, 30]) {
      addBatchedBox(group, 12, 4.2, 8, cx, 2.2, 10, materials.darkSteel)
      addBatchedBox(group, 10.6, 0.4, 6.8, cx, 4.5, 10, materials.metalLight)
      addBatchedCylinder(group, 1.5, 1.5, 0.8, cx - 2.4, 5.1, 10, materials.steel)
      addBatchedCylinder(group, 1.5, 1.5, 0.8, cx + 2.4, 5.1, 10, materials.steel)
      addBatchedBox(group, 1.2, 0.7, 5.8, cx - 6.4, 1.1, 10, materials.steel)
    }
    // 变压器与配电柜
    for (const tx of [14, 26]) {
      addBatchedBox(group, 5.4, 3.0, 4.0, tx, 1.6, -12, materials.darkSteel)
      for (let i = 0; i < 5; i += 1) {
        addBatchedBox(group, 0.22, 2.4, 3.2, tx - 2.2 + i * 1.1, 1.6, -14.1, materials.steel)
      }
      for (let i = 0; i < 3; i += 1) {
        addBatchedCylinder(group, 0.18, 0.26, 0.9, tx - 1.6 + i * 1.6, 3.55, -12, materials.white)
      }
    }
    for (let i = 0; i < 5; i += 1) {
      addBatchedBox(group, 2.2, 2.4, 1.1, -34 + i * 3.0, 1.3, -20, materials.metalLight)
      addBatchedBox(group, 1.6, 0.5, 0.08, -34 + i * 3.0, 1.85, -19.4, materials.emissiveCyan)
      addBatchedBox(group, 0.24, 0.24, 0.08, -34 + i * 3.0, 1.2, -19.4, materials.emissiveGreen)
    }
    // 水箱、水泵与管廊
    for (const wx of [-30, -18]) {
      addBatchedCylinder(group, 4.2, 4.2, 6.2, wx, 3.2, 10, materials.steel)
      addBatchedCylinder(group, 4.4, 4.4, 0.35, wx, 6.4, 10, materials.darkSteel)
      addBatchedCylinder(group, 4.3, 4.3, 0.25, wx, 1.0, 10, materials.blue)
    }
    addBatchedCylinder(group, 0.6, 0.6, 4.0, -24, 1.2, -4, materials.steel, { rotationZ: Math.PI / 2 })
    addBatchedCylinder(group, 0.5, 0.5, 12, -12, 2.0, 18, materials.steel, { rotationX: Math.PI / 2 })
    addBatchedCylinder(group, 0.42, 0.42, 12, -10.5, 2.3, 18, materials.blue, { rotationX: Math.PI / 2 })
    for (const px of [-34, -26, -18, -10, 0, 10]) {
      addBatchedBox(group, 0.3, 3.2, 0.3, px, 1.6, 24, materials.steel)
      addBatchedBox(group, 0.3, 3.2, 0.3, px, 1.6, 30, materials.steel)
      addBatchedBox(group, 0.3, 0.3, 6.4, px, 3.2, 27, materials.steel)
    }
    addBatchedCylinder(group, 0.55, 0.55, 24, -10, 3.4, 27, materials.steel, { rotationZ: Math.PI / 2 })
    addBatchedCylinder(group, 0.42, 0.42, 24, -10, 2.7, 27, materials.blue, { rotationZ: Math.PI / 2 })
    addFloorStripe(group, 70, 0.18, 0, -22, materials.safetyYellow)
    addFloorStripe(group, 70, 0.18, 0, 20, materials.safetyYellow)
    addFloorStripe(group, 0.18, 42, -38, 0, materials.safetyYellow)
    addFloorStripe(group, 0.18, 42, 38, 0, materials.safetyYellow)
  }

  // 搭建全部车间外壳，再填内部设备
  for (const workshop of WORKSHOPS) buildWorkshopShell(workshop)
  for (const line of LINES) buildLine(line)
  for (const device of DEVICES.filter((item) => !item.lineId)) buildSupportDevice(device)
  buildLogisticsRacks()
  buildEnergyPlant()

  // ===== 线间高联动接驳与跨工艺物流设施（替代原纯装饰天桥） =====
  const transferRuntime = {
    shuttles: {},
    shuttleLabels: {},
    partMeshes: new Map(),
    partTemplates: {},
    rollerSets: [],
    stackLights: [],
    linkBeltTextures: {},
    agvVisuals: {},
    blenderReady: false,
  }
  const transferPartRoot = new THREE.Group()
  scene.add(transferPartRoot)

  const isOutdoorPoint = (x, z) => WORKSHOPS.every((w) => (
    Math.abs(x - w.x) > w.width / 2 + 1.5 || Math.abs(z - w.z) > w.depth / 2 + 1.5
  ))

  const makeStackLightTower = (x, baseY, z) => {
    const group = new THREE.Group()
    group.position.set(x, baseY, z)
    scene.add(group)
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), materials.darkSteel)
    pole.position.y = 0.25
    group.add(pole)
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.2), materials.darkSteel)
    box.position.y = 0.53
    group.add(box)
    // 自下而上：绿 READY、青 TRANSFERRING、琥珀 HOLD_INTERLOCK、红 STANDBY_FAULT
    const colors = [0x22c55e, 0x38bdf8, 0xfbbf24, 0xef4444]
    const mats = colors.map((hex, idx) => {
      const m = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.05, roughness: 0.35, metalness: 0.1 })
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.14, 12), m)
      lens.position.y = 0.66 + idx * 0.15
      group.add(lens)
      return m
    })
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.2), materials.darkSteel)
    cap.position.y = 1.27
    group.add(cap)
    return mats
  }

  const HANDSHAKE_INDEX = { READY: 0, TRANSFERRING: 1, HOLD_INTERLOCK: 2, STANDBY_FAULT: 3 }
  const applyStackLightState = (mats, handshake) => {
    const active = HANDSHAKE_INDEX[handshake] ?? 0
    for (let i = 0; i < mats.length; i += 1) {
      mats[i].emissiveIntensity = i === active ? 2.4 : 0.05
    }
  }

  const buildTransferLinks = () => {
    const rollerGeo = new THREE.CylinderGeometry(0.045, 0.045, 1, 10)
    rollerGeo.rotateZ(Math.PI / 2) // 圆柱轴沿本地 X，按 orientYaw 对齐皮带横向

    for (const cfg of TRANSFER_LINKS) {
      // 1) 主连廊皮带（沿 flow 直段，带面贴图随 beltMileage 向 flow 方向滚动，与在途物料严格同向）
      const mainLen = cfg.belt.endMainS - cfg.belt.startMainS
      const mainMidS = (cfg.belt.startMainS + cfg.belt.endMainS) / 2
      const mainMid = cfg.pointAtMain(mainMidS)
      const beltW = cfg.belt.width
      const linkBeltMap = baseBeltTexture.clone()
      linkBeltMap.needsUpdate = true
      linkBeltMap.wrapS = THREE.RepeatWrapping
      linkBeltMap.wrapT = THREE.RepeatWrapping
      linkBeltMap.repeat.set(Math.max(2, mainLen / 3.6), 1)
      const linkBeltMat = new THREE.MeshStandardMaterial({ map: linkBeltMap, color: 0xffffff, roughness: 0.84, metalness: 0.16 })
      const beltPlane = new THREE.Mesh(new THREE.PlaneGeometry(mainLen, beltW), linkBeltMat)
      beltPlane.rotation.order = 'YXZ'
      beltPlane.rotation.x = -Math.PI / 2
      beltPlane.rotation.y = Math.atan2(-cfg.flow.z, cfg.flow.x) // 本地 +X（UV u 正方向）精确对准连廊流向 flow
      beltPlane.position.set(mainMid.x, BELT_TOP_Y + 0.002, mainMid.z)
      scene.add(beltPlane)
      transferRuntime.linkBeltTextures[cfg.id] = { map: linkBeltMap, length: mainLen }
      // 侧梁托架（承托带面，位于带面下方不挡面）
      if (cfg.flow.x !== 0) {
        addBatchedBox(scene, mainLen, 0.1, beltW, mainMid.x, BELT_TOP_Y - 0.06, mainMid.z, materials.darkSteel)
        for (const sgn of [-1, 1]) {
          addBatchedBox(scene, mainLen, 0.22, 0.1, mainMid.x, BELT_TOP_Y - 0.14, mainMid.z + sgn * (beltW / 2 + 0.06), materials.steel)
        }
      } else {
        addBatchedBox(scene, beltW, 0.1, mainLen, mainMid.x, BELT_TOP_Y - 0.06, mainMid.z, materials.darkSteel)
        for (const sgn of [-1, 1]) {
          addBatchedBox(scene, 0.1, 0.22, mainLen, mainMid.x + sgn * (beltW / 2 + 0.06), BELT_TOP_Y - 0.14, mainMid.z, materials.steel)
        }
      }

      // 2) 横向过渡辊床（Link 3 台车右沿到连廊左沿的固定衔接台）
      if (cfg.crossTable) {
        const ct = cfg.crossTable
        const cw = ct.xEnd - ct.xStart
        const cd = ct.zMax - ct.zMin
        const cx = (ct.xStart + ct.xEnd) / 2
        const cz = (ct.zMin + ct.zMax) / 2
        addBatchedBox(scene, cw, 0.08, cd, cx, BELT_TOP_Y - 0.04, cz, materials.metalLight)
        for (const lx of [ct.xStart + 0.12, ct.xEnd - 0.12]) {
          for (const lz of [ct.zMin + 0.15, ct.zMax - 0.15]) {
            addBatchedBox(scene, 0.12, 1.2 - FLOOR_Y, 0.12, lx, (1.2 + FLOOR_Y) / 2, lz, materials.darkSteel)
          }
        }
      }

      // 3) 源线尾固定衔接辊道与皮带过桥板（顶面精确 1.405m，不与台车或皮带面重叠）
      for (const ext of cfg.extByLine) {
        if (ext.lengthX > 0.15) {
          addBatchedBox(scene, ext.lengthX, 0.08, ext.width, ext.centerX, BELT_TOP_Y - 0.04, ext.z, materials.metalLight)
          for (const lx of [ext.xStart + 0.1, ext.xEnd - 0.1]) {
            for (const lz of [ext.z - ext.width / 2 + 0.12, ext.z + ext.width / 2 - 0.12]) {
              addBatchedBox(scene, 0.1, 1.2 - FLOOR_Y, 0.1, lx, (1.2 + FLOOR_Y) / 2, lz, materials.darkSteel)
            }
          }
        }
        const line = LINE_BY_ID[ext.lineId]
        const bEast = line.x + (line.length - 1.6) / 2
        const bridgeStart = bEast + 0.05 // 距皮带端面 5cm，避免与皮带平面共面重叠
        const bridgeEnd = ext.xStart - 0.01
        if (bridgeEnd > bridgeStart + 0.02) {
          const bw = bridgeEnd - bridgeStart
          addBatchedBox(scene, bw, 0.075, 2.0, (bridgeStart + bridgeEnd) / 2, BELT_TOP_Y - 0.0375, ext.z, materials.metalLight)
        }
      }

      // 4) 辊筒 InstancedMesh：纯滚动轴 L = Up × rollDir，保证辊筒顶面线速度 = 物料行进方向（v = ω×r）
      const upVec = new THREE.Vector3(0, 1, 0)
      const xAxisVec = new THREE.Vector3(1, 0, 0)
      const makeRollerEntry = (x, y, z, rollDirX, rollDirZ, len) => {
        const L = new THREE.Vector3().crossVectors(upVec, new THREE.Vector3(rollDirX, 0, rollDirZ).normalize()).normalize()
        const orient = new THREE.Quaternion().setFromUnitVectors(xAxisVec, L)
        return { x, y, z, L, orient, len }
      }
      const rollerEntries = []
      for (let s = cfg.belt.startMainS + 0.2; s < cfg.belt.endMainS - 0.2; s += 0.62) {
        const p = cfg.pointAtMain(s)
        rollerEntries.push(makeRollerEntry(p.x, BELT_TOP_Y - 0.045, p.z, cfg.flow.x, cfg.flow.z, beltW - 0.06))
      }
      for (const ext of cfg.extByLine) {
        const span = ext.lengthX
        if (span < 0.25) continue
        const count = Math.max(1, Math.floor(span / 0.24))
        for (let i = 0; i < count; i += 1) {
          const x = ext.xStart + ((i + 0.5) / count) * span
          rollerEntries.push(makeRollerEntry(x, BELT_TOP_Y - 0.045, ext.z, 1, 0, ext.width - 0.12))
        }
      }
      const instMesh = new THREE.InstancedMesh(rollerGeo, materials.metalLight, rollerEntries.length)
      instMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      scene.add(instMesh)
      transferRuntime.rollerSets.push({ linkId: cfg.id, mesh: instMesh, entries: rollerEntries, radius: 0.045 })

      // 5) 两侧护栏（起点按 belt.guardStartMainS 避开回转/推送包络，终点止于缓存站上游）
      const guardStart = cfg.belt.guardStartMainS
      const hoodUpstreamS = cfg.hoodCenterMainS - cfg.hood.flowLength / 2
      const guardEnd = hoodUpstreamS - 0.35
      if (guardEnd > guardStart + 1) {
        const railMidS = (guardStart + guardEnd) / 2
        const railLen = guardEnd - guardStart
        const railMid = cfg.pointAtMain(railMidS)
        const isX = cfg.flow.x !== 0
        for (const sgn of [-1, 1]) {
          const off = cfg.belt.guardOffset
          const px = railMid.x + (isX ? 0 : sgn * off)
          const pz = railMid.z + (isX ? sgn * off : 0)
          for (const ry of [BELT_TOP_Y + 0.52, BELT_TOP_Y + 1.0]) {
            if (isX) addBatchedBox(scene, railLen, 0.08, 0.08, px, ry, pz, materials.safetyYellow)
            else addBatchedBox(scene, 0.08, 0.08, railLen, px, ry, pz, materials.safetyYellow)
          }
          for (let s = guardStart; s <= guardEnd + 0.01; s += 3.8) {
            const pp = cfg.pointAtMain(s)
            const gx = pp.x + (isX ? 0 : sgn * off)
            const gz = pp.z + (isX ? sgn * off : 0)
            addBatchedBox(scene, 0.1, 1.05, 0.1, gx, BELT_TOP_Y + 0.5, gz, materials.safetyYellow)
          }
        }
      }

      // 6) 室外防雨采光廊架（严格只建在车间包络之外的露天段，立柱避开主干道）
      let spanStart = null
      const flushCanopy = (s0, s1) => {
        if (s0 == null || s1 - s0 < 4) return
        const mid = cfg.pointAtMain((s0 + s1) / 2)
        const len = s1 - s0
        const isX = cfg.flow.x !== 0
        if (isX) addBatchedBox(scene, len, 0.14, 4.1, mid.x, 4.65, mid.z, materials.metalLight)
        else addBatchedBox(scene, 4.1, 0.14, len, mid.x, 4.65, mid.z, materials.metalLight)
        const postSList = [s0 + 0.6, s1 - 0.6]
        for (let s = s0 + 8; s < s1 - 4; s += 8) postSList.push(s)
        for (const ps of postSList) {
          const pp = cfg.pointAtMain(ps)
          if (Math.abs(pp.z) < 8.8) continue // 主干道范围不落柱
          for (const sgn of [-1, 1]) {
            const px = pp.x + (isX ? 0 : sgn * 1.92)
            const pz = pp.z + (isX ? sgn * 1.92 : 0)
            addBatchedBox(scene, 0.18, 4.65, 0.18, px, 4.65 / 2, pz, materials.steel)
          }
        }
      }
      for (let s = cfg.belt.startMainS; s <= cfg.belt.endMainS; s += 1.0) {
        const p = cfg.pointAtMain(s)
        if (isOutdoorPoint(p.x, p.z)) {
          if (spanStart == null) spanStart = s
        } else if (spanStart != null) {
          flushCanopy(spanStart, s)
          spanStart = null
        }
      }
      if (spanStart != null) flushCanopy(spanStart, cfg.belt.endMainS)

      // 7) 台车地面齐平轨道与警示线
      const zs = cfg.shuttles.map((s) => s.zSrc)
      const zMinTrack = Math.min(...zs, cfg.zMerge) - 1.6
      const zMaxTrack = Math.max(...zs, cfg.zMerge) + 1.6
      const trackLen = zMaxTrack - zMinTrack
      const trackMidZ = (zMinTrack + zMaxTrack) / 2
      for (const sgn of [-1, 1]) {
        addBatchedBox(scene, 0.14, 0.06, trackLen, cfg.xTrack + sgn * 1.0, FLOOR_Y - 0.03, trackMidZ, materials.steel)
        addBatchedBox(scene, 0.1, 0.018, trackLen, cfg.xTrack + sgn * 1.62, FLOOR_Y + 0.009, trackMidZ, materials.safetyYellow)
      }

      // 8) 缓存接驳站：空心钣金外罩 + 贯通物料门洞（两侧壁 + 顶盖 + 高门楣 + 侧立柱，物料与皮带全程不穿壁）
      const h = cfg.hood
      const isXHood = h.flowAxis === 'x'
      const alongH = h.flowLength
      const crossH = h.crossWidth
      const wallT = h.wallThickness
      const hoodBox = (wAlong, hY, dCross, cxAlong, cyWorld, czCross, mat) => {
        if (isXHood) addBatchedBox(scene, wAlong, hY, dCross, h.center.x + cxAlong, cyWorld, h.center.z + czCross, mat)
        else addBatchedBox(scene, dCross, hY, wAlong, h.center.x + czCross, cyWorld, h.center.z + cxAlong, mat)
      }
      for (const sgn of [-1, 1]) {
        // 侧壁三段拼合（下裙板 0.6m + 透明观察窗 0.6~3.95m + 上横梁至 h.height），总外包围盒与原整板严格一致：
        // 既能清晰看到工件连续穿过缓存外罩的全过程，又保持侧壁外包络与门洞净空不变。
        const skirtH = 0.6
        const glassTopRel = 3.95
        const glassH = glassTopRel - skirtH
        const topBandH = h.height - glassTopRel
        const wallCz = sgn * (crossH / 2 - wallT / 2)
        hoodBox(alongH, skirtH, wallT, 0, FLOOR_Y + skirtH / 2, wallCz, materials.steel)
        hoodBox(alongH - 0.2, glassH, wallT * 0.6, 0, FLOOR_Y + skirtH + glassH / 2, wallCz, materials.glassBlue)
        hoodBox(alongH, topBandH, wallT, 0, FLOOR_Y + glassTopRel + topBandH / 2, wallCz, materials.steel)
        // 玻璃窗竖向钢窗棂（位于原侧壁厚度包络内，不侵入内部净空）
        const mullionCount = Math.max(2, Math.floor(alongH / 3.2))
        for (let m = 1; m < mullionCount; m += 1) {
          const mOff = -alongH / 2 + (m / mullionCount) * alongH
          hoodBox(0.08, glassH, wallT, mOff, FLOOR_Y + skirtH + glassH / 2, wallCz, materials.steel)
        }
      }
      hoodBox(alongH + 0.2, 0.25, crossH + 0.2, 0, FLOOR_Y + h.height + 0.125, 0, materials.metalLight)
      // 顶部散热百叶与联动状态灯带
      hoodBox(1.8, 0.4, 2.4, -0.6, FLOOR_Y + h.height + 0.45, 0, materials.darkSteel)
      hoodBox(alongH * 0.55, 0.12, 0.18, 0, FLOOR_Y + h.height + 0.3, crossH / 2 + 0.05, materials.emissiveCyan)
      // 两端高门楣与侧立柱（隧道净宽 ≥ 3.2m、净高 ≥ 4.4m，物料与皮带自由通过）
      const partHalfCross = PART_MODEL_DIMS[cfg.partKey].halfZ
      const openHalfLat = partHalfCross + 0.72
      const headerBottomY = 4.4
      const headerTopY = FLOOR_Y + h.height
      const headerRealH = Math.max(0.25, headerTopY - headerBottomY)
      const colH = headerBottomY - FLOOR_Y
      for (const sgn of [-1, 1]) {
        const posAlong = sgn * (alongH / 2 - 0.15)
        hoodBox(0.3, headerRealH, crossH - wallT * 2, posAlong, (headerBottomY + headerTopY) / 2, 0, materials.darkSteel)
        for (const ls of [-1, 1]) {
          const colLat = ls * (openHalfLat + 0.18)
          if (Math.abs(colLat) + 0.16 < crossH / 2 - wallT) {
            hoodBox(0.3, colH, 0.3, posAlong, (headerBottomY + FLOOR_Y) / 2, colLat, materials.safetyYellow)
          }
        }
      }

      // 9) 门洞黄黑门框线（贴在墙内外表面，不侵入净开口）与门楣警示灯
      for (const dw of cfg.doorways) {
        const isEastWest = dw.side === 'east' || dw.side === 'west'
        const faceOffsets = [-0.48, 0.48]
        for (const fo of faceOffsets) {
          for (const sgn of [-1, 1]) {
            const edge = dw.center + sgn * (dw.width / 2 + 0.08)
            if (isEastWest) addBatchedBox(scene, 0.06, dw.topY - FLOOR_Y, 0.16, dw.wallCoordinate + fo, (dw.topY + FLOOR_Y) / 2, edge, materials.safetyYellow)
            else addBatchedBox(scene, 0.16, dw.topY - FLOOR_Y, 0.06, edge, (dw.topY + FLOOR_Y) / 2, dw.wallCoordinate + fo, materials.safetyYellow)
          }
          if (isEastWest) addBatchedBox(scene, 0.06, 0.24, dw.width + 0.3, dw.wallCoordinate + fo, dw.topY + 0.15, dw.center, materials.emissiveCyan)
          else addBatchedBox(scene, dw.width + 0.3, 0.24, 0.06, dw.center, dw.topY + 0.15, dw.wallCoordinate + fo, materials.emissiveCyan)
        }
      }

      // 10) RGV 台车实例（先放承载底托，GLB 到达后升级为 shuttle_rgv 高精度原型并绑定 Turntable）
      for (const shCfg of cfg.shuttles) {
        const group = new THREE.Group()
        group.position.set(cfg.xTrack, FLOOR_Y, shCfg.zSrc)
        scene.add(group)
        // 占位低台（GLB 升级时移除）
        const placeholder = new THREE.Mesh(boxGeometry(2.2, 0.6, 2.8), materials.safetyYellow)
        placeholder.position.y = 0.4
        group.add(placeholder)
        const label = makeLabel(
          'ft-label--device ft-label--shuttle',
          group,
          new THREE.Vector3(0, 3.4, 0),
          `<b>${escapeHtml(shCfg.name)}</b><span data-kpi></span>`,
        )
        transferRuntime.shuttles[shCfg.id] = { group, turntable: null, placeholder, linkCfg: cfg, sourceLineId: shCfg.sourceLineId }
        transferRuntime.shuttleLabels[shCfg.id] = { el: label.el, object: label.object, kpi: label.el.querySelector('[data-kpi]'), cfg, sourceLineId: shCfg.sourceLineId }

        // 台车轨道端点固定挡车器 + 握手信号灯塔（位于台车停靠位外侧，台车停稳间距 ≥0.3m 不碰）
        const outSign = Math.sign(shCfg.zSrc - cfg.zMerge) || -1
        const bumperZ = shCfg.zSrc + outSign * 1.95
        addBatchedBox(scene, 0.56, 0.42, 0.22, cfg.xTrack, FLOOR_Y + 0.21, bumperZ, materials.safetyYellow)
        addBatchedBox(scene, 0.5, 0.12, 0.06, cfg.xTrack, FLOOR_Y + 0.38, bumperZ - outSign * 0.13, materials.darkSteel)
        const towerZ = bumperZ + outSign * 0.34
        const mats = makeStackLightTower(cfg.xTrack - 0.35, FLOOR_Y, towerZ)
        transferRuntime.stackLights.push({ type: 'shuttle', id: shCfg.id, mats })
      }
      // 连廊终点缓存站顶联动信号灯塔（反映整段连廊握手状态）
      const hoodTopY = FLOOR_Y + cfg.hood.height + 0.25
      const linkTowerMats = makeStackLightTower(
        cfg.hood.center.x + (cfg.hood.flowAxis === 'x' ? -(cfg.hood.flowLength / 2 - 0.55) : 1.2),
        hoodTopY,
        cfg.hood.center.z + (cfg.hood.flowAxis === 'x' ? 1.2 : -(cfg.hood.flowLength / 2 - 0.55)),
      )
      transferRuntime.stackLights.push({ type: 'link', id: cfg.id, mats: linkTowerMats })
    }

    // 室外 AGV 导引发光轨迹（Three.js TubeGeometry 闭环管线）
    for (const loop of AGV_LOOPS) {
      const pts = []
      for (let i = 0; i < 120; i += 1) {
        const p = loop.pointAt((i / 120) * loop.totalLength)
        pts.push(new THREE.Vector3(p.x, 0.1, p.z))
      }
      const curve = new THREE.CatmullRomCurve3(pts, true)
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 240, 0.055, 6, true),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.55 }),
      )
      scene.add(tube)
    }

    // 4 台室外物流 AGV（GLB 加载后同步升级原型）
    for (const agv of AGV_FLEET) {
      const group = new THREE.Group()
      group.position.set(0, 0.06, 0)
      scene.add(group)
      const body = new THREE.Mesh(boxGeometry(3.4, 0.8, 1.9), materials.safetyYellow)
      body.position.y = 0.7
      group.add(body)
      transferRuntime.agvVisuals[agv.id] = { group, body }
    }
  }

  buildTransferLinks()

  // 智能中枢：厂区中心的低多边形控制塔，作为数字孪生视觉锚点
  const hub = new THREE.Group()
  hub.position.set(0, 0, 0)
  scene.add(hub)
  addCylinder(hub, 5.2, 6.4, 1.2, 0, 0.6, 0, materials.darkSteel, { segments: 8 })
  addCylinder(hub, 2.4, 3.2, 9.0, 0, 5.2, 0, materials.steel, { segments: 8 })
  addCylinder(hub, 4.8, 4.8, 0.35, 0, 10.0, 0, materials.emissiveAmber, { segments: 8, castShadow: false })
  addCylinder(hub, 1.6, 2.2, 0.6, 0, 10.4, 0, materials.darkSteel, { segments: 8 })
  const hubRing = new THREE.Mesh(
    new THREE.TorusGeometry(7.4, 0.18, 8, 48),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.4, roughness: 0.3 }),
  )
  hubRing.rotation.x = Math.PI / 2
  hubRing.position.y = 7.2
  hub.add(hubRing)

  flushStaticBatches()

  // 异步装载 Blender 1:1 原型：首帧用程序化几何立即可见，GLB 到达后原位升级且无缝接管动画
  let disposedFlag = false
  let blenderStatus = { loaded: false, loading: true, devices: 0, workpieces: 0, error: '' }
  loadBlenderPrototypes()
    .then((pack) => {
      if (disposedFlag) return
      const result = applyBlenderToScene({
        templates: pack.templates,
        toolLengths: pack.toolLengths,
        deviceVisuals,
        lineWorkpieces,
        lineGroups,
        materials,
        devices: DEVICES,
        lines: LINES,
      })
      // 升级 6 台 RGV 台车为 Blender shuttle_rgv 原型并绑定回转台面
      for (const shv of Object.values(transferRuntime.shuttles)) {
        const inst = instantiateBlender(pack.templates.shuttle_rgv, materials)
        shv.group.remove(shv.placeholder)
        shv.group.add(inst)
        shv.turntable = inst.getObjectByName('Turntable') || null
        shv.upgraded = true
      }
      // 为替换后的 Blender 工件挂载本线棚口裁剪材质，保证出/入棚平滑裁切无瞬移
      for (const line of LINES) {
        for (const p of lineWorkpieces[line.id] || []) applyLineClipping(p, line.id)
      }
      // 缓存工件模板与 AGV 原型模板（实例克隆共享几何，不重复占用 GPU 资源）
      transferRuntime.partTemplates = pack.templates
      transferRuntime.materialsRef = materials
      transferRuntime.blenderReady = true
      for (const av of Object.values(transferRuntime.agvVisuals)) {
        const inst = instantiateBlender(pack.templates.agv_carrier, materials)
        if (av.body) av.group.remove(av.body)
        av.group.add(inst)
        av.upgraded = true
      }
      blenderStatus = {
        loaded: true,
        loading: false,
        devices: result.devicesUpgraded,
        workpieces: result.workpiecesUpgraded,
        shuttles: Object.values(transferRuntime.shuttles).filter((s) => s.upgraded).length,
        agvs: Object.values(transferRuntime.agvVisuals).filter((a) => a.upgraded).length,
        assetCounts: result.assetCounts,
        toolLengths: pack.toolLengths || null,
        error: '',
      }
      onStats?.({
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        blender: { ...blenderStatus },
      })
    })
    .catch((err) => {
      blenderStatus = { loaded: false, loading: false, devices: 0, workpieces: 0, error: String(err?.message || err) }
      console.warn('[factory-twin] Blender 原型加载失败，保留实时几何降级：', blenderStatus.error)
    })

  // 选中/悬停框
  const selectionBox = new THREE.Box3Helper(new THREE.Box3(), 0x38bdf8)
  selectionBox.material.depthTest = false
  selectionBox.material.transparent = true
  selectionBox.material.opacity = 0.85
  selectionBox.visible = false
  scene.add(selectionBox)
  const hoverBox = new THREE.Box3Helper(new THREE.Box3(), 0xfbbf24)
  hoverBox.material.depthTest = false
  hoverBox.material.transparent = true
  hoverBox.material.opacity = 0.6
  hoverBox.visible = false
  scene.add(hoverBox)

  // ===== 状态 =====
  const state = {
    level: 'global',
    workshopId: null,
    lineId: null,
    deviceId: null,
    hoverInfo: null,
    hoverObject: null,
    roamEnabled: mode === 'full',
    keys: new Set(),
    cameraTween: null,
    lastSnapshot: null,
    lastStatsAt: 0,
    en: false,
    statusVisible: true,
  }

  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()

  const pickablesForLevel = () => {
    if (state.level === 'global') return pickables.global
    if (state.level === 'workshop') {
      return pickables.workshop.filter((mesh) => mesh.userData.pick.workshopId === state.workshopId)
    }
    return pickables.line.filter((mesh) => mesh.userData.pick.lineId === state.lineId)
  }

  const pointerNdc = (event) => {
    const rect = renderer.domElement.getBoundingClientRect()
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    raycaster.setFromCamera(pointer, camera)
  }

  const handlePointerMove = (event) => {
    pointerNdc(event)
    const hits = raycaster.intersectObjects(pickablesForLevel(), false)
    if (hits.length) {
      const hit = hits[0].object
      const info = hit.userData.pick
      state.hoverInfo = info
      state.hoverObject = hit
      renderer.domElement.style.cursor = 'pointer'
      onHover?.({ ...info, clientX: event.clientX, clientY: event.clientY })
    } else {
      state.hoverInfo = null
      state.hoverObject = null
      renderer.domElement.style.cursor = state.roamEnabled ? 'grab' : 'default'
      onHover?.(null)
    }
  }

  const handleClick = (event) => {
    pointerNdc(event)
    const hits = raycaster.intersectObjects(pickablesForLevel(), false)
    if (!hits.length) return
    const info = hits[0].object.userData.pick
    if (info) onSelect?.(info)
  }

  const handlePointerLeave = () => {
    state.hoverInfo = null
    state.hoverObject = null
    renderer.domElement.style.cursor = state.roamEnabled ? 'grab' : 'default'
    onHover?.(null)
  }

  const onKeyDown = (event) => {
    if (!state.roamEnabled) return
    const target = event.target
    const tag = target?.tagName?.toLowerCase?.()
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
      state.keys.add(event.code)
      if (!event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault()
    }
  }
  const onKeyUp = (event) => {
    state.keys.delete(event.code)
  }
  const onBlur = () => state.keys.clear()

  renderer.domElement.addEventListener('pointermove', handlePointerMove)
  renderer.domElement.addEventListener('pointerleave', handlePointerLeave)
  renderer.domElement.addEventListener('click', handleClick)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)

  const cameraPresetFor = (level, id) => {
    if (level === 'workshop' && WORKSHOP_BY_ID[id]) {
      const workshop = WORKSHOP_BY_ID[id]
      const distance = Math.max(workshop.width, workshop.depth) * 1.18 + 85
      return {
        position: new THREE.Vector3(
          workshop.x + distance * 0.36,
          distance * 0.58,
          workshop.z + distance * 0.78,
        ),
        target: new THREE.Vector3(workshop.x, 2, workshop.z),
      }
    }
    if (level === 'line' && LINE_BY_ID[id]) {
      const line = LINE_BY_ID[id]
      const workshop = WORKSHOP_BY_ID[line.workshopId]
      const minX = workshop.x - workshop.width / 2 + 10
      const maxX = workshop.x + workshop.width / 2 - 10
      const minZ = workshop.z - workshop.depth / 2 + 8
      const maxZ = workshop.z + workshop.depth / 2 - 8
      const sidePref = line.z >= workshop.z ? 1 : -1
      // 冲压线专用低位走廊视角：机桥顶冠下沿世界 Y≈7.58m，镜头置于 6.6m 高从两台压力机间隙顺向望入，避免顶冠遮屏
      if (line.stage === 'stamping') {
        const camX = Math.max(minX, Math.min(maxX, line.x - line.length * 0.46))
        const camZ = Math.max(minZ, Math.min(maxZ, line.z + sidePref * 7.6))
        return {
          position: new THREE.Vector3(camX, 7.2, camZ),
          target: new THREE.Vector3(line.x - line.length * 0.02, 2.4, line.z),
        }
      }
      // 产线取景：沿产线长度方向斜俯拍，保证目标产线完整入画且不被前排产线/立柱遮挡
      const zSpan = Math.max(26, Math.min(line.length * 0.32, 40))
      const cameraZ = Math.max(minZ, Math.min(maxZ, line.z + sidePref * zSpan * 0.62))
      const cameraX = Math.max(minX, Math.min(maxX, line.x - line.length * 0.12))
      const cameraHeight = Math.max(10, Math.min(workshop.height - 2.5, 12.5))
      return {
        position: new THREE.Vector3(cameraX, cameraHeight, cameraZ),
        target: new THREE.Vector3(line.x + line.length * 0.04, 2.2, line.z),
      }
    }
    if (level === 'device') {
      const device = DEVICES.find((item) => item.id === id)
      if (device) {
        const workshop = WORKSHOP_BY_ID[device.workshopId]
        const line = device.lineId ? LINE_BY_ID[device.lineId] : null
        const side = line ? (Math.sign(device.z - line.z) || 1) : 1
        const minX = workshop.x - workshop.width / 2 + 6
        const maxX = workshop.x + workshop.width / 2 - 6
        const minZ = workshop.z - workshop.depth / 2 + 5
        const maxZ = workshop.z + workshop.depth / 2 - 5
        // 机器人位于产线侧旁：镜头架在产线侧上方沿产线斜向看，完整呈现肩-肘-腕-工具与工件作业关系，
        // 同时避开机器人本体背面遮挡与安全围栏横梁；其余设备采用对角全景机位避免机架贴脸。
        const lineZ = line ? line.z : device.z
        const viewMap = {
          press: { dx: 21, dz: 24, height: 15.5, targetY: 5.4 },
          feeder: { dx: 9, dz: 11, height: 7.2, targetY: 2.4 },
          agv: { dx: 7, dz: 8, height: 5.2, targetY: 1.6 },
          crane: { dx: 15, dz: 17, height: 13.0, targetY: 5.0 },
          cooling: { dx: 13, dz: 14, height: 9.5, targetY: 3.5 },
        }
        if (device.kind === 'robot') {
          // 以机器人与产线中线的工作区中点为目标（落点在画面中央偏右、避开左侧 HUD），从产线对侧斜望机械臂作业面
          const midZ = (lineZ + device.z) / 2
          return {
            position: new THREE.Vector3(
              Math.max(minX, Math.min(maxX, device.x + 8.6)),
              6.4,
              Math.max(minZ, Math.min(maxZ, lineZ - side * 6.4)),
            ),
            target: new THREE.Vector3(device.x - 0.6, 2.5, midZ + side * 0.4),
          }
        }
        const v = viewMap[device.kind] || { dx: 11, dz: 12, height: 8, targetY: 3.0 }
        const cameraX = Math.max(minX, Math.min(maxX, device.x + v.dx))
        const cameraZ = Math.max(minZ, Math.min(maxZ, device.z + side * v.dz))
        return {
          position: new THREE.Vector3(cameraX, v.height, cameraZ),
          target: new THREE.Vector3(device.x, v.targetY, device.z),
        }
      }
    }
    return {
      position: GLOBAL_PRESET.position.clone(),
      target: GLOBAL_PRESET.target.clone(),
    }
  }

  const focusCamera = (level, id) => {
    const preset = cameraPresetFor(level, id)
    state.cameraTween = {
      fromPosition: camera.position.clone(),
      toPosition: preset.position,
      fromTarget: controls.target.clone(),
      toTarget: preset.target,
      elapsed: 0,
      duration: 0.95,
    }
    controls.enabled = false
  }

  const setLevel = (level, id = null, options = {}) => {
    state.level = level
    state.workshopId = null
    state.lineId = null
    state.deviceId = null
    if (level === 'workshop') {
      state.workshopId = id
    } else if (level === 'line') {
      state.lineId = id
      state.workshopId = LINE_BY_ID[id]?.workshopId || null
    } else if (level === 'device') {
      state.deviceId = id
      const device = DEVICES.find((item) => item.id === id)
      state.lineId = device?.lineId || null
      state.workshopId = device?.workshopId || null
    }
    for (const workshop of WORKSHOPS) {
      const roof = roofGroups[workshop.id]
      if (roof) roof.visible = !(state.level !== 'global' && state.workshopId === workshop.id)
      // 涂装喷房在产线/设备级做半透明剖切，避免外墙挡住内部喷涂机器人与车身壳体
      if (workshop.id === 'paint') {
        const cutaway = state.level === 'line' || state.level === 'device'
        for (const lineId of workshop.lineIds) {
          const bmat = lineBoothMaterials[lineId]
          if (!bmat) continue
          bmat.opacity = cutaway ? 0.1 : 0.72
          bmat.depthWrite = !cutaway
          bmat.needsUpdate = true
          const roofGroup = lineBoothRoofGroups[lineId]
          if (roofGroup) roofGroup.visible = !cutaway
        }
      }
      const context = contextGroups[workshop.id]
      if (context) {
        context.visible = (state.level === 'line' || state.level === 'device')
          && state.workshopId === workshop.id
      }
      const outline = buildingOutlines[workshop.id]
      if (outline) {
        outline.visible = !((state.level === 'line' || state.level === 'device')
          && state.workshopId === workshop.id)
      }
    }
    if (options.immediate) {
      const preset = cameraPresetFor(level, id)
      state.cameraTween = null
      camera.position.copy(preset.position)
      controls.target.copy(preset.target)
      controls.enabled = true
      controls.update()
    } else {
      focusCamera(level, id)
    }
  }

  const resetView = () => {
    focusCamera(state.level, state.deviceId || state.lineId || state.workshopId)
  }

  const selectedObjectFor = () => {
    if (state.level === 'workshop' && state.workshopId) return buildingGroups[state.workshopId]
    if (state.level === 'line' && state.lineId) return lineGroups[state.lineId]
    if (state.level === 'device' && state.deviceId) return deviceVisuals[state.deviceId]?.group
    return null
  }

  const updateCamera = (wallDt) => {
    if (state.cameraTween) {
      const tween = state.cameraTween
      tween.elapsed += wallDt
      const t = Math.min(1, tween.elapsed / tween.duration)
      const eased = easeInOutCubic(t)
      camera.position.lerpVectors(tween.fromPosition, tween.toPosition, eased)
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, eased)
      if (t >= 1) {
        state.cameraTween = null
        controls.enabled = true
      }
      controls.update()
      return
    }
    if (state.roamEnabled && state.keys.size) {
      const forward = new THREE.Vector3().subVectors(controls.target, camera.position)
      forward.y = 0
      if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1)
      forward.normalize()
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize()
      const move = new THREE.Vector3()
      if (state.keys.has('KeyW')) move.add(forward)
      if (state.keys.has('KeyS')) move.sub(forward)
      if (state.keys.has('KeyD')) move.add(right)
      if (state.keys.has('KeyA')) move.sub(right)
      if (state.keys.has('KeyE')) move.y += 1
      if (state.keys.has('KeyQ')) move.y -= 1
      if (move.lengthSq() > 0) {
        const speed = (state.keys.has('ShiftLeft') || state.keys.has('ShiftRight') ? 130 : 62) * wallDt
        move.normalize().multiplyScalar(speed)
        camera.position.add(move)
        controls.target.add(move)
        camera.position.y = Math.max(3, camera.position.y)
        controls.target.y = Math.max(1, controls.target.y)
      }
    }
    controls.update()
  }

  // 线间接驳与跨工艺连廊逐帧渲染同步（数据全部来自同一仿真器）
  const _tmpPos = new THREE.Vector3()
  const _tmpQuat = new THREE.Quaternion()
  const _tmpQuatY = new THREE.Quaternion()
  const _tmpQuatX = new THREE.Quaternion()
  const _tmpScale = new THREE.Vector3(1, 1, 1)
  const _tmpMat4 = new THREE.Matrix4()
  const _axisX = new THREE.Vector3(1, 0, 0)
  const _axisY = new THREE.Vector3(0, 1, 0)
  let transferPartsLiveRef = []
  let transferLinksLiveRef = []

  const updateTransferVisuals = (renderState) => {
    const linkMap = Object.fromEntries((renderState.transferLinks || []).map((l) => [l.id, l]))
    const shuttleMap = Object.fromEntries((renderState.shuttles || []).map((s) => [s.id, s]))
    for (const sl of transferRuntime.stackLights) {
      const handshake = sl.type === 'shuttle'
        ? shuttleMap[sl.id]?.handshake
        : linkMap[sl.id]?.handshake
      applyStackLightState(sl.mats, handshake || 'READY')
    }

    // 1. 辊筒纯滚动：绕世界横向轴 L = Up × flow 旋转 mileage/r 角，顶部母线线速度严格等于物料流速方向
    for (const rs of transferRuntime.rollerSets) {
      const ls = linkMap[rs.linkId]
      const angle = ls ? (ls.beltMileage || 0) / rs.radius : 0
      for (let i = 0; i < rs.entries.length; i += 1) {
        const e = rs.entries[i]
        _tmpPos.set(e.x, e.y, e.z)
        _tmpQuat.setFromAxisAngle(e.L, angle)
        _tmpQuat.multiply(e.orient)
        _tmpScale.set(1, 1, e.len)
        _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale)
        rs.mesh.setMatrixAt(i, _tmpMat4)
      }
      rs.mesh.instanceMatrix.needsUpdate = true
      // 连廊带面贴图按累计里程向 flow 方向滚动（UV u 沿 flow 正向 → offset 取负，包裹到 [0,1)）
      const bt = transferRuntime.linkBeltTextures[rs.linkId]
      if (bt && ls) {
        // 同样计入 map.repeat.x：带面纹理沿 flow 的世界位移精确等于累计里程 beltMileage（与在途物料同速零滑移）
        bt.map.offset.x = beltTextureOffsetForMileage(ls.beltMileage, bt.length, bt.map.repeat?.x || 1)
      }
    }

    // 2. RGV 台车与回转台面
    for (const sh of renderState.shuttles || []) {
      const shv = transferRuntime.shuttles[sh.id]
      if (!shv) continue
      shv.group.position.set(sh.xTrack, FLOOR_Y, sh.z)
      if (shv.turntable) shv.turntable.rotation.y = sh.yaw
    }

    // 3. 台车与连廊上的在途物料（与仿真坐标/航向 1:1）
    const activeIds = new Set()
    const liveParts = renderState.transferParts || []
    transferPartsLiveRef = liveParts
    transferLinksLiveRef = renderState.transferLinks || []
    if (transferRuntime.blenderReady && transferRuntime.partTemplates) {
      for (const p of liveParts) {
        activeIds.add(p.id)
        let mesh = transferRuntime.partMeshes.get(p.id)
        if (!mesh) {
          const tpl = transferRuntime.partTemplates[p.partKey]
          if (!tpl) continue
          const overrides = {}
          if (p.partKey === 'car_shell') {
            const palette = [transferRuntime.materialsRef.carBody, transferRuntime.materialsRef.blue, transferRuntime.materialsRef.white]
            overrides.CarBody = palette[Math.abs(p.id.split('').reduce((s, ch) => s + ch.charCodeAt(0), 0)) % palette.length]
          }
          mesh = instantiateBlender(tpl, transferRuntime.materialsRef, overrides)
          transferRuntime.partMeshes.set(p.id, mesh)
          transferPartRoot.add(mesh)
        }
        mesh.position.set(p.x, BELT_TOP_Y, p.z) // 原型底面本地 y=0 → 精确贴台面/皮带面 1.405m
        mesh.rotation.y = p.yaw
        mesh.visible = state.statusVisible || true
      }
      for (const [id, mesh] of transferRuntime.partMeshes) {
        if (!activeIds.has(id)) {
          transferPartRoot.remove(mesh)
          transferRuntime.partMeshes.delete(id)
        }
      }
    }

    // 4. 室外物流 AGV
    for (const a of renderState.agvs || []) {
      const av = transferRuntime.agvVisuals[a.id]
      if (!av) continue
      av.group.position.set(a.x, 0.06, a.z)
      av.group.rotation.y = a.yaw
    }
  }

  const updateVisuals = (renderState) => {
    state.lastRenderShuttles = renderState.shuttles || []
    const time = renderState.time
    const deviceMap = renderState.deviceMap
    const lineMap = renderState.lineMap

    for (const device of DEVICES) {
      const visual = deviceVisuals[device.id]
      if (!visual) continue
      const live = deviceMap[device.id]
      if (!live) continue
      const color = STATUS_HEX[live.status] || STATUS_HEX.idle
      visual.led.material.color.setHex(color)
      visual.led.material.emissive.setHex(color)
      visual.led.material.emissiveIntensity = live.status === 'fault'
        ? 2.6
        : live.status === 'warning'
          ? 1.7 + Math.sin(time * 5 + device.index) * 0.5
          : 1.4

      if (visual.kind === 'robot') {
        // 实测工具长度 + 工件实测半宽的逆运动学：焊枪/旋杯精确停在工件包络外侧作业，大小臂远离车身与皮带
        const deviceDef = DEVICES.find((item) => item.id === device.id)
        const lineDef = deviceDef?.lineId ? LINE_BY_ID[deviceDef.lineId] : null
        const carHalf = STAGE_CAR_HALF_WIDTH[lineDef?.stage] ?? 0.95
        const pose = solveRobotPoseForPhase(
          live.phase,
          visual.poseKind || 'spot',
          visual.sideOffset || 5.6,
          carHalf,
          visual.toolLength || TOOL_LENGTH_M,
        )
        visual.joints.shoulder.rotation.x = pose.shoulder
        visual.joints.elbow.rotation.x = pose.elbow
        visual.joints.wrist.rotation.x = pose.wrist
        // J6 末端自转（与相位绑定：暂停/故障冻结相位时同步停止；喷涂旋杯连续自转，点焊/装配小幅对位）
        if (visual.j6Flange) {
          const pk = visual.poseKind || 'spot'
          visual.j6Flange.rotation.y = pk === 'spray'
            ? -live.phase * Math.PI * 12
            : Math.sin(live.phase * Math.PI * 2) * 0.3
        }
        if (visual.spark) {
          const welding = live.status !== 'fault' && pose.inWork
          visual.spark.visible = welding
          if (welding) {
            const pulse = 0.72 + Math.abs(Math.sin(time * 34 + device.index)) * 0.55
            visual.spark.scale.setScalar(pulse)
            visual.spark.material.opacity = 0.55 + Math.sin(time * 47 + device.index) * 0.35
          }
        }
        if (visual.mist) {
          visual.mist.visible = live.status !== 'fault' && pose.inWork
          const pulse = 0.82 + Math.sin(time * 3.2 + device.index) * 0.18
          visual.mist.scale.setScalar(pulse)
          visual.mist.material.opacity = 0.22 + Math.sin(time * 2.7 + device.index) * 0.08
        }
      } else if (visual.kind === 'press') {
        const phase = live.phase * Math.PI * 2
        const press = live.status === 'fault' ? 0 : Math.max(0, Math.sin(phase))
        visual.ram.position.y = visual.baseRamY - press * PRESS_STROKE_M
      } else if (visual.kind === 'feeder') {
        // 钢卷放卷自转（Coil 子节点绕卷轴 Z 旋转，角速度随源线相位/手动产能联动；放卷使卷顶向 +X 送料方向转出）
        if (visual.coilNode) {
          const devLineId = DEVICES.find((d) => d.id === device.id)?.lineId
          const feedLine = devLineId ? lineMap[devLineId] : null
          const fPhase = feedLine ? feedLine.phase : time * 0.02
          visual.coilNode.rotation.z = -fPhase * Math.PI * 2
        }
      } else if (visual.kind === 'crane') {
        visual.hook.position.y = visual.baseHookY + Math.sin(time * 0.8 + device.index) * 1.1
        visual.hook.position.x = Math.sin(time * 0.45 + device.index) * 2.2
      } else if (visual.kind === 'cooling') {
        visual.fan.rotation.y = time * 2.4 + device.index
        if (visual.mist) {
          visual.mist.rotation.y = time * 0.2
          visual.mist.position.y = Math.sin(time * 1.1) * 0.12
        }
      } else if (visual.kind === 'agv') {
        visual.group.position.y = (visual.baseY ?? 0.675) + Math.abs(Math.sin(time * 2.2 + device.index)) * 0.04
      }
    }

    for (const line of LINES) {
      const live = lineMap[line.id]
      if (!live) continue
      const glow = lineGlow[line.id]
      if (glow) {
        const color = STATUS_HEX[live.status] || line.color
        glow.color.setHex(color)
        glow.emissive.setHex(color)
        glow.emissiveIntensity = live.status === 'warning' ? 1.8 : 1.15
      }
      const beacon = lineBeacons[line.id]
      if (beacon) {
        const color = STATUS_HEX[live.status] || line.color
        beacon.color.setHex(color)
        beacon.emissive.setHex(color)
        beacon.emissiveIntensity = live.status === 'warning' ? 2.2 : 1.5
      }
      const beltMap = lineBeltTextures[line.id]
      if (beltMap) {
        // 皮带贴图 UV u 沿世界 +X（物料流向），Three.js 采样 uTex = u*repeat.x + offset.x：
        // 使用不回绕的累计相位 beltPhaseTotal（而非 %1 的 live.phase），既保证速率与工件零滑移，又消除每圈 1→0 回绕时的条纹瞬移。
        const beltPlaneLen = line.length - 1.6
        const wp = lineWrapPathX(line)
        beltMap.offset.x = beltTextureOffsetForPhase(live.beltPhaseTotal ?? live.phase, wp.end - wp.start, beltPlaneLen, beltMap.repeat?.x || 1)
      }
      const pieces = lineWorkpieces[line.id] || []
      pieces.forEach((piece, index) => {
        // 线上可见工件数与仿真在制品 live.wip 严格相等（空槽位不显示工件）
        piece.visible = index < (live.wip ?? pieces.length)
        if (!piece.visible) return
        const offset = pieces.length ? index / pieces.length : 0
        const progress = (live.phase + offset) % 1
        const wp = lineWrapPathX(line)
        piece.position.x = wp.start + progress * (wp.end - wp.start)
        // Blender 原型工件标记 snapToBelt，底面恒贴皮带面不抖动（防穿模）；旧几何保留微小振动
        piece.position.y = (piece.userData.baseY ?? 1.4) + (piece.userData.snapToBelt ? 0 : Math.sin(time * 1.6 + index) * 0.012)
      })
    }

    updateTransferVisuals(renderState)

    for (const workshop of WORKSHOPS) {
      const outline = buildingOutlines[workshop.id]
      if (!outline) continue
      const workshopLive = state.lastSnapshot?.workshops?.find((item) => item.id === workshop.id)
      const color = workshopLive?.status === 'warning' ? STATUS_HEX.warning : workshop.accent
      outline.material.color.setHex(color)
    }
  }

  const updateLabels = (snapshot) => {
    if (!snapshot) return
    if (!state.statusVisible) {
      for (const ref of Object.values(labelRefs.workshops)) ref.object.visible = false
      for (const ref of Object.values(lineLabels)) ref.object.visible = false
      for (const ref of Object.values(deviceLabels)) ref.object.visible = false
      for (const ref of Object.values(transferRuntime.shuttleLabels)) ref.object.visible = false
      return
    }
    const en = state.en
    const workshopMap = Object.fromEntries(snapshot.workshops.map((item) => [item.id, item]))
    const lineMap = Object.fromEntries(snapshot.lines.map((item) => [item.id, item]))
    const deviceMap = Object.fromEntries(snapshot.devices.map((item) => [item.id, item]))

    for (const workshop of WORKSHOPS) {
      const ref = labelRefs.workshops[workshop.id]
      if (!ref) continue
      const live = workshopMap[workshop.id]
      // 卡片尺寸小：全局只留四大工艺标签，避免 6 个标签在 560px 卡片里重叠。
      const visible = state.level === 'global' && (mode !== 'card' || workshop.kind === 'production')
      ref.object.visible = visible
      if (!live) continue
      const title = ref.el.querySelector('b')
      if (title) {
        title.textContent = mode === 'card'
          ? workshop.short
          : (en ? workshop.nameEn : workshop.name)
      }
      ref.kpi.textContent = mode === 'card'
        ? `${live.actualJph} JPH`
        : live.kind === 'production'
          ? `${live.actualJph} JPH · OEE ${live.oee}% · ${statusLabel(live.status, en)}`
          : (en ? `${workshop.nameEn} · ${statusLabel(live.status, en)}` : `${workshop.short}配套 · ${statusLabel(live.status, en)}`)
      ref.el.classList.toggle('is-selected', state.level === 'workshop' && state.workshopId === workshop.id)
    }

    for (const line of LINES) {
      const ref = lineLabels[line.id]
      if (!ref) continue
      const visible = state.level === 'workshop' && state.workshopId === line.workshopId
      ref.object.visible = visible
      if (!visible) continue
      const live = lineMap[line.id]
      if (live) {
        const title = ref.el.querySelector('b')
        if (title) title.textContent = en ? line.nameEn : line.name
        ref.kpi.textContent = `${live.actualJph} JPH · ${en ? 'Takt' : '节拍'} ${live.actualTaktSec}s · ${statusLabel(live.status, en)}`
      }
      ref.el.classList.toggle('is-selected', state.lineId === line.id)
    }

    for (const device of DEVICES) {
      const ref = deviceLabels[device.id]
      if (!ref) continue
      const visible = (state.level === 'line' && state.lineId === device.lineId)
        || (state.level === 'device' && state.deviceId === device.id)
      ref.object.visible = visible
      if (!visible) continue
      const live = deviceMap[device.id]
      if (live) {
        const title = ref.el.querySelector('b')
        if (title) title.textContent = en ? device.nameEn : device.name
        ref.kpi.textContent = `${en ? 'Health' : '健康'} ${live.health} · ${statusLabel(live.status, en)}`
      }
      ref.el.classList.toggle('is-selected', state.deviceId === device.id)
    }

    // 线间 RGV 台车实时标签：车间级显示本车间台车，产线级显示该源线台车
    const liveShuttles = state.lastRenderShuttles || []
    for (const sh of liveShuttles) {
      const ref = transferRuntime.shuttleLabels[sh.id]
      if (!ref) continue
      const line = LINE_BY_ID[sh.sourceLineId]
      const visible = (state.level === 'workshop' && line && state.workshopId === line.workshopId)
        || (state.level === 'line' && state.lineId === sh.sourceLineId)
        || (state.level === 'global' && mode === 'full' && false) // 全局保持干净，不堆 6 个台车标签
      ref.object.visible = visible
      if (!visible) continue
      const title = ref.el.querySelector('b')
      if (title) title.textContent = en ? sh.nameEn : sh.name
      const stLabel = SHUTTLE_STATE_LABEL[sh.state] || SHUTTLE_STATE_LABEL.loading
      const holdText = sh.interlockHold ? (en ? ' · interlock' : ' · 联锁待位') : ''
      ref.kpi.textContent = `${en ? stLabel.en : stLabel.zh}${en ? holdText.replace(' · interlock', ' · IL') : holdText} · ${en ? 'cycles' : '转运'} ${sh.cycles}`
    }
  }

  const updateSelectionBoxes = () => {
    const selected = selectedObjectFor()
    if (selected) {
      selectionBox.box.setFromObject(selected)
      selectionBox.visible = true
      selectionBox.updateMatrixWorld(true)
    } else {
      selectionBox.visible = false
    }
    if (state.hoverObject) {
      hoverBox.box.setFromObject(state.hoverObject)
      hoverBox.visible = true
      hoverBox.updateMatrixWorld(true)
    } else {
      hoverBox.visible = false
    }
  }

  let lastCameraTickMs = 0
  const update = (dt, renderState, snapshot, wallDt = dt) => {
    state.lastSnapshot = snapshot
    const nowCamMs = performance.now()
    const camDt = lastCameraTickMs ? Math.min(0.5, Math.max(0.001, (nowCamMs - lastCameraTickMs) / 1000)) : 0.016
    lastCameraTickMs = nowCamMs
    updateCamera(camDt)
    updateVisuals(renderState)
    updateLabels(snapshot)
    updateSelectionBoxes()
    hubRing.rotation.z += dt * 0.25
    renderer.render(scene, camera)
    labelRenderer.render(scene, camera)
    if (onStats && performance.now() - state.lastStatsAt > 1000) {
      state.lastStatsAt = performance.now()
      onStats({
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        blender: { ...blenderStatus },
      })
    }
  }

  const resize = () => {
    const w = Math.max(280, container.clientWidth || width)
    const h = Math.max(200, container.clientHeight || height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mode === 'card' ? 1.25 : 1.75))
    renderer.setSize(w, h, false)
    labelRenderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }

  let resizeObserver = null
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(container)
  }
  window.addEventListener('resize', resize)

  const dispose = () => {
    disposedFlag = true
    if (resizeObserver) resizeObserver.disconnect()
    window.removeEventListener('resize', resize)
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
    renderer.domElement.removeEventListener('pointermove', handlePointerMove)
    renderer.domElement.removeEventListener('pointerleave', handlePointerLeave)
    renderer.domElement.removeEventListener('click', handleClick)
    controls.dispose()
    scene.traverse((object) => {
      if (object.geometry && !cachedGeometries.has(object.geometry)) object.geometry.dispose?.()
      if (object.material) {
        const list = Array.isArray(object.material) ? object.material : [object.material]
        for (const material of list) {
          material.map?.dispose?.()
          material.dispose?.()
        }
      }
    })
    cachedGeometries.forEach((geometry) => geometry.dispose())
    cachedGeometries.clear()
    geometryCache.clear()
    renderer.dispose()
    renderer.domElement.remove()
    labelRenderer.domElement.remove()
  }

  onReady?.()

  return {
    setLevel,
    resetView,
    scanWorldBoxes(cx, cy, cz, radius = 10) {
      const center = new THREE.Vector3(cx, cy, cz)
      const box = new THREE.Box3()
      const out = []
      scene.updateMatrixWorld(true)
      scene.traverse((obj) => {
        if (!obj.isMesh || !obj.visible || obj.material === pickMaterial) return
        box.setFromObject(obj)
        if (box.distanceToPoint(center) <= radius) {
          out.push({
            name: obj.name || obj.type,
            parent: obj.parent?.name || obj.parent?.type,
            color: obj.material?.color ? `#${obj.material.color.getHexString()}` : null,
            min: box.min.toArray().map((v) => Math.round(v * 10) / 10),
            max: box.max.toArray().map((v) => Math.round(v * 10) / 10),
            isInstanced: !!obj.isInstancedMesh,
          })
        }
      })
      return out
    },
    pickScreenNormalized(nx, ny) {
      const rc = new THREE.Raycaster()
      rc.setFromCamera(new THREE.Vector2(nx, ny), camera)
      const hits = rc.intersectObjects(scene.children, true).filter((h) => h.object.visible && h.object.type !== 'Line' && !h.object.isLineSegments)
      return hits.slice(0, 5).map((h) => ({
        name: h.object.name || h.object.type,
        parentName: h.object.parent?.name || h.object.parent?.type,
        materialColor: h.object.material?.color ? `#${h.object.material.color.getHexString()}` : null,
        point: h.point.toArray().map((v) => Math.round(v * 100) / 100),
        geometryType: h.object.geometry?.type,
      }))
    },
    focusOn(position, target) {
      camera.position.set(position[0], position[1], position[2])
      controls.target.set(target[0], target[1], target[2])
      state.cameraTween = null
      controls.enabled = true
      controls.update()
    },
    update,
    resize,
    dispose,
    setLanguage(enabled) {
      state.en = !!enabled
      if (state.lastSnapshot) updateLabels(state.lastSnapshot)
    },
    setStatusVisible(visible) {
      state.statusVisible = !!visible
      // 立即同步 DOM display，不依赖下一帧渲染（低帧率设备下开关响应无残影）
      const labelEls = [
        ...Object.values(labelRefs.workshops).map((r) => r.el),
        ...Object.values(lineLabels).map((r) => r.el),
        ...Object.values(deviceLabels).map((r) => r.el),
      ]
      for (const el of labelEls) el.style.display = state.statusVisible ? '' : 'none'
      if (state.lastSnapshot) updateLabels(state.lastSnapshot)
    },
    setRoam(enabled) {
      state.roamEnabled = !!enabled
      renderer.domElement.style.cursor = state.roamEnabled ? 'grab' : 'default'
    },
    getCameraPose() {
      return {
        position: camera.position.toArray().map((v) => Math.round(v * 100) / 100),
        target: controls.target.toArray().map((v) => Math.round(v * 100) / 100),
      }
    },
    getBeltMotionSample() {
      // 供 E2E 验证：真实带面纹理特征世界位置（对纹理周期 texPeriodLen 取模）与工件/接驳件实际位置同帧采样对比
      const sample = { links: {} }
      for (const line of LINES) {
        const beltMap = lineBeltTextures[line.id]
        const piece0 = lineWorkpieces[line.id]?.[0]
        const len = line.length - 1.6
        const rx = beltMap?.repeat?.x || 1
        sample[line.id] = {
          // 纹理特征世界 X 位置（单位：米，模 texPeriodLen = len/rx 后对应真实世界位移）
          surfaceWorldX: beltMap ? beltTextureSurfaceWorldX(beltMap.offset.x, rx, len) : 0,
          texPeriodLen: len / rx,
          repeatX: rx,
          workpieceX: piece0 ? piece0.position.x : 0,
          spanX: lineWrapPathX(line).end - lineWrapPathX(line).start,
          beltLen: len,
          flowX: 1,
        }
      }
      for (const cfg of TRANSFER_LINKS) {
        const bt = transferRuntime.linkBeltTextures[cfg.id]
        const ls = transferLinksLiveRef.find((l) => l.id === cfg.id)
        const rx = bt?.map?.repeat?.x || 1
        const firstBeltPart = transferPartsLiveRef.find((p) => p.linkId === cfg.id && p.mode === 'belt')
        sample.links[cfg.id] = {
          surfaceWorldS: bt ? beltTextureSurfaceWorldX(bt.map.offset.x, rx, bt.length) : 0,
          texPeriodLen: bt ? bt.length / rx : 1,
          beltMileage: ls ? ls.beltMileage : 0,
          beltSpeed: ls ? ls.beltSpeed : 0,
          firstBeltPartId: firstBeltPart ? firstBeltPart.id : null,
          firstBeltPartS: firstBeltPart ? firstBeltPart.s : null,
          pushDist: cfg.pushDist,
        }
      }
      return sample
    },
    getStats() {
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        blender: { ...blenderStatus },
        transfer: {
          partMeshes: transferRuntime.partMeshes.size,
          upgradedShuttles: Object.values(transferRuntime.shuttles).filter((s) => s.upgraded).length,
          rollerInstances: transferRuntime.rollerSets.reduce((s, r) => s + r.entries.length, 0),
        },
      }
    },
  }
}
