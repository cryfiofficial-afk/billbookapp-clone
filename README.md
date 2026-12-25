# Galla

GST billing, stock and accounts for small Indian shops. Runs in the browser, installs like an app, works offline.

## Run it
- Double-click `Start Galla.bat`. It opens http://localhost:4173.
- Records belong to that exact address. The `npm run dev` address keeps its own separate records.
- `npm install` once, then `npm run dev` to work on it.
- `npm run build` then `npm run preview` for the real, installable version.
- `npm test` checks the tax and accounting rules.

## How it is built
- `src/domain`: all tax, stock and balance rules. No UI code, fully tested. Money is whole paise.
- `src/store.ts`: saves to IndexedDB on the device. With `src/config.ts` filled in, it also syncs to Supabase (see `SETUP-ONLINE.md`).
- `src/domain/sync.ts` and `src/cloud.ts`: merging and sending changes. `database/setup.sql` is the database.
- `src/screens`: one file per area of the app.

Stock, dues and balances are worked out from the documents each time and never stored, so they cannot drift.
The app name is in `index.html`, `public/manifest.webmanifest`, `src/App.tsx`, `src/ui.tsx` and `src/screens/Settings.tsx`.

## Not included yet
Separate staff logins, e-invoice (IRN) and e-way bills, GST portal JSON upload, batch and expiry tracking, multiple godowns.
