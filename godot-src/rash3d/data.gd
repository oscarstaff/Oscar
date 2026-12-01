class_name RData
extends RefCounted
## Game data copied from the canvas RASH (arcade-games.js) so both versions play alike,
## plus the save helpers. The save is the same localStorage key the canvas game uses,
## so cash, bikes and records carry over between the two.

const SAVE_KEY := "rash_save_v1"

const BIKES: Array = [
	{"name": "Rat 250", "price": 0, "top": 300.0, "acc": 115.0, "grip": 1.75, "tough": 90.0, "col": Color("#5a7ec9")},
	{"name": "Viper 500", "price": 3500, "top": 335.0, "acc": 135.0, "grip": 1.95, "tough": 105.0, "col": Color("#c24a4a")},
	{"name": "Hornet 750", "price": 9000, "top": 370.0, "acc": 158.0, "grip": 2.10, "tough": 120.0, "col": Color("#e0a52e")},
	{"name": "Phantom 1000", "price": 20000, "top": 410.0, "acc": 182.0, "grip": 2.25, "tough": 140.0, "col": Color("#2b2e36")},
]

# mult is how much harder an armed rider hits than an unarmed one (base hit is 14).
const WEAPONS: Dictionary = {
	"club": {"name": "Club", "dmg": 27.0, "reach": 1.00, "uses": 7, "mult": 1.9},
	"chain": {"name": "Chain", "dmg": 22.0, "reach": 1.30, "uses": 9, "mult": 1.6},
}

# Valley Run, the first road. speeds are km/h; length is metres.
const TRACK: Dictionary = {
	"id": "valley", "name": "Valley Run", "index": 0,
	"length": 12000.0, "top": 268.0, "rivals": 7, "traffic": 0.5, "weapons": 0.10,
	"prize": [2500, 1500, 800], "seed": 11,
}

static func setup_input() -> void:
	_bind("left", [KEY_LEFT, KEY_A])
	_bind("right", [KEY_RIGHT, KEY_D])
	_bind("up", [KEY_UP, KEY_W])
	_bind("down", [KEY_DOWN, KEY_S])

static func _bind(action: String, keys: Array) -> void:
	if not InputMap.has_action(action):
		InputMap.add_action(action)
	for k in keys:
		var ev := InputEventKey.new()
		ev.physical_keycode = k
		InputMap.action_add_event(action, ev)

static func ord(n: int) -> String:
	var suf := "th"
	if n % 100 < 11 or n % 100 > 13:
		match n % 10:
			1: suf = "st"
			2: suf = "nd"
			3: suf = "rd"
	return str(n) + suf

static func default_save() -> Dictionary:
	return {"v": 2, "cash": 0, "bikes": [0], "bike": 0, "unlocked": 0, "earned": 0, "rec": {}}

static func load_save() -> Dictionary:
	var d: Dictionary = default_save()
	var raw := ""
	if OS.has_feature("web"):
		var r: Variant = JavaScriptBridge.eval("(function(){try{return window.localStorage.getItem('%s')||''}catch(e){return ''}})()" % SAVE_KEY, true)
		if r != null:
			raw = str(r)
	elif FileAccess.file_exists("user://rash_save.json"):
		raw = FileAccess.get_file_as_string("user://rash_save.json")
	if raw != "":
		var j: Variant = JSON.parse_string(raw)
		if typeof(j) == TYPE_DICTIONARY:
			for k in d.keys():
				if j.has(k):
					d[k] = j[k]
	# JSON numbers come back as floats; keep everything integer so it saves cleanly.
	d["cash"] = int(d["cash"])
	d["earned"] = int(d["earned"])
	d["bike"] = int(d["bike"])
	d["unlocked"] = int(d["unlocked"])
	var owned: Array = []
	if typeof(d["bikes"]) == TYPE_ARRAY:
		for b in d["bikes"]:
			owned.append(int(b))
	if not owned.has(0):
		owned.append(0)
	d["bikes"] = owned
	if d["bike"] < 0 or d["bike"] >= BIKES.size() or not owned.has(d["bike"]):
		d["bike"] = 0
	if typeof(d["rec"]) != TYPE_DICTIONARY:
		d["rec"] = {}
	return d

static func store_save(d: Dictionary) -> void:
	var txt := JSON.stringify(d)
	if OS.has_feature("web"):
		JavaScriptBridge.eval("(function(){try{window.localStorage.setItem('%s', %s);" % [SAVE_KEY, JSON.stringify(txt)]
			+ "var k='arcade_best_rash',o=parseInt(window.localStorage.getItem(k))||0;"
			+ "if(%d>o)window.localStorage.setItem(k,String(%d));}catch(e){}})()" % [int(d["earned"]), int(d["earned"])], true)
	else:
		var f := FileAccess.open("user://rash_save.json", FileAccess.WRITE)
		if f:
			f.store_string(txt)
