import {emptySchedule,migrateLegacySchedule,reviewResult} from './scheduler.js';
export const KEY='wordnest-v4'; // keep same localStorage key for seamless upgrades
export const LEGACY_KEY='wordnest-private-v1';
export const DAY=86400000;
const uid=()=>globalThis.crypto?.randomUUID?.()||`id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const clean=s=>String(s??'').trim().slice(0,4000);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number(v)||min));
export const defaultSettings=()=>({retention:0.9,maxDaily:30,newDaily:5,maxInterval:365,resetHour:4,lookupConsent:false});
export const newData=()=>({version:5,entries:[],cards:[],collections:[],reviewLog:[],settings:defaultSettings(),migrationReport:[],createdAt:Date.now()});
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
 e.relations=Array.isArray(attrs.relations)?attrs.relations:[];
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
    if(e.meaning?.trim()) {add('meaning-front');add('meaning-reverse');}
    if(e.lang!=='en'&&e.pos==='noun'&&['der','die','das'].includes(e.article))add('article');
    if(confirmedPluralForms(e).length)add('plural');
    if(e.lang!=='en')for(const r of e.relations||[])if(r.verified&&r.preposition&&['Akkusativ','Dativ'].includes(r.case))add('prep',r.id);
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
export function readData(raw){
 if(!raw||typeof raw!=='object')throw Error('Ungültige Sicherung.');
 if(raw.version!==4&&raw.version!==5)return migrateLegacy(raw);
 if(!Array.isArray(raw.entries)||!Array.isArray(raw.cards)||!Array.isArray(raw.collections))throw Error('Ungültiges V4/V4.1-Dateiformat.');
 if(raw.entries.length>100000||raw.cards.length>400000)throw Error('Datei ist zu groß.');
 const data={...newData(),...raw,settings:{...defaultSettings(),...(raw.settings||{})}};
 data.entries=data.entries.filter(e=>e&&typeof e.id==='string'&&typeof e.lemma==='string').map(e=>{
  const originalPlural=Array.isArray(e.pluralForms)&&e.pluralForms.length?e.pluralForms:e.plural;
  const pluralForms=parsePluralForms(originalPlural);
  // Existing V4 records with a saved plural were user-saved and are treated as confirmed on migration.
  const verified=e.pluralVerified===true||(raw.version===4&&pluralForms.length>0&&e.pluralVerified!==false);
  return {...entryTemplate(e.lemma),...e,pluralForms,plural:pluralForms[0]||'',
    pluralVerified:verified,pluralStatus:e.pluralStatus&&e.pluralStatus!=='unknown'?e.pluralStatus:(verified?'verified':'unknown'),
    relations:Array.isArray(e.relations)?e.relations:[],collectionIds:Array.isArray(e.collectionIds)?e.collectionIds:[]};
 });
 data.version=5;
 data.cards=data.cards.filter(c=>c&&typeof c.id==='string'&&typeof c.entryId==='string'&&c.schedule);
 data.reviewLog=Array.isArray(data.reviewLog)?data.reviewLog:[];
 syncCards(data);return data;
}
export function updateEntry(data,id,changes){
 const e=data.entries.find(e=>e.id===id);if(!e)throw Error('Wort nicht gefunden.');
 const lemma=normalizeLemma(changes.lemma||e.lemma);
 if(data.entries.some(x=>x.id!==id&&x.lang===e.lang&&wordKey(x.lemma,x.lang)===wordKey(lemma,e.lang)))throw Error('Dieses Wort existiert bereits.');
 Object.assign(e,changes,{lemma,updatedAt:Date.now()});syncCards(data);return e;
}
export function deleteEntry(data,id){data.entries=data.entries.filter(e=>e.id!==id);data.cards=data.cards.filter(c=>c.entryId!==id);for(const col of data.collections)col.entryIds=(col.entryIds||[]).filter(x=>x!==id);}
export function addCollection(data,name){if(!clean(name))throw Error('Bitte einen Namen eingeben.');if(data.collections.some(c=>c.name.toLowerCase()===clean(name).toLowerCase()))throw Error('Diese Sammlung existiert schon.');const col={id:uid(),name:clean(name),description:'',createdAt:Date.now()};data.collections.push(col);return col;}
export function matchingCard(data,c,filter={}){const e=data.entries.find(e=>e.id===c.entryId);if(!e||c.suspended||c.archived)return false;
 if(filter.type&&filter.type!=='all'){
   const kind=filter.type==='meaning'?c.kind.startsWith('meaning'):c.kind===filter.type;
   if(!kind)return false;
 }
 if(filter.collection&&filter.collection!=='all'&&!(e.collectionIds||[]).includes(filter.collection))return false;
 return true;
}
export function dailyStats(data,at=Date.now(),filter={}) {
 const hour=data.settings.resetHour||0;const day=getDayKey(at,hour);
 const logs=data.reviewLog.filter(l=>l.cardId&&getDayKey(l.at,hour)===day);
 const graded=new Set(logs.map(l=>l.cardId));
 const introduced=new Set(data.cards.filter(c=>(c.lastIntroducedAt||c.introducedAt)&&getDayKey(c.lastIntroducedAt||c.introducedAt,hour)===day).map(c=>c.id));
 const entryDone=new Set(logs.map(l=>l.entryId).filter(Boolean));
 const eligible=data.cards.filter(c=>matchingCard(data,c,filter));
 const due=eligible.filter(c=>c.schedule?.reps>0&&c.schedule.dueAt<=at && (c.schedule.state==='relearning' || (!entryDone.has(c.entryId) && !graded.has(c.id))));
 const fresh=eligible.filter(c=>c.schedule?.reps===0&&c.schedule.dueAt<=at&&!entryDone.has(c.entryId));
 const totalDue=eligible.filter(c=>c.schedule?.reps>0&&c.schedule.dueAt<=at).length;
 const reviewRemaining=Math.max(0,data.settings.maxDaily-graded.size);
 const newRemaining=Math.max(0,data.settings.newDaily-introduced.size);
 return {day,graded,introduced,entryDone,due,fresh,totalDue,reviewRemaining,newRemaining,reviewedToday:graded.size};
}
function shuffle(arr,rng=Math.random){for(let i=arr.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];}return arr;}
export function buildQueue(data,filter={},at=Date.now(),rng=Math.random){
 const s=dailyStats(data,at,filter),queue=[],byEntry=new Set(s.entryDone);
 let capacity=s.reviewRemaining;
 const take=(cards,limit)=>{for(const c of shuffle([...cards],rng)){
   if(limit<=0)break;
   const retry=c.schedule.state==='relearning'&&s.graded.has(c.id);
   if(byEntry.has(c.entryId)&&!retry)continue;
   if(!retry&&capacity<=0)break;
   queue.push(c);byEntry.add(c.entryId);limit--;
   if(!retry)capacity--;
 }};
 // Relearning reviews return after their ten-minute step, even if the
 // day's maximum unique cards has already been reached.
 take(s.due.filter(c=>c.schedule.state==='relearning'&&s.graded.has(c.id)),Infinity);
 take(s.due.filter(c=>!(c.schedule.state==='relearning'&&s.graded.has(c.id))),Infinity);
 const permittedNew=s.fresh.filter(c=>s.introduced.has(c.id));
 take(permittedNew,Infinity);
 take(s.fresh.filter(c=>!s.introduced.has(c.id)),s.newRemaining);
 return queue;
}
export function recordGrade(data,cardId,grade,at=Date.now()){
 const card=data.cards.find(c=>c.id===cardId);if(!card)throw Error('Karte nicht gefunden.');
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
