extends Node
## Menus, garage, results and the on-screen display around a Race.

var save: Dictionary
var race: Race = null
var ui: CanvasLayer
var menu: Control = null
var hud: Control
var l_place: Label
var l_time: Label
var l_speed: Label
var l_weapon: Label
var l_banner: Label
var l_pause: Label
var hp_bar: ProgressBar
var prog_bar: ProgressBar
var banner_left: float = 0.0

const C_PANEL := Color("#171c2e")
const C_EDGE := Color("#2c3556")
const C_TEXT := Color("#e6e9f5")
const C_DIM := Color("#8d96b8")
const C_ACC := Color("#e0a52e")

func _ready() -> void:
	RData.setup_input()
	RenderingServer.set_default_clear_color(Color("#0e1220"))
	save = RData.load_save()
	ui = CanvasLayer.new()
	add_child(ui)
	_build_hud()
	_show_menu()

# ── helpers ─────────────────────────────────────────────────────────────────

## Pin a control to a point of its parent (ax, ay in 0..1) with pixel offsets from that point.
func _at(c: Control, ax: float, ay: float, l: float, t: float, r: float, b: float) -> void:
	c.anchor_left = ax
	c.anchor_right = ax
	c.anchor_top = ay
	c.anchor_bottom = ay
	c.offset_left = l
	c.offset_top = t
	c.offset_right = r
	c.offset_bottom = b

func _outline(l: Label) -> void:
	l.add_theme_color_override("font_outline_color", Color("#000000aa"))
	l.add_theme_constant_override("outline_size", 5)

func _full(c: Control) -> void:
	c.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)

func _label(text: String, size: int = 16, col: Color = C_TEXT) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", col)
	return l

func _button(text: String, cb: Callable, accent: bool = false) -> Button:
	var b := Button.new()
	b.text = text
	b.custom_minimum_size = Vector2(0, 38)
	b.add_theme_font_size_override("font_size", 16)
	var sb := StyleBoxFlat.new()
	sb.bg_color = C_ACC if accent else Color("#232a45")
	sb.set_corner_radius_all(6)
	sb.set_content_margin_all(8)
	var sh := sb.duplicate() as StyleBoxFlat
	sh.bg_color = sb.bg_color.lightened(0.15)
	b.add_theme_stylebox_override("normal", sb)
	b.add_theme_stylebox_override("hover", sh)
	b.add_theme_stylebox_override("pressed", sh)
	b.add_theme_stylebox_override("focus", sh)
	if accent:
		b.add_theme_color_override("font_color", Color("#1a1405"))
		b.add_theme_color_override("font_hover_color", Color("#1a1405"))
		b.add_theme_color_override("font_pressed_color", Color("#1a1405"))
		b.add_theme_color_override("font_focus_color", Color("#1a1405"))
	if cb.is_valid():
		b.pressed.connect(cb)
	return b

func _new_panel(width: float = 560.0) -> VBoxContainer:
	if menu:
		menu.queue_free()
	var root := Control.new()
	ui.add_child(root)
	_full(root)
	var bg := ColorRect.new()
	bg.color = Color("#0e1220")
	root.add_child(bg)
	_full(bg)
	var cc := CenterContainer.new()
	root.add_child(cc)
	_full(cc)
	var pc := PanelContainer.new()
	var st := StyleBoxFlat.new()
	st.bg_color = C_PANEL
	st.border_color = C_EDGE
	st.set_border_width_all(1)
	st.set_corner_radius_all(10)
	pc.add_theme_stylebox_override("panel", st)
	cc.add_child(pc)
	var mg := MarginContainer.new()
	for side in ["left", "right", "top", "bottom"]:
		mg.add_theme_constant_override("margin_" + side, 26)
	pc.add_child(mg)
	var vb := VBoxContainer.new()
	vb.custom_minimum_size = Vector2(width, 0)
	vb.add_theme_constant_override("separation", 10)
	mg.add_child(vb)
	menu = root
	return vb

func _fmt_time(t: float) -> String:
	var m := int(t / 60.0)
	return "%d:%04.1f" % [m, t - float(m) * 60.0]

func _record_line() -> String:
	var rec: Dictionary = save["rec"]
	if rec.has("valley"):
		var r: Dictionary = rec["valley"]
		return "Best here: %s · %s" % [RData.ord(int(r["place"])), _fmt_time(float(r["time"]))]
	return "No finish recorded yet"

# ── screens ─────────────────────────────────────────────────────────────────

