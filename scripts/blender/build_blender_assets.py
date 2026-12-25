"""用 Blender 构建 1:1 汽车工厂高精度模型原型并导出 GLB 资产 + .blend 源文件 + 运动学参数清单。

运行（Blender 5.x，后台模式，--python-exit-code 1 确保脚本异常即非零退出）：
  E:/Blabder/blender.exe -b --python-exit-code 1 --python scripts/blender/build_blender_assets.py

坐标契约（与 Three.js 完全一致，单位：米）：
  Three.js 坐标 (x, y, z) → Blender 坐标 (x, -z, y)；导出 glTF (export_yup=True) 后严格还原为 (x, y, z)。
  车头朝向 +X（与产线物料流向 +X 一致）。

层级契约（与 frontend/src/three/factoryScene.js 与 blenderSceneAdapters.js 严格对应）：
  - robot_arm.glb    : Shoulder(0,1.72,0) → Elbow(0,3.2,0) → Wrist(0,2.55,0)；
                       Wrist 本地 (0,0.56,0) 下挂 ToolSpot / ToolSpray / ToolAssembly 三套工具；
                       工具最前端功能点在 Wrist 本地 +Y 上的精确距离由脚本实测写入 manifest.kinematics.toolTipsFromWrist。
  - servo_press.glb  : 外跨门式四柱机架（立柱在 X=±3.2m、Z=±4.95m，跨在皮带机架外侧不压皮带），
                       Ram(0,3.15,0) 滑块节点，滑块下模底面本地偏移实测写入 manifest.kinematics.pressRamBottomOffsetY。
  - shuttle_rgv.glb  : RGV 横移台车（地面底盘 ShuttleRoot + 回转台面 Empty 子节点 Turntable），
                       Turntable 辊筒顶面在本地 Y = 0.73m（场景落地 0.675m 后世界顶面 = 1.405m 与皮带精确齐平）。
  - coil_feeder.glb  : 开卷落料一体机（布置在线首皮带外侧顺向送料，出料导板顶面本地 Y = 0.73m）。
  - agv_carrier.glb  : 激光 SLAM 导航 AGV（料箱双层码放、雷达塔、安全触边、轮毂螺栓）。
  - car_vehicle.glb  : 轿车整车（超椭圆放样流线车身 + 玻璃座舱 + 车顶盖 + A/B/C 斜柱 + 5 辐轮毂 + 灯组后视镜）。
  - car_shell.glb    : 涂装车身壳体（与整车同款车身外壳，镂空窗洞无玻璃无车轮 + 滑橇托架贴地）。
  - weld_frame.glb   : 焊装白车身骨架（滑橇底板 + 地板通道 + 门槛纵梁 + 减震塔 + 防火墙 + A/B/C 柱 + 顶盖梁）。
  - stamped_panel.glb: 冲压覆盖件（曲面拉延外板 + 下翻法兰边贴皮带 + 加强筋压槽）。
"""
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
SHUTTLE_DECK_TOP_LOCAL_Y = 0.73  # 场景台车落地 0.675 + 0.73 = 1.405m 与产线皮带面精确一致


def p(x, y, z):
    """Three.js (x,y,z) → Blender 坐标 (x,-z,y)。"""
    return (x, -z, y)


def bsize(w, h, d):
    """Three 尺寸 (w along X, h along Y, d along Z) → Blender 尺寸。"""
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
    """按材质累积几何（直接在节点本地 Three 空间定义，映射到 Blender），控制 draw call 并区分曲面光滑/平面锐利。"""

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
            bmesh.ops.bevel(bm, geom=edge_set, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
        return faces

    def cyl(self, r_top, r_bottom, height, x, y, z, mat_name, axis="y", segments=16, rx_deg=0.0, ry_deg=0.0, rz_deg=0.0):
        bm = self._bm(mat_name)
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r_bottom, radius2=r_top, depth=height)
        verts = res["verts"]
        axis_rx = 90.0 if axis == "z" else 0.0
        axis_rz = -90.0 if axis == "x" else 0.0
        for v in verts:
            # 圆锥默认轴向为 Blender Z → Three 本地 (v.co.x, v.co.z, -v.co.y)
            lx, ly, lz = v.co.x, v.co.z, -v.co.y
            # 先对齐 axis，再叠加附加旋转
            tx, ty, tz = rot_three((lx, ly, lz), axis_rx, 0.0, axis_rz)
            tx, ty, tz = rot_three((tx, ty, tz), rx_deg, ry_deg, rz_deg)
            v.co = Vector(p(x + tx, y + ty, z + tz))
        for f in {f for v in verts for f in v.link_faces}:
            f.smooth = len(f.verts) <= 4
        return verts

    def sphere(self, r, x, y, z, mat_name, scale=(1, 1, 1), segments=16, rings=8):
        bm = self._bm(mat_name)
        res = bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=r)
        s = bsize(scale[0], scale[1], scale[2])
        for v in res["verts"]:
            v.co = Vector(p(x + v.co.x * s[0], y + v.co.z * s[1], z - v.co.y * s[2]))
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.smooth = True

    def beam(self, p0, p1, width, depth, mat_name, bevel=0.0):
        """任意 3D 方向方梁：从 p0 到 p1（Three 坐标），局部 Y 沿 p0→p1，截面 width×depth。"""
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
        # 直接在 Three 空间构造 8 顶点盒，再映射 Blender，保证无镜像翻转
        corners = []
        for sy in (-0.5, 0.5):
            ring = []
            for sx, sz in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)):
                pt3 = center + u * (sy * length) + v * (sx * width) + w * (sz * depth)
                ring.append(bm.verts.new(Vector(p(pt3.x, pt3.y, pt3.z))))
            corners.append(ring)
        faces = []
        faces.append(bm.faces.new(corners[0][::-1]))
        faces.append(bm.faces.new(corners[1]))
        for k in range(4):
            k2 = (k + 1) % 4
            faces.append(bm.faces.new((corners[0][k], corners[0][k2], corners[1][k2], corners[1][k])))
        for f in faces:
            f.smooth = False
        if bevel > 0:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)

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
            ring = []
            center = Vector(p(*pt))
            for k in range(segments):
                ang = 2 * math.pi * k / segments
                offset = (n1 * math.cos(ang) + n2 * math.sin(ang)) * radius
                ring.append(bm.verts.new(center + offset))
            rings.append(ring)
        faces = []
        for r0, r1 in zip(rings[:-1], rings[1:]):
            for k in range(segments):
                k2 = (k + 1) % segments
                faces.append(bm.faces.new((r0[k], r0[k2], r1[k2], r1[k])))
        for f in faces:
            f.smooth = True
        faces.append(bm.faces.new(rings[0][::-1]))
        faces.append(bm.faces.new(rings[-1]))

    def loft(self, rings, mat_name, cap=True, smooth=True, solidify=0.0, closed=True):
        """按 Three 坐标截面环列表放样（各环顶点数一致，首尾点连接成闭环）。"""
        bm = self._bm(mat_name)
        v_rings = [[bm.verts.new(Vector(p(*pt))) for pt in ring] for ring in rings]
        n = len(v_rings[0])
        faces = []
        seg_count = len(v_rings) if closed else len(v_rings) - 1
        if not closed and len(v_rings) < 2:
            return
        steps = len(v_rings) - 1
        for i in range(steps):
            r0, r1 = v_rings[i], v_rings[i + 1]
            for k in range(n):
                k2 = (k + 1) % n
                f = bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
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


# ============================ 1. 六轴工业机器人 ============================

