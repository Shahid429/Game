# The Drowned Colossus

A short playable boss fight. The footage in `media/` is the graphics; `game.js` slows, holds and
rewinds it in response to the player.

## Play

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

## Tune it

All timings are in seconds of footage, at the top of `game.js`:

- `BEATS`: each prompt, its window, and where a miss rewinds to
- `BLOWS`: boss health after each hit
- `LEVEL`: reaction time and damage per difficulty

## The film

`media/colossus-1080.mp4` (desktop) and `colossus-720.mp4` (phones) were made from the original 720p, 24 fps video:
upscaled with Real-ESRGAN, then interpolated with RIFE to 60 fps, and up to 192 fps inside the slow-motion
prompts. If you move a prompt in `BEATS`, its slow motion will show fewer frames until the film is rebuilt.
