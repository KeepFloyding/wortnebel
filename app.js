import {KEY,LEGACY_KEY,newData,readData,syncCards,addEntry,updateEntry,deleteEntry,addCollection,extractPrep,articleFrom,normalizeLemma,dailyStats,buildQueue,recordGrade,clozeForRelation,getDayKey,parsePluralForms,confirmedPluralForms} from './model.js';
import {emptySchedule,previewIntervals,intervalLabel,FSRS_VERSION} from './scheduler.js';
import {lookupVocabulary} from './dictionary.js';
const $=q=>document.querySelector(q);
const H=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const now=()=>Date.now();
const uid=()=>globalThis.crypto?.randomUUID?.()||`r${now()}${Math.random()}`;
let data,view='home',filter={type:'all',collection:'all'},search='',wordType='all',collectionFilter='all',session=null,editing=null,lookupTimer=null,lookupCounter=0,toastTimeout=null;
function persist(){try{localStorage.setItem(KEY,JSON.stringify(data));}catch(e){alert('Lokales Speichern nicht möglich. Bitte eine JSON-Sicherung exportieren. '+e.message);}}
function load(){try{
 const v4=localStorage.getItem(KEY);if(v4)return readData(JSON.parse(v4));
 const old=localStorage.getItem(LEGACY_KEY);if(old){localStorage.setItem('wordnest-v4-legacy-safety',old);const migrated=readData(JSON.parse(old));localStorage.setItem(KEY,JSON.stringify(migrated));return migrated;}
 }catch(e){console.warn('Wortnebel Migration',e);alert('Deine alten Daten konnten nicht automatisch migriert werden. Bitte importiere die JSON-Sicherung.');}
 return newData();}