def build_robot_arm():
    root = make_empty("RobotArmRoot")
    parts = PartList()
    # 地脚法兰盘、T 型螺栓孔座、回转支承与铸铝机身
    parts.cyl(1.36, 1.55, 0.34, 0, 0.17, 0, "DarkSteel", segments=32)
    parts.cyl(1.48, 1.48, 0.05, 0, 0.05, 0, "Steel", segments=32)
    for i in range(12):
        rad = math.radians(i * 30)
        parts.cyl(0.055, 0.055, 0.14, math.cos(rad) * 1.34, 0.40, math.sin(rad) * 1.34, "MetalLight", segments=6)
    parts.cyl(1.14, 1.28, 0.24, 0, 0.46, 0, "MetalLight", segments=28)
    parts.cyl(1.06, 1.12, 0.16, 0, 0.66, 0, "DarkSteel", segments=28)
    parts.box(1.68, 0.82, 1.66, 0, 1.08, 0, "RobotBody", bevel=0.10)
    parts.box(1.32, 0.36, 1.32, 0, 1.60, 0, "RobotBody", bevel=0.06)
    # 机身侧面散热鳍片与底座控制面板
    for i in range(6):
        parts.box(0.05, 0.42, 1.10, -0.85, 1.06, -0.45 + i * 0.18, "DarkSteel")
    parts.box(0.64, 0.58, 0.48, -0.68, 1.10, -1.02, "DarkSteel", bevel=0.04)
    parts.box(0.34, 0.24, 0.04, -0.68, 1.16, -1.27, "Green", bevel=0.01)
    # 固定底座段拖链起始与旋转护圈
    parts.tube([(-0.68, 1.32, -1.12), (-0.86, 1.85, -1.02), (-0.78, 2.45, -0.72), (-0.55, 2.95, -0.42)], 0.10, "Rubber", segments=10)
    parts.build_meshes("RobotBase", root)

    # Shoulder：大臂（3.2m 到肘部）
    shoulder = make_empty("Shoulder", root, (0, SHOULDER_Y, 0))
    sp = PartList()
    sp.cyl(0.64, 0.64, 1.46, 0, 0.10, 0, "DarkSteel", axis="x", segments=28)
    sp.cyl(0.50, 0.50, 0.22, 0.84, 0.10, 0, "MetalLight", axis="x", segments=24)
    sp.cyl(0.30, 0.30, 0.14, 1.00, 0.10, 0, "Yellow", axis="x", segments=16)
    # 大臂流线主铸件（两段锥台叠合 + 侧筋板）
    sp.cyl(0.44, 0.56, 2.45, 0, 1.50, 0, "RobotBody", segments=20)
    sp.box(0.92, 1.75, 0.84, 0, 1.20, 0.06, "RobotBody", bevel=0.12)
    sp.box(1.08, 0.95, 0.70, -0.10, 0.52, -0.04, "RobotBody", bevel=0.10)
    # 两侧加强筋与吊装环
    for sx in (-0.50, 0.50):
        sp.box(0.12, 2.1, 0.92, sx, 1.55, 0.02, "RobotBody", bevel=0.03)
    # 伺服电机与谐波减速器（大臂中部驱动肘部）
    sp.cyl(0.26, 0.26, 0.78, -0.52, 1.95, -0.30, "DarkSteel", segments=18)
    for k in range(5):
        sp.cyl(0.29, 0.29, 0.04, -0.52, 1.70 + k * 0.12, -0.30, "Steel", segments=16)
    # 配重平衡缸（后部，约束在全相位不外摆超 -0.95m）
    sp.box(0.74, 0.76, 0.86, -0.32, -0.10, -0.12, "DarkSteel", bevel=0.08)
    # 肘部轴承座（精确在 y=3.2）
    sp.cyl(0.56, 0.56, 1.08, 0, UPPER_ARM, 0, "DarkSteel", axis="x", segments=24)
    sp.cyl(0.40, 0.40, 0.12, -0.60, UPPER_ARM, 0, "Yellow", axis="x", segments=18)
    sp.cyl(0.28, 0.28, 0.12, 0.60, UPPER_ARM, 0, "MetalLight", axis="x", segments=16)
    # 沿大臂布置的波纹管线束（贴附大臂外侧，随大臂运动）
    sp.tube([(0.44, 0.35, -0.38), (0.50, 1.15, -0.46), (0.48, 2.05, -0.46), (0.30, 2.95, -0.38), (0.10, 3.25, -0.30)], 0.085, "Rubber", segments=10)
    sp.build_meshes("RobotUpperArm", shoulder)

    # Elbow：小臂（2.55m 到腕部）
    elbow = make_empty("Elbow", shoulder, (0, UPPER_ARM, 0))
    ep = PartList()
    ep.cyl(0.48, 0.48, 1.02, 0, 0, 0, "DarkSteel", axis="x", segments=22)
    ep.cyl(0.36, 0.36, 0.14, 0.56, 0, 0, "MetalLight", axis="x", segments=18)
    ep.cyl(0.40, 0.34, 1.85, 0, 1.12, 0, "RobotBody", segments=20)
    ep.box(0.62, 1.55, 0.62, 0, 1.05, 0, "RobotBody", bevel=0.10)
    ep.box(0.50, 0.62, 0.52, 0.04, 2.14, 0, "RobotBody", bevel=0.08)
    # 腕部驱动伺服电机组（偏置于小臂后方外侧）
    ep.cyl(0.22, 0.22, 0.62, -0.38, 0.48, -0.24, "DarkSteel", segments=16)
    ep.cyl(0.17, 0.17, 0.52, -0.38, 1.18, -0.24, "MetalLight", segments=14)
    ep.tube([(-0.30, 0.20, -0.32), (-0.32, 0.95, -0.36), (-0.22, 1.85, -0.32), (0, 2.42, -0.22)], 0.055, "Rubber", segments=8)
    ep.cyl(0.38, 0.40, 0.38, 0, FOREARM - 0.10, 0, "DarkSteel", segments=20)
    ep.build_meshes("RobotForearm", elbow)

    # Wrist：腕部法兰（关节本体顶面控制在本地 y≤0.52，工具从 y=0.56 起）
    wrist = make_empty("Wrist", elbow, (0, FOREARM, 0))
    wp = PartList()
    wp.cyl(0.30, 0.36, 0.30, 0, 0.15, 0, "MetalLight", segments=20)
    wp.cyl(0.38, 0.38, 0.12, 0, 0.36, 0, "DarkSteel", segments=22)
    wp.cyl(0.32, 0.32, 0.08, 0, 0.46, 0, "Steel", segments=20)
    for i in range(8):
        rad = math.radians(i * 45)
        wp.cyl(0.03, 0.03, 0.08, math.cos(rad) * 0.25, 0.50, math.sin(rad) * 0.25, "MetalLight", segments=6)
    wp.build_meshes("RobotWrist", wrist)

    # 三套末端工具（Empty 位于 Wrist 本地 (0, 0.56, 0)）：设计使各工具最远端沿本地 +Y 距离一致接近 1.75m（自 Wrist 计）
    # 工具相对腕部总伸出长度 = 0.56 + 工具内部最大 y，目标 ≈ 1.85m（工具内部最大 y ≈ 1.29m）

    # 1) 点焊钳（X 型一体焊钳：变压器 + 双钳臂 + 固定/活动铜电极，电极尖点精确在 ToolSpot 本地 y = 1.29m）
    tool_spot = make_empty("ToolSpot", wrist, (0, WRIST_TOOL_OFFSET_Y, 0))
    tsp = PartList()
    tsp.cyl(0.24, 0.28, 0.18, 0, 0.09, 0, "DarkSteel", segments=18)
    tsp.box(0.46, 0.42, 0.42, 0, 0.36, 0, "DarkSteel", bevel=0.04)
    # 变压器散热鳍片与吊环
    for k in range(4):
        tsp.box(0.50, 0.03, 0.36, 0, 0.24 + k * 0.08, 0, "Steel")
    # 上下/左右 C 型钳臂结构（沿 Z 两侧对称布置钳口，中心电极帽精确在 y=1.29）
    for sz in (-1, 1):
        tsp.box(0.20, 0.46, 0.12, 0, 0.80, sz * 0.22, "Steel", bevel=0.02)
        tsp.beam((0, 1.00, sz * 0.22), (0, 1.18, sz * 0.07), 0.14, 0.12, "Steel", bevel=0.015)
        # 铜电极杆 + 铬锆铜电极帽
        tsp.cyl(0.055, 0.065, 0.16, 0, 1.16, sz * 0.045, "Copper", segments=12)
    # 中心定位焊极（最前点 y=1.29，与 IK 尖点契约一致）
    tsp.cyl(0.042, 0.052, 0.16, 0, 1.21, 0, "Copper", segments=12)
    tsp.cyl(0.030, 0.042, 0.04, 0, 1.27, 0, "Copper", segments=12)
    # 冷却水管
    tsp.tube([(0.22, 0.18, -0.12), (0.28, 0.55, -0.18), (0.22, 0.95, -0.20), (0.06, 1.12, -0.08)], 0.035, "Blue", segments=8)
    tsp.build_meshes("ToolSpot", tool_spot)

    # 2) 喷涂旋杯雾化器（涂料分配阀体 + 成型空气环 + 钛旋杯，旋杯杯口平面在 ToolSpray 本地 y = 1.29m）
    tool_spray = make_empty("ToolSpray", wrist, (0, WRIST_TOOL_OFFSET_Y, 0))
    tsm = PartList()
    tsm.cyl(0.22, 0.26, 0.16, 0, 0.08, 0, "MetalLight", segments=18)
    tsm.box(0.36, 0.34, 0.36, 0, 0.30, 0, "MetalLight", bevel=0.04)
    tsm.cyl(0.19, 0.15, 0.55, 0, 0.72, 0, "MetalLight", segments=22)
    # 成型空气环（环形气道）
    tsm.cyl(0.24, 0.24, 0.09, 0, 0.98, 0, "Blue", segments=24)
    tsm.cyl(0.18, 0.18, 0.11, 0, 0.98, 0, "DarkSteel", segments=20)
    # 旋杯锥碗（开口朝向 +Y，杯口端面精确 y=1.29）
    tsm.cyl(0.28, 0.13, 0.26, 0, 1.16, 0, "MetalLight", segments=28)
    tsm.cyl(0.25, 0.25, 0.02, 0, 1.285, 0, "DarkSteel", segments=28)
    # 供漆管与高压静电模块
    tsm.box(0.18, 0.38, 0.22, 0.28, 0.48, 0, "Blue", bevel=0.03)
    tsm.tube([(0.28, 0.30, 0), (0.34, 0.75, 0.05), (0.24, 1.05, 0.06), (0.12, 1.15, 0.04)], 0.032, "Rubber", segments=8)
    tsm.build_meshes("ToolSpray", tool_spray)

    # 3) 总装电动拧紧枪 + 套筒 + 夹爪（套筒端面在 ToolAssembly 本地 y = 1.29m）
    tool_asm = make_empty("ToolAssembly", wrist, (0, WRIST_TOOL_OFFSET_Y, 0))
    ta = PartList()
    ta.cyl(0.22, 0.26, 0.16, 0, 0.08, 0, "DarkSteel", segments=18)
    ta.cyl(0.19, 0.21, 0.50, 0, 0.38, 0, "Blue", segments=20)
    for k in range(5):
        ta.cyl(0.205, 0.205, 0.03, 0, 0.24 + k * 0.08, 0, "DarkSteel", segments=18)
    ta.box(0.26, 0.24, 0.46, 0, 0.80, 0, "MetalLight", bevel=0.03)
    # 输出主轴与套筒（端面 y=1.29）
    ta.cyl(0.11, 0.11, 0.34, 0, 1.06, 0, "Steel", segments=14)
    ta.cyl(0.13, 0.12, 0.16, 0, 1.20, 0, "DarkSteel", segments=14)
    ta.cyl(0.075, 0.075, 0.08, 0, 1.25, 0, "MetalLight", segments=6)
    # 两侧柔性夹指（末端略微后缩在 1.27，不超越套筒尖端契约）
    for sx in (-1, 1):
        ta.box(0.06, 0.34, 0.10, sx * 0.22, 1.08, 0, "Steel", bevel=0.015)
        ta.box(0.12, 0.08, 0.10, sx * 0.17, 1.24, 0, "Steel", bevel=0.01)
    ta.build_meshes("ToolAssembly", tool_asm)

    return root, ["RobotArmRoot", "Shoulder", "Elbow", "Wrist", "ToolSpot", "ToolSpray", "ToolAssembly"]


