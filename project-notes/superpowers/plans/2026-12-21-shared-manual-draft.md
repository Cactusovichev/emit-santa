# Shared Manual Draft Implementation Plan
> **For agentic workers:** Execute inline with test-first verification.
**Goal:** Save private, cross-device draft picks before publication.
**Architecture:** Add versioned draft fields to the existing game row; serialize writes under the same row lock as resets and draws. Reuse the private manual organizer view and existing draw algorithm.
**Tech stack:** Supabase/PostgreSQL, vanilla JavaScript, PGlite and Playwright.
**Spec:** ../specs/2026-12-21-shared-manual-draft.md

- [ ] Extend SQL and browser tests with open-phase saving, independent sessions, isolation, races, publishing and reset.
- [ ] Add guarded server read/write/publish and clear obsolete drafts on round reset or completion.
- [ ] Wire existing manual screen to server-backed updates, preserved legacy draft import, and visible save/retry.
- [ ] Run suite, apply additive migration, release front end and verify live assets.
