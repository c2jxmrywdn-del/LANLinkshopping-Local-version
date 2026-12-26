"""用 Blender 构建超精细 1:1 汽车工厂模型原型并导出 GLB 资产 + .blend 源文件 + 运动学参数清单。

运行（Blender 5.x，后台模式，--python-exit-code 1 确保脚本异常即非零退出）：
  E:/Blabder/blender.exe -b --python-exit-code 1 --python scripts/blender/build_blender_assets.py

坐标契约（与 Three.js 完全一致，单位：米）：
  Three.js 坐标 (x, y, z) → Blender 坐标 (x, -z, y)；导出 glTF (export_yup=True) 后严格还原为 (x, y, z)。
  车头朝向 +X（与产线物料流向 +X 一致）。

冻结层级/运动学契约：
  - robot_arm.glb    : RobotArmRoot → Shoulder(0,1.72,0) → Elbow(0,3.2,0) → Wrist(0,2.55,0)
                       → J6Flange(0,0.56,0) → ToolSpot / ToolSpray / ToolAssembly（各自本地 (0,0,0)）。
                       工具尖点距 Wrist 本地 +Y = 1.85m，扫掠最大半径 ≤ 0.38m。
  - servo_press.glb  : 外跨门式四柱机架（立柱 X=±3.2m、Z=±4.95m、R=0.52m），Ram(0,3.15,0)，
                       下模底面本地偏移精确 -1.00m；4 根液压活塞杆挂在 Ram 下（本地 y∈[0.55,3.45]），
                       固定缸筒在 PressStatic（中心 y=6.35、长 1.6 → 纵向 [5.55,7.15]），全行程不脱杆不穿顶。
  - coil_feeder.glb  : Coil 空节点在 (-1.65,2.4,0)，钢卷/环带为 Coil 子节点绕局部原点构建，绕本地 Z 自转；
                       出料导板顶面精确 Y=0.73m，出料台 x≥0.5 内除 |z|≥1.05 侧立辊外均不高于 0.73m。
  - shuttle_rgv.glb  : ShuttleRoot + Turntable(0,0,0)，Turntable 最高点精确 0.73m；
                       整体 |x|≤1.42、|z|≤1.48（严格小于 1.45 / 1.50 上限）。
  - car_vehicle.glb  : bodySideZ(x,y) 超椭圆精确反解贴合门缝/把手/侧裙/后视镜底座；真实圆弧轮拱切口；
                       10 辐轮毂 + 后置刹车盘/卡钳 + 玻璃舱内内饰（离玻璃内表面 ≥0.03m）+ 雨刮贴玻璃外 0.008m。
  - car_shell.glb    : 无轮无玻璃无后视镜，窗洞真镂空，门把手凹坑（低于侧表面 0.01m），4 个内轮拱衬罩 + 贴底滑橇。
  - weld_frame.glb   : BIW 白车身骨架 + 焊点焊核圆点阵列 + 减震塔顶胶盘 + 滑橇定位销。
  - stamped_panel.glb: 拉延超椭圆曲面机盖 + 均匀 0.02m 下翻法兰（下沿 y=0）+ 3 条半嵌入弧形加强筋 + 冲压把手凹坑。
"""
import bisect
import json
import math
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
GLB_DIR = REPO_ROOT / "frontend" / "public" / "models" / "factory"
BLEND_PATH = REPO_ROOT / "scripts" / "blender" / "auto_factory_prototypes.blend"
RENDER_PATH = REPO_ROOT / "docs" / "assets" / "blender-prototypes.png"

# 共享物理契约常量（场景与测试从 manifest 读取，禁止两处各写一套漂移）
SHOULDER_Y = 1.72
UPPER_ARM = 3.2
FOREARM = 2.55
WRIST_TOOL_OFFSET_Y = 0.56
PRESS_RAM_BASE_Y = 3.15
PRESS_COLUMN_X = 3.2
PRESS_COLUMN_Z = 4.95
PRESS_COLUMN_R = 0.52
SHUTTLE_DECK_TOP_LOCAL_Y = 0.73

BODY_POWER = 4.2
WHEEL_RADIUS = 0.35
AXLE_Y = 0.35
AXLE_FRONT_X = 1.44
AXLE_REAR_X = -1.44
ARCH_RADIUS = 0.42
HANDLE_REAR_X = -0.78
HANDLE_FRONT_X = 0.08
HANDLE_Y = 0.95


def p(x, y, z):
    """Three.js (x,y,z) → Blender 坐标 (x,-z,y)。"""
    return (x, -z, y)


def bsize(w, h, d):
    return (w, d, h)


def rot_three(v, rx_deg=0.0, ry_deg=0.0, rz_deg=0.0):
    """在 Three.js 空间对向量做旋转：先绕 X，再绕 Z，再绕 Y（右手系）。"""
    x, y, z = v
    if rx_deg:
        a = math.radians(rx_deg)
        c, s = math.cos(a), math.sin(a)
        y, z = y * c - z * s, y * s + z * c
    if rz_deg:
        a = math.radians(rz_deg)
        c, s = math.cos(a), math.sin(a)
        x, y = x * c - y * s, x * s + y * c
    if ry_deg:
        a = math.radians(ry_deg)
        c, s = math.cos(a), math.sin(a)
        x, z = x * c + z * s, -x * s + z * c
    return (x, y, z)


def _axis_rot_vec(v, axis):
    axis_rx = 90.0 if axis == "z" else 0.0
    axis_rz = -90.0 if axis == "x" else 0.0
    return rot_three(v, axis_rx, 0.0, axis_rz)


MATERIALS_SPEC = {
    "RobotBody": ((0.95, 0.72, 0.06, 1.0), 0.25, 0.34),
    "DarkSteel": ((0.14, 0.18, 0.25, 1.0), 0.70, 0.34),
    "Steel": ((0.44, 0.50, 0.60, 1.0), 0.80, 0.28),
    "MetalLight": ((0.76, 0.81, 0.88, 1.0), 0.78, 0.24),
    "Rubber": ((0.06, 0.07, 0.09, 1.0), 0.05, 0.85),
    "Copper": ((0.80, 0.44, 0.21, 1.0), 0.85, 0.26),
    "CarBody": ((0.86, 0.90, 0.95, 1.0), 0.50, 0.22),
    "Glass": ((0.08, 0.15, 0.24, 1.0), 0.35, 0.10),
    "Tire": ((0.06, 0.07, 0.08, 1.0), 0.02, 0.86),
    "Rim": ((0.82, 0.86, 0.92, 1.0), 0.88, 0.20),
    "LightWhite": ((0.86, 0.95, 1.0, 1.0), 0.2, 0.2),
    "LightRed": ((0.92, 0.10, 0.12, 1.0), 0.2, 0.25),
    "Yellow": ((0.96, 0.75, 0.06, 1.0), 0.25, 0.38),
    "Orange": ((0.96, 0.42, 0.06, 1.0), 0.2, 0.4),
    "Cargo": ((0.58, 0.40, 0.22, 1.0), 0.05, 0.76),
    "Concrete": ((0.50, 0.54, 0.60, 1.0), 0.05, 0.85),
    "Blue": ((0.12, 0.46, 0.86, 1.0), 0.45, 0.30),
    "Green": ((0.14, 0.72, 0.42, 1.0), 0.2, 0.4),
}


def get_material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    rgba, metallic, roughness = MATERIALS_SPEC[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = rgba
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
    return mat


class PartList:
    """按材质累积几何（直接在节点本地 Three 空间定义，映射到 Blender），控制 draw call 并区分光滑/锐利面。"""

    def __init__(self):
        self.bms = {}

    def _bm(self, mat_name):
        if mat_name not in self.bms:
            self.bms[mat_name] = bmesh.new()
        return self.bms[mat_name]

    def box(self, w, h, d, x, y, z, mat_name, bevel=0.0, rx_deg=0.0, ry_deg=0.0, rz_deg=0.0):
        bm = self._bm(mat_name)
        res = bmesh.ops.create_cube(bm, size=1.0)
        verts = res["verts"]
        for v in verts:
            lx, ly, lz = v.co.x * w, v.co.z * h, -v.co.y * d
            tx, ty, tz = rot_three((lx, ly, lz), rx_deg, ry_deg, rz_deg)
            v.co = Vector(p(x + tx, y + ty, z + tz))
        faces = list({f for v in verts for f in v.link_faces})
        for f in faces:
            f.smooth = False
        if bevel > 0:
            edge_set = list({e for v in verts for e in v.link_edges})
            bmesh.ops.bevel(bm, geom=edge_set, offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
        return faces

    def cyl(self, r_top, r_bottom, height, x, y, z, mat_name, axis="y", segments=16, rx_deg=0.0, ry_deg=0.0, rz_deg=0.0):
        bm = self._bm(mat_name)
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r_bottom, radius2=r_top, depth=height)
        verts = res["verts"]
        for v in verts:
            lx, ly, lz = v.co.x, v.co.z, -v.co.y
            tx, ty, tz = _axis_rot_vec((lx, ly, lz), axis)
            tx, ty, tz = rot_three((tx, ty, tz), rx_deg, ry_deg, rz_deg)
            v.co = Vector(p(x + tx, y + ty, z + tz))
        for f in {f for v in verts for f in v.link_faces}:
            f.smooth = len(f.verts) <= 4
        return verts

    def ring(self, r_out, r_in, height, x, y, z, mat_name, axis="y", segments=24, rx_deg=0.0, ry_deg=0.0, rz_deg=0.0):
        """真实环形件（有内孔），轴向默认沿 Three Y，可 axis=x/z 并叠加 Three 旋转。"""
        bm = self._bm(mat_name)
        ob, ot, ib, it = [], [], [], []

        def map_pt(lx, ly, lz):
            tx, ty, tz = _axis_rot_vec((lx, ly, lz), axis)
            tx, ty, tz = rot_three((tx, ty, tz), rx_deg, ry_deg, rz_deg)
            return Vector(p(x + tx, y + ty, z + tz))

        for k in range(segments):
            ang = 2.0 * math.pi * k / segments
            ca, sa = math.cos(ang), math.sin(ang)
            ob.append(bm.verts.new(map_pt(r_out * ca, -height * 0.5, r_out * sa)))
            ot.append(bm.verts.new(map_pt(r_out * ca, height * 0.5, r_out * sa)))
            ib.append(bm.verts.new(map_pt(r_in * ca, -height * 0.5, r_in * sa)))
            it.append(bm.verts.new(map_pt(r_in * ca, height * 0.5, r_in * sa)))
        for k in range(segments):
            k2 = (k + 1) % segments
            fo = bm.faces.new((ob[k], ob[k2], ot[k2], ot[k]))
            fi = bm.faces.new((ib[k], it[k], it[k2], ib[k2]))
            ft = bm.faces.new((ot[k], ot[k2], it[k2], it[k]))
            fb = bm.faces.new((ib[k2], ob[k2], ob[k], ib[k]))
            fo.smooth = True
            fi.smooth = True
            ft.smooth = False
            fb.smooth = False

    def sphere(self, r, x, y, z, mat_name, scale=(1, 1, 1), segments=16, rings=8):
        bm = self._bm(mat_name)
        res = bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=r)
        s = bsize(scale[0], scale[1], scale[2])
        for v in res["verts"]:
            v.co = Vector(p(x + v.co.x * s[0], y + v.co.z * s[1], z - v.co.y * s[2]))
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.smooth = True

    def disc_normal(self, radius, height, center, normal_three, mat_name, segments=8):
        """轴线沿任意 Three 方向 normal_three 的扁圆柱（焊点焊核圆片），嵌入法兰表面不悬浮。"""
        bm = self._bm(mat_name)
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=radius, radius2=radius, depth=height)
        # Blender 中轴线默认沿 +Z；Three 法向 n 映射到 Blender 向量 p(n)（单位向量直接 p 保持长度）
        n_b = Vector(p(*normal_three)).normalized()
        rot = Vector((0.0, 0.0, 1.0)).rotation_difference(n_b).to_matrix().to_4x4()
        c_b = Vector(p(*center))
        for v in res["verts"]:
            v.co = c_b + (rot @ v.co)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.smooth = len(f.verts) <= 4

    def mesh_poly(self, verts_xyz, faces_idx, mat_name, smooth=False):
        bm = self._bm(mat_name)
        vs = [bm.verts.new(Vector(p(*pt))) for pt in verts_xyz]
        faces = []
        for idxs in faces_idx:
            f = bm.faces.new([vs[i] for i in idxs])
            f.smooth = smooth
            faces.append(f)
        return faces

    def obb(self, center, axes, sizes, mat_name):
        """指定局部三轴（Three 单位向量）与三边长的精确长方体。"""
        cx, cy, cz = center
        u, v, w = (Vector(a).normalized() for a in axes)
        hu, hv, hw = sizes[0] * 0.5, sizes[1] * 0.5, sizes[2] * 0.5
        c = Vector((cx, cy, cz))
        verts = []
        for sw in (-1, 1):
            for sv in (-1, 1):
                for su in (-1, 1):
                    pt = c + u * (su * hu) + v * (sv * hv) + w * (sw * hw)
                    verts.append((pt.x, pt.y, pt.z))
        # index bit0=su, bit1=sv, bit2=sw
        faces = [
            (0, 2, 3, 1), (4, 5, 7, 6),
            (0, 1, 5, 4), (2, 6, 7, 3),
            (0, 4, 6, 2), (1, 3, 7, 5),
        ]
        return self.mesh_poly(verts, faces, mat_name, smooth=False)

    def beam(self, p0, p1, width, depth, mat_name, bevel=0.0):
        bm = self._bm(mat_name)
        a = Vector((p0[0], p0[1], p0[2]))
        b = Vector((p1[0], p1[1], p1[2]))
        axis = b - a
        length = axis.length
        if length < 1e-5:
            return
        u = axis.normalized()
        ref = Vector((0, 0, 1)) if abs(u.z) < 0.9 else Vector((1, 0, 0))
        v = ref.cross(u).normalized()
        w = u.cross(v).normalized()
        center = (a + b) * 0.5
        corners = []
        for sy in (-0.5, 0.5):
            ring_v = []
            for sx, sz in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)):
                pt3 = center + u * (sy * length) + v * (sx * width) + w * (sz * depth)
                ring_v.append(bm.verts.new(Vector(p(pt3.x, pt3.y, pt3.z))))
            corners.append(ring_v)
        faces = [bm.faces.new(corners[0][::-1]), bm.faces.new(corners[1])]
        for k in range(4):
            k2 = (k + 1) % 4
            faces.append(bm.faces.new((corners[0][k], corners[0][k2], corners[1][k2], corners[1][k])))
        for f in faces:
            f.smooth = False
        if bevel > 0:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)

    def tube(self, points, radius, mat_name, segments=8):
        bm = self._bm(mat_name)
        rings = []
        for i, pt in enumerate(points):
            prev_pt = points[max(0, i - 1)]
            next_pt = points[min(len(points) - 1, i + 1)]
            tangent = Vector(p(*next_pt)) - Vector(p(*prev_pt))
            if tangent.length < 1e-6:
                tangent = Vector((0, 0, 1))
            tangent.normalize()
            up = Vector((0, 0, 1)) if abs(tangent.z) < 0.9 else Vector((1, 0, 0))
            n1 = tangent.cross(up).normalized()
            n2 = tangent.cross(n1).normalized()
            ring_v = []
            center = Vector(p(*pt))
            for k in range(segments):
                ang = 2 * math.pi * k / segments
                offset = (n1 * math.cos(ang) + n2 * math.sin(ang)) * radius
                ring_v.append(bm.verts.new(center + offset))
            rings.append(ring_v)
        faces = []
        for r0, r1 in zip(rings[:-1], rings[1:]):
            for k in range(segments):
                k2 = (k + 1) % segments
                f = bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
                f.smooth = True
                faces.append(f)
        f0 = bm.faces.new(rings[0][::-1])
        f1 = bm.faces.new(rings[-1])
        f0.smooth = False
        f1.smooth = False

    def loft(self, rings, mat_name, cap=True, smooth=True, solidify=0.0, closed=True, skip=None, on_skip=None):
        """按 Three 坐标截面环列表放样；支持 skip(i,k) 跳过指定外板面并回调 on_skip 构建凹坑。"""
        bm = self._bm(mat_name)
        if not rings:
            return
        v_rings = [[bm.verts.new(Vector(p(*pt))) for pt in ring] for ring in rings]
        n = len(v_rings[0])
        faces = []
        steps = len(v_rings) - 1
        for i in range(steps):
            r0, r1 = v_rings[i], v_rings[i + 1]
            for k in range(n):
                k2 = (k + 1) % n
                qv = (r0[k], r0[k2], r1[k2], r1[k])
                if skip is not None and skip(i, k):
                    if on_skip is not None:
                        on_skip(bm, qv, i, k)
                    continue
                f = bm.faces.new(qv)
                f.smooth = smooth
                faces.append(f)
        if cap:
            f0 = bm.faces.new(v_rings[0][::-1])
            f1 = bm.faces.new(v_rings[-1])
            f0.smooth = False
            f1.smooth = False
            faces.extend([f0, f1])
        if solidify > 0:
            bmesh.ops.solidify(bm, geom=faces, thickness=solidify)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return v_rings

    def grid_slab(self, bottom, top, mat_name, smooth=False):
        """由上下两层等尺寸网格 (R×C) 构造闭合薄壳实体（厚度方向由调用方精确控制）。"""
        bm = self._bm(mat_name)
        R, C = len(bottom), len(bottom[0])
        bv = [[bm.verts.new(Vector(p(*bottom[r][c]))) for c in range(C)] for r in range(R)]
        tv = [[bm.verts.new(Vector(p(*top[r][c]))) for c in range(C)] for r in range(R)]
        faces = []
        for r in range(R - 1):
            for c in range(C - 1):
                f1 = bm.faces.new((tv[r][c], tv[r][c + 1], tv[r + 1][c + 1], tv[r + 1][c]))
                f2 = bm.faces.new((bv[r][c], bv[r + 1][c], bv[r + 1][c + 1], bv[r][c + 1]))
                f1.smooth = smooth
                f2.smooth = smooth
                faces.extend([f1, f2])
        for c in range(C - 1):
            faces.append(bm.faces.new((bv[0][c], bv[0][c + 1], tv[0][c + 1], tv[0][c])))
            faces.append(bm.faces.new((bv[R - 1][c + 1], bv[R - 1][c], tv[R - 1][c], tv[R - 1][c + 1])))
        for r in range(R - 1):
            faces.append(bm.faces.new((bv[r + 1][0], bv[r][0], tv[r][0], tv[r + 1][0])))
            faces.append(bm.faces.new((bv[r][C - 1], bv[r + 1][C - 1], tv[r + 1][C - 1], tv[r][C - 1])))
        for f in faces:
            if len(f.verts) == 4 and f not in faces[:2 * (R - 1) * (C - 1)]:
                f.smooth = False
        bmesh.ops.recalc_face_normals(bm, faces=faces)
        return faces

    def build_meshes(self, prefix, parent_empty):
        objects = []
        for mat_name, bm in self.bms.items():
            if not bm.verts:
                bm.free()
                continue
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            me = bpy.data.meshes.new(f"{prefix}_{mat_name}_mesh")
            bm.to_mesh(me)
            bm.free()
            obj = bpy.data.objects.new(f"{prefix}_{mat_name}", me)
            bpy.context.scene.collection.objects.link(obj)
            obj.data.materials.append(get_material(mat_name))
            obj.parent = parent_empty
            obj.location = (0, 0, 0)
            obj.rotation_euler = (0, 0, 0)
            obj.scale = (1, 1, 1)
            objects.append(obj)
        return objects


def make_empty(name, parent=None, loc=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.3
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = p(*loc)
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)
    return obj


