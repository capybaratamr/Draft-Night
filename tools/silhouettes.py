"""Renders the basketball-pose silhouettes used on the player cards to public/art/.

    blender --background --factory-startup --python tools/silhouettes.py -- <project folder>
Original mannequin figures (no hair, no likeness, no logos). Reuses the body builder
from blender_models.py.
"""
import bpy, math, os, sys

ROOT = sys.argv[sys.argv.index("--") + 1]
exec(open(os.path.join(ROOT, "tools", "blender_models.py")).read())
OUT = os.path.join(ROOT, "public", "art")
os.makedirs(OUT, exist_ok=True)

# x to the right, y up is negative, feet near 0; same joints as tools/poses.json.
# "ball" is where the ball sits.
def pose(head, neck, hip, sl, el, hl, sr, er, hr, kl, fl, kr, fr, ball):
    keys = "head neck hip sl el hl sr er hr kl fl kr fr".split()
    return dict(zip(keys, (head, neck, hip, sl, el, hl, sr, er, hr, kl, fl, kr, fr))), ball

CARD = {
    "jumper": pose((.02, -.98), (.01, -.88), (-.02, -.56), (-.13, -.85), (-.20, -.96), (-.05, -1.07), (.15, -.85), (.20, -1.00), (.11, -1.13),
                   (-.10, -.33), (-.11, -.09), (.08, -.34), (.04, -.11), (.06, -1.20)),
    "dunk": pose((.00, -.92), (-.02, -.82), (-.10, -.52), (-.16, -.79), (-.33, -.74), (-.45, -.90), (.13, -.81), (.24, -1.00), (.29, -1.19),
                 (-.28, -.34), (-.42, -.18), (.14, -.40), (.02, -.18), (.32, -1.27)),
    "dribble": pose((.08, -.80), (.05, -.71), (-.06, -.42), (-.10, -.70), (-.28, -.66), (-.34, -.80), (.19, -.64), (.31, -.47), (.34, -.30),
                    (-.24, -.24), (-.34, 0), (.17, -.22), (.20, 0), (.36, -.17)),
    "pass": pose((.06, -.89), (.04, -.79), (-.02, -.47), (-.10, -.76), (-.02, -.62), (.20, -.68), (.17, -.74), (.29, -.66), (.34, -.70),
                 (-.17, -.26), (-.27, 0), (.16, -.25), (.23, 0), (.40, -.70)),
    "block": pose((.00, -.99), (.00, -.89), (.00, -.57), (-.15, -.86), (-.27, -.72), (-.30, -.58), (.15, -.86), (.18, -1.06), (.17, -1.24),
                  (-.10, -.34), (-.16, -.12), (.12, -.35), (.10, -.10), (-.02, -1.22)),
    "drive": pose((.11, -.86), (.08, -.76), (-.04, -.47), (-.07, -.75), (-.23, -.64), (-.30, -.50), (.21, -.71), (.32, -.85), (.33, -1.02),
                  (.17, -.36), (.10, -.15), (-.20, -.26), (-.38, -.04), (.34, -1.10)),
    "rebound": pose((.00, -.92), (.00, -.82), (.00, -.50), (-.15, -.80), (-.24, -.97), (-.09, -1.12), (.15, -.80), (.24, -.97), (.09, -1.12),
                    (-.21, -.31), (-.20, -.07), (.21, -.31), (.20, -.07), (.00, -1.16)),
    "hook": pose((-.04, -.91), (-.04, -.81), (.00, -.48), (-.18, -.78), (-.30, -.62), (-.22, -.52), (.10, -.79), (.28, -.93), (.20, -1.12),
                 (-.13, -.26), (-.20, 0), (.15, -.30), (.13, -.09), (.17, -1.20)),
}

skin = shader("dn_body", rim=1.15, fill=0.10)
_shader = shader
def shader(name, tint=(1, 1, 1), rim=1.0, fill=0.045):  # brighter rims than the tournament fighters
    if name == "dn_body":
        return skin
    return _shader(name, tint, min(rim * 1.15, 1.2), fill * 1.8)

for name, (joints, at) in CARD.items():
    clear()
    POSES[name] = joints
    parts = figure(name)
    for part in parts:
        if part.name.startswith("hair_"):
            bpy.data.objects.remove(part, do_unlink=True)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=.085)
    ball_ob = mesh_object("ball", bm, _shader("dn_leather", (1.0, 0.45, 0.10), 0.7, 0.55))
    ball_ob.location = (at[0], -.09, -at[1])
    seam = _shader("dn_seam", (0.10, 0.04, 0.02), 0.2, 0.5)
    for i, fn in enumerate((lambda a: (math.cos(a), math.sin(a), 0), lambda a: (0, math.sin(a), math.cos(a)),
                            lambda a: (.62, math.sin(a) * .79, math.cos(a) * .79), lambda a: (-.62, math.sin(a) * .79, math.cos(a) * .79))):
        c = curve(f"seam{i}", [Vector(fn(math.tau * k / 16)) * .086 for k in range(17)], .0032, seam)
        c.parent = ball_ob
    shoot(os.path.join(OUT, f"{name}.png"), 400, 500, 0.66, 1.42)
    print("RENDERED", name)

open(os.path.join(ROOT, "tools", ".rendered"), "w").write("art")