data=load();
function toast(message){clearTimeout(toastTimeout);const el=$('#toast');el.textContent=message;el.classList.add('show');toastTimeout=setTimeout(()=>el.classList.remove('show'),4000);}
function route(next){view=next;session=null;render();window.scrollTo({top:0,behavior:'instant'});}
const nav=[['home','⌂','Start'],['words','◈','Wörter'],['collections','▦','Sammlungen'],['settings','⚙','Einstellungen']];
function navHtml(){return nav.map(([id,ico,label])=>`<button class="nav-item ${view===id?'active':''}" data-action="nav" data-id="${id}"><span class="nav-emoji" aria-hidden="true">${ico}</span><span>${label}</span></button>`).join('');}
function header(kicker,title,description='',extra=''){return `<header class="topline"><div><div class="eyebrow">${kicker}</div><h1 class="h1">${title}</h1>${description?`<p class="lead">${description}</p>`:''}</div>${extra}</header>`;}
function typeLabel(kind){return kind==='meaning-front'||kind==='meaning-reverse'?'Bedeutung':kind==='article'?'Artikel':kind==='plural'?'Pluralformen':'Präpositionen';}
function typeBadge(kind){return `<span class="chip">${typeLabel(kind)}</span>`;}
function cardCounts(){return {words:data.entries.filter(e=>e.lang==='de').length,english:data.entries.filter(e=>e.lang==='en').length,cards:data.cards.filter(c=>!c.suspended&&!c.archived).length};}
function filteredCards(type='all',collection='all'){return data.cards.filter(c=>{const e=data.entries.find(x=>x.id===c.entryId);return e&&!c.archived&&!c.suspended&&(type==='all'||(type==='meaning'?c.kind.startsWith('meaning'):c.kind===type))&&(collection==='all'||e.collectionIds.includes(collection));});}
function collectionOptions(value='all'){return `<option value="all">Alle Sammlungen</option>`+data.collections.map(c=>`<option value="${H(c.id)}" ${c.id===value?'selected':''}>${H(c.name)}</option>`).join('');}
function homeView(){
 const s=dailyStats(data,now(),filter),totalPossible=buildQueue(data,filter).length;
 const due=Math.min(s.due.length,s.reviewRemaining),fresh=Math.min(s.fresh.length,s.newRemaining,Math.max(0,s.reviewRemaining-due));
 const max=data.settings.maxDaily,completed=s.reviewedToday;
 const collections=data.collections.slice(0,4);
 return header('DEIN TÄGLICHER LERNPLATZ','<span class="home-brand"><img src="./icon.svg" alt="" width="46" height="46"><span>Wortnebel</span></span>','Wort für Wort. Jeden Tag ein bisschen besser.')+`
 <section class="grid" aria-label="Tagesübersicht">
  <div class="stat"><span class="stat-num">${s.totalDue}</span><div class="stat-name">Karten fällig</div></div>
  <div class="stat"><span class="stat-num">${fresh}</span><div class="stat-name">Neue Karten möglich</div></div>
  <div class="stat"><span class="stat-num">${completed}<span style="font-size:19px;color:#9bad9c">/${max}</span></span><div class="stat-name">Heute gelernt</div></div>
 </section>
 <div style="height:18px"></div>
 <section class="hero"><div><div class="eyebrow">HEUTE LERNEN</div><h2>${totalPossible>0?`${totalPossible} Übungen warten auf dich.`:'Du bist für heute auf dem Laufenden.'}</h2><p>${totalPossible>0?'Wortnebel wählt passende Karten und mischt sie für dich.':'Die nächsten Karten erscheinen, sobald sie wieder fällig sind.'}</p><button class="btn light big" data-action="start-review" ${totalPossible?'':'disabled'}>Jetzt lernen <span aria-hidden="true">→</span></button></div><div class="hero-mist" aria-hidden="true"><span></span><span></span><span></span></div></section>
 <div class="section-heading"><h2 class="section-title">Lernen eingrenzen</h2><span class="soft tiny">Optional</span></div>
 <div class="filter-card"><div class="filters">
  <div class="field"><label for="filter-type">Übungstyp</label><select class="select" id="filter-type"><option value="all">Alle Übungstypen</option><option value="meaning" ${filter.type==='meaning'?'selected':''}>Bedeutungen</option><option value="article" ${filter.type==='article'?'selected':''}>Artikel</option><option value="prep" ${filter.type==='prep'?'selected':''}>Präpositionen</option><option value="plural" ${filter.type==='plural'?'selected':''}>Pluralformen</option></select></div>
  <div class="field"><label for="filter-collection">Sammlung</label><select class="select" id="filter-collection">${collectionOptions(filter.collection)}</select></div>
 </div><p class="help" style="margin-bottom:0">Die Wiederholung bleibt für jede Karte gleich – auch wenn du nach einer Sammlung filterst.</p></div>
 <div class="section-heading"><h2 class="section-title">Dein Wortschatz</h2><button class="btn sm" data-action="new-entry">+ Neues Wort</button></div>
 <section class="grid"><div class="stat"><span class="stat-num">${cardCounts().words}</span><div class="stat-name">Deutsche Wörter</div></div><div class="stat"><span class="stat-num">${cardCounts().cards}</span><div class="stat-name">Aktive Übungen</div></div><div class="stat"><span class="stat-num">${data.collections.length}</span><div class="stat-name">Sammlungen</div></div></section>
 ${data.entries.length===0?`<div class="card" style="margin-top:22px"><div class="empty"><strong>Dein Wortgarten ist noch leer.</strong>Füge ein Wort hinzu oder importiere deine alte Sicherung.<p><button class="btn primary" data-action="new-entry">Erstes Wort hinzufügen</button></p></div></div>`:''}
 ${collections.length?`<div class="section-heading"><h2 class="section-title">Sammlungen</h2><button class="btn sm" data-action="nav" data-id="collections">Alle ansehen →</button></div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">${collections.map(c=>`<div class="collection-card"><div class="item-title">${H(c.name)}</div><p class="item-sub">${data.entries.filter(e=>e.collectionIds.includes(c.id)).length} Wörter</p><button class="btn sm" data-action="review-collection" data-id="${H(c.id)}">Lernen →</button></div>`).join('')}</div>`:''}
 `;
}
function wordList(){
 const term=search.toLocaleLowerCase('de-DE').trim(),filtered=data.entries.filter(e=>(wordType==='all'||e.pos===wordType||(wordType==='en'&&e.lang==='en'))&&(collectionFilter==='all'||e.collectionIds.includes(collectionFilter))&&[e.lemma,e.meaning,e.translation,e.article,e.synonyms].join(' ').toLocaleLowerCase('de-DE').includes(term));
 return `<div class="card">${filtered.length?filtered.sort((a,b)=>a.lemma.localeCompare(b.lemma,'de')).slice(0,500).map(e=>{
 const all=data.cards.filter(c=>c.entryId===e.id&&!c.archived);const active=all.filter(c=>!c.suspended).length;
 return `<div class="list-row"><div class="grow"><div class="item-title">${e.article?H(e.article)+' ':''}${H(e.lemma)} ${e.lang==='en'?'<span class="pill amber">EN · Bestand</span>':''}</div><div class="item-sub">${H(e.meaning||e.translation||'Bedeutung ergänzen')} · ${active} Übungen</div></div><div class="item-actions"><button class="icon-btn" data-action="edit-entry" data-id="${H(e.id)}" aria-label="${H(e.lemma)} bearbeiten">✎</button></div></div>`;
 }).join(''):'<div class="empty"><strong>Keine Wörter gefunden.</strong>Suchbegriff oder Filter anpassen.</div>'}${filtered.length>500?'<p class="soft tiny">Es werden die ersten 500 Wörter angezeigt.</p>':''}</div>`;
}
function wordsView(){return header('DEIN WORTSCHATZ','Wörter','Ein Wort, viele Möglichkeiten.',`<button class="btn primary" data-action="new-entry">+ Wort hinzufügen</button>`)+`
 <div class="word-filterbar" style="margin-bottom:18px"><input id="word-search" class="input" placeholder="Wort oder Bedeutung suchen …" value="${H(search)}" aria-label="Wörter suchen"><select id="word-pos" class="select" aria-label="Wortart"><option value="all">Alle Wortarten</option>${[['noun','Nomen'],['verb','Verben'],['adjective','Adjektive'],['adverb','Adverbien'],['en','English']].map(([key,label])=>`<option value="${key}" ${wordType===key?'selected':''}>${label}</option>`).join('')}</select><select id="word-col" class="select" aria-label="Sammlung wählen">${collectionOptions(collectionFilter)}</select></div>
 <div id="word-list">${wordList()}</div>`;}
function collectionsView(){return header('ORDNUNG FÜR DEIN WISSEN','Sammlungen','Thematische Listen – ohne doppelte Karten.',`<button class="btn primary" data-action="new-collection">+ Sammlung</button>`)+`
 <div class="card">${data.collections.length?data.collections.map(c=>{
  const count=data.entries.filter(e=>e.collectionIds.includes(c.id)).length;
  return `<div class="list-row"><div class="grow"><div class="item-title">${H(c.name)}</div><div class="item-sub">${count} Wörter · Eine Karte, ein Lernstand</div></div><div class="item-actions"><button class="btn sm" data-action="review-collection" data-id="${H(c.id)}">Lernen</button><button class="icon-btn" data-action="edit-collection" data-id="${H(c.id)}" aria-label="Sammlung bearbeiten">✎</button></div></div>`;
 }).join(''):'<div class="empty"><strong>Noch keine Sammlungen.</strong>Du kannst alle Wörter auch ohne Sammlungen lernen.</div>'}</div>
 <p class="help" style="margin-top:18px">Eine Sammlung ist nur ein Filter. Löscht du eine Sammlung, bleiben alle darin enthaltenen Wörter erhalten.</p>`;}
function settingInput(id,label,help,value,min,max,step=1){return `<div class="setting-row"><div><h3>${label}</h3><p>${help}</p></div><input class="input" id="${id}" type="number" min="${min}" max="${max}" step="${step}" value="${H(value)}" aria-label="${label}"></div>`;}
function settingsView(){const s=data.settings;return header('DEIN LERNRHYTHMUS','Einstellungen','Weniger Wiederholungen, die mehr bringen.')+`
 <section class="card"><h2 class="h2">Tägliches Lernen</h2>
 ${settingInput('set-retention','Ziel-Erinnerungsquote (%)','90 % ist ein guter Ausgangspunkt. Höhere Werte bedeuten mehr Wiederholungen.',Math.round(s.retention*100),80,95)}
 ${settingInput('set-maxDaily','Karten pro Tag','Maximale Zahl unterschiedlicher Übungen, ohne kurze Wiederholungsversuche.',s.maxDaily,5,300)}
 ${settingInput('set-newDaily','Neue Karten pro Tag','Ein neues Wort kann mehrere Übungen erzeugen. Hier zählen die Übungen.',s.newDaily,0,100)}
 ${settingInput('set-maxInterval','Größter Abstand (Tage)','Die maximale Zeit bis zur nächsten Wiederholung.',s.maxInterval,30,36500)}
 ${settingInput('set-resetHour','Tageswechsel (Uhrzeit)','Standard: 04:00 Uhr in deiner lokalen Zeitzone.',s.resetHour,0,23)}
 <button class="btn primary" data-action="save-settings" style="margin-top:22px">Einstellungen speichern</button>
 </section>
 <div class="section-heading"><h2 class="section-title">Wörterbuch</h2></div>
 <section class="card"><label class="checkline"><input type="checkbox" id="set-consent" ${s.lookupConsent?'checked':''}> Online-Suche bei Wiktionary und MyMemory erlauben</label><p class="help">Nur bei Zustimmung werden Wörter an externe Dienste übertragen. Gespeicherte Wörter sind offline lernbar. Verb-Präpositionen müssen weiterhin überprüft werden.</p></section>
 <div class="section-heading"><h2 class="section-title">Sicherung & Daten</h2></div>
 <section class="card"><div class="row wrap"><button class="btn primary" data-action="export">JSON exportieren</button><button class="btn" data-action="import">JSON importieren</button></div><p class="help">Import ersetzt die lokale Sammlung. Vor jedem Import wird nach Möglichkeit eine zusätzliche Sicherung gespeichert. Für mehrere Geräte ist eine manuelle JSON-Übertragung nötig.</p></section>
 <div class="section-heading"><h2 class="section-title">Über den Lernplan</h2></div>
 <section class="card"><p class="help"><strong>${FSRS_VERSION}:</strong> Wortnebel verwendet eine lokal eingebettete Implementierung der veröffentlichten FSRS-5-Formeln mit Standardparametern. Dies ist keine trainierte persönliche Anki-/FSRS-7-Instanz. Frühere V2-Schätzungen in der separat bereitgestellten V4.1-Sicherung wurden zurückgesetzt und archiviert.</p><p class="help">Neu oder vergessen? Die nächste Wiederholung kann bereits in zehn Minuten liegen. Eine bewertete Karte wird im selben Tageszähler nur einmal gezählt.</p>${data.migrationReport?.length?`<details><summary>Migrationsbericht (${data.migrationReport.length})</summary><div class="notice">${data.migrationReport.map(t=>H(t)).join('<br>')}</div></details>`:''}</section>
 `;}
function studyView(){if(!session)return homeView();const total=session.queue.length,index=session.index;
 if(index>=total)return finishedView();
 const c=data.cards.find(c=>c.id===session.queue[index]);const e=data.entries.find(e=>e.id===c?.entryId);if(!c||!e)return `<p>Diese Karte wurde nicht gefunden.</p><button class="btn" data-action="stop-review">Zurück</button>`;
 const rel=(e.relations||[]).find(r=>r.id===c.relationId);
 let prompt='',answer='',hint='',more='';
 if(c.kind==='meaning-front'){prompt=e.lemma;answer=e.meaning;more=e.lang==='en'?e.translation:e.translation;}
 if(c.kind==='meaning-reverse'){prompt=e.meaning;answer=(e.article?e.article+' ':'')+e.lemma;more=e.translation;}
 if(c.kind==='article'){prompt=e.lemma;answer=e.article;more=e.translation;}
 if(c.kind==='prep'){prompt=e.lemma;answer=rel?`${rel.preposition} + ${rel.case}`:'–';hint=rel?clozeForRelation(rel):'';}
 if(c.kind==='plural'){prompt=e.singularWithArticle||(e.article+' '+e.lemma);answer=confirmedPluralForms(e).map(x=>'die '+x).join(' / ');more=e.translation;}
 const reviewCount=index+1;
 const scheduler=c.schedule||emptySchedule(),labels=previewIntervals(scheduler,data.settings);
 return `<section class="review-container"><div class="topline" style="margin-bottom:13px"><div><div class="eyebrow">${H(typeLabel(c.kind))}</div><div class="soft tiny" style="margin-top:6px">Karte ${reviewCount} von ${total}${scheduler.reps===0?' · Neu':''}</div></div><button class="btn sm" data-action="stop-review">✕ Beenden</button></div>
 <div class="progress" style="margin-bottom:25px"><div style="width:${Math.round(index/Math.max(1,total)*100)}%"></div></div>
 <div class="review-card"><div class="review-type">${c.kind==='article'?'Welcher Artikel?':c.kind==='plural'?'Wie lautet der Plural?':c.kind==='prep'?'Präposition und Kasus?':c.kind==='meaning-reverse'?'Welches Wort passt?':'Was bedeutet das?'}</div><div class="review-term">${H(prompt)}</div>${hint?`<div class="review-explain">${H(hint)}</div>`:''}
 ${session.revealed?`<div class="review-answer"><div style="font-size:12px;color:#69846f;margin-bottom:7px">ANTWORT</div><strong style="font-size:24px">${H(answer)}</strong></div>${(c.kind==='meaning-front'||c.kind==='article')&&e.article?`<div class="soft">${H(e.article)} ${H(e.lemma)}</div>`:''}${more&&c.kind!=='prep'?`<div class="review-explain">Englisch: ${H(more)}</div>`:''}${e.example||rel?.example?`<div class="review-explain" style="font-style:italic">${H(rel?.example||e.example)}</div>`:''}${(e.synonyms||e.antonyms)&&c.kind.startsWith('meaning')?`<details><summary>Weitere Details</summary><div class="tiny soft">${e.synonyms?`Synonyme: ${H(e.synonyms)}<br>`:''}${e.antonyms?`Antonyme: ${H(e.antonyms)}`:''}</div></details>`:''}`:`<button class="btn primary big" data-action="reveal">Antwort zeigen</button>`}
 </div>
 ${session.revealed?`<div style="text-align:center;margin:18px 0 10px" class="soft tiny">Wie gut konntest du dich erinnern?</div><div class="ratings">${[['again','Nochmal'],['hard','Schwer'],['good','Gut'],['easy','Einfach']].map(([g,label])=>`<button class="rating ${g}" data-action="grade" data-grade="${g}">${label}<small>${H(intervalLabel(labels[g]))}</small></button>`).join('')}</div>`:'<p class="help" style="text-align:center">Bewerte erst, nachdem du die Antwort aufgedeckt hast.</p>'}
 <div class="row between"><button class="btn ghost sm" data-action="edit-entry" data-id="${H(e.id)}">✎ Wort bearbeiten</button><button class="btn ghost sm" data-action="toggle-suspend" data-id="${H(c.id)}">Karte aussetzen</button></div></section>`;}
function finishedView(){const remaining=dailyStats(data,now(),session.filter).totalDue;
 const upcoming=data.cards.filter(c=>!c.suspended&&!c.archived&&c.schedule.reps>0&&c.schedule.dueAt>now())
  .sort((a,b)=>a.schedule.dueAt-b.schedule.dueAt).slice(0,3);
 const dateStr=t=>new Intl.DateTimeFormat('de-CH',{day:'2-digit',month:'short'}).format(new Date(t));
 const next=upcoming.length?`<div style="margin:20px auto;text-align:left;max-width:340px"><div class="eyebrow" style="margin-bottom:9px">NÄCHSTE WIEDERHOLUNGEN</div>${upcoming.map(c=>`<div class="list-row"><span class="tiny">${H(data.entries.find(e=>e.id===c.entryId)?.lemma||'Wort')}</span><span class="soft tiny">${dateStr(c.schedule.dueAt)}</span></div>`).join('')}</div>`:'';
 return `<div class="review-container">${header('DEINE HEUTIGE ETAPPE','Gut gemacht!','Du hast deine Auswahl für heute bearbeitet.')}<div class="card" style="text-align:center"><div style="font-size:60px">✿</div><div class="stat-num">${session.done}</div><p class="soft">Bewertete Karten in dieser Runde</p><p class="help">${session.newDone} davon waren neue Übungen. ${remaining} bereits gelernte Karten sind noch fällig (einschließlich zurückgestellter Übungen).</p>${next}<div class="row wrap" style="justify-content:center"><button class="btn primary" data-action="stop-review">Zur Startseite</button><button class="btn" data-action="restart-review">Weitere fällige Karten</button></div></div></div>`;
}
function render(){const content=view==='home'?homeView():view==='words'?wordsView():view==='collections'?collectionsView():view==='settings'?settingsView():view==='study'?studyView():homeView();$('#main').innerHTML=content;$('#desktop-nav').innerHTML=navHtml();$('#mobile-nav').innerHTML=navHtml();}
function startReview(){const queue=buildQueue(data,filter,now());if(!queue.length){toast('Keine weiteren Karten im heutigen Lernplan.');render();return;}
 // Introducing a new card is a persistent event, so re-opening an unfinished session won't bypass new-card limits.
 for(const c of queue)if(c.schedule.reps===0){if(!c.introducedAt)c.introducedAt=now();c.lastIntroducedAt=now();}
 session={queue:queue.map(c=>c.id),index:0,filter:{...filter},revealed:false,done:0,newDone:0};view='study';persist();render();}
function grade(grade){if(!session||!session.revealed||session.busy)return;session.busy=true;
 try{const c=data.cards.find(c=>c.id===session.queue[session.index]);if(!c)return;
 const result=recordGrade(data,c.id,grade,now());session.done++;if(result.wasNew)session.newDone++;session.index++;session.revealed=false;persist();render();}finally{session.busy=false;}}
function download(name,text,mime='application/json'){const blob=new Blob([text],{type:mime});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2500);}
function exportBackup(){download('Wortnebel_Sicherung_'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(data,null,2));toast('Sicherung heruntergeladen.');}
function openDialog(body){$('#dialog-body').innerHTML=body;$('#edit-dialog').showModal();}
function closeDialog(){clearTimeout(lookupTimer);lookupCounter++;$('#edit-dialog').close();editing=null;}
function field(name,label,value='',opts={}){const id='edit-'+name;const type=opts.type||'text';return `<div class="field"><label for="${id}">${label}</label>${opts.multiline?`<textarea class="textarea" id="${id}" ${opts.rows?`rows="${opts.rows}"`:''} placeholder="${H(opts.placeholder||'')}">${H(value)}</textarea>`:`<input class="input" id="${id}" type="${type}" value="${H(value)}" placeholder="${H(opts.placeholder||'')}" ${opts.required?'required':''}>`}</div>`;}
function entryDialog(id=null){const e=id?data.entries.find(x=>x.id===id):null;editing=e?.id||'new';
 const relations=(e?.relations||[]).map(r=>`${r.preposition} + ${r.case==='Dativ'?'Dat.':'Akk.'} | ${r.context||''} | ${r.example||''}`).join('\n');
 const cols=data.collections.map(c=>`<label class="checkline"><input type="checkbox" name="entry-collection" value="${H(c.id)}" ${(e?.collectionIds||[]).includes(c.id)?'checked':''}> ${H(c.name)}</label>`).join('');
 const body=`<div class="modal-header"><h2 class="h2">${e?'Wort bearbeiten':'Neues Wort hinzufügen'}</h2><button class="icon-btn" data-action="close-dialog" aria-label="Schließen">✕</button></div>
 <form id="entry-form" class="modal-content"><div class="modal-grid">${field('lemma','Wort / Grundform',e?.lemma||'',{required:true,placeholder:'z. B. die Entscheidung'})}<div class="field"><label for="edit-pos">Wortart</label><select class="select" id="edit-pos"><option value="">Bitte auswählen</option>${[['noun','Nomen'],['verb','Verb'],['adjective','Adjektiv'],['adverb','Adverb'],['other','Andere']].map(([id,label])=>`<option value="${id}" ${e?.pos===id?'selected':''}>${label}</option>`).join('')}</select></div></div>
 <div class="row wrap" style="margin:13px 0"><button type="button" class="btn sm" data-action="lookup">✦ Felder automatisch ergänzen</button><span class="soft tiny" id="lookup-status">Wörterbuchvorschläge bitte prüfen.</span></div>
 <div class="modal-grid">${field('article','Artikel',e?.article||'',{placeholder:'der / die / das'})}${field('plural','Plural (mehrere mit ; trennen)',(e?.pluralForms||[]).join('; ')||e?.plural||'',{placeholder:'z. B. Bücher; alternative Form'})}</div>
 <div class="field" style="margin:12px 0"><label for="edit-pluralStatus">Pluralform</label><select class="select" id="edit-pluralStatus"><option value="unknown" ${!e?.pluralStatus||e.pluralStatus==='unknown'?'selected':''}>Noch nicht bestätigt</option><option value="verified" ${e?.pluralStatus==='verified'?'selected':''}>Geprüft und bestätigt</option><option value="none" ${e?.pluralStatus==='none'?'selected':''}>Kein gebräuchlicher Plural</option><option value="plural-only" ${e?.pluralStatus==='plural-only'?'selected':''}>Nur Plural</option></select><p class="help">Nur bestätigte Formen erzeugen Plural-Übungen. Wiktionary-Vorschläge bitte prüfen.</p></div>
 <div style="height:14px"></div>${field('meaning','Bedeutung (Deutsch)',e?.meaning||'',{multiline:true,rows:2,placeholder:'Kurze, eindeutige Erklärung auf Deutsch'})}
 <div style="height:14px"></div>${field('translation','Englisch (Übersetzung)',e?.translation||'',{placeholder:'English translation'})}
 <div style="height:14px"></div>${field('example','Beispielsatz',e?.example||'',{multiline:true,rows:2,placeholder:'Ein natürlicher deutscher Beispielsatz.'})}
 <details><summary>Weitere Wortinformationen</summary><div class="stack">${field('synonyms','Synonyme',e?.synonyms||'')}${field('antonyms','Antonyme',e?.antonyms||'')}${field('source','Quelle',e?.source||'',{placeholder:'Wiktionary oder manuell'})}</div></details>
 <div class="subheading">Verben mit Präpositionen</div><p class="help">Eine Verbindung pro Zeile. Format: <strong>auf + Akk. | etwas Zukünftiges | Ich freue mich auf den Urlaub.</strong> · Die eingegebenen Angaben gelten als von dir bestätigt.</p>
 ${field('relations','Präposition + Kasus | Hinweis | Beispielsatz',relations,{multiline:true,rows:3,placeholder:'auf + Akk. | ein zukünftiges Ereignis | Ich freue mich auf den Urlaub.'})}
 <div class="subheading">Sammlungen</div><div class="modal-grid">${cols||'<span class="soft tiny">Noch keine Sammlungen angelegt.</span>'}</div>
 ${e?`<div class="subheading">Übungen für dieses Wort</div><div class="stack">${data.cards.filter(c=>c.entryId===e.id&&!c.archived).map(c=>`<div class="row between"><span class="soft tiny">${H(typeLabel(c.kind))}${c.kind==='meaning-reverse'?' · Rückwärts':''}${c.kind==='prep'?` · ${H((e.relations||[]).find(r=>r.id===c.relationId)?.preposition||'')}`:''}</span><button type="button" class="btn sm ${c.suspended?'warn':''}" data-action="toggle-suspend-edit" data-id="${H(c.id)}">${c.suspended?'Reaktivieren':'Aussetzen'}</button></div>`).join('')||'<span class="soft tiny">Noch keine Übungen. Bitte zunächst Bedeutung oder Grammatik ergänzen.</span>'}</div>`:''}
 <div class="notice" id="entry-notice" style="margin-top:20px">${e?.confidence?H(e.confidence):'Wiktionary-Vorschläge und Übersetzungen bitte vor dem Speichern prüfen.'} ${!data.settings.lookupConsent?'Online-Lookup ist unter Einstellungen deaktiviert.':''}</div>
 <div class="modal-footer"><button type="button" class="btn" data-action="close-dialog">Abbrechen</button>${e?`<button type="button" class="btn warn" data-action="delete-entry" data-id="${H(e.id)}">Löschen</button>`:''}<button type="submit" class="btn primary">Wort speichern</button></div></form>`;
 openDialog(body);$('#edit-lemma').focus();}
function parseRelations(text,previous=[]){const rels=[],seen=new Set();for(const line of text.split(/\n/)){
 if(!line.trim())continue;const [part,context='',example='']=line.split('|').map(x=>x.trim());const parsed=extractPrep(`wort ${part}`);
 if(!parsed)throw Error(`Ungültige Präpositionszeile: ${line}. Beispiel: auf + Akk. | Kontext | Satz`);
 const key=parsed.preposition+'|'+parsed.case;if(seen.has(key))continue;seen.add(key);
 const old=previous.find(r=>r.preposition===parsed.preposition&&r.case===parsed.case);
 rels.push({id:old?.id||uid(),preposition:parsed.preposition,case:parsed.case,context,example,verified:true,source:old?.source||'Vom Nutzer bestätigt'});
 }
 if(rels.length>1&&rels.some(r=>!r.context&&!r.example))throw Error('Bei mehreren Präpositionen für ein Verb brauchst du einen deutschen Kontexthinweis oder Beispielsatz pro Verbindung.');
 return rels;}
function saveEntry(form){const existing=editing!=='new'?data.entries.find(x=>x.id===editing):null;
 const val=name=>$('#edit-'+name)?.value.trim()||'';
 let lemma=val('lemma'),typedPrep=extractPrep(lemma),implicitRel='';
 if(typedPrep){lemma=typedPrep.lemma;implicitRel=`${typedPrep.preposition} + ${typedPrep.case}`;}
 const article=val('article').toLowerCase()||articleFrom(val('lemma'));
 if(article&&!['der','die','das'].includes(article))return alert('Bitte nur der, die oder das als Artikel eingeben.'),false;
 const pos=val('pos')||(article?'noun':typedPrep?'verb':'');
 let relations;try{relations=parseRelations([val('relations'),implicitRel].filter(Boolean).join('\n'),existing?.relations||[]);}catch(ex){alert(ex.message);return false;}
 const pluralForms=parsePluralForms(val('plural'));const pluralStatus=val('pluralStatus');
 const entry={lemma,pos,article,plural:pluralForms[0]||'',pluralForms,pluralStatus,pluralVerified:pluralStatus==='verified'&&pluralForms.length>0,pluralSource:$('#edit-plural')?.dataset.source||(existing?.pluralSource||'Vom Nutzer bestätigt'),pluralCheckedAt:pluralStatus==='verified'&&pluralForms.length?Date.now():0,meaning:val('meaning'),translation:val('translation'),example:val('example'),synonyms:val('synonyms'),antonyms:val('antonyms'),source:val('source'),relations,lang:existing?.lang||'de',collectionIds:Array.from(document.querySelectorAll('input[name="entry-collection"]:checked')).map(x=>x.value)};
 try{if(existing){updateEntry(data,existing.id,entry);}else addEntry(data,entry);persist();closeDialog();render();toast(existing?'Wort aktualisiert.':'Wort und passende Übungen angelegt.');return true;}catch(ex){alert(ex.message);return false;}
}
async function lookupForm(){const word=$('#edit-lemma')?.value?.trim();if(!word)return;
 const status=$('#lookup-status');if(!data.settings.lookupConsent){status.textContent='Online-Suche aus; lokale Einträge werden geprüft.';}
 const req=++lookupCounter;status.textContent='Suche läuft …';
 try{const {result,notice}=await lookupVocabulary(word,{consent:data.settings.lookupConsent});if(req!==lookupCounter||!$('#edit-dialog').open||$('#edit-lemma')?.value?.trim()!==word)return;
  if(result){for(const name of ['meaning','translation','article','example','synonyms','antonyms','pos','source']){
   const el=$('#edit-'+name);if(el&&result[name]&&!el.value.trim())el.value=String(result[name]).slice(0,4000);
  }const pl=$('#edit-pluralStatus');if(pl&&result.pluralStatus&&!pl.dataset.touched){pl.value=result.pluralStatus;}
    if($('#edit-plural')&&!$('#edit-plural').value.trim()){if(result.pluralForms?.length)$('#edit-plural').value=result.pluralForms.join('; ');else if(result.plural)$('#edit-plural').value=result.plural;}
    if(result.pluralSource&&$('#edit-plural'))$('#edit-plural').dataset.source=result.pluralSource;
   }status.textContent=notice;$('#entry-notice').textContent='Automatisch ausgefüllte Angaben bitte prüfen. Präpositionen werden nicht ohne verlässliche Quelle ergänzt.';
 }catch(ex){status.textContent='Suche fehlgeschlagen: '+ex.message;}}
function collectionDialog(id=null){const c=data.collections.find(c=>c.id===id);editing=c?.id||'new-collection';openDialog(`<div class="modal-header"><h2 class="h2">${c?'Sammlung bearbeiten':'Neue Sammlung'}</h2><button class="icon-btn" data-action="close-dialog">✕</button></div><form id="collection-form" class="modal-content">${field('col-name','Name der Sammlung',c?.name||'',{required:true,placeholder:'z. B. Arbeit und Technik'})}<div class="modal-footer"><button type="button" class="btn" data-action="close-dialog">Abbrechen</button>${c?`<button type="button" class="btn warn" data-action="delete-collection" data-id="${H(c.id)}">Löschen</button>`:''}<button class="btn primary" type="submit">Speichern</button></div></form>`);}
function saveCollection(){const name=$('#edit-col-name').value.trim();if(!name){alert('Bitte Namen angeben.');return;}
 try{if(editing==='new-collection')addCollection(data,name);else{const c=data.collections.find(c=>c.id===editing);if(!c)throw Error('Sammlung fehlt.');c.name=name;}
 persist();closeDialog();render();toast('Sammlung gespeichert.');}catch(ex){alert(ex.message);}}
function suspendCard(id){const c=data.cards.find(x=>x.id===id);if(!c)return;c.suspended=!c.suspended;persist();if(session&&c.suspended){session.index++;session.revealed=false;}render();toast(c.suspended?'Karte ausgesetzt.':'Karte aktiviert.');}
async function restoreBackup(file){try{const parsed=readData(JSON.parse(await file.text()));
 if(!confirm(`Die lokale Sammlung durch ${parsed.entries.length} Wörter ersetzen? Bitte sichere vorher deine aktuellen Daten.`))return;
 try{localStorage.setItem('wordnest-v4-rollback',JSON.stringify(data));}catch(e){console.warn('Backup could not be cached',e);}
 data=parsed;persist();filter={type:'all',collection:'all'};closeAnyDialog();route('home');toast(`${data.entries.length} Wörter und ${data.cards.length} Übungen importiert.`);
 }catch(ex){alert('Die Sicherung konnte nicht importiert werden: '+ex.message);}finally{$('#backup-input').value='';}}
function closeAnyDialog(){if($('#edit-dialog').open)closeDialog();}
function saveSettings(){const get=(id,min,max)=>Math.max(min,Math.min(max,+$('#'+id).value||0));const s=data.settings;
 s.retention=get('set-retention',80,95)/100;s.maxDaily=get('set-maxDaily',5,300);s.newDaily=get('set-newDaily',0,100);s.maxInterval=get('set-maxInterval',30,36500);s.resetHour=get('set-resetHour',0,23);
 persist();toast('Lernrhythmus gespeichert.');render();}
function handler(event){const button=event.target.closest('[data-action]');if(!button)return;const action=button.dataset.action,id=button.dataset.id;
 if(action==='nav'){route(id);return;}
 if(action==='new-entry'){entryDialog();return;}
 if(action==='edit-entry'){entryDialog(id);return;}
 if(action==='close-dialog'){closeDialog();return;}
 if(action==='lookup'){lookupForm();return;}
 if(action==='start-review'){startReview();return;}
 if(action==='review-collection'){filter.collection=id;filter.type='all';route('home');startReview();return;}
 if(action==='reveal'&&session){session.revealed=true;render();return;}
 if(action==='grade'){grade(button.dataset.grade);return;}
 if(action==='stop-review'){route('home');return;}
 if(action==='restart-review'){const f=session?.filter||filter;filter=f;session=null;route('home');startReview();return;}
 if(action==='toggle-suspend'){suspendCard(id);return;}
 if(action==='toggle-suspend-edit'){const card=data.cards.find(c=>c.id===id);if(card){card.suspended=!card.suspended;persist();button.textContent=card.suspended?'Reaktivieren':'Aussetzen';button.classList.toggle('warn',card.suspended);toast(card.suspended?'Karte ausgesetzt.':'Karte reaktiviert.');}return;}
 if(action==='new-collection'){collectionDialog();return;}
 if(action==='edit-collection'){collectionDialog(id);return;}
 if(action==='delete-collection'){
  const c=data.collections.find(c=>c.id===id);if(c&&confirm(`Sammlung „${c.name}“ löschen? Die Wörter bleiben erhalten.`)){
    data.collections=data.collections.filter(c=>c.id!==id);data.entries.forEach(e=>e.collectionIds=e.collectionIds.filter(x=>x!==id));persist();closeDialog();render();toast('Sammlung gelöscht.');}
  return;
 }
 if(action==='delete-entry'){
  const e=data.entries.find(x=>x.id===id);if(e&&confirm(`„${e.lemma}“ und alle zugehörigen Übungen samt Lernstand endgültig löschen?`)){
    deleteEntry(data,id);persist();closeDialog();render();toast('Wort gelöscht.');}return;
 }
 if(action==='save-settings'){saveSettings();return;}
 if(action==='export'){exportBackup();return;}
 if(action==='import'){$('#backup-input').click();return;}
}
document.addEventListener('click',handler);
document.addEventListener('submit',event=>{if(event.target.id==='entry-form'){event.preventDefault();saveEntry(event.target);}else if(event.target.id==='collection-form'){event.preventDefault();saveCollection();}});
document.addEventListener('change',event=>{
 if(event.target.id==='filter-type'){filter.type=event.target.value;render();}
 if(event.target.id==='filter-collection'){filter.collection=event.target.value;render();}
 if(event.target.id==='word-pos'){wordType=event.target.value;$('#word-list').innerHTML=wordList();}
 if(event.target.id==='word-col'){collectionFilter=event.target.value;$('#word-list').innerHTML=wordList();}
 if(event.target.id==='set-consent'){data.settings.lookupConsent=event.target.checked;persist();toast(event.target.checked?'Online-Abfragen erlaubt.':'Online-Abfragen deaktiviert.');}
 if(event.target.id==='edit-pluralStatus')event.target.dataset.touched='true';
 if(event.target.id==='edit-pos'&&event.target.value!=='noun'&&$('#edit-article')?.value===''){};
});
document.addEventListener('input',event=>{
 if(event.target.id==='word-search'){search=event.target.value;$('#word-list').innerHTML=wordList();}
 if(event.target.id==='edit-lemma'){
   const gender=articleFrom(event.target.value),pos=$('#edit-pos'),art=$('#edit-article');
   if(gender&&art&&!art.value)art.value=gender;
   if(gender&&pos&&!pos.value)pos.value='noun';
   clearTimeout(lookupTimer);lookupTimer=setTimeout(lookupForm,850);
 }
});
$('#backup-input').addEventListener('change',event=>{if(event.target.files[0])restoreBackup(event.target.files[0]);});
$('#edit-dialog').addEventListener('click',event=>{if(event.target.id==='edit-dialog')closeDialog();});
document.addEventListener('keydown',event=>{if($('#edit-dialog').open)return;if(view==='study'&&session){if(event.code==='Space'){event.preventDefault();if(!session.revealed){session.revealed=true;render();}}if(session.revealed&&['1','2','3','4'].includes(event.key)){event.preventDefault();grade(['again','hard','good','easy'][Number(event.key)-1]);}}});
render();if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./service-worker.js').catch(e=>console.warn('SW',e));