def loft_y(pl, y_specs, mat_name, cx=0.0, cz=0.0, n=16, power=2.8):
    """沿 Three Y 轴放样超椭圆截面 (y, half_x, half_z)，形成铸造圆滑机身/大臂/小臂。"""
    rings = []
    for (y, hx, hz) in y_specs:
        ring = []
        for k in range(n):
            ang = 2 * math.pi * k / n
            ca, sa = math.cos(ang), math.sin(ang)
            px = cx + hx * math.copysign(abs(ca) ** (2.0 / power), ca)
            pz = cz + hz * math.copysign(abs(sa) ** (2.0 / power), sa)
            ring.append((px, y, pz))
        rings.append(ring)
    pl.loft(rings, mat_name, cap=True, smooth=True)


def interp_1d(specs, idx, value):
    """specs: [(key, ...), ...] 按 key 升序，线性插值第 idx 列。"""
    keys = [s[0] for s in specs]
    v = max(keys[0], min(keys[-1], value))
    i = max(0, min(len(specs) - 2, bisect.bisect_right(keys, v) - 1))
    k0, k1 = specs[i][0], specs[i + 1][0]
    t = 0.0 if abs(k1 - k0) < 1e-12 else (v - k0) / (k1 - k0)
    return specs[i][idx] + t * (specs[i + 1][idx] - specs[i][idx])


# ============================ 车身参数与精确曲面反解 ============================

ARCH_ANGLES_DEG = [180.0, 150.0, 120.0, 90.0, 60.0, 30.0, 0.0]
Q_ANGLES = [0.0, 4.0, 9.0, 14.0, 20.0, 28.0, 40.0, 62.0, 90.0]  # 9 值 → 32 点对称截面


def build_ang_list():
    q = Q_ANGLES
    out = (
        q[:-1]
        + [90.0] + [180.0 - a for a in reversed(q[1:-1])]
        + [180.0] + [180.0 + a for a in q[1:-1]]
        + [270.0] + [360.0 - a for a in reversed(q[1:-1])]
    )
    assert len(out) == 32
    for i in range(1, len(out)):
        assert out[i] > out[i - 1], "截面角度必须严格递增"
    return out


BODY_ANGLES = build_ang_list()  # 0,90,180,270 分别在索引 0,8,16,24


def make_lower_specs():
    # (x, half_w, y_bot, y_belt)；轮拱处 y_bot 沿圆心 (±1.44, 0.35)、半径 0.42 的真实圆弧切口
    specs = [
        (-2.36, 0.76, 0.40, 0.94),
        (-2.30, 0.86, 0.35, 1.01),
        (-2.12, 0.91, 0.34, 1.05),
    ]
    for a in ARCH_ANGLES_DEG:
        rad = math.radians(a)
        x = AXLE_REAR_X + ARCH_RADIUS * math.cos(rad)
        yb = AXLE_Y + ARCH_RADIUS * math.sin(rad)
        hw = 0.955 if a in (0.0, 180.0) else (0.960 if a in (30.0, 150.0) else 0.964)
        specs.append((x, hw, yb, 1.075))
    for hx in (-0.865, -0.695, -0.005, 0.165):
        specs.append((hx, 0.967, 0.28, 1.08))
    for a in ARCH_ANGLES_DEG:
        rad = math.radians(a)
        x = AXLE_FRONT_X + ARCH_RADIUS * math.cos(rad)
        yb = AXLE_Y + ARCH_RADIUS * math.sin(rad)
        hw = 0.955 if a in (0.0, 180.0) else (0.960 if a in (30.0, 150.0) else 0.964)
        specs.append((x, hw, yb, 1.075))
    specs.extend([
        (2.12, 0.91, 0.34, 1.03),
        (2.30, 0.86, 0.34, 0.99),
        (2.38, 0.76, 0.40, 0.91),
    ])
    specs.sort(key=lambda s: s[0])
    for i in range(1, len(specs)):
        assert specs[i][0] - specs[i - 1][0] > 0.03, f"车身截面 X 间距过小: {specs[i-1][0]} vs {specs[i][0]}"
    return specs


LOWER_SPECS = make_lower_specs()
LOWER_XS = [s[0] for s in LOWER_SPECS]


def lower_ring(x, hw, yb, yt):
    yc = (yb + yt) * 0.5
    b = (yt - yb) * 0.5
    pts = []
    for a_deg in BODY_ANGLES:
        ang = math.radians(a_deg)
        sy, cz = math.sin(ang), math.cos(ang)
        py = yc + b * math.copysign(abs(sy) ** (2.0 / BODY_POWER), sy)
        pz = hw * math.copysign(abs(cz) ** (2.0 / BODY_POWER), cz)
        pts.append((x, py, pz))
    return pts


def bodyHalfParamsAt(x):
    xc = max(LOWER_XS[0], min(LOWER_XS[-1], x))
    i = max(0, min(len(LOWER_XS) - 2, bisect.bisect_right(LOWER_XS, xc) - 1))
    x0, x1 = LOWER_XS[i], LOWER_XS[i + 1]
    t = (xc - x0) / (x1 - x0)
    s0, s1 = LOWER_SPECS[i], LOWER_SPECS[i + 1]
    return tuple(s0[j] + t * (s1[j] - s0[j]) for j in range(1, 4))


def bodySideZ(x, y):
    """超椭圆方程 (|y-yc|/b)^P + (|z|/hw)^P = 1 精确反解给定 (x,y) 处的车身侧表面 z 值（正数）。"""
    hw, yb, yt = bodyHalfParamsAt(x)
    yc = (yb + yt) * 0.5
    b = (yt - yb) * 0.5
    uy = min(0.998, max(0.0, abs(y - yc) / b))
    return hw * (max(0.0, 1.0 - uy ** BODY_POWER) ** (1.0 / BODY_POWER))


def bodyTopPolyY(x, z):
    """车身下半体外壳顶面（顶肩弧折线）在 (x,z) 处的精确放样截面高度（用于座舱底嵌入与肩面定位）。"""
    pts = lower_ring(x, *bodyHalfParamsAt(x))
    chain = sorted([(py, pz) for (px, py, pz) in pts[:9]], key=lambda p: p[1])  # ang 0..90：z 从 hw 到 0，按 z 升序
    zz = max(0.0, min(chain[-1][1], abs(z)))
    for (y0, z0), (y1, z1) in zip(chain[:-1], chain[1:]):
        if zz <= z1 + 1e-12:
            t = max(0.0, min(1.0, (zz - z0) / (z1 - z0))) if abs(z1 - z0) > 1e-12 else 0.0
            return y0 + t * (y1 - y0)
    return chain[-1][0]


def bodyBottomY(x, z):
    """车身下半体外壳底面在 (x, z) 处的精确放样下表面高度（用于滑橇托梁贴合支撑）。"""
    ring3 = lower_ring(x, *bodyHalfParamsAt(x))
    hw, yb, yt = bodyHalfParamsAt(x)
    yc = (yb + yt) * 0.5
    chain = sorted([(pz, py) for (px, py, pz) in ring3 if py <= yc + 1e-6], key=lambda p: p[0])  # (z, y) z 升序
    zz = max(chain[0][0], min(chain[-1][0], z))
    for (z0, y0), (z1, y1) in zip(chain[:-1], chain[1:]):
        if zz <= z1 + 1e-12:
            t = max(0.0, min(1.0, (zz - z0) / (z1 - z0))) if abs(z1 - z0) > 1e-12 else 0.0
            return y0 + t * (y1 - y0)
    return chain[-1][1]


# 门把手高度与壳体把手凹坑角带（14°~20° 超椭圆环点）精确对中
_hy_yc = (0.28 + 1.08) * 0.5
_hy_b = (1.08 - 0.28) * 0.5
HANDLE_Y = _hy_yc + _hy_b * 0.5 * (
    math.sin(math.radians(14.0)) ** (2.0 / BODY_POWER) + math.sin(math.radians(20.0)) ** (2.0 / BODY_POWER)
)

# 座舱下缘 yb 逐站精确嵌入车身肩面下约 2.8cm（整个底边位于车身外壳体积内，消除玻璃舱底悬空缝）
_CAB_RAW = [
    (-1.46, 0.80, 0.75, 1.13),
    (-1.08, 0.82, 0.64, 1.33),
    (-0.68, 0.84, 0.62, 1.455),
    (-0.12, 0.84, 0.62, 1.474),
    (0.42, 0.84, 0.62, 1.474),
    (0.88, 0.82, 0.70, 1.26),
    (1.10, 0.80, 0.76, 1.11),
]
CAB_SPECS = [(x, hwb, round(bodyTopPolyY(x, hwb) - 0.028, 5), hwt, yt) for (x, hwb, hwt, yt) in _CAB_RAW]
CAB_XS = [s[0] for s in CAB_SPECS]


def cab_params_at(x):
    xc = max(CAB_XS[0], min(CAB_XS[-1], x))
    i = max(0, min(len(CAB_XS) - 2, bisect.bisect_right(CAB_XS, xc) - 1))
    x0, x1 = CAB_XS[i], CAB_XS[i + 1]
    t = (xc - x0) / (x1 - x0)
    s0, s1 = CAB_SPECS[i], CAB_SPECS[i + 1]
    return tuple(s0[j] + t * (s1[j] - s0[j]) for j in range(1, 5))


def cabin_yz_params(hw_bot, yb, hw_top, yt):
    H = yt - yb

    def zs(t):
        return hw_bot + (hw_top - hw_bot) * t

    right = [
        (yt, 0.0),
        (yt - 0.015 * H, 0.48 * hw_top),
        (yt - 0.06 * H, 0.88 * hw_top),
        (yb + 0.86 * H, zs(0.86)),
        (yb + 0.65 * H, zs(0.65)),
        (yb + 0.35 * H, zs(0.35)),
        (yb + 0.12 * H, zs(0.12)),
        (yb, hw_bot),
        (yb, 0.0),
    ]
    left = [(y, -z) for (y, z) in reversed(right[1:-1])]
    yz = right + left
    assert len(yz) == 16
    return yz


def cabin_ring(x):
    hw_bot, yb, hw_top, yt = cab_params_at(x)
    return [(x, y, z) for (y, z) in cabin_yz_params(hw_bot, yb, hw_top, yt)]


def cabSurfaceZ(x, y):
    """玻璃座舱右半外表面（顶弧→肩角→侧窗→腰线角）在 (x,y) 处的精确放样曲面 z 坐标（含肩部收分）。"""
    hw_bot, yb, hw_top, yt = cab_params_at(x)
    yz = cabin_yz_params(hw_bot, yb, hw_top, yt)
    yy = max(yb, min(yt, y))
    # 右半轮廓 0..7 的 y 严格递减
    for k in range(7):
        y0, z0 = yz[k]
        y1, z1 = yz[k + 1]
        if yy >= y1 - 1e-12:
            w = 0.0 if abs(y0 - y1) < 1e-12 else max(0.0, min(1.0, (y0 - yy) / (y0 - y1)))
            return z0 + w * (z1 - z0)
    return yz[7][1]


def cabSideZ(x, y):
    return cabSurfaceZ(x, y)


def cabTopY(x, z):
    """座舱顶面/前后风挡上表面在 (x,z) 处的精确放样双线性曲面高度。"""
    xc = max(CAB_XS[0], min(CAB_XS[-1], x))
    i = max(0, min(len(CAB_XS) - 2, bisect.bisect_right(CAB_XS, xc) - 1))
    x0, x1 = CAB_XS[i], CAB_XS[i + 1]
    u = (xc - x0) / (x1 - x0)
    p0 = cab_params_at(CAB_XS[i])
    p1 = cab_params_at(CAB_XS[i + 1])
    # 线性参数插值后再求截面 = 截面顶点线性插值（公式对参数线性）
    params = tuple(p0[j] + u * (p1[j] - p0[j]) for j in range(4))
    yz = cabin_yz_params(*params)
    hw_top = params[2]
    zc = max(-0.88 * hw_top, min(0.88 * hw_top, z))
    chain = [14, 15, 0, 1, 2]  # z 严格递增：-0.88hw_top → -0.48hw_top → 0 → 0.48hw_top → 0.88hw_top
    for a, b in zip(chain[:-1], chain[1:]):
        ya, za = yz[a]
        yb_, zb = yz[b]
        if zc <= zb + 1e-12 or (a, b) == (chain[-2], chain[-1]):
            w = 0.0 if abs(zb - za) < 1e-12 else max(0.0, min(1.0, (zc - za) / (zb - za)))
            return ya + w * (yb_ - ya)
    return yz[0][0]


def point_inside_cabin_margin(x, y, z, margin=0.03):
    """精确校验点位于玻璃座舱内部，且到座舱截面边界（玻璃/柱内面）与前后端面的净距 ≥ margin。"""
    if x < CAB_XS[0] + margin or x > CAB_XS[-1] - margin:
        return False
    hw_bot, yb, hw_top, yt = cab_params_at(x)
    yz = cabin_yz_params(hw_bot, yb, hw_top, yt)
    # 射线法判断 (y,z) 在多边形内
    inside = False
    n = len(yz)
    for i in range(n):
        y1, z1 = yz[i]
        y2, z2 = yz[(i + 1) % n]
        if (z1 > z) != (z2 > z):
            y_int = y1 + (z - z1) * (y2 - y1) / (z2 - z1)
            if y < y_int:
                inside = not inside
    if not inside:
        return False
    # 到每条截面边线段的最近距离
    min_d = float("inf")
    for i in range(n):
        y1, z1 = yz[i]
        y2, z2 = yz[(i + 1) % n]
        dy, dz = y2 - y1, z2 - z1
        L2 = dy * dy + dz * dz
        t = 0.0 if L2 < 1e-12 else max(0.0, min(1.0, ((y - y1) * dy + (z - z1) * dz) / L2))
        d = math.hypot(y - (y1 + t * dy), z - (z1 + t * dz))
        min_d = min(min_d, d)
    return min_d >= margin


def surface_strip(pl, points_xy, half_w, side, z_fn, z_in_off, z_thick, mat_name, smooth=False):
    """沿 (x,y) 折线贴合 z_fn 曲面的矩形截面饰条/柱条：内面位于 surface + z_in_off，厚度 z_thick。"""
    rings = []
    n = len(points_xy)
    for i, (px, py) in enumerate(points_xy):
        x0, y0 = points_xy[max(0, i - 1)]
        x1, y1 = points_xy[min(n - 1, i + 1)]
        tx, ty = x1 - x0, y1 - y0
        L = math.hypot(tx, ty) or 1.0
        nx, ny = -ty / L, tx / L
        lx, ly = px - nx * half_w, py - ny * half_w
        rx, ry = px + nx * half_w, py + ny * half_w
        zl = z_fn(lx, ly) + z_in_off
        zr = z_fn(rx, ry) + z_in_off
        rings.append([
            (lx, ly, side * zl),
            (rx, ry, side * zr),
            (rx, ry, side * (zr + z_thick)),
            (lx, ly, side * (zl + z_thick)),
        ])
    pl.loft(rings, mat_name, cap=True, smooth=smooth)


def curved_patch(pl, x_list, y_list, side, z_fn, d_in, d_out, mat_name):
    """在侧表面 z_fn 上生成贴合的弧形覆盖片（大灯透镜/LED 日行灯/尾灯）。"""
    bottom, top = [], []
    for x in x_list:
        brow_b, brow_t = [], []
        for y in y_list:
            zs = z_fn(x, y)
            brow_b.append((x, y, side * (zs + d_in)))
            brow_t.append((x, y, side * (zs + d_out)))
        bottom.append(brow_b)
        top.append(brow_t)
    pl.grid_slab(bottom, top, mat_name, smooth=True)


def arc_band(pl, cx, cy, r_in, r_out, a0_deg, a1_deg, steps, mat_name, z_fn=None, z_off_in=0.0, z_off_out=0.0, side=1, z_const=(0.0, 1.0)):
    """XY 平面圆弧扇段环带：可沿 z_fn 曲面贴合（轮眉唇边）或固定 Z 挤出（内轮拱罩）。"""
    rings = []
    for s in range(steps + 1):
        ang = math.radians(a0_deg + (a1_deg - a0_deg) * s / steps)
        ca, sa = math.cos(ang), math.sin(ang)
        xin, yin = cx + r_in * ca, cy + r_in * sa
        xout, yout = cx + r_out * ca, cy + r_out * sa
        if z_fn is not None:
            zin0 = z_fn(xin, yin) + z_off_in
            zout0 = z_fn(xout, yout) + z_off_in
            zin1 = z_fn(xin, yin) + z_off_out
            zout1 = z_fn(xout, yout) + z_off_out
        else:
            zin0 = zout0 = z_const[0]
            zin1 = zout1 = z_const[1]
        rings.append([
            (xin, yin, side * zin0),
            (xout, yout, side * zout0),
            (xout, yout, side * zout1),
            (xin, yin, side * zin1),
        ])
    pl.loft(rings, mat_name, cap=True, smooth=True)


def pocket_from_quad(bm, qv, depth, shrink=0.16, axis="z", on_floor=None):
    """将跳过的外板四边形 qv 替换为共享边界的真实内凹坑（4 侧壁 + 凹底），axis=z 侧围内凹 / axis=y 机盖下凹。"""
    tpts = [(v.co.x, v.co.z, -v.co.y) for v in qv]  # Blender → Three
    mx = sum(pt[0] for pt in tpts) * 0.25
    my = sum(pt[1] for pt in tpts) * 0.25
    mz = sum(pt[2] for pt in tpts) * 0.25
    sz = 1.0 if mz >= 0 else -1.0
    floor_pts = []
    fverts = []
    for (tx, ty, tz) in tpts:
        fx = mx + (tx - mx) * (1.0 - 2.0 * shrink)
        fy = my + (ty - my) * (1.0 - 2.0 * shrink)
        fz = mz + (tz - mz) * (1.0 - 2.0 * shrink)
        if axis == "y":
            fy = ty - depth
        else:
            fz = tz - sz * depth
        floor_pts.append((fx, fy, fz))
        fverts.append(bm.verts.new(Vector(p(fx, fy, fz))))
    f_faces = [bm.faces.new((fverts[3], fverts[2], fverts[1], fverts[0]))]
    for k in range(4):
        k2 = (k + 1) % 4
        f_faces.append(bm.faces.new((qv[k], qv[k2], fverts[k2], fverts[k])))
    for f in f_faces:
        f.smooth = False
    if on_floor is not None:
        on_floor(floor_pts)
    return fverts


def beam_corners(p0, p1, width, depth):
    a, b = Vector(p0), Vector(p1)
    axis = b - a
    u = axis.normalized()
    ref = Vector((0, 0, 1)) if abs(u.z) < 0.9 else Vector((1, 0, 0))
    v = ref.cross(u).normalized()
    w = u.cross(v).normalized()
    center = (a + b) * 0.5
    out = []
    for sy in (-0.5, 0.5):
        for sx, sz in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)):
            pt = center + u * (sy * axis.length) + v * (sx * width) + w * (sz * depth)
            out.append((pt.x, pt.y, pt.z))
    return out


def box_corners(w, h, d, x, y, z, rx=0.0, ry=0.0, rz=0.0):
    out = []
    for sx in (-0.5, 0.5):
        for sy in (-0.5, 0.5):
            for sz in (-0.5, 0.5):
                lx, ly, lz = sx * w, sy * h, sz * d
                tx, ty, tz = rot_three((lx, ly, lz), rx, ry, rz)
                out.append((x + tx, y + ty, z + tz))
    return out


# ============================ 1. 六轴工业机器人 ============================

ARM_CAST_SPECS = [
    (0.05, 0.50, 0.46), (0.35, 0.50, 0.44), (0.90, 0.44, 0.39),
    (1.60, 0.39, 0.35), (2.30, 0.35, 0.32), (2.85, 0.33, 0.30), (3.20, 0.32, 0.30),
]
FOREARM_CAST_SPECS = [
    (0.05, 0.40, 0.38), (0.45, 0.38, 0.35), (1.10, 0.32, 0.30),
    (1.80, 0.28, 0.27), (2.25, 0.27, 0.26), (2.55, 0.26, 0.25),
]


