/**
 * Blender GLB 原型加载与运动学实测：
 *  - 并行加载 9 类原型，不阻塞首屏；
 *  - 在 Wrist 本地坐标系实测三套末端工具的真实前端距离（消除按估计长度 IK 导致的工具插进车身穿模）；
 *  - 在 Ram 本地坐标系实测滑块下模底面偏移（供冲压行程防穿模校验）。
 */
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import * as THREE from 'three'

export const BLENDER_PROTOTYPE_KEYS = Object.freeze([
  'robot_arm',
  'servo_press',
  'coil_feeder',
  'agv_carrier',
  'shuttle_rgv',
  'car_vehicle',
  'car_shell',
  'weld_frame',
  'stamped_panel',
])

export function blenderModelBaseUrl() {
  const base = import.meta.env.BASE_URL || '/'
  return `${base.replace(/\/?$/, '/')}models/factory/`
}

function measureToolTipsFromWrist(robotTemplate) {
  robotTemplate.updateMatrixWorld(true)
  const wrist = robotTemplate.getObjectByName('Wrist')
  const invWrist = wrist ? new THREE.Matrix4().copy(wrist.matrixWorld).invert() : null
  const result = {}
  const mapping = { spot: 'ToolSpot', spray: 'ToolSpray', assembly: 'ToolAssembly' }
  for (const [kind, name] of Object.entries(mapping)) {
    const tool = robotTemplate.getObjectByName(name)
    if (!wrist || !tool || !invWrist) {
      result[kind] = 1.85
      continue
    }
    let maxLocalY = -Infinity
    const v = new THREE.Vector3()
    const m = new THREE.Matrix4().multiplyMatrices(invWrist, new THREE.Matrix4())
    tool.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry?.attributes?.position) return
      const pos = obj.geometry.attributes.position
      m.multiplyMatrices(invWrist, obj.matrixWorld)
      for (let i = 0; i < pos.count; i += 1) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m)
        if (v.y > maxLocalY) maxLocalY = v.y
      }
    })
    result[kind] = Number.isFinite(maxLocalY) && maxLocalY > 0.5 ? Number(maxLocalY.toFixed(4)) : 1.85
  }
  return result
}

function measurePressRam(pressTemplate) {
  pressTemplate.updateMatrixWorld(true)
  const ram = pressTemplate.getObjectByName('Ram')
  if (!ram) return { baseRamY: 3.15, bottomOffsetY: -1.0 }
  const inv = new THREE.Matrix4().copy(ram.matrixWorld).invert()
  const m = new THREE.Matrix4()
  const v = new THREE.Vector3()
  let minLocalY = Infinity
  ram.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry?.attributes?.position) return
    m.multiplyMatrices(inv, obj.matrixWorld)
    const pos = obj.geometry.attributes.position
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m)
      if (v.y < minLocalY) minLocalY = v.y
    }
  })
  return {
    baseRamY: Number(ram.position.y.toFixed(4)),
    bottomOffsetY: Number((Number.isFinite(minLocalY) ? minLocalY : -1.0).toFixed(4)),
  }
}

export async function loadBlenderPrototypes(baseUrl = blenderModelBaseUrl(), loader = new GLTFLoader()) {
  const entries = await Promise.all(
    BLENDER_PROTOTYPE_KEYS.map(async (key) => {
      const gltf = await loader.loadAsync(`${baseUrl}${key}.glb`)
      return [key, gltf.scene]
    }),
  )
  const templates = Object.fromEntries(entries)
  const toolLengths = measureToolTipsFromWrist(templates.robot_arm)
  const pressRam = measurePressRam(templates.servo_press)

  if (!templates.robot_arm.getObjectByName('Shoulder') || !templates.robot_arm.getObjectByName('Wrist')) {
    throw new Error('robot_arm 原型缺少关节节点')
  }
  return { templates, toolLengths, pressRam }
}
