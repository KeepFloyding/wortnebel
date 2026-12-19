import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCollection,
  addEntry,
  buildQueue,
  dailyStats,
  formatReviewDate,
  getEntryReviewSummary,
  getVocabularyRows,
  ensureLearningPlan,
  supportedTypesForCollection,
  newData,
  readData,
  recordGrade,
  updateEntry,
  practiceCards
} from '../model.js';
import {emptySchedule} from '../scheduler.js';

const DAY=86400000;
const AT=new Date(2026,10,29,12).getTime();

function setup({maxDaily=30,meaningDaily=5}={}){
 const data=newData();
 data.settings.maxDaily=maxDaily;
 data.settings.newDaily=meaningDaily;
 data.settings.newDailyByType={meaning:meaningDaily,article:5,prep:5,plural:5};
 return {data,a:addCollection(data,'Sammlung A'),b:addCollection(data,'Sammlung B')};
}

function addMeaning(data,collection,lemma){
 const entry=addEntry(data,{lemma,lang:'de',pos:'other',meaning:`Bedeutung ${lemma}`,translation:`English ${lemma}`,collectionIds:[collection.id]});
 const card=data.cards.find(c=>c.entryId===entry.id&&c.kind==='meaning-front');
 card.schedule=emptySchedule(AT);
 return {entry,card};
}

function setReviewed(card,dueAt=AT){
 card.schedule={...emptySchedule(dueAt-DAY),reps:1,lastReview:dueAt-DAY,dueAt,state:'review',stability:1,difficulty:5};
}

test('building a queue does not introduce its unanswered cards',()=>{
 const {data,a}=setup();
 for(let i=0;i<20;i++)addMeaning(data,a,`Wort ${i}`);
 const queue=buildQueue(data,{collection:a.id},AT,()=>0);
 assert.equal(queue.length,5);
 assert.equal(new Set(queue.map(card=>card.id)).size,queue.length);
 assert.ok(queue.every(card=>card.schedule.reps===0&&!card.introducedAt&&!card.lastIntroducedAt));
 assert.equal(dailyStats(data,AT,{collection:a.id}).introducedByType.meaning,0);
});

test('only answered new cards consume slots shared across collections',()=>{
 const {data,a,b}=setup();
 const aCards=[],bCards=[];
 for(let i=0;i<20;i++)aCards.push(addMeaning(data,a,`A-Wort ${i}`).card);
 for(let i=0;i<20;i++)bCards.push(addMeaning(data,b,`B-Wort ${i}`).card);
 const firstQueue=buildQueue(data,{collection:a.id},AT,()=>0);
 for(const card of firstQueue.slice(0,2))recordGrade(data,card.id,'good',AT);
 assert.ok(firstQueue.slice(2).every(card=>card.schedule.reps===0&&!card.introducedAt));
 const secondQueue=buildQueue(data,{collection:b.id},AT,()=>0);
 assert.equal(secondQueue.length,3);
 assert.ok(secondQueue.every(card=>bCards.includes(card)));
 assert.equal(dailyStats(data,AT,{collection:b.id}).introducedByType.meaning,2);
 assert.equal(aCards.filter(card=>card.schedule.reps===0).length,18);
});

test('loading old data clears only unreviewed queue-introduction markers',()=>{
 const {data,a}=setup();
 const abandoned=addMeaning(data,a,'Abgebrochen').card;
 abandoned.introducedAt=AT;abandoned.lastIntroducedAt=AT;abandoned.pendingIntroduction=true;
 abandoned.schedule.pendingIntroduction=true;
 const reviewed=addMeaning(data,a,'Bewertet').card;
 setReviewed(reviewed,AT+DAY);reviewed.introducedAt=AT;
 data.reviewLog.push({cardId:reviewed.id,entryId:reviewed.entryId,at:AT,grade:'good'});
 const scheduleBefore=structuredClone(reviewed.schedule);
 const loaded=readData(JSON.parse(JSON.stringify(data)));
 const cleaned=loaded.cards.find(card=>card.id===abandoned.id);
 const kept=loaded.cards.find(card=>card.id===reviewed.id);
 assert.equal(cleaned.introducedAt,undefined);
 assert.equal(cleaned.lastIntroducedAt,undefined);
 assert.equal(cleaned.pendingIntroduction,undefined);
 assert.equal(cleaned.schedule.pendingIntroduction,undefined);
 assert.deepEqual(kept.schedule,scheduleBefore);
 assert.equal(kept.introducedAt,AT);
 assert.equal(loaded.reviewLog.length,1);
});

