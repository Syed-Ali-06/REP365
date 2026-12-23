# REP365

REP365 is a mobile-first fitness challenge prototype for friends, built around a shared 365-day progressive rep challenge.

## Current prototype

This repository contains the initial React + Vite interface, styling, setup notes, environment-variable example, and a Supabase schema draft.

## Important status

This is an early web prototype, not yet a production-ready iOS/Android app. Camera-based rep verification, exercise-specific pose models, friend sync, authentication, notifications, GPS tracking, and native mobile builds still require implementation and real-device testing. The current UI should not be treated as proof that AI form verification is complete.

## Run locally

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Configuration

Copy `.env.example` to `.env` and add your own Supabase project URL and anon key. Never commit real credentials or service-role keys.

## Stack direction

- React + Vite for the initial prototype
- Supabase for planned authentication and shared challenge data
- React Native + Expo and on-device pose tracking are the intended route for native mobile apps

See the source and SQL draft for the current implementation boundary.
