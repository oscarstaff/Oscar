class_name Race
extends Node3D
## One race on Valley Run: the player, a pack of rivals, traffic, fighting and the camera.
## Rules follow the canvas RASH: finish top three for prize money, hit riders alongside you
## with Z / X / Space until they come off, clip a car or the scenery and you are thrown off.

signal banner(text: String, secs: float)
signal finished(result: Dictionary)

const KMH := 0.27778
const LANES: Array[float] = [-4.5, -1.5, 1.5, 4.5]
const START_S := 60.0
const BASE_HIT := 14.0

class Racer extends RefCounted:
	var node: Node3D
	var lean: Node3D
	var arm_l: Node3D
	var arm_r: Node3D
	var is_player: bool = false
	var s: float = 0.0
	var x: float = 0.0
	var v: float = 0.0
	var top: float = 70.0
	var acc: float = 115.0
	var grip: float = 1.75
	var hp: float = 70.0
	var hp_max: float = 70.0
	var down: float = 0.0
	var weapon: String = ""
	var uses: int = 0
	var atk_cd: float = 0.0
	var ai_cd: float = 1.0
	var aggr: float = 0.6
	var skill: float = 1.0
	var lane: float = 0.0
	var pref_lane: float = 0.0
	var lane_t: float = 0.0
	var finish_t: float = -1.0
	var swing: float = 0.0
	var swing_dir: int = 1
	var steer_vis: float = 0.0

class Car extends RefCounted:
	var node: Node3D
	var s: float = 0.0
	var x: float = 0.0
	var v: float = 0.0
	var hw: float = 0.95

var road: Road
var cam: Camera3D
var bike: Dictionary
var player: Racer
var racers: Array[Racer] = []
var rivals: Array[Racer] = []
var cars: Array[Car] = []
var finish_order: Array[Racer] = []
var state: String = "grid"
var count: float = 3.4
var count_n: int = 99
var time: float = 0.0
var bonus: int = 0
var kos: int = 0
var wipes: int = 0
var paused: bool = false
var end_timer: float = 0.0
var shake: float = 0.0
var cam_x: float = 0.0
var sent: bool = false
var crash_log: Array[String] = []
var rng := RandomNumberGenerator.new()

func setup(bike_def: Dictionary) -> void:
	bike = bike_def
	rng.seed = int(Time.get_ticks_usec() % 1000003)
	road = Road.new()
	add_child(road)
	road.build(float(RData.TRACK["length"]), int(RData.TRACK["seed"]))
	_make_env()
	_make_racers()
	_make_traffic()
	cam = Camera3D.new()
	cam.far = 700.0
	cam.fov = 70.0
	add_child(cam)
	cam.current = true
	cam_x = player.x
	_update_nodes(0.016)
	_update_cam(1.0)

# ── scene ───────────────────────────────────────────────────────────────────

func _make_env() -> void:
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color("#6fa7dc")
	sky_mat.sky_horizon_color = Color("#cfe4f2")
	sky_mat.ground_horizon_color = Color("#cfe4f2")
	sky_mat.ground_bottom_color = Color("#8fb0c4")
	var sky := Sky.new()
	sky.sky_material = sky_mat
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("#c9ccd2")
	env.ambient_light_energy = 0.7
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.fog_enabled = true
	env.fog_light_color = Color("#cfe4f2")
	env.fog_density = 0.0013
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-48.0, -35.0, 0.0)
	sun.light_energy = 1.25
	sun.light_color = Color("#fff1dc")
	add_child(sun)

