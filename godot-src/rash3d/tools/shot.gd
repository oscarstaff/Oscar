extends SceneTree
## Renders a few frames of the real main scene and saves PNGs, for checking the look without a browser.

func _initialize() -> void:
	_run()

func _run() -> void:
	var main: Node = load("res://main.tscn").instantiate()
	root.add_child(main)
	for i in 6:
		await process_frame
	_save("/tmp/shots/menu.png")
	main._start_race()
	for i in 8:
		await process_frame
	var race: Race = main.race
	race.state = "race"
	race.count = 0.0
	Input.action_press("up")
	for i in 60 * 6:
		race._process(1.0 / 60.0)
		race.player.x = clampf(race.player.x, -4.0, 4.0)
		race.player.down = 0.0
		if i % 120 == 0:
			for r in race.cars:
				pass
	await process_frame
	await process_frame
	_save("/tmp/shots/race1.png")
	for i in 60 * 14:
		race._process(1.0 / 60.0)
		race.player.x = clampf(race.player.x, -4.0, 4.0)
		race.player.down = 0.0
	await process_frame
	await process_frame
	_save("/tmp/shots/race2.png")
	main._on_finished({"place": 2, "time": 171.4, "prize": 1500, "bonus": 200, "kos": 2, "wipes": 1, "track": "Valley Run"})
	for i in 4:
		await process_frame
	_save("/tmp/shots/result.png")
	main._show_garage()
	for i in 4:
		await process_frame
	_save("/tmp/shots/garage.png")
	quit(0)

func _save(path: String) -> void:
	var img := root.get_viewport().get_texture().get_image()
	img.save_png(path)
	print("saved ", path, " ", img.get_size())
