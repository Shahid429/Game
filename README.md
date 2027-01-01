# Games

- `/`: The Drowned Colossus, a boss fight
- `/rooftop/`: Reach the Rooftop, a 3D third-person survival shooter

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

A real-time 3D game: move anywhere, sneak, shoot, reload, dodge and climb past robots to the rooftop. Only the closing scene is video.

| Action | Keyboard and mouse | Touch | Gamepad |
|---|---|---|---|
| Move | W A S D | Left thumb joystick | Left stick |
| Look, aim | Mouse, right button | Drag on the right, Aim button | Right stick, LT |
| Fire | Left button | Fire button (drag on it to steer) | RT |
| Reload | R | Reload | X |
| Change weapon | 1 2 3, wheel or X | Swap | Y |
| Sprint | Shift | Push the joystick past its edge | Press left stick |
| Jump, climb, vault | Space | Up arrow | A |
| Dodge | Q | Dodge | B |
| Crouch | C | Crouch | Press right stick |
| Strike | F | Strike | RB |
| Medkit | H | + | D-pad up |
| Pause | Esc or P | Pause | Start |

- `game.js`: rules, controls, robots' behaviour, story, display. Difficulty is in `LEVEL`, checkpoints in `STAGES`.
- `actors.js`: survivor, robots and weapon numbers (`GUNS`, `KINDS`)
- `world.js`: the level; `engine.js`: materials, collision, picture effects; `audio.js`: synthesised sound

Picture quality drops by itself on slower devices.

Credits: [three.js](https://threejs.org) (MIT, licence in `vendor/`); surface scans from Poly Haven and ambientCG (public domain); bark, leaf and grass textures from [ez-tree](https://github.com/dgreenheck/ez-tree) (MIT).
