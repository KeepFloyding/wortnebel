import test from 'node:test';
import assert from 'node:assert/strict';
import {
 defaultBackupReminderMetadata,
 ensureBackupReminderMetadata,
 markMeaningfulChange,
 markGradedActivity,
 markBackupExported,
 dismissBackupReminder,
 resetBackupReminderForRestore,
 backupReminderStatus
} from '../backup-reminders.js';
import {newData,addEntry} from '../model.js';

const AT=new Date(2026,11,5,12).getTime();
const DAY=86400000;

test('new installations do not get an immediate backup reminder',()=>{
 const data=newData();
 const status=backupReminderStatus(data,AT);
 assert.equal(status.eligible,false);
 assert.equal(status.daysSinceExport,0);
});

test('vocabulary changes become eligible after seven days',()=>{
 const data=newData();
 markMeaningfulChange(data.settings,AT-DAY*8);
 const status=backupReminderStatus(data,AT);
 assert.equal(status.vocabularyChanged,true);
 assert.equal(status.eligible,true);
});

test('graded reviews are meaningful but non-scoring practice is not tracked',()=>{
 const data=newData();
 markGradedActivity(data.settings,AT-DAY*8);
 data.reviewLog.push({at:AT-DAY*2,cardId:'card-1',entryId:'entry-1',grade:'good'});
 const status=backupReminderStatus(data,AT);
 assert.equal(status.reviewCountSinceExport,1);
 assert.equal(status.eligible,true);
});

test('dismissal suppresses reminders for seven calendar days',()=>{
 const data=newData();
 markMeaningfulChange(data.settings,AT-DAY*10);
 dismissBackupReminder(data.settings,AT);
 assert.equal(backupReminderStatus(data,AT).eligible,false);
 assert.equal(backupReminderStatus(data,AT+DAY*6).eligible,false);
 assert.equal(backupReminderStatus(data,AT+DAY*7).eligible,true);
});

test('successful export metadata is retained and no meaningful changes means no reminder',()=>{
 const data=newData();
 markMeaningfulChange(data.settings,AT-DAY*10);
 markBackupExported(data.settings,0,AT,ensureBackupReminderMetadata(data.settings).revision);
 const status=backupReminderStatus(data,AT+DAY*8);
 assert.equal(status.daysSinceExport,8);
 assert.equal(status.eligible,false);
});

test('restoring a backup clears device export claims and reminder dismissal',()=>{
 const data=newData();
 markBackupExported(data.settings,42,AT-DAY*10,3);
 dismissBackupReminder(data.settings,AT-DAY*2);
 resetBackupReminderForRestore(data.settings,AT);
 const status=backupReminderStatus(data,AT);
 assert.equal(status.meta.lastExportAt,null);
 assert.equal(status.meta.lastDismissedAt,null);
 assert.equal(status.eligible,false);
});

test('missing reminder metadata is initialized safely',()=>{
 const data=newData();
 delete data.settings.backupReminder;
 const meta=ensureBackupReminderMetadata(data.settings);
 assert.equal(meta.enabled,true);
 assert.equal(meta.revision,0);
});
