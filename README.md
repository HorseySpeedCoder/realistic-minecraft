# Realistic Minecraft (Browser)

A browser-based Minecraft-style prototype with first-person movement, block building/mining, basic enemy combat, and save/load support.

## Run locally

```bash
python3 -m http.server 4173
```

Open <http://localhost:4173>.

## Features

- Move: `W A S D`
- Sprint: `Shift`
- Jump: `Space`
- Look: mouse (after clicking the game)
- Mine / attack: Left click
- Place selected block: Right click
- Select block type: `1-5`
- Save, Load, New World buttons in HUD

## Notes

- Saves are stored in browser `localStorage`.
- This is still a lightweight prototype, not the full official Minecraft game.