test('V5 example migration preserves ids, schedules and creates three compatible slots',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'die Entscheidung',lang:'de',pos:'noun',article:'die',meaning:'Wahl',translation:'decision',example:'Eine Entscheidung ist nötig.',collectionIds:[a.id]});
 const card=data.cards.find(item=>item.entryId===entry.id&&item.kind==='meaning-front');
 setReviewed(card,AT);
 const raw=JSON.parse(JSON.stringify(data));
 raw.version=5;
 delete raw.entries.find(item=>item.id===entry.id).examples;
 raw.entries.find(item=>item.id===entry.id).example='Eine Entscheidung ist nötig.';
 const before=JSON.stringify(raw);
 const loaded=readData(raw);
 const loadedEntry=loaded.entries.find(item=>item.id===entry.id);
 const loadedCard=loaded.cards.find(item=>item.id===card.id);
 assert.deepEqual(loadedEntry.examples,['Eine Entscheidung ist nötig.','','']);
 assert.equal(loadedEntry.example,'Eine Entscheidung ist nötig.');
 assert.equal(loadedEntry.id,entry.id);
 assert.equal(loadedCard.id,card.id);
 assert.deepEqual(loadedCard.schedule,card.schedule);
 assert.equal(JSON.stringify(raw),before);
});

test('meaning reverse cards get independent IDs and schedules without changing front cards',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'go',collectionIds:[a.id]});
 const front=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-front');
 const reverse=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-reverse');
 front.schedule=emptySchedule(AT);reverse.schedule=emptySchedule(AT);
 assert.ok(front);
 assert.ok(reverse);
 assert.notEqual(front.id,reverse.id);
 setReviewed(front,AT);
 setReviewed(reverse,AT+DAY);
 const frontSchedule=structuredClone(front.schedule);
 const reverseSchedule=structuredClone(reverse.schedule);
 updateEntry(data,entry.id,{translation:'walk'});
 assert.equal(front.id,data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-front').id);
 assert.equal(reverse.id,data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-reverse').id);
 assert.deepEqual(front.schedule,frontSchedule);
 assert.deepEqual(reverse.schedule,reverseSchedule);
});

test('Lernplan migrates generic meaning to both directions',()=>{
 const {data,a}=setup();
 addMeaning(data,a,'Migration');
 data.settings.learningPlan.collections[a.id]={enabled:true,types:['meaning'],weight:100};
 ensureLearningPlan(data);
 assert.deepEqual(data.settings.learningPlan.collections[a.id].types,['meaning-front','meaning-reverse']);
});

test('both meaning directions can be introduced in one session and remain spaced',()=>{
 const {data,a}=setup({meaningDaily:2});
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'go',collectionIds:[a.id]});
 ensureLearningPlan(data);
 data.settings.learningPlan.collections[a.id]={enabled:true,types:['meaning-front','meaning-reverse'],weight:100};
 const front=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-front');
 const reverse=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-reverse');
 front.schedule=emptySchedule(AT);reverse.schedule=emptySchedule(AT);
 const queue=buildQueue(data,{collection:a.id},AT,()=>0);
 assert.deepEqual(queue.map(card=>card.id),[front.id,reverse.id]);
 assert.equal(queue.length,2);
});

test('collection direction controls enable a shared entry from either collection',()=>{
 const {data,a,b}=setup();
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'go',collectionIds:[a.id,b.id]});
 ensureLearningPlan(data);
 data.settings.learningPlan.collections[a.id]={enabled:true,types:['meaning-front'],weight:100};
 data.settings.learningPlan.collections[b.id]={enabled:true,types:['meaning-reverse'],weight:100};
 const front=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-front');
 const reverse=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-reverse');
 front.schedule=emptySchedule(AT);reverse.schedule=emptySchedule(AT);
 assert.deepEqual(buildQueue(data,{collection:a.id},AT,()=>0).map(card=>card.id),[front.id]);
 assert.deepEqual(buildQueue(data,{collection:b.id},AT,()=>0).map(card=>card.id),[reverse.id]);
 assert.deepEqual(buildQueue(data,{},AT,()=>0).map(card=>card.id).sort(),[front.id,reverse.id].sort());
});

