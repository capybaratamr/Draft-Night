# Draft Night

A 2–8 player basketball auction draft that runs in any browser. No app or account needed to play.

## Put it online for free (about 10 minutes)

You need two free accounts: **GitHub** (holds the code) and **Render** (runs it). Only you need them, not your friends.

1. **Unzip** `bball-draft-upload.zip` somewhere easy to find.
2. Go to <https://github.com> and sign up (or sign in).
3. Click **+** (top right) → **New repository**. Name it `draft-night`, then click **Create repository**.
4. On the next page click the **uploading an existing file** link.
5. Open the unzipped folder, select **everything inside it**, and drag it onto the GitHub page. Wait for the list to finish, then click **Commit changes**.
   - Check that you see `server` and `public` folders and a `package.json` file at the top level.
6. Go to <https://render.com> and choose **Sign up with GitHub**.
7. Click **New +** → **Web Service**, then pick your `draft-night` repository (allow Render to see it if asked).
8. Fill in:
   - **Language:** Node
   - **Build Command:** `npm install --omit=dev`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
9. Click **Deploy Web Service**. After a few minutes it says **Live** and shows a link like `https://draft-night-xxxx.onrender.com`.

That link is your game. Open it, tap **Create a new room**, then **Share invite link**.

### Good to know about the free plan

- The server sleeps after about 15 minutes with nobody connected. The next visit takes about a minute to wake it, so open the link a little before game night.
- Rooms live in memory. If the server restarts or you upload a change mid-game, that game is lost.
- Free plan limits change from time to time; check Render's site if something looks different.

## Test mode (replay the animations)

Add `?test=1` to the game's address to jump straight to a tournament with 8 pretend players. **Play again** makes a new one.

- `?test=1` whole tournament
- `?test=final` starts at the walkout for the final
- `?test=champion` starts at the champion sequence

## Run it on your own computer

Install [Node.js](https://nodejs.org), then in this folder:

```
npm install
npm start
```

Open <http://localhost:3000>. To test with phones on the same Wi-Fi, use your computer's local IP address instead of `localhost`.

## Changing things

| What | Where |
|---|---|
| Players and ratings | `server/players.js` and `server/players-more.js`, 356 players (name, position, era, height in inches, 11 ratings; Height is calculated) |
| Timers, starting money | top of `server/room.js` |
| How games are decided | `server/tournament.js` |
| Tournament scenes, auras, sounds | `public/show.js`, `public/fx.js`, `public/sound.js` |
| Look and animations | `public/style.css`, `public/app.js` |

Ratings are subjective estimates. Edit any you disagree with.

Player pictures on the bidding screen are freely licensed photos from Wikimedia Commons, loaded from Wikimedia and credited under each one. The links live in `server/photos.json`. After adding players, run `node tools/find-photos.js` to look up their photos; if it picks up the wrong person or none, put the right Wikipedia article title in `tools/photo-titles.json`. A few players have no free photo and show their initials.

## Rules worth knowing

- A **Pass** applies to the current price. A new bid gives everyone another chance.
- You can bid all your money. Once nobody can pay, empty categories are filled with random leftover players for free.
- If you lose connection, your seat is held. After 60 seconds a simple bot plays for you until you return.

## Tests

- `npm test` — rules, edge cases and full games over real connections.
- `node test/browser.js 8 --chaos` — full game in 8 separate browser windows (needs Microsoft Edge, or set `BROWSER_CHANNEL=chrome`).
