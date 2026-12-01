class_name Road
extends Node3D
## The road: a centre line built from curve and hill values, a ribbon mesh along it,
## and trees. Position on the road is (s, x): metres along it and metres right of centre.

const SEG := 10.0
const HALF := 6.0      # half the tarmac width
const RUMBLE := 1.0    # kerb strip outside the tarmac

var n: int = 0
var length: float = 0.0
var pos := PackedVector3Array()
var fwd := PackedVector3Array()
var rgt := PackedVector3Array()
var upv := PackedVector3Array()
var curv := PackedFloat32Array()   # radians per metre, positive bends left

func build(length_m: float, seed_: int) -> void:
	n = int(length_m / SEG)
	length = float(n) * SEG
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_
	var k := PackedFloat32Array()
	k.resize(n + 2)
	var i := 60                      # a straight start
	var dir := 1.0
	while i < n - 45:
		i += rng.randi_range(12, 40)
		var bend := rng.randi_range(22, 55)
		var amp := rng.randf_range(0.004, 0.0122)
		if rng.randf() < 0.7:
			dir = -dir               # mostly alternate, so the road wanders instead of spiralling
		for j in range(bend):
			var idx := i + j
			if idx >= n - 40:
				break
			k[idx] = dir * amp * sin(PI * float(j) / float(bend))
		i += bend
	pos.resize(n + 1)
	rgt.resize(n + 1)
	fwd.resize(n + 1)
	upv.resize(n + 1)
	curv.resize(n + 1)
	var theta := 0.0
	var px := 0.0
	var pz := 0.0
	for a in range(n + 1):
		var sm := float(a) * SEG
		var y := 7.0 * sin(sm / 520.0) + 4.0 * sin(sm / 230.0 + 1.3) + 2.0 * sin(sm / 97.0 + 0.4)
		y *= clampf(sm / 400.0, 0.0, 1.0)
		y *= clampf((length - sm) / 400.0, 0.0, 1.0)   # flat at the finish
		pos[a] = Vector3(px, y, pz)
		rgt[a] = Vector3(cos(theta), 0.0, -sin(theta))
		curv[a] = k[a] / SEG
		px += -sin(theta) * SEG
		pz += -cos(theta) * SEG
		theta += k[a]
	for a in range(n + 1):
		var f: Vector3
		if a < n:
			f = (pos[a + 1] - pos[a]).normalized()
		else:
			f = fwd[a - 1]
		fwd[a] = f
		upv[a] = rgt[a].cross(f).normalized()
	_build_meshes()
	_build_scenery(rng)
	_build_hills(rng)
	_build_markers()

func _idx(s: float) -> Vector2:
	var sc := clampf(s, 0.0, length - 0.001)
	var i := int(sc / SEG)
	return Vector2(float(i), sc / SEG - float(i))

func at(s: float, x: float) -> Vector3:
	var p := _idx(s)
	var i := int(p.x)
	return pos[i].lerp(pos[i + 1], p.y) + rgt[i].lerp(rgt[i + 1], p.y) * x

func curve_at(s: float) -> float:
	var p := _idx(s)
	var i := int(p.x)
	return lerpf(curv[i], curv[i + 1], p.y)

func basis_at(s: float) -> Basis:
	var p := _idx(s)
	var i := int(p.x)
	var f := fwd[i].lerp(fwd[i + 1], p.y).normalized()
	var r := rgt[i].lerp(rgt[i + 1], p.y)
	r = (r - f * r.dot(f)).normalized()
	var u := r.cross(f)
	return Basis(r, u, -f)

# ── meshes ──────────────────────────────────────────────────────────────────

func _q(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, col: Color, nrm: Vector3) -> void:
	for v in [a, b, c, a, c, d]:
		st.set_normal(nrm)
		st.set_color(col)
		st.add_vertex(v)

func _build_meshes() -> void:
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.roughness = 1.0
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	var chunk := 30
	var c0 := 0
	while c0 < n:
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		for i in range(c0, mini(c0 + chunk, n)):
			_seg(st, i)
		var mi := MeshInstance3D.new()
		mi.mesh = st.commit()
		mi.material_override = mat
		add_child(mi)
		c0 += chunk

