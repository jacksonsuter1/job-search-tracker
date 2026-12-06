# Job Search Tracker

A mobile-first progressive web app for tracking applications, interviews, and follow-ups. The dashboard loads the signed-in account’s applications from Cloud Firestore.

## Local preview

Run `python3 -m http.server 8080` in this directory and open `http://localhost:8080`.

## GitHub Pages

Create a dedicated repository for the app source. Keep personal application records and exported backups outside the repository. Push these files to the root of `main`, then open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select **main** and **/ (root)**, and save. Open the URL listed by GitHub after deployment.

On iPhone, open that URL in Safari and choose **Share → Add to Home Screen**. Enable **Open as Web App** if offered and tap **Add**. Use the same URL on your computer.

## Sign-in and backups

Sign in with the tracker owner's Google account on each device. Applications sync through Cloud Firestore, and writes require a connection. Leave **Keep me signed in on this device** off on shared or work computers. Firestore uses an in-memory cache.

Use **Manage data → Export JSON** to keep a separate backup. Import supports version 1–3 backups. If the same application ID has different edits, review the values and choose which version to keep before confirming. Keep backups private. Import up to 500 changed records per operation.

**Manage data → Review CSV import** matches columns and previews selectable rows before saving. Use ISO dates or month/day/year dates, and 24-hour interview times in HH:MM. Possible duplicates are deselected by default.

Unfinished past interviews stay in **Needs attention** until marked done or rescheduled. Open an interview to save its prep checklist or download its saved calendar event. Interviews with a time use Eastern Time. Interviews without a time export as all-day events.

## App icons and cache

- `favicon.png` is the browser tab icon. `apple-touch-icon.png` is the iPhone Home Screen icon.
- `icon-192.png` is used for the site’s navigation mark and the install manifest. `icon-512.png` is the larger install icon and can be masked to the platform’s preferred shape.
- When releasing app-shell changes, increment the cache version in `sw.js` and keep its asset URLs aligned with `index.html`, `manifest.webmanifest`, and the module imports.
- If an existing iPhone shortcut keeps its old icon, remove the shortcut and add it again from Safari after the site has updated.
