"""用 Blender 构建 1:1 汽车工厂精细模型原型并导出 GLB 资产 + .blend 源文件 + 网格清单。

运行（Blender 5.x，后台模式）：
  E:/Blabder/blender.exe -b --python scripts/blender/build_blender_assets.py

坐标契约（与 Three.js 场景完全一致，单位：米）：
  Three.js 坐标 (x, y, z) → Blender 坐标 (x, -z, y)，导出 glTF 时 Blender +Z up → glTF +Y up，
  还原回 Three.js 后严格等于 (x, y, z)。脚本内所有尺寸参数直接按 Three.js (X宽/Y高/Z深) 书写。

层级契约（与 frontend/src/three/factoryScene.js 现有动画绑定一一对应）：
  - robot_arm.glb    : Shoulder(0,1.72,0) → Elbow(0,3.2,0) → Wrist(0,2.55,0) 嵌套 Empty 节点；
                       Wrist 下挂 ToolSpot / ToolSpray / ToolAssembly 三套工具，运行时按类型显示。
  - servo_press.glb  : Ram(0,5.15,0) 滑块节点，静态机身合并；滑块上下运动驱动冲压节拍。
  - coil_feeder.glb  : 开卷落料一体机（钢卷 + 涨缩芯轴 + 矫平辊箱 + 送料台）。
  - agv_carrier.glb  : 激光导航 AGV（剪叉举升 + 轮毂轮胎 + 安全触边 + 托盘料箱）。
  - car_vehicle.glb  : 轿车整车（放样曲面车身 + 玻璃 + 轮毂轮胎 + 灯具 + 后视镜）。
  - car_shell.glb    : 白车身/涂装车身壳体（无车轮，立柱窗框 + 底盘裙边 + 车顶曲面）。
  - weld_frame.glb   : 焊装线定位焊接台架与白车身骨架（纵梁 + 横梁 + 立柱 + 夹具钳口）。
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


def p(x, y, z):
    """Three.js (x,y,z) → Blender 坐标 (x,-z,y)。"""
    return (x, -z, y)


# Three.js 尺寸 (w along X, h along Y, d along Z) → Blender 本地盒体尺寸 (w, d, h)
def bsize(w, h, d):
    return (w, d, h)


MATERIALS_SPEC = {
    "RobotBody": ((0.95, 0.72, 0.06, 1.0), 0.25, 0.36),
    "DarkSteel": ((0.16, 0.20, 0.27, 1.0), 0.68, 0.34),
    "Steel": ((0.44, 0.50, 0.60, 1.0), 0.78, 0.28),
    "MetalLight": ((0.72, 0.78, 0.86, 1.0), 0.72, 0.26),
    "Rubber": ((0.06, 0.07, 0.09, 1.0), 0.05, 0.85),
    "Copper": ((0.78, 0.42, 0.20, 1.0), 0.85, 0.28),
    "CarBody": ((0.86, 0.90, 0.95, 1.0), 0.45, 0.24),
    "Glass": ((0.10, 0.18, 0.28, 1.0), 0.30, 0.12),
    "Tire": ((0.07, 0.08, 0.09, 1.0), 0.02, 0.88),
    "Rim": ((0.80, 0.84, 0.90, 1.0), 0.85, 0.22),
    "LightWhite": ((0.85, 0.95, 1.0, 1.0), 0.2, 0.2),
    "LightRed": ((0.9, 0.12, 0.14, 1.0), 0.2, 0.25),
    "Yellow": ((0.95, 0.74, 0.06, 1.0), 0.25, 0.4),
    "Cargo": ((0.56, 0.38, 0.20, 1.0), 0.05, 0.78),
    "Concrete": ((0.52, 0.56, 0.62, 1.0), 0.05, 0.85),
    "Blue": ((0.12, 0.46, 0.86, 1.0), 0.45, 0.3),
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


def transform_matrix(loc=(0, 0, 0), axis="y", rot_deg=0.0):
    """位置 loc 为 Three.js 坐标，axis 为圆柱默认轴向（Three.js y/x/z），rot_deg 附加旋转。"""
    pos = Matrix.Translation(Vector(p(*loc)))
    if axis == "x":
        base_rot = Matrix.Rotation(math.radians(90), 4, "Y")
    elif axis == "z":
        base_rot = Matrix.Rotation(math.radians(90), 4, "X")
    else:
        base_rot = Matrix.Identity(4)
    extra_rot = Matrix.Identity(4)
    if rot_deg:
        extra_rot = Matrix.Rotation(math.radians(rot_deg), 4, axis if axis != "y" else "Z")
    return pos @ base_rot @ extra_rot


class PartList:
    """按材质累积几何（直接在节点本地空间构建），合并为少量 Mesh，控制 draw call。"""

    def __init__(self):
        self.bms = {}

    def _bm(self, mat_name):
        if mat_name not in self.bms:
            self.bms[mat_name] = bmesh.new()
        return self.bms[mat_name]

    def box(self, w, h, d, x, y, z, mat_name, bevel=0.0, rz_deg=0.0):
        bm = self._bm(mat_name)
        # Blender 内轴对齐盒 (w, d, h)，中心在 P(x,y,z)
        size = bsize(w, h, d)
        # bmesh create_cube size=1 后缩放平移
        res = bmesh.ops.create_cube(bm, size=1.0)
        verts = res["verts"]
        # 旋转（若指定绕 Three Y 旋转）：在 Three 空间旋转 → Blender 绕 Z 反向? 直接用矩阵近似
        rot = Matrix.Identity(4)
        if rz_deg:
            # Three 绕 Y 旋转 rz_deg：在 Blender 中等价于绕 Z 旋转 -rz_deg? 验证：Three +X → Blender +X，
            # 绕 Blender Z 转 θ：X→(cosθ, sinθ,0)，映射回 Three 是 (cosθ, 0, -sinθ)，即绕 Three Y 转 θ（右手法则）。
            rot = Matrix.Rotation(math.radians(rz_deg), 4, "Z")
        for v in verts:
            local = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
            v.co = Vector(p(x, y, z)) + rot @ local
        if bevel > 0:
            edge_set = []
            seen = set()
            for v in verts:
                for e in v.link_edges:
                    if e not in seen:
                        seen.add(e)
                        edge_set.append(e)
            bmesh.ops.bevel(bm, geom=edge_set, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)

    def cyl(self, r_top, r_bottom, height, x, y, z, mat_name, axis="y", segments=16):
        bm = self._bm(mat_name)
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r_bottom, radius2=r_top, depth=height)
        mat = transform_matrix((x, y, z), axis=axis)
        for v in res["verts"]:
            v.co = mat @ v.co

    def sphere(self, r, x, y, z, mat_name, scale=(1, 1, 1), segments=16, rings=8):
        bm = self._bm(mat_name)
        res = bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=r)
        s = bsize(scale[0], scale[1], scale[2])
        for v in res["verts"]:
            v.co = Vector(p(x, y, z)) + Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))

    def tube(self, points, radius, mat_name, segments=8):
        """沿折线路径生成圆管（用于机械臂线缆/管线）。"""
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
        for r0, r1 in zip(rings[:-1], rings[1:]):
            for k in range(segments):
                k2 = (k + 1) % segments
                bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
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
            # 平滑曲面（倒角面与圆柱面平滑，硬边保持锐利）
            for poly in me.polygons:
                poly.use_smooth = True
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


# ============================ 1. 六轴机械臂 ============================

def build_robot_arm():
    root = make_empty("RobotArmRoot")
    parts = PartList()
    # 底座与回转台（含安装法兰与加强筋）
    parts.cyl(1.35, 1.55, 0.42, 0, 0.21, 0, "DarkSteel", segments=24)
    parts.cyl(1.14, 1.26, 0.22, 0, 0.53, 0, "MetalLight", segments=24)
    for ang in range(8):
        rad = math.radians(ang * 45)
        bx, bz = math.cos(rad) * 1.32, math.sin(rad) * 1.32
        parts.cyl(0.09, 0.09, 0.16, bx, 0.5, bz, "Steel", segments=6)
    parts.box(1.74, 0.84, 1.74, 0, 1.04, 0, "RobotBody", bevel=0.09)
    parts.box(1.3, 0.4, 1.3, 0, 1.62, 0, "RobotBody", bevel=0.06)
    # 底座后接线箱与波纹管
    parts.box(0.62, 0.56, 0.44, -0.65, 1.08, 1.04, "DarkSteel", bevel=0.04)
    parts.tube([(-0.65, 1.3, 1.1), (-0.82, 1.9, 1.05), (-0.72, 2.6, 0.7), (-0.5, 3.3, 0.5)], 0.09, "Rubber")
    parts.build_meshes("RobotBase", root)

    # 肩关节（大臂，沿 +Y 长 3.2m 到肘部）
    shoulder = make_empty("Shoulder", root, (0, 1.72, 0))
    sp = PartList()
    # 关节主驱动电机（水平轴沿 X）
    sp.cyl(0.62, 0.62, 1.42, 0, 0.12, 0, "DarkSteel", axis="x", segments=24)
    sp.cyl(0.46, 0.46, 0.26, 0.84, 0.12, 0, "MetalLight", axis="x", segments=20)
    sp.cyl(0.28, 0.28, 0.12, 1.02, 0.12, 0, "Yellow", axis="x", segments=12)
    # 大臂铸件（流线型箱体 + 减重筋板）
    sp.box(0.86, 2.6, 0.92, 0, 1.55, 0, "RobotBody", bevel=0.14)
    sp.box(1.1, 1.0, 0.62, -0.12, 0.55, 0, "RobotBody", bevel=0.1)
    sp.box(0.18, 2.2, 1.06, -0.48, 1.55, 0, "RobotBody", bevel=0.04)
    sp.box(0.18, 2.2, 1.06, 0.48, 1.55, 0, "RobotBody", bevel=0.04)
    # 配重块（大臂后方）
    sp.box(0.9, 0.86, 1.06, -0.38, -0.12, 0, "DarkSteel", bevel=0.08)
    # 肘部轴承座
    sp.cyl(0.58, 0.58, 1.08, 0, 3.2, 0, "DarkSteel", axis="x", segments=22)
    sp.cyl(0.4, 0.4, 0.14, -0.62, 3.2, 0, "Yellow", axis="x", segments=16)
    sp.tube([(0.42, 0.4, 0.55), (0.46, 1.4, 0.62), (0.36, 2.4, 0.6), (0.12, 3.2, 0.55)], 0.08, "Rubber")
    sp.build_meshes("RobotUpperArm", shoulder)

    # 肘关节（小臂，沿 +Y 长 2.55m 到腕部）
    elbow = make_empty("Elbow", shoulder, (0, 3.2, 0))
    ep = PartList()
    ep.cyl(0.5, 0.5, 1.05, 0, 0, 0, "DarkSteel", axis="x", segments=20)
    ep.box(0.68, 1.95, 0.72, 0, 1.15, 0, "RobotBody", bevel=0.11)
    ep.box(0.48, 0.72, 0.52, 0.06, 2.2, 0, "RobotBody", bevel=0.08)
    # 小臂驱动电机
    ep.cyl(0.26, 0.26, 0.72, -0.44, 0.35, 0.28, "DarkSteel", segments=16)
    ep.tube([(-0.34, 0.2, 0.42), (-0.36, 1.1, 0.5), (-0.18, 2.2, 0.4), (0, 2.55, 0.3)], 0.06, "Rubber")
    ep.cyl(0.42, 0.42, 0.44, 0, 2.55, 0, "DarkSteel", segments=18)
    ep.build_meshes("RobotForearm", elbow)

    # 腕关节（法兰 + 三套可切换工具）
    wrist = make_empty("Wrist", elbow, (0, 2.55, 0))
    wp = PartList()
    wp.cyl(0.32, 0.38, 0.44, 0, 0.24, 0, "MetalLight", segments=20)
    wp.cyl(0.42, 0.42, 0.14, 0, 0.5, 0, "DarkSteel", segments=20)
    # 工具快换法兰螺栓
    for ang in range(6):
        rad = math.radians(ang * 60)
        wp.cyl(0.04, 0.04, 0.1, math.cos(rad) * 0.32, 0.6, math.sin(rad) * 0.32, "Steel", segments=6)
    wp.build_meshes("RobotWrist", wrist)

    # 点焊钳（沿腕部本地 +Y 伸出，与上/小臂同一连杆轴向；C 型钳口夹持焊点）
    tool_spot = make_empty("ToolSpot", wrist, (0, 0.56, 0))
    tsp = PartList()
    tsp.box(0.46, 0.55, 0.46, 0, 0.28, 0, "DarkSteel", bevel=0.05)
    # C 型焊钳臂
    tsp.box(0.22, 0.85, 0.22, -0.3, 0.9, 0, "DarkSteel", bevel=0.03)
    tsp.box(0.68, 0.2, 0.22, -0.02, 1.28, 0, "DarkSteel", bevel=0.03)
    tsp.cyl(0.09, 0.09, 0.3, -0.24, 1.1, 0, "Copper", segments=12)
    tsp.cyl(0.09, 0.09, 0.3, 0.24, 1.1, 0, "Copper", segments=12)
    tsp.cyl(0.11, 0.11, 0.3, 0.0, 1.42, 0, "Copper", segments=12)
    tsp.build_meshes("ToolSpot", tool_spot)

    # 喷涂雾化器（钟形喷杯沿 +Y 延伸，保持原 mist 球位置视觉对齐）
    tool_spray = make_empty("ToolSpray", wrist, (0, 0.56, 0))
    tsm = PartList()
    tsm.box(0.42, 0.5, 0.42, 0, 0.2, 0, "MetalLight", bevel=0.05)
    tsm.cyl(0.2, 0.3, 0.85, 0, 0.78, 0, "MetalLight", segments=18)
    tsm.cyl(0.12, 0.38, 0.36, 0, 1.36, 0, "Steel", segments=22)
    tsm.cyl(0.22, 0.22, 0.56, 0.36, 0.62, 0, "Blue", segments=14)
    tsm.build_meshes("ToolSpray", tool_spray)

    # 总装拧紧枪 / 夹爪
    tool_asm = make_empty("ToolAssembly", wrist, (0, 0.56, 0))
    ta = PartList()
    ta.cyl(0.2, 0.22, 0.8, 0, 0.45, 0, "DarkSteel", segments=16)
    ta.box(0.3, 0.32, 0.72, 0, 0.96, 0, "MetalLight", bevel=0.03)
    ta.box(0.1, 0.42, 0.16, -0.22, 1.22, 0, "Steel")
    ta.box(0.1, 0.42, 0.16, 0.22, 1.22, 0, "Steel")
    ta.cyl(0.08, 0.1, 0.28, 0, 1.22, 0, "Copper", segments=10)
    ta.build_meshes("ToolAssembly", tool_asm)

    return root, ["RobotArmRoot", "Shoulder", "Elbow", "Wrist", "ToolSpot", "ToolSpray", "ToolAssembly"]


# ============================ 2. 伺服压力机 ============================

def build_servo_press():
    root = make_empty("ServoPressRoot")
    parts = PartList()
    # 混凝土底座与床身（T 型槽台面）
    parts.box(8.4, 0.5, 6.6, 0, 0.25, 0, "Concrete", bevel=0.06)
    parts.box(7.0, 1.0, 5.6, 0, 1.0, 0, "DarkSteel", bevel=0.08)
    parts.box(5.9, 0.44, 4.9, 0, 1.72, 0, "MetalLight", bevel=0.03)
    for i in range(5):
        parts.box(0.12, 0.08, 4.92, -2.2 + i * 1.1, 1.95, 0, "DarkSteel")
    # 四立柱（圆柱带拉杆螺母）+ 侧墙防护板
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.cyl(0.52, 0.58, 5.6, sx * 2.9, 4.4, sz * 2.15, "Steel", segments=20)
            parts.cyl(0.68, 0.68, 0.24, sx * 2.9, 7.2, sz * 2.15, "DarkSteel", segments=20)
            parts.box(0.42, 5.0, 4.8, sx * 3.28, 4.2, 0, "RobotBody", bevel=0.05)
    # 上横梁（机身顶冠）与加强筋
    parts.box(7.2, 1.75, 5.9, 0, 7.85, 0, "Steel", bevel=0.1)
    parts.box(6.3, 0.48, 5.0, 0, 8.95, 0, "RobotBody", bevel=0.06)
    for i in range(6):
        parts.box(0.16, 1.4, 6.0, -2.6 + i * 1.04, 7.85, 0, "DarkSteel")
    # 飞轮（大圆盘带轮辐槽）与主驱动电机、齿轮箱
    parts.cyl(1.55, 1.55, 0.85, -2.3, 9.2, 0, "DarkSteel", axis="x", segments=32)
    parts.cyl(1.2, 1.2, 0.9, -2.3, 9.2, 0, "Steel", axis="x", segments=28)
    parts.cyl(0.45, 0.45, 1.1, -2.3, 9.2, 0, "MetalLight", axis="x", segments=16)
    parts.box(2.5, 1.35, 2.45, 2.2, 9.2, 0, "DarkSteel", bevel=0.1)
    parts.cyl(0.52, 0.52, 1.8, 2.2, 10.2, 0, "Steel", segments=20)
    # 四组液压主缸
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.cyl(0.5, 0.5, 2.0, sx * 1.85, 6.6, sz * 1.25, "MetalLight", segments=18)
            parts.cyl(0.22, 0.22, 2.2, sx * 1.85, 5.2, sz * 1.25, "Steel", segments=12)
    # 前侧检修护栏、液压站、操作箱
    for px in (-3.3, -1.1, 1.1, 3.3):
        parts.box(0.12, 1.1, 0.12, px, 2.45, 3.15, "Yellow")
    parts.box(6.7, 0.1, 0.1, 0, 3.0, 3.15, "Yellow")
    parts.box(2.6, 1.4, 2.1, -4.6, 0.95, 3.2, "Blue", bevel=0.06)
    parts.cyl(0.36, 0.36, 1.3, -4.9, 1.9, 3.2, "MetalLight", segments=16)
    parts.cyl(0.36, 0.36, 1.3, -4.2, 1.9, 3.2, "MetalLight", segments=16)
    parts.build_meshes("PressStatic", root)

    ram = make_empty("Ram", root, (0, 5.15, 0))
    rp = PartList()
    rp.box(4.85, 1.65, 4.05, 0, 0, 0, "RobotBody", bevel=0.08)
    # 滑块四面加强筋与导柱套
    for sz in (-1, 1):
        rp.box(4.95, 0.22, 0.16, 0, 0.62, sz * 2.06, "DarkSteel")
        rp.box(4.95, 0.22, 0.16, 0, -0.62, sz * 2.06, "DarkSteel")
    rp.box(4.5, 0.32, 3.7, 0, 0.96, 0, "MetalLight", bevel=0.03)
    # 上模座（在滑块下方）
    rp.box(4.6, 0.42, 3.8, 0, -1.05, 0, "DarkSteel", bevel=0.04)
    for sx in (-1, 1):
        for sz in (-1, 1):
            rp.box(0.42, 1.25, 0.42, sx * 2.3, 0.75, sz * 1.85, "Steel")
    rp.build_meshes("PressRam", ram)
    return root, ["ServoPressRoot", "Ram"]


# ============================ 3. 开卷落料机 ============================

def build_coil_feeder():
    root = make_empty("CoilFeederRoot")
    p = PartList()
    p.box(5.2, 0.6, 4.0, 0, 0.3, 0, "DarkSteel", bevel=0.06)
    # 开卷钢卷（外圈 + 端面法兰 + 多道钢带环纹）
    p.cyl(1.45, 1.45, 2.2, -1.25, 2.25, 0, "Steel", axis="x", segments=32)
    for ring_x in (-0.82, -0.48, -0.14, 0.2, 0.54, 0.88):
        p.cyl(1.47, 1.47, 0.05, -1.25 + ring_x * 0.4, 2.25, 0, "MetalLight", axis="x", segments=28)
    for side in (-1, 1):
        p.cyl(1.52, 1.52, 0.1, -1.25 + side * 1.15, 2.25, 0, "DarkSteel", axis="x", segments=28)
        p.cyl(0.62, 0.62, 0.18, -1.25 + side * 1.22, 2.25, 0, "Yellow", axis="x", segments=16)
    # 开卷机架立柱
    for side in (-1, 1):
        p.box(0.5, 2.3, 0.5, -1.25, 1.5, side * 1.45, "Blue", bevel=0.05)
    # 矫平辊箱（可见多组矫平辊）
    p.box(2.2, 1.5, 2.6, 1.35, 1.45, 0, "DarkSteel", bevel=0.08)
    for i in range(5):
        p.cyl(0.2, 0.2, 2.3, 0.7 + i * 0.32, 2.28, 0, "MetalLight", axis="x", segments=12)
    p.cyl(0.42, 0.42, 1.1, 1.35, 2.55, -1.55, "Steel", axis="z", segments=16)
    # 送料导板与落料台
    p.box(3.8, 0.12, 1.8, 2.2, 1.62, 0, "MetalLight")
    p.box(1.6, 1.1, 2.4, 3.2, 1.0, 0, "Steel", bevel=0.04)
    p.build_meshes("CoilFeeder", root)
    return root, ["CoilFeederRoot"]


# ============================ 4. AGV 转运车 ============================

def build_agv():
    root = make_empty("AgvRoot")
    p = PartList()
    p.box(3.9, 0.36, 2.2, 0, 0.36, 0, "DarkSteel", bevel=0.06)
    p.box(3.6, 0.58, 1.92, 0, 0.78, 0, "Yellow", bevel=0.08)
    # 黑色安全触边条
    for sz in (-1, 1):
        p.box(3.7, 0.12, 0.12, 0, 0.92, sz * 0.99, "Rubber")
    # 剪叉举升与台面
    for sx in (-0.8, 0.8):
        p.box(1.2, 0.1, 0.14, sx, 1.18, -0.5, "Steel", rz_deg=22)
        p.box(1.2, 0.1, 0.14, sx, 1.18, 0.5, "Steel", rz_deg=-22)
    p.box(3.1, 0.2, 1.74, 0, 1.36, 0, "MetalLight", bevel=0.03)
    # 车轮与轮毂
    for sx in (-1.2, 1.2):
        for sz in (-1.0, 1.0):
            p.cyl(0.38, 0.38, 0.28, sx, 0.38, sz, "Tire", axis="z", segments=20)
            p.cyl(0.2, 0.2, 0.3, sx, 0.38, sz * 1.02, "Rim", axis="z", segments=12)
    # 激光雷达导航塔、操作屏与警示灯
    p.cyl(0.24, 0.28, 0.36, 1.35, 1.6, -0.6, "DarkSteel", segments=16)
    p.cyl(0.26, 0.26, 0.14, 1.35, 1.84, -0.6, "Glass", segments=16)
    p.box(0.32, 0.42, 0.18, 1.55, 1.68, 0.35, "DarkSteel", bevel=0.03)
    p.cyl(0.08, 0.08, 0.16, 1.55, 1.96, 0.35, "LightWhite", segments=10)
    # 托盘 + 料箱
    p.box(2.4, 0.14, 1.5, -0.1, 1.52, 0, "Cargo")
    p.box(1.8, 0.72, 1.2, -0.1, 1.96, 0, "Cargo", bevel=0.03)
    p.box(0.1, 0.12, 0.7, 2.0, 0.78, 0, "LightWhite")
    p.build_meshes("AGV", root)
    return root, ["AgvRoot"]


# ============================ 5. 轿车整车（放样车身） ============================

def add_lofted_body(parts, mat_name, rings):
    """按横截面环（Three 坐标点序列）放样闭合车身曲面。rings 为 [[(x,y,z),...], ...] 且各环顶点数一致。"""
    bm = parts._bm(mat_name)
    v_rings = []
    for ring in rings:
        v_rings.append([bm.verts.new(Vector(p(*pt))) for pt in ring])
    n = len(v_rings[0])
    for i in range(len(v_rings) - 1):
        r0, r1 = v_rings[i], v_rings[i + 1]
        for k in range(n):
            k2 = (k + 1) % n
            bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
    bm.faces.new(v_rings[0][::-1])
    bm.faces.new(v_rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.04, segments=2, affect="EDGES", clamp_overlap=True)


def car_ring(x, wh, yb, yt, yw):
    return [
        (x, yw, -wh * 0.96),
        (x, yb, -wh * 0.76),
        (x, yb, wh * 0.76),
        (x, yw, wh * 0.96),
        (x, yt - 0.03, wh * 0.92),
        (x, yt, wh * 0.72),
        (x, yt, -wh * 0.72),
        (x, yt - 0.03, -wh * 0.92),
    ]


def build_car(is_vehicle):
    name = "CarVehicleRoot" if is_vehicle else "CarShellRoot"
    root = make_empty(name)
    body_mat = "CarBody"
    # 四门轿车放样截面：(x, 半宽, 裙底高, 顶面高, 腰线高)
    specs = [
        (-2.32, 0.86, 0.50, 1.06, 0.62),
        (-2.12, 0.94, 0.46, 1.12, 0.66),
        (-1.45, 0.95, 0.44, 1.12, 0.68),
        (0.00, 0.95, 0.44, 1.12, 0.68),
        (1.45, 0.95, 0.44, 1.12, 0.68),
        (2.10, 0.92, 0.46, 1.10, 0.64),
        (2.34, 0.82, 0.52, 1.04, 0.62),
    ]
    fixed_rings = [car_ring(x, wh, yb, yt, yw) for (x, wh, yb, yt, yw) in specs]
    parts = PartList()
    add_lofted_body(parts, body_mat, fixed_rings)

    # 侧窗带（玻璃在总装才安装；涂装车间白车身仅保留窗框立柱）+ 前后风挡
    wind = PartList()
    if is_vehicle:
        for sz in (-1, 1):
            wind.box(2.25, 0.56, 0.05, -0.2, 1.46, sz * 0.83, "Glass")
    wbm = wind._bm("Glass")
    quad_faces = []
    def quad(a, b, c, d, mat_name):
        bmesh_target = wind._bm(mat_name)
        vs = [bmesh_target.verts.new(Vector(p(*pt))) for pt in (a, b, c, d)]
        quad_faces.append(bmesh_target.faces.new(vs))
    if is_vehicle:
        quad((1.1, 1.12, -0.8), (0.52, 1.72, -0.66), (0.52, 1.72, 0.66), (1.1, 1.12, 0.8), "Glass")
        quad((-1.5, 1.12, 0.8), (-1.0, 1.72, 0.66), (-1.0, 1.72, -0.66), (-1.5, 1.12, -0.8), "Glass")
        bmesh.ops.solidify(wbm, geom=quad_faces, thickness=0.04)

    # 车顶盖与 A/B/C 立柱（车身色）
    parts.box(1.56, 0.08, 1.36, -0.24, 1.74, 0, body_mat, bevel=0.03)
    for sz in (-1, 1):
        parts.box(0.12, 0.68, 0.09, 0.82, 1.4, sz * 0.78, body_mat, rz_deg=-32)
        parts.box(0.1, 0.62, 0.08, -0.22, 1.42, sz * 0.83, body_mat)
        parts.box(0.12, 0.68, 0.09, -1.24, 1.4, sz * 0.78, body_mat, rz_deg=30)

    # 车轮（整车有轮胎轮毂；白车身/涂装车身在滑撬上不带车轮）
    if is_vehicle:
        for sx in (-1.46, 1.46):
            for sz in (-0.88, 0.88):
                parts.cyl(0.36, 0.36, 0.26, sx, 0.42, sz, "Tire", axis="z", segments=28)
                parts.cyl(0.22, 0.22, 0.28, sx, 0.42, sz * 1.01, "Rim", axis="z", segments=18)

    # 底盘裙边/滑撬支撑与前格栅、保险杠
    parts.box(4.4, 0.16, 1.68, 0, 0.4, 0, "DarkSteel", bevel=0.03)
    parts.box(0.22, 0.22, 1.66, 2.3, 0.62, 0, "DarkSteel", bevel=0.04)
    parts.box(0.22, 0.22, 1.66, -2.3, 0.62, 0, "DarkSteel", bevel=0.04)
    if is_vehicle:
        parts.box(0.08, 0.24, 0.96, 2.36, 0.88, 0, "DarkSteel")
        parts.box(0.08, 0.14, 0.42, 2.3, 0.98, -0.56, "LightWhite")
        parts.box(0.08, 0.14, 0.42, 2.3, 0.98, 0.56, "LightWhite")
        parts.box(0.08, 0.14, 0.44, -2.3, 0.98, -0.56, "LightRed")
        parts.box(0.08, 0.14, 0.44, -2.3, 0.98, 0.56, "LightRed")
        for sz in (-1, 1):
            parts.box(0.24, 0.14, 0.2, 0.82, 1.24, sz * 1.02, body_mat, bevel=0.03)

    parts.build_meshes("CarVehicle" if is_vehicle else "CarShell", root)
    wind.build_meshes("CarGlass", root)
    return root, [name]


# ============================ 6. 焊装定位台架 ============================

def build_weld_frame():
    root = make_empty("WeldFrameRoot")
    p = PartList()
    p.box(4.5, 0.24, 1.95, 0, 0.52, 0, "DarkSteel")
    for sx in (-2.1, 2.1):
        for sz in (-0.85, 0.85):
            p.box(0.16, 0.5, 0.16, sx, 0.25, sz, "Steel")
    # 白车身骨架：纵梁、横梁、A/B/C 柱与顶框
    p.box(4.3, 0.16, 0.16, 0, 0.82, -0.86, "MetalLight")
    p.box(4.3, 0.16, 0.16, 0, 0.82, 0.86, "MetalLight")
    for rx in (-1.4, -0.2, 0.85, 1.9):
        p.box(0.16, 0.14, 1.8, rx, 0.84, 0, "Steel")
    for sz in (-1, 1):
        p.box(0.12, 0.95, 0.12, 0.9, 1.3, sz * 0.8, "Steel", rz_deg=-25)
        p.box(0.12, 0.95, 0.12, -0.2, 1.3, sz * 0.82, "Steel")
        p.box(0.12, 0.95, 0.12, -1.35, 1.3, sz * 0.8, "Steel", rz_deg=22)
        p.box(2.4, 0.1, 0.12, -0.2, 1.76, sz * 0.68, "MetalLight")
    # 夹具钳口与气缸（焊装工位特征）
    for rx in (-1.7, 0.5, 1.7):
        for sz in (-1, 1):
            p.cyl(0.09, 0.09, 0.42, rx, 0.9, sz * 1.08, "Copper", segments=10)
            p.box(0.12, 0.32, 0.2, rx, 1.15, sz * 1.0, "Yellow")
    p.build_meshes("WeldFrame", root)
    return root, ["WeldFrameRoot"]


def build_stamped_panel():
    """冲压覆盖件（车门内板冲压件）：曲面拉伸的梯形面板 + 加强筋与法兰边。"""
    root = make_empty("StampedPanelRoot")
    # 横截面环沿长度方向放样（4 个横截面）
    def ring(x, half_w, top_y, edge_y):
        return [
            (x, edge_y, -half_w),
            (x, top_y, -half_w * 0.58),
            (x, top_y + 0.03, 0),
            (x, top_y, half_w * 0.58),
            (x, edge_y, half_w),
            (x, edge_y - 0.04, half_w * 0.94),
            (x, top_y - 0.05, 0),
            (x, edge_y - 0.04, -half_w * 0.94),
        ]
    specs = [(-2.0, 0.85, 0.18, 0.06), (-1.2, 1.15, 0.26, 0.1), (1.2, 1.15, 0.26, 0.1), (2.0, 0.85, 0.18, 0.06)]
    p = PartList()
    bm = p._bm("MetalLight")
    v_rings = []
    for sp in specs:
        v_rings.append([bm.verts.new(Vector(p)) for p in ring(*sp)])
    n = len(v_rings[0])
    for i in range(len(v_rings) - 1):
        r0, r1 = v_rings[i], v_rings[i + 1]
        for k in range(n):
            k2 = (k + 1) % n
            bm.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.03)
    # 加强筋压型（3 条冲压加强肋）
    for rz in (-0.45, 0, 0.45):
        p.box(2.2, 0.05, 0.12, 0, 0.28, rz, "MetalLight")
    p.build_meshes("StampedPanel", root)
    return root, ["StampedPanelRoot"]


def move_root_children_offset(root, offset):
    """保持各子对象与孙对象的父子关系不动（只移动根 Empty，子对象 local 坐标不变）。"""
    root.location = Vector(root.location) + Vector(offset)


def hierarchy_bounds_meshes(objs):
    """计算一批 Mesh 在 Three.js 坐标系下的包围盒尺寸与三角面数。"""
    import numpy as np
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    tris = 0
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        if o.type != "MESH":
            continue
        me = o.data
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        # 世界矩阵 → Blender 坐标 → 转回 Three.js (x, z, -y)
        mw = o.matrix_world
        for v in me.vertices:
            w = mw @ v.co
            tx, ty, tz = w.x, w.z, -w.y
            for idx, val in enumerate((tx, ty, tz)):
                mins[idx] = min(mins[idx], val)
                maxs[idx] = max(maxs[idx], val)
    size = [round(maxs[i] - mins[i], 4) if maxs[i] >= mins[i] else 0 for i in range(3)]
    return {"sizeMeters": size, "minThree": [round(v, 3) for v in mins], "maxThree": [round(v, 3) for v in maxs], "triangles": tris}


def all_descendants(root):
    out = []
    def walk(o):
        out.append(o)
        for c in o.children:
            walk(c)
    walk(root)
    return out


def main():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for d in list(bpy.data.meshes):
        if d.users == 0:
            bpy.data.meshes.remove(d)

    GLB_DIR.mkdir(parents=True, exist_ok=True)
    RENDER_PATH.parent.mkdir(parents=True, exist_ok=True)
    # 确保集合里没有干扰导出
    builders = [
        ("robot_arm", build_robot_arm),
        ("servo_press", build_servo_press),
        ("coil_feeder", build_coil_feeder),
        ("agv_carrier", build_agv),
        ("car_vehicle", lambda: build_car(True)),
        ("car_shell", lambda: build_car(False)),
        ("weld_frame", build_weld_frame),
        ("stamped_panel", build_stamped_panel),
    ]

    manifest = {"generator": "Blender " + bpy.app.version_string, "units": "meters", "coordinateSpace": "threejs-yup", "assets": {}}
    # 先按网格排列原点构建所有原型（构建时全部在原点，之后移动到网格展示位保存 .blend，但 GLB 必须每个资产在原点导出）
    # 方案：逐个在清空场景后构建 → 导出 GLB → 移动到网格位置 → 最后保存完整 .blend 并渲染预览图。
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # 重载材质函数会重新创建材质
    roots = []
    for key, fn in builders:
        root, expected_nodes = fn()
        nodes_present = []
        for o in all_descendants(root):
            nodes_present.append(o.name)
        for req in expected_nodes:
            assert req in nodes_present, f"缺少节点 {req} in {key}"
        bpy.context.view_layer.update()
        descendants = all_descendants(root)
        stats = hierarchy_bounds_meshes(descendants)
        # 选中该资产全部对象单独导出 GLB（原点局部坐标）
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

    # 把各原型摆成预览网格，保存 .blend 并渲染预览图
    layout = [(-10, -6), (0, -6), (9, -6), (-10, 5), (-2, 5), (6, 5), (15, 5), (-18, 5)]
    for (key, root), (x, y) in zip(roots, layout):
        # Blender 地面平面：把资产放在 z 地面以上（原点在 Blender Z=0 地面），移动 Empty 的 XY 即可
        root.location = Vector((x, -y, 0))
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))

    # Workbench 快速渲染预览（无需 GPU/OpenGL 上下文依赖高版本，Workbench 支持后台离屏）
    try:
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.light = "STUDIO"
        scene.display.shading.color_type = "MATERIAL"
        scene.display.shading.show_shadows = True
        scene.render.resolution_x = 1600
        scene.render.resolution_y = 900
        cam_data = bpy.data.cameras.new("PreviewCam")
        cam = bpy.data.objects.new("PreviewCam", cam_data)
        scene.collection.objects.link(cam)
        scene.camera = cam
        cam.location = (3, -38, 22)
        # 让相机对准 (2, -1, 3)（Blender 坐标）
        target = Vector((2, -1, 3))
        direction = target - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        cam_data.lens = 32
        scene.render.filepath = str(RENDER_PATH)
        bpy.ops.render.render(write_still=True)
    except Exception as exc:
        print("Preview render skipped:", exc)

    (GLB_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print("BLENDER_ASSETS_DONE", json.dumps({k: v["triangles"] for k, v in manifest["assets"].items()}))


if __name__ == "__main__":
    main()