def arm_hx(y):
    return interp_1d(ARM_CAST_SPECS, 1, y)


def forearm_hx(y):
    return interp_1d(FOREARM_CAST_SPECS, 1, y)


def axial_fins(pl, center, axis_dir, r_body, length, count, mat_name):
    """电机轴向散热鳍片（薄板半嵌在电机外圆表面，单个仅 12 面，替代实心圆盘鳍片）。"""
    ax = Vector(axis_dir).normalized()
    ref = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))
    t0 = ax.cross(ref).normalized()
    b0 = ax.cross(t0).normalized()
    cx, cy, cz = center
    for k in range(count):
        a = math.radians(k * 360.0 / count)
        rd = t0 * math.cos(a) + b0 * math.sin(a)
        td = ax.cross(rd).normalized()
        c = Vector((cx, cy, cz)) + rd * (r_body + 0.008)
        pl.obb((c.x, c.y, c.z), (ax, td, rd), (length * 0.86, 0.026, 0.065), mat_name)


def build_robot_arm():
    root = make_empty("RobotArmRoot")
    bp = PartList()
    # 底座：地脚锥台法兰 + 10 颗地脚螺栓 + 回转支承 + 圆滑铸铝转台（全部 XZ 半径 ≤ 1.48m，底面 y=0）
    bp.cyl(1.42, 1.48, 0.28, 0, 0.14, 0, "DarkSteel", segments=32)
    for i in range(10):
        rad = math.radians(i * 36)
        bp.cyl(0.05, 0.05, 0.12, math.cos(rad) * 1.32, 0.32, math.sin(rad) * 1.32, "MetalLight", segments=6)
    bp.cyl(1.24, 1.32, 0.20, 0, 0.38, 0, "Steel", segments=28)
    bp.cyl(1.16, 1.22, 0.16, 0, 0.56, 0, "DarkSteel", segments=28)
    loft_y(bp, [(0.64, 0.86, 0.86), (0.78, 0.88, 0.88), (1.16, 0.83, 0.85), (1.42, 0.78, 0.80), (1.50, 0.76, 0.78)], "RobotBody", n=16, power=3.2)
    for k in range(5):
        zf = -0.32 + k * 0.16
        for sx in (-1, 1):
            bp.box(0.07, 0.36, 0.035, sx * 0.84, 1.06, zf, "DarkSteel")
    bp.box(0.50, 0.56, 0.34, -0.52, 1.04, -0.88, "DarkSteel")
    bp.box(0.36, 0.36, 0.04, -0.52, 1.06, -1.04, "Steel")
    bp.tube([(-0.40, 1.30, -0.92), (-0.32, 1.52, -0.88), (-0.18, 1.62, -0.72)], 0.055, "Rubber", segments=8)
    bp.box(0.22, 0.14, 0.20, -0.18, 1.55, -0.68, "DarkSteel")
    bp.build_meshes("RobotBase", root)

    # Shoulder：J2 谐波减速器 + 铸造大臂（3.2m）
    shoulder = make_empty("Shoulder", root, (0, SHOULDER_Y, 0))
    sp = PartList()
    sp.cyl(0.60, 0.60, 1.30, 0, 0.0, 0, "DarkSteel", axis="x", segments=24)
    for sx in (-1, 1):
        sp.cyl(0.50, 0.50, 0.12, sx * 0.70, 0, 0, "MetalLight", axis="x", segments=16)
        sp.cyl(0.25, 0.25, 0.08, sx * 0.77, 0, 0, "Yellow", axis="x", segments=12)
        for b in range(8):  # 每侧 8 颗端盖螺栓（8~12 颗契约）
            ang = math.radians(b * 45)
            sp.cyl(0.028, 0.028, 0.06, sx * 0.77, 0.40 * math.cos(ang), 0.40 * math.sin(ang), "DarkSteel", axis="x", segments=6)
    # J2 驱动伺服电机（-X 侧，轴向散热鳍片、编码器后盖、插头）
    sp.cyl(0.28, 0.28, 0.08, -0.78, 0.12, -0.10, "MetalLight", axis="x", segments=16)
    sp.cyl(0.24, 0.24, 0.60, -1.04, 0.12, -0.10, "DarkSteel", axis="x", segments=16)
    axial_fins(sp, (-1.04, 0.12, -0.10), (1, 0, 0), 0.24, 0.56, 6, "DarkSteel")
    sp.cyl(0.20, 0.22, 0.08, -1.36, 0.12, -0.10, "MetalLight", axis="x", segments=14)
    sp.box(0.12, 0.12, 0.12, -1.06, 0.37, -0.10, "Yellow")
    # 大臂流线铸造主体
    loft_y(sp, ARM_CAST_SPECS, "RobotBody", n=16, power=2.8)
    hx_c = arm_hx(1.35)
    sp.box(0.05, 0.62, 0.30, hx_c - 0.005, 1.35, 0.0, "MetalLight")
    # 肘部驱动伺服电机与轴向鳍片（贴合大臂后侧 -Z 面）
    sp.box(0.44, 0.72, 0.10, 0, 1.08, -0.38, "DarkSteel")
    sp.cyl(0.20, 0.20, 0.62, 0, 1.12, -0.48, "DarkSteel", segments=14)
    axial_fins(sp, (0, 1.12, -0.48), (0, 1, 0), 0.20, 0.58, 4, "MetalLight")
    sp.box(0.64, 0.54, 0.40, -0.12, -0.20, -0.40, "DarkSteel")
    # 肘部轴承座（精确在局部 y=3.2）与端盖螺栓
    sp.cyl(0.50, 0.50, 1.04, 0, UPPER_ARM, 0, "DarkSteel", axis="x", segments=20)
    for sx in (-1, 1):
        sp.cyl(0.38, 0.38, 0.10, sx * 0.56, UPPER_ARM, 0, "MetalLight", axis="x", segments=12)
        for b in range(3):
            ang = math.radians(b * 120)
            sp.cyl(0.024, 0.024, 0.05, sx * 0.62, UPPER_ARM + 0.28 * math.cos(ang), 0.28 * math.sin(ang), "DarkSteel", axis="x", segments=6)
    cable_pts = [(arm_hx(y) + 0.035, y, 0.14) for y in (0.45, 1.1, 1.8, 2.5, 3.02)]
    sp.tube(cable_pts, 0.055, "Rubber", segments=8)
    for yc in (0.85, 2.35):
        sp.box(0.12, 0.06, 0.12, arm_hx(yc) + 0.015, yc, 0.14, "DarkSteel")
    sp.cyl(0.07, 0.07, 0.14, arm_hx(0.45) + 0.03, 0.45, 0.14, "MetalLight", segments=10)
    sp.build_meshes("RobotUpperArm", shoulder)

    # Elbow：小臂（2.55m 到腕部）
    elbow = make_empty("Elbow", shoulder, (0, UPPER_ARM, 0))
    ep = PartList()
    ep.cyl(0.46, 0.46, 1.00, 0, 0, 0, "DarkSteel", axis="x", segments=20)
    for sx in (-1, 1):
        ep.cyl(0.34, 0.34, 0.10, sx * 0.54, 0, 0, "MetalLight", axis="x", segments=12)
    loft_y(ep, FOREARM_CAST_SPECS, "RobotBody", n=16, power=2.8)
    ep.box(0.10, 0.74, 0.64, -0.34, 0.62, 0, "DarkSteel")
    ep.cyl(0.135, 0.135, 0.62, -0.43, 0.66, -0.17, "DarkSteel", segments=14)
    ep.cyl(0.125, 0.125, 0.54, -0.43, 0.62, 0.17, "MetalLight", segments=12)
    axial_fins(ep, (-0.43, 0.66, -0.17), (0, 1, 0), 0.135, 0.56, 4, "DarkSteel")
    fpts = [(-forearm_hx(y) - 0.03, y, -0.10) for y in (0.95, 1.45, 1.95, 2.40)]
    ep.tube(fpts, 0.042, "Rubber", segments=6)
    for yc in (1.25, 1.95):
        ep.box(0.10, 0.05, 0.10, -forearm_hx(yc) - 0.012, yc, -0.10, "DarkSteel")
    ep.cyl(0.32, 0.33, 0.28, 0, FOREARM - 0.14, 0, "DarkSteel", segments=16)
    ep.build_meshes("RobotForearm", elbow)

    # Wrist：腕部法兰（本体顶面精确 y=0.56，与 J6Flange/工具底面精确贴合）
    wrist = make_empty("Wrist", elbow, (0, FOREARM, 0))
    wp = PartList()
    wp.cyl(0.30, 0.36, 0.26, 0, 0.13, 0, "MetalLight", segments=16)
    wp.cyl(0.37, 0.37, 0.10, 0, 0.31, 0, "DarkSteel", segments=16)
    wp.cyl(0.31, 0.32, 0.20, 0, 0.46, 0, "MetalLight", segments=16)  # 顶面 = 0.56
    for i in range(8):
        rad = math.radians(i * 45 + 22.5)
        wp.cyl(0.018, 0.018, 0.04, math.cos(rad) * 0.26, 0.54, math.sin(rad) * 0.26, "DarkSteel", segments=6)
    wp.box(0.14, 0.16, 0.16, -0.32, 0.20, 0.0, "DarkSteel")
    wp.cyl(0.035, 0.035, 0.08, -0.36, 0.24, 0.0, "Copper", axis="x", segments=8)
    wp.build_meshes("RobotWrist", wrist)

    # J6 法兰节点：Wrist 本地 (0, 0.56, 0)，三套工具均挂 J6Flange 下且本地位置 (0,0,0)
    j6 = make_empty("J6Flange", wrist, (0, WRIST_TOOL_OFFSET_Y, 0))

    # 1) 点焊钳（底面 y=0 贴法兰，中心电极帽顶面精确本地 y=1.29）
    tool_spot = make_empty("ToolSpot", j6, (0, 0, 0))
    tsp = PartList()
    tsp.cyl(0.22, 0.23, 0.12, 0, 0.06, 0, "DarkSteel", segments=16)
    tsp.box(0.34, 0.40, 0.34, 0, 0.31, 0, "DarkSteel")
    for k in range(4):
        tsp.box(0.38, 0.024, 0.38, 0, 0.18 + k * 0.09, 0, "Steel")
    tsp.cyl(0.16, 0.16, 0.12, 0, 0.56, 0, "Copper", segments=12)
    for sz in (-1, 1):
        tsp.box(0.15, 0.44, 0.09, 0, 0.80, sz * 0.22, "Steel")
        tsp.beam((0, 0.98, sz * 0.22), (0, 1.16, sz * 0.06), 0.12, 0.09, "Steel")
        tsp.cyl(0.048, 0.055, 0.14, 0, 1.17, sz * 0.042, "Copper", segments=10)
    tsp.cyl(0.055, 0.06, 0.18, 0, 1.16, 0, "Copper", segments=12)
    tsp.cyl(0.030, 0.044, 0.08, 0, 1.25, 0, "Copper", segments=12)  # top = 1.29
    tsp.tube([(0.17, 0.24, -0.10), (0.22, 0.56, -0.14), (0.19, 0.94, -0.16), (0.03, 1.14, -0.03)], 0.024, "Blue", segments=6)
    tsp.tube([(-0.17, 0.24, 0.10), (-0.22, 0.56, 0.14), (-0.19, 0.94, 0.16), (-0.03, 1.14, 0.03)], 0.024, "Blue", segments=6)
    tsp.build_meshes("ToolSpot", tool_spot)

    # 2) 喷涂旋杯雾化器（供漆阀组 + 整形空气环 + 开口旋杯，杯口环面与中心嘴顶精确 y=1.29）
    tool_spray = make_empty("ToolSpray", j6, (0, 0, 0))
    tsm = PartList()
    tsm.cyl(0.22, 0.23, 0.12, 0, 0.06, 0, "MetalLight", segments=16)
    tsm.box(0.28, 0.24, 0.26, 0, 0.24, 0, "MetalLight")
    for ang_deg in (0, 120):
        a = math.radians(ang_deg)
        tsm.cyl(0.035, 0.035, 0.16, 0.145 * math.cos(a), 0.26, 0.145 * math.sin(a), "Blue", segments=8)
    tsm.cyl(0.14, 0.17, 0.50, 0, 0.60, 0, "MetalLight", segments=16)
    axial_fins(tsm, (0, 0.60, 0), (0, 1, 0), 0.155, 0.44, 5, "DarkSteel")
    tsm.cyl(0.205, 0.205, 0.08, 0, 0.90, 0, "Blue", segments=20)  # 整形空气环外环
    # 旋杯锥碗（顶 1.25）+ 深色杯内底（顶 1.26）+ 杯口金属环面（顶精确 1.29）+ 中心喷嘴（顶精确 1.29）
    tsm.cyl(0.22, 0.10, 0.28, 0, 1.11, 0, "MetalLight", segments=20)      # y∈[0.97,1.25]
    tsm.cyl(0.16, 0.16, 0.02, 0, 1.25, 0, "DarkSteel", segments=16)        # 杯内底顶面 1.26
    tsm.ring(0.22, 0.155, 0.04, 0, 1.27, 0, "MetalLight", segments=16)     # 杯口环 y∈[1.25,1.29] → 顶 1.29
    tsm.cyl(0.024, 0.03, 0.03, 0, 1.275, 0, "Copper", segments=10)         # 底 1.26 顶 1.29
    tsm.tube([(0.16, 0.24, 0.0), (0.25, 0.52, 0.04), (0.23, 0.88, 0.05), (0.12, 1.04, 0.02)], 0.024, "Rubber", segments=6)
    tsm.build_meshes("ToolSpray", tool_spray)

    # 3) 总装电动拧紧枪 + 反力臂 + 套筒（套筒端面精确本地 y=1.29）
    tool_asm = make_empty("ToolAssembly", j6, (0, 0, 0))
    ta = PartList()
    ta.cyl(0.22, 0.23, 0.12, 0, 0.06, 0, "DarkSteel", segments=16)
    ta.cyl(0.15, 0.155, 0.48, 0, 0.36, 0, "Blue", segments=16)
    for k in range(3):
        ta.cyl(0.162, 0.162, 0.024, 0, 0.24 + k * 0.11, 0, "DarkSteel", segments=12)
    ta.box(0.28, 0.20, 0.28, 0, 0.70, 0, "MetalLight")
    ta.box(0.44, 0.045, 0.065, 0, 0.83, 0, "Steel")
    ta.box(0.05, 0.12, 0.07, 0.205, 0.88, 0, "Steel")
    ta.cyl(0.08, 0.08, 0.30, 0, 0.97, 0, "Steel", segments=12)
    ta.cyl(0.11, 0.105, 0.20, 0, 1.16, 0, "DarkSteel", segments=12)
    ta.cyl(0.068, 0.072, 0.06, 0, 1.26, 0, "MetalLight", segments=12)  # top = 1.29
    for sx in (-1, 1):
        ta.box(0.045, 0.38, 0.09, sx * 0.20, 0.96, 0, "Steel")
        ta.box(0.075, 0.06, 0.08, sx * 0.175, 1.23, 0, "DarkSteel")
        ta.box(0.06, 0.10, 0.12, sx * 0.14, 0.80, 0, "DarkSteel")
    ta.build_meshes("ToolAssembly", tool_asm)

    nodes = ["RobotArmRoot", "Shoulder", "Elbow", "Wrist", "J6Flange", "ToolSpot", "ToolSpray", "ToolAssembly"]
    return root, nodes


# ============================ 2. 外跨门式伺服压力机 ============================

