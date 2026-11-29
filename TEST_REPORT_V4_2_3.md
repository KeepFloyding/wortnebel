# Wortnebel V4.2.3 test report

## Browser checks

The app was served locally and exercised in Chromium at desktop and 375 px mobile viewport sizes.

- 8 model assertions passed: queue generation has no introduction side effects; completed cards alone consume shared collection limits; extra batches bypass daily recommendations but stop at five; extra reviews exclude future schedules; review summaries use the earliest valid card; German date labels; and old orphaned introduction markers are cleared.
- `readData()` migration check passed: orphaned zero-review markers were removed while a reviewed card's schedule and review log remained unchanged.
- UI checks passed: abandoning a generated session left its daily allowance available; reaching the target showed **Weiterlernen** and only eligible choices; the extra batch was five cards and a completed extra card increased the daily total above target.
- Vocabulary-library checks passed: all 200 starter words appeared, status/sort controls were available, search and collection filters composed, exercise dates expanded, and mobile layout had no horizontal overflow.
- No browser page or console errors were observed during the final UI smoke test.

## Automated suite

Focused Node.js tests are in `tests/model.test.js` and run with `npm test`. They were not executed in this environment because Node.js/npm are not installed. The browser checks above directly exercised the changed modules and UI.

## Not covered

The mobile check used a narrow Chromium viewport, not a physical iPhone or Safari installation.
