# Games

- `/`: The Drowned Colossus, a boss fight
- `/rooftop/`: Reach the Rooftop, a run, climb and shoot mission

## The Drowned Colossus

A short playable boss fight. The footage in `media/` is the graphics; `game.js` slows, holds and
rewinds it in response to the player.

### Play

    python3 -m http.server 8000

Then open http://localhost:8000. Any static host (such as GitHub Pages) also works.

| Action | Keyboard | Gamepad |
|---|---|---|
| Run (hold) | W or ↑ | Stick or D-pad up |
| Jump | Space or I | △ / Y |
| Dodge | K, O or left Shift | ◯ / B |
| Strike | J, X or Enter | ✕ / A |
| Pause | Esc or P | Options / Start |
| Show frame rate | F | |

Phones and tablets get on-screen buttons.

### Tune it

All timings are in seconds of footage, at the top of `game.js`:

- `BEATS`: each prompt, its window, and where a miss rewinds to
- `BLOWS`: boss health after each hit
- `LEVEL`: reaction time and damage per difficulty

### The film

`media/colossus-1080.mp4` (desktop) and `colossus-720.mp4` (phones) were made from the original 720p, 24 fps video:
upscaled with Real-ESRGAN, then interpolated with RIFE to 60 fps, and up to 192 fps inside the slow-motion
prompts. If you move a prompt in `BEATS`, its slow motion will show fewer frames until the film is rebuilt.

## Reach the Rooftop

Same engine, plus free aiming: robots are tracked through the footage, and the mouse, a finger or the right stick aims.

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Run (hold) | W | Left stick or D-pad up |
| Jump, climb | Space | ✕ / A |
| Dodge, cover | K, C, S or left Shift | ◯ / B |
| Aim and fire | Mouse, or arrow keys and J | Right stick, R1 or R2 |
| Reload | R | ▢ / X |
| Pause, frame rate | Esc, F | Options / Start |

Everything to tune is at the top of `rooftop/game.js`: `BEATS` (prompts, fights and each robot's `track`), `LEVEL`, `MAG` and `RATE`.
