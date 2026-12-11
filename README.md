# ATA Plan

Android app for Adil's ATA class schedule (Computer Engineering, semester V).

- Today: live countdown to the end or start of a class, Zoom button or room and campus
- Weekly timetable from the official `AI V.pdf`, academic calendar 2026/2027, personal exams and deadlines
- Checks the public schedule file every hour (no login). If it changes: notification, the timetable updates itself, and the app shows what changed
- Reminder 10 minutes before each class

## Install
Open the latest release on your phone, download `ATA-Plan.apk` and open it. Android asks to allow installs from your browser once.

## How it is built
`www/` is the app (plain HTML/JS), wrapped with Capacitor. `www/parser.js` reads the PDF; `www/runners/check.js` is the hourly background check. Every push to `main` builds the APK with GitHub Actions and publishes it as a release; build logs go to the `ci-logs` branch.

## Server data
A scheduled workflow (`.github/workflows/sync.yml`) runs every 10 minutes: it reads the ETag of every timetable PDF in the public share, parses only the changed ones with `www/parser.js`, and commits `index.json` plus one JSON per timetable to the `data` branch. The app reads them from raw.githubusercontent.com and falls back to the share itself. Group lists (student numbers) are never processed or published by the server; student lookup happens on the phone.

## Architecture faculty
The Architecture faculty publishes its timetables as spreadsheets in a second public share. `ci/sync/sync_xlsx.py` (run by the same 10-minute workflow) checks it, reads the changed `ROZKŁAD … ZIMOWY 2026 - 2027` files with `ci/sync/xlsx_parser.py` (weekday plans, weekend plans with their meeting dates, first/second-half and alternating-week markers) and adds them to `index.json` under `ARCH:` keys. Students pick their plan and groups in the app; the student lists in that share are never read.
