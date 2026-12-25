/**
 * 纯函数三维/平面碰撞与净距检测工具（无 THREE 依赖，供仿真互锁、场景构建与防穿模单元测试共用）。
 *
 * 约定：
 * - AABB 结构：{ minX, minY, minZ, maxX, maxY, maxZ }
 * - OBB（仅绕 Y 旋转 yaw，高度轴水平放置）结构：{ x, z, minY, maxY, halfX, halfZ, yaw }
 *   Three.js rotation.y = yaw 时，本地 +X → (cos yaw, 0, -sin yaw)，本地 +Z → (sin yaw, 0, cos yaw)。
 */

const EPS = 1e-9

export function aabbOverlap(a, b, margin = 0) {
  return (
    a.minX < b.maxX - margin + EPS && a.maxX > b.minX + margin - EPS &&
    a.minY < b.maxY - margin + EPS && a.maxY > b.minY + margin - EPS &&
    a.minZ < b.maxZ - margin + EPS && a.maxZ > b.minZ + margin - EPS
  ) && aabbPenetrationDepth(a, b) > margin
}

export function aabbPenetrationDepth(a, b) {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY)
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ)
  if (ox <= 0 || oy <= 0 || oz <= 0) return 0
  return Math.min(ox, oy, oz)
}

/** 平面上两 AABB 的最小分离间隙（若重叠返回 -penetration） */
export function aabb2dGap(a, b) {
  const gx = Math.max(a.minX - b.maxX, b.minX - a.maxX)
  const gz = Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ)
  if (gx >= 0 || gz >= 0) return Math.max(gx, gz)
  return Math.max(gx, gz) // 两者均负，返回较小的穿透深度（负数）
}

export function makeAabb(cx, cy, cz, w, h, d) {
  return {
    minX: cx - w / 2, maxX: cx + w / 2,
    minY: cy - h / 2, maxY: cy + h / 2,
    minZ: cz - d / 2, maxZ: cz + d / 2,
  }
}

export function obbAxesXZ(yaw = 0) {
  return {
    ux: { x: Math.cos(yaw), z: -Math.sin(yaw) },
    uz: { x: Math.sin(yaw), z: Math.cos(yaw) },
  }
}

function projectOnto(cx, cz, hx, hz, axes, ax) {
  const center = cx * ax.x + cz * ax.z
  const r = hx * Math.abs(axes.ux.x * ax.x + axes.ux.z * ax.z)
    + hz * Math.abs(axes.uz.x * ax.x + axes.uz.z * ax.z)
  return { min: center - r, max: center + r }
}

/**
 * XZ 平面两个有向包围盒 SAT 检测：
 * 返回 { overlaps, separation }，separation >= 0 为最小投影间隙；separation < 0 为最大穿透深度（负值）。
 */
export function obb2dSat(a, b) {
  const axesA = obbAxesXZ(a.yaw || 0)
  const axesB = obbAxesXZ(b.yaw || 0)
  const candidates = [axesA.ux, axesA.uz, axesB.ux, axesB.uz]
  let minGap = Infinity
  for (const ax of candidates) {
    const pa = projectOnto(a.x, a.z, a.halfX, a.halfZ, axesA, ax)
    const pb = projectOnto(b.x, b.z, b.halfX, b.halfZ, axesB, ax)
    const gap = Math.max(pa.min - pb.max, pb.min - pa.max)
    if (gap >= 0) return { overlaps: false, separation: gap }
    minGap = Math.min(minGap, gap) // gap < 0，越大越接近分离
  }
  return { overlaps: true, separation: minGap }
}

/** 带安全边距（沿各局部轴外扩 margin）的 OBB 重叠判定：间距 < margin 时返回 true */
export function obb3dOverlaps(a, b, margin = 0) {
  if (a.maxY + margin <= b.minY || b.maxY + margin <= a.minY) return false
  const aa = { ...a, halfX: a.halfX + margin, halfZ: a.halfZ + margin }
  const bb = { ...b, halfX: b.halfX + margin, halfZ: b.halfZ + margin }
  return obb2dSat(aa, bb).overlaps
}

