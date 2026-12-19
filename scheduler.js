/** Wordnest FSRS-5, self-contained browser implementation.
 * Equations and default parameters from open-spaced-repetition/awesome-fsrs.
 * https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm
 * This intentionally does not claim to be the current Anki FSRS-7 or an optimizer.
 * Handles short-term relearning with explicit steps; one persistent state per card.
 */
export const FSRS_VERSION = 'FSRS-5';
const W = [0.40255,1.18385,3.173,15.69105,7.1949,0.5345,1.4604,0.0046,1.54575,0.1192,1.01925,1.9395,0.11,0.29605,2.2698,0.2315,2.9898,0.51655,0.6621];
const DAY = 86400000;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
const GRADE = {again:1,hard:2,good:3,easy:4};
const DIFF = (g) => W[4] - Math.exp(W[5]*(g-1)) + 1;
export const emptySchedule = (eligibleAt=Date.now()) => ({reps:0,lapses:0,stability:0,difficulty:0,lastReview:0,dueAt:eligibleAt,state:'new',lastGrade:'',eligibleAt});
export function reviewResult(s, grade, settings={}, at=Date.now()) {
  if(!GRADE[grade]) throw Error('Ungültige Bewertung');
  const g=GRADE[grade], previous=s || emptySchedule(at);
  const oldS=clamp(+previous.stability || 0.1, 0.1,36500), oldD=clamp(+previous.difficulty||5,1,10);
  const retention=clamp(Number(settings.retention)||0.90,0.8,0.95);
  const maxInterval=clamp(Number(settings.maxInterval)||365,1,36500);
  const priorReps=Math.max(0,+previous.reps||0);
  const episode=previous.episode&&typeof previous.episode==='object'?previous.episode:null;
  const activeEpisode=episode?.active===true;
  const repeatedFailure=grade==='again'&&activeEpisode;
  let stability,difficulty;
  if(repeatedFailure){
   stability=oldS;
   difficulty=oldD;
  }else if(!priorReps || previous.state==='new') {
    stability=clamp(W[g-1],0.1,36500);
    difficulty=clamp(DIFF(g),1,10);
  } else {
    const elapsed=Math.max(0, (at-(Number(previous.lastReview)||at))/DAY);
    const R=Math.pow(1+19*elapsed/(81*oldS),-0.5);
    const dStar=oldD - W[6]*(g-3)*(10-oldD)/9;
    difficulty=clamp(W[7]*DIFF(4)+(1-W[7])*dStar,1,10);
    if(elapsed < (1/DAY)) {
      stability=oldS*Math.exp(W[17]*(g-3+W[18]));
    } else if(g===1) {
      stability=Math.min(W[11]*Math.pow(oldD,-W[12])*(Math.pow(oldS+1,W[13])-1)*Math.exp(W[14]*(1-R)),oldS*Math.exp(-W[17]*W[18]));
    } else {
      const hard = g===2 ? W[15] : 1;
      const easy = g===4 ? W[16] : 1;
      stability=oldS*(1+Math.exp(W[8])*(11-oldD)*Math.pow(oldS,-W[9])*(Math.exp(W[10]*(1-R))-1)*hard*easy);
    }
    stability=clamp(stability,0.1,36500);
  }
  const intervalDays = Math.max(1,Math.min(maxInterval,Math.round(81*stability/19*(Math.pow(retention,-2)-1))));
  // Again = short relearning step; repeat later rather than consuming another daily unique-card slot.
  const retry = grade==='again';
  const dueAt = retry ? at+10*60000 : at+intervalDays*DAY;
  const nextEpisode=grade==='again'
   ?{active:true,failureCount:(activeEpisode?Number(episode.failureCount)||1:0)+1,startedAt:activeEpisode?episode.startedAt:at}
   :null;
  return {
    ...previous, reps:priorReps+1,lapses:(+previous.lapses||0)+(retry&&!activeEpisode?1:0),
    stability,difficulty,lastReview:at,dueAt,state:retry?'relearning':'review',lastGrade:grade,
    eligibleAt:Number(previous.eligibleAt)||at,episode:nextEpisode
  };
}

export function previewIntervals(schedule, settings={}, at=Date.now()) {
  return Object.fromEntries(Object.keys(GRADE).map(grade=>[grade,reviewResult(schedule,grade,settings,at).dueAt-at]));
}
export function intervalLabel(milliseconds) {
  if(milliseconds<3600000)return `${Math.max(1,Math.round(milliseconds/60000))} Min.`;
  const days=Math.max(1,Math.round(milliseconds/DAY));
  if(days>=365)return `${Math.round(days/365*10)/10} J.`;
  if(days>=30)return `${Math.round(days/30*10)/10} Mon.`;
  return `${days} T.`;
}
export function migrateLegacySchedule(old, now=Date.now()) {
  const r=old||{};const reps=Math.max(0,+r.reps||0),interval=Math.max(0,+r.interval||0);
  const dueAt=Number.isFinite(+r.dueAt)&&+r.dueAt>0?+r.dueAt:now;
  if(!reps)return emptySchedule(dueAt);
  // No card-linked legacy review events exist: preserve due date and review count,
  // estimate stability from last interval. This is NOT a reconstructed history.
  return {reps,lapses:r.lastGrade==='again'?1:0,stability:Math.max(.2,interval||1),
    difficulty:clamp(6.5-(Math.max(1.3,+r.ease||2.5)-1.3)*2.2,1,10),
    dueAt,lastReview:+r.lastReview||0,lastGrade:r.lastGrade||'',
    eligibleAt:dueAt,state:'review',legacyEstimated:true};
}