test('one-slot queue introduces one direction and re-enabling preserves progress',()=>{
 const {data,a}=setup({meaningDaily:1});
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'go',collectionIds:[a.id]});
 ensureLearningPlan(data);
 data.settings.learningPlan.collections[a.id]={enabled:true,types:['meaning-front','meaning-reverse'],weight:100};
 const front=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-front');
 const reverse=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-reverse');
 front.schedule=emptySchedule(AT);reverse.schedule=emptySchedule(AT);
 const queue=buildQueue(data,{collection:a.id},AT,()=>0);
 assert.equal(queue.length,1);
 assert.ok([front.id,reverse.id].includes(queue[0].id));
 data.settings.learningPlan.collections[a.id].types=['meaning-front'];
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(card=>card.id===reverse.id),false);
 reverse.schedule={...reverse.schedule,reps:2,stability:4,difficulty:5,dueAt:AT+DAY,state:'review'};
 const scheduleBefore=structuredClone(reverse.schedule);
 data.settings.learningPlan.collections[a.id].types=['meaning-front','meaning-reverse'];
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(card=>card.id===reverse.id),false);
 assert.deepEqual(reverse.schedule,scheduleBefore);
});

test('meaning cards are skipped when the translation is empty',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'',collectionIds:[a.id]});
 assert.equal(data.cards.some(card=>card.entryId===entry.id&&card.kind==='meaning-front'),false);
 assert.equal(data.cards.some(card=>card.entryId===entry.id&&card.kind==='meaning-reverse'),false);
 assert.equal(supportedTypesForCollection(data,a.id).some(type=>type.startsWith('meaning-')),false);
});

test('either successful meaning direction unlocks grammar progression',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'die Entscheidung',lang:'de',pos:'noun',article:'die',meaning:'Wahl',translation:'decision',plural:'Entscheidungen',pluralForms:['Entscheidungen'],pluralVerified:true,pluralStatus:'verified',collectionIds:[a.id]});
 ensureLearningPlan(data);
 data.settings.learningPlan.collections[a.id]={enabled:true,types:['meaning-reverse','article'],weight:100};
 const reverse=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-reverse');
 const article=data.cards.find(card=>card.entryId===entry.id&&card.kind==='article');
 reverse.schedule=emptySchedule(AT-DAY);article.schedule=emptySchedule(AT);
 recordGrade(data,reverse.id,'good',AT-DAY);
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(card=>card.id===article.id),true);
});

test('daily statistics track each meaning direction separately while deduplicating words',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',translation:'go',collectionIds:[a.id]});
 const front=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-front');
 const reverse=data.cards.find(card=>card.entryId===entry.id&&card.kind==='meaning-reverse');
 recordGrade(data,front.id,'good',AT);
 recordGrade(data,reverse.id,'good',AT+60000);
 const stats=dailyStats(data,AT+60000,{collection:a.id});
 assert.deepEqual(stats.introducedByDirection,{'meaning-front':1,'meaning-reverse':1});
 assert.deepEqual(stats.gradedByDirection,{'meaning-front':1,'meaning-reverse':1});
 assert.equal(stats.newWordsToday,1);
});

test('malformed example arrays fail without mutating the original V5 data',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'gehen',lang:'de',pos:'verb',meaning:'move',example:'Ich gehe.',collectionIds:[a.id]});
 const raw=JSON.parse(JSON.stringify(data));
 raw.version=5;
 raw.entries.find(item=>item.id===entry.id).examples=['eins','zwei','drei','vier'];
 const before=JSON.stringify(raw);
 assert.throws(()=>readData(raw),/höchstens drei/);
 assert.equal(JSON.stringify(raw),before);
});

test('grading a new card records its introduction once',()=>{
 const {data,a}=setup();
 const {card}=addMeaning(data,a,'Erstes Wort');
 recordGrade(data,card.id,'good',AT);
 const introducedAt=card.introducedAt;
 recordGrade(data,card.id,'good',AT+DAY);
 assert.equal(card.introducedAt,introducedAt);
 assert.equal(dailyStats(data,AT).introducedByType.meaning,1);
});

