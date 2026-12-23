# REP365

REP365 is a mobile-first fitness challenge interface prototype for a shared 365-day progressive challenge.

## What's in this repository

- React 18 + Vite web prototype
- Dark, charcoal interface with neon-green accents
- Day-based challenge dashboard and progress display
- Exercise selection and manual activity logging
- Practice / official mode selector in the prototype UI (camera verification is not connected)
- Activity summary, streak display, friend and navigation UI placeholders
- Supabase schema draft and safe environment-variable template

## Run locally

1. Install Node.js 20 or later.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and add your Supabase project URL and anon key when backend integration is ready.
4. Run `npm run dev`.
5. Open the local URL in a browser.

## Build

```bash
npm run build
```

## Current implementation boundary

This repository is an early web prototype, not a production-ready native iOS/Android app. The current activity form records local demo state only. Authentication, cloud persistence, friend invitations, shared challenge membership, live leaderboards, notifications, GPS activity tracking, and native mobile packaging still need implementation.

Camera-based rep counting and form feedback are not connected in the current dashboard. The MediaPipe dependency is included for planned experimentation, but it does not mean AI verification is implemented. Any future pose-based scoring needs exercise-specific thresholds and real-device validation; it cannot guarantee injury-free or perfect form.

## Supabase

`supabase-schema.sql` is an initial schema draft. Review and test its row-level security policies before using it with real accounts or personal data. Never expose a Supabase service-role key in a client app.

## Product and safety decisions before launch

- Define missed-day behaviour, rest days and scaled plans.
- The classic challenge reaches 365 push-ups on day 365, which is a demanding volume target. Support rest, scaling and stopping for pain; do not encourage users to train through pain.
- Define a shared start date and timezone.
- Add server-side validation and anti-cheat protections before treating any score as official.
- Add privacy policy, terms, consent, account deletion and data-retention controls.
- Test camera permissions, pose estimation and performance across supported devices before claiming rep verification.