func _show_menu() -> void:
	var vb := _new_panel()
	vb.add_child(_label("RASH", 54, C_ACC))
	vb.add_child(_label("Motorbike racing and street fighting · 3D", 15, C_DIM))
	vb.add_child(HSeparator.new())
	var bike: Dictionary = RData.BIKES[int(save["bike"])]
	vb.add_child(_label("Cash  $%d     Bike  %s" % [int(save["cash"]), str(bike["name"])], 18))
	vb.add_child(_label("Valley Run · " + _record_line(), 14, C_DIM))
	vb.add_child(_button("Race  Valley Run", _start_race, true))
	vb.add_child(_button("Garage", _show_garage))
	vb.add_child(HSeparator.new())
	var help := _label("Arrow keys or WASD ride  ·  Z / X swing left / right  ·  Space swings either side\nP pauses  ·  Esc leaves the race\nFinish top three for prize money. Clip a car or the scenery and you are thrown off.", 13, C_DIM)
	help.autowrap_mode = TextServer.AUTOWRAP_WORD
	vb.add_child(help)
	vb.add_child(_label("This is the first road of the 3D version. The other roads are in the classic RASH, and your cash and bikes are shared between the two.", 12, C_DIM))
	(vb.get_child(vb.get_child_count() - 1) as Label).autowrap_mode = TextServer.AUTOWRAP_WORD

func _show_garage() -> void:
	var vb := _new_panel(640.0)
	vb.add_child(_label("Garage", 34, C_ACC))
	vb.add_child(_label("Cash  $%d" % int(save["cash"]), 18))
	vb.add_child(HSeparator.new())
	var owned: Array = save["bikes"]
	for i in range(RData.BIKES.size()):
		var b: Dictionary = RData.BIKES[i]
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 14)
		var swatch := ColorRect.new()
		swatch.color = b["col"]
		swatch.custom_minimum_size = Vector2(10, 34)
		row.add_child(swatch)
		var info := VBoxContainer.new()
		info.custom_minimum_size = Vector2(300, 0)
		info.add_child(_label(str(b["name"]), 17))
		info.add_child(_label("Top %d  ·  Accel %d  ·  Grip %.2f  ·  Tough %d" % [int(b["top"]), int(b["acc"]), float(b["grip"]), int(b["tough"])], 12, C_DIM))
		row.add_child(info)
		var has := owned.has(i)
		var riding := int(save["bike"]) == i
		var price_text := "Owned" if has else "$%d" % int(b["price"])
		var pl := _label(price_text, 15, C_DIM if has else C_TEXT)
		pl.custom_minimum_size = Vector2(80, 0)
		row.add_child(pl)
		if riding:
			var rb := _button("Riding", Callable())
			rb.disabled = true
			rb.custom_minimum_size = Vector2(90, 38)
			row.add_child(rb)
		elif has:
			var rb2 := _button("Ride", _ride.bind(i))
			rb2.custom_minimum_size = Vector2(90, 38)
			row.add_child(rb2)
		else:
			var bb := _button("Buy", _buy.bind(i), int(save["cash"]) >= int(b["price"]))
			bb.disabled = int(save["cash"]) < int(b["price"])
			bb.custom_minimum_size = Vector2(90, 38)
			row.add_child(bb)
		vb.add_child(row)
	vb.add_child(HSeparator.new())
	vb.add_child(_button("Back", _show_menu))

func _ride(i: int) -> void:
	save["bike"] = i
	RData.store_save(save)
	_show_garage()

func _buy(i: int) -> void:
	var price := int(RData.BIKES[i]["price"])
	if int(save["cash"]) < price:
		return
	save["cash"] = int(save["cash"]) - price
	var owned: Array = save["bikes"]
	if not owned.has(i):
		owned.append(i)
	save["bike"] = i
	RData.store_save(save)
	_show_garage()

func _show_result(res: Dictionary, unlocked_new: bool) -> void:
	var vb := _new_panel()
	var place := int(res["place"])
	vb.add_child(_label("%s place" % RData.ord(place), 44, C_ACC if place <= 3 else C_TEXT))
	vb.add_child(_label("%s · %s" % [str(res["track"]), _fmt_time(float(res["time"]))], 16, C_DIM))
	vb.add_child(HSeparator.new())
	vb.add_child(_label("Prize  $%d" % int(res["prize"]) if place <= 3 else "No prize outside the top three", 18))
	vb.add_child(_label("Knock-out bonus  $%d  (%d KO%s)" % [int(res["bonus"]), int(res["kos"]), "" if int(res["kos"]) == 1 else "s"], 16))
	vb.add_child(_label("Wipeouts  %d" % int(res["wipes"]), 16, C_DIM))
	vb.add_child(_label("Cash now  $%d" % int(save["cash"]), 18))
	if unlocked_new:
		vb.add_child(_label("The next road is open in the classic RASH.", 14, C_ACC))
	vb.add_child(HSeparator.new())
	vb.add_child(_button("Race again", _start_race, true))
	vb.add_child(_button("Garage", _show_garage))
	vb.add_child(_button("Menu", _show_menu))

# ── HUD ─────────────────────────────────────────────────────────────────────

