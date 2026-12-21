"""Minimal FK/IK pose maths on a Blender armature (no constraints, deterministic).

Rotations are authored as *relative rotations in rest-world axes*: Rrel[bone] rotates the bone (and its
children) about its head, expressed in armature space as if every parent were still at rest. The world
delta of a bone is Rw = Rw(parent) @ Rrel, and the Blender local pose quaternion is B^-1 @ Rrel @ B
(B = bone rest orientation in armature space). This lets IK chains be solved in world space and
converted back with Rrel = Rw(parent)^-1 @ Rw.
"""
import math

from mathutils import Matrix, Quaternion, Vector


def qaxis(axis, deg):
    return Quaternion(Vector(axis).normalized(), math.radians(deg))


def align(a0, n0, a1, n1):
    """Rotation taking frame (a0, n0) onto (a1, n1); n is orthogonalised against a."""
    def frame(a, n):
        a = Vector(a).normalized()
        n = Vector(n) - a * a.dot(Vector(n))
        if n.length < 1e-8:
            n = Vector((1, 0, 0)) - a * a.x
        n.normalize()
        return Matrix((a, n, a.cross(n))).transposed()
    return (frame(a1, n1) @ frame(a0, n0).transposed()).to_quaternion()


class RigData:
    def __init__(self, arm):
        self.arm = arm
        self.bones = {}
        self.order = []
        for b in arm.data.bones:          # bones are listed parents-first
            self.order.append(b.name)
            self.bones[b.name] = {
                "parent": b.parent.name if b.parent else None,
                "B": b.matrix_local.to_3x3().to_quaternion(),
                "head": b.head_local.copy(),
                "tail": b.tail_local.copy(),
            }

    def head(self, n):
        return self.bones[n]["head"].copy()

    def tail(self, n):
        return self.bones[n]["tail"].copy()

    def dir(self, n):
        b = self.bones[n]
        return (b["tail"] - b["head"]).normalized()

    def length(self, a, b):
        return (self.bones[b]["head"] - self.bones[a]["head"]).length

    def solve(self, rrel, pelvis_off):
        """-> (Rw dict, posed head dict)."""
        Rw, H = {}, {}
        for n in self.order:
            b = self.bones[n]
            p = b["parent"]
            q = rrel.get(n, Quaternion())
            if p is None:
                Rw[n] = q.copy()
                H[n] = b["head"].copy()
            else:
                Rw[n] = Rw[p] @ q
                H[n] = H[p] + Rw[p] @ (b["head"] - self.bones[p]["head"])
            if n == "pelvis":
                H[n] = H[n] + pelvis_off
        return Rw, H

    def apply(self, rrel, pelvis_off=Vector()):
        for pb in self.arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            B = self.bones[pb.name]["B"]
            q = rrel.get(pb.name, Quaternion())
            pb.rotation_quaternion = B.inverted() @ q @ B
            if pb.name == "pelvis":
                pb.location = B.inverted() @ pelvis_off
            else:
                pb.location = (0, 0, 0)

    def key(self, frame):
        for pb in self.arm.pose.bones:
            pb.keyframe_insert("rotation_quaternion", frame=frame, group=pb.name)
            if pb.name == "pelvis":
                pb.keyframe_insert("location", frame=frame, group=pb.name)


def two_bone_ik(H, A, l1, l2, hint, soft=0.995):
    """Hip H, target A, lengths, bend-direction hint -> knee/elbow position, clamped target."""
    d = A - H
    dist = d.length
    reach = (l1 + l2) * soft
    if dist > reach:
        A = H + d.normalized() * reach
        dist = reach
    dist = max(dist, abs(l1 - l2) + 1e-4)
    u = (A - H).normalized()
    v = Vector(hint) - u * u.dot(Vector(hint))
    v.normalize()
    ca = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)
    ca = max(-1.0, min(1.0, ca))
    sa = math.sqrt(1 - ca * ca)
    K = H + l1 * (ca * u + sa * v)
    return K, A, v
