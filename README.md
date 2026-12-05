# Job Search Tracker

A mobile-first progressive web app for tracking applications, interviews, and follow-ups. The app starts with an empty dashboard.

## Local preview

Run `python3 -m http.server 8080` in this directory and open `http://localhost:8080`.

## GitHub Pages

Create a dedicated repository for the app source. Keep personal application records and exported backups outside the repository. Push these files to the root of `main`, then open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select **main** and **/ (root)**, and save. Open the URL listed by GitHub after deployment.

On iPhone, open that URL in Safari and choose **Share → Add to Home Screen**. Enable **Open as Web App** if offered and tap **Add**. Use the same URL on your computer.

## Data and the trial

The app saves records in the current browser or installed app's storage. Use **Manage data → Export JSON** and **Import JSON** to transfer entries. A matching ID with different edits causes the import to stop without changing your entries. Keep backup files private. Automatic cross-device synchronization requires a separate authenticated data store.

Existing browser records and version 1 JSON backups are read in the new format. Each legacy interview, interaction, and follow-up becomes an activity. The application stays in the same browser storage.

**Manage data → Review CSV import** matches columns and previews selectable rows before saving. Use ISO dates or month/day/year dates, and 24-hour interview times in HH:MM. Possible duplicates are deselected by default.

When shipping app-shell changes, increment the cache version in `sw.js`.
