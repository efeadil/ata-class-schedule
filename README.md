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