func _build_hud() -> void:
	hud = Control.new()
	hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ui.add_child(hud)
	_full(hud)
	l_place = _label("1st / 8", 34, C_ACC)
	_outline(l_place)
	hud.add_child(l_place)
	_at(l_place, 0, 0, 22, 12, 222, 56)
	l_time = _label("0:00.0", 18)
	_outline(l_time)
	hud.add_child(l_time)
	_at(l_time, 0, 0, 24, 56, 160, 80)
	l_speed = _label("0", 46)
	l_speed.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_outline(l_speed)
	hud.add_child(l_speed)
	_at(l_speed, 1, 0, -190, 8, -20, 64)
	var unit := _label("km/h", 14, C_DIM)
	unit.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_outline(unit)
	hud.add_child(unit)
	_at(unit, 1, 0, -90, 62, -20, 84)
	hp_bar = ProgressBar.new()
	hp_bar.show_percentage = false
	var fill := StyleBoxFlat.new()
	fill.bg_color = Color("#d9503f")
	fill.set_corner_radius_all(4)
	var back := StyleBoxFlat.new()
	back.bg_color = Color("#00000088")
	back.set_corner_radius_all(4)
	hp_bar.add_theme_stylebox_override("fill", fill)
	hp_bar.add_theme_stylebox_override("background", back)
	hud.add_child(hp_bar)
	_at(hp_bar, 0, 1, 22, -36, 262, -22)
	var hp_l := _label("HEALTH", 11, C_DIM)
	_outline(hp_l)
	hud.add_child(hp_l)
	_at(hp_l, 0, 1, 22, -56, 122, -38)
	l_weapon = _label("", 15)
	l_weapon.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_outline(l_weapon)
	hud.add_child(l_weapon)
	_at(l_weapon, 1, 1, -420, -42, -20, -18)
	prog_bar = ProgressBar.new()
	prog_bar.show_percentage = false
	var pf := StyleBoxFlat.new()
	pf.bg_color = C_ACC
	var pb := StyleBoxFlat.new()
	pb.bg_color = Color("#00000066")
	prog_bar.add_theme_stylebox_override("fill", pf)
	prog_bar.add_theme_stylebox_override("background", pb)
	hud.add_child(prog_bar)
	_at(prog_bar, 0.5, 0, -180, 8, 180, 14)
	l_banner = _label("", 64, Color.WHITE)
	l_banner.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l_banner.add_theme_color_override("font_outline_color", Color("#000000"))
	l_banner.add_theme_constant_override("outline_size", 8)
	hud.add_child(l_banner)
	_at(l_banner, 0.5, 0, -320, 130, 320, 220)
	l_pause = _label("PAUSED  ·  P to resume", 30, Color.WHITE)
	l_pause.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l_pause.visible = false
	hud.add_child(l_pause)
	_at(l_pause, 0.5, 0.5, -240, -20, 240, 20)
	hud.visible = false

func _process(delta: float) -> void:
	if banner_left > 0.0:
		banner_left -= delta
		if banner_left <= 0.0:
			l_banner.text = ""
	if race == null or race.player == null:
		return
	var p := race.player
	l_speed.text = str(int(p.v / Race.KMH))
	l_place.text = "%s / %d" % [RData.ord(race.place()), race.racers.size()]
	l_time.text = _fmt_time(race.time)
	hp_bar.max_value = p.hp_max
	hp_bar.value = maxf(p.hp, 0.0)
	prog_bar.value = race.progress() * 100.0
	if p.weapon != "":
		l_weapon.text = "%s  ×%d     KOs %d   +$%d" % [str(RData.WEAPONS[p.weapon]["name"]), p.uses, race.kos, race.bonus]
	else:
		l_weapon.text = "Unarmed     KOs %d   +$%d" % [race.kos, race.bonus]

func _on_banner(text: String, secs: float) -> void:
	l_banner.text = text
	banner_left = secs

# ── race flow ───────────────────────────────────────────────────────────────

func _start_race() -> void:
	if menu:
		menu.queue_free()
		menu = null
	if race:
		race.queue_free()
	race = Race.new()
	add_child(race)
	race.banner.connect(_on_banner)
	race.finished.connect(_on_finished)
	race.setup(RData.BIKES[int(save["bike"])])
	hud.visible = true
	l_pause.visible = false
	l_banner.text = ""

func _end_race_view() -> void:
	if race:
		race.queue_free()
		race = null
	hud.visible = false
	l_pause.visible = false
	l_banner.text = ""

func _on_finished(res: Dictionary) -> void:
	_end_race_view()
	var place := int(res["place"])
	var gain := int(res["prize"]) + int(res["bonus"])
	save["cash"] = int(save["cash"]) + gain
	save["earned"] = int(save["earned"]) + gain
	var unlocked_new := false
	if place <= 3 and int(save["unlocked"]) < 1:
		save["unlocked"] = 1
		unlocked_new = true
	var rec: Dictionary = save["rec"]
	var old: Variant = rec.get("valley")
	var t := snappedf(float(res["time"]), 0.1)
	if old == null or place < int(old["place"]) or (place == int(old["place"]) and t < float(old["time"])):
		rec["valley"] = {"place": place, "time": t}
	save["rec"] = rec
	RData.store_save(save)
	_show_result(res, unlocked_new)

func _unhandled_input(event: InputEvent) -> void:
	if race == null:
		return
	if event is InputEventKey and event.pressed and not event.echo:
		if event.physical_keycode == KEY_ESCAPE:
			_end_race_view()
			_show_menu()
		elif event.physical_keycode == KEY_P and race.state != "grid":
			race.paused = not race.paused
			l_pause.visible = race.paused