test('additional batches bypass recommendations but remain capped at five',()=>{
 const {data,a}=setup({maxDaily:1,meaningDaily:1});
 const completed=addMeaning(data,a,'Schon gelernt').card;
 setReviewed(completed,AT+DAY);
 data.reviewLog.push({cardId:completed.id,entryId:completed.entryId,at:AT,grade:'good'});
 const extra=[];
 for(let i=0;i<8;i++)extra.push(addMeaning(data,a,`Zusatz ${i}`).card);
 assert.equal(buildQueue(data,{},AT,()=>0).length,0);
 const queue=buildQueue(data,{},AT,()=>0,{mode:'additional-new',batchSize:5});
 assert.equal(queue.length,5);
 assert.ok(queue.every(card=>extra.includes(card)));
 for(const card of queue)recordGrade(data,card.id,'good',AT+60*60*1000);
 assert.equal(dailyStats(data,AT+60*60*1000).reviewedToday,6);
 assert.equal(buildQueue(data,{},AT,()=>0,{mode:'additional-new',batchSize:5}).length,3);
});

test('additional reviews include due cards, exclude future cards, and respect collections',()=>{
 const {data,a,b}=setup({maxDaily:1});
 const graded=addMeaning(data,a,'Heute gelernt').card;
 setReviewed(graded,AT+10*DAY);
 data.reviewLog.push({cardId:graded.id,entryId:graded.entryId,at:AT,grade:'good'});
 const dueA=addMeaning(data,a,'Überfällig A').card;setReviewed(dueA,AT-DAY);
 const dueB=addMeaning(data,b,'Überfällig B').card;setReviewed(dueB,AT-DAY);
 const future=addMeaning(data,a,'Später').card;setReviewed(future,AT+DAY);
 const queue=buildQueue(data,{collection:a.id},AT,()=>0,{mode:'additional-reviews',batchSize:5});
 assert.deepEqual(queue.map(card=>card.id),[dueA.id]);
 assert.ok(queue.every(card=>card.schedule.dueAt<=AT));
});

test('additional reviews have no five-card limit and include 30 due cards',()=>{
 const {data,a}=setup({maxDaily:1});
 const due=[];
 for(let i=0;i<30;i++){
  const card=addMeaning(data,a,`Wiederholung ${i}`).card;
  setReviewed(card,AT-DAY-i*60000);
  due.push(card);
 }
 const future=addMeaning(data,a,'Zukunft').card;
 setReviewed(future,AT+DAY);
 const queue=buildQueue(data,{collection:a.id},AT,()=>0,{mode:'additional-reviews'});
 assert.equal(queue.length,30);
 assert.equal(new Set(queue.map(card=>card.id)).size,30);
 assert.ok(queue.every(card=>due.includes(card)));
 assert.ok(queue.every(card=>card.schedule.dueAt<=AT));
 assert.ok(queue[0].schedule.dueAt<=queue.at(-1).schedule.dueAt);
 assert.equal(queue.some(card=>card.id===future.id),false);
});

test('additional reviews add cards when their short interval becomes due',()=>{
 const {data,a}=setup({maxDaily:1});
 const shortCard=addMeaning(data,a,'Kurz').card;
 setReviewed(shortCard,AT-DAY);
 const at=new Date(2026,10,29,9,0).getTime();
 recordGrade(data,shortCard.id,'again',at);
 assert.equal(buildQueue(data,{collection:a.id},at,()=>0,{mode:'additional-reviews'}).length,0);
 assert.equal(buildQueue(data,{collection:a.id},at+5*60000,()=>0,{mode:'additional-reviews'}).length,0);
 const dueAt=at+10*60000;
 const queue=buildQueue(data,{collection:a.id},dueAt,()=>0,{mode:'additional-reviews'});
 assert.equal(queue.some(card=>card.id===shortCard.id),true);
 assert.equal(queue.every(card=>card.schedule.dueAt<=dueAt),true);
 assert.equal(queue.every(card=>card.schedule.reps>0),true);
});

