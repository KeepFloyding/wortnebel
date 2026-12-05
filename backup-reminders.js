export const DAY_MS=86400000;

export function defaultBackupReminderMetadata(at=Date.now()){
 return {enabled:true,lastExportAt:null,exportReviewCount:0,exportRevision:0,revision:0,firstMeaningfulAt:null,lastDismissedAt:null};
}

export function ensureBackupReminderMetadata(settings,at=Date.now()){
 if(!settings||typeof settings!=='object')settings={};
 const defaults=defaultBackupReminderMetadata(at);
 settings.backupReminder={...defaults,...(settings.backupReminder||{})};
 if(!Number.isFinite(Number(settings.backupReminder.revision)))settings.backupReminder.revision=0;
 if(!Number.isFinite(Number(settings.backupReminder.exportReviewCount)))settings.backupReminder.exportReviewCount=0;
 for(const key of ['lastExportAt','firstMeaningfulAt','lastDismissedAt'])if(settings.backupReminder[key]!=null&&!Number.isFinite(Number(settings.backupReminder[key])))settings.backupReminder[key]=null;
 if(typeof settings.backupReminder.enabled!=='boolean')settings.backupReminder.enabled=true;
 return settings.backupReminder;
}

export function markMeaningfulChange(settings,at=Date.now()){
 const meta=ensureBackupReminderMetadata(settings,at);
 meta.revision=(Number(meta.revision)||0)+1;
 if(!meta.firstMeaningfulAt)meta.firstMeaningfulAt=at;
 return meta;
}

export function markGradedActivity(settings,at=Date.now()){
 const meta=ensureBackupReminderMetadata(settings,at);
 if(!meta.firstMeaningfulAt)meta.firstMeaningfulAt=at;
 return meta;
}

export function countGradedReviewsSince(data,at=Date.now()){
 const meta=ensureBackupReminderMetadata(data.settings,at);
 const start=meta.lastExportAt?Number(meta.lastExportAt):meta.firstMeaningfulAt?Number(meta.firstMeaningfulAt):null;
 if(!start)return 0;
 return (Array.isArray(data.reviewLog)?data.reviewLog:[])
  .filter(log=>Number.isFinite(Number(log?.at))&&Number(log.at)>=start&&typeof log.cardId==='string').length;
}

export function markBackupExported(settings,reviewCount,at=Date.now(),revision){
 const meta=ensureBackupReminderMetadata(settings,at);
 meta.lastExportAt=at;
 meta.exportReviewCount=Number.isFinite(Number(reviewCount))?Number(reviewCount):0;
 meta.exportRevision=Number.isFinite(Number(revision))?Number(revision):Number(meta.revision)||0;
 if(Number.isFinite(Number(revision)))meta.revision=Number(revision);
 return meta;
}

export function dismissBackupReminder(settings,at=Date.now()){
 const meta=ensureBackupReminderMetadata(settings,at);
 meta.lastDismissedAt=at;
 return meta;
}

export function resetBackupReminderForRestore(settings,at=Date.now()){
 const meta=ensureBackupReminderMetadata(settings,at);
 meta.lastExportAt=null;
 meta.exportReviewCount=0;
 meta.exportRevision=0;
 meta.revision=0;
 meta.firstMeaningfulAt=null;
 meta.lastDismissedAt=null;
 return meta;
}

export function calendarDaysBetween(from,to){
 if(!Number.isFinite(Number(from))||!Number.isFinite(Number(to)))return 0;
 const a=new Date(Number(from)),b=new Date(Number(to));
 a.setHours(0,0,0,0);b.setHours(0,0,0,0);
 return Math.floor((b-a)/DAY_MS);
}

export function backupReminderStatus(data,at=Date.now()){
 const meta=ensureBackupReminderMetadata(data.settings,at);
 const learned=countGradedReviewsSince(data,at);
 const sinceExport=learned;
 const daysSinceExport=meta.lastExportAt?calendarDaysBetween(meta.lastExportAt,at):meta.firstMeaningfulAt?calendarDaysBetween(meta.firstMeaningfulAt,at):0;
 const baseline=meta.lastExportAt||meta.firstMeaningfulAt;
 const vocabularyChanged=baseline?meta.revision>(meta.lastExportAt?Number(meta.exportRevision)||0:0):false;
 const meaningful=learned>0||vocabularyChanged;
 let eligible=Boolean(meta.enabled&&baseline&&daysSinceExport>=7&&meaningful);
 if(meta.lastDismissedAt&&calendarDaysBetween(meta.lastDismissedAt,at)<7)eligible=false;
 return {meta,learned,reviewCountSinceExport:Math.max(0,Math.floor(sinceExport)),daysSinceExport,vocabularyChanged,eligible};
}

function MetaExportCount(meta){return Number(meta.exportReviewCount)||0;}

export function formatRelativeDays(days){
 const value=Math.max(0,Number(days)||0);
 return value===1?'Vor 1 Tag':`Vor ${value} Tagen`;
}