func _make_racers() -> void:
	var jackets: Array[Color] = [Color("#c9503f"), Color("#3f7fc9"), Color("#d6b13a"), Color("#4fa86a"), Color("#a05fc2"), Color("#e07a3a"), Color("#3fb5b0"), Color("#d85c8e")]
	var bike_cols: Array[Color] = [Color("#9a3a3a"), Color("#3a6a9a"), Color("#8a8a3a"), Color("#3a8a5a"), Color("#7a4a9a"), Color("#9a6a3a"), Color("#3a8a8a")]
	var grid_x: Array[float] = [-4.2, -1.4, 1.4, 4.2]
	# 8 grid slots in two rows; the player starts in the back row.
	var slots: Array[Vector2] = []
	for row in range(2):
		for c in range(4):
			slots.append(Vector2(START_S - 8.0 - float(row) * 8.0, grid_x[c]))
	var player_slot := 6
	var order: Array[int] = []
	for i in range(8):
		if i != player_slot:
			order.append(i)
	for i in range(8):
		var r := Racer.new()
		var slot: Vector2
		if i == 0:
			r.is_player = true
			slot = slots[player_slot]
			r.top = float(bike["top"]) * KMH
			r.acc = float(bike["acc"])
			r.grip = float(bike["grip"])
			r.hp_max = float(bike["tough"])
			r.hp = r.hp_max
			r.node = Models.bike(bike["col"], Color("#1f2a44"))
			player = r
		else:
			slot = slots[order[i - 1]]
			r.top = float(RData.TRACK["top"]) * KMH
			r.skill = rng.randf_range(0.90, 1.0)
			r.acc = rng.randf_range(105.0, 125.0)
			r.grip = rng.randf_range(1.7, 2.0)
			r.hp_max = rng.randf_range(60.0, 90.0)
			r.hp = r.hp_max
			r.aggr = rng.randf_range(0.4, 1.0)
			if rng.randf() < float(RData.TRACK["weapons"]):
				r.weapon = "club" if rng.randf() < 0.5 else "chain"
				r.uses = int(RData.WEAPONS[r.weapon]["uses"])
			r.node = Models.bike(bike_cols[(i - 1) % bike_cols.size()], jackets[(i - 1) % jackets.size()])
			rivals.append(r)
		r.s = slot.x
		r.x = slot.y
		r.lane = slot.y
		r.pref_lane = LANES[rng.randi_range(0, 3)]
		r.lean = r.node.get_node("Lean")
		r.arm_l = r.lean.get_node("ArmL")
		r.arm_r = r.lean.get_node("ArmR")
		add_child(r.node)
		racers.append(r)

func _make_traffic() -> void:
	var colors: Array[Color] = [Color("#d9d9d4"), Color("#2f6fb8"), Color("#b33a3a"), Color("#3a3d44"), Color("#c9a13a"), Color("#4a8a5a"), Color("#8a8f98")]
	var count_cars := int(float(RData.TRACK["traffic"]) * 110.0)
	var tries := 0
	while cars.size() < count_cars and tries < 4000:
		tries += 1
		var c := Car.new()
		c.s = rng.randf_range(450.0, road.length - 320.0)
		c.x = LANES[rng.randi_range(0, 3)]
		var clash := false
		for o in cars:
			if absf(o.s - c.s) < 55.0 and absf(o.x - c.x) < 2.0:
				clash = true
				break
		if clash:
			continue
		c.v = rng.randf_range(90.0, 150.0) * KMH
		var van := rng.randf() < 0.2
		c.hw = 1.0 if van else 0.95
		c.node = Models.car(colors[rng.randi_range(0, colors.size() - 1)], van)
		add_child(c.node)
		cars.append(c)

# ── main loop ───────────────────────────────────────────────────────────────

func _process(delta: float) -> void:
	if road == null or paused:
		return
	var dt := minf(delta, 0.05)
	if state == "grid":
		count -= dt
		var n := int(ceil(count))
		if n != count_n and n >= 1 and n <= 3:
			count_n = n
			banner.emit(str(n), 0.9)
		if count <= 0.0:
			state = "race"
			banner.emit("GO!", 0.9)
	else:
		_sim(dt)
	_update_nodes(dt)
	_update_cam(dt)

func _sim(dt: float) -> void:
	if player.finish_t < 0.0:
		time += dt
	_update_player(dt)
	for r in rivals:
		_update_rival(r, dt)
	for c in cars:
		c.s += c.v * dt
	_collide_traffic()
	_separate(dt)
	_check_finish()
	if state == "finish":
		end_timer -= dt
		if end_timer <= 0.0 and not sent:
			sent = true
			_send_result()

func _update_player(dt: float) -> void:
	var p := player
	p.atk_cd = maxf(0.0, p.atk_cd - dt)
	p.swing = maxf(0.0, p.swing - dt * 4.0)
	if p.finish_t >= 0.0:
		_drive(p, dt, clampf(-p.x * 0.5, -1.0, 1.0), 0.0, 0.8)
		return
	var steer := Input.get_axis("left", "right")
	var thr := 1.0 if Input.is_action_pressed("up") else 0.0
	var brk := 1.0 if Input.is_action_pressed("down") else 0.0
	_drive(p, dt, steer, thr, brk)

