/** Standalone, additive, vocabulary-only JSON v1 format. No scheduling data accepted. */
import {addEntry,addCollection,normalizeLemma,syncCards,parsePluralForms,VALID_PREPOSITIONS,PREPOSITION_CASES} from './model.js';
export const VOCABULARY_FORMAT='wortnebel-vocabulary';
export const VOCABULARY_VERSION=1;
const POS=new Set(['noun','verb','adjective','adverb','other']);
const str=(v,max=4000)=>typeof v==='string'?v.trim().slice(0,max):'';
const words=v=>Array.isArray(v)?v.filter(x=>typeof x==='string').map(x=>str(x,200)).filter(Boolean).slice(0,40):typeof v==='string'?v.split(/[;,]/).map(x=>str(x,200)).filter(Boolean):[];
const key=(word)=>normalizeLemma(word).toLocaleLowerCase('de-DE');
const ROOT_FIELDS=new Set(['format','version','collection','entries']);
const ENTRY_FIELDS=new Set(['word','partOfSpeech','article','plural','pluralVerified','pluralSource','meaning','translation','example','examples','synonyms','antonyms','prepositions','source','confidence']);
const RELATION_FIELDS=new Set(['preposition','case','context','example','verified','source']);
export function validateVocabularyList(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.format!==VOCABULARY_FORMAT||raw.version!==VOCABULARY_VERSION||!Array.isArray(raw.entries))throw Error('Ungültige Wortliste: Erwartet wird wortnebel-vocabulary, Version 1.');
 if(Object.keys(raw).some(k=>!ROOT_FIELDS.has(k)))throw Error('Wortliste enthält nicht unterstützte Felder.');
 if(raw.entries.length===0||raw.entries.length>1500)throw Error('Eine Wortliste muss 1 bis 1500 Wörter enthalten.');
 const collection=str(raw.collection,100)||'Importierte Wörter';const entries=[],errors=[],seen=new Set();
 raw.entries.forEach((item,i)=>{
  const row=i+1;
  if(!item||typeof item!=='object'||Array.isArray(item)){errors.push(`Zeile ${row}: Kein gültiges Wortobjekt.`);return;}
  if(Object.keys(item).some(k=>!ENTRY_FIELDS.has(k))){errors.push(`Zeile ${row}: Nicht unterstützte Felder (z. B. Zeitpläne/IDs).`);return;}
  const original=str(item.word,150),lemma=normalizeLemma(original),pos=str(item.partOfSpeech,30);
  if(!original||!lemma){errors.push(`Zeile ${row}: Wort fehlt.`);return;}
  if(!POS.has(pos)){errors.push(`Zeile ${row}: Wortart für ${lemma} ungültig.`);return;}
  const duplicate=key(lemma);if(seen.has(duplicate)){errors.push(`Zeile ${row}: ${lemma} steht mehrfach in der Datei.`);return;}seen.add(duplicate);
  const article=str(item.article,10).toLowerCase()||(/^(der|die|das)\s+/i.exec(original)?.[1]||'').toLowerCase();
  if(article&&!['der','die','das'].includes(article)){errors.push(`Zeile ${row}: Ungültiger Artikel bei ${lemma}.`);return;}
  if(article&&pos!=='noun'){errors.push(`Zeile ${row}: Artikel nur für Nomen (${lemma}).`);return;}
  const plural=Array.isArray(item.plural)?parsePluralForms(item.plural):parsePluralForms(str(item.plural,300));
  if(plural.length&&pos!=='noun'){errors.push(`Zeile ${row}: Plural nur für Nomen (${lemma}).`);return;}
  if(plural.length&&!article){errors.push(`Zeile ${row}: Bitte Artikel für Plural von ${lemma} ergänzen.`);return;}
  const relations=[];let invalid=false;
  if(item.prepositions!=null&&!Array.isArray(item.prepositions)){errors.push(`Zeile ${row}: prepositions muss eine Liste sein.`);return;}
  for(const [j,r] of (item.prepositions||[]).entries()){
   const prep=str(r?.preposition,50).toLowerCase(),cas=str(r?.case,30);
   if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).some(k=>!RELATION_FIELDS.has(k))){errors.push(`Zeile ${row}: Ungültige Zusatzfelder in der Präpositionsverbindung.`);invalid=true;break;}
   if(pos!=='verb'||!VALID_PREPOSITIONS.has(prep)||!(PREPOSITION_CASES[prep]||[]).includes(cas)){
    errors.push(`Zeile ${row}: Ungültige Präposition/Kasus bei ${lemma} (Verbindung ${j+1}).`);invalid=true;break;
   }
   if(relations.some(x=>x.preposition===prep&&x.case===cas))continue;
   relations.push({preposition:prep,case:cas,context:str(r.context,200),example:str(r.example,500),verified:r.verified===true,source:str(r.source,250)||'Importierte Wortliste'});
  }
  if(invalid) return;
  if(relations.length>1&&relations.some(r=>!r.context&&!r.example)){errors.push(`Zeile ${row}: Mehrdeutige Präpositionen bei ${lemma} brauchen Kontexthinweise.`);return;}
  const legacyExample=str(item.example,4000);
  if(item.examples!==undefined&&(!Array.isArray(item.examples)||item.examples.length>3||item.examples.some(x=>x!==null&&typeof x!=='string'))){errors.push(`Zeile ${row}: examples muss eine Liste aus höchstens drei Texten sein.`);return;}
  const examples=Array.from({length:3},(_,i)=>str(item.examples?.[i],4000));
  if(item.examples!==undefined&&legacyExample&&examples[0]&&legacyExample!==examples[0]){errors.push(`Zeile ${row}: Der alte Beispielsatz und Satz 1 widersprechen sich.`);return;}
  if(!examples[0]&&legacyExample)examples[0]=legacyExample;
  entries.push({lemma,lang:'de',pos,article,plural:plural[0]||'',pluralForms:plural,pluralVerified:plural.length>0&&item.pluralVerified!==false,
   pluralStatus:plural.length&&item.pluralVerified!==false?'verified':'unknown',pluralSource:str(item.pluralSource,250)||'Wortliste',
   meaning:str(item.meaning),translation:str(item.translation),example:examples[0],examples,synonyms:words(item.synonyms).join('; '),antonyms:words(item.antonyms).join('; '),
   relations,source:str(item.source,250)||'Wortliste',confidence:str(item.confidence,250)||'Importierte Angaben bitte überprüfen'});
 });
 if(errors.length)throw Error(`Import enthält ${errors.length} Fehler: ${errors.slice(0,8).join(' | ')}${errors.length>8?' …':''}`);
 return {collection,entries};
}
export function importAnalysis(data,raw){
 const list=validateVocabularyList(raw),existing=new Map(data.entries.filter(e=>e.lang==='de').map(e=>[key(e.lemma),e]));
 const duplicates=list.entries.filter(e=>existing.has(key(e.lemma)));
 const conflicts=duplicates.filter(e=>existing.get(key(e.lemma)).pos&&e.pos&&existing.get(key(e.lemma)).pos!==e.pos);
 return {list,duplicates,conflicts,newCount:list.entries.length-duplicates.length,duplicateCount:duplicates.length};
}
/** Skips or fills only missing fields on preexisting entries, preserving card IDs/schedules. */
export function mergeVocabulary(data,raw,mode='skip'){
 if(!['skip','fill'].includes(mode))throw Error('Ungültige Importoption.');
 const {list,newCount,duplicateCount,conflicts}=importAnalysis(data,raw);
 if(conflicts.length)throw Error('Identische Schreibweise mit anderer Wortart: '+conflicts.slice(0,5).map(e=>e.lemma).join(', ')+'. Bitte getrennt prüfen.');
 let collection=data.collections.find(c=>c.name.toLocaleLowerCase('de-DE')===list.collection.toLocaleLowerCase('de-DE'));
 if(!collection)collection=addCollection(data,list.collection);
 let added=0,merged=0,skipped=0;
 for(const row of list.entries){
  let target=data.entries.find(e=>e.lang==='de'&&key(e.lemma)===key(row.lemma));
  if(!target){target=addEntry(data,{...row,collectionIds:[collection.id]});added++;continue;}
  if(!target.collectionIds.includes(collection.id))target.collectionIds.push(collection.id);
  if(mode==='skip'){skipped++;continue;}
  for(const field of ['pos','article','meaning','translation','synonyms','antonyms','source','confidence'])if(!target[field]&&row[field])target[field]=row[field];
  if(!Array.isArray(target.examples))target.examples=[target.example||'','',''];
  for(let i=0;i<3;i++)if(!target.examples[i]&&row.examples[i])target.examples[i]=row.examples[i];
  target.example=target.examples[0];
  if(!target.pluralVerified&&row.pluralVerified){target.plural=row.plural;target.pluralForms=row.pluralForms;target.pluralVerified=true;target.pluralStatus='verified';target.pluralSource=row.pluralSource;}
  for(const r of row.relations){if(!target.relations.some(x=>x.preposition===r.preposition&&x.case===r.case)){
   target.relations.push({...r,id:globalThis.crypto?.randomUUID?.()||'rel-'+Math.random().toString(36).slice(2)});
  }}
  target.updatedAt=Date.now();merged++;
 }
 syncCards(data);
 return {added,merged,skipped,duplicateCount,newCount,collectionId:collection.id};
}
