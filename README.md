# Wortnebel

A free, privacy-focused German vocabulary learning app built around spaced repetition.

## About Wortnebel

Wortnebel helps learners build and review German vocabulary locally. It combines meanings, articles, plurals and verb-preposition exercises with FSRS-based scheduling.

## Features

- Independent Deutsch → Englisch and Englisch → Deutsch meaning exercises
- Up to three editable German example sentences per vocabulary entry
- Explicit dictionary lookup with optional sentence writing in Üben
- Article, plural and verb-preposition exercises
- Collections and configurable learning plans
- FSRS scheduling and daily review goals
- Unlimited practice that does not change FSRS progress
- Vocabulary JSON imports and full local JSON backups
- Progressive Web App support for browsers and phones
- Persistent `<10 Min.` learning episodes with auditable review events
- Compact Sammlungen layout on narrow mobile screens

## Try it

Visit [wortnebel.app](https://wortnebel.app).

## Privacy and data storage

Wortnebel stores vocabulary and learning progress in browser localStorage. It has no accounts or hosted user database, and it does not upload learning data. Public static files are used only for application updates.

## Backups
Use **Einstellungen > Datensicherung** to export or restore a complete JSON backup. Restores preview the file and require confirmation before replacing the current learning state. Wortnebel can optionally remind you after meaningful local activity and seven days, but never creates or uploads backups automatically.

## Installation

Open Wortnebel in a modern browser. On iPhone, Safari users can choose **Teilen > Zum Home-Bildschirm**. Android users can use the browser menu's installation or app shortcut option.

## Development

The app is a dependency-free static site. A recent Node.js LTS release is enough to run tests:

```powershell
npm test
```

Open `index.html` through a local static server when testing service-worker and PWA behavior.

### Version 6.0.0 manual verification

Desktop:

1. Add or edit a word with a German meaning, English translation, and three example sentences.
2. Verify the word produces separate Deutsch → Englisch and Englisch → Deutsch cards.
3. In Lernen, verify the front question is German and the answer is the English translation; verify the reverse question is English and the answer is German.
4. Edit the translation and confirm both existing card schedules remain unchanged.
5. In the word dialog, type a word and verify no lookup starts automatically; press **Ergänzen** and verify the form changes only after the button is pressed.
6. In Üben, open **Satz schreiben**, type a sentence, reveal the answer, and verify the attempt remains visible but is cleared on the next card.
7. Grade a card with **<10 Min.** repeatedly, then use another grade; verify repeated failures do not repeatedly increase lapse count.
8. Export and restore a full backup, including an existing V5.x backup.

iPhone / narrow viewport:

1. Open Sammlungen at 320–375 px width and verify names, word counts, **Lernen**, and **+ Wort hinzufügen** remain visible without horizontal overflow.
2. Expand **Weitere Optionen** and verify **Sammlung bearbeiten** remains available.
3. Test the collection actions, word dialog, and learning session in iPhone Safari or an installed PWA.
4. Update the installed PWA and verify existing local vocabulary and schedules remain intact.

## Deployment

The repository is published by GitHub Pages. Development is performed on `testing`; production uses `main`. Cloudflare serves the custom `wortnebel.app` domain.

## Updates

The existing `/service-worker.js` registration remains in place for compatibility. The app checks for updates on launch, foreground return, reconnection and periodically. Routine updates download and wait for a safe point, then install automatically without an approval button. Active exercises and unsaved editing state are not interrupted.

For a future release:

1. Update `APP_VERSION` in `version.js`.
2. Add the release notes and summary to `release-notes.json`.
3. Update `CHANGELOG.md` and move relevant Unreleased entries.
4. Update the service-worker cache name and precache list.
5. Run `npm test`, deploy to the testing repository, and test an existing PWA installation.
6. Deploy to `main` and production only after staging verification.

## Feedback and issues

Report bugs or suggest features through the repository's GitHub Issues page.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for release history.