test('due cards take priority and 10-minute cards become available early only after ordinary due cards are empty',()=>{
 const {data,a}=setup({maxDaily:1});
 const at=new Date(2026,10,29,9,0).getTime();
 const tenCard=addMeaning(data,a,'Zehn Min früh').card;
 setReviewed(tenCard,at-DAY);
 recordGrade(data,tenCard.id,'again',at);
 const dueCard=addMeaning(data,a,'Noch fällig').card;
 setReviewed(dueCard,at-DAY);
 const dueQueue=buildQueue(data,{collection:a.id},at+4*60000,()=>0,{mode:'additional-reviews'});
 assert.deepEqual(dueQueue.map(card=>card.id),[dueCard.id]);
 recordGrade(data,dueCard.id,'good',at+4*60000);
 const earlyQueue=buildQueue(data,{collection:a.id},at+4*60000,()=>0,{mode:'additional-reviews'});
 assert.equal(earlyQueue.some(card=>card.id===tenCard.id),true);
 recordGrade(data,tenCard.id,'good',at+5*60000);
 const removedQueue=buildQueue(data,{collection:a.id},at+5*60000,()=>0,{mode:'additional-reviews'});
 assert.equal(removedQueue.some(card=>card.id===tenCard.id),false);
});

test('short-interval reviews become due on time, survive reloads, and count once daily',()=>{
 const {data,a}=setup({maxDaily:1});
 const at=new Date(2026,10,29,9,0).getTime();
 const {card}=addMeaning(data,a,'Kurzintervall');
 setReviewed(card,at-DAY);

 recordGrade(data,card.id,'again',at);
 assert.equal(card.schedule.dueAt,at+10*60*1000);
 assert.equal(dailyStats(data,at).reviewedToday,1);

 const restored=readData(JSON.parse(JSON.stringify(data)));
 const restoredCard=restored.cards.find(item=>item.id===card.id);
 assert.equal(buildQueue(restored,{},at+5*60*1000).some(item=>item.id===card.id),false);
 assert.equal(buildQueue(restored,{},at+5*60*1000,()=>0,{mode:'additional-reviews'}).length,0);

 const dueAt=at+10*60*1000;
 assert.equal(buildQueue(restored,{},dueAt).some(item=>item.id===card.id),true);
 assert.equal(buildQueue(restored,{},dueAt,()=>0,{mode:'additional-reviews'}).some(item=>item.id===card.id),true);
 const priorReps=restoredCard.schedule.reps;
 recordGrade(restored,restoredCard.id,'again',dueAt);
 assert.equal(restoredCard.schedule.reps,priorReps+1);
 assert.equal(restoredCard.schedule.dueAt,dueAt+10*60*1000);
 assert.equal(restored.reviewLog.length,2);
 assert.equal(dailyStats(restored,dueAt).reviewedToday,1);
 assert.equal(dailyStats(restored,dueAt).introduced.size,0);

 const nextDueAt=dueAt+10*60*1000;
 assert.equal(buildQueue(restored,{},nextDueAt-1,()=>0,{mode:'additional-reviews'}).length,0);
 assert.equal(buildQueue(restored,{},nextDueAt,()=>0,{mode:'additional-reviews'}).some(item=>item.id===card.id),true);
 recordGrade(restored,restoredCard.id,'again',nextDueAt);
 assert.equal(restored.reviewLog.length,3);
 assert.equal(dailyStats(restored,nextDueAt).reviewedToday,1);
});

test('<10-minute failures use a persistent episode without repeated lapse penalties',()=>{
 const {data,a}=setup({maxDaily:1});
 const at=new Date(2026,10,29,9,0).getTime();
 const {card}=addMeaning(data,a,'Episode');
 setReviewed(card,at-DAY);
 recordGrade(data,card.id,'again',at);
 assert.equal(card.schedule.lapses,1);
 assert.equal(card.schedule.episode.active,true);
 assert.equal(card.schedule.episode.failureCount,1);
 const stability=card.schedule.stability;
 recordGrade(data,card.id,'again',at+10*60000);
 assert.equal(card.schedule.lapses,1);
 assert.equal(card.schedule.stability,stability);
 assert.equal(card.schedule.episode.failureCount,2);
 const restored=readData(JSON.parse(JSON.stringify(data)));
 const restoredCard=restored.cards.find(item=>item.id===card.id);
 assert.deepEqual(restoredCard.schedule.episode,card.schedule.episode);
 recordGrade(restored,restoredCard.id,'good',at+20*60000);
 assert.equal(restoredCard.schedule.episode,null);
 recordGrade(restored,restoredCard.id,'again',at+DAY);
 assert.equal(restoredCard.schedule.lapses,2);
 assert.equal(restoredCard.schedule.episode.failureCount,1);
});