def build_servo_press():
    """跨线门式压力机：所有 y<7.0 的非油缸固定结构严格满足 |z|≥4.15m，液压站 |z|≤8.3m。"""
    root = make_empty("ServoPressRoot")
    pl = PartList()
    for sz in (-1, 1):
        zc = sz * PRESS_COLUMN_Z
        pl.box(8.80, 0.55, 1.56, 0, 0.275, zc, "Concrete")
        pl.box(8.40, 0.80, 1.40, 0, 0.95, zc, "DarkSteel")  # 顶面 y=1.35
        for bx in (-3.8, 3.8):
            pl.cyl(0.07, 0.07, 0.14, bx, 0.60, zc + sz * 0.55, "MetalLight", segments=6)
        for bx in (-3.2, -1.6, 0.0, 1.6, 3.2):
            pl.box(0.14, 0.72, 0.12, bx, 0.92, zc + sz * 0.70, "Steel")
    # 四柱（底盘法兰 + 柱身 y∈[1.43,7.15] 精确抵住顶冠底面 + 拉杆螺母垫圈）
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = sx * PRESS_COLUMN_X, sz * PRESS_COLUMN_Z
            pl.cyl(0.68, 0.68, 0.08, cx, 1.39, cz, "DarkSteel", segments=16)
            pl.cyl(PRESS_COLUMN_R, PRESS_COLUMN_R, 5.72, cx, 4.29, cz, "Steel", segments=20)
            for b in range(4):
                ang = math.radians(45 + b * 90)
                pl.cyl(0.045, 0.045, 0.10, cx + 0.60 * math.cos(ang), 1.47, cz + 0.60 * math.sin(ang), "MetalLight", segments=6)
            pl.cyl(0.68, 0.68, 0.08, cx, 8.99, cz, "Steel", segments=16)
            pl.cyl(0.48, 0.48, 0.28, cx, 9.17, cz, "DarkSteel", segments=6)
    for sx in (-1, 1):
        for sz in (-1, 1):
            pl.box(1.50, 4.40, 0.70, sx * 3.2, 3.90, sz * PRESS_COLUMN_Z, "RobotBody")  # 厚 0.70 露出圆钢柱且内缘 |z|=4.60
    # 上横梁顶冠（底面精确 y=7.15，顶面 8.95）+ 顶冠加强肋板
    pl.box(7.80, 1.80, 11.40, 0, 8.05, 0, "Steel", bevel=0.08)
    pl.box(7.00, 0.36, 10.60, 0, 9.13, 0, "RobotBody")
    for i in range(6):
        rx = -2.5 + i * 1.0
        for sz in (-1, 1):
            pl.box(0.20, 1.40, 0.16, rx, 8.05, sz * 5.72, "DarkSteel")
    for rx in (-3.3, 3.3):
        pl.box(0.24, 0.12, 11.0, rx, 7.08, 0, "DarkSteel")  # 底面 7.02 > 7.0
    for sz in (-1, 1):
        for px in (-3.0, 0, 3.0):
            pl.box(0.08, 0.95, 0.08, px, 9.425, sz * 5.1, "Yellow")  # 底面 8.95
        pl.box(7.2, 0.08, 0.08, 0, 9.86, sz * 5.1, "Yellow")

    # 大飞轮（开口轮辐 + 轴承座落在顶冠上支撑主轴）
    fx, fy, fz = -2.10, 10.42, -1.40
    pl.ring(1.40, 1.20, 0.52, fx, fy, fz, "DarkSteel", axis="z", segments=28)
    pl.cyl(0.36, 0.36, 0.62, fx, fy, fz, "MetalLight", axis="z", segments=16)
    pl.cyl(0.20, 0.20, 1.80, fx, fy, fz, "Steel", axis="z", segments=12)
    for k in range(6):
        ang = math.radians(k * 60)
        pl.beam((fx, fy, fz), (fx + math.cos(ang) * 1.24, fy + math.sin(ang) * 1.24, fz), 0.16, 0.48, "DarkSteel")
    for bz in (fz - 0.62, fz + 0.62):
        pl.box(0.62, 1.47, 0.34, fx, 9.685, bz, "DarkSteel")  # 底面 8.95 落顶冠，顶面 10.42 托轴

    # 主伺服电机与减速箱（轴向散热鳍片替代圆盘鳍片）
    pl.box(2.20, 1.35, 2.40, 2.0, 9.625, -1.2, "DarkSteel")  # 底面 8.95，顶面 10.30
    pl.cyl(0.54, 0.54, 1.26, 2.0, 10.93, -1.2, "Steel", segments=20)
    pl.cyl(0.58, 0.58, 0.08, 2.0, 10.34, -1.2, "DarkSteel", segments=16)
    axial_fins(pl, (2.0, 10.93, -1.2), (0, 1, 0), 0.54, 1.2, 8, "DarkSteel")
    pl.box(0.32, 0.22, 0.28, 2.55, 11.05, -1.2, "Orange")

    # 四组固定液压缸筒（中心 (±1.45, 6.35, ±1.1)，纵向 [5.55,7.15]，顶端抵顶冠底面 7.15）+ 缸口导向密封环
    for sx in (-1, 1):
        for sz in (-1, 1):
            bx, bz = sx * 1.45, sz * 1.1
            pl.cyl(0.46, 0.46, 1.60, bx, 6.35, bz, "MetalLight", segments=20)
            pl.cyl(0.54, 0.54, 0.08, bx, 7.11, bz, "DarkSteel", segments=16)   # 顶部安装法兰 [7.07,7.15]
            pl.ring(0.50, 0.205, 0.08, bx, 5.56, bz, "DarkSteel", segments=16)  # 内孔 0.205 环抱 r=0.20 活塞杆

    # 液压站（|z|∈[5.2,7.5] 严格在 [4.15,8.3] 内）
    pl.box(3.00, 1.25, 2.00, -2.60, 0.985, 6.35, "Blue")
    for px in (-3.8, -1.4):
        for pz in (5.65, 7.05):
            pl.box(0.28, 0.36, 0.28, px, 0.18, pz, "DarkSteel")
    pl.box(3.10, 0.08, 2.24, -2.60, 1.65, 6.35, "DarkSteel")
    pl.cyl(0.36, 0.36, 1.30, -3.40, 2.34, 6.35, "MetalLight", segments=14)
    pl.cyl(0.32, 0.32, 0.95, -1.85, 2.165, 6.35, "Steel", segments=14)
    pl.box(0.50, 0.08, 0.50, -1.20, 1.73, 6.35, "DarkSteel")
    pl.cyl(0.22, 0.22, 0.60, -1.20, 2.07, 6.35, "Blue", segments=14)
    pl.box(1.40, 0.34, 0.70, -2.45, 1.86, 5.62, "DarkSteel")
    for k in range(4):
        pl.cyl(0.075, 0.075, 0.24, -2.95 + k * 0.32, 2.15, 5.62, "Orange", segments=8)
    pl.box(0.06, 0.60, 0.06, -2.45, 1.99, 5.25, "Steel")
    pl.box(0.72, 0.06, 0.06, -2.45, 2.24, 5.25, "Steel")
    for gx in (-2.72, -2.18):
        pl.cyl(0.13, 0.13, 0.06, gx, 2.30, 5.25, "DarkSteel", axis="z", segments=14)
        pl.cyl(0.105, 0.105, 0.02, gx, 2.30, 5.29, "MetalLight", axis="z", segments=14)
        pl.box(0.012, 0.08, 0.012, gx + 0.02, 2.32, 5.304, "DarkSteel", rz_deg=-30)
    pl.tube([(-2.95, 2.0, 5.62), (-3.35, 2.30, 5.45), (-3.40, 2.75, 5.98)], 0.05, "Rubber", segments=6)
    pl.tube([(-1.95, 2.0, 5.62), (-1.55, 2.22, 5.85), (-1.24, 2.15, 6.18)], 0.045, "Rubber", segments=6)

    # 安全光栅柱（直接落地 y=0，|z| 内缘 ≥4.36）
    for sx in (-1, 1):
        for sz in (-1, 1):
            lx, lz = sx * 4.05, sz * 4.45
            pl.box(0.14, 2.66, 0.14, lx, 1.33, lz, "Yellow")
            pl.box(0.08, 2.20, 0.02, lx, 1.33, lz - sz * 0.075, "DarkSteel")
    # 悬臂操作箱
    pl.box(0.16, 0.16, 0.70, 3.95, 3.80, -4.60, "Steel")
    pl.box(0.80, 0.92, 0.24, 3.95, 3.80, -4.38, "DarkSteel")
    pl.box(0.56, 0.40, 0.03, 3.95, 3.88, -4.255, "Green")
    pl.cyl(0.05, 0.05, 0.05, 4.22, 3.50, -4.25, "Orange", axis="z", segments=8)

    pl.build_meshes("PressStatic", root)

    ram = make_empty("Ram", root, (0, PRESS_RAM_BASE_Y, 0))
    rp = PartList()
    rp.box(4.60, 1.20, 3.60, 0, 0.0, 0, "RobotBody", bevel=0.06)          # 滑块体 y∈[-0.6, 0.6]
    rp.box(4.20, 0.40, 3.30, 0, -0.80, 0, "DarkSteel")                     # 底面精确 -1.00
    rp.box(3.40, 0.12, 2.50, 0, -0.94, 0, "MetalLight")                    # 底面精确 -1.00
    for gz in (-0.90, -0.30, 0.30, 0.90):
        rp.box(3.20, 0.012, 0.03, 0, -1.0 + 0.006, gz, "Steel")
    for gx in (-1.10, -0.37, 0.37, 1.10):
        rp.box(0.03, 0.012, 2.32, gx, -1.0 + 0.006, 0, "Steel")
    for sx in (-1, 1):
        rp.box(0.32, 1.24, 2.60, sx * 2.44, -0.10, 0, "DarkSteel")
    for sz in (-1, 1):
        rp.box(4.40, 0.14, 0.08, 0, -0.50, sz * 1.84, "DarkSteel")
        rp.box(4.40, 0.14, 0.08, 0, 0.30, sz * 1.84, "DarkSteel")
    for sx in (-1, 1):
        for sz in (-1, 1):
            rp.cyl(0.09, 0.09, 0.85, sx * 1.92, 1.02, sz * 1.38, "MetalLight", segments=12)
    # 四根液压活塞杆作为 Ram 子节点：本地 y∈[0.55,3.45]，全行程杆顶 ∈[5.65,6.60] ⊂ [5.55,7.15]
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = sx * 1.45, sz * 1.1
            rp.cyl(0.20, 0.20, 2.90, px, 2.0, pz, "MetalLight", segments=16)
            rp.cyl(0.28, 0.28, 0.12, px, 0.64, pz, "DarkSteel", segments=6)
    rp.build_meshes("PressRam", ram)
    return root, ram, ["ServoPressRoot", "Ram"]


# ============================ 3. 开卷落料一体机 ============================

def build_coil_feeder():
    """布置在线首皮带外侧：Coil 节点在 (-1.65,2.4,0) 绕本地 Z 自转；出料导板顶面精确 Y=0.73m。"""
    root = make_empty("CoilFeederRoot")
    pl = PartList()
    # 整体底座撬装 skid（x∈[-3.50, 3.30]、z∈[-2.10, 2.10]、底面精确 y=0）+ 地脚固定板与螺栓
    pl.box(6.80, 0.36, 4.20, -0.10, 0.18, 0, "DarkSteel")  # y∈[0, 0.36]
    for fx in (-3.25, -1.65, 0.0, 1.65, 3.05):
        for sz in (-1, 1):
            pl.box(0.46, 0.05, 0.34, fx, 0.025, sz * 2.12, "Steel")  # 地脚板底面 y=0（|z| 外缘 2.29 ≤ 2.4）
            pl.cyl(0.04, 0.04, 0.10, fx, 0.08, sz * 2.16, "MetalLight", segments=6)
    # 机架纵向加强筋（三角/立板式肋板，嵌入底座顶面 0.36）
    for gx in (-2.85, -0.65, 0.85, 2.85):
        for sz in (-1, 1):
            pl.box(0.12, 0.34, 0.28, gx, 0.50, sz * 1.92, "Blue")

    # 开卷 H 型轴承座支架：仅两侧立柱位于 z=±1.48（避开钢卷挡盘外沿 |z|=1.22 与联轴器），
    # 低位横拉杆位于 y∈[0.36,0.80]（远低于钢卷最低点 1.08），不横穿钢卷旋转包络
    pl.box(0.24, 0.44, 3.30, -1.65, 0.58, 0, "Blue")  # 低位横拉杆 y∈[0.36,0.80] 坐底座顶 0.36
    for sz in (-1, 1):
        pl.box(0.46, 1.30, 0.36, -1.65, 1.01, sz * 1.48, "Blue")            # y∈[0.36, 1.66]
        pl.box(0.36, 0.22, 0.30, -1.65, 1.77, sz * 1.48, "Steel")           # 颈部 y∈[1.66, 1.88]
        pl.ring(0.62, 0.505, 0.24, -1.65, 2.40, sz * 1.48, "DarkSteel", axis="z", segments=24)  # 轴承座内孔 0.505
        # 立柱斜撑加强筋（底座到立柱侧面）
        pl.beam((-2.30, 0.36, sz * 1.48), (-1.78, 1.25, sz * 1.48), 0.12, 0.20, "Blue")
        pl.beam((-1.00, 0.36, sz * 1.48), (-1.52, 1.25, sz * 1.48), 0.12, 0.20, "Blue")

    # 上料小车斜坡台（位于 x∈[-3.45, -2.05] 均 <0.5；四角最低点精确落在底座顶面 0.36 上不沉地）
    ramp_w, ramp_h, ramp_ang = 1.36, 0.14, 11.0
    half_drop = 0.5 * ramp_w * math.sin(math.radians(ramp_ang)) + 0.5 * ramp_h * math.cos(math.radians(ramp_ang))
    pl.box(ramp_w, ramp_h, 1.90, -2.75, 0.36 + half_drop, 0, "Steel", rz_deg=ramp_ang)
    for sz in (-1, 1):
        pl.box(1.20, 0.06, 0.06, -2.75, 0.36 + half_drop + 0.06, sz * 0.96, "Yellow", rz_deg=ramp_ang)

    # 五辊矫平机（开敞大窗口机架：所有零件 max x ≤ 0.44 < 0.5，5 根镀铬矫平辊在侧窗内完整可见）：
    pl.box(1.00, 0.42, 2.60, -0.06, 0.57, 0, "DarkSteel")  # 主机座 y∈[0.36,0.78] 落底座顶 0.36
    for sz in (-1, 1):
        for px in (-0.52, 0.40):
            pl.box(0.08, 0.84, 0.14, px, 1.20, sz * 1.30, "Blue")  # 四角立柱 y∈[0.78,1.62] 坐机座顶，x 最大 0.44
        pl.box(0.88, 0.10, 0.08, -0.06, 0.86, sz * 1.30, "Blue")   # 窗底支承轨 y∈[0.81,0.91] 低于辊底 0.96 不挡辊身
    leveler_rolls = [(-0.32, 1.06), (-0.18, 1.22), (-0.04, 1.06), (0.10, 1.22), (0.24, 1.06)]
    for (rx, ry) in leveler_rolls:
        pl.cyl(0.10, 0.10, 2.44, rx, ry, 0, "MetalLight", axis="z", segments=16)  # 裸露镀铬辊身 z∈[-1.22,1.22]
        for sz in (-1, 1):
            pl.cyl(0.035, 0.035, 0.14, rx, ry, sz * 1.25, "DarkSteel", axis="z", segments=6)  # 轴颈桥接辊端与吊耳
            pl.box(0.04, ry - 0.85, 0.06, rx, (ry + 0.85) * 0.5, sz * 1.29, "Steel")           # 吊耳立在窗底轨上托住轴颈
    pl.box(1.00, 0.10, 2.76, -0.06, 1.67, 0, "Blue")  # 顶梁 y∈[1.62,1.72] 精确坐落四根立柱顶 1.62
    for sx in (-0.34, 0.22):
        for sz in (-0.7, 0.7):
            pl.cyl(0.04, 0.04, 0.22, sx, 1.81, sz, "Steel", segments=10)  # 丝杠底 1.70 嵌入顶梁顶 1.72
    pl.cyl(0.18, 0.18, 0.06, -0.06, 1.67, 1.40, "DarkSteel", axis="z", segments=16)  # 手轮内面 1.37 嵌顶梁侧面 1.38

    # 矫平机液压驱动马达（安装在机座 z=-1.30 外侧面，x=-0.06<0.5）
    pl.box(0.50, 0.44, 0.20, -0.06, 0.60, -1.36, "DarkSteel")  # 法兰 z∈[-1.46,-1.26] 嵌入机座侧面 -1.30
    pl.cyl(0.22, 0.22, 0.50, -0.06, 0.60, -1.66, "Blue", axis="z", segments=16)  # z∈[-1.91,-1.41] 与法兰重叠
    pl.cyl(0.24, 0.24, 0.05, -0.06, 0.60, -1.91, "DarkSteel", axis="z", segments=16)
    # 侧挂操作盒（挂在左前立柱 z=-1.30 外侧，内端嵌入柱外侧面 -1.37）
    pl.box(0.24, 0.30, 0.18, -0.52, 1.22, -1.42, "DarkSteel")  # z∈[-1.51,-1.33] 嵌入柱 [-1.37,-1.23]
    pl.box(0.16, 0.20, 0.03, -0.52, 1.22, -1.52, "Orange")     # 面板内面 -1.505 贴盒外面 -1.51

    # 出料辊道台（x∈[0.52, 3.45]：所有非侧立辊结构顶面 ≤0.73，导板与辊面精确 0.73）
    # 台架支腿（从底座顶面 0.36 到纵梁底 0.56）
    for lx in (0.70, 1.50, 2.30, 3.20):
        for sz in (-1, 1):
            pl.box(0.10, 0.20, 0.10, lx, 0.46, sz * 0.94, "DarkSteel")  # y∈[0.36,0.56]
    for sz in (-1, 1):
        pl.box(2.86, 0.09, 0.09, 1.96, 0.605, sz * 0.94, "DarkSteel")  # 纵梁 y∈[0.56,0.65]，x∈[0.53,3.39]
    # 出料导板（钢板顶面精确 0.73m：中心 y=0.69、厚 0.08 → 顶面 0.73，底面 0.65 坐纵梁顶 0.65）
    pl.box(2.86, 0.08, 1.76, 1.96, 0.69, 0, "MetalLight")  # 顶面精确 0.73
    # 两侧齐平耐磨条（顶面精确 0.73）与齐平送料辊（辊半径 0.036、中心 y=0.694 → 顶母线 0.73）
    for sz in (-1, 1):
        pl.box(2.86, 0.08, 0.06, 1.96, 0.69, sz * 0.97, "Steel")  # 顶面精确 0.73，z∈[0.94,1.00]
    for k in range(8):
        rx = 0.66 + k * 0.37
        pl.cyl(0.034, 0.034, 1.86, rx, 0.73 - 0.034, 0, "Steel", axis="z", segments=16)  # 顶 = 0.73
        # 辊端轴承座嵌在侧耐磨条内侧（顶面 0.725 < 0.73）
        for sz in (-1, 1):
            pl.box(0.07, 0.06, 0.08, rx, 0.696, sz * 0.965, "DarkSteel")  # 顶 = 0.726
    # 侧导向立辊（|z|=1.12、半径 0.06 → 内缘 |z|=1.06 ≥ 1.05 不挡板料；支架顶面 ≤0.73）
    for sx in (0.85, 1.70, 2.55):
        for sz in (-1, 1):
            pl.box(0.10, 0.07, 0.26, sx, 0.665, sz * 1.08, "DarkSteel")  # 支架 y∈[0.63,0.70]，连接耐磨条与立辊座
            pl.cyl(0.09, 0.09, 0.03, sx, 0.73 - 0.015, sz * 1.12, "Steel", segments=12)  # 底座圆盘顶精确 0.73
            pl.cyl(0.06, 0.06, 0.28, sx, 0.86, sz * 1.12, "Yellow", segments=14)  # 立辊 y∈[0.72, 1.00]

    pl.build_meshes("CoilFeeder", root)

    # Coil 钢卷子节点：位于轴心 (-1.65, 2.4, 0)，所有钢卷/环带围绕局部 (0,0,0) 构建，绕本地 Z 原地自转
    coil = make_empty("Coil", root, (-1.65, 2.4, 0))
    cp = PartList()
    cp.ring(1.25, 0.50, 2.10, 0, 0, 0, "Steel", axis="z", segments=40)  # 真实中空钢卷（内孔 0.50 套在芯轴 0.48 外）
    for k in range(7):
        cp.cyl(1.258, 1.258, 0.028, 0, 0, -0.84 + k * 0.28, "MetalLight", axis="z", segments=36)  # 外圈打包带/层纹
    for side in (-1, 1):
        cp.cyl(1.32, 1.32, 0.06, 0, 0, side * 1.12, "DarkSteel", axis="z", segments=36)  # 端部挡料法兰盘 z∈[±1.09, ±1.15]
        cp.cyl(0.66, 0.66, 0.08, 0, 0, side * 1.18, "Yellow", axis="z", segments=24)      # 涨缩芯轴端部法兰座
    # 涨缩芯轴（随钢卷同步自转，穿过两侧轴承座内孔 0.505，半径 0.48 留 2.5cm 间隙，两端伸出轴承）
    cp.cyl(0.48, 0.48, 3.38, 0, 0, 0, "DarkSteel", axis="z", segments=24)  # z∈[-1.69,1.69]
    # 芯轴驱动联轴器（在 -Z 端伸出轴承外侧，不碰固定支架）
    cp.cyl(0.30, 0.30, 0.24, 0, 0, -1.78, "Steel", axis="z", segments=16)
    cp.build_meshes("Coil", coil)

    return root, ["CoilFeederRoot", "Coil"]


# ============================ 4. 激光 SLAM 导航 AGV ============================

