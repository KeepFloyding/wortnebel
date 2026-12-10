import test from 'node:test';
import assert from 'node:assert/strict';
import {createFullBackup,localBackupFilename,formatBackupDate,validateFullBackup,previewFullBackup} from '../backup.js';
import {newData,addEntry,addCollection,readData} from '../model.js';
import {emptySchedule} from '../scheduler.js';
import {APP_VERSION} from '../version.js';

test('full backups default to the current app version',()=>{
 assert.equal(createFullBackup(newData()).appVersion,APP_VERSION);
});

test('full backup contains metadata and can be validated without changing card ids',()=>{
 const data=newData();
 const collection=addCollection(data,'Arbeit');
 const entry=addEntry(data,{lemma:'die Entscheidung',lang:'de',pos:'noun',article:'die',meaning:'Wahl',plural:'Entscheidungen',pluralForms:['Entscheidungen'],pluralVerified:true,pluralStatus:'verified',collectionIds:[collection.id]});
 data.reviewLog.push({cardId:data.cards[0].id,entryId:entry.id,at:123456,grade:'good'});
 const now=new Date(2026,11,5,7,30);
 const backup=createFullBackup(data,'5.1.0',now);
 assert.equal(backup.application,'wortnebel');
 assert.equal(backup.format,'wortnebel-full-backup');
 assert.equal(backup.schemaVersion,1);
 assert.equal(backup.appVersion,'5.1.0');
 assert.equal(backup.exportTimestamp,now.toISOString());
 assert.equal(localBackupFilename(now),'wortnebel-backup-2026-12-05-0730.json');
 const cardIds=data.cards.map(card=>card.id).sort();
 const restored=readData(structuredClone(validateFullBackup(JSON.parse(JSON.stringify(backup)))));
 assert.deepEqual(restored.cards.map(card=>card.id).sort(),cardIds);
 assert.equal(restored.entries[0].id,entry.id);
 assert.equal(restored.reviewLog.length,1);
});

test('backup preview reports modern data counts and unknown old dates',()=>{
 const data=newData();
 addCollection(data,'Grundwortschatz');
 addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move'});
 const backup=createFullBackup(data,'5.1.0',new Date(2026,11,5,7,30));
 const preview=previewFullBackup(backup);
 assert.equal(preview.entries,1);
 assert.equal(preview.collections,1);
 assert.equal(preview.cards,1);
 assert.equal(preview.reviewLog,0);
 assert.notEqual(formatBackupDate(preview.createdAt),'Erstellungsdatum unbekannt');
 assert.equal(formatBackupDate(undefined),'Erstellungsdatum unbekannt');
});

test('vocabulary-only imports are rejected as full backups',()=>{
 const vocabulary={format:'wortnebel-vocabulary',version:1,collection:'A1',entries:[{lemma:'Haus',pos:'noun'}]};
 assert.throws(()=>validateFullBackup(vocabulary),/Wortliste/);
});

test('malformed full backups are rejected without replacement',()=>{
 assert.throws(()=>validateFullBackup({version:6,entries:[],cards:null,collections:[]}),/unvollständig/);
 assert.throws(()=>validateFullBackup({version:6,entries:[{id:'missing-card',lemma:'Test'}],cards:[{id:'card',entryId:'missing-card',schedule:null}],collections:[]}),/Übungskarten/);
 assert.throws(()=>validateFullBackup({format:'wortnebel-full-backup',application:'wortnebel',schemaVersion:1,version:6,entries:'bad',cards:[],collections:[]}),/unvollständig/);
});