test('repeated <10-minute failures never create infinite immediate repetitions',()=>{
 const {data,a}=setup({maxDaily:1});
 const at=new Date(2026,10,29,9,0).getTime();
 const {card}=addMeaning(data,a,'No infinite repeat');
 setReviewed(card,at-DAY);
 for(let i=0;i<6;i++)recordGrade(data,card.id,'again',at+i*10*60000);
 assert.equal(card.schedule.episode.failureCount,6);
 assert.equal(card.schedule.lapses,1);
 assert.equal(card.schedule.dueAt,at+6*10*60000);
 assert.equal(card.schedule.reps,7);
 assert.equal(data.reviewLog.length,6);
});

test('review summaries use the earliest active card date and local date labels',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'die Entscheidung',lang:'de',pos:'noun',article:'die',meaning:'Wahl',translation:'decision',plural:'Entscheidungen',pluralForms:['Entscheidungen'],pluralVerified:true,pluralStatus:'verified',collectionIds:[a.id]});
 const cards=data.cards.filter(card=>card.entryId===entry.id);
 assert.equal(cards.length,4);
 setReviewed(cards.find(card=>card.kind==='meaning-front'),AT-2*DAY);
 setReviewed(cards.find(card=>card.kind==='article'),AT);
 setReviewed(cards.find(card=>card.kind==='plural'),AT+10*DAY);
 setReviewed(cards.find(card=>card.kind==='meaning-reverse'),AT+20*DAY);
 const summary=getEntryReviewSummary(data,entry,AT);
 assert.equal(summary.state,'overdue');
 assert.equal(summary.nextDueAt,AT-2*DAY);
 assert.equal(summary.cards.length,4);
 assert.equal(formatReviewDate(AT,AT),'Heute fällig');
 assert.match(formatReviewDate(AT-2*DAY,AT),/^Überfällig seit \d{2}\.\d{2}\.2026$/);
 assert.match(formatReviewDate(AT+DAY,AT),/^morgen, \d{2}\.\d{2}\.2026$/);
});

test('review sorting and status filters compose with search and collection',()=>{
 const {data,a,b}=setup();
 const {entry:overdue}=addMeaning(data,a,'Alpha');
 const overdueCard=data.cards.find(card=>card.entryId===overdue.id);setReviewed(overdueCard,AT-DAY);
 const {entry:today}=addMeaning(data,a,'Heute');
 const todayCard=data.cards.find(card=>card.entryId===today.id);setReviewed(todayCard,AT);
 const {entry:soon}=addMeaning(data,a,'Beta');
 const soonCard=data.cards.find(card=>card.entryId===soon.id);setReviewed(soonCard,AT+2*DAY);
 addMeaning(data,a,'Gamma');
 addMeaning(data,b,'Delta');
 const next7=getVocabularyRows(data,{status:'next7',at:AT});
 assert.deepEqual(next7.map(row=>row.entry.lemma),['Beta']);
 assert.deepEqual(getVocabularyRows(data,{status:'overdue',at:AT}).map(row=>row.entry.lemma),['Alpha']);
 assert.deepEqual(getVocabularyRows(data,{status:'today',at:AT}).map(row=>row.entry.lemma),['Heute']);
 const overdueFirst=getVocabularyRows(data,{sort:'review-earliest',at:AT});
 assert.deepEqual(overdueFirst.slice(0,3).map(row=>row.entry.lemma),['Alpha','Heute','Beta']);
 assert.equal(overdueFirst.at(-1).review.state,'never');
 const newestFirst=getVocabularyRows(data,{sort:'review-latest',at:AT});
 assert.equal(newestFirst.at(-1).review.state,'never');
 const combined=getVocabularyRows(data,{search:'beta',collection:a.id,status:'next7',sort:'az',at:AT});
 assert.deepEqual(combined.map(row=>row.entry.lemma),['Beta']);
 assert.deepEqual(getVocabularyRows(data,{status:'never',collection:a.id,at:AT}).map(row=>row.entry.lemma),['Gamma']);
});

