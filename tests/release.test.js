import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {APP_VERSION} from '../version.js';

test('release version is consistent across app, service worker and release notes',()=>{
 const sw=fs.readFileSync(new URL('../service-worker.js',import.meta.url),'utf8');
 const index=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const changelog=fs.readFileSync(new URL('../CHANGELOG.md',import.meta.url),'utf8');
 const releaseNotes=JSON.parse(fs.readFileSync(new URL('../release-notes.json',import.meta.url),'utf8'));
 assert.equal(APP_VERSION,'5.2.1');
 assert.match(sw,new RegExp(`v${APP_VERSION.replaceAll('.','-')}`));
 assert.match(index,/Version 5\.2\.1/);
 assert.match(changelog,/## \[5\.2\.1\]/);
 assert.ok(releaseNotes.releases.some(release=>release.version===APP_VERSION&&release.notable));
});

test('V5.2 settings layout and original practice navigation remain fixed',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.doesNotMatch(app,/practice-checkmark/);
 assert.doesNotMatch(app,/class="practice-checkmark"/);
 assert.match(app,/Nächste Karte →/);
 assert.match(app,/class="settings-collapsible"/);
 assert.match(app,/<section class="card"><div class="row between"><div><strong>Version/);
 assert.match(app,/<section class="card"><label class="checkline" id="set-consent"|<section class="card"><label class="checkline"><input type="checkbox" id="set-consent"/);
 assert.match(app,/<h3>Datensicherung<\/h3>/);
});

test('practice setup exposes mutually exclusive checkbox filters and no category dropdown',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/id="practice-hard".*> Nur schwierige Karten/);
 assert.match(app,/id="practice-ten-minute".*> Nur heute mit „10 Min\.“ bewertete Karten/);
 assert.ok(app.includes("if(event.target.id==='practice-hard'&&event.target.checked)$('#practice-ten-minute').checked=false"));
 assert.ok(app.includes("if(event.target.id==='practice-ten-minute'&&event.target.checked)$('#practice-hard').checked=false"));
 assert.doesNotMatch(app,/practice-category/);
 assert.doesNotMatch(app,/In den nächsten 10 Minuten/);
});
