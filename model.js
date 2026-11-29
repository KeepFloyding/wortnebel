import {emptySchedule,migrateLegacySchedule,reviewResult} from './scheduler.js';
export const KEY='wordnest-v4'; // keep same localStorage key for seamless upgrades
export const LEGACY_KEY='wordnest-private-v1';
export const DAY=86400000;
const uid=()=>globalThis.crypto?.randomUUID?.()||`id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const clean=s=>String(s??'').trim().slice(0,4000);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number(v)||min));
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
 return true;
}

export const exerciseType=kind=>kind==='meaning-front'||kind==='meaning-reverse'?'meaning':kind;
export const defaultSettings=()=>({retention:0.9,maxDaily:30,newDaily:5,newDailyByType:{meaning:5,article:5,prep:5,plural:5},maxInterval:365,resetHour:4,lookupConsent:false});
export const newData=()=>({version:6,entries:[],cards:[],collections:[],reviewLog:[],settings:defaultSettings(),migrationReport:[],createdAt:Date.now()});
export const getDayKey=(time=Date.now(),resetHour=4)=>{const d=new Date(time);d.setHours(d.getHours()-resetHour);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
export const normalizeLemma = text=> clean(text).replace(/^(der|die|das)\s+/i,'').replace(/,\s*[-–].*$/,'').replace(/\s*\((?:kein|ohne) Plural\)\s*$/i,'').replace(/\s+/g,' ').trim();
export const articleFrom = text=> /^\s*(der|die|das)\b/i.exec(text||'')?.[1]?.toLowerCase()||'';
const wordKey=(lemma,lang='de')=>`${lang}:${normalizeLemma(lemma).toLocaleLowerCase('de-DE')}`;
export function extractPrep(text) {
  const m=/^(.+?)\s+(an|auf|aus|bei|für|gegen|in|mit|nach|über|um|unter|von|vor|zu|zwischen|durch|ohne|seit|entlang|ab)\s*\+\s*(Akk(?:usativ)?|Dat(?:iv)?)\.?\s*$/i.exec(clean(text));
  if(!m)return null;
  return {lemma:normalizeLemma(m[1]),preposition:m[2].toLowerCase(),case:/^akk/i.test(m[3])?'Akkusativ':'Dativ'};
}
export function entryTemplate(lemma,other={}) {
 return {id:uid(),lemma:normalizeLemma(lemma),lang:'de',pos:'',article:'',plural:'',pluralForms:[],pluralVerified:false,pluralStatus:'unknown',pluralSource:'',pluralCheckedAt:0,meaning:'',translation:'',synonyms:'',antonyms:'',example:'',source:'',confidence:'',relations:[],collectionIds:[],createdAt:Date.now(),updatedAt:Date.now(),...other};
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
 data.entries.push(e);syncCards(data);return e;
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
    if(e.meaning?.trim()) add('meaning-front'); // Reverse exercises remain archived, never recreated.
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
 if(raw.version!==4&&raw.version!==5&&raw.version!==6)return migrateLegacy(raw);
 if(!Array.isArray(raw.entries)||!Array.isArray(raw.cards)||!Array.isArray(raw.collections))throw Error('Ungültiges V4/V4.1-Dateiformat.');
 if(raw.entries.length>100000||raw.cards.length>400000)throw Error('Datei ist zu groß.');
 const defaults=defaultSettings();
 const settings={...defaults,...(raw.settings||{})};
 // V4.1's single newDaily value becomes four independent allowances exactly once.
 if(!raw.settings?.newDailyByType || typeof raw.settings.newDailyByType!=='object'){
  const initial=clamp(raw.settings?.newDaily??5,0,30);
  settings.newDailyByType=Object.fromEntries(EXERCISE_TYPES.map(type=>[type,initial]));
 }else settings.newDailyByType=Object.fromEntries(EXERCISE_TYPES.map(type=>[type,clamp(raw.settings.newDailyByType[type]??5,0,30)]));
 const data={...newData(),...raw,settings};
 data.entries=data.entries.filter(e=>e&&typeof e.id==='string'&&typeof e.lemma==='string').map(e=>{
  const originalPlural=Array.isArray(e.pluralForms)&&e.pluralForms.length?e.pluralForms:e.plural;
  const pluralForms=parsePluralForms(originalPlural);
  // Existing V4 records with a saved plural were user-saved and are treated as confirmed on migration.
  const verified=e.pluralVerified===true||(raw.version===4&&pluralForms.length>0&&e.pluralVerified!==false);
  return {...entryTemplate(e.lemma),...e,pluralForms,plural:pluralForms[0]||'',
    pluralVerified:verified,pluralStatus:e.pluralStatus&&e.pluralStatus!=='unknown'?e.pluralStatus:(verified?'verified':'unknown'),
    relations:Array.isArray(e.relations)?e.relations.map(r=>({...r,id:typeof r.id==='string'&&r.id.trim()?r.id:uid()})):[],collectionIds:Array.isArray(e.collectionIds)?e.collectionIds:[]};
 });
 data.version=6;
 data.cards=data.cards.filter(c=>c&&typeof c.id==='string'&&typeof c.entryId==='string'&&c.schedule);
 data.reviewLog=Array.isArray(data.reviewLog)?data.reviewLog:[];
 // Restore old reverse cards as archived historical evidence, not live exercises.
 for(const c of data.cards)if(c.kind==='meaning-reverse')c.archived=true;
 syncCards(data);reconcileUnreviewedIntroductions(data);return data;
}
export function updateEntry(data,id,changes){
 const e=data.entries.find(e=>e.id===id);if(!e)throw Error('Wort nicht gefunden.');
 const lemma=normalizeLemma(changes.lemma||e.lemma);
 if(data.entries.some(x=>x.id!==id&&x.lang===e.lang&&wordKey(x.lemma,x.lang)===wordKey(lemma,e.lang)))throw Error('Dieses Wort existiert bereits.');
 Object.assign(e,changes,{lemma,updatedAt:Date.now()});syncCards(data);return e;
}
export function deleteEntry(data,id){data.entries=data.entries.filter(e=>e.id!==id);data.cards=data.cards.filter(c=>c.entryId!==id);for(const col of data.collections)col.entryIds=(col.entryIds||[]).filter(x=>x!==id);}
export function addCollection(data,name){if(!clean(name))throw Error('Bitte einen Namen eingeben.');if(data.collections.some(c=>c.name.toLowerCase()===clean(name).toLowerCase()))throw Error('Diese Sammlung existiert schon.');const col={id:uid(),name:clean(name),description:'',createdAt:Date.now()};data.collections.push(col);return col;}
export function matchingCard(data,c,filter={}){const e=data.entries.find(e=>e.id===c.entryId);if(!e||c.suspended||c.archived||!cardIsValid(data,c,e))return false;
 if(filter.type&&filter.type!=='all'){
   const kind=filter.type==='meaning'?c.kind==='meaning-front':c.kind===filter.type;
   if(!kind)return false;
 }
 if(filter.collection&&filter.collection!=='all'&&!(e.collectionIds||[]).includes(filter.collection))return false;
 return true;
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
 const reviewedEntries=new Set(logs.map(l=>l.entryId).filter(Boolean));
 const introduced=new Set(data.cards.filter(c=>liveCards.has(c.id)&&c.introducedAt&&getDayKey(c.introducedAt,hour)===day).map(c=>c.id));
 // Retain older V4.1 introduction markers when present.
 for(const c of data.cards)if(liveCards.has(c.id)&&!introduced.has(c.id)&&c.lastIntroducedAt&&getDayKey(c.lastIntroducedAt,hour)===day)introduced.add(c.id);
 const introducedByType=Object.fromEntries(EXERCISE_TYPES.map(type=>[type,0]));
 for(const c of data.cards)if(introduced.has(c.id)&&introducedByType[exerciseType(c.kind)]!==undefined)introducedByType[exerciseType(c.kind)]++;
 const limits=data.settings.newDailyByType||Object.fromEntries(EXERCISE_TYPES.map(t=>[t,data.settings.newDaily??5]));
 const newRemainingByType=Object.fromEntries(EXERCISE_TYPES.map(t=>[t,Math.max(0,Math.min(30,+limits[t]||0)-introducedByType[t])]));
 const eligible=data.cards.filter(c=>matchingCard(data,c,filter));
 const allDue=eligible.filter(c=>c.schedule?.reps>0&&c.schedule.dueAt<=at);
 const due=allDue.filter(c=>{
   // Same-card retries may return after the ten-minute learning step.
   if(c.schedule.state==='relearning'&&c.schedule.dueAt<=at)return true;
   return !graded.has(c.id)&&!reviewedEntries.has(c.entryId);
 });
 const fresh=eligible.filter(c=>c.schedule?.reps===0&&c.schedule.dueAt<=at&&!graded.has(c.id));
 const reviewRemaining=Math.max(0,(data.settings.maxDaily??30)-graded.size);
 return {day,graded,introduced,introducedByType,newRemainingByType,reviewedEntries,due,fresh,totalDue:allDue.length,
  reviewRemaining,newRemaining:Object.values(newRemainingByType).reduce((a,b)=>a+b,0),reviewedToday:graded.size};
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
 const dueChosenEntries=new Set(s.reviewedEntries);
 const retry=mode==='additional-new'?[]:s.due.filter(c=>c.schedule.state==='relearning'&&s.graded.has(c.id));
 for(const c of shuffle(retry,rng)){
  if(mode!=='daily'&&due.length>=batchSize)break;
  due.push(c);
 } // no extra unique-card allowance for same-card relearning retries
 if(mode!=='daily')capacity=Math.max(0,batchSize-due.length);
 for(const c of shuffle(mode==='additional-new'?[]:s.due.filter(c=>!retry.includes(c)),rng)){
  if(capacity<=0)break;
  if(dueChosenEntries.has(c.entryId))continue;
  due.push(c);dueChosenEntries.add(c.entryId);capacity--;
 }
 // Existing in-progress new cards have first priority; a session restart must not lose them.
 const newCandidates=shuffle(mode==='additional-reviews'?[]:s.fresh,rng);
 const chosen=new Set();
 const select=(type,preferred)=>{
  let remaining=mode==='additional-new'?Infinity:s.newRemainingByType[type];
  const candidates=newCandidates.filter(c=>exerciseType(c.kind)===type&&!chosen.has(c.id));
  candidates.sort((a,b)=>{
   const aIntroduced=s.introduced.has(a.id)?0:1,bIntroduced=s.introduced.has(b.id)?0:1;
   if(aIntroduced!==bIntroduced)return aIntroduced-bIntroduced;
   const ap=preferred.has(a.entryId)?0:1,bp=preferred.has(b.entryId)?0:1;return ap-bp;
  });
  for(const c of candidates){
   if(capacity<=0)break;
   if(mode==='additional-new'&&s.introduced.has(c.id))continue;
   if(!s.introduced.has(c.id)&&remaining<=0)continue;
   if(s.introduced.has(c.id)&&s.graded.has(c.id))continue;
   newCards.push(c);chosen.add(c.id);capacity--;
   if(!s.introduced.has(c.id))remaining--;
  }
 };
 const wordsSelected=new Set(due.map(c=>c.entryId));
 select('meaning',wordsSelected);
 for(const c of newCards)wordsSelected.add(c.entryId);
 for(const type of ['article','plural','prep']){
  select(type,wordsSelected);
  for(const c of newCards)wordsSelected.add(c.entryId);
 }
 // No new card can exceed the global unique-card limit even if each type has spare capacity.
 const orderedDue=spaceSiblings(due,rng),orderedNew=spaceSiblings(newCards,rng);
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
 const log={at,cardId,entryId:card.entryId,grade,prior:old,after:structuredClone(next)};
 data.reviewLog.push(log);if(data.reviewLog.length>50000)data.reviewLog=data.reviewLog.slice(-50000);
 return {card,log,repeat:grade==='again',wasNew:old.reps===0,isRepeatToday:already.length>0};
}
export function clozeForRelation(rel){const sentence=clean(rel.example);if(!sentence)return rel.context||'';const p=rel.preposition.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return sentence.replace(new RegExp(`\\b${p}\\b`,'i'),'_____');}
