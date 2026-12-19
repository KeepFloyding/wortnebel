import offline from './offline-dictionary.js';
import {normalizeLemma,articleFrom,parsePluralForms} from './model.js';
const tidy=s=>String(s||'').replace(/<!--[^]*?-->/g,'').replace(/<ref\b[^>]*>[^]*?<\/ref>/gi,'').replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g,'$2').replace(/\[\[([^\]]+)\]\]/g,'$1').replace(/<[^>]*>/g,'').replace(/'{2,5}/g,'').replace(/\s*\[[\d,–\s-]+\]/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const stripTemplates=s=>{let out=s;for(let i=0;i<10;i++){const prev=out;out=out.replace(/\{\{[^{}]*\}\}/g,'');if(out===prev)break;}return tidy(out).replace(/^[\s:;,*-]+|[\s;,*-]+$/g,'');};
function parseGerman(raw){
 const text=String(raw||'');const head=text.match(/^==\s*[^\n]*\{\{Sprache\|Deutsch\}\}[^\n]*==\s*$/m);if(!head)return null;
 const rest=text.slice(head.index+head[0].length);const next=rest.search(/^==[^=][^\n]*==\s*$/m);const body=next>=0?rest.slice(0,next):rest;
 const sections={Bedeutungen:[],Synonyme:[],Gegenwörter:[],Beispiele:[]};let current='';
 for(const line of body.split(/\r?\n/)){
   const m=/^\s*\{\{(Bedeutungen|Synonyme|Gegenwörter|Beispiele)\}\}/.exec(line)||/^\s*=+\s*(Bedeutungen|Synonyme|Gegenwörter|Beispiele)\s*=+/.exec(line);
   if(m){current=m[1];continue;}
   if(/^\s*\{\{[A-ZÄÖÜ]/.test(line)||/^\s*===/.test(line)){current='';continue;}
   if(current&&/^\s*:+/.test(line)){const value=stripTemplates(line.replace(/^\s*:+\s*/,''));if(value.length>2)sections[current].push(value);}
 }
 const genus=/\|\s*Genus\s*=\s*([mfn])\b/i.exec(body)?.[1]||/\{\{Wortart\|Substantiv\|Deutsch\}\}[^\n]{0,80}\{\{([mfn])\}\}/i.exec(body)?.[1];
 const article=({m:'der',f:'die',n:'das'})[genus]||'';
 // Capture explicitly listed nominative forms; no morphological guesses.
 const pluralFields=[...body.matchAll(/\|\s*Nominativ Plural(?:\s*[234])?\s*=\s*([^\n|}]+)/gi)].map(x=>stripTemplates(x[1]));
 const pluralForms=parsePluralForms(pluralFields);
 const hasPluralParameter=/\|\s*Nominativ Plural(?:\s*[234])?\s*=/i.test(body);
 const noPlural=hasPluralParameter&&pluralForms.length===0&&pluralFields.some(x=>/^(?:[—–-]|kein plural|ohne plural)$/i.test(x));
 const pluralStatus=pluralForms.length?'verified':noPlural?'none':'unknown';
 const translation=/\{\{Ü\|en\|([^}|]+)[^}]*\}\}/i.exec(body)?.[1]?.trim()||'';
 const pos=/\{\{Wortart\|([^|}]+)\|Deutsch\}\}/.exec(body)?.[1]||'';
 const posMap={'Substantiv':'noun','Verb':'verb','Adjektiv':'adjective','Adverb':'adverb'};
 const examples=sections.Beispiele.slice(0,3).map(value=>value.slice(0,300));
 return {meaning:sections.Bedeutungen[0]?.slice(0,260)||'',synonyms:sections.Synonyme.slice(0,2).join('; ').slice(0,240),antonyms:sections.Gegenwörter.slice(0,2).join('; ').slice(0,240),example:examples[0]||'',examples,article,plural:pluralForms[0]||'',pluralForms,pluralStatus,pluralVerified:pluralStatus==='verified',pluralSource:'Wiktionary · Nominativ Plural',translation,pos:posMap[pos]||'',source:'Wiktionary',confidence:'Wiktionary · bitte prüfen'};
}
const localEntry=q=>{
 const k=normalizeLemma(q).toLocaleLowerCase('de-DE').replace(/^sich\s+/,'').replace(/\s+sein$/,'');
 const found=Object.entries(offline).find(([key])=>normalizeLemma(key).toLocaleLowerCase('de-DE').replace(/^sich\s+/,'').replace(/\s+sein$/,'')===k);
 return found?{...found[1],examples:[found[1].example||'','',''],source:'Wortnebel (offline)',confidence:'Lokaler Eintrag · bitte prüfen'}:null;
};
export const lookupResponseIsCurrent=(request,current,dialogOpen,currentWord,requestedWord)=>request===current&&dialogOpen&&currentWord===requestedWord;
export async function lookupVocabulary(word,{consent=false,lang='de'}={}){
 if(lang!=='de')return {result:null,notice:'Englische Wörter bitte manuell ergänzen.'};
 const query=normalizeLemma(word), local=localEntry(word)||{}, explicitArticle=articleFrom(word);
 const result={...local};if(explicitArticle)result.article=explicitArticle;
 if(!consent)return {result:Object.keys(result).length?result:null,notice:'Online-Suche ist deaktiviert. Offline-Einträge sind verfügbar.'};
 let notice='Wiktionary nicht erreichbar; lokale Einträge (falls vorhanden) angezeigt.';
 for(const title of [...new Set([query,query.replace(/^sich\s+/i,''),query.charAt(0).toUpperCase()+query.slice(1)].filter(Boolean))]){
   try{
     const url=new URL('https://de.wiktionary.org/w/api.php');url.search=new URLSearchParams({action:'parse',page:title,prop:'wikitext',format:'json',origin:'*',formatversion:'2'}).toString();
     const res=await fetch(url,{signal:AbortSignal.timeout(7000)});if(!res.ok)continue;
     const payload=await res.json(),parsed=parseGerman(payload.parse?.wikitext);
     if(parsed&&Object.values(parsed).some(Boolean)){
       Object.assign(result,Object.fromEntries(Object.entries(parsed).filter(([k,v])=>!!v)));
       if(explicitArticle)result.article=explicitArticle;
       result.source=`Wiktionary: ${title}`;if(parsed.pluralStatus==='verified'||parsed.pluralStatus==='none')result.pluralSource=`https://de.wiktionary.org/wiki/${encodeURIComponent(title)}`;notice='Wiktionary-Vorschläge geladen. Bitte die Grammatik prüfen.';break;
     }
   }catch(e){notice=`Wörterbuch nicht verfügbar: ${e.message}`;break;}
 }
 if(!result.translation&&query.length<100){
   try{const url=new URL('https://api.mymemory.translated.net/get');url.search=new URLSearchParams({q:query,langpair:'de|en'}).toString();const r=await fetch(url,{signal:AbortSignal.timeout(5000)}),j=await r.json();const t=String(j.responseData?.translatedText||'').trim();if(j.responseStatus===200&&t&&!/MYMEMORY WARNING/i.test(t))result.translation=t;
   }catch(e){/* Always allow manual entry. */}
 }
 // Verb+preposition+case is deliberately NOT inferred from ambiguous wikitext.
 // The form allows user-confirmed relationships, including those imported from backups.
 return {result:Object.keys(result).length?result:null,notice};
}
