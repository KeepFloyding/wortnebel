import {KEY,LEGACY_KEY,newData,readData,syncCards,addEntry,updateEntry,deleteEntry,addCollection,extractPrep,articleFrom,normalizeLemma,dailyStats,buildQueue,recordGrade,clozeForRelation,getDayKey,parsePluralForms,confirmedPluralForms,shuffle,exerciseType,matchingCard,cardIsValid,earlyTenMinuteCards,practiceCards,getVocabularyRows,formatReviewDate,ensureLearningPlan,supportedTypesForCollection} from './model.js';
import {emptySchedule,previewIntervals,intervalLabel,FSRS_VERSION} from './scheduler.js';
import {lookupVocabulary,lookupResponseIsCurrent} from './dictionary.js';
import {validateVocabularyList,importAnalysis,mergeVocabulary} from './vocabulary-import.js';
import {createFullBackup,formatBackupDate,localBackupFilename,previewFullBackup,validateFullBackup} from './backup.js';
import {APP_VERSION} from './version.js';
import {ensureBackupReminderMetadata,markMeaningfulChange,markBackupExported,dismissBackupReminder,resetBackupReminderForRestore,backupReminderStatus,formatRelativeDays} from './backup-reminders.js';
const $=q=>document.querySelector(q);
const H=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const now=()=>Date.now();
const uid=()=>globalThis.crypto?.randomUUID?.()||`r${now()}${Math.random()}`;
let pendingVocabulary=null, pendingFullBackup=null, data,view='home',filter={type:'all',collection:'all',hardOnly:false},search='',wordType='all',collectionFilter='all',wordStatus='all',wordSort='az',session=null,editing=null,lookupCounter=0,toastTimeout=null,migrationBlocked=false;
let waitingWorker=null,updateCheckTimeout=null,updatePromptVisible=false,exportInProgress=false,pendingCollectionId=null;
const STARTER_LISTS=['b1-b2-starter.json','a1-starter.json'];
const STARTER_LISTS_KEY='wortnebel-starter-lists-v1';
function persist(){if(migrationBlocked){alert('Die alten Daten konnten nicht migriert werden. Die Originaldatei wurde nicht verändert. Bitte stelle ein gültiges Backup wieder her.');return false;}try{localStorage.setItem(KEY,JSON.stringify(data));return true;}catch(e){alert('Lokales Speichern nicht möglich. Bitte eine JSON-Sicherung exportieren. '+e.message);return false;}}
function load(){try{
 const v4=localStorage.getItem(KEY);if(v4)return readData(JSON.parse(v4));
 const old=localStorage.getItem(LEGACY_KEY);if(old){localStorage.setItem('wordnest-v4-legacy-safety',old);const migrated=readData(JSON.parse(old));localStorage.setItem(KEY,JSON.stringify(migrated));return migrated;}
 }catch(e){migrationBlocked=true;console.warn('Wortnebel Migration',e);alert('Deine alten Daten konnten nicht automatisch migriert werden. Die Originaldatei wurde nicht verändert. Bitte importiere eine gültige JSON-Sicherung.');}
 return newData();}
