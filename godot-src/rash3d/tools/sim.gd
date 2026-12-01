extends SceneTree
## Headless check: a simple bot drives a full race, so parse errors, runtime errors
## and an unwinnable or endless race all show up without a display.

func _initialize() -> void:
	_run()

func _run() -> void:
	await process_frame
	RData.setup_input()
	var race := Race.new()
	root.add_child(race)
	var results: Array = []
	race.finished.connect(func(r: Dictionary) -> void: results.append(r))
	var banners: Array = []
	race.banner.connect(func(t: String, _s: float) -> void: banners.append(t))
	race.setup(RData.BIKES[0])
	print("road segments: ", race.road.n, " length: ", race.road.length, " cars: ", race.cars.size(), " racers: ", race.racers.size())
	var frames := 0
	var dt := 1.0 / 60.0
	var max_frames := 60 * 400
	var fights := 0
	while results.is_empty() and frames < max_frames:
		var p := race.player
		# bot: stay in the middle of a lane, dodge cars, swing when a rider is alongside
		var drift: float = race.road.curve_at(p.s) * p.v * 55.0 * (1.75 / p.grip)
		var lane := 1.5
		var ahead := race._car_ahead(p, 60.0)
		if ahead != null:
			lane = -4.5 if ahead.x > 0.0 else 4.5
			if absf(ahead.x) < 3.0:
				lane = 4.5 if ahead.x < 0.0 else -4.5
		var steer := clampf((lane - p.x) * 1.0 - drift / 9.0, -1.0, 1.0)
		Input.action_release("left")
		Input.action_release("right")
		if steer < -0.05:
			Input.action_press("left", -steer)
		elif steer > 0.05:
			Input.action_press("right", steer)
		Input.action_press("up")
		for r in race.rivals:
			if absf(r.s - p.s) < 3.0 and absf(r.x - p.x) < 2.5 and frames % 30 == 0:
				var ev := InputEventKey.new()
				ev.physical_keycode = KEY_Z if r.x < p.x else KEY_X
				ev.pressed = true
				race._input(ev)
				fights += 1
		race._process(dt)
		frames += 1
	print("frames: ", frames, " (", snappedf(frames / 60.0, 0.1), " s)  fight swings: ", fights)
	if results.is_empty():
		print("RESULT: did not finish. player s=", race.player.s, " v=", race.player.v, " state=", race.state)
	else:
		print("RESULT: ", results[0])
	print("crashes: ", race.crash_log)
	var fin := 0
	for r in race.rivals:
		if r.finish_t >= 0.0:
			fin += 1
	print("rivals finished before player: ", fin, " / ", race.rivals.size())
	quit(0 if not results.is_empty() else 1)
