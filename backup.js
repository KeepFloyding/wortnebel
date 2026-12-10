export const FULL_BACKUP_APPLICATION='wortnebel';
export const FULL_BACKUP_FORMAT='wortnebel-full-backup';
export const FULL_BACKUP_SCHEMA_VERSION=1;

export function createFullBackup(data, appVersion='5.1.1', now=new Date()){
 if(!data||typeof data!== 'object')throw new Error('Keine Sicherungsdaten vorhanden.');
 const payload=structuredClone(data);
 if(payload.settings?.backupReminder)delete payload.settings.backupReminder;
 return {
  application:FULL_BACKUP_APPLICATION,
  format:FULL_BACKUP_FORMAT,
  schemaVersion:FULL_BACKUP_SCHEMA_VERSION,
  appVersion,
  exportTimestamp:now.toISOString(),
  ...payload
 };
}

export function localBackupFilename(now=new Date()){
 const y=now.getFullYear();
 const m=String(now.getMonth()+1).padStart(2,'0');
 const d=String(now.getDate()).padStart(2,'0');
 const h=String(now.getHours()).padStart(2,'0');
 const min=String(now.getMinutes()).padStart(2,'0');
 return `wortnebel-backup-${y}-${m}-${d}-${h}${min}.json`;
}

export function formatBackupDate(timestamp){
 if(typeof timestamp!=='string'||!timestamp.trim())return 'Erstellungsdatum unbekannt';
 const date=new Date(timestamp);
 if(Number.isNaN(date.getTime()))return 'Erstellungsdatum unbekannt';
 return new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short'}).format(date);
}

export function unwrapFullBackup(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Die Datei enthält kein gültiges Wortnebel-Backup.');
 if(raw.format==='wortnebel-vocabulary'||(raw.format&&!raw.format.startsWith('wortnebel-full'))){
  throw new Error('Dies ist eine Wortliste, keine vollständige Sicherung.');
 }
 if(raw.format===FULL_BACKUP_FORMAT){
  if(raw.application!==FULL_BACKUP_APPLICATION||raw.schemaVersion!==FULL_BACKUP_SCHEMA_VERSION){
   throw new Error('Diese Vollsicherung verwendet ein nicht unterstütztes Format.');
  }
  if(!('exportTimestamp' in raw))raw.exportTimestamp=undefined;
  return raw;
 }
 if(raw.application===FULL_BACKUP_APPLICATION&&raw.format&&!raw.format.includes('full')){
  throw new Error('Dies ist keine vollständige Wortnebel-Sicherung.');
 }
 return raw;
}

export function validateFullBackup(raw){
 const backup=unwrapFullBackup(raw);
 const modern=[4,5,6].includes(backup.version);
 if(modern){
  if(!Array.isArray(backup.entries)||!Array.isArray(backup.cards)||!Array.isArray(backup.collections)){
   throw new Error('Das Sicherungsformat ist unvollständig.');
  }
  if(backup.entries.length>100000||backup.cards.length>400000)throw new Error('Die Sicherung ist zu groß.');
  for(const entry of backup.entries){
   if(!entry||typeof entry.id!=='string'||typeof entry.lemma!=='string')throw new Error('Die Sicherung enthält ungültige Wörter.');
  }
  for(const card of backup.cards){
   if(!card||typeof card.id!=='string'||typeof card.entryId!=='string'||!card.schedule||typeof card.schedule!=='object'){
    throw new Error('Die Sicherung enthält ungültige Übungskarten oder Lernstände.');
   }
  }
  for(const collection of backup.collections){
   if(!collection||typeof collection.id!=='string'||typeof collection.name!=='string')throw new Error('Die Sicherung enthält ungültige Sammlungen.');
  }
  if(backup.reviewLog!==undefined&&(!Array.isArray(backup.reviewLog)||backup.reviewLog.some(x=>!x||typeof x!=='object')))throw new Error('Das Wiederholungsprotokoll ist ungültig.');
  return backup;
 }
 if(Array.isArray(backup.decks)){
  if(backup.entries||backup.cards||backup.collections)throw new Error('Das Sicherungsformat ist nicht kompatibel.');
  return backup;
 }
 throw new Error('Dies ist keine kompatible vollständige Wortnebel-Sicherung.');
}

export function previewFullBackup(raw){
 const backup=validateFullBackup(raw);
 if(Array.isArray(backup.decks)){
  return {
   createdAt:backup.exportTimestamp||backup.createdAt||null,
   entries:null,
   collections:null,
   cards:null,
   reviewLog:Array.isArray(backup.reviewLog)?backup.reviewLog.length:0,
   legacy:true
  };
 }
 return {
  createdAt:backup.exportTimestamp||null,
  entries:backup.entries.length,
  collections:backup.collections.length,
  cards:backup.cards.length,
  reviewLog:Array.isArray(backup.reviewLog)?backup.reviewLog.length:0,
  legacy:false
 };
}