data=load();
ensureBackupReminderMetadata(data.settings);
const backupMeta=ensureBackupReminderMetadata(data.settings);
if(!backupMeta.firstMeaningfulAt&&(data.entries?.length||data.cards?.length||data.reviewLog?.length))backupMeta.firstMeaningfulAt=Date.now();
function toast(message){clearTimeout(toastTimeout);const el=$('#toast');el.textContent=message;el.classList.add('show');toastTimeout=setTimeout(()=>el.classList.remove('show'),4000);}
function isActiveLearningSession(){return view==='study'&&session?.mode==='learn';}
function updateAnnouncementKey(version){return `wortnebel-release-acknowledged-${version}`;}
async function loadReleaseNotes(){
 const response=await fetch('./release-notes.json',{cache:'no-store'});
 if(!response.ok)throw Error('Versionshinweise konnten nicht geladen werden.');
 return response.json();
}
function openReleaseNotes(release=null){
 loadReleaseNotes().then(payload=>{
  const releaseToShow=release||payload.releases.find(item=>item.version===APP_VERSION)||payload.releases[0];
  if(!releaseToShow)return;
  const changes=releaseToShow.changes.map(change=>`<li>${H(change)}</li>`).join('');
  openDialog(`<div class="modal-header"><h2 class="h2">${H(releaseToShow.title)}</h2><button class="icon-btn" data-action="close-release-notes" aria-label="Schließen">✕</button></div><div class="modal-content"><p class="help">${H(releaseToShow.summary)}</p><ul class="release-list">${changes}</ul><div class="modal-footer"><button class="btn primary" data-action="acknowledge-release">${release?'Verstanden':'Verstanden'}</button></div></div>`);
 }).catch(ex=>alert(ex.message));
}
function acknowledgeRelease(){
 localStorage.setItem(updateAnnouncementKey(APP_VERSION),'1');
 closeDialog();
}
function safeToApplyUpdate(){
 return view!=='study'&&!$('#edit-dialog')?.open&&!pendingFullBackup&&!pendingVocabulary&&!exportInProgress&&!isActiveLearningSession();
}
function applyWaitingUpdate(){
 if(!waitingWorker||!safeToApplyUpdate())return;
 if(sessionStorage.getItem('wortnebel-update-applied')==='1')return;
 sessionStorage.setItem('wortnebel-update-applied','1');
 waitingWorker.postMessage({type:'SKIP_WAITING'});
}
function route(next){view=next;session=null;render();window.scrollTo({top:0,behavior:'instant'});applyWaitingUpdate();}
const nav=[['home','⌂','Start'],['words','◈','Wörter'],['collections','▦','Sammlungen'],['settings','⚙','Einstellungen']];
function navHtml(){return nav.map(([id,ico,label])=>`<button class="nav-item ${view===id?'active':''}" data-action="nav" data-id="${id}"><span class="nav-emoji" aria-hidden="true">${ico}</span><span>${label}</span></button>`).join('');}
function header(kicker,title,description='',extra=''){return `<header class="topline"><div><div class="eyebrow">${kicker}</div><h1 class="h1">${title}</h1>${description?`<p class="lead">${description}</p>`:''}</div>${extra}</header>`;}
function typeLabel(kind){return kind==='meaning-front'?'Deutsch → Englisch':kind==='meaning-reverse'?'Englisch → Deutsch':kind==='article'?'Artikel':kind==='plural'?'Pluralformen':'Präpositionen';}
function typeBadge(kind){return `<span class="chip">${typeLabel(kind)}</span>`;}
function cardCounts(){return {words:data.entries.filter(e=>e.lang==='de').length,english:data.entries.filter(e=>e.lang==='en').length,cards:data.cards.filter(c=>!c.suspended&&!c.archived).length};}
function filteredCards(type='all',collection='all',hardOnly=false,tenMinute=false,at=now()){return practiceCards(data,{type,collection,category:tenMinute?'soon':hardOnly?'difficult':'all'},at);}
function collectionOptions(value='all'){return `<option value="all">Alle Sammlungen</option>`+data.collections.map(c=>`<option value="${H(c.id)}" ${c.id===value?'selected':''}>${H(c.name)}</option>`).join('');}
function additionalQueue(kind,options=filter,at=now()){return buildQueue(data,options,at,Math.random,{mode:`additional-${kind}`});}
function backupReminderCard(){
 const status=backupReminderStatus(data,now());
 if(!status.eligible||view==='study'||isActiveLearningSession())return '';
 const text=status.daysSinceExport?`Du hast seit ${status.daysSinceExport} Tagen keinen Backup-Export erstellt. Sicher deine Wörter und deinen Lernfortschritt, damit sie bei einem Gerätewechsel oder Datenverlust nicht verloren gehen.`:'Sichere deine Wörter und deinen Lernfortschritt regelmäßig.';
 const last=status.meta.lastExportAt?`Letzter Backup-Export: ${formatRelativeDays(status.daysSinceExport)}`:'Letzter Backup-Export: Noch keiner erstellt';
 const activity=status.reviewCountSinceExport>0?`<p class="help">Seitdem gelernt: ${status.reviewCountSinceExport} Übungen</p>`:'';
 return `<section class="card backup-reminder" aria-label="Backup-Erinnerung"><h2 class="h2">Zeit für ein Backup?</h2><p class="help">${text}</p><p class="tiny soft">${last}</p>${activity}<div class="row wrap"><button class="btn" data-action="dismiss-backup-reminder">Später</button><button class="btn primary" data-action="export">Backup erstellen</button></div> </section></details>`;
}
function homeView(){
 const at=now(),s=dailyStats(data,at,filter),queue=buildQueue(data,filter,at);
 const extraReviews=additionalQueue('reviews',filter,at),extraNew=additionalQueue('new',filter,at);
 const max=data.settings.maxDaily,completed=s.reviewedToday,targetReached=completed>=max;
 const showContinue=targetReached||(!queue.length&&(extraReviews.length>0||extraNew.length>0));
 const fresh=queue.filter(c=>c.schedule.reps===0).length;
 const hasUnintroduced=data.cards.some(c=>matchingCard(data,c,filter)&&Number(c.schedule?.reps)===0);
 const noDueReviews=!queue.some(c=>Number(c.schedule?.reps)>0)&&!extraReviews.length;
 const title=targetReached?'Du hast dein Tagesziel erreicht.':queue.length?`${queue.length} Übungen warten auf dich.`:showContinue?'Dein empfohlener Lernplan ist geschafft.':hasUnintroduced?'Neue Übungen warten in deiner Sammlung.':'Keine Wiederholungen fällig.';
 const message=targetReached?'Du hast dein Tagesziel erreicht. Möchtest du noch etwas weiterlernen?':queue.length?'Wortnebel wählt passende Karten und mischt sie für dich.':showContinue?'Möchtest du noch etwas weiterlernen?':hasUnintroduced?'Diese neuen Übungen sind noch nicht fällig. Du kannst sie jederzeit über „Üben“ ansehen.':'Deine nächsten Wiederholungen findest du in der Wörterliste.';
 const dueNotice=noDueReviews&&(targetReached||queue.length||extraNew.length)?'<p>Keine Wiederholungen fällig. Deine nächsten Wiederholungen findest du in der Wörterliste.</p>':'';
 const collections=data.collections.slice(0,4);
 return header('DEIN TÄGLICHER LERNPLATZ','<span class="home-brand"><img src="./icon.svg" alt="" width="46" height="46"><span>Wortnebel</span></span>','Wort für Wort. Jeden Tag ein bisschen besser.')+`
 <section class="grid" aria-label="Tagesübersicht">
  <div class="stat"><span class="stat-num">${s.totalDue}</span><div class="stat-name">Karten fällig</div></div>
  <div class="stat"><span class="stat-num">${fresh}</span><div class="stat-name">Neue Übungen möglich</div></div>
  <div class="stat"><span class="stat-num">${completed}<span style="font-size:19px;color:#9bad9c">/${max}</span></span><div class="stat-name">Heute gelernt</div></div>
  <div class="stat"><span class="stat-num">${s.newWordsToday}</span><div class="stat-name">Heute neu gelernt</div></div>
 </section>
 ${targetReached?'<p class="help" style="margin:12px 0 0">Super! Du hast dein Tagesziel erreicht.</p>':''}
 <div style="height:18px"></div>
 <section class="hero"><div><div class="eyebrow">HEUTE LERNEN</div><h2>${H(title)}</h2><p>${H(message)}</p>${dueNotice}<div class="hero-buttons">${showContinue?'<button class="btn light big" data-action="continue-learning">Weiterlernen <span aria-hidden="true">→</span></button>':`<button class="btn light big" data-action="start-review" ${queue.length?'':'disabled'}>Jetzt lernen <span aria-hidden="true">→</span></button>`}<button class="btn light big" data-action="start-practice" ${filteredCards('all',filter.collection,false,false).length?'':'disabled'}>∞ Üben</button></div></div><div class="hero-mist" aria-hidden="true"><span></span><span></span><span></span></div></section>
 ${backupReminderCard()}
 <div class="section-heading"><h2 class="section-title">Lernen eingrenzen</h2><span class="soft tiny">Optional</span></div>
 <div class="filter-card"><div class="filters">
  <div class="field"><label for="filter-type">Übungstyp</label><select class="select" id="filter-type"><option value="all">Alle Übungstypen</option><option value="meaning" ${filter.type==='meaning'?'selected':''}>Bedeutungen</option><option value="article" ${filter.type==='article'?'selected':''}>Artikel</option><option value="prep" ${filter.type==='prep'?'selected':''}>Präpositionen</option><option value="plural" ${filter.type==='plural'?'selected':''}>Pluralformen</option></select></div>
  <div class="field"><label for="filter-collection">Sammlung</label><select class="select" id="filter-collection">${collectionOptions(filter.collection)}</select></div>
 </div><p class="help" style="margin-bottom:0">Lernen plant fällige Karten. Üben ist unbegrenzt und verändert deinen Lernstand nicht.</p></div>
 <div class="section-heading"><h2 class="section-title">Dein Wortschatz</h2><button class="btn sm" data-action="new-entry">+ Neues Wort</button></div>
 <section class="grid"><div class="stat"><span class="stat-num">${cardCounts().words}</span><div class="stat-name">Deutsche Wörter</div></div><div class="stat"><span class="stat-num">${cardCounts().cards}</span><div class="stat-name">Aktive Übungen</div></div><div class="stat"><span class="stat-num">${data.collections.length}</span><div class="stat-name">Sammlungen</div></div></section>
 ${data.entries.length===0?`<div class="card" style="margin-top:22px"><div class="empty"><strong>Dein Wortgarten ist noch leer.</strong>Füge ein Wort hinzu oder importiere deine alte Sicherung.<p><button class="btn primary" data-action="new-entry">Erstes Wort hinzufügen</button></p></div></div>`:''}
 ${collections.length?`<div class="section-heading"><h2 class="section-title">Sammlungen</h2><button class="btn sm" data-action="nav" data-id="collections">Alle ansehen →</button></div><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">${collections.map(c=>`<div class="collection-card"><div class="item-title">${H(c.name)}</div><p class="item-sub">${data.entries.filter(e=>e.collectionIds.includes(c.id)).length} Wörter</p><button class="btn sm" data-action="review-collection" data-id="${H(c.id)}">Lernen →</button></div>`).join('')}</div>`:''}
 <section class="mobile-support" aria-label="Wortnebel unterstützen">
  <div class="support-heading"><span aria-hidden="true">☕</span><span>Wortnebel unterstützen</span></div>
  <p>Ein kleiner Kaffee hilft, Wortnebel kostenlos weiterzuentwickeln.</p>
  <a class="btn sm support-link" href="https://buymeacoffee.com/keepfloyding" target="_blank" rel="noopener noreferrer">Kaffee spendieren <span aria-hidden="true">↗</span></a>
 </section>
 `;
}
function reviewSummaryText(review,at=now()){
 if(review.state==='none')return 'Keine aktiven Übungen';
 if(review.state==='never')return 'Noch nicht gelernt';
 return formatReviewDate(review.nextDueAt,at);
}
function reviewCardTitle(entry,card){
 if(card.kind==='prep'){
  const relation=entry.relations.find(r=>r.id===card.relationId);
  return `Präposition${relation?`: ${relation.preposition} + ${relation.case}`:''}`;
 }
 return typeLabel(card.kind);
}
function wordList(){
 const at=now(),rows=getVocabularyRows(data,{search,wordType,collection:collectionFilter,status:wordStatus,sort:wordSort,at});
 return `<div class="card">${rows.length?rows.slice(0,500).map(({entry:e,review})=>{
 const schedules=review.cards.map(c=>`<div class="schedule-row"><span>${H(reviewCardTitle(e,c))}</span><span>${H(Number(c.schedule?.reps)>0&&Number.isFinite(Number(c.schedule?.dueAt))?formatReviewDate(Number(c.schedule.dueAt),at):'Noch nicht gelernt')}</span></div>`).join('');
 return `<div class="list-row word-entry-row"><div class="grow"><div class="item-title">${e.article?H(e.article)+' ':''}${H(e.lemma)} ${e.lang==='en'?'<span class="pill amber">EN · Bestand</span>':''}</div><div class="item-sub">${H(e.meaning||e.translation||'Bedeutung ergänzen')} · ${review.cards.length} Übungen</div><div class="item-sub"><strong>Nächste Wiederholung:</strong> ${H(reviewSummaryText(review,at))}</div>${review.cards.length?`<details class="word-schedules"><summary>Übungspläne anzeigen</summary><div class="schedule-list">${schedules}</div></details>`:''}</div><div class="item-actions"><button class="icon-btn" data-action="edit-entry" data-id="${H(e.id)}" aria-label="${H(e.lemma)} bearbeiten">✎</button></div></div>`;
 }).join(''):'<div class="empty"><strong>Keine Wörter gefunden.</strong>Suchbegriff oder Filter anpassen.</div>'}${rows.length>500?'<p class="soft tiny">Es werden die ersten 500 Wörter angezeigt.</p>':''}</div>`;
}
function wordsView(){return header('DEIN WORTSCHATZ','Wörter','Ein Wort, viele Möglichkeiten.',`<div class="row wrap"><button class="btn primary" data-action="new-entry">+ Wort hinzufügen</button></div>`)+`
 <div class="word-filterbar" style="margin-bottom:10px"><input id="word-search" class="input" placeholder="Wort oder Bedeutung suchen …" value="${H(search)}" aria-label="Wörter suchen"><select id="word-pos" class="select" aria-label="Wortart"><option value="all">Alle Wortarten</option>${[['all','Alle Wortarten'],['noun','Nomen'],['verb','Verben'],['adjective','Adjektive'],['adverb','Adverbien'],['en','English']].filter(([key])=>key!=='all').map(([key,label])=>`<option value="${key}" ${wordType===key?'selected':''}>${label}</option>`).join('')}</select><select id="word-col" class="select" aria-label="Sammlung wählen">${collectionOptions(collectionFilter)}</select></div>
 <div class="word-filterbar word-review-controls"><label class="field"><span>Fälligkeit</span><select id="word-status" class="select"><option value="all" ${wordStatus==='all'?'selected':''}>Alle Wörter</option><option value="overdue" ${wordStatus==='overdue'?'selected':''}>Überfällig</option><option value="today" ${wordStatus==='today'?'selected':''}>Heute fällig</option><option value="next7" ${wordStatus==='next7'?'selected':''}>Nächste 7 Tage</option><option value="never" ${wordStatus==='never'?'selected':''}>Noch nicht gelernt</option></select></label><label class="field"><span>Sortieren nach</span><select id="word-sort" class="select"><option value="az" ${wordSort==='az'?'selected':''}>Alphabetisch (A–Z)</option><option value="za" ${wordSort==='za'?'selected':''}>Alphabetisch (Z–A)</option><option value="review-earliest" ${wordSort==='review-earliest'?'selected':''}>Nächste Wiederholung (früheste zuerst)</option><option value="review-latest" ${wordSort==='review-latest'?'selected':''}>Nächste Wiederholung (späteste zuerst)</option><option value="added-newest" ${wordSort==='added-newest'?'selected':''}>Zuletzt hinzugefügt</option><option value="added-oldest" ${wordSort==='added-oldest'?'selected':''}>Zuerst hinzugefügt</option></select></label></div>
 <div id="word-list">${wordList()}</div>`;}
function collectionsView(){return header('ORDNUNG FÜR DEIN WISSEN','Sammlungen','Thematische Listen – ohne doppelte Karten.',`<button class="btn primary" data-action="new-collection">+ Sammlung</button>`)+`
 <div class="card">${data.collections.length?data.collections.map(c=>{
  const count=data.entries.filter(e=>e.collectionIds.includes(c.id)).length;
  return `<div class="list-row collection-list-row"><div class="collection-primary"><div class="grow"><div class="item-title">${H(c.name)}</div><div class="item-sub">${count} Wörter · Eine Karte, ein Lernstand</div></div><div class="item-actions collection-essential-actions"><button class="btn sm" data-action="add-word-collection" data-id="${H(c.id)}">+ Wort hinzufügen</button><button class="btn sm" data-action="review-collection" data-id="${H(c.id)}">Lernen</button></div></div><details class="collection-secondary"><summary>Weitere Optionen</summary><button class="icon-btn" data-action="edit-collection" data-id="${H(c.id)}" aria-label="Sammlung bearbeiten">✎ Sammlung bearbeiten</button></details></div>`;
 }).join(''):'<div class="empty"><strong>Noch keine Sammlungen.</strong>Du kannst alle Wörter auch ohne Sammlungen lernen.</div>'}</div>
 <p class="help" style="margin-top:18px">Eine Sammlung ist nur ein Filter. Löscht du eine Sammlung, bleiben alle darin enthaltenen Wörter erhalten.</p>`;}
function settingInput(id,label,help,value,min,max,step=1){return `<div class="setting-row"><div><h3>${label}</h3><p>${help}</p></div><input class="input" id="${id}" type="number" min="${min}" max="${max}" step="${step}" value="${H(value)}" aria-label="${label}"></div>`;}
function backupStatusMarkup(){
 const status=backupReminderStatus(data,now()),meta=status.meta;
 const last=meta.lastExportAt?new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(meta.lastExportAt)):'Noch keiner erstellt';
 const relative=meta.lastExportAt?`<p class="tiny soft">${formatRelativeDays(status.daysSinceExport)}</p>`:'';
 const learned=status.reviewCountSinceExport?`<p class="help">Seitdem gelernt: ${status.reviewCountSinceExport} Übungen</p>`:'';
 const vocabulary=status.vocabularyChanged?'<p class="help">Deine Wörter oder Sammlungen wurden seit dem letzten Export geändert.</p>':'';
 const enabled=meta.enabled!==false;
 return `<div class="backup-status"><h3>Letzter Backup-Export: ${H(last)}</h3>${relative}${learned}${vocabulary}<label class="checkline"><input type="checkbox" id="backup-reminders-enabled" ${enabled?'checked':''}> An Backups erinnern</label></div>`;
}
function settingsView(){const s=data.settings;return header('DEIN LERNRHYTHMUS','Einstellungen','Weniger Wiederholungen, die mehr bringen.')+`
 <section class="card"><h2 class="h2">Tägliches Lernen</h2>
 ${settingInput('set-retention','Ziel-Erinnerungsquote (%)','90 % ist ein guter Ausgangspunkt. Höhere Werte bedeuten mehr Wiederholungen.',Math.round(s.retention*100),80,95)}
 ${settingInput('set-maxDaily','Tagesziel','Wie viele Übungen möchtest du pro Tag machen?',s.maxDaily,5,300)}
 ${settingInput('set-newDaily','Neue Übungen pro Tag','Wie viele neue Übungen möchtest du täglich beginnen?',s.newDaily??10,0,300)}
 ${settingInput('set-maxInterval','Größter Abstand (Tage)','Die maximale Zeit bis zur nächsten Wiederholung.',s.maxInterval,30,36500)}
 ${settingInput('set-resetHour','Tageswechsel (Uhrzeit)','Standard: 04:00 Uhr in deiner lokalen Zeitzone.',s.resetHour,0,23)}
 </section>
 <div class="section-heading"><h2 class="section-title">Lernplan</h2></div>
 <p class="help">Wähle Sammlungen und Übungstypen für deinen Lernplan. Fällige Wiederholungen haben immer Vorrang.</p>
 <details class="settings-collapsible"><summary><span>Sammlungen (${data.collections.length})</span><span aria-hidden="true">▾</span></summary>
 <section class="card"><p class="help">Die angezeigten Prozentwerte sind ungefähr und gelten nur für neue Übungen.</p>
 ${(()=>{
  ensureLearningPlan(data);
  const configs=data.settings.learningPlan.collections;
  const weights=data.collections.filter(c=>configs[c.id]?.enabled!==false).map(c=>Math.max(0,Number(configs[c.id]?.weight)||0));
  const total=weights.reduce((sum,x)=>sum+x,0);
  return data.collections.map(c=>{
   const cfg=configs[c.id]||{enabled:true,types:[],weight:100};
   const supported=supportedTypesForCollection(data,c.id);
   const labels={'meaning-front':'Deutsch → Englisch','meaning-reverse':'Englisch → Deutsch',article:'Artikel',plural:'Pluralformen',prep:'Präpositionen'};
   const percentage=total>0&&cfg.enabled!==false?Math.round((Math.max(0,Number(cfg.weight)||0)/total)*100):0;
   return `<div class="learning-plan-row"><div class="learning-plan-heading"><label class="checkline"><input type="checkbox" class="learning-plan-enabled" data-collection="${H(c.id)}" ${cfg.enabled!==false?'checked':''}> <strong>${H(c.name)}</strong></label><span class="tag learning-plan-percent" data-percent-for="${H(c.id)}">${percentage} %</span></div>
    <div class="learning-plan-types">${supported.map(type=>`<label class="checkline"><input type="checkbox" class="learning-plan-type" data-collection="${H(c.id)}" value="${type}" ${cfg.types?.includes(type)?'checked':''}> ${labels[type]}</label>`).join('')||'<span class="help">Keine unterstützten Übungstypen.</span>'}</div>
    <div class="field learning-plan-weight"><label for="learn-weight-${H(c.id)}">Gewichtung</label><input class="input" id="learn-weight-${H(c.id)}" type="number" min="0" max="100" value="${H(cfg.weight)}"></div></div>`;
  }).join('')||'<div class="notice">Noch keine Sammlungen vorhanden. Neue Sammlungen werden automatisch in den Lernplan aufgenommen.</div>';
 })()}
 </section></details>
 <div class="section-heading"><h2 class="section-title">Version & Updates</h2></div>
 <section class="card"><div class="row between"><div><strong>Version ${APP_VERSION}</strong><p class="help">Wortnebel sucht automatisch nach Updates. Deine lokalen Daten bleiben erhalten.</p></div><button class="btn" data-action="open-release-notes">Was ist neu?</button></div></section>
 <div class="section-heading"><h2 class="section-title">Wörterbuch</h2></div>
 <section class="card"><label class="checkline"><input type="checkbox" id="set-consent" ${s.lookupConsent?'checked':''}> Online-Suche bei Wiktionary und MyMemory erlauben</label><p class="help">Nur bei Zustimmung werden Wörter an externe Dienste übertragen. Gespeicherte Wörter sind offline lernbar. Verb-Präpositionen müssen weiterhin überprüft werden.</p></section>
 <div class="section-heading"><h2 class="section-title">Deine Daten gehören dir.</h2></div>
 <section class="card"><h3>Wortliste hinzufügen</h3><p class="help">Die Starterwortschätze A1 und B1–B2 werden automatisch hinzugefügt. Eigene Wortlisten kannst du ergänzen, ohne Wörter oder Lernfortschritte zu verlieren. Vor dem Einfügen siehst du eine Vorschau.</p>
 <div class="row wrap"><button class="btn primary" data-action="import-vocab">Wortliste importieren</button></div>
 <div class="divider"></div><h3>KI-Prompt für Wortlisten erstellen</h3><p class="help">Mit einem externen KI-Assistenten Wortlisten im richtigen Format erstellen.</p>
 <div class="row wrap"><button class="btn" data-action="copy-ai-prompt">Prompt kopieren</button><button class="btn" data-action="download-ai-prompt">Prompt herunterladen</button><button class="btn sm" data-action="download-vocab-schema">JSON-Schema</button></div>
 <div class="divider"></div><h3>Datensicherung</h3><p class="help">Wortnebel speichert deinen Lernfortschritt automatisch auf diesem Gerät. Mit einem Backup-Export kannst du deine Daten zusätzlich sichern.</p>${backupStatusMarkup()}
 <div class="backup-actions"><div><strong>Backup erstellen</strong><p class="help">Speichere deine Wörter, Sammlungen und deinen Lernfortschritt als JSON-Datei.</p><button class="btn" data-action="export">Backup erstellen</button></div><div><strong>Backup wiederherstellen</strong><p class="help">Lade eine zuvor gespeicherte Sicherung, um deinen Lernstand wiederherzustellen.</p><button class="btn" data-action="import">Backup wiederherstellen</button></div></div>
 <p class="help">Wortnebel synchronisiert deine Daten nicht automatisch zwischen Geräten.</p><p class="help">Wenn du mehrere Geräte verwendest, achte darauf, immer die aktuellste Sicherung zu verwenden. Das Wiederherstellen ersetzt den aktuellen Lernstand.</p></section>
 <div class="section-heading"><h2 class="section-title">Über Wortnebel &amp; Unterstützung</h2></div>
 <section class="card support-settings" aria-label="Wortnebel unterstützen">
  <div class="support-heading"><span aria-hidden="true">☕</span><h3>Wortnebel unterstützen</h3></div>
  <p>Wortnebel ist kostenlos und wird unabhängig entwickelt. Wenn dir die App beim Deutschlernen hilft, kannst du ihre Weiterentwicklung freiwillig unterstützen.</p>
  <p class="help">Eine Unterstützung ist freiwillig und schaltet keine zusätzlichen Funktionen frei.</p>
  <a class="btn support-link" href="https://buymeacoffee.com/keepfloyding" target="_blank" rel="noopener noreferrer">☕ Kaffee spendieren <span aria-hidden="true">↗</span></a>
 </section>
 <div class="section-heading"><h2 class="section-title">Über den Lernplan</h2></div>
 <section class="card"><p class="help"><strong>${FSRS_VERSION}:</strong> Wortnebel verwendet eine lokal eingebettete Implementierung der veröffentlichten FSRS-5-Formeln mit Standardparametern. Dies ist keine trainierte persönliche Anki-/FSRS-7-Instanz. Frühere V2-Schätzungen in der separat bereitgestellten V4.1-Sicherung wurden zurückgesetzt und archiviert.</p><p class="help">Neu oder vergessen? Die nächste Wiederholung kann bereits in zehn Minuten liegen. Eine bewertete Karte wird im selben Tageszähler nur einmal gezählt.</p>${data.migrationReport?.length?`<details><summary>Migrationsbericht (${data.migrationReport.length})</summary><div class="notice">${data.migrationReport.map(t=>H(t)).join('<br>')}</div></details>`:''}</section>
 `;}
function studyView(){
 if(!session)return homeView();
 if(session.index>=session.queue.length){
  if(session.mode==='practice')return `<div class="review-container">${header('FREIES ÜBEN','Übungsrunde abgeschlossen','Dein Lernstand wurde nicht verändert.')}<div class="card" style="text-align:center"><p>${session.done} Karten geübt.</p><button class="btn primary" data-action="next-practice">Noch einmal üben</button> <button class="btn" data-action="stop-review">Beenden</button></div></div>`;
  return finishedView();
 }
 const c=data.cards.find(c=>c.id===session.queue[session.index]);const e=data.entries.find(e=>e.id===c?.entryId);
 if(!c||!e||!cardIsValid(data,c,e))return `<p>Diese Übung ist nicht mehr verfügbar.</p><button class="btn" data-action="stop-review">Zurück</button>`;
 const rel=(e.relations||[]).find(r=>r.id===c.relationId);
 const storedExamples=Array.isArray(e.examples)?e.examples.filter(Boolean):e.example?[e.example]:[];
 const meaningCard=['meaning-front','meaning-reverse'].includes(c.kind);
 const sentenceWriting=meaningCard&&storedExamples.length>0&&session.mode==='practice';
 const writtenSentence=session.writtenSentence||'';
 let prompt='',answer='',hint='',details='';
 if(c.kind==='meaning-front'){
  prompt=e.lemma;answer=e.meaning;
  details=`${e.translation?`<div class="review-explain">Englisch: ${H(e.translation)}</div>`:''}${storedExamples.map(example=>`<div class="review-explain example">${H(example)}</div>`).join('')}`;
 }
 if(c.kind==='meaning-reverse'){
  prompt=e.translation;answer=e.article?`${e.article} ${e.lemma}`:e.lemma;
  details=`${e.meaning?`<div class="review-explain">Bedeutung: ${H(e.meaning)}</div>`:''}${storedExamples.map(example=>`<div class="review-explain example">${H(example)}</div>`).join('')}`;
 }
 if(c.kind==='article'){
  prompt=e.lemma;answer=e.article;
  details=`<div class="soft">${H(e.article)} ${H(e.lemma)}</div>${e.example?`<div class="review-explain example">${H(e.example)}</div>`:''}`;
 }
 if(c.kind==='prep'){
  prompt=e.lemma;answer=rel?`${rel.preposition} + ${rel.case}`:'–';hint=rel?clozeForRelation(rel):'';
  details=rel?.example?`<div class="review-explain example">${H(rel.example)}</div>`:'';
 }
 if(c.kind==='plural'){
  prompt=e.singularWithArticle||(e.article+' '+e.lemma);answer=confirmedPluralForms(e).map(x=>'die '+x).join(' / ');
  details=e.example?`<div class="review-explain example">${H(e.example)}</div>`:'';
 }
 const practice=session.mode==='practice',index=session.index,total=session.queue.length;
 const scheduler=c.schedule||emptySchedule(),labels=practice?null:previewIntervals(scheduler,data.settings);
 const moreDetails=`<details class="more-info"><summary>Mehr Informationen</summary><div class="tiny soft">${e.article?`Artikel: ${H(e.article)}<br>`:''}${e.plural?`Plural: ${H(e.plural)}<br>`:''}${e.translation?`Englisch: ${H(e.translation)}<br>`:''}${e.meaning?`Bedeutung: ${H(e.meaning)}<br>`:''}${e.synonyms?`Synonyme: ${H(e.synonyms)}<br>`:''}${e.antonyms?`Antonyme: ${H(e.antonyms)}<br>`:''}</div></details>`;
 const categoryLabel=session?.filter?.tenMinute?'Heute mit „10 Min.“ bewertet':session?.filter?.hardOnly?'Schwierige Karten':'Alle Karten';
 const sentenceWritingMarkup=sentenceWriting?`<div class="sentence-writing">${session.sentenceWritingVisible?`<label for="written-sentence">Dein deutscher Satz</label><textarea id="written-sentence" class="textarea" rows="3" placeholder="Schreibe einen deutschen Satz …">${H(writtenSentence)}</textarea>`:`<button class="btn sm" data-action="write-sentence">Satz schreiben</button>`}</div>`:'';
 const writtenSentenceAnswer=session.revealed&&writtenSentence?`<div class="review-explain"><strong>Dein Satz:</strong><br>${H(writtenSentence)}</div>`:'';
 return `<section class="review-container"><div class="topline" style="margin-bottom:13px"><div><div class="eyebrow">${practice?'FREIES ÜBEN · '+H(categoryLabel)+' · ':''}${H(typeLabel(c.kind))}</div><div class="soft tiny" style="margin-top:6px">Karte ${index+1} von ${total}${!practice&&scheduler.reps===0?' · Neu':''}</div></div><button class="btn sm" data-action="stop-review">✕ Beenden</button></div>
 ${practice?'<div class="notice practice-notice">∞ Unbegrenzt üben – dein FSRS-Lernstand bleibt unverändert.</div>':''}
 <div class="progress" style="margin-bottom:25px"><div style="width:${Math.round(index/Math.max(1,total)*100)}%"></div></div>
 <div class="review-card"><div class="review-type">${c.kind==='article'?'Welcher Artikel?':c.kind==='plural'?'Wie lautet der Plural?':c.kind==='prep'?'Präposition und Kasus?':c.kind==='meaning-reverse'?'Welches deutsche Wort?':'Was bedeutet das?'}</div><div class="review-term">${H(prompt)}</div>${hint?`<div class="review-explain">${H(hint)}</div>`:''}${sentenceWritingMarkup}
 ${session.revealed?`<div class="review-answer"><div class="answer-eyebrow">ANTWORT</div><strong>${H(answer)}</strong></div>${writtenSentenceAnswer}${details}${moreDetails}`:`<button class="btn primary big" data-action="reveal">Antwort zeigen</button>`}</div>
 ${session.revealed?(practice?`<div class="practice-actions"><button class="btn primary big" data-action="next-practice">Nächste Karte →</button></div>`:`<div class="rating-prompt">Wie gut konntest du dich erinnern?</div><div class="ratings">${[['again','<10 Min.'],['hard','Schwer'],['good','Gut'],['easy','Einfach']].map(([g,label])=>`<button class="rating ${g}" data-action="grade" data-grade="${g}">${label}<small>${H(intervalLabel(labels[g]))}</small></button>`).join('')}</div>`):'<p class="help" style="text-align:center">Erst die Antwort aufdecken.</p>'}
 <div class="row between"><button class="btn ghost sm" data-action="edit-entry" data-id="${H(e.id)}">✎ Wort bearbeiten</button><button class="btn ghost sm" data-action="toggle-suspend" data-id="${H(c.id)}">Karte aussetzen</button></div></section>`;
}
function finishedView(){const remaining=dailyStats(data,now(),session.filter).due.length;
 if(session.extra){
  return `<div class="review-container">${header('WEITERLERNEN','Alle Wiederholungen erledigt!','Alle aktuell fälligen Wiederholungen sind bearbeitet.')}<div class="card" style="text-align:center"><div class="stat-num">${session.done}</div><p class="soft">Zusätzliche Wiederholungen in dieser Runde</p><div class="row wrap" style="justify-content:center"><button class="btn primary" data-action="stop-review">Zur Startseite</button></div></div></div>`;
 }
 const upcoming=data.cards.filter(c=>matchingCard(data,c,session.filter)&&c.schedule.reps>0&&c.schedule.dueAt>now())
  .sort((a,b)=>a.schedule.dueAt-b.schedule.dueAt).slice(0,3);
 const next=upcoming.length?`<div style="margin:20px auto;text-align:left;max-width:340px"><div class="eyebrow" style="margin-bottom:9px">NÄCHSTE WIEDERHOLUNGEN</div>${upcoming.map(c=>`<div class="list-row"><span class="tiny">${H(data.entries.find(e=>e.id===c.entryId)?.lemma||'Wort')}</span><span class="soft tiny">${formatReviewDate(c.schedule.dueAt)}</span></div>`).join('')}</div>`:'';
 return `<div class="review-container">${header('DEINE HEUTIGE ETAPPE','Gut gemacht!','Du hast deine Auswahl für heute bearbeitet.')}<div class="card" style="text-align:center"><div style="font-size:60px">✿</div><div class="stat-num">${session.done}</div><p class="soft">Bewertete Karten in dieser Runde</p><p class="help">${session.newDone} davon waren neue Übungen. ${remaining} bereits gelernte Karten sind noch fällig (einschließlich zurückgestellter Übungen).</p>${next}<div class="row wrap" style="justify-content:center"><button class="btn" data-action="stop-review">Zur Startseite</button><button class="btn primary" data-action="continue-learning">Weiterlernen</button></div></div></div>`;
}
function render(){const content=view==='home'?homeView():view==='words'?wordsView():view==='collections'?collectionsView():view==='settings'?settingsView():view==='study'?studyView():homeView();$('#main').innerHTML=content;$('#desktop-nav').innerHTML=navHtml();$('#mobile-nav').innerHTML=navHtml();document.querySelector('.sidebar-support').hidden=view==='study';}
function startReview(){const queue=buildQueue(data,filter,now());if(!queue.length){toast('Keine weiteren Karten im heutigen Lernplan.');render();return;}
 session={mode:'learn',queue:queue.map(c=>c.id),index:0,filter:{...filter},revealed:false,done:0,newDone:0};view='study';render();}
function openContinueDialog(options=filter){
 const reviewQueue=additionalQueue('reviews',options),newQueue=additionalQueue('new',options);
 const targetReached=dailyStats(data,now(),options).reviewedToday>=data.settings.maxDaily;
 const choices=`${reviewQueue.length?'<button class="btn primary" data-action="start-additional" data-kind="reviews">Weitere Wiederholungen</button>':''}${newQueue.length?'<button class="btn primary" data-action="start-additional" data-kind="new">Neue Übungen lernen</button>':''}`;
 const empty=options.collection!=='all'?'Für diese Sammlung sind aktuell keine weiteren Übungen verfügbar.':'Aktuell sind keine weiteren Übungen verfügbar.';
 const prompt=targetReached?'Du hast dein Tagesziel erreicht. Möchtest du noch etwas weiterlernen?':'Dein empfohlener Lernumfang ist geschafft. Möchtest du noch etwas weiterlernen?';
 openDialog(`<div class="modal-header"><h2 class="h2">Weiterlernen</h2><button class="icon-btn" data-action="close-dialog" aria-label="Schließen">✕</button></div><div class="modal-content"><p class="help">${prompt}</p>${choices?`<div class="row wrap">${choices}</div>`:`<div class="notice">${empty}</div><div class="field" style="margin-top:14px"><label for="continue-collection">Andere Sammlung wählen</label><select class="select" id="continue-collection">${collectionOptions(options.collection)}</select></div><button class="btn" data-action="change-learning-collection" style="margin-top:12px">Sammlung auswählen</button>`}<div class="modal-footer"><button class="btn" data-action="close-dialog">Schließen</button></div></div>`);
}
function startAdditionalLearning(kind){
 const options={...filter},queue=additionalQueue(kind,options);
 if(!queue.length){openContinueDialog(options);return;}
 closeDialog();session={mode:'learn',queue:queue.map(c=>c.id),index:0,filter:options,revealed:false,done:0,newDone:0,extra:true};view='study';render();
}
function refreshAdditionalReviewQueue(){
 const at=now();
 if(!session||session.mode!=='learn')return;
 const ordinary=buildQueue(data,session.filter,at,Math.random,{mode:'additional-reviews',excludeCardId:session.lastGradedCardId});
 const early=earlyTenMinuteCards(data,session.filter,at,session.lastGradedCardId);
 const pending=session.queue.slice(session.index).filter(cardId=>{
  const card=data.cards.find(c=>c.id===cardId);
  return card?.schedule?.dueAt<=at||early.some(item=>item.id===cardId);
 });
 const queueIds=[...new Set([
  ...ordinary.map(card=>card.id),
  ...pending,
  ...early.map(card=>card.id)
 ])];
 session.queue=queueIds;
 session.index=0;
}
function grade(grade){if(!session||session.mode==='practice'||!session.revealed||session.busy)return;session.busy=true;
 try{const c=data.cards.find(c=>c.id===session.queue[session.index]);if(!c)return;
 const result=recordGrade(data,c.id,grade,now());session.done++;if(result.wasNew)session.newDone++;session.lastGradedCardId=c.id;session.index++;session.revealed=false;refreshAdditionalReviewQueue();persist();render();}finally{session.busy=false;}}
/** Separate free-practice setup: meaning is the default, regardless of scheduled Lernen filters. */
function openPracticeSetup(){
 openDialog(`<div class="modal-header"><h2 class="h2">Freies Üben</h2><button class="icon-btn" data-action="close-dialog" aria-label="Schließen">✕</button></div>
 <div class="modal-content">
  <p class="help">Übe beliebig oft – ohne Tageslimit und ohne Änderung deines FSRS-Lernstands.</p>
  <div class="field"><label for="practice-type">Übungstyp</label><select class="select" id="practice-type">
   <option value="meaning" selected>Bedeutungen</option><option value="all">Alle Übungstypen</option>
   <option value="article">Artikel</option><option value="prep">Präpositionen</option><option value="plural">Pluralformen</option>
  </select></div>
  <div class="field" style="margin-top:14px"><label for="practice-collection">Sammlung</label><select class="select" id="practice-collection">${collectionOptions(filter.collection)}</select></div>
  <label class="checkline" style="margin-top:14px"><input type="checkbox" id="practice-hard"> Nur schwierige Karten</label>
  <label class="checkline" style="margin-top:8px"><input type="checkbox" id="practice-ten-minute"> Nur heute mit „10 Min.“ bewertete Karten</label>
  <div id="practice-available" role="status" aria-live="polite"></div>
  <div class="modal-footer"><button class="btn" data-action="close-dialog">Abbrechen</button><button class="btn primary" id="practice-go" data-action="confirm-practice">Üben starten</button></div>
 </div>`);
 updatePracticeAvailability();
}
function selectedPracticeFilter(){return {type:$('#practice-type')?.value||'meaning',collection:$('#practice-collection')?.value||'all',hardOnly:$('#practice-hard')?.checked||false,tenMinute:$('#practice-ten-minute')?.checked||false};}
function updatePracticeAvailability(){
 if(!$('#practice-available'))return;
 const options=selectedPracticeFilter(),count=filteredCards(options.type,options.collection,options.hardOnly,options.tenMinute).length;
 const unavailable=options.tenMinute?'<strong>Heute noch keine Karte mit „10 Min.“ bewertet.</strong><br>Bewerte eine Karte beim Lernen mit „10 Min.“ – sie wird danach für dieses Üben verfügbar.'
  :options.type==='prep'&&!filteredCards('prep',options.collection,false,false).length?'<strong>Keine Präpositionsübungen verfügbar.</strong><br>Füge Verben mit einer bestätigten Präposition und einem Kasus hinzu, um diese Übungen freizuschalten.'
  :'Keine passenden Übungen verfügbar. Füge neue Wörter hinzu oder passe die Filter an.';
 $('#practice-available').innerHTML=count?`<p class="help">${count} passende Übungen verfügbar.</p>`:`<div class="notice">${unavailable}<br><button class="btn sm" data-action="practice-open-words" style="margin-top:10px">Wörter öffnen</button></div>`;
 $('#practice-go').disabled=!count;
}
function startPractice(options=selectedPracticeFilter()){
 const cards=shuffle(filteredCards(options.type,options.collection,options.hardOnly,options.tenMinute));
 if(!cards.length){updatePracticeAvailability();return;}
 closeDialog();session={mode:'practice',queue:cards.map(c=>c.id),index:0,filter:{...options},revealed:false,done:0,newDone:0};view='study';render();
}
function nextPractice(){if(!session||session.mode!=='practice')return;
 const prior=session.queue[session.index];session.done++;session.index++;
 if(session.index>=session.queue.length){
  const cards=shuffle(filteredCards(session.filter.type,session.filter.collection,session.filter.hardOnly,session.filter.tenMinute));
  if(!cards.length){route('home');return;}
  if(cards.length>1&&cards[0].id===prior){const first=cards.shift();cards.push(first);}
  session.queue=cards.map(c=>c.id);session.index=0;
 }
 session.revealed=false;session.writtenSentence='';session.sentenceWritingVisible=false;render();
}
function download(name,text,mime='application/json'){const blob=new Blob([text],{type:mime});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2500);}
async function exportBackup(){
 exportInProgress=true;
 const now=new Date();
 const backup=createFullBackup(data,APP_VERSION,now);
 const text=JSON.stringify(backup,null,2);
 const filename=localBackupFilename(now);
 const blob=new Blob([text],{type:'application/json;charset=utf-8'});
 if(window.showSaveFilePicker){
  try{
   const handle=await window.showSaveFilePicker({suggestedName:filename,types:[{description:'Wortnebel-Sicherung',accept:{'application/json':['.json']}}]});
   const writable=await handle.createWritable();await writable.write(blob);await writable.close();toast('Sicherung gespeichert.');
    markBackupExported(data.settings, (data.reviewLog||[]).filter(log=>typeof log.cardId==='string').length, Date.now(), ensureBackupReminderMetadata(data.settings).revision);
    persist();
   exportInProgress=false;return;
  }catch(ex){exportInProgress=false;if(ex?.name==='AbortError')return;}
 }
 const file=new File([blob],filename,{type:'application/json'});
 if(navigator.share&&navigator.canShare?.({files:[file]})){
  try{await navigator.share({files:[file],title:'Wortnebel-Sicherung'});markBackupExported(data.settings,(data.reviewLog||[]).filter(log=>typeof log.cardId==='string').length,Date.now(),ensureBackupReminderMetadata(data.settings).revision);persist();toast('Sicherung geteilt.');exportInProgress=false;return;}
  catch(ex){exportInProgress=false;if(ex?.name==='AbortError')return;}
 }
 download(filename,text);
 markBackupExported(data.settings,(data.reviewLog||[]).filter(log=>typeof log.cardId==='string').length,Date.now(),ensureBackupReminderMetadata(data.settings).revision);
 persist();
 toast('Sicherung heruntergeladen.');
 exportInProgress=false;
}
function openDialog(body){$('#dialog-body').innerHTML=body;$('#edit-dialog').showModal();}
function closeDialog(){lookupCounter++;pendingFullBackup=null;pendingCollectionId=null;$('#edit-dialog').close();editing=null;}
function field(name,label,value='',opts={}){const id='edit-'+name;const type=opts.type||'text';return `<div class="field"><label for="${id}">${label}</label>${opts.multiline?`<textarea class="textarea" id="${id}" ${opts.rows?`rows="${opts.rows}"`:''} placeholder="${H(opts.placeholder||'')}">${H(value)}</textarea>`:`<input class="input" id="${id}" type="${type}" value="${H(value)}" placeholder="${H(opts.placeholder||'')}" ${opts.required?'required':''}>`}</div>`;}
function entryDialog(id=null,preselectedCollectionId=null){const e=id?data.entries.find(x=>x.id===id):null;editing=e?.id||'new';
 const relations=(e?.relations||[]).map(r=>`${r.preposition} + ${r.case==='Dativ'?'Dat.':'Akk.'} | ${r.context||''} | ${r.example||''}`).join('\n');
 const examples=Array.isArray(e?.examples)?e.examples:[e?.example||'','',''];
 const cols=data.collections.map(c=>`<label class="checkline"><input type="checkbox" name="entry-collection" value="${H(c.id)}" ${(e?.collectionIds||[]) .includes(c.id)||( !e&&(preselectedCollectionId?preselectedCollectionId===c.id:pendingCollectionId===c.id))?'checked':''}> ${H(c.name)}</label>`).join('');
 const body=`<div class="modal-header"><h2 class="h2">${e?'Wort bearbeiten':'Neues Wort hinzufügen'}</h2><button class="icon-btn" data-action="close-dialog" aria-label="Schließen">✕</button></div>
 <form id="entry-form" class="modal-content"><div class="modal-grid">${field('lemma','Wort / Grundform',e?.lemma||'',{required:true,placeholder:'z. B. die Entscheidung'})}<div class="field"><label for="edit-pos">Wortart</label><select class="select" id="edit-pos"><option value="">Bitte auswählen</option>${[['noun','Nomen'],['verb','Verb'],['adjective','Adjektiv'],['adverb','Adverb'],['other','Andere']].map(([id,label])=>`<option value="${id}" ${e?.pos===id?'selected':''}>${label}</option>`).join('')}</select></div></div>
 <div class="row wrap" style="margin:13px 0"><button type="button" class="btn sm" data-action="lookup">✦ Ergänzen</button><span class="soft tiny" id="lookup-status">Wörterbuchvorschläge bitte prüfen.</span></div>
 <div class="modal-grid">${field('article','Artikel',e?.article||'',{placeholder:'der / die / das'})}${field('plural','Plural (mehrere mit ; trennen)',(e?.pluralForms||[]).join('; ')||e?.plural||'',{placeholder:'z. B. Bücher; alternative Form'})}</div>
 <div class="field" style="margin:12px 0"><label for="edit-pluralStatus">Pluralform</label><select class="select" id="edit-pluralStatus"><option value="unknown" ${!e?.pluralStatus||e.pluralStatus==='unknown'?'selected':''}>Noch nicht bestätigt</option><option value="verified" ${e?.pluralStatus==='verified'?'selected':''}>Geprüft und bestätigt</option><option value="none" ${e?.pluralStatus==='none'?'selected':''}>Kein gebräuchlicher Plural</option><option value="plural-only" ${e?.pluralStatus==='plural-only'?'selected':''}>Nur Plural</option></select><p class="help">Nur bestätigte Formen erzeugen Plural-Übungen. Wiktionary-Vorschläge bitte prüfen.</p></div>
 <div style="height:14px"></div>${field('meaning','Bedeutung (Deutsch)',e?.meaning||'',{multiline:true,rows:2,placeholder:'Kurze, eindeutige Erklärung auf Deutsch'})}
 <div style="height:14px"></div>${field('translation','Englisch (Übersetzung)',e?.translation||'',{placeholder:'English translation'})}
 <div style="height:14px"></div>${field('example','Beispielsatz 1',examples[0]||'',{multiline:true,rows:2,placeholder:'Ein natürlicher deutscher Beispielsatz.'})}
 <div style="height:14px"></div>${field('example2','Beispielsatz 2',examples[1]||'',{multiline:true,rows:2,placeholder:'Ein weiterer deutscher Beispielsatz.'})}
 <div style="height:14px"></div>${field('example3','Beispielsatz 3',examples[2]||'',{multiline:true,rows:2,placeholder:'Ein weiterer deutscher Beispielsatz.'})}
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
 const examples=[val('example'),val('example2'),val('example3')];
 const entry={lemma,pos,article,plural:pluralForms[0]||'',pluralForms,pluralStatus,pluralVerified:pluralStatus==='verified'&&pluralForms.length>0,pluralSource:$('#edit-plural')?.dataset.source||(existing?.pluralSource||'Vom Nutzer bestätigt'),pluralCheckedAt:pluralStatus==='verified'&&pluralForms.length?Date.now():0,meaning:val('meaning'),translation:val('translation'),example:examples[0],examples,synonyms:val('synonyms'),antonyms:val('antonyms'),source:val('source'),relations,lang:existing?.lang||'de',collectionIds:Array.from(document.querySelectorAll('input[name="entry-collection"]:checked')).map(x=>x.value)};
 try{
  if(existing){updateEntry(data,existing.id,entry);}
  else{
   const globalMatch=data.entries.find(x=>x.lang==='de'&&normalizeLemma(x.lemma).toLocaleLowerCase('de-DE')===normalizeLemma(lemma).toLocaleLowerCase('de-DE'));
   if(globalMatch){
    const assign=confirm(`„${globalMatch.lemma}“ existiert bereits. Soll dieses Wort der gewählten Sammlung hinzugefügt werden?`);
    if(!assign)return false;
    globalMatch.collectionIds=[...new Set([...(globalMatch.collectionIds||[]),...(entry.collectionIds||[])])];
    syncCards(data);
    markMeaningfulChange(data.settings);
   }else addEntry(data,entry);
  }
  if(!persist())return false;
  closeDialog();pendingCollectionId=null;render();toast(existing?'Wort aktualisiert.': 'Wort gespeichert oder der Sammlung zugeordnet.');return true;
 }catch(ex){alert(ex.message);return false;}
}
async function lookupForm(){const word=$('#edit-lemma')?.value?.trim();if(!word)return;
 const status=$('#lookup-status');if(!data.settings.lookupConsent){status.textContent='Online-Suche aus; lokale Einträge werden geprüft.';}
 const req=++lookupCounter;status.textContent='Suche läuft …';
 try{const {result,notice}=await lookupVocabulary(word,{consent:data.settings.lookupConsent});
  if(!lookupResponseIsCurrent(req,lookupCounter,$('#edit-dialog').open,$('#edit-lemma')?.value?.trim(),word))return;
  if(!result){status.textContent=notice||'Keine Wörterbuchinformationen gefunden. Deine Angaben wurden nicht verändert.';return;}
  for(const name of ['meaning','translation','article','synonyms','antonyms','pos','source']){
   const el=$('#edit-'+name);if(el&&result[name]!==undefined)el.value=String(result[name]).slice(0,4000);
  }
  const examples=Array.from({length:3},(_,i)=>result.examples?.[i]||'');
  for(const [i,name] of ['example','example2','example3'].entries())if($(`#edit-${name}`))$(`#edit-${name}`).value=examples[i];
  const pl=$('#edit-pluralStatus');if(pl&&result.pluralStatus)pl.value=result.pluralStatus;
  if($('#edit-plural')){if(result.pluralForms?.length)$('#edit-plural').value=result.pluralForms.join('; ');else if(result.plural)$('#edit-plural').value=result.plural;}
  if(result.pluralSource&&$('#edit-plural'))$('#edit-plural').dataset.source=result.pluralSource;
  status.textContent=notice;$('#entry-notice').textContent='Automatisch ausgefüllte Angaben bitte prüfen. Präpositionen werden nicht ohne verlässliche Quelle ergänzt.';
 }catch(ex){if(!lookupResponseIsCurrent(req,lookupCounter,$('#edit-dialog').open,$('#edit-lemma')?.value?.trim(),word))return;status.textContent='Suche fehlgeschlagen: '+ex.message+' Deine Angaben wurden nicht verändert.';}}