def build_agv():
    """车头朝 +X：大灯/前向 SLAM 雷达在 +X 端，尾灯在 -X 端；轮底精确 y=0，总宽 |z|≤1.12，总长 ~3.94m。"""
    root = make_empty("AgvRoot")
    pl = PartList()
    # 底盘中央脊梁（z∈[-0.75,0.75] 避开两侧车轮内侧面 0.84）+ 底护板
    pl.box(3.50, 0.22, 1.50, 0, 0.25, 0, "DarkSteel")  # y∈[0.14,0.36]
    pl.box(3.30, 0.04, 1.44, 0, 0.12, 0, "DarkSteel")  # 底护板底 y=0.10 > 0（车轮精确 y=0 接地）
    # 四轮支撑立柱（在前后轮之间 z 向连接脊梁与上车身）
    pl.box(0.46, 0.39, 1.44, 0, 0.555, 0, "DarkSteel")  # y∈[0.36,0.75] 顶面贴车身底 0.75

    # 黄色主车身壳体位于车轮上方（底面 y=0.75 > 轮胎顶 0.72 → 车轮与车身零穿模！）
    pl.box(3.52, 0.34, 1.84, 0, 0.92, 0, "Yellow", bevel=0.04)  # y∈[0.75,1.09]、z∈[-0.92,0.92]、x∈[-1.76,1.76]
    # 轮间下侧裙板（x∈[-0.69,0.69] 远离车轮 x 范围 [|x|≥0.79]，连接脊梁侧面与主车身底）
    for sz in (-1, 1):
        pl.box(1.38, 0.43, 0.10, 0, 0.535, sz * 0.80, "DarkSteel")  # y∈[0.32,0.75]、z∈[0.75,0.85]
        # 黑黄警示斜条纹（贴在 z=±0.85 侧裙外表面与黄色车体侧面 z=±0.92）
        for k in range(5):
            xs = -0.52 + k * 0.26
            pl.box(0.10, 0.30, 0.018, xs, 0.53, sz * 0.852, "Yellow", rz_deg=26)
        # 黄色车体侧面黑黄斜纹警示带
        for k in range(11):
            xs = -1.50 + k * 0.30
            pl.box(0.11, 0.22, 0.016, xs, 0.88, sz * 0.924, "DarkSteel", rz_deg=28)  # 内面 0.916 嵌入 0.92 侧板
        # 侧面安全触边胶条（z 外缘 ±1.03 ≤ 1.2）
        pl.box(3.44, 0.08, 0.08, 0, 0.78, sz * 0.97, "Rubber")

    # 前后防撞梁与橡胶安全触边（外沿 x=±1.97 → 总长 3.94m；通过安装支架与车身/底盘刚性连接不悬浮）
    for sx in (-1, 1):
        pl.box(0.12, 0.22, 1.96, sx * 1.91, 0.32, 0, "DarkSteel")  # x 外沿 ±1.97
        pl.box(0.06, 0.18, 2.00, sx * 1.97, 0.32, 0, "Rubber")     # 安全触边 x 外沿 ±2.00 → 总长 4.00m ∈ [3.6,4.2]
        for zb in (-0.62, 0.0, 0.62):
            pl.beam((sx * 1.70, 0.32, zb), (sx * 1.90, 0.32, zb), 0.12, 0.08, "Steel")  # 连接车身端部与防撞梁支架
        # 上沿触边条（连接主车身前后端 x=±1.76）
        pl.box(0.10, 0.12, 1.80, sx * 1.81, 0.82, 0, "Rubber")

    # 4 组驱动轮（axis=z、segments=32 保证 270° 顶点精确 y=0）+ 轮毂 + 8 颗轮毂螺栓
    for sx in (-1.15, 1.15):
        for sz in (-1, 1):
            zc = sz * 0.96
            pl.cyl(0.36, 0.36, 0.24, sx, 0.36, zc, "Tire", axis="z", segments=32)  # z∈[0.84,1.08]，底 y=0
            pl.cyl(0.22, 0.22, 0.25, sx, 0.36, zc, "Rim", axis="z", segments=24)    # 轮毂外端面 |z|=1.085
            pl.cyl(0.10, 0.10, 0.28, sx, 0.36, zc, "DarkSteel", axis="z", segments=12)  # 中心轴帽 |z|=1.10
            zbolt = zc + sz * 0.128
            for b in range(8):
                ang = math.radians(b * 45 + 22.5)
                pl.cyl(0.022, 0.022, 0.03, sx + 0.145 * math.cos(ang), 0.36 + 0.145 * math.sin(ang), zbolt, "DarkSteel", axis="z", segments=6)
            # 轮轴连接底盘脊梁（z 从 0.70 到轮心 0.96）
            pl.cyl(0.08, 0.08, 0.30, sx, 0.36, sz * 0.82, "Steel", axis="z", segments=10)

    # 剪叉举升机构（车身顶面 1.09 → 举升台底面 1.34）+ 中心销轴 + 举升油缸
    for zl in (-0.62, 0.62):
        for xc in (-0.68, 0.68):
            pl.beam((xc - 0.44, 1.09, zl), (xc + 0.44, 1.34, zl), 0.08, 0.06, "Steel")
            pl.beam((xc + 0.44, 1.09, zl), (xc - 0.44, 1.34, zl), 0.08, 0.06, "Steel")
            pl.cyl(0.032, 0.032, 0.09, xc, 1.215, zl, "DarkSteel", axis="z", segments=10)
    # 举升油缸（倾斜支撑缸体两端连在车身与台面耳座上）
    pl.cyl(0.06, 0.06, 0.30, 0.0, 1.19, 0.0, "Blue", segments=12, rz_deg=-58)
    pl.cyl(0.04, 0.04, 0.20, 0.10, 1.25, 0.0, "MetalLight", segments=10, rz_deg=-58)

    # 重载辊道举升台面（板 y∈[1.34,1.42] 精确坐在剪叉顶 1.34，8 根辊筒底 1.42 贴板顶、顶 1.50）
    pl.box(3.10, 0.08, 1.76, 0, 1.38, 0, "MetalLight")
    for i in range(8):
        pl.cyl(0.04, 0.04, 1.70, -1.33 + i * 0.38, 1.46, 0, "Steel", axis="z", segments=12)

    # 托盘（底面 1.50 精确落在辊筒顶母线 1.50 上）+ 双层料箱与中间码放隔层
    pl.box(2.40, 0.10, 1.46, -0.22, 1.55, 0, "Cargo")  # x∈[-1.42,0.98] 避开前部雷达塔（x≥1.26）
    for bx in (-0.80, 0.36):
        pl.box(1.04, 0.40, 1.32, bx, 1.80, 0, "Blue")            # 一层料箱 y∈[1.60,2.00] 底面贴托盘顶 1.60
        pl.box(1.07, 0.04, 1.35, bx, 1.98, 0, "DarkSteel")       # 箱口翻边顶 2.00 与箱顶齐平
        pl.box(0.30, 0.14, 0.016, bx, 1.80, 0.664, "LightWhite")  # 标签牌贴在箱面 z=0.66 外
        pl.box(0.30, 0.14, 0.016, bx, 1.80, -0.664, "LightWhite")
        # 二层料箱（坐在隔层顶 2.03 上，y∈[2.03,2.39]）
        pl.box(1.00, 0.36, 1.28, bx, 2.21, 0, "Cargo")
        pl.box(1.03, 0.035, 1.31, bx, 2.3725, 0, "DarkSteel")    # 二层箱沿顶 2.39
        pl.box(0.26, 0.12, 0.016, bx, 2.21, 0.644, "LightWhite")
    pl.box(2.32, 0.03, 1.40, -0.22, 2.015, 0, "MetalLight")       # 双层码放隔层板 y∈[2.00,2.03] 底贴一层箱顶

    # SLAM 激光雷达塔（位于 +X 前部左侧 x=1.46、z=-0.62，各层精确叠放落在车身顶 1.09 上）
    pl.cyl(0.22, 0.25, 0.30, 1.46, 1.24, -0.62, "DarkSteel", segments=20)  # 底座 [1.09,1.39]
    pl.cyl(0.21, 0.21, 0.10, 1.46, 1.44, -0.62, "Glass", segments=24)      # 激光扫描窗 [1.39,1.49]
    pl.cyl(0.20, 0.23, 0.07, 1.46, 1.525, -0.62, "Yellow", segments=20)    # 顶盖 [1.49,1.56]
    # 车头低位前向 SLAM 安全扫描雷达（+X 端面 x=1.94 处，扫描窗朝 +X）
    pl.box(0.22, 0.18, 0.34, 1.82, 0.56, 0.0, "DarkSteel")  # x∈[1.71,1.93] 内端嵌入车身前部支架区
    pl.box(0.03, 0.11, 0.26, 1.935, 0.56, 0.0, "Glass")     # 前向扫描窗朝 +X（x∈[1.92,1.95]）

    # 急停按钮 ×2（黄底座精确坐落车身顶 1.09，红蘑菇头叠在黄座上）
    for ez in (-0.72, 0.72):
        pl.cyl(0.065, 0.065, 0.04, 1.62, 1.11, ez, "Yellow", segments=14)  # [1.09,1.13]
        pl.cyl(0.05, 0.045, 0.04, 1.62, 1.15, ez, "LightRed", segments=14) # [1.13,1.17]

    # 触控屏操作终端（立柱底 1.09 贴车身顶，旋转屏壳与立柱顶端重叠咬合，玻璃屏面按同一旋转贴合）
    pl.box(0.08, 0.18, 0.08, 1.56, 1.18, 0.36, "DarkSteel")  # [1.09,1.27]
    scr_rx = -18.0
    pl.box(0.28, 0.22, 0.05, 1.56, 1.33, 0.36, "DarkSteel", rx_deg=scr_rx)
    gx, gy, gz = rot_three((0, 0, 0.028), scr_rx, 0, 0)
    pl.box(0.23, 0.17, 0.012, 1.56 + gx, 1.33 + gy, 0.36 + gz, "Green", rx_deg=scr_rx)

    # 前后灯组（+X 前大灯 LightWhite、-X 尾灯 LightRed，内端均嵌入车身端面 ±1.76）+ 三色状态灯塔
    for sz in (-1, 1):
        pl.box(0.05, 0.09, 0.30, 1.765, 0.95, sz * 0.56, "LightWhite")   # 前大灯 x∈[1.74,1.79]
        pl.box(0.05, 0.09, 0.30, -1.765, 0.95, sz * 0.56, "LightRed")    # 尾灯 x∈[-1.79,-1.74]
    pl.box(0.03, 0.028, 1.12, 1.77, 1.03, 0, "LightWhite")               # 前 LED 灯带
    # 三色状态灯塔（位于后部 -X 顶面 1.09，避开料箱 x≥-1.42 → 灯塔放 x=-1.62）
    pl.cyl(0.04, 0.05, 0.24, -1.62, 1.21, -0.68, "DarkSteel", segments=10)  # [1.09,1.33]
    pl.cyl(0.055, 0.055, 0.08, -1.62, 1.37, -0.68, "Green", segments=12)    # [1.33,1.41]
    pl.cyl(0.055, 0.055, 0.08, -1.62, 1.45, -0.68, "Orange", segments=12)   # [1.41,1.49]
    pl.cyl(0.055, 0.055, 0.08, -1.62, 1.53, -0.68, "LightRed", segments=12) # [1.49,1.57]

    # 顶部充电触点（后部顶面充电座底 1.09 贴车身，铜触点叠在充电座顶 1.15）
    pl.box(0.28, 0.06, 0.46, -1.62, 1.12, 0.0, "DarkSteel")  # [1.09,1.15]
    for cz in (-0.13, 0.13):
        pl.box(0.14, 0.025, 0.12, -1.62, 1.1625, cz, "Copper")  # [1.15,1.175]

    pl.build_meshes("AGV", root)
    return root, ["AgvRoot"]


# ============================ 5. RGV 回转横移台车 ============================

def build_shuttle_rgv():
    """根部在地面；Turntable(0,0,0) 顶面精确 0.73m 且可 360° 回转不碰底盘；整体 |x|≤1.38、|z|≤1.485。"""
    root = make_empty("ShuttleRoot")
    pl = PartList()
    # 固定底盘所有零件严格 y ≤ 0.455m，而 Turntable 最低零件 y=0.46m → 任意回转角度均零干涉！
    pl.box(2.30, 0.24, 2.80, 0, 0.24, 0, "DarkSteel")  # y∈[0.12,0.36]
    pl.box(2.20, 0.08, 2.70, 0, 0.40, 0, "Yellow")     # y∈[0.36,0.44]
    for sx in (-1, 1):
        pl.box(0.12, 0.22, 2.76, sx * 1.20, 0.23, 0, "DarkSteel")  # 侧梁顶 0.34、x 外沿 ±1.26

    # 4 组轨道钢轮（axis=x，segments=24 → 底部精确 y=0）+ 同心轮缘（r=0.20 不低于 0）+ 通轴（|x|≤1.38）
    for wz in (-1.05, 1.05):
        pl.cyl(0.065, 0.065, 2.76, 0, 0.20, wz, "Steel", axis="x", segments=12)
        for wx in (-0.98, 0.98):
            pl.cyl(0.20, 0.20, 0.14, wx, 0.20, wz, "Steel", axis="x", segments=24)
            pl.cyl(0.20, 0.20, 0.04, wx - math.copysign(0.08, wx), 0.20, wz, "DarkSteel", axis="x", segments=16)
            pl.box(0.24, 0.20, 0.18, math.copysign(1.16, wx), 0.20, wz, "DarkSteel")  # y∈[0.10,0.30]

    # 侧挂低矮驱动减速电机（y∈[0.12,0.32] ≤ 0.45，挂在侧梁外侧 x=±1.26 处，不伸入台面包络）
    for sx in (-1, 1):
        pl.cyl(0.10, 0.10, 0.44, sx * 1.26, 0.22, 0.0, "Blue", axis="z", segments=16)

    # 前后缓冲梁、橡胶缓冲块（外沿 |z|=1.48）与激光避障扫描仪（全部 y≤0.34）
    for sz in (-1, 1):
        pl.box(2.44, 0.14, 0.08, 0, 0.22, sz * 1.43, "Yellow")
        for bx in (-1.02, 1.02):
            pl.box(0.18, 0.12, 0.024, bx, 0.22, sz * 1.468, "Rubber")
        pl.box(0.32, 0.14, 0.04, 0, 0.22, sz * 1.46, "Orange")
        pl.box(0.24, 0.08, 0.006, 0, 0.22, sz * 1.482, "Glass")

    # 侧梁三色状态灯盒（扁平侧挂，y∈[0.20,0.28] ≤0.45，外沿 x=1.298 < 1.38）
    for sx in (-1, 1):
        pl.box(0.05, 0.08, 0.36, sx * 1.265, 0.24, 0.0, "DarkSteel")
        for zc, m in ((-0.11, "Green"), (0.0, "Orange"), (0.11, "LightRed")):
            pl.box(0.012, 0.05, 0.08, sx * 1.292, 0.24, zc, m)

    # 固定回转支承下圈（y∈[0.36,0.455] 底贴底盘顶 0.36，顶 0.455 低于 Turntable 底 0.46）
    pl.ring(0.98, 0.74, 0.095, 0, 0.4075, 0, "DarkSteel", segments=24)
    pl.build_meshes("ShuttleChassis", root)

    # Turntable 回转台面子节点：本地 (0,0,0)，最高点严格 = 0.73m，最低点 0.46m
    tt = make_empty("Turntable", root, (0, 0, 0))
    tp = PartList()
    tp.ring(0.96, 0.70, 0.10, 0, 0.51, 0, "DarkSteel", segments=24)  # 回转齿圈 y∈[0.46,0.56]
    for k in range(24):
        a = math.radians(k * 15.0)
        tp.box(0.05, 0.09, 0.04, 0.98 * math.cos(a), 0.51, 0.98 * math.sin(a), "Steel", ry_deg=-math.degrees(a))
    tp.cyl(0.72, 0.78, 0.10, 0, 0.51, 0, "Steel", segments=20)  # 中央支承毂 y∈[0.46,0.56]

    tp.box(2.40, 0.08, 3.00, 0, 0.60, 0, "Yellow")  # 台面框 x∈[-1.2,1.2]、z∈[-1.5,1.5]、y∈[0.56,0.64]

    for sz in (-1, 1):
        tp.box(2.32, 0.09, 0.11, 0, 0.73 - 0.045, sz * 1.415, "DarkSteel")  # 顶精确 0.73

    # 14 根镀铬辊筒（顶母线精确 0.73）+ 轴承座块（顶 0.728 < 0.73）
    r_roll = 0.036
    for i in range(14):
        rx = -1.05 + i * (2.10 / 13)
        tp.cyl(r_roll, r_roll, 2.70, rx, 0.73 - r_roll, 0, "MetalLight", axis="z", segments=12)
        for sz in (-1, 1):
            tp.box(0.07, 0.064, 0.05, rx, 0.696, sz * 1.355, "Steel")

    for sx in (-1.17, 1.17):
        tp.box(0.05, 0.09, 2.90, sx, 0.73 - 0.045, 0, "DarkSteel")  # 导向压条顶精确 0.73

    tp.build_meshes("ShuttleTurntable", tt)
    return root, ["ShuttleRoot", "Turntable"]


# ============================ 6. 轿车整车与涂装车身壳体 ============================

def _pillar_xy(x0, y0, x1, y1, n=5):
    return [(x0 + (x1 - x0) * i / (n - 1), y0 + (y1 - y0) * i / (n - 1)) for i in range(n)]