func _drive(r: Racer, dt: float, steer: float, thr: float, brk: float) -> void:
	if r.down > 0.0:
		r.down -= dt
		r.v = maxf(0.0, r.v - 30.0 * dt)
		r.s += r.v * dt
		if r.down <= 0.0:
			_remount(r)
		return
	var edge := Road.HALF + Road.RUMBLE
	var cap := r.top * (0.5 if absf(r.x) > edge else 1.0)
	if r.v > cap:
		r.v = maxf(cap, r.v - 28.0 * dt)
	elif thr > 0.0:
		var f := 1.0 - pow(clampf(r.v / r.top, 0.0, 1.0), 2.5)
		r.v = minf(cap, r.v + (r.acc * 0.11 * f + 1.0) * thr * dt)
	else:
		r.v = maxf(0.0, r.v - 3.0 * dt)
	if brk > 0.0:
		r.v = maxf(0.0, r.v - 36.0 * brk * dt)
	var lat := 9.0 * (0.5 + 0.5 * clampf(r.v / 30.0, 0.0, 1.0))
	var drift := road.curve_at(r.s) * r.v * 55.0 * (1.75 / r.grip)
	r.x += (steer * lat + drift) * dt
	r.steer_vis = lerpf(r.steer_vis, steer, 1.0 - exp(-10.0 * dt))
	r.s += r.v * dt
	if absf(r.x) > 9.5:
		r.x = clampf(r.x, -9.5, 9.5)
		if r.v > 22.0:
			_crash(r, "scenery")
		else:
			r.v *= 0.9

func _remount(r: Racer) -> void:
	r.down = 0.0
	r.v = 0.0
	r.hp = maxf(r.hp, r.hp_max * 0.5)
	r.x = clampf(r.x, -5.0, 5.0)
	if r.is_player:
		banner.emit("Back on the bike", 1.0)

func _crash(r: Racer, why: String = "") -> void:
	if r.down > 0.0:
		return
	if r.is_player:
		crash_log.append("%s s=%d x=%.1f v=%d" % [why, int(r.s), r.x, int(r.v / KMH)])
	r.down = 2.6 if r.is_player else 3.6
	r.v *= 0.35
	if r.is_player:
		wipes += 1
		shake = 0.8
		banner.emit("CRASH", 1.6)

# ── rivals ──────────────────────────────────────────────────────────────────

func _update_rival(r: Racer, dt: float) -> void:
	r.atk_cd = maxf(0.0, r.atk_cd - dt)
	r.ai_cd -= dt
	r.swing = maxf(0.0, r.swing - dt * 4.0)
	if r.finish_t >= 0.0:
		_drive(r, dt, clampf(-r.x * 0.3, -1.0, 1.0), 0.0, 0.6)
		return
	r.lane_t -= dt
	if r.lane_t <= 0.0:
		r.lane_t = rng.randf_range(0.3, 0.6)
		_pick_lane(r)
	var tgt := float(RData.TRACK["top"]) * KMH * r.skill
	var gap := r.s - player.s
	if gap > 250.0:
		tgt *= 0.93
	elif gap < -300.0:
		tgt *= 1.07
	var ahead := _car_ahead(r, 40.0)
	if ahead != null:
		tgt = minf(tgt, ahead.v * 0.95)
	var thr := 1.0 if r.v < tgt else 0.0
	var brk := 1.0 if r.v > tgt + 6.0 else 0.0
	var lat := 9.0 * (0.5 + 0.5 * clampf(r.v / 30.0, 0.0, 1.0))
	var drift := road.curve_at(r.s) * r.v * 55.0 * (1.75 / r.grip)
	var steer := clampf((r.lane - r.x) * 1.4 - drift / maxf(lat, 1.0), -1.0, 1.0)
	_drive(r, dt, steer, thr, brk)
	_rival_fight(r)

func _car_ahead(r: Racer, dist: float) -> Car:
	var best: Car = null
	var best_d := dist
	for c in cars:
		var d := c.s - r.s
		if d > 0.0 and d < best_d and absf(c.x - r.x) < 2.0:
			best_d = d
			best = c
	return best