function collectionDialog(id=null){const c=data.collections.find(c=>c.id===id);editing=c?.id||'new-collection';openDialog(`<div class="modal-header"><h2 class="h2">${c?'Sammlung bearbeiten':'Neue Sammlung'}</h2><button class="icon-btn" data-action="close-dialog">✕</button></div><form id="collection-form" class="modal-content">${field('col-name','Name der Sammlung',c?.name||'',{required:true,placeholder:'z. B. Arbeit und Technik'})}<div class="modal-footer"><button type="button" class="btn" data-action="close-dialog">Abbrechen</button>${c?`<button type="button" class="btn warn" data-action="delete-collection" data-id="${H(c.id)}">Löschen</button>`:''}<button class="btn primary" type="submit">Speichern</button></div></form>`);}
function saveCollection(){const name=$('#edit-col-name').value.trim();if(!name){alert('Bitte Namen angeben.');return;}
 try{if(editing==='new-collection')addCollection(data,name);else{const c=data.collections.find(c=>c.id===editing);if(!c)throw Error('Sammlung fehlt.');c.name=name;markMeaningfulChange(data.settings);}
 persist();closeDialog();render();toast('Sammlung gespeichert.');}catch(ex){alert(ex.message);}}
function suspendCard(id){const c=data.cards.find(x=>x.id===id);if(!c)return;c.suspended=!c.suspended;persist();if(session&&c.suspended){session.index++;session.revealed=false;}render();toast(c.suspended?'Karte ausgesetzt.':'Karte aktiviert.');}
async function restoreBackup(file){
 try{
  const raw=JSON.parse(await file.text());
  validateFullBackup(raw);
  const preview=previewFullBackup(raw);
  if(preview.legacy){
   const migrated=readData(structuredClone(raw));
   preview.entries=migrated.entries.length;
   preview.collections=migrated.collections.length;
   preview.cards=migrated.cards.length;
   preview.reviewLog=migrated.reviewLog.length;
  }
  const parsed=readData(structuredClone(raw));
  pendingFullBackup=parsed;
  const created=formatBackupDate(preview.createdAt);
  openDialog(`<div class="modal-header"><h2 class="h2">Backup wiederherstellen</h2><button class="icon-btn" data-action="cancel-full-restore" aria-label="Schließen">✕</button></div>
   <div class="modal-content"><p><strong>Datei:</strong> <code>${H(file.name)}</code></p><ul class="backup-preview"><li>Erstellt am: ${H(created)}</li><li>Wörter: ${preview.entries}</li><li>Sammlungen: ${preview.collections}</li><li>Übungskarten: ${preview.cards}</li><li>Wiederholungen: ${preview.reviewLog}</li></ul><div class="notice alert">Achtung: Beim Wiederherstellen werden deine aktuellen Lerndaten durch die Daten aus dieser Sicherung ersetzt.</div><div class="modal-footer backup-footer"><button class="btn" data-action="cancel-full-restore">Abbrechen</button><button class="btn" data-action="save-before-restore">Aktuelle Daten zuerst sichern</button><button class="btn primary" data-action="confirm-full-restore">Backup wiederherstellen</button></div></div>`);
 }catch(ex){pendingFullBackup=null;alert('Die Sicherung konnte nicht importiert werden: '+ex.message);}finally{$('#backup-input').value='';}
}
function confirmFullRestore(){
 if(!pendingFullBackup)return;
 try{
  resetBackupReminderForRestore(pendingFullBackup.settings);
  const serialized=JSON.stringify(pendingFullBackup);
  localStorage.setItem(KEY,serialized);
  migrationBlocked=false;
  data=pendingFullBackup;
  pendingFullBackup=null;
  filter={type:'all',collection:'all',hardOnly:false};
  closeDialog();
  route('home');
  toast(`${data.entries.length} Wörter und ${data.cards.length} Übungen wiederhergestellt.`);
 }catch(ex){pendingFullBackup=null;alert('Die Sicherung konnte nicht wiederhergestellt werden: '+ex.message);}
}
function closeAnyDialog(){if($('#edit-dialog').open)closeDialog();}
function updateLearningPlanPercentages(){
 const enabled=Array.from(document.querySelectorAll('.learning-plan-enabled')).filter(input=>input.checked);
 const total=enabled.reduce((sum,input)=>{
  const weight=Array.from(document.querySelectorAll('.learning-plan-weight input')).find(el=>el.id===`learn-weight-${input.dataset.collection}`);
  return sum+Math.max(0,Number(weight?.value)||0);
 },0);
 for(const input of enabled){
  const weight=Array.from(document.querySelectorAll('.learning-plan-weight input')).find(el=>el.id===`learn-weight-${input.dataset.collection}`);
  const percent=Array.from(document.querySelectorAll('.learning-plan-percent')).find(el=>el.dataset.percentFor===input.dataset.collection);
  if(percent)percent.textContent=`${total>0?Math.round((Math.max(0,Number(weight?.value)||0)/total)*100):0} %`;
 }
 for(const percent of document.querySelectorAll('.learning-plan-percent'))if(!enabled.some(input=>input.dataset.collection===percent.dataset.percentFor))percent.textContent='0 %';
}
function saveSettingNumber(id,key,min,max,divisor=1){
 const input=$('#'+id);if(!input)return;
 const raw=input.value.trim();const number=Number(raw);
 const valid=raw!==''&&Number.isFinite(number)&&number>=min&&number<=max;
 if(!valid){
  const current=divisor===100?Math.round(data.settings[key]*100):data.settings[key];
  input.value=String(current);
  alert(`Ungültiger Wert. Erlaubt sind ${min} bis ${max}.`);
  return;
 }
 data.settings[key]=number/divisor;
 persist();
}
function saveLearningPlan(){
 ensureLearningPlan(data);
 for(const collection of data.collections){
  const enabled=Array.from(document.querySelectorAll('.learning-plan-enabled')).find(input=>input.dataset.collection===collection.id)?.checked!==false;
  const types=Array.from(document.querySelectorAll('.learning-plan-type:checked')).filter(input=>input.dataset.collection===collection.id).map(input=>input.value);
  if(enabled&&types.length===0){
   const first=Array.from(document.querySelectorAll(`.learning-plan-type[data-collection="${collection.id}"]`)).find(input=>!input.disabled);
   if(first){first.checked=true;types.push(first.value);}
   else{alert(`Bei „${collection.name}“ ist kein gültiger Übungstyp verfügbar.`);return;}
  }
  const weightInput=$('#learn-weight-'+collection.id);
  const weight=weightInput?Number(weightInput.value):100;
  if(!Number.isFinite(weight)||weight<0||weight>100){
   if(weightInput)weightInput.value=String(data.settings.learningPlan.collections[collection.id]?.weight??100);
   alert('Die Gewichtung muss zwischen 0 und 100 liegen.');
   return;
  }
  data.settings.learningPlan.collections[collection.id]={enabled,types,weight};
 }
 persist();
}
async function loadTextAsset(url){const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw Error('Datei konnte nicht geladen werden: '+url);return r.text();}
async function loadStarterList(filename){return JSON.parse(await loadTextAsset(`./data/${filename}`));}
async function addStarterVocabulary(){
 try{
  const lists=[];
  for(const filename of STARTER_LISTS)lists.push(await loadStarterList(filename));
  let added=0;
  for(const list of lists)added+=mergeVocabulary(data,list,'skip').added;
  persist();localStorage.setItem(STARTER_LISTS_KEY,'1');render();
  if(added)toast(`${added} Starterwörter hinzugefügt.`);
 }catch(ex){console.error(ex);toast('Starterwortschätze konnten nicht vollständig geladen werden. Bitte später erneut versuchen.');}
}
async function previewVocabularyFile(file){
 try{
  const raw=JSON.parse(await file.text());const stats=importAnalysis(data,raw);if(stats.conflicts.length)throw Error('Wortart-Konflikt: '+stats.conflicts.map(x=>x.lemma).join(', '));pendingVocabulary=raw;
  const examples=stats.list.entries.slice(0,16).map(e=>`<tr><td>${H(e.article?e.article+' '+e.lemma:e.lemma)}</td><td>${H(e.pos)}</td><td>${H(e.meaning||'–')}</td><td>${data.entries.some(x=>x.lang==='de'&&normalizeLemma(x.lemma).toLocaleLowerCase('de-DE')===normalizeLemma(e.lemma).toLocaleLowerCase('de-DE'))?'Bereits vorhanden':'Neu'}</td></tr>`).join('');
  openDialog(`<div class="modal-header"><h2 class="h2">Wortliste prüfen</h2><button class="icon-btn" data-action="close-dialog">✕</button></div><div class="modal-content"><p class="help"><strong>${stats.list.entries.length} Wörter</strong> in „${H(stats.list.collection)}“ · ${stats.newCount} neue · ${stats.duplicateCount} Duplikate</p><div class="preview-scroll"><table class="import-preview"><thead><tr><th>Wort</th><th>Wortart</th><th>Bedeutung</th><th>Status</th></tr></thead><tbody>${examples}</tbody></table></div>${stats.list.entries.length>16?`<p class="help">Vorschau: erste 16 von ${stats.list.entries.length} Wörtern.</p>`:''}<p class="help">Keine vorhandenen FSRS-Zeitpläne werden überschrieben. Duplikate können übersprungen oder nur in leeren Feldern ergänzt werden.</p><div class="modal-footer"><button class="btn" data-action="close-dialog">Abbrechen</button><button class="btn" data-action="confirm-vocab-import" data-mode="skip">Duplikate überspringen</button><button class="btn primary" data-action="confirm-vocab-import" data-mode="fill">Leere Felder ergänzen</button></div></div>`);
 }catch(ex){alert('Wortliste kann nicht importiert werden: '+ex.message);}finally{$('#vocab-input').value='';}
}
function finishVocabularyImport(mode){if(!pendingVocabulary)return;
 try{const result=mergeVocabulary(data,pendingVocabulary,mode);ensureLearningPlan(data);markMeaningfulChange(data.settings);persist();pendingVocabulary=null;closeDialog();render();toast(`${result.added} neue Wörter, ${result.merged} ergänzt, ${result.skipped} übersprungen.`);}catch(ex){alert(ex.message);}
}
function handler(event){const button=event.target.closest('[data-action]');if(!button)return;const action=button.dataset.action,id=button.dataset.id;
 if(action==='nav'){route(id);return;}
 if(action==='new-entry'){entryDialog();return;}
 if(action==='add-word-collection'){pendingCollectionId=id;entryDialog(null,id);return;}
 if(action==='edit-entry'){entryDialog(id);return;}
 if(action==='close-dialog'){closeDialog();return;}
 if(action==='lookup'){lookupForm();return;}
 if(action==='start-review'){startReview();return;}
 if(action==='start-practice'){openPracticeSetup();return;}
 if(action==='confirm-practice'){startPractice();return;}
 if(action==='practice-open-words'){closeDialog();route('words');return;}
 if(action==='next-practice'){nextPractice();return;}
 if(action==='continue-learning'){openContinueDialog();return;}
 if(action==='start-additional'){startAdditionalLearning(button.dataset.kind);return;}
 if(action==='change-learning-collection'){filter.collection=$('#continue-collection').value;closeDialog();route('home');return;}
 if(action==='review-collection'){filter.collection=id;filter.type='all';route('home');startReview();return;}
 if(action==='reveal'&&session){session.revealed=true;render();return;}
 if(action==='write-sentence'&&session){session.sentenceWritingVisible=true;render();return;}
 if(action==='grade'){grade(button.dataset.grade);return;}
 if(action==='stop-review'){route('home');return;}
 if(action==='restart-review'){const f=session?.filter||filter;filter=f;session=null;route('home');startReview();return;}
 if(action==='toggle-suspend'){suspendCard(id);return;}
 if(action==='toggle-suspend-edit'){const card=data.cards.find(c=>c.id===id);if(card){card.suspended=!card.suspended;persist();button.textContent=card.suspended?'Reaktivieren':'Aussetzen';button.classList.toggle('warn',card.suspended);toast(card.suspended?'Karte ausgesetzt.':'Karte reaktiviert.');}return;}
 if(action==='new-collection'){collectionDialog();return;}
 if(action==='edit-collection'){collectionDialog(id);return;}
 if(action==='delete-collection'){
  const c=data.collections.find(c=>c.id===id);if(c&&confirm(`Sammlung „${c.name}“ löschen? Die Wörter bleiben erhalten.`)){
    data.collections=data.collections.filter(c=>c.id!==id);data.entries.forEach(e=>e.collectionIds=e.collectionIds.filter(x=>x!==id));ensureLearningPlan(data);markMeaningfulChange(data.settings);persist();closeDialog();render();toast('Sammlung gelöscht.');}
  return;
 }
 if(action==='delete-entry'){
  const e=data.entries.find(x=>x.id===id);if(e&&confirm(`„${e.lemma}“ und alle zugehörigen Übungen samt Lernstand endgültig löschen?`)){
    deleteEntry(data,id);persist();closeDialog();render();toast('Wort gelöscht.');}return;
 }
 if(action==='save-settings'){saveSettings();return;}
 if(action==='dismiss-backup-reminder'){dismissBackupReminder(data.settings,now());persist();render();return;}
 if(action==='open-release-notes'){openReleaseNotes();return;}
 if(action==='close-release-notes'){closeDialog();return;}
 if(action==='acknowledge-release'){acknowledgeRelease();return;}
 if(action==='defer-update'){updatePromptVisible=false;closeDialog();return;}
 if(action==='activate-update'){
  applyWaitingUpdate();
  return;
 }
 if(action==='export'){exportBackup();return;}
 if(action==='import'){$('#backup-input').click();return;}
 if(action==='cancel-full-restore'){pendingFullBackup=null;closeDialog();return;}
 if(action==='save-before-restore'){exportBackup();return;}
 if(action==='confirm-full-restore'){confirmFullRestore();return;}
 if(action==='import-vocab'){$('#vocab-input').click();return;}
 if(action==='confirm-vocab-import'){finishVocabularyImport(button.dataset.mode);return;}
 if(action==='copy-ai-prompt'){loadTextAsset('./data/ai-vocabulary-prompt.txt').then(t=>navigator.clipboard?.writeText?navigator.clipboard.writeText(t).then(()=>toast('KI-Prompt kopiert.')).catch(()=>prompt('Bitte kopieren:',t)):prompt('Bitte kopieren:',t)).catch(e=>alert(e.message));return;}
 if(action==='download-ai-prompt'){loadTextAsset('./data/ai-vocabulary-prompt.txt').then(t=>download('Wortnebel_AI_Vocabulary_Prompt.txt',t,'text/plain;charset=utf-8')).catch(e=>alert(e.message));return;}
 if(action==='download-vocab-schema'){loadTextAsset('./data/wortnebel-vocabulary.schema.json').then(t=>download('Wortnebel_Vocabulary_Schema.json',t)).catch(e=>alert(e.message));return;}
}
document.addEventListener('click',handler);
document.addEventListener('submit',event=>{if(event.target.id==='entry-form'){event.preventDefault();saveEntry(event.target);}else if(event.target.id==='collection-form'){event.preventDefault();saveCollection();}});
document.addEventListener('change',event=>{
 if(event.target.id==='set-retention')saveSettingNumber('set-retention','retention',80,95,100);
 if(event.target.id==='set-maxDaily')saveSettingNumber('set-maxDaily','maxDaily',5,300);
 if(event.target.id==='set-newDaily')saveSettingNumber('set-newDaily','newDaily',0,300);
 if(event.target.id==='set-maxInterval')saveSettingNumber('set-maxInterval','maxInterval',30,36500);
 if(event.target.id==='set-resetHour')saveSettingNumber('set-resetHour','resetHour',0,23);
 if(event.target.classList?.contains('learning-plan-enabled')||event.target.classList?.contains('learning-plan-type')||event.target.id?.startsWith('learn-weight-'))saveLearningPlan();
 if(event.target.id==='filter-type'){filter.type=event.target.value;render();}
 if(event.target.id==='filter-collection'){filter.collection=event.target.value;render();}
 if(event.target.classList?.contains('learning-plan-enabled')||event.target.classList?.contains('learning-plan-weight'))updateLearningPlanPercentages();
 if(event.target.id?.startsWith('learn-weight-'))updateLearningPlanPercentages();
 if(event.target.id==='practice-hard'&&event.target.checked)$('#practice-ten-minute').checked=false;
 if(event.target.id==='practice-ten-minute'&&event.target.checked)$('#practice-hard').checked=false;
 if(['practice-hard','practice-ten-minute','practice-type','practice-collection'].includes(event.target.id))updatePracticeAvailability();
 if(event.target.id==='word-pos'){wordType=event.target.value;$('#word-list').innerHTML=wordList();}
 if(event.target.id==='word-col'){collectionFilter=event.target.value;$('#word-list').innerHTML=wordList();}
 if(event.target.id==='word-status'){wordStatus=event.target.value;$('#word-list').innerHTML=wordList();}
 if(event.target.id==='word-sort'){wordSort=event.target.value;$('#word-list').innerHTML=wordList();}
 if(event.target.id==='set-consent'){data.settings.lookupConsent=event.target.checked;persist();toast(event.target.checked?'Online-Abfragen erlaubt.':'Online-Abfragen deaktiviert.');}
 if(event.target.id==='backup-reminders-enabled'){ensureBackupReminderMetadata(data.settings).enabled=event.target.checked;persist();toast(event.target.checked?'Backup-Erinnerungen aktiviert.':'Backup-Erinnerungen deaktiviert.');}
 if(event.target.id==='edit-pluralStatus')event.target.dataset.touched='true';
 if(event.target.id==='edit-pos'&&event.target.value!=='noun'&&$('#edit-article')?.value===''){};
});
document.addEventListener('input',event=>{
 if(event.target.id==='word-search'){search=event.target.value;$('#word-list').innerHTML=wordList();}
 if(event.target.id==='edit-lemma'){
   lookupCounter++;
   const gender=articleFrom(event.target.value),pos=$('#edit-pos'),art=$('#edit-article');
   if(gender&&art&&!art.value)art.value=gender;
   if(gender&&pos&&!pos.value)pos.value='noun';
 }
 if(event.target.id==='written-sentence'&&session){session.writtenSentence=event.target.value;}
});
$('#backup-input').addEventListener('change',event=>{if(event.target.files[0])restoreBackup(event.target.files[0]);});
$('#vocab-input').addEventListener('change',event=>{if(event.target.files[0])previewVocabularyFile(event.target.files[0]);});
$('#edit-dialog').addEventListener('click',event=>{if(event.target.id==='edit-dialog')closeDialog();});
$('#edit-dialog').addEventListener('cancel',()=>{pendingFullBackup=null;});
document.addEventListener('keydown',event=>{if($('#edit-dialog').open)return;if(event.target instanceof HTMLElement&&(event.target.matches('input, textarea, select')||event.target.isContentEditable))return;if(view==='study'&&session){if(event.code==='Space'){event.preventDefault();if(!session.revealed){session.revealed=true;render();}}if(session.mode==='practice'&&session.revealed&&event.code==='ArrowRight'){event.preventDefault();nextPractice();}
 if(session.mode!=='practice'&&session.revealed&&['1','2','3','4'].includes(event.key)){event.preventDefault();grade(['again','hard','good','easy'][Number(event.key)-1]);}}});