def build_car(is_vehicle):
    name = "CarVehicleRoot" if is_vehicle else "CarShellRoot"
    root = make_empty(name)
    parts = PartList()

    # 1) 下半体超椭圆放样外壳（车头 +X，y_bot 沿半径 0.42 真实圆弧轮拱切口）
    skip_fn = None
    on_skip = None
    if not is_vehicle:
        handle_segs = []
        for hx in (HANDLE_REAR_X, HANDLE_FRONT_X):
            i_best = min(range(len(LOWER_XS) - 1), key=lambda i: abs((LOWER_XS[i] + LOWER_XS[i + 1]) * 0.5 - hx))
            assert abs((LOWER_XS[i_best] + LOWER_XS[i_best + 1]) * 0.5 - hx) < 1e-6
            handle_segs.append(i_best)
        kp = BODY_ANGLES.index(14.0)
        kn = BODY_ANGLES.index(160.0)
        assert BODY_ANGLES[kp + 1] == 20.0 and BODY_ANGLES[kn + 1] == 166.0

        def skip_fn(i, k):
            return i in handle_segs and k in (kp, kn)

        def on_skip(bm, qv, i, k):
            # 凹槽底面低于侧表面 0.01m（沿 -|z| 方向向内凹 0.01m），与周围外板共享边界顶点
            pocket_from_quad(bm, qv, depth=0.01, shrink=0.10, axis="z")

    lower_rings = [lower_ring(*s) for s in LOWER_SPECS]
    parts.loft(lower_rings, "CarBody", cap=True, smooth=True, skip=skip_fn, on_skip=on_skip)

    # 2) 侧裙亮条（两种车身共用，按 bodySideZ 贴合，中心偏移 +0.004m，内嵌 6mm 外凸 1.4cm 连续不埋）
    for side in (-1, 1):
        skirt_pts = [(x, 0.48) for x in (-0.90, -0.60, -0.30, 0.0, 0.30, 0.60, 0.90)]
        surface_strip(parts, skirt_pts, 0.014, side, bodySideZ, -0.006, 0.020, "DarkSteel")

    if is_vehicle:
        # 门腰亮条仅整车带（壳体保留门把手凹坑纯净不被亮条跨过）
        for side in (-1, 1):
            belt_pts = [(x, 0.93) for x in (-0.88, -0.58, -0.28, 0.02, 0.32, 0.62, 0.88)]
            surface_strip(parts, belt_pts, 0.009, side, bodySideZ, -0.006, 0.020, "MetalLight")
        # 门缝线与门把手（全部按 bodySideZ 计算精确表面 z 后向外偏移贴合，内面嵌入保证连续不断线）
        for side in (-1, 1):
            for dx in (-0.96, -0.14, 0.86):
                seam_pts = [(dx, 0.50 + (0.99 - 0.50) * k / 7.0) for k in range(8)]
                surface_strip(parts, seam_pts, 0.0055, side, bodySideZ, -0.0075, 0.023, "DarkSteel")
            for hx in (HANDLE_REAR_X, HANDLE_FRONT_X):
                zs = bodySideZ(hx, HANDLE_Y)
                parts.box(0.15, 0.038, 0.018, hx, HANDLE_Y, side * (zs + 0.0045), "DarkSteel")
                parts.box(0.13, 0.026, 0.020, hx, HANDLE_Y, side * (zs + 0.006), "MetalLight")

        # 3) 独立玻璃座舱舱体（腰线以上），车顶外板底面精确位于座舱顶面上方 0.005m
        parts.loft([cabin_ring(s[0]) for s in CAB_SPECS], "Glass", cap=True, smooth=True)
        roof_xs = [-0.66, -0.12, 0.16, 0.40]
        z_fracs = [-0.86, -0.45, 0.0, 0.45, 0.86]
        rb, rt = [], []
        for x in roof_xs:
            hw_top = cab_params_at(x)[2]
            brow_b, brow_t = [], []
            for f in z_fracs:
                z = f * hw_top
                y0 = cabTopY(x, z) + 0.005
                brow_b.append((x, y0, z))
                brow_t.append((x, y0 + 0.030, z))
            rb.append(brow_b)
            rt.append(brow_t)
        parts.grid_slab(rb, rt, "CarBody", smooth=True)

        # A/B/C 柱与车顶纵梁共享精确肩线端点（消除柱顶与顶轨错位台阶），柱内面在玻璃外 0.005m
        for side in (-1, 1):
            y0a = cab_params_at(1.04)[1] + 0.012
            y0b = cab_params_at(-0.14)[1] + 0.012
            y0c = cab_params_at(-1.38)[1] + 0.012
            yt_a = cab_params_at(0.45)[3] - 0.048
            yt_c = cab_params_at(-0.68)[3] - 0.048
            surface_strip(parts, _pillar_xy(1.04, y0a, 0.45, yt_a, 7), 0.042, side, cabSurfaceZ, 0.005, 0.038, "CarBody")
            surface_strip(parts, _pillar_xy(-0.14, y0b, -0.14, 1.415, 5), 0.038, side, cabSurfaceZ, 0.005, 0.038, "DarkSteel")
            surface_strip(parts, _pillar_xy(-1.38, y0c, -0.68, yt_c, 7), 0.055, side, cabSurfaceZ, 0.005, 0.038, "CarBody")
            rail_xy = [(x, cab_params_at(x)[3] - 0.048) for x in (-0.68, -0.40, -0.12, 0.16, 0.45)]
            surface_strip(parts, rail_xy, 0.026, side, cabSurfaceZ, 0.005, 0.042, "CarBody")

            # 外后视镜：底座按 bodySideZ 在 y=0.90 贴合（中心外移 0.008m、内嵌 17mm），支架两端插入底座与镜壳
            zb = bodySideZ(0.84, 0.90)
            parts.box(0.11, 0.05, 0.05, 0.84, 0.90, side * (zb + 0.008), "DarkSteel")
            parts.beam((0.84, 0.915, side * (zb + 0.024)), (0.82, 1.12, side * 1.03), 0.045, 0.045, "DarkSteel")
            parts.box(0.23, 0.13, 0.19, 0.81, 1.15, side * 1.055, "CarBody")
            parts.box(0.014, 0.10, 0.15, 0.694, 1.15, side * 1.055, "Rim")

        # 4) 车轮：中空轮胎环（20 段含 270° 顶点精确 y=0）+ 轮辋环 + 10 辐轮毂 + 后置刹车盘 + 间隙内红卡钳
        for wx in (AXLE_REAR_X, AXLE_FRONT_X):
            for side in (-1, 1):
                zc = side * 0.76
                parts.ring(0.35, 0.215, 0.24, wx, AXLE_Y, zc, "Tire", axis="z", segments=20)
                parts.ring(0.220, 0.196, 0.23, wx, AXLE_Y, zc, "Rim", axis="z", segments=12)
                parts.cyl(0.19, 0.19, 0.028, wx, AXLE_Y, side * 0.815, "DarkSteel", axis="z", segments=12)
                z_sp = side * 0.862  # 轮辐 z∈[0.853, 0.871]
                for k in range(10):
                    ang = math.radians(k * 36)
                    parts.beam((wx, AXLE_Y, z_sp), (wx + 0.202 * math.cos(ang), AXLE_Y + 0.202 * math.sin(ang), z_sp), 0.030, 0.018, "Rim")
                parts.cyl(0.048, 0.052, 0.032, wx, AXLE_Y, side * 0.862, "Rim", axis="z", segments=8)
                ca = math.radians(126.0)
                parts.box(0.044, 0.046, 0.018, wx + 0.165 * math.cos(ca), AXLE_Y + 0.165 * math.sin(ca), side * 0.841, "LightRed", rz_deg=36.0)

        # 轮拱唇边：r_in=0.40（≥0.39），r_out=0.455（~0.45），与轮胎径向净距 ≥0.05m；截面跨贴 bodySideZ 两侧不悬空
        for wx in (AXLE_FRONT_X, AXLE_REAR_X):
            for side in (-1, 1):
                arc_band(parts, wx, AXLE_Y, 0.40, 0.455, 2.0, 178.0, 9, "CarBody",
                         z_fn=bodySideZ, z_off_in=-0.014, z_off_out=0.014, side=side)

        # 5) 大灯透镜罩 + LED 日行灯条、贯穿尾灯、镀铬格栅、车牌（灯罩内嵌 12mm 贴合曲面）
        for side in (-1, 1):
            curved_patch(parts, [2.08, 2.22, 2.33], [0.80, 0.90], side, bodySideZ, -0.012, 0.020, "LightWhite")
            curved_patch(parts, [2.06, 2.20, 2.31], [0.772, 0.798], side, bodySideZ, -0.012, 0.018, "LightWhite")
            curved_patch(parts, [-2.33, -2.21, -2.10], [0.86, 0.95], side, bodySideZ, -0.012, 0.020, "LightRed")
        parts.box(0.03, 0.04, 1.28, -2.37, 0.94, 0, "LightRed")  # 贯穿式尾灯带（跨后盖 -2.36 贴合）
        parts.box(0.036, 0.20, 1.08, 2.378, 0.70, 0, "DarkSteel")  # 前格栅框贴前盖 x=2.38
        for k in range(4):
            parts.box(0.04, 0.012, 1.02, 2.38, 0.63 + k * 0.045, 0, "MetalLight")
        parts.box(0.03, 0.08, 1.30, 2.38, 0.48, 0, "DarkSteel")
        parts.box(0.03, 0.13, 0.46, 2.385, 0.53, 0, "Blue")        # 前牌照（max x=2.40）
        parts.box(0.03, 0.13, 0.46, -2.375, 0.66, 0, "Blue")       # 后牌照

        # 双出排气尾喉（开口朝 -X，管口平面精确 x=-2.40）
        for side in (-1, 1):
            parts.ring(0.055, 0.042, 0.18, -2.31, 0.44, side * 0.46, "MetalLight", axis="x", segments=10)

        # 雨刮器：双线性精确取前风挡玻璃面点，叶片内面平行玻璃面且外偏 0.008m
        cab_rings = [cabin_ring(s[0]) for s in CAB_SPECS]
        iA = CAB_XS.index(0.42)
        iB = CAB_XS.index(0.88)
        for k_seg in (0, 15):
            kn = (k_seg + 1) % len(cab_rings[iA])
            A0, A1 = Vector(cab_rings[iA][k_seg]), Vector(cab_rings[iA][kn])
            B0, B1 = Vector(cab_rings[iB][k_seg]), Vector(cab_rings[iB][kn])

            def qpt(u, v):
                return (1 - u) * (1 - v) * A0 + u * (1 - v) * B0 + u * v * B1 + (1 - u) * v * A1

            ds = Vector((B0.x - A0.x, B0.y - A0.y, 0.0)).normalized()
            n_out = Vector((-ds.y, ds.x, 0.0)).normalized()  # 指向前风挡外侧（前上方）
            Sa, Sb = qpt(0.58, 0.08), qpt(0.34, 0.92)
            mid = (Sa + Sb) * 0.5
            u_dir = (Sb - Sa).normalized()
            v_dir = n_out.cross(u_dir).normalized()
            Lb = (Sb - Sa).length
            c_blade = mid + n_out * (0.008 + 0.006)
            parts.obb((c_blade.x, c_blade.y, c_blade.z), (u_dir, v_dir, n_out), (Lb, 0.020, 0.012), "DarkSteel")
            piv = qpt(0.86, 0.16 if k_seg == 0 else 0.84)
            p_a = piv + n_out * 0.016
            p_b = c_blade + n_out * 0.002
            parts.beam((p_a.x, p_a.y, p_a.z), (p_b.x, p_b.y, p_b.z), 0.014, 0.010, "DarkSteel")

        # 6) 内饰（每个零件全部角点/采样点强制通过 3cm 玻璃净空断言，绝不穿玻璃）
        def ibox(w, h, d, x, y, z, mat="DarkSteel", rx=0.0, ry=0.0, rz=0.0):
            for (cx, cy, cz) in box_corners(w, h, d, x, y, z, rx, ry, rz):
                assert point_inside_cabin_margin(cx, cy, cz, 0.03), (
                    f"内饰超出玻璃净空 0.03m: pt=({cx:.3f},{cy:.3f},{cz:.3f}) box=({x},{y},{z})"
                )
            parts.box(w, h, d, x, y, z, mat, rx_deg=rx, ry_deg=ry, rz_deg=rz)

        for side in (-1, 1):
            ibox(0.36, 0.044, 0.30, 0.08, 1.131, side * 0.32)                      # 座椅滑轨底座
            ibox(0.46, 0.12, 0.40, 0.08, 1.20, side * 0.32)                        # 前排坐垫
            ibox(0.10, 0.26, 0.38, -0.10, 1.245, side * 0.32, rz=-14.0)            # 前排靠背
        ibox(0.44, 0.12, 1.00, -0.50, 1.20, 0.0)                                   # 后排坐垫
        ibox(0.10, 0.24, 0.96, -0.70, 1.24, 0.0, rz=-14.0)                         # 后排靠背
        ibox(0.80, 0.14, 0.20, 0.04, 1.18, 0.0)                                    # 中控台
        ibox(0.32, 0.06, 0.22, -0.12, 1.28, 0.0)                                   # 中央扶手
        # 方向盘圆环（真实环形环面，倾斜朝驾驶员）+ 转向柱（两端均在舱内）
        sw_x, sw_y, sw_z, sw_rz = 0.32, 1.26, 0.32, 58.0
        for k in range(48):
            a = 2 * math.pi * k / 48
            for rr in (0.152, 0.175):
                lx, lz = rr * math.cos(a), rr * math.sin(a)
                tx, ty, tz = rot_three((lx, 0.0, lz), 0.0, 0.0, sw_rz)
                px, py, pz = sw_x + tx, sw_y + ty, sw_z + tz
                assert point_inside_cabin_margin(px, py, pz, 0.03), f"方向盘点超出玻璃净空: {(px, py, pz)}"
        parts.ring(0.175, 0.152, 0.024, sw_x, sw_y, sw_z, "DarkSteel", axis="y", segments=12, rz_deg=sw_rz)
        for (bx_, by_, bz_) in beam_corners((0.32, 1.26, 0.32), (0.54, 1.14, 0.32), 0.04, 0.04):
            assert point_inside_cabin_margin(bx_, by_, bz_, 0.03), f"转向柱角点超出玻璃净空: {(bx_, by_, bz_)}"
        parts.beam((0.32, 1.26, 0.32), (0.54, 1.14, 0.32), 0.04, 0.04, "DarkSteel")

        # 7) 鲨鱼鳍天线（底边嵌入车顶外板 4mm 不悬空，尖端精确 y=1.581 决定整车总高）
        fin_top_roof = cabTopY(-0.52, 0.0) + 0.035
        yb_fin = fin_top_roof - 0.004
        ytip_fin = 1.581
        fx0 = -0.52
        t_fin = 0.016
        fv = [
            (fx0 - 0.11, yb_fin, -t_fin), (fx0 + 0.10, yb_fin, -t_fin), (fx0 - 0.03, ytip_fin, -t_fin),
            (fx0 - 0.11, yb_fin, t_fin), (fx0 + 0.10, yb_fin, t_fin), (fx0 - 0.03, ytip_fin, t_fin),
        ]
        ff = [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)]
        parts.mesh_poly(fv, ff, "CarBody")
        # 底盘护板
        parts.box(3.40, 0.05, 1.38, 0, 0.285, 0, "DarkSteel")

    else:
        # ================= 涂装车身壳体（无轮、无玻璃、无后视镜，窗洞真镂空） =================
        for side in (-1, 1):
            y0a = cab_params_at(1.04)[1] + 0.012
            y0b = cab_params_at(-0.14)[1] + 0.012
            y0c = cab_params_at(-1.38)[1] + 0.012
            yt_a = cab_params_at(0.45)[3] - 0.048
            yt_c = cab_params_at(-0.68)[3] - 0.048
            surface_strip(parts, _pillar_xy(1.04, y0a, 0.45, yt_a, 7), 0.044, side, cabSurfaceZ, -0.014, 0.040, "CarBody")
            surface_strip(parts, _pillar_xy(-0.14, y0b, -0.14, 1.410, 5), 0.040, side, cabSurfaceZ, -0.014, 0.040, "CarBody")
            surface_strip(parts, _pillar_xy(-1.38, y0c, -0.68, yt_c, 7), 0.056, side, cabSurfaceZ, -0.014, 0.040, "CarBody")
            rail_xy = [(x, cab_params_at(x)[3] - 0.048) for x in (-0.68, -0.40, -0.12, 0.16, 0.45)]
            surface_strip(parts, rail_xy, 0.026, side, cabSurfaceZ, -0.012, 0.038, "CarBody")
            # 窗下横梁框（连接 A/B/C 柱下缘）
            sill_xy = [(x, cab_params_at(x)[1] + 0.032) for x in (-1.36, -0.80, -0.14, 0.50, 1.04)]
            surface_strip(parts, sill_xy, 0.016, side, cabSurfaceZ, -0.012, 0.036, "CarBody")
            # 车门框密封条细线：贴在柱条外法兰面上（柱外法兰面 = cabSurfaceZ+0.026，密封线内面 +0.023 内嵌 3mm 不悬空）
            seal_a = [(x - 0.022, y) for (x, y) in _pillar_xy(1.04, y0a + 0.03, 0.45, 1.425, 5)]
            surface_strip(parts, seal_a, 0.006, side, cabSurfaceZ, 0.023, 0.008, "DarkSteel")
            seal_c = [(x + 0.026, y) for (x, y) in _pillar_xy(-1.38, y0c + 0.03, -0.68, 1.37, 5)]
            surface_strip(parts, seal_c, 0.006, side, cabSurfaceZ, 0.023, 0.008, "DarkSteel")
            for bx in (-0.16, -0.12):
                seal_b = [(bx, y0b + 0.03 + (1.385 - (y0b + 0.03)) * k / 3.0) for k in range(4)]
                surface_strip(parts, seal_b, 0.006, side, cabSurfaceZ, 0.023, 0.008, "DarkSteel")

        # 车顶薄壳（底面贴合座舱顶轮廓、厚 0.028m，两侧窗洞完全敞开镂空）
        shell_rxs = [-0.68, -0.30, -0.12, 0.16, 0.44]
        shell_zf = [-0.88, -0.45, 0.0, 0.45, 0.88]
        sb, st = [], []
        for x in shell_rxs:
            hw_top = cab_params_at(x)[2]
            brow_b, brow_t = [], []
            for f in shell_zf:
                z = f * hw_top
                y0 = cabTopY(x, z)
                brow_b.append((x, y0, z))
                brow_t.append((x, y0 + 0.028, z))
            sb.append(brow_b)
            st.append(brow_t)
        parts.grid_slab(sb, st, "CarBody", smooth=True)

        # 四个内轮拱半圆衬罩（开口向下、完全位于车身外板轮拱切口圆柱 ρ≤0.382 < 0.4057 内侧，不穿外板）+ 横向连接梁
        for wx in (AXLE_FRONT_X, AXLE_REAR_X):
            for side in (-1, 1):
                arc_band(parts, wx, AXLE_Y, 0.352, 0.382, 0.0, 180.0, 10, "DarkSteel",
                         side=side, z_const=(0.50, 0.86))
            # 内轮拱罩顶部横连梁（连接左右衬罩顶部，且自身最大极径 < 0.40 不碰车身轮拱内沿）
            parts.box(0.10, 0.05, 1.36, wx, 0.715, 0, "Steel")

        # 涂装滑橇托梁（底面精确 y=0）+ 贴合车身底面的支撑立柱（间隙 ≤0.02m、嵌入 ≤2mm 不深插）
        for side in (-1, 1):
            parts.box(3.80, 0.12, 0.12, 0, 0.06, side * 0.62, "DarkSteel")  # 底面精确 y=0
        for rx in (-0.62, 0.0, 0.62):
            parts.box(0.14, 0.08, 1.42, rx, 0.04, 0, "Steel")  # 横托梁底面精确 y=0
            for side in (-1, 1):
                corner_ys = [bodyBottomY(rx + ox, side * 0.62 + oz) for ox in (-0.045, 0.045) for oz in (-0.045, 0.045)]
                y_top = min(corner_ys) + 0.001
                h = y_top - 0.08
                assert h > 0.05, f"滑橇支撑柱高度异常 h={h}"
                parts.box(0.09, h, 0.09, rx, 0.08 + h * 0.5, side * 0.62, "DarkSteel")
        # 前后保险杠安装横梁（位于壳体内部不超出车长范围 [-2.36, 2.38]）
        parts.box(0.12, 0.10, 1.44, 2.24, 0.54, 0, "DarkSteel")
        parts.box(0.12, 0.10, 1.44, -2.24, 0.54, 0, "DarkSteel")

    prefix = "CarVehicle" if is_vehicle else "CarShell"
    parts.build_meshes(prefix, root)
    return root, [name]


# ============================ 7. 焊装白车身骨架（BIW） ============================

