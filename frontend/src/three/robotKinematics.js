/**
 * 六轴机器人矢状面二连杆逆运动学（纯函数，无 THREE 依赖，可单测）。
 *
 * 机械臂节点约定（与 factoryScene.js / Blender 原型一致）：
 *  - Shoulder 位于机器人本地 (0, 1.72, 0)，肘部 Shoulder.rotation.x = α；
 *  - Elbow 位于 Shoulder 本地 (0, 3.2, 0)，小臂局部偏移 (0, L2, 0)，Elbow.rotation.x = β；
 *  - 绕 Three.js X 轴旋转角度 θ 时，向量 (0, L, 0) 映射为 (0, L·cosθ, L·sinθ)（Z 为前向，朝产线方向）。
 *
 * 已知腕部相对肩关节的目标位移 (dy, dz)，解出 α、β，使腕部落点精确落在目标上。
 */
export const DEFAULT_LINK_LENGTHS = Object.freeze({ shoulderHeight: 1.72, upperArm: 3.2, forearm: 2.55 })

export function solveTwoBoneIk(dy, dz, l1 = DEFAULT_LINK_LENGTHS.upperArm, l2 = DEFAULT_LINK_LENGTHS.forearm) {
  const distRaw = Math.hypot(dy, dz)
  const minReach = Math.abs(l1 - l2) + 0.08
  const maxReach = (l1 + l2) * 0.985
  const d = Math.min(maxReach, Math.max(minReach, distRaw || minReach))

  const targetAngle = Math.atan2(dz, dy)
  const cosElbowInterior = (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2)
  const elbowInterior = Math.acos(Math.min(1, Math.max(-1, cosElbowInterior)))
  const cosAlphaOffset = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)
  const alphaOffset = Math.acos(Math.min(1, Math.max(-1, cosAlphaOffset)))

  // 肘上构型：上臂前上方抬起，前臂向下伸向工件（真实汽车点焊/喷涂机器人常见姿态）
  const shoulderAngle = targetAngle - alphaOffset
  const elbowBend = Math.PI - elbowInterior
  return { shoulder: shoulderAngle, elbow: elbowBend, clamped: distRaw > maxReach || distRaw < minReach }
}

/** 正运动学：由肩/肘角度计算腕部相对肩部的 (y, z) 位移，用于单测验证 IK 精度。 */
export function forwardTwoBone(shoulderAngle, elbowAngle, l1 = DEFAULT_LINK_LENGTHS.upperArm, l2 = DEFAULT_LINK_LENGTHS.forearm) {
  const y1 = l1 * Math.cos(shoulderAngle)
  const z1 = l1 * Math.sin(shoulderAngle)
  const totalForearm = shoulderAngle + elbowAngle
  return {
    y: y1 + l2 * Math.cos(totalForearm),
    z: z1 + l2 * Math.sin(totalForearm),
  }
}

/**
 * 按工序相位（0..1）求解腕部目标与腕部转角，让工具尖端精确落到目标位置：
 *  - 工作窗口 phase ∈ [0.28, 0.62]（对应点焊第 3-5 步 / 喷涂作业 / 总装拧紧）：工具尖端贴在白车身/涂装车身侧围外表面作业（不穿入车身）；
 *  - 过渡阶段：抬升收回到高于车顶的安全待机位。
 * 输入 sideOffset 为机械臂底座中心到产线中心线的水平距离（米），carHalfWidth 为工件半宽。
 * 返回 { shoulder, elbow, wrist, tipZ, tipY }（角度为 Three.js 绕 X 局部弧度）。
 */
export const TOOL_LENGTH_M = 1.18
const BELT_TOP_Y = 1.405
const ROBOT_FLOOR_Y = 0.675

export function solveRobotPoseForPhase(phase, kind = 'spot', sideOffset = 5.4, carHalfWidth = 0.95) {
  const p = ((phase % 1) + 1) % 1
  const inWork = p >= 0.28 && p <= 0.62
  let blend = 0
  if (inWork) {
    const u = (p - 0.28) / (0.62 - 0.28)
    blend = Math.sin(Math.PI * Math.min(1, Math.max(0, u))) ** 0.5
  }
  const sweep = inWork ? Math.sin(((p - 0.28) / 0.34) * Math.PI * 4) * 0.14 : 0

  // 工具尖端距机器人底座的前向距离（米）：作业伸到工件侧表面外侧 8cm，待机收回近身安全区
  const workDist = Math.max(2.4, sideOffset - carHalfWidth - 0.08)
  const idleDist = Math.min(2.2, sideOffset * 0.34)
  const distFromRobot = idleDist + (workDist - idleDist) * blend + sweep * blend

  // 工具尖端高度（距机器人底座高度）：作业在车身侧围中部，待机高于车顶 1 米以上
  const beltInRobotLocal = BELT_TOP_Y - ROBOT_FLOOR_Y
  const workTipLocalY = beltInRobotLocal + (kind === 'spray' ? 1.05 : kind === 'assembly' ? 0.95 : 0.88)
  const idleTipLocalY = beltInRobotLocal + 2.45
  const tipLocalY = idleTipLocalY + (workTipLocalY - idleTipLocalY) * blend
  const toolAngle = 0.45 + (1.22 - 0.45) * blend

  // 工具沿腕部 +Y 轴：腕部相对肩部的位移 = 工具尖端相对肩部位移 - 工具长度向量
  const dyTip = tipLocalY - DEFAULT_LINK_LENGTHS.shoulderHeight
  const dzTip = distFromRobot
  const dy = dyTip - TOOL_LENGTH_M * Math.cos(toolAngle)
  const dz = dzTip - TOOL_LENGTH_M * Math.sin(toolAngle)

  const ik = solveTwoBoneIk(dy, dz)
  const wrist = toolAngle - (ik.shoulder + ik.elbow)
  return {
    shoulder: ik.shoulder,
    elbow: ik.elbow,
    wrist,
    dyTip,
    dzTip,
    toolAngle,
    inWork: blend > 0.65,
    clamped: ik.clamped,
  }
}
