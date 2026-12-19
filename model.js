import {emptySchedule,migrateLegacySchedule,reviewResult} from './scheduler.js';
import {ensureBackupReminderMetadata,markMeaningfulChange,markGradedActivity,defaultBackupReminderMetadata,resetBackupReminderForRestore} from './backup-reminders.js';
export const KEY='wordnest-v4'; // keep same localStorage key for seamless upgrades
export const LEGACY_KEY='wordnest-private-v1';
export const DAY=86400000;
const uid=()=>globalThis.crypto?.randomUUID?.()||`id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const clean=s=>String(s??'').trim().slice(0,4000);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number(v)||min));
function normalizeExamples(entry){
 const legacy=typeof entry.example==='string'?entry.example.slice(0,4000):'';
 if(entry.examples===undefined)return {examples:[legacy,'',''],example:legacy};
 if(!Array.isArray(entry.examples)||entry.examples.length>3||entry.examples.some(x=>typeof x!=='string'))throw Error('Beispielsätze müssen eine Liste aus höchstens drei Texten sein.');
 const examples=Array.from({length:3},(_,i)=>entry.examples[i]?.slice(0,4000)||'');
 if(legacy&&examples[0]&&legacy!==examples[0])throw Error('Der alte Beispielsatz und Satz 1 widersprechen sich.');
 if(!examples[0]&&legacy)examples[0]=legacy;
 return {examples,example:examples[0]};
}
export const EXERCISE_TYPES=['meaning','article','prep','plural'];
// Shared vocabulary for generated cards and imports. Avoid accepting arbitrary text as a preposition.
// Grammatical case compatibility for common prepositions (including two-way prepositions).
export const PREPOSITION_CASES={
 an:['Akkusativ','Dativ'],auf:['Akkusativ','Dativ'],aus:['Dativ'],bei:['Dativ'],
 für:['Akkusativ'],gegen:['Akkusativ'],in:['Akkusativ','Dativ'],mit:['Dativ'],
 nach:['Dativ'],über:['Akkusativ','Dativ'],um:['Akkusativ'],unter:['Akkusativ','Dativ'],
 von:['Dativ'],vor:['Akkusativ','Dativ'],zu:['Dativ'],zwischen:['Akkusativ','Dativ'],
 durch:['Akkusativ'],ohne:['Akkusativ'],seit:['Dativ'],entlang:['Akkusativ'],ab:['Dativ'],
 hinter:['Akkusativ','Dativ'],neben:['Akkusativ','Dativ'],gegenüber:['Dativ']
};
export const VALID_PREPOSITIONS=new Set(Object.keys(PREPOSITION_CASES));
/** Only explicitly confirmed relationships with a case may become review cards. */
export function validPrepRelation(entry,relation){
 return entry?.lang==='de' && entry.pos==='verb' && relation?.verified===true
   && typeof relation.id==='string' && relation.id.trim().length>0
   && typeof relation.preposition==='string' && VALID_PREPOSITIONS.has(relation.preposition.trim().toLowerCase())
   && (PREPOSITION_CASES[relation.preposition.trim().toLowerCase()]||[]).includes(relation.case);
}
/** Multiple meanings require a source-provided German hint to identify the intended construction. */
export function eligiblePrepRelation(entry,relation){
 if(!validPrepRelation(entry,relation))return false;
 const verified=(entry.relations||[]).filter(r=>validPrepRelation(entry,r));
 return verified.length<=1 || Boolean(String(relation.context||relation.example||'').trim());
}
/** Reused at generation, scheduling and free practice to prevent stale imported cards leaking through. */
export function cardIsValid(data,card,entry=data.entries.find(e=>e.id===card.entryId)){
 if(!entry||!card)return false;
 if(card.kind==='prep')return (entry.relations||[]).some(r=>r.id===card.relationId&&eligiblePrepRelation(entry,r));
 if(card.kind==='meaning-front'||card.kind==='meaning-reverse')return Boolean(entry.translation?.trim());
 return true;
}

export const exerciseType=kind=>kind==='meaning-front'||kind==='meaning-reverse'?'meaning':kind;
export const defaultSettings=()=>({retention:0.9,maxDaily:30,newDaily:10,newDailyByType:{meaning:5,article:5,prep:5,plural:5},maxInterval:365,resetHour:4,lookupConsent:false,learningPlan:{collections:{}},backupReminder:defaultBackupReminderMetadata()});
export const newData=()=>({version:6,entries:[],cards:[],collections:[],reviewLog:[],settings:defaultSettings(),migrationReport:[],createdAt:Date.now()});
export const getDayKey=(time=Date.now(),resetHour=4)=>{const d=new Date(time);d.setHours(d.getHours()-resetHour);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};

export const SUPPORTED_LEARNING_TYPES=['meaning-front','meaning-reverse','article','plural','prep'];
export function supportedTypesForCollection(data,collectionId){
 const entries=data.entries.filter(e=>e.collectionIds?.includes(collectionId));
 const types=[];
 if(entries.some(e=>e.translation?.trim()))types.push('meaning-front','meaning-reverse');
 if(entries.some(e=>e.lang==='de'&&e.pos==='noun'&&['der','die','das'].includes(e.article)))types.push('article');
 if(entries.some(e=>confirmedPluralForms(e).length))types.push('plural');
 if(entries.some(e=>e.lang==='de'&&e.pos==='verb'&&(e.relations||[]).some(r=>eligiblePrepRelation(e,r))))types.push('prep');
 return types;
}
export function ensureLearningPlan(data){
 if(!data.settings||typeof data.settings!=='object')data.settings=defaultSettings();
 if(!data.settings.learningPlan||typeof data.settings.learningPlan!=='object')data.settings.learningPlan={collections:{}};
 if(!data.settings.learningPlan.collections||typeof data.settings.learningPlan.collections!=='object')data.settings.learningPlan.collections={};
 const plan=data.settings.learningPlan.collections;
 const enabledIds=data.collections.map(c=>c.id);
 for(const id of Object.keys(plan))if(!enabledIds.includes(id))delete plan[id];
 const enabledCount=Math.max(1,enabledIds.length);
 for(const collection of data.collections){
  const supported=supportedTypesForCollection(data,collection.id);
  const existing=plan[collection.id];
  if(!existing){
   plan[collection.id]={enabled:true,types:supported,weight:Math.round(100/enabledCount)};
  }else{
   const types=Array.isArray(existing.types)?existing.types.flatMap(type=>type==='meaning'?supported.filter(t=>t.startsWith('meaning-')):[type]).filter(type=>supported.includes(type)):supported;
   plan[collection.id]={...existing,enabled:existing.enabled!==false,types:[...new Set(types)],weight:clamp(existing.weight??Math.round(100/enabledCount),0,100)};
   if(plan[collection.id].enabled&&!plan[collection.id].types.length)plan[collection.id].types=supported;
  }
 }
 return data.settings.learningPlan;
}
export const normalizeLemma = text=> clean(text).replace(/^(der|die|das)\s+/i,'').replace(/,\s*[-–].*$/,'').replace(/\s*\((?:kein|ohne) Plural\)\s*$/i,'').replace(/\s+/g,' ').trim();
export const articleFrom = text=> /^\s*(der|die|das)\b/i.exec(text||'')?.[1]?.toLowerCase()||'';
const wordKey=(lemma,lang='de')=>`${lang}:${normalizeLemma(lemma).toLocaleLowerCase('de-DE')}`;
export function extractPrep(text) {
  const m=/^(.+?)\s+(an|auf|aus|bei|für|gegen|in|mit|nach|über|um|unter|von|vor|zu|zwischen|durch|ohne|seit|entlang|ab)\s*\+\s*(Akk(?:usativ)?|Dat(?:iv)?)\.?\s*$/i.exec(clean(text));
  if(!m)return null;
  return {lemma:normalizeLemma(m[1]),preposition:m[2].toLowerCase(),case:/^akk/i.test(m[3])?'Akkusativ':'Dativ'};
}
export function entryTemplate(lemma,other={}) {
 return {id:uid(),lemma:normalizeLemma(lemma),lang:'de',pos:'',article:'',plural:'',pluralForms:[],pluralVerified:false,pluralStatus:'unknown',pluralSource:'',pluralCheckedAt:0,meaning:'',translation:'',synonyms:'',antonyms:'',example:'',examples:['','',''],source:'',confidence:'',relations:[],collectionIds:[],createdAt:Date.now(),updatedAt:Date.now(),...other};
}
export function addEntry(data,attrs){
 const lemma=normalizeLemma(attrs.lemma);if(!lemma)throw Error('Bitte ein Wort eingeben.');
 const lang=attrs.lang==='en'?'en':'de';
 const dup=data.entries.find(e=>wordKey(e.lemma,e.lang)===wordKey(lemma,lang));
 if(dup)throw Error(`„${lemma}“ ist bereits in Wörter vorhanden.`);
 const e=entryTemplate(lemma,{...attrs,lang,id:attrs.id||uid(),lemma,article:attrs.article||articleFrom(attrs.lemma),createdAt:attrs.createdAt||Date.now(),updatedAt:Date.now()});
 if(e.article&&!e.pos)e.pos='noun';
 e.relations=Array.isArray(attrs.relations)?attrs.relations.map(r=>({...r,id:typeof r.id==='string'&&r.id.trim()?r.id:uid()})):[];
 e.collectionIds=Array.isArray(attrs.collectionIds)?attrs.collectionIds:[];
 data.entries.push(e);syncCards(data);markMeaningfulChange(data.settings);return e;
}
export const cardKey=(entryId,kind,relationId='')=>`${entryId}|${kind}|${relationId}`;
/** Canonical nominative plural forms. Never generate a plural from a suffix rule. */
export function parsePluralForms(value){
 const input=Array.isArray(value)?value:String(value??'').split(/\s*[;|]\s*/);
 return [...new Set(input.map(x=>String(x||'').trim().replace(/^die\s+/i,'').trim())
   .filter(x=>x.length>0&&x.length<=100&&!/^(?:-|–|—|kein plural|ohne plural|k\.a\.)$/i.test(x)))];
}
export function confirmedPluralForms(entry){
 if(entry.lang!=='de'||entry.pos!=='noun'||!['der','die','das'].includes(entry.article)||entry.pluralVerified!==true||entry.pluralStatus==='none'||entry.pluralStatus==='plural-only')return [];
 return parsePluralForms(entry.pluralForms?.length?entry.pluralForms:entry.plural);
}

export function syncCards(data){
  const mapped=new Map(data.cards.map(c=>[cardKey(c.entryId,c.kind,c.relationId),c]));
  const required=new Set();
  for(const e of data.entries){
    const add=(kind,relationId='')=>{
      const key=cardKey(e.id,kind,relationId);required.add(key);
      if(!mapped.has(key)){
        const c={id:uid(),entryId:e.id,kind,relationId,createdAt:Date.now(),suspended:false,archived:false,schedule:emptySchedule(Date.now())};
        data.cards.push(c);mapped.set(key,c);
      }else mapped.get(key).archived=false;
    };
    if(e.translation?.trim()) add('meaning-front');
    if(e.translation?.trim()) add('meaning-reverse');
    if(e.lang!=='en'&&e.pos==='noun'&&['der','die','das'].includes(e.article))add('article');
    if(confirmedPluralForms(e).length)add('plural');
    if(e.lang==='de')for(const r of e.relations||[])if(eligiblePrepRelation(e,r))add('prep',r.id);
  }
  for(const c of data.cards)if(!required.has(cardKey(c.entryId,c.kind,c.relationId)))c.archived=true;
  return data;
}
function scheduleMatch(card,legacy){card.schedule=migrateLegacySchedule(legacy?.review);card.createdAt=legacy?.createdAt||card.createdAt;}
const isPrepDeck=d=>/präposition|praeposition|preposition/i.test(d.name||'')||d.type==='prepositions';
const isArticleDeck=d=>d.type==='articles'||/der\s*\/\s*die\s*\/\s*das|artikel/i.test(d.name||'');
export function migrateLegacy(raw,at=Date.now()){
 if(!raw||!Array.isArray(raw.decks))throw Error('Diese Datei ist keine gültige Wortnebel- oder ältere Wordnest-Sicherung.');
 const data=newData();data.settings.lookupConsent=raw.lookupConsent===true;
 data.reviewLog=Array.isArray(raw.reviewLog)?structuredClone(raw.reviewLog).filter(x=>Number.isFinite(+x.at)):[];
 const map=new Map();const matches=[];
 function upsert(lemma,lang='de',attrs={}){
  const key=wordKey(lemma,lang);if(!key)return null;
  let e=map.get(key);
  if(!e){e=entryTemplate(lemma,{lang,createdAt:attrs.createdAt||at,updatedAt:at});e.id=uid();data.entries.push(e);map.set(key,e);}
  return e;
 }
 const sorted=[...raw.decks].sort((a,b)=>{const rank=d=>isArticleDeck(d)?1:isPrepDeck(d)?2:0;return rank(a)-rank(b);});
 for(const deck of sorted){
  if(!Array.isArray(deck.cards))continue;
  const articleDeck=isArticleDeck(deck),prepDeck=isPrepDeck(deck),lang=deck.lang==='en'?'en':'de';
  let collection=null;
  if(!articleDeck&&!prepDeck){collection={id:uid(),name:clean(deck.name)||'Importierte Wörter',description:clean(deck.description),createdAt:deck.createdAt||at};data.collections.push(collection);}
  for(const c of deck.cards){
   if(!c?.front)continue;
   if(articleDeck){
     const e=upsert(c.front,'de',{createdAt:c.createdAt});if(!e)continue;
     const gender=(c.article||articleFrom(c.front)||(/^(der|die|das)\b/i.exec(c.back||'')?.[1]||'')).toLowerCase();
     if(gender){if(e.article&&e.article!==gender)data.migrationReport.push(`Artikelkonflikt bei ${e.lemma}: ${e.article}/${gender}`);else e.article=gender;}
     e.pos='noun';
     if(!e.translation&&c.translation)e.translation=clean(c.translation);
     if(!e.translation&&c.back&&!/^(der|die|das)$/i.test(c.back)&&!/[äöüß]/i.test(c.back))e.translation=clean(c.back);
     if(!e.example)e.example=clean(c.example||c.note);
     matches.push({entry:e,kind:'article',legacy:c});continue;
   }
   if(prepDeck){
     const parsed=extractPrep(c.front)|| (c.back? extractPrep(`${c.front} ${c.back}`):null);
     if(!parsed){data.migrationReport.push(`Präposition nicht eindeutig: ${c.front}`);continue;}
     const e=upsert(parsed.lemma,'de',{createdAt:c.createdAt});if(!e)continue;
     if(!e.pos)e.pos='verb';
     const old=e.relations.find(r=>r.preposition===parsed.preposition&&r.case===parsed.case);
     let rel=old;
     if(!rel){rel={id:uid(),preposition:parsed.preposition,case:parsed.case,context:'',example:clean(c.example||c.note),verified:true,source:'Aus früherer Sicherung'};e.relations.push(rel);}
     if(!e.example)e.example=clean(c.example||c.note);
     // Keep existing translation but never display it on a preposition exercise.
     if(!e.translation&&c.translation)e.translation=clean(c.translation);
     matches.push({entry:e,kind:'prep',relationId:rel.id,legacy:c});continue;
   }
   const e=upsert(c.front,lang,{createdAt:c.createdAt});if(!e)continue;
   if(collection&&!e.collectionIds.includes(collection.id))e.collectionIds.push(collection.id);
   const art=clean(c.article||articleFrom(c.front)).toLowerCase();
   if(art&&!e.article)e.article=art;
   if(e.article&&!e.pos)e.pos='noun';
   if(!e.meaning)e.meaning=clean(c.meaning||c.back);
   if(!e.translation)e.translation=clean(c.translation);
   if(!e.synonyms)e.synonyms=clean(c.synonyms);
   if(!e.antonyms)e.antonyms=clean(c.antonyms);
   if(!e.example)e.example=clean(c.example||c.note);
   if(!e.source)e.source=clean(c.source);
   e.createdAt=Math.min(e.createdAt,c.createdAt||at);
   matches.push({entry:e,kind:'meaning-front',legacy:c});
  }
 }
 syncCards(data);
 const done=new Set();for(const m of matches){const key=cardKey(m.entry.id,m.kind,m.relationId);if(done.has(key)){data.migrationReport.push(`Mehrere alte Karten für ${m.entry.lemma} (${m.kind})`);continue;}done.add(key);
  const card=data.cards.find(c=>cardKey(c.entryId,c.kind,c.relationId)===key);if(card)scheduleMatch(card,m.legacy);
 }
  ensureLearningPlan(data);
 data.migrationReport.unshift(`${data.entries.length} Wörter und ${data.cards.length} Übungen importiert. Originale globale Bewertungsprotokolle bleiben erhalten; individuelle Verlaufsdaten waren im V2-Backup nicht vorhanden.`);
 return data;
}
export function reconcileUnreviewedIntroductions(data){
 const reviewed=new Set(data.reviewLog.filter(log=>typeof log.cardId==='string').map(log=>log.cardId));
 let cleared=0;
 for(const card of data.cards){
  if(Number(card.schedule?.reps||0)!==0||reviewed.has(card.id))continue;
  if(!card.introducedAt&&!card.lastIntroducedAt&&!card.pendingIntroduction&&!card.schedule?.pendingIntroduction)continue;
  delete card.introducedAt;delete card.lastIntroducedAt;delete card.pendingIntroduction;if(card.schedule)delete card.schedule.pendingIntroduction;cleared++;
 }
 return cleared;
}
export function readData(raw){
 if(!raw||typeof raw!=='object')throw Error('Ungültige Sicherung.');
 raw=structuredClone(raw);
 if(raw.format==='wortnebel-full-backup'){
  if(raw.application!=='wortnebel'||raw.schemaVersion!==1)throw Error('Nicht unterstützte Vollsicherung.');
 }
 if(raw.version!==4&&raw.version!==5&&raw.version!==6)return migrateLegacy(raw);
 if(!Array.isArray(raw.entries)||!Array.isArray(raw.cards)||!Array.isArray(raw.collections))throw Error('Ungültiges V4/V4.1-Dateiformat.');
 if(raw.entries.length>100000||raw.cards.length>400000)throw Error('Datei ist zu groß.');
 const defaults=defaultSettings();
 const settings={...defaults,...(raw.settings||{})};
 // Older backups have only per-type limits or a legacy global value. The new limit is global and defaults to 10.
 if(raw.settings?.newDaily===10) settings.newDaily=10;
 else if(Number.isFinite(Number(raw.settings?.newDaily))&&raw.settings.newDaily!==5&&raw.settings?.learningPlan) settings.newDaily=clamp(raw.settings.newDaily,0,300);
 else settings.newDaily=10;
 settings.newDailyByType=raw.settings?.newDailyByType&&typeof raw.settings.newDailyByType==='object'
  ?Object.fromEntries(EXERCISE_TYPES.map(type=>[type,clamp(raw.settings.newDailyByType[type]??5,0,30)]))
  :Object.fromEntries(EXERCISE_TYPES.map(type=>[type,5]));
 settings.learningPlan=raw.settings?.learningPlan&&typeof raw.settings.learningPlan==='object'
  ?structuredClone(raw.settings.learningPlan)
  :{collections:{}};
 const data={...newData(),...raw,settings};
 ensureBackupReminderMetadata(data.settings);
 if(!data.settings.backupReminder.firstMeaningfulAt&&(data.entries?.length||data.cards?.length||data.reviewLog?.length)){
  data.settings.backupReminder.firstMeaningfulAt=Date.now();
 }
 data.entries=data.entries.filter(e=>e&&typeof e.id==='string'&&typeof e.lemma==='string').map(e=>{
  const originalPlural=Array.isArray(e.pluralForms)&&e.pluralForms.length?e.pluralForms:e.plural;
  const pluralForms=parsePluralForms(originalPlural);
  const examples=normalizeExamples(e);
  // Existing V4 records with a saved plural were user-saved and are treated as confirmed on migration.
  const verified=e.pluralVerified===true||(raw.version===4&&pluralForms.length>0&&e.pluralVerified!==false);
  return {...entryTemplate(e.lemma),...e,...examples,pluralForms,plural:pluralForms[0]||'',
    pluralVerified:verified,pluralStatus:e.pluralStatus&&e.pluralStatus!=='unknown'?e.pluralStatus:(verified?'verified':'unknown'),
    relations:Array.isArray(e.relations)?e.relations.map(r=>({...r,id:typeof r.id==='string'&&r.id.trim()?r.id:uid()})):[],collectionIds:Array.isArray(e.collectionIds)?e.collectionIds:[]};
 });
 data.version=6;
 data.cards=data.cards.filter(c=>c&&typeof c.id==='string'&&typeof c.entryId==='string'&&c.schedule);
 data.reviewLog=Array.isArray(data.reviewLog)?data.reviewLog:[];
 syncCards(data);ensureLearningPlan(data);reconcileUnreviewedIntroductions(data);return data;
}
export function updateEntry(data,id,changes){
 const e=data.entries.find(e=>e.id===id);if(!e)throw Error('Wort nicht gefunden.');
 const lemma=normalizeLemma(changes.lemma||e.lemma);
 if(data.entries.some(x=>x.id!==id&&x.lang===e.lang&&wordKey(x.lemma,x.lang)===wordKey(lemma,e.lang)))throw Error('Dieses Wort existiert bereits.');
 Object.assign(e,changes,{lemma,updatedAt:Date.now()});syncCards(data);markMeaningfulChange(data.settings);return e;
}
export function deleteEntry(data,id){data.entries=data.entries.filter(e=>e.id!==id);data.cards=data.cards.filter(c=>c.entryId!==id);for(const col of data.collections)col.entryIds=(col.entryIds||[]).filter(x=>x!==id);markMeaningfulChange(data.settings);}
export function addCollection(data,name){if(!clean(name))throw Error('Bitte einen Namen eingeben.');if(data.collections.some(c=>c.name.toLowerCase()===clean(name).toLowerCase()))throw Error('Diese Sammlung existiert schon.');const col={id:uid(),name:clean(name),description:'',createdAt:Date.now()};data.collections.push(col);ensureLearningPlan(data);markMeaningfulChange(data.settings);return col;}
export function matchingCard(data,c,filter={}){const e=data.entries.find(e=>e.id===c.entryId);if(!e||c.suspended||c.archived||!cardIsValid(data,c,e))return false;
 if(filter.type&&filter.type!=='all'){
   const kind=filter.type==='meaning'?['meaning-front','meaning-reverse'].includes(c.kind):c.kind===filter.type;
   if(!kind)return false;
 }
 if(filter.collection&&filter.collection!=='all'&&!(e.collectionIds||[]).includes(filter.collection))return false;
 return true;
}
export function earlyTenMinuteCards(data,filter={},at=Date.now(),excludeCardId=null){
 const latestByCard=new Map();
 for(const log of [...(data.reviewLog||[])].sort((a,b)=>(Number(a.at)||0)-(Number(b.at)||0))){
  if(typeof log.cardId==='string')latestByCard.set(log.cardId,log);
 }
 const eligible=[];
 for(const [cardId,log] of latestByCard){
  if(cardId===excludeCardId)continue;
  const explicit=log.tenMinutes===true||log.tenMinute===true||log.rating==='ten-minutes'||log.rating==='ten-minute'||log.action==='10-minutes'||log.action==='10-minute'||log.button==='10 Min.'||log.button==='10 Min';
  if(!explicit||log.grade!=='again')continue;
  const card=data.cards.find(c=>c.id===cardId);
  if(!card||card.id===excludeCardId||!matchingCard(data,card,filter))continue;
  const dueAt=Number(card.schedule?.dueAt);
  if(!Number.isFinite(dueAt)||dueAt<=at||dueAt>at+10*60000)continue;
  eligible.push(card);
 }
 return eligible.sort((a,b)=>Number(a.schedule.dueAt)-Number(b.schedule.dueAt));
}
export function practiceCards(data,filter={},at=Date.now()){
 const base=data.cards.filter(c=>matchingCard(data,c,filter));
 const category=filter.category||'all';
 if(category==='difficult'){
  return base.filter(c=>Number(c.schedule?.difficulty)>=7||['hard','again'].includes(c.schedule?.lastGrade));
 }
 if(category==='soon'||category==='ten-minute'||category==='ten-minutes'){
  const hour=data.settings.resetHour??4;
  const ratedCardIds=new Set();
  for(const log of data.reviewLog||[]){
   if(!log || getDayKey(log.at,hour)!==getDayKey(at,hour))continue;
   const explicit=log.tenMinutes===true||log.tenMinute===true||log.rating==='10-minutes'||log.rating==='ten-minutes'||log.rating==='10-minute'||log.rating==='ten-minute'||log.action==='10-minutes'||log.action==='ten-minutes'||log.action==='10-minute'||log.action==='ten-minute'||log.button==='10 Min.'||log.button==='10 Min';
   if(explicit&&typeof log.cardId==='string')ratedCardIds.add(log.cardId);
  }
  return base.filter(c=>ratedCardIds.has(c.id));
 }
 return base;
}
export function getEntryReviewSummary(data,entry,at=Date.now()){
 const cards=data.cards.filter(c=>c.entryId===entry.id&&!c.suspended&&!c.archived&&cardIsValid(data,c,entry));
 const learned=cards.filter(c=>Number(c.schedule?.reps)>0&&Number.isFinite(Number(c.schedule?.dueAt))&&Number(c.schedule.dueAt)>0)
  .sort((a,b)=>a.schedule.dueAt-b.schedule.dueAt);
 if(!cards.length)return {state:'none',nextDueAt:null,cards};
 if(!learned.length)return {state:'never',nextDueAt:null,cards};
 const nextDueAt=Number(learned[0].schedule.dueAt),today=new Date(at);today.setHours(0,0,0,0);
 const dueDay=new Date(nextDueAt);dueDay.setHours(0,0,0,0);
 const next7End=new Date(at);next7End.setDate(next7End.getDate()+7);
 let state='future';
 if(nextDueAt<=at&&dueDay<today)state='overdue';
 else if(nextDueAt<=at&&dueDay.getTime()===today.getTime())state='today';
 else if(nextDueAt>at&&nextDueAt<=next7End.getTime())state='next7';
 return {state,nextDueAt,cards};
}
export function formatReviewDate(timestamp,at=Date.now()){
 const date=new Date(timestamp),today=new Date(at);today.setHours(0,0,0,0);
 const dueDay=new Date(date);dueDay.setHours(0,0,0,0);
 const formatted=new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'}).format(date);
 if(timestamp<=at&&dueDay<today)return `Überfällig seit ${formatted}`;
 if(timestamp<=at&&dueDay.getTime()===today.getTime())return 'Heute fällig';
 if(timestamp>at&&dueDay.getTime()===today.getTime())return `Heute um ${new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit'}).format(date)}`;
 const tomorrow=new Date(today);tomorrow.setDate(tomorrow.getDate()+1);
 if(dueDay.getTime()===tomorrow.getTime())return `morgen, ${formatted}`;
 return formatted;
}
export function getVocabularyRows(data,{search='',wordType='all',collection='all',status='all',sort='az',at=Date.now()}={}){
 const term=search.toLocaleLowerCase('de-DE').trim();
 const rows=data.entries.filter(e=>(wordType==='all'||e.pos===wordType||(wordType==='en'&&e.lang==='en'))
   &&(collection==='all'||e.collectionIds.includes(collection))
   &&[e.lemma,e.meaning,e.translation,e.article,e.synonyms].join(' ').toLocaleLowerCase('de-DE').includes(term))
  .map(entry=>({entry,review:getEntryReviewSummary(data,entry,at)}))
  .filter(row=>status==='all'||row.review.state===status);
 const alpha=(a,b)=>a.entry.lemma.localeCompare(b.entry.lemma,'de');
 rows.sort((a,b)=>{
  if(sort==='az')return alpha(a,b);
  if(sort==='za')return alpha(b,a);
  if(sort==='added-oldest'||sort==='added-newest'){
   const difference=(Number(a.entry.createdAt)||0)-(Number(b.entry.createdAt)||0);
   return sort==='added-oldest'?difference:-difference;
  }
  const aUndated=a.review.nextDueAt===null,bUndated=b.review.nextDueAt===null;
  if(aUndated!==bUndated)return aUndated?1:-1;
  if(aUndated)return alpha(a,b);
  const difference=a.review.nextDueAt-b.review.nextDueAt;
  return sort==='review-latest'?-difference:difference;
 });
 return rows;
}
/** Daily limits count unique cards globally, but new introductions separately by exercise kind.
 * This also avoids a filtered session creating extra slots after a different type was studied.
 */