# ============================ 2. 外跨门式伺服压力机 ============================

def build_servo_press():
    """跨线门式压力机：机架落在皮带机架两侧（Z=±4.95m），皮带与冲压件在中央净空通道自由通过。"""
    root = make_empty("ServoPressRoot")
    parts = PartList()
    # 左右两条重型箱形地脚梁（不跨皮带下方）
    for sz in (-1, 1):
        zc = sz * PRESS_COLUMN_Z
        parts.box(8.6, 0.55, 1.75, 0, 0.275, zc, "Concrete", bevel=0.05)
        parts.box(8.2, 0.85, 1.45, 0, 0.92, zc, "DarkSteel", bevel=0.06)
        # 地脚螺栓组
        for bx in (-3.6, -1.2, 1.2, 3.6):
            parts.cyl(0.08, 0.08, 0.16, bx, 0.58, zc + sz * 0.72, "MetalLight", segments=6)
    # 四根外跨立柱（Z = ±4.95，内缘 4.43m 远超皮带机架半宽 3.72m）与拉杆螺母
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = sx * PRESS_COLUMN_X, sz * PRESS_COLUMN_Z
            parts.cyl(PRESS_COLUMN_R, PRESS_COLUMN_R, 5.2, cx, 3.9, cz, "Steel", segments=24)
            for ny in (1.42, 6.35):
                parts.cyl(0.70, 0.70, 0.26, cx, ny, cz, "DarkSteel", segments=8)
            # 立柱间侧框立板（位于 z=±4.95，厚 1.1m 不越入皮带区）
            parts.box(1.6, 4.4, 1.10, sx * 3.3, 4.0, cz, "RobotBody", bevel=0.06)
        # 沿 X 方向的两侧框架横梁连接左右立柱（在 Z = ±4.95 两侧各自封闭成门架，不跨中央皮带）
    # 上横梁顶冠（跨接两侧的高架主梁，位于高位 Y=7.0~9.2，远高于滑块与物料）
    parts.box(7.8, 1.8, 11.4, 0, 7.8, 0, "Steel", bevel=0.10)
    parts.box(7.0, 0.46, 10.6, 0, 8.92, 0, "RobotBody", bevel=0.06)
    # 顶冠侧立面散热百叶与加强筋
    for i in range(7):
        rx = -3.0 + i * 1.0
        for sz in (-1, 1):
            parts.box(0.22, 1.5, 0.24, rx, 7.8, sz * 5.62, "DarkSteel")
    # 顶冠顶部检修护栏（两侧，不挡中央飞轮）
    for sz in (-1, 1):
        for px in (-3.2, -1.6, 0, 1.6, 3.2):
            parts.box(0.08, 0.95, 0.08, px, 9.62, sz * 5.0, "Yellow")
        parts.box(7.2, 0.08, 0.08, 0, 10.08, sz * 5.0, "Yellow")
    # 大飞轮（带轮辐与轮毂）与主伺服电机、减速箱
    parts.cyl(1.50, 1.50, 0.72, -2.2, 9.4, -1.6, "DarkSteel", axis="z", segments=36)
    parts.cyl(1.24, 1.24, 0.76, -2.2, 9.4, -1.6, "Steel", axis="z", segments=32)
    parts.cyl(0.42, 0.42, 0.92, -2.2, 9.4, -1.6, "MetalLight", axis="z", segments=18)
    for k in range(6):
        ang = math.radians(k * 60)
        parts.beam((-2.2, 9.4, -1.6), (-2.2 + math.cos(ang) * 1.2, 9.4 + math.sin(ang) * 1.2, -1.6), 0.16, 0.80, "DarkSteel")
    parts.box(2.4, 1.45, 2.6, 2.2, 9.45, -1.2, "DarkSteel", bevel=0.10)
    parts.cyl(0.58, 0.58, 1.65, 2.2, 10.35, -1.2, "Steel", segments=22)
    # 顶部四组液压主缸与活塞杆（下端连到滑块上方，位于 y=4.0~6.9 区间，不接触物料）
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.cyl(0.46, 0.46, 1.6, sx * 1.45, 6.35, sz * 1.1, "MetalLight", segments=18)
            parts.cyl(0.21, 0.21, 1.6, sx * 1.45, 5.15, sz * 1.1, "Steel", segments=12)
    # 液压站（布置在机架一侧外侧地面 Z=+7.2，不越入皮带通道）
    parts.box(2.8, 1.35, 1.9, -3.2, 1.0, 7.2, "Blue", bevel=0.06)
    parts.cyl(0.38, 0.38, 1.35, -3.7, 2.2, 7.2, "MetalLight", segments=18)
    parts.cyl(0.34, 0.34, 1.2, -2.7, 2.15, 7.2, "Steel", segments=16)
    parts.tube([(-3.2, 1.6, 6.4), (-2.8, 2.6, 5.8), (-2.2, 4.5, 5.4), (-1.6, 6.5, 3.2)], 0.06, "Rubber", segments=8)
    # 悬臂操作箱与安全光栅柱（立柱内侧偏外位置，不挡中央工件通道）
    parts.beam((3.3, 3.6, -4.9), (3.9, 3.6, -3.8), 0.14, 0.14, "Steel")
    parts.box(0.85, 0.95, 0.22, 4.0, 3.6, -3.6, "DarkSteel", bevel=0.03)
    parts.box(0.56, 0.42, 0.04, 4.0, 3.68, -3.47, "Green")
    for sx in (-1, 1):
        parts.box(0.14, 2.6, 0.14, sx * 3.9, 1.95, -4.35, "Orange", bevel=0.02)
        parts.box(0.16, 0.08, 0.16, sx * 3.9, 3.28, -4.35, "Yellow")
    parts.build_meshes("PressStatic", root)

    # Ram 滑块节点：本地基准 y=3.15；滑块体与上模座底部设计在 Ram 本地 y=-1.00 处
    ram = make_empty("Ram", root, (0, PRESS_RAM_BASE_Y, 0))
    rp = PartList()
    rp.box(4.6, 1.25, 3.6, 0, -0.15, 0, "RobotBody", bevel=0.07)
    # 滑块导套（贴合立柱内侧但留有间隙：导套中心在 x=±2.45，立柱在 ±3.2）
    for sx in (-1, 1):
        rp.box(0.32, 1.3, 2.6, sx * 2.46, -0.12, 0, "DarkSteel", bevel=0.03)
    for sz in (-1, 1):
        rp.box(4.4, 0.16, 0.12, 0, -0.55, sz * 1.82, "DarkSteel")
        rp.box(4.4, 0.16, 0.12, 0, 0.25, sz * 1.82, "DarkSteel")
    # 上模座（冲压模具上模固定板）：中心在 y=-0.82，厚 0.36 → 底面在 y = -1.00
    rp.box(4.2, 0.36, 3.3, 0, -0.82, 0, "DarkSteel", bevel=0.03)
    # 下凸模工作面垫板：中心 y=-0.97、厚 0.06 → 底面精确 = -1.00
    rp.box(3.4, 0.06, 2.5, 0, -0.97, 0, "MetalLight")
    rp.build_meshes("PressRam", ram)
    return root, ram, ["ServoPressRoot", "Ram"]


