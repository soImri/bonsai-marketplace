# Day 7 of 15 Days of Yakmas: 2048 (with Watch AI)

The classic sliding-tile puzzle inside Bonsai, plus a button that plays it for you.

- **Play:** open **2048** in the left rail. Arrow keys or WASD slide the tiles, **N** starts a new game, **U** undoes a move. On a touch screen, swipe. Equal tiles merge; make a **2048** tile (then keep going for 4096 and beyond).
- **Watch AI:** press **Watch AI** and the game plays itself. Pick **1×**, **4×** or **Max** speed at any time. Press any key, swipe, or press any button (New game, Undo, Stop AI) and the game is yours again, mid-board.
- **How the AI works:** a local expectimax search (no model, no network). It looks ahead over your moves and the random tiles that could appear, and scores positions by monotonicity (big tiles in a tidy gradient), empty cells, smoothness, and keeping the biggest tile in a corner. The depth grows with the board and is capped by a per-move time budget of about 30 ms (12 ms at Max). The search runs in a Web Worker so animations stay smooth; if Bonsai blocks workers it falls back to the main thread.
- **Plays nicely with Bonsai:** it follows the app's light and dark theme, takes keyboard focus when it opens (click it to take it back, so arrow keys slide tiles instead of scrolling), and fits the pane at any size.
- Your best score stays on this computer.

It is just for fun: no tools, no network, no remote assets, no reading of your data. To turn it off, switch it off in **Apps & Skills → Installed → 2048**.

## Credit

2048 was created by [Gabriele Cirulli](https://github.com/gabrielecirulli/2048) (MIT licence, 2014). This is an independent re-implementation of his game for Bonsai, with its own code, solver and look; the rules and the name are his. The page carries a one-line credit.

## Develop

The game lives in `src/engine.js` (pure game logic and the Watch AI solver) and `src/game.js` (the page). `ui.tsx` (the app page) is generated from them, along with a standalone copy you can open in any browser:

```
node scripts/build.mjs path/to/game-2048.html
```

- `node test/run.mjs [games]` runs the headless checks: game rules, solver sanity, and full solver games (reports how often it reaches 2048, the biggest-tile spread and ms per move).
- `test/harness.html` loads the sources with a debug handle (`window.__g2048`) for browser checks (`?theme=dark`, `?noworker=1`); the shipped page has none.
