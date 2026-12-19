import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {APP_VERSION} from '../version.js';

test('release version is consistent across app, service worker and release notes',()=>{
 const sw=fs.readFileSync(new URL('../service-worker.js',import.meta.url),'utf8');
 const index=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const changelog=fs.readFileSync(new URL('../CHANGELOG.md',import.meta.url),'utf8');
 const releaseNotes=JSON.parse(fs.readFileSync(new URL('../release-notes.json',import.meta.url),'utf8'));
 assert.equal(APP_VERSION,'6.0.0');
 assert.match(sw,new RegExp(`v${APP_VERSION.replaceAll('.','-')}`));
 assert.match(index,/Version 6\.0\.0/);
 assert.match(changelog,/## \[6\.0\.0\]/);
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

test('Stage 2 lookup is explicit, form-only and stale-response safe',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const lookup=app.slice(app.indexOf('async function lookupForm'),app.indexOf('function collectionDialog'));
 assert.match(app,/data-action="lookup">✦ Ergänzen/);
 assert.doesNotMatch(app,/setTimeout\(lookupForm/);
 assert.match(lookup,/lookupResponseIsCurrent/);
 assert.match(lookup,/const examples=Array\.from\(\{length:3\}/);
 assert.doesNotMatch(lookup,/persist\(|updateEntry\(|saveEntry\(/);
 assert.match(app,/lookupCounter\+\+;\s*const gender=articleFrom/);
});

test('Stage 3B exposes separate meaning direction controls',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/meaning-front':'Deutsch → Englisch'/);
 assert.match(app,/meaning-reverse':'Englisch → Deutsch'/);
 assert.match(app,/value="\${type}" \${cfg\.types\?\.includes\(type\)/);
});

test('Stage 3C renders separate two-way meaning exercises',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/kind==='meaning-front'\?'Deutsch → Englisch':kind==='meaning-reverse'\?'Englisch → Deutsch'/);
 assert.match(app,/if\(c\.kind==='meaning-reverse'\)/);
 assert.match(app,/prompt=e\.lemma;answer=e\.translation/);
 assert.match(app,/Bedeutung: \$\{H\(e\.meaning\)\}/);
 assert.match(app,/details=`\${e\.meaning\?`<div class="review-explain">Bedeutung: \$\{H\(e\.meaning\)\}<\/div>`:''}/);
 assert.match(app,/prompt=e\.translation;answer=e\.article\?`\${e\.article\} \${e\.lemma\}`:e\.lemma/);
 assert.match(app,/c\.kind==='meaning-reverse'\?'Welches deutsche Wort\?':'Was bedeutet das\?'/);
});

test('Stage 4 sentence writing is optional, temporary and answer-side only',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const study=app.slice(app.indexOf('function studyView'),app.indexOf('function finishedView'));
 assert.match(study,/const sentenceWriting=meaningCard&&storedExamples\.length>0&&session\.mode==='practice'/);
 assert.match(study,/data-action="write-sentence">Satz schreiben/);
 assert.match(study,/session\.revealed&&writtenSentence/);
 assert.match(study,/storedExamples\.map\(example=>/);
 assert.match(app,/session\.revealed=false;session\.writtenSentence='';session\.sentenceWritingVisible=false/);
 assert.match(app,/if\(event\.target\.id==='written-sentence'&&session\)\{session\.writtenSentence=event\.target\.value;\}/);
 assert.doesNotMatch(app,/written-sentence.*persist\(|persist\(\).*written-sentence/);
});

test('Stage 5 uses the <10-minute label',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/\['again','<10 Min\.'\]/);
 assert.doesNotMatch(app,/\['again','10 Min\.'\]/);
});

test('Stage 6 keeps collection actions and adds compact mobile layout hooks',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const css=fs.readFileSync(new URL('../styles.css',import.meta.url),'utf8');
 assert.match(app,/class="list-row collection-list-row"/);
 assert.match(app,/data-action="add-word-collection"/);
 assert.match(app,/data-action="review-collection"/);
 assert.match(app,/data-action="edit-collection"/);
 assert.match(app,/class="collection-secondary"/);
 assert.match(css,/\.collection-list-row\{display:block/);
 assert.match(css,/@media\(max-width:700px\)\{[\s\S]*\.collection-essential-actions\{width:100%;display:grid/);
 assert.match(css,/\.collection-essential-actions \.btn\{width:100%;min-height:42px/);
});

test('study keyboard shortcuts ignore editable text fields',()=>{
 const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
 assert.match(app,/event\.target instanceof HTMLElement&&\(event\.target\.matches\('input, textarea, select'\)\|\|event\.target\.isContentEditable\)\)return/);
});
