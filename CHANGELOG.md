# Changelog

All notable changes to Wortnebel will be documented in this file.

This project uses semantic versioning for release identifiers.

## [Unreleased]

### Added

### Changed

### Fixed

## [6.0.0]

### Added

- Independent Deutsch → Englisch and Englisch → Deutsch meaning cards.
- Separate collection controls for both meaning directions.
- Up to three editable German example sentences per vocabulary entry.
- Explicit dictionary lookup with up to three genuine German examples.
- Optional temporary sentence writing in free Üben.
- Persistent `<10 Min.` episode state with auditable review events.
- Compact Sammlungen layout on narrow mobile screens.

### Changed

- Existing meaning card IDs and schedules remain Deutsch → Englisch.
- German meanings remain available as reference data; English translations are the graded answer for Deutsch → Englisch.
- The short-repetition rating label is `<10 Min.`.
- Existing V5.x backups and vocabulary imports remain compatible.

### Fixed

- Repeated `<10 Min.` failures no longer repeatedly penalize stability or lapse counts.
- A stale dictionary response cannot overwrite a changed word.
- Collection controls preserve shared cards and schedules across collections.

## [5.2.1] - 2026-12-10

### Changed

- Unlimited additional review sessions; the five-card batch limit was removed.
- Additional reviews automatically continue as cards become due.

### Fixed

- Daily learning goals no longer restrict additional due reviews.

## [5.2.0] - 2026-12-10

### Added

- Daily count of newly learned vocabulary words.
- Direct vocabulary addition from Sammlungen.
- Dedicated practice category for cards due within 10 minutes.

### Changed

- Unlimited Üben sessions.
- Improved practice category selection.
- Collapsible collection sections in Einstellungen.
- Automatic settings saving.
- Automatic installation of routine PWA updates without requiring user approval.
- Informational version-update notifications.

### Fixed

- Same-day short-interval reviews becoming inaccessible, where applicable.
- Practice queue limitations.
- Settings persistence and Save button usability.

## [5.1.1] - 2026-12-10

### Fixed

- Due short-interval FSRS reviews are no longer hidden after a card was reviewed earlier the same day.

## [5.1.0] - 2026-12-05

### Added

- Optional reminders to export learning-data backups.
- Last backup-export information in Einstellungen.
- Learning-activity tracking since the previous export.

### Changed

- Improved explanations of local data storage and manual backups.

## [5.0.0] - 2026-12-05

### Added

- Automatic PWA update checks and in-app activation notification.
- In-app release notes with one-time announcements.
- Configurable learning plans and a global new-exercise limit.
- Manual full JSON backup and restore previews.

### Changed

- Improved service-worker cache versioning and lifecycle handling.
- Updated project documentation.

### Fixed

- Issues causing installed applications to remain on outdated cached versions, where browser support permits.

## [4.2.4]

### Added

- Timestamped complete JSON exports and explicit restore confirmation.

### Changed

- Improved manual backup and restore validation.

## [4.2.3]

### Added

- Words library review dates and due-status sorting.

### Changed

- New cards count toward daily recommendations only after the first graded answer.
- Daily targets remain recommendations; batch continuation supports due reviews and new exercises.

### Fixed

- Old unreviewed queue markers are cleaned when application data or a backup is loaded.