func _clear_ahead(s: float, lane: float, limit: float) -> float:
	var best := limit
	for c in cars:
		var d := c.s - s
		if d > -4.0 and d < best and absf(c.x - lane) < 1.9:
			best = d
	return best

func _pick_lane(r: Racer) -> void:
	var look := 90.0
	if _clear_ahead(r.s, r.pref_lane, look) >= 70.0:
		r.lane = r.pref_lane
		return
	var best_lane := r.lane
	var best_clear := -1.0
	for l in LANES:
		var cl := _clear_ahead(r.s, l, look) - absf(l - r.x) * 3.0
		if cl > best_clear:
			best_clear = cl
			best_lane = l
	r.lane = best_lane

func _rival_fight(r: Racer) -> void:
	if r.ai_cd > 0.0 or player.down > 0.0 or player.finish_t >= 0.0:
		return
	var ds := absf(player.s - r.s)
	var dx := absf(player.x - r.x)
	if ds < 3.5 and dx > 0.3 and dx < 2.8:
		if rng.randf() > r.aggr:
			r.ai_cd = rng.randf_range(0.6, 1.2)
			return
		var dmg := 8.0
		if r.weapon != "":
			dmg *= float(RData.WEAPONS[r.weapon]["mult"])
			r.uses -= 1
			if r.uses <= 0:
				r.weapon = ""
		player.hp -= dmg
		player.v *= 0.985
		r.swing = 1.0
		r.swing_dir = 1 if player.x > r.x else -1
		shake = maxf(shake, 0.25)
		r.ai_cd = rng.randf_range(1.0, 2.0)
		if player.hp <= 0.0:
			_crash(player, "hit")

# ── fighting ────────────────────────────────────────────────────────────────

func _input(event: InputEvent) -> void:
	if road == null or paused or state != "race" or player.down > 0.0 or player.finish_t >= 0.0:
		return
	if event is InputEventKey and event.pressed and not event.echo:
		var dir := 99
		match event.physical_keycode:
			KEY_Z: dir = -1
			KEY_X: dir = 1
			KEY_SPACE: dir = 0
		if dir != 99:
			_attack(dir)
			get_viewport().set_input_as_handled()

func _attack(dir: int) -> void:
	var p := player
	if p.atk_cd > 0.0:
		return
	p.atk_cd = 0.4
	p.swing = 1.0
	p.swing_dir = dir if dir != 0 else 1
	var reach := 1.0
	var dmg := BASE_HIT
	if p.weapon != "":
		var w: Dictionary = RData.WEAPONS[p.weapon]
		reach = float(w["reach"])
		dmg = float(w["dmg"])
	var best: Racer = null
	var best_d := 1.0e9
	for r in rivals:
		if r.down > 0.0 or r.finish_t >= 0.0:
			continue
		var ds := absf(r.s - p.s)
		var dx := r.x - p.x
		if ds > 4.0 * reach or absf(dx) < 0.25 or absf(dx) > 2.8 * reach:
			continue
		if dir == -1 and dx > 0.0:
			continue
		if dir == 1 and dx < 0.0:
			continue
		var d := absf(dx) + ds * 0.3
		if d < best_d:
			best_d = d
			best = r
	if best == null:
		return
	if dir == 0:
		p.swing_dir = 1 if best.x > p.x else -1
	best.hp -= dmg
	best.v *= 0.94
	if p.weapon != "":
		p.uses -= 1
		if p.uses <= 0:
			p.weapon = ""
			banner.emit("Weapon broke", 1.0)
	if best.hp <= 0.0:
		best.down = 4.5
		best.v *= 0.3
		kos += 1
		bonus += 100
		var msg := "KO  +$100"
		if best.weapon != "" and p.weapon == "" and rng.randf() < 0.55:
			p.weapon = best.weapon
			p.uses = int(RData.WEAPONS[best.weapon]["uses"])
			msg = "KO  +$100 · got the " + str(RData.WEAPONS[best.weapon]["name"]).to_lower()
		best.weapon = ""
		banner.emit(msg, 1.4)
	else:
		shake = maxf(shake, 0.1)

# ── collisions, finishing ───────────────────────────────────────────────────

