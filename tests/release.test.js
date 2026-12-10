import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {APP_VERSION} from '../version.js';

test('release version is consistent across app, service worker and release notes',()=>{
 const sw=fs.readFileSync(new URL('../service-worker.js',import.meta.url),'utf8');
 const index=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const changelog=fs.readFileSync(new URL('../CHANGELOG.md',import.meta.url),'utf8');
 const releaseNotes=JSON.parse(fs.readFileSync(new URL('../release-notes.json',import.meta.url),'utf8'));
 assert.equal(APP_VERSION,'5.1.1');
 assert.match(sw,new RegExp(`v${APP_VERSION.replaceAll('.','-')}`));
 assert.match(index,new RegExp(`Version ${APP_VERSION.replaceAll('.','\\.')}`));
 assert.match(changelog,new RegExp(`## \\[${APP_VERSION.replaceAll('.','\\.')}]`));
 assert.ok(releaseNotes.releases.some(release=>release.version===APP_VERSION&&release.notable));
});
