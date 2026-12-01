class_name Models
extends RefCounted
## Bikes and cars built from primitives, so there are no art files to ship.

static func _mat(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = 0.85
	return m

static func _box(parent: Node3D, size: Vector3, pos: Vector3, c: Color) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = _mat(c)
	mi.position = pos
	parent.add_child(mi)
	return mi

static func _wheel(parent: Node3D, pos: Vector3, radius: float, width: float) -> void:
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = radius
	cm.bottom_radius = radius
	cm.height = width
	cm.radial_segments = 14
	cm.rings = 1
	mi.mesh = cm
	mi.material_override = _mat(Color("#1a1a1d"))
	mi.rotation.z = PI / 2.0
	mi.position = pos
	parent.add_child(mi)

## Returns the root. Children: "Lean" (rolls with steering), under it "ArmL" and "ArmR".
static func bike(col: Color, jacket: Color) -> Node3D:
	var root := Node3D.new()
	var lean := Node3D.new()
	lean.name = "Lean"
	root.add_child(lean)
	_wheel(lean, Vector3(0, 0.34, -0.78), 0.34, 0.16)
	_wheel(lean, Vector3(0, 0.34, 0.78), 0.34, 0.2)
	_box(lean, Vector3(0.2, 0.32, 1.5), Vector3(0, 0.62, 0), col)
	_box(lean, Vector3(0.3, 0.26, 0.55), Vector3(0, 0.86, -0.22), col.lightened(0.18))
	_box(lean, Vector3(0.12, 0.7, 0.1), Vector3(0, 0.62, -0.82), Color("#8a8d96"))
	_box(lean, Vector3(0.7, 0.05, 0.06), Vector3(0, 0.98, -0.62), Color("#222226"))
	_box(lean, Vector3(0.22, 0.22, 0.5), Vector3(0, 0.55, 0.62), col.darkened(0.2))
	# rider
	var torso := MeshInstance3D.new()
	var cap := CapsuleMesh.new()
	cap.radius = 0.2
	cap.height = 0.78
	torso.mesh = cap
	torso.material_override = _mat(jacket)
	torso.position = Vector3(0, 1.2, 0.08)
	torso.rotation.x = -0.55
	lean.add_child(torso)
	var head := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.19
	sm.height = 0.38
	head.mesh = sm
	head.material_override = _mat(Color("#e9e9e4"))
	head.position = Vector3(0, 1.66, -0.2)
	lean.add_child(head)
	for side in [-1, 1]:
		var arm := Node3D.new()
		arm.name = "ArmL" if side < 0 else "ArmR"
		arm.position = Vector3(0.24 * side, 1.12, -0.1)
		lean.add_child(arm)
		_box(arm, Vector3(0.1, 0.1, 0.62), Vector3(0.0, -0.06, -0.31), jacket.darkened(0.15))
	return root

static func car(col: Color, long: bool) -> Node3D:
	var root := Node3D.new()
	var length := 5.4 if long else 4.3
	_box(root, Vector3(1.8, 0.75, length), Vector3(0, 0.7, 0), col)
	var cabin_len := length * 0.55
	_box(root, Vector3(1.55, 0.62, cabin_len), Vector3(0, 1.3, 0.2), col.darkened(0.25))
	_box(root, Vector3(1.4, 0.3, 0.05), Vector3(0, 1.32, 0.2 - cabin_len / 2.0 - 0.02), Color("#8fb4c8"))
	for zz in [-length * 0.32, length * 0.32]:
		for xx in [-0.9, 0.9]:
			_wheel(root, Vector3(xx, 0.34, zz), 0.34, 0.22)
	var tl := _box(root, Vector3(1.5, 0.14, 0.06), Vector3(0, 0.95, length / 2.0 + 0.01), Color("#ff3030"))
	var mat: StandardMaterial3D = tl.material_override
	mat.emission_enabled = true
	mat.emission = Color("#ff2020")
	mat.emission_energy_multiplier = 1.2
	return root
