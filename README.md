# X-15 flight simulator

Fly the X-15 from the B-52's pylon to a dead-stick landing on Rogers Dry Lake.

![The X-15 climbing under rocket power at Mach 1.7, 50,000 ft over Nevada](docs/climb.jpg)

**[Play it in your browser](https://cubes321.github.io/x-15/)** (desktop, with a keyboard or gamepad)

Or download `dist/x15.html` and open it. It is one self-contained file: no server, no network, no installs.

| Re-entry from the cockpit | Touching down on Rogers Dry Lake |
|---|---|
| ![Cockpit view at 175,000 ft, with the curved horizon and black sky](docs/reentry.jpg) | ![The X-15 four feet above the lakebed, skids and nose gear down](docs/landing.jpg) |

## Flying it

The top-left prompt always says what to do next and which key does it. The yellow needles on the attitude ball
show where to put the nose; the plotting board shows your track (red) against the plan (dashed).

| Phase | What to do |
|---|---|
| Drop | `Space` to drop, `Space` again to light the engine |
| Boost | Hold `↓` to the planned pitch, let go, shut down with `I` on time |
| Coast | `X` sets the re-entry angle of attack; `T` speeds up time |
| Re-entry | Hold about 5 g, release `X` once level |
| Glide | Follow the needles; `B` for speed brakes when energy is high |
| Pattern | Left turn, 45° of bank, 300 knots |
| Landing | `V` drops the ventral fin, flare near 1,000 ft, then `F` flaps, `G` gear, touch at about 190 knots |

`N` turns the radio voices on and off. `Esc` lists every control. `O` hands over to the autopilot, or takes the airplane back, at any time. Start with
**Approach and landing** if you want to survive the full missions.

## Where the numbers come from

| Data | Source |
|---|---|
| Lift slope, zero-lift drag, drag due to lift, speed-brake drag, geometry | NASA TN D-3343, figs 8, 9, 10, 19, table I (read off the plots) |
| Low-speed L/D, flap, gear and ventral effects, pattern and flare technique | NASA TN D-1057 |
| Weights, burn time, burnout conditions, re-entry technique | AIAA-93-0309 (Dana) |
| Flight 91 altitude and speed; XLR99 thrust | Wikipedia |
| Moments of inertia, stability derivatives, thruster and gear forces, structural limits | **Estimated**: see `EST` in `src/physics/constants.js` and `derivatives()` in `src/physics/aero.js` |
| Skin temperature | **Simplified** one-node heat balance, scaled to plausible peaks |
| Terrain | **Approximate**: real places, hand-placed ranges and lakes, procedural detail |

No wind, no engine failures, and the earth does not rotate. Gamepad support is written but has not been tried on real hardware.

## Radio voices

The calls are recorded with Kokoro into `assets/voice` and embedded in the page, so playing needs no speech
software. The wording lives in `src/radio-lines.js`. After changing a line, run `npm run voices -- <id>` (needs
ffmpeg and a Python with `kokoro`; set `TTS_PY` to it), then `npm run build`.

## Developing

```
npm install
npm run build     # writes dist/x15.html
npm test          # flies every mission headless, in parallel (about 10 s); add  -- -q  for a summary
```

`test/fly.mjs` checks the physics and guidance against published figures. `test/keyboard.mjs` checks that a slow,
imprecise pilot using only on/off keys can still land; one variant uses nothing but what the screen shows. `src/physics` has no browser dependencies.

Every push to `master` runs the tests, builds the page and publishes it to GitHub Pages.

## License

[MIT](LICENSE). The built page includes [three.js](https://threejs.org), also MIT; both notices are embedded in it.
The radio voices were generated with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M).