function obb2dCorners(a) {
  const axes = obbAxesXZ(a.yaw || 0)
  const out = []
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      out.push({
        x: a.x + axes.ux.x * a.halfX * sx + axes.uz.x * a.halfZ * sz,
        z: a.z + axes.ux.z * a.halfX * sx + axes.uz.z * a.halfZ * sz,
      })
    }
  }
  // 排序为顺时针/逆时针环（按极角排序保证凸四边形环序）
  return out.sort((p, q) => Math.atan2(p.z - a.z, p.x - a.x) - Math.atan2(q.z - a.z, q.x - a.x))
}

function segDist2d(ax, ay, bx, by, cx, cy, dx, dy) {
  const ux = bx - ax, uz = by - ay, vx = dx - cx, vz = dy - cy
  const wx = ax - cx, wz = ay - cy
  const a = ux * ux + uz * uz, b = ux * vx + uz * vz, c = vx * vx + vz * vz
  const d = ux * wx + uz * wz, e = vx * wx + vz * wz
  const cl = (v) => Math.max(0, Math.min(1, v))
  const at = (s, t) => Math.hypot(wx + s * ux - t * vx, wz + s * uz - t * vz)
  const cands = []
  const D = a * c - b * b
  if (D > 1e-12) {
    const s0 = (b * e - c * d) / D
    const t0 = (a * e - b * d) / D
    if (s0 >= 0 && s0 <= 1 && t0 >= 0 && t0 <= 1) cands.push(at(s0, t0))
  }
  cands.push(at(0, c > 1e-12 ? cl(e / c) : 0), at(1, c > 1e-12 ? cl((e + b) / c) : 0))
  cands.push(at(a > 1e-12 ? cl(-d / a) : 0, 0), at(a > 1e-12 ? cl((b - d) / a) : 0, 1))
  return Math.min(...cands)
}

/** 两个 OBB 的真实欧氏最小距离（不重叠为正距离，重叠为负穿透深度） */
export function obb3dSeparation(a, b) {
  const s2 = obb2dSat(a, b)
  if (s2.overlaps) {
    const gy = Math.max(a.minY - b.maxY, b.minY - a.maxY)
    if (gy >= 0) return gy
    return s2.separation // 负穿透深度
  }
  const gy = Math.max(a.minY - b.maxY, b.minY - a.maxY)
  if (gy >= 0) return Math.max(gy, s2.separation)
  // 2D 不重叠：精确计算两四边形 4×4 边段最小距离
  const ca = obb2dCorners(a)
  const cb = obb2dCorners(b)
  let best = Infinity
  for (let i = 0; i < 4; i += 1) {
    const a0 = ca[i], a1 = ca[(i + 1) % 4]
    for (let j = 0; j < 4; j += 1) {
      const b0 = cb[j], b1 = cb[(j + 1) % 4]
      const d = segDist2d(a0.x, a0.z, a1.x, a1.z, b0.x, b0.z, b1.x, b1.z)
      if (d < best) best = d
    }
  }
  return best
}

function closestPointOnSegment(px, py, pz, ax, ay, az, bx, by, bz) {
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  const len2 = dx * dx + dy * dy + dz * dz
  if (len2 < EPS) return { x: ax, y: ay, z: az }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len2))
  return { x: ax + dx * t, y: ay + dy * t, z: az + dz * t }
}

