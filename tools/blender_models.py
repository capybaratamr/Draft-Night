"""Builds the tournament fighters, trophy and ball in Blender and renders them to public/models/.

In Blender (Scripting tab, or through MCP):
    ROOT = r"path/to/bball-draft"; exec(open(ROOT + "/tools/blender_models.py").read())
It works in its own scene called DraftNight and leaves other scenes alone.
The joint positions come from tools/poses.json (the same ones public/fx.js uses), so the
eyes and auras drawn by the game line up with the renders.
"""
import bpy, bmesh, json, math, os
from mathutils import Vector, Matrix

POSES = json.load(open(os.path.join(ROOT, "tools", "poses.json")))
OUT = os.path.join(ROOT, "public", "models")
YAWS = [-45, -22, 0, 25, 50]
os.makedirs(OUT, exist_ok=True)

# How far each joint sits toward the camera, per pose, so turning the figure shows real depth.
DEPTH = {
    "stance": {"fl": .06, "fr": -.06, "hl": .05, "hr": -.02},
    "ready": {"fl": .10, "fr": -.10, "kl": .10, "kr": -.04, "el": .06, "er": .04, "hl": .16, "hr": .12, "head": .05},
    "walkA": {"kl": .12, "fl": .18, "kr": -.10, "fr": -.18, "hl": -.12, "hr": .12},
    "walkB": {"kl": -.10, "fl": -.18, "kr": .12, "fr": .18, "hl": .12, "hr": -.12},
    "crouch": {"kl": .16, "kr": .10, "hl": .14, "hr": .18, "head": .07, "neck": .05},
    "fly": {"kl": .14, "fl": -.06, "kr": -.06, "fr": -.18, "hr": .12, "er": .08, "hl": -.14},
    "slam": {"kl": .10, "fl": -.04, "kr": -.04, "fr": -.14, "hr": .16, "er": .10, "hl": -.12},
    "catch": {"fl": .05, "fr": -.05, "hr": .10, "er": .06},
}

