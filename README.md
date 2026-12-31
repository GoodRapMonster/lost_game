# Hollow Below — boss fight

Fight the beast in a side-view arena. You have 100 health and the boss has 10,000. Its three attacks show red danger zones before they hit; dodge through the attack or move out of the zone, then take advantage of its recovery. The fight gets faster once the boss reaches half health.

Run `node server.js` in this folder, then open http://127.0.0.1:4173. Stop the server with Ctrl+C.

Move with A/D or the arrow keys, jump with Space/W/Up, dodge with Shift, and hold J to swing. You are invulnerable during a dodge and briefly after taking damage. Press H to toggle body and active attack hitboxes or R to restart instantly. Touch buttons are available on small screens.

Health, damage and movement values are in `config.js`. The source artwork is unchanged; approximate sprite cutouts and white outlines are generated in memory from the supplied opaque sheets. Some artifacts are expected because the sheets include backgrounds and grid lines.
