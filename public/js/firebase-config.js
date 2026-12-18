/**
 * Optional Firebase Realtime Database Configuration
 *
 * Out of the box, the Spin Wheel Game and Admin Panel sync automatically
 * across tabs on the same browser using BroadcastChannel + localStorage.
 *
 * If you host on Firebase Hosting and want to control the wheel from an Admin
 * device (e.g., laptop/phone) while displaying the wheel on another screen:
 * 1. Enable Firebase Realtime Database in your Firebase Console.
 * 2. Paste your databaseURL below (e.g. "https://your-project-default-rtdb.firebaseio.com").
 * 3. Redeploy with `firebase deploy`.
 */
window.FIREBASE_CONFIG = {
  databaseURL: "https://sanju-f17a0-default-rtdb.firebaseio.com"
};
