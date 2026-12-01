# RASH 3D (Godot source)

Godot 4.4 project for the 3D version of RASH. The web build in `/rash3d` is exported from here
and opened over the arcade from the RASH menu (button "Play 3D"). It reads and writes the same
`rash_save_v1` save as the canvas version in `arcade-games.js`.

Rebuild the web export (Godot 4.4.1 and its web export templates installed):

    godot --headless --path godot-src/rash3d --export-release "Web" ../../rash3d/index.html

The export uses the single-threaded web template, so it runs on GitHub Pages without special headers.

Checks without a display:

    godot --headless --path godot-src/rash3d --script res://tools/sim.gd    # a bot drives a full race
    xvfb-run -a godot --path godot-src/rash3d --rendering-driver opengl3 --script res://tools/shot.gd   # screenshots to /tmp/shots

Files: `data.gd` (bikes, weapons, Valley Run, save), `road.gd` (road, scenery), `race.gd` (riders, traffic,
fighting, camera), `models.gd` (bikes and cars), `main.gd` (menu, garage, results, HUD).