test('review summaries exclude archived, suspended, and invalid cards',()=>{
 const {data,a}=setup();
 const {entry,card}=addMeaning(data,a,'Archiviert');
 setReviewed(card,AT-DAY);card.archived=true;
 const archivedReverse=data.cards.find(item=>item.entryId===entry.id&&item.kind==='meaning-reverse');
 archivedReverse.archived=true;
 assert.equal(getEntryReviewSummary(data,entry,AT).state,'none');
 const suspended=addMeaning(data,a,'Ausgesetzt');
 setReviewed(suspended.card,AT-DAY);suspended.card.suspended=true;
 const suspendedReverse=data.cards.find(item=>item.entryId===suspended.entry.id&&item.kind==='meaning-reverse');
 suspendedReverse.suspended=true;
 assert.equal(getEntryReviewSummary(data,suspended.entry,AT).state,'none');
 const reverse=addMeaning(data,a,'Rückwärts archiviert');
 const reverseCard=data.cards.find(card=>card.entryId===reverse.entry.id&&card.kind==='meaning-reverse');
 reverseCard.archived=true;
 assert.equal(getEntryReviewSummary(data,reverse.entry,AT).state,'never');
 const verb=addEntry(data,{lemma:'sich freuen',lang:'de',pos:'verb',meaning:'',collectionIds:[a.id]});
 data.cards.push({id:'invalid-preposition',entryId:verb.id,kind:'prep',relationId:'missing',schedule:emptySchedule(AT)});
 assert.equal(getEntryReviewSummary(data,verb,AT).state,'none');
});

test('global new-exercise migration defaults to ten and preserves Lernplan settings',()=>{
 const {data}=setup();
 data.settings.newDailyByType={meaning:5,article:3,prep:2,plural:4};
 delete data.settings.newDaily;
 data.settings.learningPlan={collections:{}};
 const loaded=readData(JSON.parse(JSON.stringify(data)));
 assert.equal(loaded.settings.newDaily,10);
 assert.ok(loaded.settings.learningPlan.collections);
});

test('later noun exercises require earlier successful reviews before a subsequent day',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'die Entscheidung',lang:'de',pos:'noun',article:'die',meaning:'Wahl',translation:'decision',plural:'Entscheidungen',pluralForms:['Entscheidungen'],pluralVerified:true,pluralStatus:'verified',collectionIds:[a.id]});
 ensureLearningPlan(data);
 data.settings.learningPlan.collections[a.id]={enabled:true,types:['meaning','article','plural'],weight:100};
 const meaning=data.cards.find(c=>c.entryId===entry.id&&c.kind==='meaning-front');
 const article=data.cards.find(c=>c.entryId===entry.id&&c.kind==='article');
 const plural=data.cards.find(c=>c.entryId===entry.id&&c.kind==='plural');
 article.schedule=emptySchedule(AT);plural.schedule=emptySchedule(AT);
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(c=>c.id===article.id||c.id===plural.id),false);
 recordGrade(data,meaning.id,'good',AT-DAY);
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(c=>c.id===article.id),true);
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(c=>c.id===plural.id),false);
 recordGrade(data,article.id,'good',AT-DAY);
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(c=>c.id===plural.id),true);
});

test('explicit article-only Lernplan bypasses meaning progression',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'die Entscheidung',lang:'de',pos:'noun',article:'die',meaning:'Wahl',plural:'Entscheidungen',pluralForms:['Entscheidungen'],pluralVerified:true,pluralStatus:'verified',collectionIds:[a.id]});
 data.settings.learningPlan.collections[a.id]={enabled:true,types:['article','plural'],weight:100};
 ensureLearningPlan(data);
 const article=data.cards.find(c=>c.entryId===entry.id&&c.kind==='article');
 const plural=data.cards.find(c=>c.entryId===entry.id&&c.kind==='plural');
 article.schedule=emptySchedule(AT);plural.schedule=emptySchedule(AT);
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(c=>c.id===article.id),true);
 assert.equal(buildQueue(data,{collection:a.id},AT,()=>0).some(c=>c.id===plural.id),false);
});

test('explicit exercise filter bypasses meaning progression and due cards from one word remain eligible',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'die Entscheidung',lang:'de',pos:'noun',article:'die',meaning:'Wahl',plural:'Entscheidungen',pluralForms:['Entscheidungen'],pluralVerified:true,pluralStatus:'verified',collectionIds:[a.id]});
 const cards=data.cards.filter(c=>c.entryId===entry.id);
 for(const card of cards)setReviewed(card,AT-DAY);
 const dueQueue=buildQueue(data,{type:'all',collection:a.id},AT,()=>0);
 assert.equal(dueQueue.filter(c=>c.entryId===entry.id).length,cards.length);
 const article=data.cards.find(c=>c.entryId===entry.id&&c.kind==='article');
 article.schedule.reps=0;
 article.schedule.dueAt=AT;
 const articleQueue=buildQueue(data,{type:'article',collection:a.id},AT,()=>0);
 assert.ok(articleQueue.some(c=>c.id===article.id));
});

