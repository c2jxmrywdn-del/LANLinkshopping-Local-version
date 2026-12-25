/**
 * 六轴机器人矢状面二连杆逆运动学（纯函数，无 THREE 依赖，可单测）。
 *
 * 节点与坐标契约（与 Blender 原型及 Three.js 场景一致）：
 *  - Shoulder 位于机器人本地 (0, 1.72, 0)，Shoulder.rotation.x = α；
 *  - Elbow 位于 Shoulder 本地 (0, 3.2, 0)，Elbow.rotation.x = β；
 *  - Wrist 位于 Elbow 本地 (0, 2.55, 0)，Wrist.rotation.x = γ；
 *  - 工具沿 Wrist 本地 +Y 轴伸出，真实伸出长度 toolLength 由 Blender 网格顶点实测（manifest.kinematics.toolTipsFromWrist）。
 *  - 绕 Three X 轴旋转 θ 时，向量 (0, L, 0) 映射为 (0, L·cosθ, L·sinθ)（本地 +Z 指向产线工件侧）。
 */

export const DEFAULT_LINK_LENGTHS = Object.freeze({ shoulderHeight: 1.72, upperArm: 3.2, forearm: 2.55 })
export const TOOL_LENGTH_M = 1.85 // 与 Blender 实测一致（点焊 1.85m / 喷涂 1.855m / 装配 1.85m）
export const BELT_TOP_Y = 1.405
export const ROBOT_FLOOR_Y = 0.675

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

  // 肘上构型：上臂前上方抬起，前臂向下/向前伸向目标
  const shoulderAngle = targetAngle - alphaOffset
  const elbowBend = Math.PI - elbowInterior
  return { shoulder: shoulderAngle, elbow: elbowBend, clamped: distRaw > maxReach || distRaw < minReach }
}

export function forwardTwoBone(shoulderAngle, elbowAngle, l1 = DEFAULT_LINK_LENGTHS.upperArm, l2 = DEFAULT_LINK_LENGTHS.forearm) {
  const y1 = l1 * Math.cos(shoulderAngle)
  const z1 = l1 * Math.sin(shoulderAngle)
  const totalForearm = shoulderAngle + elbowAngle
  return {
    y: y1 + l2 * Math.cos(totalForearm),
    z: z1 + l2 * Math.sin(totalForearm),
  }
}

const smoothstep01 = (t) => {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
}

/**
 * 按工序相位（0..1）求解关节角，使 Blender 模型真实的工具尖端精确落在目标位置：
 *  - 工作窗口 phase ∈ [0.28, 0.62]：工具尖端贴近工件侧围外表面外侧 standoff 距离（点焊 5.5cm / 喷涂 24cm / 装配 6cm），
 *    水平方向严格保持在工件外包络之外（永不穿入车身）；沿侧围竖向小幅扫掠模拟多焊点/喷涂轨迹；
 *    工具近水平伸入，腕部停于车身外侧安全空间；
 *  - 过渡/待机：抬臂收回到远高于车顶的安全待机位（高于车顶 1m 以上）；
 *  - 进出窗口使用三次 smoothstep（C¹ 连续，端点角速度为 0，无急动度跳变）。
 */
export function solveRobotPoseForPhase(phase, kind = 'spot', sideOffset = 5.4, carHalfWidth = 0.95, toolLength = TOOL_LENGTH_M) {
  const p = phase - Math.floor(phase) // 精确 floor 取模，避免 (x%1+1)%1 在 0.62 边界的浮点舍入漂移
  const inWindow = p >= 0.28 && p <= 0.62
  const u = inWindow ? (p - 0.28) / (0.62 - 0.28) : (p < 0.28 ? 0 : 1)
  const blend = inWindow ? smoothstep01(u) : 0
  // 侧围竖向焊点/喷涂轨迹扫掠（只在水平距离之外做 Y 向运动，不朝车身方向推进）
  const verticalSweep = inWindow ? Math.sin(u * Math.PI * 4) * (kind === 'spray' ? 0.24 : 0.12) * Math.sin(Math.PI * u) : 0

  const standoff = kind === 'spray' ? 0.24 : kind === 'assembly' ? 0.06 : 0.055
  const workDist = Math.max(2.4, sideOffset - carHalfWidth - standoff)
  const idleDist = Math.min(2.2, sideOffset * 0.33)
  const distFromRobot = idleDist + (workDist - idleDist) * blend

  const beltInRobotLocal = BELT_TOP_Y - ROBOT_FLOOR_Y // 0.73m
  const workHeightAboveBelt = kind === 'spray' ? 1.02 : kind === 'assembly' ? 0.92 : 1.04
  const workTipLocalY = beltInRobotLocal + workHeightAboveBelt + verticalSweep
  const idleTipLocalY = beltInRobotLocal + 2.62 // 高于车顶 ≥1m 的安全高度
  const tipLocalY = idleTipLocalY + (workTipLocalY - idleTipLocalY) * blend

  // 工具倾角：待机 0.5rad 抬起，作业时 1.47rad（约 84°，近水平微向下探向工件侧面）
  const toolAngle = 0.5 + (1.47 - 0.5) * blend

  const dyTip = tipLocalY - DEFAULT_LINK_LENGTHS.shoulderHeight
  const dzTip = distFromRobot
  const dy = dyTip - toolLength * Math.cos(toolAngle)
  const dz = dzTip - toolLength * Math.sin(toolAngle)

  const ik = solveTwoBoneIk(dy, dz)
  const wrist = toolAngle - (ik.shoulder + ik.elbow)
  return {
    shoulder: ik.shoulder,
    elbow: ik.elbow,
    wrist,
    dyTip,
    dzTip,
    toolAngle,
    inWork: inWindow && blend > 0.72,
    blend,
    standoff,
    clamped: ik.clamped,
  }
}

/** 由关节角正运动学计算肩、肘、腕、工具尖在机器人本地坐标系下的精确 3D 坐标（用于连杆碰撞检测） */
export function robotLinkPoints(pose, toolLength = TOOL_LENGTH_M) {
  const { shoulderHeight, upperArm, forearm } = DEFAULT_LINK_LENGTHS
  const sy = shoulderHeight
  const sz = 0
  const ey = sy + upperArm * Math.cos(pose.shoulder)
  const ez = sz + upperArm * Math.sin(pose.shoulder)
  const fa = pose.shoulder + pose.elbow
  const wy = ey + forearm * Math.cos(fa)
  const wz = ez + forearm * Math.sin(fa)
  const wa = fa + pose.wrist // 严格等于 pose.toolAngle
  const ty = wy + toolLength * Math.cos(wa)
  const tz = wz + toolLength * Math.sin(wa)
  return {
    shoulder: [0, sy, sz],
    elbow: [0, ey, ez],
    wrist: [0, wy, wz],
    tip: [0, ty, tz],
  }
}