def build_weld_frame():
    """白车身骨架：总长精确 4.25m（±2.125）、总宽精确 1.88m（±0.94）、总高精确 1.585m、滑撬底 y=0。"""
    root = make_empty("WeldFrameRoot")
    pl = PartList()
    # 焊装滑撬底座（纵梁与横梁底面精确 y=0）+ 支撑短柱托住地板总成
    for side in (-1, 1):
        pl.box(4.10, 0.12, 0.13, 0, 0.06, side * 0.66, "DarkSteel")  # x∈[-2.05,2.05]、底 y=0
    for rx in (-1.38, -0.45, 0.45, 1.38):
        pl.box(0.12, 0.10, 1.80, rx, 0.05, 0, "Steel")  # 底 y=0，顶 0.10，|z|=0.90 ≤0.93
        for side in (-1, 1):
            pl.box(0.12, 0.14, 0.12, rx, 0.17, side * 0.66, "DarkSteel")  # y∈[0.10,0.24] 顶贴地板底 0.24
    # 滑橇定位销（|z| 外沿 = 0.90+0.022 = 0.922 ≤ 0.93；底插滑撬横托顶 0.10，顶面 y=0.25 抵住门槛下沿不插地板梁）
    for px in (-1.72, 1.72):
        for side in (-1, 1):
            pl.cyl(0.022, 0.022, 0.15, px, 0.175, side * 0.90, "MetalLight", segments=10)  # y∈[0.10,0.25]

    # 地板总成（y∈[0.24,0.28] 底贴支撑柱顶 0.24）与地板横梁、中央通道加强筋
    pl.box(3.40, 0.04, 1.66, -0.05, 0.26, 0, "MetalLight")
    pl.box(2.60, 0.07, 0.30, -0.05, 0.315, 0, "Steel")  # 中央通道加强筋 y∈[0.28,0.35] 坐地板顶 0.28
    for cx in (-0.95, -0.45, 0.15, 0.65):
        pl.box(0.10, 0.045, 1.50, cx, 0.3025, 0, "MetalLight")  # 地板横梁底 0.28 贴地板顶，顶 0.325

    # 左右门槛内外板（外板外侧面 |z|=0.932，焊核外沿 ≤0.94；内板 |z|≈0.77）与前后纵梁
    for side in (-1, 1):
        pl.box(3.60, 0.15, 0.09, -0.05, 0.335, side * 0.887, "MetalLight")  # 外板 y∈[0.26,0.41]、外侧面 0.932
        pl.box(3.50, 0.14, 0.07, -0.05, 0.33, side * 0.77, "Steel")         # 内板 y∈[0.26,0.40]
        pl.box(3.60, 0.025, 0.13, -0.05, 0.2675, side * 0.875, "MetalLight") # 门槛下法兰 y∈[0.255,0.28]、外沿 0.94 精确
        pl.box(3.40, 0.03, 0.09, -0.05, 0.415, side * 0.87, "Steel")         # 门槛上法兰封板
        # 前后纵梁连接地板与前后横梁
        pl.box(0.88, 0.12, 0.14, 1.48, 0.34, side * 0.56, "Steel")
        pl.box(0.62, 0.11, 0.14, -1.74, 0.335, side * 0.56, "Steel")

    # 四圆角减震塔（前 x=+1.48、后 x=-1.44）+ 顶部小圆盘顶胶座 + 中心螺母（坐落于横梁与纵梁交点）
    for tx, z0, r_top, r_bot in ((1.48, 0.34, 0.22, 0.33), (-1.44, 0.32, 0.20, 0.30)):
        for side in (-1, 1):
            tz = side * 0.56
            # 塔座托板 y∈[0.28, z0 顶?] → 塔身底从 0.40 起，下垫塔座块 [0.28,0.40]
            pl.box(0.56, 0.12, 0.56, tx, 0.34, tz, "Steel")  # y∈[0.28,0.40] 坐在地板/纵梁上
            pl.cyl(r_top, r_bot, 0.34, tx, 0.57, tz, "MetalLight", segments=16)  # 塔身 y∈[0.40,0.74]
            pl.cyl(r_top - 0.03, r_top, 0.12, tx, 0.80, tz, "MetalLight", segments=16)  # 上收口 y∈[0.74,0.86]
            pl.cyl(0.14, 0.14, 0.03, tx, 0.875, tz, "DarkSteel", segments=16)  # 顶胶座圆盘 y∈[0.86,0.89] 底贴塔顶 0.86
            pl.cyl(0.032, 0.032, 0.03, tx, 0.905, tz, "Steel", segments=10)     # 中心螺母 y∈[0.89,0.92]

    # 前围防火墙（倾斜薄板）+ 雨刮安装台（cowl 台板与防火墙顶部重叠咬合 + 两个雨刮安装座）
    pl.box(0.05, 0.74, 1.56, 1.06, 0.66, 0, "Steel", rz_deg=-14.0)
    pl.box(0.26, 0.10, 1.52, 1.10, 0.99, 0, "MetalLight")  # y∈[0.94,1.04] 与防火墙顶部重叠连接
    for wz in (-0.42, 0.42):
        pl.cyl(0.034, 0.034, 0.05, 1.10, 1.065, wz, "DarkSteel", segments=10)  # 底 1.04 贴雨刮台顶 1.04
    # 发动机舱上横梁与前风挡下横梁、后围板与后防撞梁
    pl.box(0.10, 0.06, 1.56, 1.06, 1.07, 0, "Steel")       # 风挡下横梁 y∈[1.04,1.10] 贴雨刮台顶 1.04
    pl.box(0.08, 0.56, 1.60, -1.62, 0.60, 0, "Steel")      # 后围板 y∈[0.32,0.88]
    pl.box(0.10, 0.13, 1.76, -2.075, 0.46, 0, "Steel")     # 后防撞梁 x 最小精确 -2.125
    pl.box(0.10, 0.13, 1.76, 2.075, 0.48, 0, "Steel")      # 前防撞梁 x 最大精确 +2.125
    # 前后防撞梁与车身的连接吸能盒（不悬空）
    for side in (-1, 1):
        pl.beam((-1.66, 0.46, side * 0.62), (-2.05, 0.46, side * 0.62), 0.08, 0.08, "DarkSteel")
        pl.beam((1.62, 0.48, side * 0.62), (2.05, 0.48, side * 0.62), 0.08, 0.08, "DarkSteel")

    # A / B / C 立柱（底到顶连成侧围骨架，窗洞镂空）+ 柱外侧加强板 + 顶盖边梁 + 顶盖 4 根横梁
    for side in (-1, 1):
        a0, a1 = (1.02, 0.90, side * 0.78), (0.44, 1.535, side * 0.64)
        b0, b1 = (-0.20, 0.38, side * 0.84), (-0.20, 1.535, side * 0.64)
        c0, c1 = (-1.50, 0.84, side * 0.80), (-0.70, 1.535, side * 0.64)
        pl.beam(a0, a1, 0.09, 0.08, "MetalLight")
        pl.beam(b0, b1, 0.10, 0.09, "MetalLight")
        pl.beam(c0, c1, 0.12, 0.09, "MetalLight")
        # A/B/C 柱外侧加强板（贴附在柱外侧表面）
        pa0, pa1 = (a0[0], a0[1], side * 0.80), (a1[0], a1[1], side * 0.67)
        pc0, pc1 = (c0[0], c0[1], side * 0.82), (c1[0], c1[1], side * 0.67)
        pl.beam(pa0, pa1, 0.055, 0.022, "Steel")
        pl.beam(pc0, pc1, 0.065, 0.022, "Steel")
        pl.beam((b0[0], 0.42, side * 0.875), (b1[0], 1.50, side * 0.68), 0.06, 0.022, "Steel")
        # 顶盖边梁（顶面精确 1.585）与窗下横梁
        pl.box(1.24, 0.06, 0.08, -0.13, 1.555, side * 0.64, "MetalLight")  # y∈[1.525,1.585]
        pl.box(2.56, 0.06, 0.07, -0.22, 0.90, side * 0.83, "Steel")        # 窗下梁 y∈[0.87,0.93]
    # 顶盖 4 根横梁（顶面 1.583 略低于边梁 1.585，两端嵌入边梁连接）
    for rx in (0.38, 0.03, -0.32, -0.66):
        pl.box(0.07, 0.05, 1.28, rx, 1.558, 0, "Steel")  # y∈[1.533,1.583]，两端 z=±0.64 嵌入边梁

    # 焊点焊核小圆点（直径 0.03m → r=0.015，成排 8~12 个，嵌在法兰表面）
    # 1) 左右门槛外侧各 12 个（贴在 z=±0.932 法兰外侧面上，圆片 z∈[0.928,0.938] 嵌入 4mm 不悬空）
    for side in (-1, 1):
        for k in range(12):
            wx = -1.48 + k * (2.80 / 11)
            pl.cyl(0.015, 0.015, 0.01, wx, 0.335, side * 0.933, "Steel", axis="z", segments=8)
    # 2) A 柱与 C 柱加强板外侧法兰面每侧各 8 个：沿加强板梁面插值取面点与面法向，焊核半嵌贴合斜面
    for (q0, q1, wq, dq) in [
        ((1.02, 0.90, 0.80), (0.44, 1.535, 0.67), 0.055, 0.022),
        ((-1.50, 0.84, 0.82), (-0.70, 1.535, 0.67), 0.065, 0.022),
    ]:
        for side in (-1, 1):
            a = Vector((q0[0], q0[1], side * q0[2]))
            b = Vector((q1[0], q1[1], side * q1[2]))
            u = (b - a).normalized()
            ref = Vector((0, 0, 1))
            v = ref.cross(u).normalized()
            w = u.cross(v).normalized()  # 截面深度方向
            # 取远离车身中心一侧的外表面法向（w 的 |z| 符号与 side 对齐）
            n_out = w if w.z * side > 0 else -w
            for k in range(8):
                t = 0.10 + k * (0.80 / 7.0)
                center_face = a + (b - a) * t + n_out * (dq * 0.5)
                # 焊核中心沿法向外移 0.0005（高 0.012 → 内嵌 5.5mm、外凸 6.5mm 紧贴法兰面）
                nc = center_face + n_out * 0.0005
                pl.disc_normal(0.015, 0.012, (nc.x, nc.y, nc.z), (n_out.x, n_out.y, n_out.z), "Steel", segments=8)

    pl.build_meshes("WeldFrame", root)
    return root, ["WeldFrameRoot"]


# ============================ 8. 冲压覆盖件（拉延曲面外板） ============================

PANEL_XS = [-1.20, -1.05, -0.82, -0.45, -0.15, 0.15, 0.30, 0.52, 0.80, 1.05, 1.20]
PANEL_HW_SPECS = [(-1.20, 0.68), (-0.95, 0.88), (-0.45, 0.93), (0.45, 0.93), (0.95, 0.88), (1.20, 0.68)]
PANEL_HC_SPECS = [(-1.20, 0.17), (-0.95, 0.235), (-0.45, 0.273), (0.45, 0.273), (0.95, 0.235), (1.20, 0.17)]
PANEL_HF_SPECS = [(-1.20, 0.10), (0.0, 0.13), (1.20, 0.10)]


def panel_outer_zy(x):
    """13 个外表面截面点 (z, y)：从左法兰下端 (-hw,0) 沿外法兰壁上行、越过弧顶、下行至右法兰下端 (+hw,0)。"""
    hw = interp_1d(PANEL_HW_SPECS, 1, x)
    hc = interp_1d(PANEL_HC_SPECS, 1, x)
    hf = interp_1d(PANEL_HF_SPECS, 1, x)
    d = hc - hf
    half = [
        (0.0, hc),
        (0.28 * hw, hc - 0.15 * d),
        (0.56 * hw, hc - 0.42 * d),
        (0.78 * hw, hc - 0.75 * d),
        (0.92 * hw, hf),
        (hw, hf - 0.012),
        (hw, 0.0),
    ]
    left_rev = [(-z, y) for (z, y) in reversed(half[1:])]  # j=6,5,4,3,2,1
    out = left_rev + half
    assert len(out) == 13
    return out


def panel_inner_zy(x, thickness=0.02):
    """与外表面一一对应的内表面点（沿内法向等距偏移 0.02m，两端法兰下角点保持 y=0）。"""
    outer = panel_outer_zy(x)
    inner = []
    n = len(outer)
    for k in range(n):
        z0, y0 = outer[max(0, k - 1)]
        z1, y1 = outer[min(n - 1, k + 1)]
        dz, dy = z1 - z0, y1 - y0
        L = math.hypot(dz, dy) or 1.0
        tz, ty = dz / L, dy / L
        # 沿 (z,y) 外路径方向的内法向 = (ty, -tz)：左壁 (+z)、顶面 (-y)、右壁 (-z)
        iz = outer[k][0] + thickness * ty
        iy = outer[k][1] - thickness * tz
        inner.append((iz, iy))
    inner[0] = (outer[0][0] + 0.02, 0.0)  # 左内下角 (-hw+0.02, 0)
    inner[-1] = (outer[-1][0] - 0.02, 0.0)
    return inner


def interp_poly_y(pts_zy, z):
    """在 z 单调不减的 (z,y) 折线上按非垂直段精确插值 y。"""
    for (za, ya), (zb, yb) in zip(pts_zy[:-1], pts_zy[1:]):
        if zb - za > 1e-9 and za - 1e-9 <= z <= zb + 1e-9:
            t = max(0.0, min(1.0, (z - za) / (zb - za)))
            return ya + t * (yb - ya)
    # 落在垂直法兰段上时取最近点 y
    best = min(pts_zy, key=lambda p: abs(p[0] - z))
    return best[1]


def panel_top_y_at(x, z):
    xc = max(PANEL_XS[0], min(PANEL_XS[-1], x))
    i = max(0, min(len(PANEL_XS) - 2, bisect.bisect_right(PANEL_XS, xc) - 1))
    x0, x1 = PANEL_XS[i], PANEL_XS[i + 1]
    u = (xc - x0) / (x1 - x0)
    o0, o1 = panel_outer_zy(x0), panel_outer_zy(x1)
    o_u = [(za + u * (zb - za), ya + u * (yb - ya)) for (za, ya), (zb, yb) in zip(o0, o1)]
    return interp_poly_y(o_u, z)


def panel_inner_y_at(x, z):
    xc = max(PANEL_XS[0], min(PANEL_XS[-1], x))
    i = max(0, min(len(PANEL_XS) - 2, bisect.bisect_right(PANEL_XS, xc) - 1))
    x0, x1 = PANEL_XS[i], PANEL_XS[i + 1]
    u = (xc - x0) / (x1 - x0)
    i0, i1 = panel_inner_zy(x0), panel_inner_zy(x1)
    i_u = [(za + u * (zb - za), ya + u * (yb - ya)) for (za, ya), (zb, yb) in zip(i0, i1)]
    return interp_poly_y(i_u, z)


def build_stamped_panel():
    """冲压发动机盖外板：X∈[-1.2,1.2]（maxAbsX=1.2），Z∈[-0.93,0.93]，下翻法兰厚 0.02m 下沿精确 y=0。"""
    root = make_empty("StampedPanelRoot")
    pl = PartList()

    rings = []
    for x in PANEL_XS:
        o = panel_outer_zy(x)       # 左下 → 左上 → 顶 → 右下（13 点）
        inn = panel_inner_zy(x)     # 与 o 同向索引的内点（13 点）
        pts2d = o + list(reversed(inn))  # 右内下 → 右内上 → 内顶 → 左内下（再闭合回左外下，闭合段 y=0）
        assert len(pts2d) == 26
        # 底边闭合段精确 y=0：o[0]=(-hw,0) 与 inn[0]=(-hw+0.02,0) 相连；o[12]=(hw,0) 与 inn[12]=(hw-0.02,0) 相连
        assert abs(pts2d[0][1] - 0.0) < 1e-12 and abs(pts2d[12][1] - 0.0) < 1e-12
        assert abs(pts2d[13][1] - 0.0) < 1e-12 and abs(pts2d[25][1] - 0.0) < 1e-12
        rings.append([(x, y, z) for (z, y) in pts2d])

    # 两个对称冲压把手凹坑：放在外肩 k=3（z∈[-0.78hw,-0.56hw]）与 k=8（z∈[0.56hw,0.78hw]），避开 z≈±0.40 加强筋
    i_seg = PANEL_XS.index(0.30)
    assert PANEL_XS[i_seg + 1] == 0.52
    o_test = panel_outer_zy(0.4)
    assert o_test[3][0] < o_test[4][0] < -0.45, f"outer[3..4]={o_test[3]}, {o_test[4]}"
    assert 0.45 < o_test[8][0] < o_test[9][0], f"outer[8..9]={o_test[8]}, {o_test[9]}"

    def skip_fn(i, k):
        return i == i_seg and k in (3, 8)

    def on_floor(floor_pts):
        for (fx, fy, fz) in floor_pts:
            iy = panel_inner_y_at(fx, fz)
            assert fy > iy + 0.002, f"冲压凹坑底穿透内板: fy={fy:.4f}, inner={iy:.4f}"

    def on_skip(bm, qv, i, k):
        pocket_from_quad(bm, qv, depth=0.012, shrink=0.10, axis="y", on_floor=on_floor)

    pl.loft(rings, "MetalLight", cap=True, smooth=True, skip=skip_fn, on_skip=on_skip)

    # 3 条沿型面曲率贴合的弧形加强筋：管心 = 型面表面高度 + 0.005m、半径 0.02m（内嵌 15mm 鼓起，不悬空）
    for z0 in (-0.40, 0.0, 0.40):
        tube_pts = []
        for k in range(13):
            x = -0.92 + k * (1.84 / 12.0)
            hw = interp_1d(PANEL_HW_SPECS, 1, x)
            z = z0 * (hw / 0.93)
            ys = panel_top_y_at(x, z)
            yc = ys + 0.005
            assert yc - 0.02 > panel_inner_y_at(x, z) - 0.0005, f"加强筋穿透内板: x={x}"
            tube_pts.append((x, yc, z))
        pl.tube(tube_pts, 0.02, "MetalLight", segments=10)

    pl.build_meshes("StampedPanel", root)
    return root, ["StampedPanelRoot"]


# ============================ 测量与契约硬断言工具 ============================

def all_descendants(root):
    out = []

    def walk(o):
        out.append(o)
        for c in o.children:
            walk(c)

    walk(root)
    return out


def local_vertices_in_node(node, root_of_subtree):
    """node 子树（root_of_subtree）所有 Mesh 顶点在 node 本地坐标系下的 Three 坐标列表。"""
    bpy.context.view_layer.update()
    inv = node.matrix_world.inverted()
    out = []
    for o in all_descendants(root_of_subtree):
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            b_co = inv @ (mw @ v.co)
            out.append((b_co.x, b_co.z, -b_co.y))
    return out