if "DraftNight" in bpy.data.scenes:
    old = bpy.data.scenes["DraftNight"]
    for ob in list(old.collection.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    scene = old
else:
    scene = bpy.data.scenes.new("DraftNight")
bpy.context.window.scene = scene


def shader(name, tint=(1, 1, 1), rim=1.0, fill=0.045):
    """A self-lit material: bright at the silhouette edge, faint key light inside."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    new = nt.nodes.new
    out, emit = new("ShaderNodeOutputMaterial"), new("ShaderNodeEmission")
    facing = new("ShaderNodeLayerWeight")
    facing.inputs["Blend"].default_value = 0.5
    edge = new("ShaderNodeMapRange")
    edge.inputs["From Min"].default_value, edge.inputs["From Max"].default_value = 0.42, 0.92
    geo = new("ShaderNodeNewGeometry")

    def lit(direction, strength, power):
        dot = new("ShaderNodeVectorMath"); dot.operation = "DOT_PRODUCT"
        nt.links.new(geo.outputs["Normal"], dot.inputs[0])
        dot.inputs[1].default_value = Vector(direction).normalized()
        clamp = new("ShaderNodeClamp")
        nt.links.new(dot.outputs["Value"], clamp.inputs["Value"])
        pw = new("ShaderNodeMath"); pw.operation = "POWER"
        nt.links.new(clamp.outputs["Result"], pw.inputs[0]); pw.inputs[1].default_value = power
        mul = new("ShaderNodeMath"); mul.operation = "MULTIPLY"
        nt.links.new(pw.outputs[0], mul.inputs[0]); mul.inputs[1].default_value = strength
        return mul.outputs[0]

    def add(a, b):
        m = new("ShaderNodeMath"); m.operation = "ADD"
        nt.links.new(a, m.inputs[0]); nt.links.new(b, m.inputs[1])
        return m.outputs[0]

    nt.links.new(facing.outputs["Facing"], edge.inputs["Value"])
    r = new("ShaderNodeMath"); r.operation = "MULTIPLY"
    nt.links.new(edge.outputs["Result"], r.inputs[0]); r.inputs[1].default_value = rim
    total = add(add(r.outputs[0], lit((-.6, -.5, .7), fill, 2.0)), lit((.9, .25, .3), fill * 2.6, 3.0))
    col = new("ShaderNodeVectorMath"); col.operation = "SCALE"
    col.inputs[0].default_value = tint
    nt.links.new(total, col.inputs["Scale"])
    nt.links.new(col.outputs[0], emit.inputs["Color"])
    nt.links.new(emit.outputs[0], out.inputs["Surface"])
    return mat


def mesh_object(name, bm, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = smooth
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def ball(bm, c, rx, ry=None, rz=None, rot=None):
    m = Matrix.Translation(c) @ (rot.to_4x4() if rot else Matrix()) @ Matrix.Diagonal((rx, ry or rx, rz or rx, 1))
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1, matrix=m)


def capsule(bm, a, b, ra, rb, bulge=0.0, at=0.35):
    steps = max(4, int((b - a).length / (min(ra, rb) * 0.35)) + 1)
    for i in range(steps + 1):
        t = i / steps
        r = ra + (rb - ra) * t + bulge * math.exp(-((t - at) / 0.2) ** 2)
        ball(bm, a.lerp(b, t), r)


def joint(pose_name, pose, j):
    x, y = pose[j]
    return Vector((x, -DEPTH.get(pose_name, {}).get(j, 0.0), -y))


def figure(pose_name):
    pose = POSES[pose_name]
    J = {j: joint(pose_name, pose, j) for j in pose}
    skin = shader("dn_body")
    bm = bmesh.new()
    # legs: heavy thighs, defined calves, narrow ankles
    for s in ("l", "r"):
        capsule(bm, J["hip"] + Vector((0.035 if s == "r" else -0.035, 0, 0)), J["k" + s], .062, .036, .010, .3)
        capsule(bm, J["k" + s], J["f" + s], .036, .022, .012, .28)
    # arms: shoulders, biceps, forearms
    for s in ("l", "r"):
        ball(bm, J["s" + s], .058)
        capsule(bm, J["s" + s], J["e" + s], .040, .027, .012, .45)
        capsule(bm, J["e" + s], J["h" + s], .029, .018, .008, .25)
    # torso: pelvis, narrow waist, ribcage, wide chest and traps
    hip, neck = J["hip"], J["neck"]
    up = (neck - hip).normalized()
    side = (J["sr"] - J["sl"]).normalized()
    front = side.cross(up).normalized()
    if front.y > 0:
        front = -front
    length = (neck - hip).length
    ball(bm, hip, .078, .055, .060)
    capsule(bm, hip + up * length * .1, hip + up * length * .45, .068, .068)
    capsule(bm, hip + up * length * .45, hip + up * length * .70, .070, .082)
    ball(bm, hip + up * length * .71 - front * .004, .098, .040, .044)                        # one broad chest
    for d in (-1, 1):
        capsule(bm, neck - up * .015, J["sr" if d > 0 else "sl"], .040, .030)                 # traps
        ball(bm, hip + up * length * .66 + side * d * .075 - front * .012, .045)             # lats
    capsule(bm, neck - up * .02, J["head"], .034, .030)
    body = mesh_object("body_" + pose_name, bm, skin)
    remesh = body.modifiers.new("remesh", "REMESH")
    remesh.mode, remesh.voxel_size, remesh.use_smooth_shade = "VOXEL", 0.0075, True
    smooth = body.modifiers.new("smooth", "SMOOTH")
    smooth.factor, smooth.iterations = 0.6, 4
    parts = [body]

    # head, spiked hair, hands with fingers, shorts and sneakers stay crisp
    bm = bmesh.new()
    head = J["head"] + Vector((0, 0, .012))
    ball(bm, head, .052, .055, .066)
    ball(bm, head + Vector((0, -.012, -.032)), .036, .038, .034)  # jaw
    parts.append(mesh_object("head_" + pose_name, bm, skin))

    bm = bmesh.new()
    spikes = [(-.085, .0, .045), (-.070, .02, .095), (-.030, -.02, .130), (.0, .0, .155), (.032, .02, .128),
              (.070, -.01, .105), (.060, .05, .060), (-.045, .06, .075), (.01, -.055, .095), (-.055, -.04, .070)]
    for x, y, z in spikes:
        tip = Vector((x, y, z))
        base = head + Vector((x * .35, y * .35, .030))
        direction = (head + tip) - base
        m = Matrix.Translation(base + direction / 2) @ direction.to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=.026, radius2=0, depth=direction.length, matrix=m)
    parts.append(mesh_object("hair_" + pose_name, bm, shader("dn_hair", rim=0.95, fill=0.035), smooth=False))

    bm = bmesh.new()
    for s in ("l", "r"):
        wrist, elbow = J["h" + s], J["e" + s]
        d = (wrist - elbow).normalized()
        across = d.cross(Vector((0, 1, 0))).normalized()
        ball(bm, wrist + d * .012, .025)
        for f in range(4):
            k = f - 1.5
            root = wrist + d * .022 + across * k * .013
            capsule(bm, root, root + d * .040 + across * k * .009, .0085, .0055)
        t = 1 if s == "l" else -1
        capsule(bm, wrist + across * t * .02, wrist + across * t * .045 + d * .022, .010, .007)
    parts.append(mesh_object("hands_" + pose_name, bm, skin))

    bm = bmesh.new()
    ball(bm, hip - up * .01, .088, .065, .050)
    for s in ("l", "r"):
        a = J["hip"] + Vector((0.04 if s == "r" else -0.04, 0, -.01))
        capsule(bm, a, a.lerp(J["k" + s], .72), .062, .052)
    shorts = mesh_object("shorts_" + pose_name, bm, shader("dn_shorts", rim=1.0, fill=0.09))
    r2 = shorts.modifiers.new("remesh", "REMESH")
    r2.mode, r2.voxel_size, r2.use_smooth_shade = "VOXEL", 0.007, True
    parts.append(shorts)

    bm = bmesh.new()
    for s, d in (("l", -1), ("r", 1)):
        ankle = J["f" + s]
        ball(bm, ankle + Vector((d * .006, 0, .012)), .030, .032, .036)
        capsule(bm, ankle + Vector((0, 0, .002)), ankle + Vector((d * .060, -.040, -.004)), .027, .022)
        capsule(bm, ankle + Vector((-d * .008, .006, -.016)), ankle + Vector((d * .064, -.042, -.018)), .011, .011)
    parts.append(mesh_object("shoes_" + pose_name, bm, shader("dn_shoes", rim=1.0, fill=0.13)))
    return parts


def lathe(name, profile, mat, segments=48):
    """Spin (radius, height) pairs around the vertical axis."""
    bm = bmesh.new()
    rings = [[bm.verts.new((r * math.cos(a), r * math.sin(a), z))
              for a in (math.tau * i / segments for i in range(segments))] for r, z in profile]
    for lo, hi in zip(rings, rings[1:]):
        for i in range(segments):
            bm.faces.new((lo[i], lo[(i + 1) % segments], hi[(i + 1) % segments], hi[i]))
    return mesh_object(name, bm, mat)


def curve(name, points, bevel, mat):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution = "3D", bevel, 4
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(points) - 1)
    for bp, p in zip(sp.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    cu.materials.append(mat)
    ob = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(ob)
    return ob


def metal(name, color):
    """Gold or leather: lit from the upper left with a sharp highlight, no scene lights needed."""
    mat = shader(name, tint=color, rim=0.55, fill=0.55)
    return mat


cam_data = bpy.data.cameras.new("dn_cam")
cam_data.type = "ORTHO"
cam = bpy.data.objects.new("dn_cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.rotation_euler = (math.radians(90), 0, 0)
r = scene.render
r.engine = "BLENDER_EEVEE"
r.film_transparent = True
r.image_settings.file_format = "PNG"
r.image_settings.color_mode = "RGBA"
r.image_settings.compression = 100
scene.view_settings.view_transform = "Standard"


def shoot(path, width, height, center_z, ortho):
    r.resolution_x, r.resolution_y, r.resolution_percentage = width, height, 100
    cam.location = (0, -5, center_z)
    cam_data.ortho_scale = ortho
    r.filepath = path
    bpy.ops.render.render(write_still=True)


def clear():
    for ob in list(scene.collection.objects):
        if ob != cam:
            bpy.data.objects.remove(ob, do_unlink=True)


def render_figures(names):
    for name in names:
        clear()
        parts = figure(name)
        turn = bpy.data.objects.new("turn", None)
        scene.collection.objects.link(turn)
        for p in parts:
            p.parent = turn
        for yaw in YAWS:
            turn.rotation_euler = (0, 0, math.radians(yaw))
            # feet at y=0 in the game; the frame runs from 1.3 body heights up to 0.083 below
            shoot(os.path.join(OUT, f"{name}_{YAWS.index(yaw)}.png"), 376, 400, 0.6085, 1.383)


def render_props():
    clear()
    gold = metal("dn_gold", (1.0, 0.70, 0.18))
    dark = metal("dn_base", (0.35, 0.22, 0.12))
    lathe("cup", [(0.001, .50), (.07, .51), (.16, .58), (.22, .72), (.25, .92), (.275, .96), (.255, .965), (.225, .93), (.001, .80)], gold)
    lathe("stem", [(.07, .24), (.035, .34), (.032, .44), (.06, .50), (.07, .51)], gold)
    lathe("base", [(.001, .02), (.21, .02), (.21, .13), (.16, .15), (.14, .23), (.001, .25)], dark)
    lathe("band", [(.215, .06), (.222, .07), (.222, .10), (.215, .11)], gold)
    for d in (-1, 1):
        curve(f"handle{d}", [(d * .24, 0, .92), (d * .38, 0, .86), (d * .34, 0, .70), (d * .19, 0, .66)], .022, gold)
    shoot(os.path.join(OUT, "trophy.png"), 320, 400, 0.50, 1.02)
    clear()
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=5, radius=.45)
    mesh_object("ball", bm, metal("dn_leather", (1.0, 0.42, 0.08)))
    seam = shader("dn_seam", tint=(0.12, 0.05, 0.02), rim=0.2, fill=0.5)
    def ring(name, fn):
        curve(name, [fn(math.tau * i / 24) for i in range(25)], .014, seam)
    ring("s1", lambda a: (.452 * math.cos(a), .452 * math.sin(a), 0))
    ring("s2", lambda a: (0, .452 * math.cos(a), .452 * math.sin(a)))
    for d in (-1, 1):
        ring(f"s{d}", lambda a: (d * (.30 + .08 * math.cos(2 * a)), .452 * math.sin(a) * .74, .452 * math.cos(a) * .74))
    bpy.data.objects["s1"].parent = None
    turn = bpy.data.objects.new("turn", None)
    scene.collection.objects.link(turn)
    for ob in scene.collection.objects:
        if ob not in (cam, turn):
            ob.parent = turn
    turn.rotation_euler = (math.radians(14), math.radians(-18), math.radians(20))
    shoot(os.path.join(OUT, "ball.png"), 200, 200, 0, 0.96)