func _seg(st: SurfaceTool, i: int) -> void:
	var p0 := pos[i]
	var p1 := pos[i + 1]
	var r0 := rgt[i]
	var r1 := rgt[i + 1]
	var up := upv[i]
	var band := (i / 2) % 2
	var tar := Color("#4a4d55") if band == 0 else Color("#53565e")
	var rum := Color("#c9503f") if band == 0 else Color("#f2f2f2")
	var gr := Color("#4b8f4b") if band == 0 else Color("#468748")
	var t := HALF
	var o := HALF + RUMBLE
	var far := 420.0
	_q(st, p0 - r0 * t, p0 + r0 * t, p1 + r1 * t, p1 - r1 * t, tar, up)
	_q(st, p0 + r0 * t, p0 + r0 * o, p1 + r1 * o, p1 + r1 * t, rum, up)
	_q(st, p0 - r0 * o, p0 - r0 * t, p1 - r1 * t, p1 - r1 * o, rum, up)
	_q(st, p0 + r0 * o, p0 + r0 * far, p1 + r1 * far, p1 + r1 * o, gr, up)
	_q(st, p0 - r0 * far, p0 - r0 * o, p1 - r1 * o, p1 - r1 * far, gr, up)
	var lift := up * 0.03
	var white := Color("#e8e8e4")
	if i % 4 < 2:
		_q(st, p0 - r0 * 0.12 + lift, p0 + r0 * 0.12 + lift, p1 + r1 * 0.12 + lift, p1 - r1 * 0.12 + lift, white, up)
	for side in [-1.0, 1.0]:
		var e0: float = side * (HALF - 0.45)
		_q(st, p0 + r0 * (e0 - 0.1) + lift, p0 + r0 * (e0 + 0.1) + lift, p1 + r1 * (e0 + 0.1) + lift, p1 + r1 * (e0 - 0.1) + lift, white, up)

func _build_scenery(rng: RandomNumberGenerator) -> void:
	var trunk_mesh := CylinderMesh.new()
	trunk_mesh.top_radius = 0.22
	trunk_mesh.bottom_radius = 0.3
	trunk_mesh.height = 2.4
	trunk_mesh.radial_segments = 6
	trunk_mesh.rings = 1
	var crown_mesh := CylinderMesh.new()
	crown_mesh.top_radius = 0.0
	crown_mesh.bottom_radius = 2.1
	crown_mesh.height = 6.0
	crown_mesh.radial_segments = 7
	crown_mesh.rings = 1
	var rock_mesh := SphereMesh.new()
	rock_mesh.radius = 1.0
	rock_mesh.height = 1.4
	rock_mesh.radial_segments = 8
	rock_mesh.rings = 4
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.roughness = 1.0
	var trees: Array[Transform3D] = []
	var rocks: Array[Transform3D] = []
	var crown_cols: Array[Color] = []
	var s := 120.0
	while s < length - 40.0:
		s += rng.randf_range(14.0, 34.0)
		for side in [-1.0, 1.0]:
			if rng.randf() < 0.25:
				continue
			var off: float = side * rng.randf_range(10.0, 42.0)
			var base := at(s, off)
			var sc := rng.randf_range(0.8, 1.7)
			if rng.randf() < 0.14:
				rocks.append(Transform3D(Basis.IDENTITY.scaled(Vector3(sc * 1.4, sc, sc * 1.2)), base + Vector3(0, 0.3, 0)))
			else:
				trees.append(Transform3D(Basis.IDENTITY.scaled(Vector3(sc, sc, sc)), base))
				crown_cols.append(Color.from_hsv(rng.randf_range(0.27, 0.36), rng.randf_range(0.45, 0.7), rng.randf_range(0.28, 0.46)))
	var trunks := MultiMesh.new()
	trunks.transform_format = MultiMesh.TRANSFORM_3D
	trunks.use_colors = true
	trunks.mesh = trunk_mesh
	trunks.instance_count = trees.size()
	var crowns := MultiMesh.new()
	crowns.transform_format = MultiMesh.TRANSFORM_3D
	crowns.use_colors = true
	crowns.mesh = crown_mesh
	crowns.instance_count = trees.size()
	for i in range(trees.size()):
		var t := trees[i]
		var sc2 := t.basis.get_scale().y
		trunks.set_instance_transform(i, Transform3D(t.basis, t.origin + Vector3(0, 1.2 * sc2, 0)))
		trunks.set_instance_color(i, Color("#5b4128"))
		crowns.set_instance_transform(i, Transform3D(t.basis, t.origin + Vector3(0, (2.4 + 3.0) * sc2, 0)))
		crowns.set_instance_color(i, crown_cols[i])
	var rk := MultiMesh.new()
	rk.transform_format = MultiMesh.TRANSFORM_3D
	rk.use_colors = true
	rk.mesh = rock_mesh
	rk.instance_count = rocks.size()
	for i in range(rocks.size()):
		rk.set_instance_transform(i, rocks[i])
		rk.set_instance_color(i, Color("#8a8a86"))
	for m in [trunks, crowns, rk]:
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = m
		mmi.material_override = mat
		add_child(mmi)

