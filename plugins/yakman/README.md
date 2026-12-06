# Day 6 of 15 Days of Yakmas: Yakman

A holiday maze game inside Bonsai.

- **Play:** open **Yakman** in the left rail. Arrow keys or WASD steer the yak, space starts, **P** pauses, **M** mutes. On a touch screen, swipe.
- **The game:** munch every snowflake in the evergreen maze. Grab a golden bonsai and the four baddies (Frost, Fang, Grumble and Cinder) turn frosty for a few seconds: chase them down for 200, 400, 800 and 1600 points. Clear the maze for the next level; each one is a little faster.
- **Plays nicely with Bonsai:** the game takes keyboard focus when it opens (click it to take it back), so arrow keys move the yak instead of scrolling. Click anywhere else in Bonsai and it pauses. It fits the pane at any size.
- Your high score stays on this computer.

It is just for fun: no tools, no network, no reading of your data. To turn it off, switch it off in **Apps & Skills → Installed → Yakman**.

## Develop

The game lives in `src/game.js`. `ui.tsx` (the app page) is generated from it, along with a standalone copy you can open in any browser:

```
node scripts/build.mjs path/to/yakman.html
```

`test/harness.html` loads `src/game.js` with a debug handle for headless checks; the shipped page has none.