function segmentSegmentDistance(p0, p1, q0, q1) {
  // 凸二次函数在 [0,1]² 上的最小值必在内部驻点或四条边界的精确解中，取 5 个精确候选最小值（解析严格）
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2]
  const vx = q1[0] - q0[0], vy = q1[1] - q0[1], vz = q1[2] - q0[2]
  const wx = p0[0] - q0[0], wy = p0[1] - q0[1], wz = p0[2] - q0[2]
  const a = ux * ux + uy * uy + uz * uz
  const b = ux * vx + uy * vy + uz * vz
  const c = vx * vx + vy * vy + vz * vz
  const d = ux * wx + uy * wy + uz * wz
  const e = vx * wx + vy * wy + vz * wz
  const distAt = (s, t) => {
    const dx = wx + s * ux - t * vx
    const dy = wy + s * uy - t * vy
    const dz = wz + s * uz - t * vz
    return Math.hypot(dx, dy, dz)
  }
  const cl = (v) => Math.max(0, Math.min(1, v))
  const cands = []
  const D = a * c - b * b
  if (D > 1e-12) {
    const s0 = (b * e - c * d) / D
    const t0 = (a * e - b * d) / D
    if (s0 >= 0 && s0 <= 1 && t0 >= 0 && t0 <= 1) cands.push(distAt(s0, t0))
  }
  cands.push(distAt(0, c > 1e-12 ? cl(e / c) : 0))
  cands.push(distAt(1, c > 1e-12 ? cl((e + b) / c) : 0))
  cands.push(distAt(a > 1e-12 ? cl(-d / a) : 0, 0))
  cands.push(distAt(a > 1e-12 ? cl((b - d) / a) : 0, 1))
  return Math.min(...cands)
}

/** 线段与 AABB 是否相交（slab 法） */
export function segmentIntersectsAabb(p0, p1, box) {
  let tMin = 0
  let tMax = 1
  const axes = [
    [p0[0], p1[0], box.minX, box.maxX],
    [p0[1], p1[1], box.minY, box.maxY],
    [p0[2], p1[2], box.minZ, box.maxZ],
  ]
  for (const [a0, a1, lo, hi] of axes) {
    const d = a1 - a0
    if (Math.abs(d) < EPS) {
      if (a0 < lo || a0 > hi) return false
    } else {
      let t1 = (lo - a0) / d
      let t2 = (hi - a0) / d
      if (t1 > t2) [t1, t2] = [t2, t1]
      tMin = Math.max(tMin, t1)
      tMax = Math.min(tMax, t2)
      if (tMin > tMax) return false
    }
  }
  return true
}

/** 点到 AABB 的精确欧氏距离 */
export function pointToAabbDistance(x, y, z, box) {
  const dx = Math.max(box.minX - x, 0, x - box.maxX)
  const dy = Math.max(box.minY - y, 0, y - box.maxY)
  const dz = Math.max(box.minZ - z, 0, z - box.maxZ)
  return Math.hypot(dx, dy, dz)
}

/** 线段到 AABB 的最小欧氏距离：f(t)=dist(S(t),Box) 为凸函数，三分搜索全局收敛（含面内部最近点），精度 < 1e-9 */
export function segmentToAabbDistance(p0, p1, box) {
  if (segmentIntersectsAabb(p0, p1, box)) return 0
  const f = (t) => pointToAabbDistance(
    p0[0] + (p1[0] - p0[0]) * t,
    p0[1] + (p1[1] - p0[1]) * t,
    p0[2] + (p1[2] - p0[2]) * t,
    box,
  )
  let lo = 0
  let hi = 1
  for (let i = 0; i < 60; i += 1) {
    const m1 = lo + (hi - lo) / 3
    const m2 = hi - (hi - lo) / 3
    if (f(m1) <= f(m2)) hi = m2
    else lo = m1
  }
  return f((lo + hi) / 2)
}

/** 点到线段的距离 */
export function pointToSegmentDistance(px, py, pz, a, b) {
  const c = closestPointOnSegment(px, py, pz, a[0], a[1], a[2], b[0], b[1], b[2])
  return Math.hypot(px - c.x, py - c.y, pz - c.z)
}

/** 两线段最短距离（用于检查不同连杆间自碰撞） */
export function segmentToSegmentDistance(a0, a1, b0, b1) {
  return segmentSegmentDistance(a0, a1, b0, b1)
}