test('practice categories are independent and soon includes due and upcoming cards only',()=>{
 const {data,a}=setup();
 const early=addMeaning(data,a,'Früh').card;
 early.schedule={...early.schedule,reps:2,difficulty:8,lastGrade:'hard',dueAt:AT+8*3600000};
 const later=addMeaning(data,a,'Später').card;
 later.schedule={...later.schedule,reps:2,difficulty:3,lastGrade:'good',dueAt:AT+2*3600000};
 const newCard=addMeaning(data,a,'Neu').card;
 newCard.schedule={...newCard.schedule,reps:0,dueAt:AT};

 recordGrade(data,early.id,'again',AT);
 recordGrade(data,early.id,'again',AT+60000);
 recordGrade(data,later.id,'good',AT);
 early.schedule.dueAt=AT+8*3600000;
 assert.deepEqual(practiceCards(data,{collection:a.id,category:'difficult'},AT).map(c=>c.id),[early.id]);
 assert.deepEqual(practiceCards(data,{collection:a.id,category:'soon'},AT).map(c=>c.id),[early.id]);
 assert.equal(practiceCards(data,{collection:a.id,category:'all'},AT).length,6);
});

test('ten-minute practice uses an explicit current-day action and excludes yesterday and other ratings',()=>{
 const {data,a,b}=setup();
 const today=addMeaning(data,a,'Heute zehn Minuten').card;
 const yesterday=addMeaning(data,b,'Gestern zehn Minuten').card;
 const good=addMeaning(data,a,'Andere Bewertung').card;

 recordGrade(data,today.id,'again',AT);
 recordGrade(data,yesterday.id,'again',AT-DAY);
 recordGrade(data,good.id,'good',AT);
 today.schedule.dueAt=AT+6*3600000;
 today.schedule.difficulty=3;
 today.schedule.lastGrade='good';
 good.schedule.difficulty=3;
 const scheduleBefore=structuredClone(today.schedule);

 assert.deepEqual(practiceCards(data,{collection:a.id,category:'soon'},AT).map(c=>c.id),[today.id]);
 assert.equal(practiceCards(data,{collection:a.id,category:'soon',type:'article'},AT).length,0);
 assert.equal(practiceCards(data,{collection:b.id,category:'soon'},AT).length,0);
 assert.equal(practiceCards(data,{collection:a.id,category:'difficult'},AT).length,0);
 assert.deepEqual(today.schedule,scheduleBefore);
});

test('daily new-word count deduplicates exercise types and ignores practice/import/repeat evidence',()=>{
 const {data,a}=setup();
 const entry=addEntry(data,{lemma:'die Entscheidung',lang:'de',pos:'noun',article:'die',meaning:'Wahl',translation:'decision',plural:'Entscheidungen',pluralForms:['Entscheidungen'],pluralVerified:true,pluralStatus:'verified',collectionIds:[a.id]});
 const cards=data.cards.filter(c=>c.entryId===entry.id);
 recordGrade(data,cards.find(c=>c.kind==='meaning-front').id,'good',AT);
 recordGrade(data,cards.find(c=>c.kind==='article').id,'good',AT+60000);
 recordGrade(data,cards.find(c=>c.kind==='plural').id,'good',AT+120000);
 assert.equal(dailyStats(data,AT+180000).newWordsToday,1);

 const importOnly=addMeaning(data,a,'Nur importiert').entry;
 assert.equal(dailyStats(data,AT+180000).newWordsToday,1);
 assert.equal(importOnly.collectionIds.includes(a.id),true);

 const repeated=addMeaning(data,a,'Wiederholt').card;
 recordGrade(data,repeated.id,'again',AT);
 assert.equal(dailyStats(data,AT).newWordsToday,1);

 const existing=addMeaning(data,a,'Schon gelernt').card;
 recordGrade(data,existing.id,'good',AT-DAY);
 recordGrade(data,existing.id,'good',AT);
 assert.equal(dailyStats(data,AT).newWordsToday,1);
});