# ============================ 3. 开卷落料一体机 ============================

def build_coil_feeder():
    """布置在冲压线首皮带西端外侧：出料导板顶面在本地 Y = 0.73m（世界 1.405m 与皮带面精确平齐）。"""
    root = make_empty("CoilFeederRoot")
    p = PartList()
    p.box(5.6, 0.42, 4.4, 0, 0.21, 0, "DarkSteel", bevel=0.05)
    # 开卷钢卷（置于后端 -X 高位支架上，不碰皮带）+ 涨缩芯轴 + 法兰挡盘
    for sx in (-2.35, -0.95):
        p.box(0.34, 1.9, 0.4, sx, 1.35, -1.55, "Blue", bevel=0.04)
        p.box(0.34, 1.9, 0.4, sx, 1.35, 1.55, "Blue", bevel=0.04)
        p.box(0.36, 0.3, 3.4, sx, 2.25, 0, "Blue", bevel=0.04)
    p.cyl(1.25, 1.25, 2.1, -1.65, 2.4, 0, "Steel", axis="z", segments=36)
    for k in range(7):
        p.cyl(1.27, 1.27, 0.04, -1.65, 2.4, -0.86 + k * 0.28, "MetalLight", axis="z", segments=32)
    for side in (-1, 1):
        p.cyl(1.32, 1.32, 0.08, -1.65, 2.4, side * 1.12, "DarkSteel", axis="z", segments=32)
        p.cyl(0.52, 0.52, 0.16, -1.65, 2.4, side * 1.16, "Yellow", axis="z", segments=20)
    # 上料小车斜坡台
    p.box(1.8, 0.22, 2.2, -3.0, 0.62, 0, "Steel", bevel=0.03, rz_deg=12)
    # 五辊矫平机主机箱（位于中段，下方留空让出料导板从中穿过至 y=0.73）
    p.box(1.95, 0.78, 2.9, 0.55, 1.42, 0, "DarkSteel", bevel=0.06)
    for i in range(5):
        p.cyl(0.16, 0.16, 2.6, -0.1 + i * 0.32, 1.92, 0, "MetalLight", axis="z", segments=14)
    p.cyl(0.36, 0.36, 1.2, 0.55, 2.15, -1.9, "Blue", axis="z", segments=18)
    # 出料辊道导板（顶面精确在本地 Y = 0.73m，与皮带面平齐）+ 伺服送料辊（辊顶同为 0.73m）
    p.box(2.5, 0.10, 2.1, 1.65, 0.68, 0, "MetalLight")
    for i in range(7):
        p.cyl(0.045, 0.045, 2.0, 0.65 + i * 0.32, 0.73 - 0.045, 0, "Steel", axis="z", segments=10)
    # 侧导向立辊（在 z=±1.08 皮带外，不碰板料）
    for sx in (1.1, 1.9, 2.5):
        for sz in (-1, 1):
            p.cyl(0.06, 0.06, 0.28, sx, 0.87, sz * 1.05, "Yellow", segments=10)
    p.box(0.16, 0.5, 0.16, 2.75, 1.0, 1.35, "DarkSteel")
    p.box(0.38, 0.3, 0.08, 2.75, 1.3, 1.35, "Orange")
    p.build_meshes("CoilFeeder", root)
    return root, ["CoilFeederRoot"]


# ============================ 4. 激光 SLAM 导航 AGV ============================

