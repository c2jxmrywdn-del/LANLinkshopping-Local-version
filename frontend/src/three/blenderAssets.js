/**
 * Blender 原型资产加载器。
 *
 * 原型由 scripts/blender/build_blender_assets.py 在 Blender 5.x 中按 1:1 米制建模导出，
 * 保留关节层级（Shoulder / Elbow / Wrist / Ram）与语义材质名，运行时映射到场景材质实例。
 */
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export const BLENDER_PROTOTYPE_KEYS = Object.freeze([
  'robot_arm',
  'servo_press',
  'coil_feeder',
  'agv_carrier',
  'car_vehicle',
  'car_shell',
  'weld_frame',
  'stamped_panel',
])

export function blenderModelBaseUrl() {
  const base = (import.meta.env && import.meta.env.BASE_URL) || '/'
  const normalized = base.endsWith('/') ? base : `${base}/`
  return `${normalized}models/factory/`
}

/**
 * 并行加载全部 Blender 原型 GLB。任一资产失败会整体 reject，由调用方回退程序化几何，
 * 保证三维场景绝不因原型缺失而白屏。
 */
export async function loadBlenderPrototypes(baseUrl = blenderModelBaseUrl(), loader = null) {
  const gltfLoader = loader || new GLTFLoader()
  const entries = await Promise.all(
    BLENDER_PROTOTYPE_KEYS.map(async (key) => {
      const gltf = await gltfLoader.loadAsync(`${baseUrl}${key}.glb`)
      const scene = gltf.scene
      scene.updateMatrixWorld(true)
      return [key, scene]
    }),
  )
  const templates = Object.fromEntries(entries)
  // 校验关节契约：原型缺少必需节点时立即报错走降级，避免静默不动作
  const robot = templates.robot_arm
  for (const required of ['Shoulder', 'Elbow', 'Wrist', 'ToolSpot', 'ToolSpray', 'ToolAssembly']) {
    if (!robot.getObjectByName(required)) throw new Error(`robot_arm.glb 缺少关节节点 ${required}`)
  }
  if (!templates.servo_press.getObjectByName('Ram')) throw new Error('servo_press.glb 缺少 Ram 节点')
  return { templates, baseUrl }
}
