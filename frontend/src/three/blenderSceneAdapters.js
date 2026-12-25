/**
 * 把 Blender 导出的 GLB 原型无损接入 Three.js 数字孪生场景：
 *  - 保留原有视觉组的位置/旋转/父级、状态灯 LED、焊接火花与喷涂雾效对象；
 *  - 重新绑定关节节点（Shoulder / Elbow / Wrist / Ram），由现有相位仿真直接驱动；
 *  - 按原型本地包围盒底面把工件精确落在皮带面（1.405m）上，不悬空、不穿模。
 */
import * as THREE from 'three'

const BELT_SURFACE_Y = 1.405

export function resolveBlenderMaterial(matName, materials, overrides = {}) {
  if (overrides[matName]) return overrides[matName]
  const map = {
    DarkSteel: materials.darkSteel,
    Steel: materials.steel,
    MetalLight: materials.metalLight || materials.steelLight,
    Rubber: materials.rubber || materials.tire,
    Copper: materials.copper,
    Glass: materials.glassDark,
    Tire: materials.tire,
    Rim: materials.metalLight,
    LightWhite: materials.emissiveWhite,
    LightRed: materials.emissiveRed,
    Yellow: materials.safetyYellow,
    Cargo: materials.cargo,
    Concrete: materials.concreteLight,
    Blue: materials.blue,
  }
  return map[matName] || null
}

export function instantiateBlender(template, materials, overrides = {}) {
  const instance = template.clone(true)
  instance.traverse((obj) => {
    if (!obj.isMesh) return
    const next = resolveBlenderMaterial(obj.material?.name || '', materials, overrides)
    if (next) obj.material = next
    obj.castShadow = false
    obj.receiveShadow = true
  })
  return instance
}

function robotBodyMaterialFor(device, materials) {
  if (device.stepKind === 'spray') return materials.robotWhite
  if (device.stepKind === 'assembly') return materials.robotBlue
  return materials.robotYellow
}

export function poseKindForStepKind(stepKind) {
  if (stepKind === 'spray') return 'spray'
  if (stepKind === 'assembly') return 'assembly'
  return 'spot'
}

function clearChildrenExcept(group, keep) {
  const keepSet = new Set(keep.filter(Boolean))
  for (const child of [...group.children]) {
    if (!keepSet.has(child)) group.remove(child)
  }
}

export function applyBlenderToScene({
  templates,
  deviceVisuals,
  lineWorkpieces,
  lineGroups,
  materials,
  devices,
  lines,
}) {
  let devicesUpgraded = 0
  let workpiecesUpgraded = 0
  const assetCounts = {}

  // 1. 设备原型替换（保持 visual.group 位置/旋转与父级不变）
  for (const device of devices) {
    const visual = deviceVisuals[device.id]
    if (!visual) continue
    let key = null
    if (device.kind === 'robot') key = 'robot_arm'
    else if (device.kind === 'press') key = 'servo_press'
    else if (device.kind === 'feeder') key = 'coil_feeder'
    else if (device.kind === 'agv') key = 'agv_carrier'
    if (!key || !templates[key]) continue

    const overrides = {}
    if (key === 'robot_arm') overrides.RobotBody = robotBodyMaterialFor(device, materials)
    if (key === 'servo_press') overrides.RobotBody = materials.robotBlue
    if (key === 'coil_feeder') overrides.Blue = materials.steel
    const inst = instantiateBlender(templates[key], materials, overrides)

    if (key === 'robot_arm') {
      const poseKind = poseKindForStepKind(device.stepKind)
      const toolNames = { spot: 'ToolSpot', spray: 'ToolSpray', assembly: 'ToolAssembly' }
      const activeToolName = toolNames[poseKind]
      for (const [kind, nodeName] of Object.entries(toolNames)) {
        const toolNode = inst.getObjectByName(nodeName)
        if (toolNode) toolNode.visible = kind === poseKind
      }
      // 火花与雾效挂到对应工具的末端节点下，跟随腕部真实运动
      const spotTool = inst.getObjectByName('ToolSpot')
      const sprayTool = inst.getObjectByName('ToolSpray')
      if (visual.spark) {
        spotTool?.add(visual.spark)
        visual.spark.position.set(0, 1.4, 0)
      }
      if (visual.mist) {
        sprayTool?.add(visual.mist)
        visual.mist.position.set(0, 1.62, 0)
      }
      const shoulder = inst.getObjectByName('Shoulder')
      const elbow = inst.getObjectByName('Elbow')
      const wrist = inst.getObjectByName('Wrist')
      if (shoulder && elbow && wrist) {
        clearChildrenExcept(visual.group, [visual.led])
        visual.group.add(inst)
        if (visual.led && !visual.led.parent) visual.group.add(visual.led)
        visual.joints = { shoulder, elbow, wrist }
        visual.poseKind = poseKind
        visual.sideOffset = Math.abs(visual.group.position.z) || 5.6
        visual.blender = true
        devicesUpgraded += 1
        assetCounts[key] = (assetCounts[key] || 0) + 1
      }
    } else if (key === 'servo_press') {
      const ram = inst.getObjectByName('Ram')
      if (ram) {
        clearChildrenExcept(visual.group, [visual.led])
        visual.group.add(inst)
        if (visual.led && !visual.led.parent) visual.group.add(visual.led)
        visual.ram = ram
        visual.baseRamY = ram.position.y
        visual.blender = true
        devicesUpgraded += 1
        assetCounts[key] = (assetCounts[key] || 0) + 1
      }
    } else {
      clearChildrenExcept(visual.group, [visual.led])
      visual.group.add(inst)
      if (visual.led && !visual.led.parent) visual.group.add(visual.led)
      visual.blender = true
      devicesUpgraded += 1
      assetCounts[key] = (assetCounts[key] || 0) + 1
    }
  }

  // 2. 产线工件原型替换（四阶段全部使用 Blender 模型，底面精确贴合皮带面 1.405m）
  for (const line of lines) {
    const pieces = lineWorkpieces[line.id]
    const parent = lineGroups[line.id]
    if (!pieces || !parent) continue
    for (let i = 0; i < pieces.length; i += 1) {
      const old = pieces[i]
      let key = null
      if (line.stage === 'stamping') key = 'stamped_panel'
      else if (line.stage === 'welding') key = 'weld_frame'
      else if (line.stage === 'paint') key = 'car_shell'
      else key = 'car_vehicle'
      if (!templates[key]) continue

      const overrides = {}
      if (key === 'car_vehicle') {
        const palette = [materials.carBody, materials.blue, materials.white]
        overrides.CarBody = palette[i % palette.length]
      }
      const inst = instantiateBlender(templates[key], materials, overrides)
      inst.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(inst)
      const minY = Number.isFinite(box.min.y) ? box.min.y : 0
      const baseY = BELT_SURFACE_Y - minY // 让模型最低点恰好落在皮带面
      inst.position.set(old.position.x, baseY, old.position.z)
      inst.userData = { baseY, snapToBelt: true, blenderPrototype: key }
      inst.visible = old.visible
      parent.add(inst)
      parent.remove(old)
      pieces[i] = inst
      workpiecesUpgraded += 1
      assetCounts[key] = (assetCounts[key] || 0) + 1
    }
  }

  return { devicesUpgraded, workpiecesUpgraded, assetCounts }
}