def build_agv():
    root = make_empty("AgvRoot")
    p = PartList()
    p.box(3.8, 0.30, 2.15, 0, 0.32, 0, "DarkSteel", bevel=0.06)
    p.box(3.55, 0.56, 1.88, 0, 0.72, 0, "Yellow", bevel=0.10)
    # 安全触边（前后 + 两侧）与黑黄警示条纹
    for sz in (-1, 1):
        p.box(3.6, 0.13, 0.10, 0, 0.86, sz * 0.98, "Rubber")
        for k in range(6):
            p.box(0.22, 0.10, 0.02, -1.4 + k * 0.56, 0.68, sz * 0.95, "DarkSteel")
    for sx in (-1, 1):
        p.box(0.12, 0.24, 1.95, sx * 1.88, 0.72, 0, "Rubber")
    # 驱动轮（带轮毂螺栓）与万向从动轮
    for sx in (-1.15, 1.15):
        for sz in (-1, 1):
            p.cyl(0.36, 0.36, 0.26, sx, 0.36, sz * 0.98, "Tire", axis="z", segments=24)
            p.cyl(0.19, 0.19, 0.28, sx, 0.36, sz * 0.99, "Rim", axis="z", segments=16)
            for b in range(6):
                ang = math.radians(b * 60)
                p.cyl(0.025, 0.025, 0.30, sx + math.cos(ang) * 0.12, 0.36 + math.sin(ang) * 0.12, sz * 0.995, "DarkSteel", axis="z", segments=6)
    # 剪叉举升机构与重载辊道顶台（台面顶在 y=1.42）
    for sx in (-0.75, 0.75):
        p.beam((sx - 0.45, 1.02, -0.52), (sx + 0.45, 1.32, -0.52), 0.10, 0.12, "Steel")
        p.beam((sx + 0.45, 1.02, -0.52), (sx - 0.45, 1.32, -0.52), 0.10, 0.12, "Steel")
    p.box(3.1, 0.14, 1.76, 0, 1.38, 0, "MetalLight", bevel=0.03)
    for i in range(8):
        p.cyl(0.04, 0.04, 1.68, -1.3 + i * 0.37, 1.46, 0, "Steel", axis="z", segments=10)
    # 载货：双层料箱码放在托盘上（偏后 -0.2，不遮雷达视野）
    p.box(2.3, 0.12, 1.45, -0.25, 1.56, 0, "Cargo")
    for bx in (-0.82, 0.32):
        p.box(1.02, 0.58, 1.25, bx, 1.91, 0, "Blue", bevel=0.04)
        p.box(0.96, 0.05, 1.20, bx, 2.22, 0, "DarkSteel")
        p.box(0.30, 0.16, 0.02, bx, 1.95, 0.635, "LightWhite")
    # SLAM 激光雷达塔 + 安全扫描窗 + 急停按钮 + 三色状态灯 + 触屏
    p.cyl(0.24, 0.28, 0.34, 1.42, 1.32, -0.62, "DarkSteel", segments=18)
    p.cyl(0.25, 0.25, 0.14, 1.42, 1.54, -0.62, "Glass", segments=20)
    p.cyl(0.18, 0.22, 0.08, 1.42, 1.65, -0.62, "Yellow", segments=16)
    p.box(0.34, 0.40, 0.16, 1.52, 1.34, 0.42, "DarkSteel", bevel=0.03)
    p.box(0.26, 0.28, 0.03, 1.52, 1.36, 0.51, "Green")
    p.cyl(0.06, 0.06, 0.10, 1.52, 1.60, 0.42, "LightRed", segments=10)
    p.cyl(0.07, 0.09, 0.30, -1.45, 1.65, -0.68, "DarkSteel", segments=12)
    p.cyl(0.08, 0.08, 0.12, -1.45, 1.86, -0.68, "Orange", segments=12)
    for sx in (-1, 1):
        p.box(0.08, 0.10, 0.32, sx * 1.91, 0.74, 0.55, "LightWhite")
        p.box(0.08, 0.10, 0.32, sx * 1.91, 0.74, -0.55, "LightRed")
    p.build_meshes("AGV", root)
    return root, ["AgvRoot"]


# ============================ 5. RGV 回转横移台车（产线间接驳核心设备） ============================

def build_shuttle_rgv():
    """台车根部在地面（场景落地 0.675m）；Turntable 辊筒顶面本地 Y=0.73m → 世界 1.405m 与皮带齐平。"""
    root = make_empty("ShuttleRoot")
    p = PartList()
    # 轨道走行底盘（低矮紧凑：沿 X 宽 2.1m × 沿 Z 长 2.85m，便于与平行连廊错位布置）
    p.box(2.1, 0.28, 2.85, 0, 0.22, 0, "DarkSteel", bevel=0.05)
    p.box(1.95, 0.18, 2.65, 0, 0.42, 0, "Yellow", bevel=0.03)
    # 轨道钢轮（沿 X 两组轴，20 段保证 270° 顶点精确接地 y=0）
    for sx in (-0.95, 0.95):
        for sz in (-1.05, 1.05):
            p.cyl(0.20, 0.20, 0.18, sx * 1.35, 0.20, sz, "Steel", axis="x", segments=20)
            p.cyl(0.08, 0.08, 0.32, sx * 1.35, 0.20, sz, "DarkSteel", axis="x", segments=10)
    # 走行驱动电机与减速器
    for sx in (-1.05, 1.05):
        p.cyl(0.20, 0.20, 0.52, sx, 0.36, 0, "Blue", axis="z", segments=16)
    # 安全触边与激光防撞扫描仪
    for sz in (-1, 1):
        p.box(2.12, 0.14, 0.08, 0, 0.20, sz * 1.47, "Rubber")
        p.cyl(0.11, 0.13, 0.18, 0.82, 0.22, sz * 1.36, "Orange", segments=14)
        p.cyl(0.11, 0.13, 0.18, -0.82, 0.22, sz * 1.36, "Orange", segments=14)
    p.build_meshes("ShuttleChassis", root)

    # Turntable 回转台面子节点：绕台车中心 (0,0,0) 旋转，辊筒顶面严格在本地 Y = 0.73m
    tt = make_empty("Turntable", root, (0, 0, 0))
    tp = PartList()
    tp.cyl(0.88, 0.88, 0.14, 0, 0.55, 0, "DarkSteel", segments=28)
    # 台面框架：沿本地 X 宽 2.40m（半宽 1.20m）、沿本地 Z 长 3.00m
    tp.box(2.40, 0.10, 3.00, 0, 0.62, 0, "Yellow", bevel=0.025)
    # 12 根精密镀铬辊筒（辊轴沿 Z，物料沿本地 X 方向推出，辊筒顶母线 = y=0.73m）
    for i in range(12):
        rx = -1.02 + i * (2.04 / 11)
        tp.cyl(0.038, 0.038, 2.76, rx, 0.73 - 0.038, 0, "MetalLight", axis="z", segments=10)
    # 台面两侧导向挡边：顶面严格与辊筒面齐平（0.73m）
    for sx in (-1.17, 1.17):
        tp.box(0.05, 0.05, 2.86, sx, 0.73 - 0.025, 0, "DarkSteel", bevel=0.01)
    # 侧边光电传感器与拖链接头
    for sz in (-1, 1):
        tp.box(0.16, 0.12, 0.12, 1.36, 0.66, sz * 1.38, "Orange")
    tp.build_meshes("ShuttleTurntable", tt)
    return root, ["ShuttleRoot", "Turntable"]


# ============================ 6. 轿车整车与涂装车身壳体 ============================

def superellipse_ring(x, half_w, y_bot, y_top, n=16, power=2.5, flat_bottom=False):
    """在 (Y, Z) 平面生成平滑超椭圆截面点（Three 坐标），从顶部中点开始逆时针。"""
    yc = (y_bot + y_top) * 0.5
    b = (y_top - y_bot) * 0.5
    pts = []
    for k in range(n):
        ang = math.pi * 0.5 - (2 * math.pi * k) / n  # 顶部中点开始顺时针环绕（从 +Z 侧看去）
        sy = math.sin(ang)
        cz = math.cos(ang)
        py = yc + b * math.copysign(abs(sy) ** (2.0 / power), sy)
        pz = half_w * math.copysign(abs(cz) ** (2.0 / power), cz)
        if flat_bottom and sy < -0.6:
            py = y_bot + (y_bot - py) * 0.1  # 底面压平便于贴合滑橇
        pts.append((x, py, pz))
    return pts


