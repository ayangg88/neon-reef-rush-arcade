# Neon Reef Rush

[![make.fun bounty](https://make.fun/badge/best-arcade-game-20261201-2000.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000)
[![reward](https://make.fun/badge/best-arcade-game-20261201-2000/ayangg88/neon-reef-rush-arcade/reward.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000)

An original neon underwater arcade game for the [make.fun "Make the best arcade game" bounty](https://make.fun/bounty/best-arcade-game-20261201-2000). Swim a glowing lanternfish through a coral reef, collect pearls, chain combos, dash through danger — and don't get eaten.

## How to play

- **Swim:** WASD / arrow keys, or steer with the mouse (the fish chases your cursor).
- **Dash:** Space or click — a burst of speed on a short cooldown. Dashing through a pearl is worth +5; dashing past a shark's jaws scores a +25 near-miss.
- **Collect:** pearls are +10 each. Grab them quickly in a row to build a combo multiplier up to x4.
- **Survive:** spiky sea urchins drift in the reef and sharks patrol it. One touch costs a life — you have 3.
- **Power-ups:** Magnet (pearls fly to you, 8s), Shield (blocks one hit, shown as a ring), Frenzy (2x points, 8s, the whole reef glows gold).
- **Waves:** clear every pearl in a wave for a growing wave-clear bonus. Each wave adds more urchins and sharks and a faster drift.
- **Game over:** shows your final score, the wave you reached, and your best score. Press **R** to play again. **M** mutes the synth sounds.

## Tech

- Single HTML5 canvas, vanilla JavaScript, no libraries, no network requests.
- All sound is synthesized live with the WebAudio API — no audio files.
- Deterministic seeded RNG; `?shot=title|play|frenzy|over` stages fixed scenes for screenshots.

## Play it

Serve the `game/` folder with any static server and open `index.html`, e.g.:

```sh
npx serve game
```

or open `game/index.html` directly in a desktop browser.

Referral code: `ye9vf8mj`