render();
if(localStorage.getItem(STARTER_LISTS_KEY)!=='1')addStarterVocabulary();

async function setupUpdateSystem(){
 if(!('serviceWorker' in navigator)||location.protocol==='file:')return;
 try{
  const registration=await navigator.serviceWorker.register('./service-worker.js',{updateViaCache:'none'});
  if(registration.waiting){waitingWorker=registration.waiting;setTimeout(applyWaitingUpdate,600);}
  registration.addEventListener('updatefound',()=>{
   const worker=registration.installing;
   if(!worker)return;
   worker.addEventListener('statechange',()=>{
    if(worker.state==='installed'&&navigator.serviceWorker.controller){
     waitingWorker=worker;
     setTimeout(applyWaitingUpdate,600);
    }
   });
  });
  const check=async()=>{try{await registration.update();}catch(e){console.warn('Wortnebel Updateprüfung',e);}};
  check();
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){check();applyWaitingUpdate();}});
  window.addEventListener('online',check);
  updateCheckTimeout=setInterval(check,30*60*1000);
 }catch(e){console.warn('Wortnebel Service Worker',e);}
}

sessionStorage.removeItem('wortnebel-reload-once');
sessionStorage.removeItem('wortnebel-update-applied');
navigator.serviceWorker?.addEventListener('controllerchange',()=>{
 if(sessionStorage.getItem('wortnebel-reload-once')==='1')return;
 sessionStorage.setItem('wortnebel-reload-once','1');
 location.reload();
});

const previousRunningVersion=localStorage.getItem('wortnebel-last-running-version');
if(previousRunningVersion&&previousRunningVersion!==APP_VERSION&&!localStorage.getItem(updateAnnouncementKey(APP_VERSION))){
 setTimeout(()=>openReleaseNotes(),900);
}
localStorage.setItem('wortnebel-last-running-version',APP_VERSION);
setupUpdateSystem();