def build_car(is_vehicle):
    name = "CarVehicleRoot" if is_vehicle else "CarShellRoot"
    root = make_empty(name)
    parts = PartList()

    # 1) 车身下半部外壳（超椭圆曲面放样，X 从 -2.36 车尾到 +2.38 车头，车头朝 +X）
    #    尺寸：总长 ~4.74m，最大半宽 0.95m（总宽 1.90m），腰线高约 1.06m
    lower_specs = [
        (-2.36, 0.76, 0.40, 0.94),
        (-2.30, 0.86, 0.35, 1.01),
        (-2.05, 0.92, 0.33, 1.06),
        (-1.65, 0.94, 0.34, 1.08),
        (-1.10, 0.95, 0.35, 1.08),
        (0.00, 0.95, 0.35, 1.08),
        (1.10, 0.95, 0.35, 1.09),
        (1.62, 0.95, 0.33, 1.08),
        (2.05, 0.91, 0.32, 1.03),
        (2.30, 0.86, 0.34, 0.98),
        (2.38, 0.76, 0.40, 0.91),
    ]
    lower_rings = [superellipse_ring(x, hw, yb, yt, n=16, power=2.6) for (x, hw, yb, yt) in lower_specs]
    parts.loft(lower_rings, "CarBody", cap=True, smooth=True)

    # 轮拱造型由车身侧围外表面（半宽 0.95m 大于轮胎外端 0.925m）自然遮盖胎顶，避免附加圆盘切入胎肩
    # 侧裙防擦条与门缝线（嵌在车身外表面 +0.005m 贴合，不悬浮）
    for sz in (-1, 1):
        parts.box(2.15, 0.05, 0.03, 0.02, 0.43, sz * 0.945, "DarkSteel", bevel=0.01)
        for dx in (-1.02, -0.15, 0.82):
            parts.box(0.016, 0.54, 0.016, dx, 0.76, sz * 0.947, "DarkSteel")
        # 隐藏式门把手
        for dx in (-0.78, 0.18):
            parts.box(0.20, 0.035, 0.03, dx, 0.98, sz * 0.952, "MetalLight", bevel=0.01)

    if is_vehicle:
        # 座舱玻璃舱体（独立超椭圆收分截面，车身色 A/B/C 柱贴在玻璃外表面外侧 +0.012m）
        cab_specs = [
            (-1.46, 0.80, 1.06, 0.71, 1.12),
            (-1.06, 0.80, 1.07, 0.67, 1.28),
            (-0.68, 0.80, 1.08, 0.65, 1.43),
            (-0.15, 0.80, 1.08, 0.65, 1.46),
            (0.44, 0.80, 1.08, 0.65, 1.44),
            (0.94, 0.80, 1.07, 0.68, 1.25),
            (1.12, 0.80, 1.06, 0.71, 1.12),
        ]
        cab_rings = [superellipse_ring(x, wb, yb, wt, n=14, power=2.4) for (x, wb, yb, wt) in
                     [(s[0], s[1], s[2], s[4]) for s in cab_specs]]
        parts.loft(cab_rings, "Glass", cap=True, smooth=True)

        # 车顶外板（弧形顶盖贴合在座舱顶部 y≈1.46 外侧，覆盖 x∈[-0.70, 0.46]）
        roof_specs = [
            (-0.72, 0.63, 1.41, 1.455),
            (-0.30, 0.64, 1.44, 1.475),
            (0.16, 0.64, 1.44, 1.475),
            (0.48, 0.63, 1.40, 1.448),
        ]
        parts.loft([superellipse_ring(x, hw, yb, yt, n=12, power=2.4) for (x, hw, yb, yt) in roof_specs], "CarBody", cap=True, smooth=True)

        # A / B / C 柱（斜向方梁贴在座舱外表面外侧）+ 车顶纵梁
        for sz in (-1, 1):
            parts.beam((1.08, 1.09, sz * 0.80), (0.45, 1.44, sz * 0.655), 0.09, 0.075, "CarBody")
            parts.beam((-0.18, 1.08, sz * 0.815), (-0.18, 1.45, sz * 0.66), 0.075, 0.07, "DarkSteel")
            parts.beam((-1.42, 1.09, sz * 0.80), (-0.68, 1.43, sz * 0.655), 0.12, 0.085, "CarBody")
            parts.beam((-0.70, 1.455, sz * 0.645), (0.46, 1.45, sz * 0.645), 0.06, 0.06, "CarBody")
            # 外后视镜（支架 + 镜壳 + 镜面，位于车门腰线外侧）
            parts.beam((0.86, 1.10, sz * 0.86), (0.84, 1.20, sz * 1.02), 0.05, 0.05, "DarkSteel")
            parts.box(0.24, 0.15, 0.19, 0.83, 1.22, sz * 1.06, "CarBody", bevel=0.04)
            parts.box(0.02, 0.11, 0.15, 0.71, 1.22, sz * 1.06, "Rim")

        # 车轮：5 辐铝合金轮毂 + 轮胎（轮胎底面精确 y = 0.00 → 放场景后精确接地皮带面 1.405m）
        for sx in (-1.44, 1.44):
            for sz in (-1, 1):
                zc = sz * 0.80
                parts.cyl(0.35, 0.35, 0.25, sx, 0.35, zc, "Tire", axis="z", segments=32)
                # 胎肩侧圈
                parts.cyl(0.32, 0.33, 0.26, sx, 0.35, zc, "Tire", axis="z", segments=28)
                # 轮毂圈与轮辐（放在轮胎外侧 z 端面外侧 +0.004 处，避免共面闪烁）
                zf = zc + sz * 0.132
                parts.cyl(0.225, 0.225, 0.03, sx, 0.35, zf, "Rim", axis="z", segments=24)
                parts.cyl(0.17, 0.17, 0.035, sx, 0.35, zf, "DarkSteel", axis="z", segments=20)
                for sp_k in range(5):
                    ang = math.radians(sp_k * 72)
                    parts.beam((sx, 0.35, zf + sz * 0.012), (sx + math.cos(ang) * 0.20, 0.35 + math.sin(ang) * 0.20, zf + sz * 0.012), 0.045, 0.02, "Rim")
                parts.cyl(0.055, 0.055, 0.05, sx, 0.35, zf + sz * 0.015, "Rim", axis="z", segments=12)

        # 前后灯组（贴合保险杠曲面）、贯穿式尾灯带、进气格栅、车牌、鲨鱼鳍天线
        for sz in (-1, 1):
            parts.box(0.06, 0.10, 0.40, 2.33, 0.89, sz * 0.53, "LightWhite", bevel=0.02, ry_deg=sz * -14)
            parts.box(0.06, 0.09, 0.42, -2.33, 0.95, sz * 0.50, "LightRed", bevel=0.02, ry_deg=sz * 14)
        parts.box(0.04, 0.045, 1.25, -2.34, 0.96, 0, "LightRed")
        parts.box(0.06, 0.20, 1.12, 2.35, 0.68, 0, "DarkSteel", bevel=0.02)
        for k in range(5):
            parts.box(0.07, 0.02, 1.05, 2.36, 0.60 + k * 0.04, 0, "Chrome" if "Chrome" in MATERIALS_SPEC else "MetalLight")
        parts.box(0.03, 0.14, 0.46, 2.385, 0.56, 0, "Blue")
        parts.box(0.03, 0.14, 0.46, -2.365, 0.68, 0, "Blue")
        # 底盘平整电池护板/底护板（最低点 y=0.24 > 轮胎底 0，确保轮胎为最低点贴地）
        parts.box(3.8, 0.06, 1.56, 0, 0.27, 0, "DarkSteel", bevel=0.02)
        # 鲨鱼鳍天线
        parts.beam((-0.52, 1.47, 0), (-0.66, 1.56, 0), 0.05, 0.08, "CarBody")
    else:
        # 涂装车间车身壳体（白车身涂装后状态）：无玻璃、无车轮、无后视镜，窗洞完全镂空！
        # 采用与整车一致的 A/B/C 斜柱 + 车顶纵梁 + 顶盖横梁 + 弧形车顶外板（薄壳，不填满座舱）
        roof_specs = [
            (-1.06, 0.68, 1.27, 1.32),
            (-0.68, 0.66, 1.40, 1.45),
            (-0.15, 0.66, 1.43, 1.48),
            (0.44, 0.66, 1.41, 1.46),
            (0.98, 0.69, 1.23, 1.28),
        ]
        # 顶盖用弧形壳体（solidify 薄板厚度 0.035）覆盖中央顶部，两侧窗洞保持敞开
        bm = parts._bm("CarBody")
        roof_pts = []
        for (x, hw, yt) in [(-1.06, 0.70, 1.27), (-0.68, 0.66, 1.45), (-0.15, 0.66, 1.48), (0.44, 0.66, 1.46), (0.98, 0.70, 1.24)]:
            row = []
            for k in range(7):
                t = -1.0 + k / 3.0
                z = t * hw
                y = yt - (t * t) * 0.09  # 拱形车顶横向弧面
                row.append(bm.verts.new(Vector(p(x, y, z))))
            roof_pts.append(row)
        roof_faces = []
        for i in range(len(roof_pts) - 1):
            for k in range(6):
                roof_faces.append(bm.faces.new((roof_pts[i][k], roof_pts[i][k + 1], roof_pts[i + 1][k + 1], roof_pts[i + 1][k])) )
        bmesh.ops.solidify(bm, geom=roof_faces, thickness=0.035)

        for sz in (-1, 1):
            parts.beam((1.08, 1.08, sz * 0.80), (0.44, 1.45, sz * 0.655), 0.10, 0.08, "CarBody")
            parts.beam((-0.18, 1.08, sz * 0.81), (-0.18, 1.47, sz * 0.66), 0.085, 0.075, "CarBody")
            parts.beam((-1.44, 1.07, sz * 0.81), (-0.68, 1.44, sz * 0.66), 0.13, 0.09, "CarBody")
            parts.beam((-0.68, 1.455, sz * 0.655), (0.44, 1.465, sz * 0.655), 0.07, 0.06, "CarBody")
            # 门槛内板加强梁
            parts.box(2.4, 0.09, 0.08, 0, 1.05, sz * 0.80, "CarBody")
        # 车顶内横梁（B 柱上方与中部横梁）
        for rx, ry in ((-0.18, 1.46), (0.35, 1.455), (-0.62, 1.44)):
            parts.beam((rx, ry, -0.64), (rx, ry, 0.64), 0.06, 0.05, "CarBody")
        # 发动机舱上横梁与前风挡下横梁
        parts.beam((1.06, 1.09, -0.79), (1.06, 1.09, 0.79), 0.08, 0.07, "CarBody")
        parts.beam((-1.45, 1.07, -0.80), (-1.45, 1.07, 0.80), 0.08, 0.07, "CarBody")
        # 前机舱内加强梁（不用实心盒塞满）
        for sz in (-1, 1):
            parts.box(1.15, 0.08, 0.12, 1.68, 1.02, sz * 0.68, "CarBody")
            parts.box(0.85, 0.08, 0.12, -1.88, 1.02, sz * 0.66, "CarBody")
        # 涂装滑橇托架（两根纵向托梁 + 横托，底面精确 y = 0 贴皮带面）
        for sz in (-1, 1):
            parts.box(3.8, 0.14, 0.14, 0, 0.07, sz * 0.62, "DarkSteel", bevel=0.02)
            parts.box(0.14, 0.16, 0.14, -1.2, 0.20, sz * 0.62, "DarkSteel")
            parts.box(0.14, 0.16, 0.14, 1.2, 0.20, sz * 0.62, "DarkSteel")
        for rx in (-1.2, 1.2):
            parts.box(0.14, 0.10, 1.38, rx, 0.19, 0, "Steel")
        # 前后保险杠安装横梁
        parts.box(0.16, 0.12, 1.62, 2.28, 0.56, 0, "DarkSteel")
        parts.box(0.16, 0.12, 1.62, -2.28, 0.56, 0, "DarkSteel")

    parts.build_meshes("CarVehicle" if is_vehicle else "CarShell", root)
    return root, [name]