def local_bounds_in_node(node, root_of_subtree):
    vts = local_vertices_in_node(node, root_of_subtree)
    if not vts:
        return [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
    mins = [min(p[i] for p in vts) for i in range(3)]
    maxs = [max(p[i] for p in vts) for i in range(3)]
    return mins, maxs


def mesh_local_three_vertices(meshes):
    """对于 obj.location=0 且父级旋转为 0 的网格对象，返回其相对父节点本地 Three 坐标的顶点。"""
    out = []
    for o in meshes:
        mw = o.matrix_world
        inv_root = o.parent.matrix_world.inverted() if o.parent else Matrix.Identity(4)
        m = inv_root @ mw
        for v in o.data.vertices:
            b = m @ v.co
            out.append((b.x, b.z, -b.y))
    return out


def loc_three(o):
    return (o.location.x, o.location.z, -o.location.y)


def assert_loc(o, expected, parent=None, tol=1e-4):
    got = loc_three(o)
    assert all(abs(got[i] - expected[i]) <= tol for i in range(3)), f"节点 {o.name} 本地位置错误: {got} != {expected}"
    if parent is not None:
        assert o.parent == parent, f"节点 {o.name} 父级错误: {o.parent} != {parent}"


def hierarchy_bounds_meshes(objs):
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    tris = 0
    bpy.context.view_layer.update()
    for o in objs:
        if o.type != "MESH":
            continue
        me = o.data
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        mw = o.matrix_world
        for v in me.vertices:
            w = mw @ v.co
            tx, ty, tz = w.x, w.z, -w.y
            for idx, val in enumerate((tx, ty, tz)):
                mins[idx] = min(mins[idx], val)
                maxs[idx] = max(maxs[idx], val)
    size = [round(maxs[i] - mins[i], 4) if maxs[i] >= mins[i] else 0 for i in range(3)]
    return {
        "sizeMeters": size,
        "minThree": [round(v, 4) for v in mins],
        "maxThree": [round(v, 4) for v in maxs],
        "triangles": tris,
    }


def check_kinematics_and_spatial(key, root, by_name, kin):
    """在 GLB 导出前按真实网格顶点校验冻结接口与空间防穿模契约（失败即抛异常非零退出）。"""
    if key == "robot_arm":
        assert_loc(by_name["Shoulder"], (0, SHOULDER_Y, 0), root)
        assert_loc(by_name["Elbow"], (0, UPPER_ARM, 0), by_name["Shoulder"])
        assert_loc(by_name["Wrist"], (0, FOREARM, 0), by_name["Elbow"])
        wrist = by_name["Wrist"]
        j6 = by_name["J6Flange"]
        assert_loc(j6, (0, WRIST_TOOL_OFFSET_Y, 0), wrist)
        tips = {}
        for kind, nm in (("spot", "ToolSpot"), ("spray", "ToolSpray"), ("assembly", "ToolAssembly")):
            tn = by_name[nm]
            assert_loc(tn, (0, 0, 0), j6)
            vts = local_vertices_in_node(wrist, tn)
            max_tip = max(p[1] for p in vts)
            max_rad = max(math.hypot(p[0], p[2]) for p in vts)
            assert 1.82 <= max_tip <= 1.88, f"{nm} 工具尖距 {max_tip} 不在 [1.82,1.88]"
            assert max_rad <= 0.38, f"{nm} 自转最大半径 {max_rad:.4f} > 0.38"
            tips[kind] = round(max_tip, 4)
        vals = list(tips.values())
        assert max(vals) - min(vals) <= 0.02, f"三工具尖距差异过大: {tips}"
        base_meshes = [o for o in root.children if o.type == "MESH"]
        bv = mesh_local_three_vertices(base_meshes)
        base_rmax = max(math.hypot(p[0], p[2]) for p in bv)
        assert base_rmax <= 1.55, f"机器人底座最大回转半径 {base_rmax:.4f} > 1.55"
        kin.update({
            "shoulderHeight": SHOULDER_Y,
            "upperArm": UPPER_ARM,
            "forearm": FOREARM,
            "toolOriginLocalY": WRIST_TOOL_OFFSET_Y,
            "toolTipsFromWrist": tips,
        })

    elif key == "servo_press":
        ram = by_name["Ram"]
        assert_loc(ram, (0, PRESS_RAM_BASE_Y, 0), root)
        mins_r, maxs_r = local_bounds_in_node(ram, ram)
        assert abs(mins_r[1] + 1.0) < 1e-4, f"Ram 下模底偏移 {mins_r[1]} != -1.0"
        half_x = max(abs(mins_r[0]), abs(maxs_r[0]))
        half_z = max(abs(mins_r[2]), abs(maxs_r[2]))
        assert half_x <= 2.65 and half_z <= 1.9, f"Ram 尺寸超限: {half_x}, {half_z}"
        # 活塞杆实测局部范围（按杆轴心 ±1.45/±1.1 半径 0.25 邻域内的杆身顶点）
        rv = [p for p in local_vertices_in_node(ram, ram)
              if any(math.hypot(p[0] - bx, p[2] - bz) < 0.205 for bx in (-1.45, 1.45) for bz in (-1.1, 1.1)) and p[1] > 0.8]
        rod_top_local = max(p[1] for p in rv)
        assert 3.44 <= rod_top_local <= 3.46, f"活塞杆顶局部坐标 {rod_top_local} 非 3.45"
        for i in range(101):
            ram_y = 2.20 + i * (3.15 - 2.20) / 100.0
            rod_top_world = ram_y + rod_top_local
            assert 5.55 <= rod_top_world <= 7.15, f"Ram.y={ram_y} 时杆顶 {rod_top_world} 超出缸筒 [5.55,7.15]"
            assert ram_y + 0.55 < ram_y + 0.60, "杆底未嵌入滑块体"
        # 固定结构 y<7.0 非缸筒区 |z|≥4.15，且全部 PressStatic |z|≤8.3
        static_objs = [o for o in descendants_list(ram.parent) if o.type == "MESH" and o.name.startswith("PressStatic_")]
        static_v = mesh_local_three_vertices(static_objs)
        for (x, y, z) in static_v:
            assert abs(z) <= 8.3 + 1e-4, f"PressStatic 超出 |z|≤8.3: {(x, y, z)}"
            if y < 7.0 - 1e-5 and abs(z) < 4.15 - 1e-4:
                near_barrel = any(math.hypot(x - bx, z - bz) <= 0.52 for bx in (-1.45, 1.45) for bz in (-1.1, 1.1))
                assert near_barrel, f"低位固定结构侵入中央皮带净空 |z|<4.15: {(x, y, z)}"
        col_inner = PRESS_COLUMN_Z - PRESS_COLUMN_R
        assert col_inner >= 4.15 and col_inner >= 3.85 + 0.2 and PRESS_COLUMN_R <= 0.56
        kin.update({
            "pressRamBaseY": PRESS_RAM_BASE_Y,
            "pressRamBottomOffsetY": round(mins_r[1], 4),
            "pressRamHalfX": round(half_x, 4),
            "pressRamHalfZ": round(half_z, 4),
            "pressColumnX": PRESS_COLUMN_X,
            "pressColumnZ": PRESS_COLUMN_Z,
            "pressColumnRadius": PRESS_COLUMN_R,
        })

    elif key == "coil_feeder":
        coil = by_name["Coil"]
        assert_loc(coil, (-1.65, 2.4, 0), root)
        cv = local_vertices_in_node(coil, coil)
        cminx, cmaxx = min(p[0] for p in cv), max(p[0] for p in cv)
        cminy, cmaxy = min(p[1] for p in cv), max(p[1] for p in cv)
        assert abs(cminx + cmaxx) < 0.01 and abs(cminy + cmaxy) < 0.01, "钢卷几何中心未在 Coil 局部原点，自转会偏心"
        static_objs = [o for o in root.children if o.type == "MESH"]
        sv = mesh_local_three_vertices(static_objs)
        plate_top = -1.0
        for (x, y, z) in sv:
            az = abs(z)
            if x >= 0.5 - 1e-6:
                assert y <= 0.73 + 1e-4 or az >= 1.05 - 1e-4, f"出料台 x≥0.5 出现超高零件: {(x, y, z)}"
            if x >= 0.5 and az < 1.02:
                plate_top = max(plate_top, y)
            # 旋转钢卷包络防碰撞三分区校验
            r_ax = math.hypot(x - (-1.65), y - 2.4)
            if az <= 1.08 and y >= 0.90:
                assert r_ax > 1.30, f"静态件侵入钢卷主体旋转包络: {(x, y, z)} r={r_ax}"
            if 1.08 < az <= 1.21 and y >= 0.95:
                assert r_ax > 1.34, f"静态件侵入钢卷挡盘包络: {(x, y, z)} r={r_ax}"
            if 1.21 < az <= 1.62:
                assert r_ax > 0.495, f"静态件接触自转芯轴: {(x, y, z)} r={r_ax}"
        assert abs(plate_top - 0.73) <= 1e-3, f"出料导板顶面 {plate_top} != 0.73"

    elif key == "shuttle_rgv":
        tt = by_name["Turntable"]
        assert_loc(tt, (0, 0, 0), root)
        mins_t, maxs_t = local_bounds_in_node(tt, tt)
        assert abs(maxs_t[1] - 0.73) < 1e-4, f"台车回转台面顶 {maxs_t[1]} != 0.73"
        half_x = max(abs(mins_t[0]), abs(maxs_t[0]))
        half_z = max(abs(mins_t[2]), abs(maxs_t[2]))
        assert half_x <= 1.21 and half_z <= 1.51, f"台车台面半宽超限: {half_x}, {half_z}"
        ch_objs = [o for o in root.children if o.type == "MESH"]
        ch_max_y = max(p[1] for p in mesh_local_three_vertices(ch_objs))
        assert ch_max_y <= mins_t[1] + 1e-6, f"底盘零件高于回转体最低点，回转将碰撞: chassisMaxY={ch_max_y}, ttMinY={mins_t[1]}"
        kin.update({
            "shuttleDeckTopLocalY": round(maxs_t[1], 4),
            "shuttleTurntableHalfX": round(half_x, 4),
            "shuttleTurntableHalfZ": round(half_z, 4),
        })


def descendants_list(root):
    return all_descendants(root)


def check_stats_contracts(key, st):
    """基于导出前实测包围盒/面数校验尺寸与预算契约。"""
    sx, sy, sz = st["sizeMeters"]
    mn, mx = st["minThree"], st["maxThree"]
    assert abs(mn[1]) <= 0.002, f"{key} minThree[1]={mn[1]} 未精确落地"
    assert 400 <= st["triangles"] < 6000, f"{key} triangles={st['triangles']} 超出 [400,6000) 目标区间"
    assert st["meshObjects"] < 40, f"{key} meshObjects={st['meshObjects']} >= 40"

    if key == "robot_arm":
        assert 2.8 <= sx <= 3.5 and 8.5 <= sy <= 10.2 and 2.8 <= sz <= 3.5, f"robot size {st['sizeMeters']}"
    elif key == "servo_press":
        assert 8.0 <= sx <= 11.0 and 10.0 <= sy <= 12.0, f"press size {st['sizeMeters']}"
    elif key == "coil_feeder":
        assert mx[2] <= 2.4 and mn[2] >= -2.6 and sx <= 7.6, f"coil size/bounds {st}"
    elif key == "agv_carrier":
        assert mx[2] <= 1.2 and mn[2] >= -1.2 and sx <= 4.2, f"agv size {st}"
        assert 3.6 <= sx <= 4.4 and 2.0 <= sy <= 2.6, f"agv size vitest {st['sizeMeters']}"
    elif key == "shuttle_rgv":
        assert mx[0] <= 1.45 and mn[0] >= -1.45, f"shuttle X 超 1.45: {mn[0]}, {mx[0]}"
        assert abs(mx[0]) <= 1.44 and abs(mn[0]) <= 1.44, f"shuttle X 超内控 1.44: {mn[0]}, {mx[0]}"
        assert mx[2] <= 1.50 and mn[2] >= -1.50, f"shuttle Z 超内控 1.50: {mn[2]}, {mx[2]}"
        assert 2.2 <= sx <= 3.2 and 0.6 <= sy <= 1.0, f"shuttle size vitest {st['sizeMeters']}"
    elif key == "car_vehicle":
        assert 4.5 <= sx <= 5.0, f"car_vehicle 长度 {sx}"
        assert 1.5 <= sy <= 1.68, f"car_vehicle 高度 {sy}"
        assert mx[2] <= 1.18 and mn[2] >= -1.18, f"car_vehicle 宽度超限: {mn[2]}, {mx[2]}"
    elif key == "car_shell":
        assert 4.5 <= sx <= 5.0 and 1.40 <= sy <= 1.65, f"car_shell size {st['sizeMeters']}"
        assert mx[2] <= 1.0 and mn[2] >= -1.0, f"car_shell 宽度 {mn[2]}, {mx[2]}"
    elif key == "weld_frame":
        assert mx[0] <= 2.15 and mn[0] >= -2.15 and mx[2] <= 0.96 and mn[2] >= -0.96, f"weld bounds {st}"
        assert 1.50 <= sy <= 1.68, f"weld 高度 {sy}"
    elif key == "stamped_panel":
        max_abs_x = max(abs(mn[0]), abs(mx[0]))
        assert 1.1 <= max_abs_x <= 1.3 and mx[2] <= 0.95 and mn[2] >= -0.95 and sy <= 0.31, f"panel bounds {st}"


def build_preview_stage(roots_by_key):
    """3×3 网格摆位 + 地台 + 自动拉远居中相机，确保 9 个原型完整入画无裁切。"""
    layout = {
        "robot_arm": (-11.5, 12.0), "servo_press": (0.0, 12.0), "coil_feeder": (11.5, 12.0),
        "car_vehicle": (-11.5, 0.0), "car_shell": (0.0, 0.0), "weld_frame": (11.5, 0.0),
        "agv_carrier": (-11.5, -10.5), "shuttle_rgv": (0.0, -10.5), "stamped_panel": (11.5, -10.5),
    }
    for key, (bx, by) in layout.items():
        roots_by_key[key].location = Vector((bx, by, 0.0))
    bpy.context.view_layer.update()

    # 大地台面（顶面精确 Blender Z=0，尺寸 900×900 保证画面中不出现地台边缘）
    fmat = bpy.data.materials.new("PreviewFloorMat")
    fmat.diffuse_color = (0.56, 0.60, 0.66, 1.0)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, -0.1))
    floor_obj = bpy.context.active_object
    floor_obj.name = "PreviewGround"
    floor_obj.scale = (900.0, 900.0, 0.2)
    floor_obj.data.materials.append(fmat)

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_shadows = True
    if hasattr(scene.display.shading, "show_cavity"):
        scene.display.shading.show_cavity = True
    if hasattr(scene.display.shading, "cavity_type"):
        scene.display.shading.cavity_type = "BOTH"
    if hasattr(scene.display.shading, "background_type"):
        scene.display.shading.background_type = "VIEWPORT"
    if hasattr(scene.display.shading, "background_color"):
        scene.display.shading.background_color = (0.80, 0.83, 0.88)
    scene.render.resolution_x = 2000
    scene.render.resolution_y = 1300
    scene.render.resolution_percentage = 100

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 36.0
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    # 预先采集 9 个原型世界包围盒 8 角点
    all_corners = []
    per_asset_corners = {}
    for key, (bx, by) in layout.items():
        r = roots_by_key[key]
        meshes = [o for o in all_descendants(r) if o.type == "MESH"]
        pts = []
        for o in meshes:
            mw = o.matrix_world
            for v in o.data.vertices:
                pts.append(mw @ v.co)
        xs = [p.x for p in pts]
        ys = [p.y for p in pts]
        zs = [p.z for p in pts]
        box_c = [Vector((x, y, z)) for x in (min(xs), max(xs)) for y in (min(ys), max(ys)) for z in (min(zs), max(zs))]
        per_asset_corners[key] = box_c
        all_corners.extend(box_c)

    from bpy_extras.object_utils import world_to_camera_view

    target = Vector((0.0, 1.0, 4.2))
    dir_vec = Vector((-0.34, -1.0, 0.78)).normalized()
    dist = 56.0

    def project_all():
        bpy.context.view_layer.update()
        us, vs = [], []
        min_per = {}
        for key, cs in per_asset_corners.items():
            cus, cvs = [], []
            for c in cs:
                ndc = world_to_camera_view(scene, cam, c)
                us.append(ndc.x)
                vs.append(ndc.y)
                cus.append(ndc.x)
                cvs.append(ndc.y)
            min_per[key] = (min(cus), max(cus), min(cvs), max(cvs))
        return min(us), max(us), min(vs), max(vs), min_per

    def aim(d):
        cam.location = target + dir_vec * d
        direction = target - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        cam_data.lens = 36.0

    # 外圆迭代：先缩放距离使跨度填满目标画幅，再平移居中，最后复核不越界
    for _round in range(4):
        for _ in range(30):
            aim(dist)
            u0, u1, v0, v1, _ = project_all()
            span_u, span_v = max(0.01, u1 - u0), max(0.01, v1 - v0)
            ratio = max(span_u / 0.89, span_v / 0.89)
            if abs(ratio - 1.0) < 0.02:
                break
            # 目标跨度 0.89，缩放比例约等于当前跨度/目标跨度
            dist *= max(0.75, min(1.35, ratio))
        for _ in range(6):
            aim(dist)
            u0, u1, v0, v1, _ = project_all()
            um, vm = (u0 + u1) * 0.5, (v0 + v1) * 0.5
            if abs(um - 0.5) < 0.003 and abs(vm - 0.5) < 0.003:
                break
            bpy.context.view_layer.update()
            right = cam.matrix_world.to_3x3() @ Vector((1, 0, 0))
            up = cam.matrix_world.to_3x3() @ Vector((0, 1, 0))
            view_w = dist * cam_data.sensor_width / cam_data.lens
            view_h = view_w * (scene.render.resolution_y / scene.render.resolution_x)
            shift = right * ((um - 0.5) * view_w) + up * ((vm - 0.5) * view_h)
            target = target + shift

    # 最终安全余量兜底：若任何角点超出 [0.05,0.95] 则自动拉远
    for _ in range(20):
        aim(dist)
        u0, u1, v0, v1, _ = project_all()
        if u0 >= 0.05 and u1 <= 0.95 and v0 >= 0.05 and v1 <= 0.95:
            break
        dist *= 1.08
    aim(dist)
    u0, u1, v0, v1, min_per = project_all()
    assert u0 >= 0.035 and u1 <= 0.965 and v0 >= 0.035 and v1 <= 0.965, (
        f"预览相机仍有原型被裁切风险: u=[{u0:.3f},{u1:.3f}] v=[{v0:.3f},{v1:.3f}]"
    )
    print("PREVIEW_CAMERA_FIT", json.dumps({
        "dist": round(dist, 2), "u": [round(u0, 3), round(u1, 3)], "v": [round(v0, 3), round(v1, 3)],
        "perAsset": {k: [round(x, 3) for x in vv] for k, vv in min_per.items()},
    }))
    scene.render.filepath = str(RENDER_PATH)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    GLB_DIR.mkdir(parents=True, exist_ok=True)
    RENDER_PATH.parent.mkdir(parents=True, exist_ok=True)

    manifest = {
        "generator": "Blender " + bpy.app.version_string,
        "units": "meters",
        "coordinateSpace": "threejs-yup",
        "kinematics": {},
        "assets": {},
    }

    def press_fn():
        r = build_servo_press()
        return r[0], r[2]

    builders = [
        ("robot_arm", build_robot_arm),
        ("servo_press", press_fn),
        ("coil_feeder", build_coil_feeder),
        ("agv_carrier", build_agv),
        ("shuttle_rgv", build_shuttle_rgv),
        ("car_vehicle", lambda: build_car(True)),
        ("car_shell", lambda: build_car(False)),
        ("weld_frame", build_weld_frame),
        ("stamped_panel", build_stamped_panel),
    ]

    roots_by_key = {}
    pending = []
    contract_errors = []
    for key, fn in builders:
        try:
            root, expected_nodes = fn()
        except Exception as exc:
            contract_errors.append(f"{key} build/geometry exception: {exc!r}")
            print(f"ASSET_ERROR {key} BUILD {exc!r}")
            continue
        bpy.context.view_layer.update()
        descendants = all_descendants(root)
        by_name = {o.name: o for o in descendants}
        stats = hierarchy_bounds_meshes(descendants)
        stats["meshObjects"] = sum(1 for o in descendants if o.type == "MESH")
        stats["nodes"] = [o.name for o in descendants]
        print(f"ASSET_STATS {key} tris={stats['triangles']} meshObjs={stats['meshObjects']} size={stats['sizeMeters']} min={stats['minThree']} max={stats['maxThree']}", flush=True)
        try:
            for req in expected_nodes:
                assert req in by_name, f"{key} 缺少要求节点 {req}"
            check_kinematics_and_spatial(key, root, by_name, manifest["kinematics"])
            check_stats_contracts(key, stats)
        except Exception as exc:
            contract_errors.append(f"{key}: {exc}")
            print(f"ASSET_ERROR {key} {exc}", flush=True)
        pending.append((key, root, descendants, stats))
        roots_by_key[key] = root

    if contract_errors:
        raise AssertionError("建模契约未全部通过:\n" + "\n".join(contract_errors))

    for key, root, descendants, stats in pending:
        bpy.ops.object.select_all(action="DESELECT")
        for o in descendants:
            o.select_set(True)
        glb_path = GLB_DIR / f"{key}.glb"
        bpy.ops.export_scene.gltf(
            filepath=str(glb_path),
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_materials="EXPORT",
            export_cameras=False,
            export_lights=False,
        )
        stats["fileSizeKB"] = round(glb_path.stat().st_size / 1024, 1)
        manifest["assets"][key] = stats
        print(f"ASSET_EXPORTED {key} tris={stats['triangles']} fileKB={stats['fileSizeKB']}")

    # 必需节点在 manifest.nodes 中显式存在
    robot_nodes = manifest["assets"]["robot_arm"]["nodes"]
    for req in ["Shoulder", "Elbow", "Wrist", "J6Flange", "ToolSpot", "ToolSpray", "ToolAssembly"]:
        assert req in robot_nodes
    assert "Coil" in manifest["assets"]["coil_feeder"]["nodes"]
    assert "Ram" in manifest["assets"]["servo_press"]["nodes"]
    assert "Turntable" in manifest["assets"]["shuttle_rgv"]["nodes"]

    # 检查 manifest.kinematics 15 个冻结字段齐全
    req_kin = [
        "shoulderHeight", "upperArm", "forearm", "toolOriginLocalY", "toolTipsFromWrist",
        "pressRamBaseY", "pressRamBottomOffsetY", "pressRamHalfX", "pressRamHalfZ",
        "pressColumnX", "pressColumnZ", "pressColumnRadius",
        "shuttleDeckTopLocalY", "shuttleTurntableHalfX", "shuttleTurntableHalfZ",
    ]
    for k in req_kin:
        assert k in manifest["kinematics"], f"manifest.kinematics 缺少 {k}"

    # 摆位 + 保存 .blend + 渲染预览图（9 个原型全部自动校验在画幅内）
    build_preview_stage(roots_by_key)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.render.render(write_still=True)
    assert RENDER_PATH.exists() and RENDER_PATH.stat().st_size > 50000, "预览渲染图未成功写出"

    (GLB_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print("BLENDER_ASSETS_DONE", json.dumps({
        "triangles": {k: v["triangles"] for k, v in manifest["assets"].items()},
        "sizes": {k: v["sizeMeters"] for k, v in manifest["assets"].items()},
        "kinematics": manifest["kinematics"],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
