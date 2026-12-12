# Changelog

What field staff, supervisors and project admins notice in the OctoSFA mobile app, newest first.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions: `X.Y.Z` of `pubspec.yaml`
([ADR-0069](../../docs/adr/0069-mobile-versioning-and-releases.md)). A PR that changes what people see
or do in the app adds a line under `Unreleased`; the release PR moves those lines under its version.
The section of a version is the release note testers get with the build. CI warns on a PR that changes
`lib/` without touching this file.

## [Unreleased]

### Added

- OctoSFA can run inside the company's field app: you sign in there with your email, and OctoSFA opens with that email already entered, or signs you in at once. «Sign out» takes you back to the sign-in screen of that app, and «Update the app» there has an «Update» button that opens its store page. Icons and order PDFs look the same there as in the OctoSFA app. Inside that app OctoSFA also sends your visits in the background and syncs after a push, and notifications of that app do not open OctoSFA. The OctoSFA app itself works as before.

## [1.7.0] - 2026-11-12

### Added

- Orders: when your project has orders on and you may create them, an «Orders» tab lists your order drafts, and «Create order» appears in the outlet card and in a visit in progress. A draft is kept on the phone, one per outlet; its details (contract, delivery date, warehouse, price type, delivery method, discount, promotion, comment) follow the project's rules, and the earliest delivery date is tomorrow in the project's time zone.
- Orders: the draft screen shows its lines grouped by stock on the chosen warehouse (added, partially available, out of stock) with price, discount, VAT, sum and «48 of 240 in stock», and the order totals. «Products» opens the catalog of the warehouse: search by name or code, product groups, «Hide out of stock», pick several products and set their quantity, discount and price type at once. A line whose product or price left the catalog is marked «Unavailable», and the app tells you when prices under your lines have changed. Swipe a line to remove it, with «Undo».
- Orders: «Send» puts the order in the queue; it goes to the server as soon as there is network, also from a day without it, and the sync indicator and «Upload» count queued orders. While it waits, «Back to draft» lets you change it. An order the server refuses comes back «Rejected» with the reason and the fields or lines to fix, then «Send again». Drafts can be deleted one by one or all at once. «Sent» lists the accepted orders by day and opens each one without network: number, details, lines, VAT and totals. Signing out warns about queued orders and drafts.
- Orders: «PDF» on a draft and «Order PDF» on a sent order build the order document on the phone, without network, in the app language: details, lines with the list price (draft) or the discounted price (sent order), VAT, amounts, weight and totals; «Promotion» only when promotions are on in your project. View it in the app and «Share» it to print, save, email or send in a messenger.

### Changed

- New icons across the app, the same as in the web admin: outline icons for tabs, statuses, buttons and fields. The selected tab is shown by its highlight.

## [1.5.0] - 2026-10-26

### Added

- When the company turns on the location log for the project, the app explains once what it saves: your location at the start and finish of a visit, with a camera photo and when the day map opens, never in the background. The same explanation, the location access and the points waiting to be sent are in Settings → Location.

## [1.4.0] - 2026-10-26

### Added

- Number fields and multiline text have a bar above the keyboard with ↑/↓ to the previous or next field and «Done», on iPhone and Android alike: prices down a SKU list can be entered without touching the list.

### Changed

- The keyboard closes with a tap outside the field and when the list is scrolled. Return in a single-line field moves to the next field.

## [1.3.0] - 2026-10-24

### Added

- Notifications about new tasks, chat messages and «Announcements», also with the app closed;
  a tap opens the task or the chat. A new or changed plan comes to the phone in the background
  on its own.
- «Notifications» in the settings: switch notifications about new tasks and chat messages on or off; announcements from the office always come. If the phone does not allow notifications of the app, the section says so and opens the phone settings. A change made without a connection is kept and sent when the network is back.

### Changed

- The question about notifications explains the reminder, tasks and messages; a supervisor also
  gets it the first time «Chats» is opened.

## [1.2.1] - 2026-10-24

### Changed

- The day map is dark in the dark theme of the app.

## [1.2.0] - 2026-10-24

### Added

- Chats, when the project has the messenger on: a «Chats» tab with unread counters, «Announcements» from the office, team and direct chats, new chats with people you may write to, replies by a swipe, copy and delete by a long press, and «Sending», «Delivered» and «Read» marks. Without a connection a message waits as «Not sent» and goes by itself when the network is back while the app is open.
- Photos and files in chats: attach photos from the camera or the gallery and PDF, Excel or CSV files (up to 10 in a message); tap a photo to see it full screen, tap a file to open it. Cards of an outlet, a visit or a task show its name and open its screen. A photo or file deleted after the project's storage period says so.

### Changed

- A new look in the colours of the OctoSFA icon: white cards without borders on a light grey background, selected options in a dark pill, a floating bottom menu with labels on every tab and softer rounded corners. The dark theme follows the admin. Text stays at least 7:1 for outdoor work.

## [1.1.0] - 2026-10-23

### Added

- The sign-in screen has a living digital octopus: it follows your finger, reaches for it with a tentacle and sends out a swarm of digits when you tap. It stops when the app is in the background and stays still when the phone's "reduce motion" setting is on.

## [1.0.0] - 2026-10-23

### Added

- Sign in with a work account; the app keeps working all day without a connection and sends visits, answers and photos in the background when the network is back.
- My day: the visit plan for today, outlets with distance and a day map with the route.
- Visits: check-in near the outlet, all question types of the project's visit, SKU blocks with the last price as a hint, photos from the camera or the gallery, cancellation with a reason and corrections within the edit window.
- Supervisor tasks: field staff see the tasks of the outlet in the visit; supervisors set, change and cancel tasks for their team offline.
- Upload screen with what is waiting to be sent, a reminder at the end of the day and a warning when the phone is low on storage.
- "Update available" strip on My day when a newer version is out, and the "Update the app" screen when this version is no longer supported.
- Russian interface: the app follows the phone's language, or the one chosen under "Language" in Settings. Every screen is translated: sign-in, My day, the visit, the team, uploads, updates and the reminder.
- Settings behind the gear on the main screen: who is signed in and the project, language, app version and sign-out; "Technical information" for support (device, versions, ids, sync state) with "Share" and "Copy".

### Changed

- The app needs Android 10 or newer; it no longer installs on Android 7, 8 and 9.