# ============================ 7. 焊装白车身骨架（BIW） ============================

def build_weld_frame():
    """白车身骨架（焊接半成品）：带贴地滑撬托架 + 地板 + 纵梁门槛 + 减震塔 + A/B/C 柱与顶盖梁，窗洞全镂空。"""
    root = make_empty("WeldFrameRoot")
    p = PartList()
    # 焊装滑撬底座（底面精确 y=0 贴皮带面）
    for sz in (-1, 1):
        p.box(4.1, 0.12, 0.13, 0, 0.06, sz * 0.66, "DarkSteel", bevel=0.015)
    for rx in (-1.6, -0.5, 0.5, 1.6):
        p.box(0.12, 0.10, 1.44, rx, 0.13, 0, "Steel")
    # 白车身地板总成与中央通道（在滑撬上方，y=0.24~0.36）
    p.box(3.4, 0.06, 1.62, -0.05, 0.25, 0, "MetalLight", bevel=0.01)
    p.box(2.5, 0.09, 0.34, -0.05, 0.31, 0, "Steel", bevel=0.02)
    # 左右门槛梁（Rocker）与前后纵梁
    for sz in (-1, 1):
        p.box(3.6, 0.14, 0.14, -0.05, 0.33, sz * 0.86, "MetalLight", bevel=0.02)
        p.box(1.35, 0.14, 0.12, 1.45, 0.42, sz * 0.62, "Steel")  # 前纵梁
        p.box(0.95, 0.12, 0.12, -1.65, 0.40, sz * 0.62, "Steel")  # 后纵梁
        # 前轮/后轮减震器塔座（圆台塔包，白车身标志特征）
        p.cyl(0.24, 0.36, 0.44, 1.38, 0.64, sz * 0.58, "MetalLight", segments=16)
        p.cyl(0.22, 0.32, 0.34, -1.38, 0.60, sz * 0.58, "MetalLight", segments=16)
        # 前围防火墙侧板与后围内板（薄板不挡窗）
        p.box(0.06, 0.56, 0.22, 1.02, 0.62, sz * 0.78, "Steel")
        p.box(0.06, 0.46, 0.20, -1.52, 0.58, sz * 0.78, "Steel")
    # 防火墙横梁/前围板（倾斜薄板）
    p.box(0.05, 0.64, 1.56, 1.06, 0.64, 0, "Steel", rz_deg=-16)
    # A / B / C 立柱与顶盖侧纵梁（精确构成白车身侧围骨架，窗洞真实镂空）
    for sz in (-1, 1):
        # A 柱（前风挡斜柱）
        p.beam((1.02, 0.92, sz * 0.78), (0.42, 1.50, sz * 0.63), 0.09, 0.08, "MetalLight")
        # B 柱（中部主承力柱）
        p.beam((-0.20, 0.36, sz * 0.86), (-0.20, 1.52, sz * 0.65), 0.10, 0.09, "MetalLight")
        # C 柱（后风挡斜柱）
        p.beam((-1.52, 0.80, sz * 0.80), (-0.70, 1.49, sz * 0.63), 0.12, 0.09, "MetalLight")
        # 顶盖边梁（A 顶到 C 顶贯通）
        p.beam((-0.72, 1.52, sz * 0.635), (0.44, 1.53, sz * 0.635), 0.08, 0.07, "MetalLight")
        # 车门上框下沿的窗下梁
        p.box(2.5, 0.06, 0.07, -0.2, 0.93, sz * 0.84, "Steel")
    # 顶盖横梁（3 根拱形横梁：前风挡上梁、中顶横梁、后风挡上梁）
    for (rx, ry) in ((0.42, 1.53), (-0.20, 1.55), (-0.70, 1.52)):
        p.beam((rx, ry, -0.64), (rx, ry, 0.64), 0.07, 0.06, "MetalLight")
    # 前防撞梁与后围板、后地板
    p.box(0.10, 0.12, 1.68, 2.02, 0.48, 0, "Steel")
    p.box(0.08, 0.42, 1.58, -1.98, 0.56, 0, "Steel")
    p.box(0.75, 0.05, 1.48, -1.65, 0.30, 0, "MetalLight")
    p.build_meshes("WeldFrame", root)
    return root, ["WeldFrameRoot"]


# ============================ 8. 冲压覆盖件（拉延曲面外板） ============================

