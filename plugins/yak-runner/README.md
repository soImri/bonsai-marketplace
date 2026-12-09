# Yak Runner

The endless runner from the offline page, with Yako in the lead role.

- **Play:** open **Yak Runner** in the left rail. Space or the up arrow jumps, the down arrow ducks (and drops you faster mid-air), **M** mutes, **P** pauses. On a touch screen, tap to jump and hold a second finger to duck.
- **The game:** jump the bonsai, duck under the birds, and keep going as the run speeds up. Every 700 points the day turns to night and back. Run into something and Yako stops with his score; tap or press to go again.
- **Plays nicely with Bonsai:** the game takes keyboard focus when it opens (click it to take it back), so Space never starts dictation and the arrows never scroll. Click anywhere else in Bonsai and the run pauses. It follows the light or dark theme and fits the pane at any size.
- Your high score stays on this computer.

It is just for fun: no tools, no network, no reading of your data. To turn it off, switch it off in **Apps & Skills → Installed → Yak Runner**.

## Develop

The game lives in `src/game.js`. Every sprite is drawn from shapes onto a pixel grid when the game mounts, so there are no image files. `ui.tsx` (the app page) is generated from it, along with a standalone copy you can open in any browser (it also works as a site's 404 page):

```
node scripts/build.mjs path/to/yak-runner.html
```

`test/harness.html` loads `src/game.js` with a debug handle for headless checks; the shipped page has none.
