# Spin Wheel Game + Admin Panel

An interactive Spin Wheel web app with a **separate Admin Panel**, **player name capture**, **smooth canvas wheel physics + sound + confetti animations**, and **Firebase Hosting** support.

## Features

- **Spin Wheel Game (`/`)**
  - Captures the **player's name** before spinning.
  - Smooth high-DPI HTML5 Canvas wheel with chasing LED rim lights, metallic pegs, spring-loaded top pointer flapper, and realistic deceleration.
  - Synthesized Web Audio peg ticks & celebratory win fanfare (toggleable).
  - Animated post-spin celebration modal with confetti burst displaying the **player's name** and the **winning number**.
  - Live Recent Winners history list.

- **Separate Admin Panel (`/admin`)**
  - Interactive **1–50 number picker grid** to toggle numbers on/off the wheel with one click.
  - Add **custom numbers** (comma-separated) or **number ranges** (e.g., `1` to `12`).
  - Live wheel preview, shuffle/sort/clear controls, and game settings (title, subtitle, spin duration, raffle mode to remove winner after spin, duplicate numbers toggle, sound toggle).
  - Spin history table with **CSV export**.
  - Real-time sync to the game screen via `BroadcastChannel` + `localStorage` (and optional **Firebase Realtime Database** for multi-device sync).

## Run Locally

1. Start the local server (works out of the box with Node.js, no extra dependencies required):

   ```bash
   npm start
   ```

2. Open in your browser:
   - **Spin Wheel Game:** `http://localhost:5000/`
   - **Admin Panel:** `http://localhost:5000/admin`

## Deploy to Firebase Hosting

1. Log in to Firebase (if not already logged in):

   ```bash
   firebase login
   ```

2. Link your Firebase project (select or create a project):

   ```bash
   firebase use --add
   ```

3. Deploy to Firebase Hosting:

   ```bash
   firebase deploy --only hosting
   ```

4. *(Optional)* For multi-device real-time sync between an Admin device and a Display device:
   - Enable **Firebase Realtime Database** in your Firebase Console.
   - Add your `databaseURL` in `public/js/firebase-config.js` (or enter it in the Admin Panel UI) and redeploy.