func _build_hills(rng: RandomNumberGenerator) -> void:
	# Big soft hills well off the road, so the horizon is not a flat line.
	var m := SphereMesh.new()
	m.radius = 1.0
	m.height = 1.0
	m.radial_segments = 10
	m.rings = 5
	var spots: Array[Transform3D] = []
	var cols: Array[Color] = []
	var s := 0.0
	while s < length:
		for side in [-1.0, 1.0]:
			var off: float = side * rng.randf_range(150.0, 400.0)
			var w := rng.randf_range(70.0, 170.0)
			var h := rng.randf_range(25.0, 80.0)
			var base := at(s + rng.randf_range(-40.0, 40.0), off)
			spots.append(Transform3D(Basis.IDENTITY.scaled(Vector3(w, h, w * rng.randf_range(0.8, 1.3))), base + Vector3(0, -h * 0.25, 0)))
			cols.append(Color.from_hsv(rng.randf_range(0.28, 0.40), rng.randf_range(0.30, 0.50), rng.randf_range(0.30, 0.48)))
		s += rng.randf_range(90.0, 160.0)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = m
	mm.instance_count = spots.size()
	for i in range(spots.size()):
		mm.set_instance_transform(i, spots[i])
		mm.set_instance_color(i, cols[i])
	var mat := StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.roughness = 1.0
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.material_override = mat
	add_child(mmi)

func _build_markers() -> void:
	# Start line and finish line: chequered strips across the tarmac, and a gantry at the finish.
	for line_s in [60.0, length - 30.0]:
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var cells := 12
		var w := (HALF * 2.0) / float(cells)
		var rows := 2
		for rr in range(rows):
			for c in range(cells):
				var col := Color("#f4f4f0") if (rr + c) % 2 == 0 else Color("#1b1b1f")
				var s0: float = line_s + float(rr) * 1.0
				var s1: float = s0 + 1.0
				var x0 := -HALF + float(c) * w
				var x1 := x0 + w
				var lift := Vector3(0, 0.04, 0)
				var up := Vector3.UP
				_q(st, at(s0, x0) + lift, at(s0, x1) + lift, at(s1, x1) + lift, at(s1, x0) + lift, col, up)
		var mi := MeshInstance3D.new()
		mi.mesh = st.commit()
		var mat := StandardMaterial3D.new()
		mat.vertex_color_use_as_albedo = true
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		mi.material_override = mat
		add_child(mi)
	var gp := at(length - 30.0, 0.0)
	var gb := basis_at(length - 30.0)
	var gantry := Node3D.new()
	add_child(gantry)
	gantry.global_transform = Transform3D(gb, gp)
	for sx in [-1.0, 1.0]:
		var post := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.5, 7.0, 0.5)
		post.mesh = bm
		post.position = Vector3(sx * (HALF + 1.6), 3.5, 0)
		var pm := StandardMaterial3D.new()
		pm.albedo_color = Color("#d9d9d4")
		post.material_override = pm
		gantry.add_child(post)
	var bar := MeshInstance3D.new()
	var bb := BoxMesh.new()
	bb.size = Vector3((HALF + 1.6) * 2.0 + 0.5, 1.2, 0.5)
	bar.mesh = bb
	bar.position = Vector3(0, 6.9, 0)
	var bmat := StandardMaterial3D.new()
	bmat.albedo_color = Color("#c9503f")
	bar.material_override = bmat
	gantry.add_child(bar)