export function dailyStats(data,at=Date.now(),filter={}) {
 const hour=data.settings.resetHour??4,day=getDayKey(at,hour);
 const liveCards=new Map(data.cards.filter(c=>!c.archived&&cardIsValid(data,c)).map(c=>[c.id,c]));
 const logs=data.reviewLog.filter(l=>l.cardId&&liveCards.has(l.cardId)&&getDayKey(l.at,hour)===day);
 const graded=new Set(logs.map(l=>l.cardId));
 const newWords=new Set();
 for(const log of [...logs].sort((a,b)=>(Number(a.at)||0)-(Number(b.at)||0))){
  if(log.grade==='again')continue;
  const card=liveCards.get(log.cardId);
  if(!card?.entryId)continue;
  if(log.prior&&Number(log.prior.reps)>0)continue;
  const hasEarlierSuccessfulLog=data.reviewLog.some(previous=>{
   if(previous.entryId!==log.entryId||previous.grade==='again'||previous.at>=log.at)return false;
   return getDayKey(previous.at,hour)!==day;
  });
  if(hasEarlierSuccessfulLog)continue;
  const entryCard=data.cards.find(item=>item.entryId===card.entryId);
  if(entryCard?.introducedAt&&getDayKey(entryCard.introducedAt,hour)!==day)continue;
  newWords.add(card.entryId);
 }
 const introduced=new Set(data.cards.filter(c=>liveCards.has(c.id)&&c.introducedAt&&getDayKey(c.introducedAt,hour)===day).map(c=>c.id));
 // Retain older V4.1 introduction markers when present.
 for(const c of data.cards)if(liveCards.has(c.id)&&!introduced.has(c.id)&&c.lastIntroducedAt&&getDayKey(c.lastIntroducedAt,hour)===day)introduced.add(c.id);
 for(const log of logs){
  const card=liveCards.get(log.cardId);
  if(card&&!introduced.has(card.id)&&log.grade!=='again'&&(log.prior?.reps===0||(!log.prior&&card.introducedAt&&getDayKey(card.introducedAt,hour)===day)))introduced.add(card.id);
 }
 const eligible=data.cards.filter(c=>matchingCard(data,c,filter));
 const allDue=eligible.filter(c=>c.schedule?.reps>0&&c.schedule.dueAt<=at);
 const due=allDue;
 const fresh=eligible.filter(c=>c.schedule?.reps===0&&c.schedule.dueAt<=at&&!graded.has(c.id));
 const reviewRemaining=Math.max(0,(data.settings.maxDaily??30)-graded.size);
 const newRemaining=Math.max(0,(data.settings.newDaily??10)-introduced.size);
 const introducedByType=Object.fromEntries(EXERCISE_TYPES.map(type=>[type,0]));
 for(const c of data.cards)if(introduced.has(c.id)&&introducedByType[exerciseType(c.kind)]!==undefined)introducedByType[exerciseType(c.kind)]++;
 const newRemainingByType=Object.fromEntries(EXERCISE_TYPES.map(type=>[type,Math.max(0,(data.settings.newDaily??10)-introduced.size)]));
 const introducedByDirection=Object.fromEntries(['meaning-front','meaning-reverse'].map(kind=>[kind,0]));
 const gradedByDirection=Object.fromEntries(['meaning-front','meaning-reverse'].map(kind=>[kind,0]));
 for(const c of data.cards){
  if(introduced.has(c.id)&&introducedByDirection[c.kind]!==undefined)introducedByDirection[c.kind]++;
 }
 for(const log of logs){
  const card=liveCards.get(log.cardId);
  if(card&&gradedByDirection[card.kind]!==undefined)gradedByDirection[card.kind]++;
 }
 return {day,graded,introduced,newWords,newWordsToday:newWords.size,introducedByType,introducedByDirection,gradedByDirection,newRemainingByType,due,fresh,totalDue:allDue.length,reviewRemaining,newRemaining,reviewedToday:graded.size};
}
export function shuffle(arr,rng=Math.random){const copy=[...arr];for(let i=copy.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];}return copy;}
/** Separate sibling-new cards as far as the eligible queue permits while preserving priority for due reviews. */
export function spaceSiblings(cards,rng=Math.random){
 const remaining=shuffle(cards,rng),output=[];
 while(remaining.length){
  const last=output.at(-1)?.entryId;
  const options=remaining.map((c,i)=>c.entryId!==last?i:-1).filter(i=>i>=0);
  const target=options.length?options[0]:0;
  output.push(remaining.splice(target,1)[0]);
 }
 return output;
}
export function buildQueue(data,filter={},at=Date.now(),rng=Math.random,options={}){
 const s=dailyStats(data,at,filter),due=[],newCards=[];
 const mode=options.mode||'daily',batchSize=Math.max(1,Math.floor(options.batchSize||5));
 let capacity=mode==='daily'?s.reviewRemaining:batchSize;
 if(mode==='daily'){
  const today=getDayKey(at,data.settings.resetHour);
  const sameDayDue=s.due.filter(card=>{
   if(card.schedule?.dueAt>at)return false;
   return data.reviewLog.some(log=>log.cardId===card.id&&getDayKey(log.at,data.settings.resetHour)===today);
  });
  capacity=Math.max(capacity,sameDayDue.length);
 }
 const reviewCandidates=mode==='additional-reviews'
  ?[...s.due].sort((a,b)=>Number(a.schedule?.dueAt||0)-Number(b.schedule?.dueAt||0))
  :shuffle(mode==='additional-new'?[]:s.due,rng);
 for(const c of mode==='additional-reviews'?reviewCandidates:spaceSiblings(reviewCandidates,rng)){
  if(mode==='daily'&&capacity<=0)break;
  due.push(c);if(mode==='daily')capacity--;
 }
 if(due.length===0&&(mode==='daily'||mode==='additional-reviews')){
  const early=earlyTenMinuteCards(data,filter,at,options.excludeCardId);
  let candidates=early;
  if(!options.excludeCardId){
   const latest=(data.reviewLog||[]).filter(log=>typeof log.cardId==='string').sort((a,b)=>(Number(b.at)||0)-(Number(a.at)||0))[0];
   if(latest?.cardId)candidates=candidates.filter(card=>card.id!==latest.cardId);
  }
  for(const c of candidates)if(!due.some(item=>item.id===c.id))due.push(c);
 }
 if(mode==='additional-reviews')capacity=0;
 if(mode==='additional-new')capacity=batchSize;

 const explicitType=filter.type&&filter.type!=='all'?filter.type:null;
 ensureLearningPlan(data);
 const plan=data.settings.learningPlan.collections;
 const today=getDayKey(at,data.settings.resetHour);
 const introducedTodayByEntry=new Map();
 for(const card of data.cards){
  if(card.introducedAt&&getDayKey(card.introducedAt,data.settings.resetHour)===today){
   if(!introducedTodayByEntry.has(card.entryId))introducedTodayByEntry.set(card.entryId,new Set());
   introducedTodayByEntry.get(card.entryId).add(card.kind);
  }
 }

 function successfulMeaningBeforeToday(entryId){
  for(const log of data.reviewLog){
   if(log.entryId!==entryId||log.grade==='again')continue;
   const logCard=data.cards.find(c=>c.id===log.cardId);
   if(logCard&&!['meaning-front','meaning-reverse'].includes(logCard.kind))continue;
   if(getDayKey(log.at,data.settings.resetHour)!==today)return true;
  }
  return data.cards.some(c=>c.entryId===entryId&&['meaning-front','meaning-reverse'].includes(c.kind)&&Number(c.schedule?.reps)>0&&(!c.introducedAt||getDayKey(c.introducedAt,data.settings.resetHour)!==today));
 }
 function successfulBeforeToday(kind,entryId){
  for(const log of data.reviewLog){
   if(log.entryId!==entryId||log.grade==='again')continue;
   const logCard=data.cards.find(c=>c.id===log.cardId);
   if(logCard&&logCard.kind!==kind)continue;
   if(getDayKey(log.at,data.settings.resetHour)!==today)return true;
  }
  const card=data.cards.find(c=>c.entryId===entryId&&c.kind===kind);
  return Boolean(card&&Number(card.schedule?.reps)>0&&(!card.introducedAt||getDayKey(card.introducedAt,data.settings.resetHour)!==today));
 }
 function eligibleNewCard(card){
  const type=exerciseType(card.kind);
  if(explicitType==='meaning'&&type!==explicitType)return false;
  if(explicitType&&explicitType!=='meaning'&&card.kind!==explicitType&&type!==explicitType)return false;
  if(explicitType)return true;
  const entry=data.entries.find(e=>e.id===card.entryId);
  if(!entry)return false;
  const introducedKinds=introducedTodayByEntry.get(entry.id);
  if(mode==='daily'&&introducedKinds&&(type==='meaning'?introducedKinds.has(card.kind):introducedKinds.size>0))return false;
  if(type==='meaning')return true;
  const progressionOverride=collectionIds.some(id=>{
   const cfg=plan[id];
   return entry.collectionIds?.includes(id)&&cfg?.enabled!==false&&Array.isArray(cfg?.types)&&cfg.types.includes(type)&&!cfg.types.some(t=>t==='meaning'||t.startsWith('meaning-'));
  });
   if(progressionOverride){
    if(type==='plural'){
     const articleEnabled=collectionIds.some(id=>entry.collectionIds?.includes(id)&&plan[id]?.types?.includes('article'));
     if(articleEnabled)return successfulBeforeToday('article',entry.id);
    }
    return true;
   }
  if(type==='article')return successfulMeaningBeforeToday(entry.id);
  if(type==='plural'){
   const articleEnabled=collectionIds.some(id=>entry.collectionIds?.includes(id)&&plan[id]?.types?.includes('article'));
   return successfulMeaningBeforeToday(entry.id)&&( !articleEnabled || successfulBeforeToday('article',entry.id));
  }
  if(type==='prep')return successfulMeaningBeforeToday(entry.id);
  return true;
 }

  const collectionIds=filter.collection&&filter.collection!=='all'?[filter.collection]:data.collections.map(c=>c.id);
 const candidates=s.fresh.filter(eligibleNewCard);
 const pools=new Map();
 for(const card of candidates){
  const entry=data.entries.find(e=>e.id===card.entryId);
  if(!entry)continue;
  const type=exerciseType(card.kind);
  const planType=type==='meaning'?card.kind:type;
  let memberships=collectionIds.filter(id=>entry.collectionIds?.includes(id));
  memberships=memberships.filter(id=>{
   const cfg=plan[id];
   if(explicitType)return true;
   return cfg?.enabled!==false&&(!cfg?.types||cfg.types.includes(planType));
  });
  if(!memberships.length)continue;
  memberships.sort((a,b)=>{
   const wa=plan[a]?.weight??0,wb=plan[b]?.weight??0;
   if(wb!==wa)return wb-wa;
   return data.collections.findIndex(c=>c.id===a)-data.collections.findIndex(c=>c.id===b);
  });
  const id=memberships[0];
  if(!pools.has(id))pools.set(id,[]);
  pools.get(id).push(card);
 }
 const chosenIds=new Set();
 let remainingNew=mode==='daily'?s.newRemaining:Infinity;
 while(remainingNew>0&&capacity>0){
  const weighted=[...pools.keys()].map(id=>({id,weight:plan[id]?.weight??0}))
   .filter(x=>x.weight>0&&pools.get(x.id)?.some(c=>!chosenIds.has(c.id)));
  if(!weighted.length)break;
  const total=weighted.reduce((sum,x)=>sum+x.weight,0);
  let roll=total*rng();
  let selected=weighted[weighted.length-1];
  for(const item of weighted){roll-=item.weight;if(roll<0){selected=item;break;}}
  const available=shuffle(pools.get(selected.id).filter(c=>!chosenIds.has(c.id)),rng);
  if(!available.length){pools.delete(selected.id);continue;}
  const card=available[0];
  chosenIds.add(card.id);newCards.push(card);remainingNew--;capacity--;
 }
 const orderedDue=mode==='additional-reviews'
  ?[...due].sort((a,b)=>Number(a.schedule?.dueAt||0)-Number(b.schedule?.dueAt||0))
  :spaceSiblings(due,rng);
 const orderedNew=spaceSiblings(newCards,rng);
 if(orderedDue.length&&orderedNew.length>1&&orderedDue.at(-1).entryId===orderedNew[0].entryId){
  const alternative=orderedNew.findIndex(c=>c.entryId!==orderedDue.at(-1).entryId);
  if(alternative>0)[orderedNew[0],orderedNew[alternative]]=[orderedNew[alternative],orderedNew[0]];
 }
 return [...orderedDue,...orderedNew];
}
export function recordGrade(data,cardId,grade,at=Date.now()){
 const card=data.cards.find(c=>c.id===cardId);if(!card)throw Error('Karte nicht gefunden.');
 if(!matchingCard(data,card))throw Error('Diese Übung ist nicht mehr verfügbar.');
 const day=getDayKey(at,data.settings.resetHour),already=data.reviewLog.filter(x=>x.cardId===cardId&&getDayKey(x.at,data.settings.resetHour)===day);
 const old=structuredClone(card.schedule);
 const next=reviewResult(card.schedule,grade,data.settings,at);
 card.schedule=next;if(!card.introducedAt&&old.reps===0)card.introducedAt=at;
 if(old.reps===0){delete card.pendingIntroduction;delete card.schedule.pendingIntroduction;}
 const tenMinutes=grade==='again';
 const log={at,cardId,entryId:card.entryId,grade,prior:old,after:structuredClone(next),...(tenMinutes?{rating:'<10-minutes',tenMinutes:true}:{})};
 data.reviewLog.push(log);if(data.reviewLog.length>50000)data.reviewLog=data.reviewLog.slice(-50000);
 markGradedActivity(data.settings,at);
 return {card,log,repeat:grade==='again',wasNew:old.reps===0,isRepeatToday:already.length>0};
}
export function clozeForRelation(rel){const sentence=clean(rel.example);if(!sentence)return rel.context||'';const p=rel.preposition.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return sentence.replace(new RegExp(`\\b${p}\\b`,'i'),'_____');}