func _collide_traffic() -> void:
	for r in racers:
		if r.down > 0.0 or r.finish_t >= 0.0:
			continue
		for c in cars:
			if absf(c.s - r.s) > 4.2:
				continue
			if absf(c.x - r.x) < c.hw + 0.45:
				r.v = minf(r.v, c.v * 0.5)
				_crash(r, "car")
				break

func _separate(dt: float) -> void:
	for i in range(racers.size()):
		var a := racers[i]
		if a.down > 0.0:
			continue
		for j in range(i + 1, racers.size()):
			var b := racers[j]
			if b.down > 0.0:
				continue
			var ds := b.s - a.s
			if absf(ds) < 2.6:
				var dx := b.x - a.x
				if dx == 0.0:
					dx = 0.001
				if absf(dx) < 0.8:
					var push := (0.8 - absf(dx)) * 4.0 * dt * (1.0 if dx > 0.0 else -1.0)
					a.x -= push
					b.x += push
					if ds > 0.0:
						a.v *= 1.0 - 0.4 * dt
					else:
						b.v *= 1.0 - 0.4 * dt

func _check_finish() -> void:
	var line := road.length - 30.0
	for r in racers:
		if r.finish_t < 0.0 and r.s >= line:
			r.finish_t = time
			finish_order.append(r)
			if r.is_player:
				state = "finish"
				end_timer = 2.4
				banner.emit("FINISH", 2.0)

func _key(r: Racer) -> float:
	return 1.0e7 - r.finish_t if r.finish_t >= 0.0 else r.s

func place() -> int:
	var n := 1
	var pk := _key(player)
	for r in rivals:
		if _key(r) > pk:
			n += 1
	return n

func progress() -> float:
	return clampf((player.s - START_S) / (road.length - 30.0 - START_S), 0.0, 1.0)

func _send_result() -> void:
	var pl := finish_order.find(player) + 1
	var prize := 0
	if pl >= 1 and pl <= 3:
		prize = int(RData.TRACK["prize"][pl - 1])
	finished.emit({
		"place": pl, "time": time, "prize": prize, "bonus": bonus,
		"kos": kos, "wipes": wipes, "track": RData.TRACK["name"],
	})

# ── visuals ─────────────────────────────────────────────────────────────────

func _place_node(node: Node3D, s: float, x: float, yaw: float) -> void:
	var b := road.basis_at(s)
	if yaw != 0.0:
		b = b * Basis(Vector3.UP, yaw)
	node.global_transform = Transform3D(b, road.at(s, x))

func _update_nodes(dt: float) -> void:
	var blink := (Time.get_ticks_msec() / 90) % 2 == 0
	for r in racers:
		_place_node(r.node, r.s, r.x, -r.steer_vis * 0.12)
		if r.down > 0.0:
			r.lean.rotation.z = lerp_angle(r.lean.rotation.z, 1.4, 1.0 - exp(-14.0 * dt))
			r.node.visible = r.down > 1.0 or blink
		else:
			r.node.visible = true
			r.lean.rotation.z = lerp_angle(r.lean.rotation.z, -r.steer_vis * 0.5, 1.0 - exp(-12.0 * dt))
		var sw := r.swing * 1.1
		r.arm_r.rotation.y = -sw if r.swing_dir > 0 else 0.0
		r.arm_l.rotation.y = sw if r.swing_dir < 0 else 0.0
	for c in cars:
		_place_node(c.node, c.s, c.x, 0.0)

func _update_cam(dt: float) -> void:
	cam_x = lerpf(cam_x, player.x * 0.8, 1.0 - exp(-6.0 * dt))
	var b := road.basis_at(player.s)
	var up := b.y
	var cpos := road.at(player.s - 5.6 - player.v * 0.02, cam_x) + up * (2.5 + player.v * 0.008)
	var look := road.at(player.s + 14.0, cam_x * 0.7) + up * 1.3
	if shake > 0.0:
		shake = maxf(0.0, shake - dt * 1.6)
		cpos += Vector3(rng.randf_range(-1.0, 1.0), rng.randf_range(-1.0, 1.0), 0.0) * shake * 0.25
	cam.global_position = cpos
	cam.look_at(look, Vector3.UP)
	cam.fov = lerpf(cam.fov, 68.0 + player.v * 0.13, 1.0 - exp(-4.0 * dt))