def build_stamped_panel():
    """冲压发动机盖外板：长轴沿 X（2.4m）宽 Z（1.85m），下翻法兰边最低点精确 y=0 贴皮带面。"""
    root = make_empty("StampedPanelRoot")
    p = PartList()
    bm = p._bm("MetalLight")
    # 横截面沿 X 放样：y 为相对顶高，法兰边下沿触 y=0
    xs = [-1.20, -0.95, -0.45, 0.45, 0.95, 1.20]
    ws = [0.68, 0.88, 0.93, 0.93, 0.88, 0.68]
    hs = [0.16, 0.24, 0.28, 0.28, 0.24, 0.16]
    rings = []
    for x, hw, h in zip(xs, ws, hs):
        # 每环 10 点闭合轮廓（法兰边下沿 y=0 → 上翻法兰 y=h → 特征棱线 → 弧顶 → 对称）
        pts2d = [
            (-hw, 0.0),
            (-hw, h * 0.62),
            (-hw * 0.84, h * 0.86),
            (-hw * 0.46, h * 0.98),
            (0.0, h * 1.04),
            (hw * 0.46, h * 0.98),
            (hw * 0.84, h * 0.86),
            (hw, h * 0.62),
            (hw, 0.0),
            (hw - 0.06, 0.03),
        ]
        # 为闭环法向一致，沿下缘内缩回程
        ring = [(x, y, z) for (z, y) in pts2d]
        # 修正底面闭合：从右法兰下端回到左法兰下端的内底边
        ring = [
            (x, 0.0, -hw),
            (x, h * 0.62, -hw),
            (x, h * 0.88, -hw * 0.82),
            (x, h * 1.04, 0.0),
            (x, h * 0.88, hw * 0.82),
            (x, h * 0.62, hw),
            (x, 0.0, hw),
            (x, 0.05, hw * 0.88),
            (x, 0.05, 0.0),
            (x, 0.05, -hw * 0.88),
        ]
        rings.append(ring)
    p.loft(rings, "MetalLight", cap=True, smooth=True)
    # 纵向加强筋压型凸条（贴合型面顶部，不高出太多）
    for sz in (-0.38, 0.38):
        p.box(1.5, 0.025, 0.07, 0, 0.268, sz, "MetalLight", bevel=0.01)
    # 中央拉延凸包标识线
    p.box(0.9, 0.02, 0.05, 0, 0.288, 0, "Steel", bevel=0.008)
    p.build_meshes("StampedPanel", root)
    return root, ["StampedPanelRoot"]


# ============================ 工具函数 ============================

def all_descendants(root):
    out = []

    def walk(o):
        out.append(o)
        for c in o.children:
            walk(c)

    walk(root)
    return out


def local_bounds_in_node(node, root_of_subtree):
    """计算 node 子树所有 Mesh 顶点在 node 本地坐标系下的包围盒（Three 坐标 y 向上）。"""
    bpy.context.view_layer.update()
    inv = node.matrix_world.inverted()
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    for o in all_descendants(root_of_subtree):
        if o.type != "MESH":
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            b_co = inv @ (mw @ v.co)  # Blender 节点本地坐标 (bx, by, bz)
            # Blender 本地 (bx, by, bz) → Three 本地 (bx, bz, -by)
            t_local = (b_co.x, b_co.z, -b_co.y)
            for i, val in enumerate(t_local):
                mins[i] = min(mins[i], val)
                maxs[i] = max(maxs[i], val)
    return mins, maxs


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
        "maxThree": [round(v, 3 + 1) for v in maxs],
        "triangles": tris,
    }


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
    roots = []
    robot_root = None

    builders = [
        ("robot_arm", build_robot_arm),
        ("servo_press", lambda: (lambda r: (r[0], r[2]))(build_servo_press())),
        ("coil_feeder", build_coil_feeder),
        ("agv_carrier", build_agv),
        ("shuttle_rgv", build_shuttle_rgv),
        ("car_vehicle", lambda: build_car(True)),
        ("car_shell", lambda: build_car(False)),
        ("weld_frame", build_weld_frame),
        ("stamped_panel", build_stamped_panel),
    ]

    # 注：build_servo_press 返回 (root, ram, nodes)，这里统一适配
    def press_builder():
        r = build_servo_press()
        return r[0], r[2]

    builders[1] = ("servo_press", press_builder)

    for key, fn in builders:
        root, expected_nodes = fn()
        if key == "robot_arm":
            robot_root = root
        nodes_present = [o.name for o in all_descendants(root)]
        for req in expected_nodes:
            assert req in nodes_present, f"缺少节点 {req} in {key}"
        bpy.context.view_layer.update()
        descendants = all_descendants(root)
        stats = hierarchy_bounds_meshes(descendants)

        if key == "robot_arm":
            wrist = root.get_object_by_name("Wrist") if hasattr(root, "get_object_by_name") else bpy.data.objects.get("Wrist")
            wrist = next(o for o in descendants if o.name == "Wrist")
            tips = {}
            for kind, node_name in (("spot", "ToolSpot"), ("spray", "ToolSpray"), ("assembly", "ToolAssembly")):
                tool_node = next(o for o in descendants if o.name == node_name)
                _, maxs = local_bounds_in_node(wrist, tool_node)
                # Wrist 本地沿 +Y 的最远端距离 = Three 本地 y 最大值（maxs[1]）
                tips[kind] = round(maxs[1], 4)
            mins_all, _ = local_bounds_in_node(wrist, bpy.data.objects.get("Wrist"))
            manifest["kinematics"].update({
                "shoulderHeight": SHOULDER_Y,
                "upperArm": UPPER_ARM,
                "forearm": FOREARM,
                "toolOriginLocalY": WRIST_TOOL_OFFSET_Y,
                "toolTipsFromWrist": tips,
            })
        elif key == "servo_press":
            ram = next(o for o in descendants if o.name == "Ram")
            mins_r, maxs_r = local_bounds_in_node(ram, ram)
            manifest["kinematics"].update({
                "pressRamBaseY": PRESS_RAM_BASE_Y,
                "pressRamBottomOffsetY": round(mins_r[1], 4),
                "pressRamHalfX": round(maxs_r[0], 4),
                "pressRamHalfZ": round(maxs_r[2], 4),
                "pressColumnX": PRESS_COLUMN_X,
                "pressColumnZ": PRESS_COLUMN_Z,
                "pressColumnRadius": PRESS_COLUMN_R,
            })
        elif key == "shuttle_rgv":
            tt = next(o for o in descendants if o.name == "Turntable")
            mins_t, maxs_t = local_bounds_in_node(tt, tt)
            manifest["kinematics"].update({
                "shuttleDeckTopLocalY": round(maxs_t[1], 4),
                "shuttleTurntableHalfX": round(maxs_t[0], 4),
                "shuttleTurntableHalfZ": round(maxs_t[2], 4),
            })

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
        stats["meshObjects"] = sum(1 for o in descendants if o.type == "MESH")
        stats["nodes"] = nodes_present
        stats["fileSizeKB"] = round(glb_path.stat().st_size / 1024, 1)
        manifest["assets"][key] = stats
        roots.append((key, root))

    # 按展示网格摆位保存 .blend 与预览图
    layout = [(-13, -7), (0, -7), (12, -7), (23, -7), (-13, 7), (-2, 7), (9, 7), (19, 7), (-23, 7)]
    for (key, root), (x, y) in zip(roots, layout):
        root.location = Vector((x, -y, 0))
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))

    try:
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.light = "STUDIO"
        scene.display.shading.color_type = "MATERIAL"
        scene.display.shading.show_shadows = True
        scene.render.resolution_x = 1800
        scene.render.resolution_y = 1050
        cam_data = bpy.data.cameras.new("PreviewCam")
        cam = bpy.data.objects.new("PreviewCam", cam_data)
        scene.collection.objects.link(cam)
        scene.camera = cam
        cam.location = (2, -42, 24)
        target = Vector((2, 0, 3))
        direction = target - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        cam_data.lens = 32
        scene.render.filepath = str(RENDER_PATH)
        bpy.ops.render.render(write_still=True)
    except Exception as exc:
        print("Preview render skipped:", exc)

    (GLB_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print("BLENDER_ASSETS_DONE", json.dumps({
        "triangles": {k: v["triangles"] for k, v in manifest["assets"].items()},
        "sizes": {k: v["sizeMeters"] for k, v in manifest["assets"].items()},
        "kinematics": manifest["kinematics"],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
