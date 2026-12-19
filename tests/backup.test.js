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
 addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'go'});
 const backup=createFullBackup(data,'5.1.0',new Date(2026,11,5,7,30));
 const preview=previewFullBackup(backup);
 assert.equal(preview.entries,1);
 assert.equal(preview.collections,1);
 assert.equal(preview.cards,2);
 assert.equal(preview.reviewLog,0);
 assert.notEqual(formatBackupDate(preview.createdAt),'Erstellungsdatum unbekannt');
 assert.equal(formatBackupDate(undefined),'Erstellungsdatum unbekannt');
});

test('V5 full backup legacy examples migrate without changing entry or card ids',()=>{
 const data=newData();
 const collection=addCollection(data,'Arbeit');
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'go',example:'Ich gehe.',collectionIds:[collection.id]});
 const card=data.cards.find(item=>item.entryId===entry.id&&item.kind==='meaning-front');
 const backup=createFullBackup(data,'5.2.1',new Date(2026,11,5,7,30));
 backup.version=5;
 delete backup.entries.find(item=>item.id===entry.id).examples;
 backup.entries.find(item=>item.id===entry.id).example='Ich gehe.';
 const restored=readData(structuredClone(validateFullBackup(backup)));
 assert.deepEqual(restored.entries.find(item=>item.id===entry.id).examples,['Ich gehe.','','']);
 assert.equal(restored.cards.find(item=>item.id===card.id).id,card.id);
});

test('V5 full backup preserves existing reverse card identity and schedule',()=>{
 const data=newData();
 const at=new Date(2026,10,29,12).getTime();
 const collection=addCollection(data,'Arbeit');
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'go',collectionIds:[collection.id]});
 const front=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-front');
 const reverse=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-reverse');
 reverse.archived=true;
 reverse.schedule={...emptySchedule(at),reps:3,lapses:1,stability:4,difficulty:6,lastReview:at-86400000,dueAt:at,state:'review',lastGrade:'good'};
 const backup=createFullBackup(data,'5.2.1',new Date(2026,11,5,7,30));
 backup.version=5;
 const restored=readData(structuredClone(validateFullBackup(backup)));
 const restoredFront=restored.cards.find(card=>card.id===front.id);
 const restoredReverse=restored.cards.find(card=>card.id===reverse.id);
 assert.equal(restoredFront.id,front.id);
 assert.equal(restoredReverse.id,reverse.id);
 assert.equal(restoredReverse.archived,false);
 assert.deepEqual(restoredReverse.schedule,reverse.schedule);
 assert.equal(restored.cards.filter(card=>card.entryId===entry.id&&card.kind==='meaning-reverse').length,1);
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
