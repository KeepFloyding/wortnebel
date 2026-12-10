const CACHE='wortnebel-offline-v5-2-1';
const ASSETS=['./','./index.html','./styles.css','./app.js','./model.js','./scheduler.js','./dictionary.js','./vocabulary-import.js','./backup.js','./backup-reminders.js','./version.js','./release-notes.json','./data/b1-b2-starter.json','./data/a1-starter.json','./data/wortnebel-vocabulary.schema.json','./data/ai-vocabulary-prompt.txt','./offline-dictionary.js','./manifest.webmanifest','./icon.svg','./wortnebel-logo.svg','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./favicon.ico'];

self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)));
});

self.addEventListener('activate',event=>{
 event.waitUntil(
  caches.keys()
   .then(keys=>Promise.all(keys
    .filter(key=>(key.startsWith('wordnest-offline-')||key.startsWith('wortnebel-offline-'))&&key!==CACHE)
    .map(key=>caches.delete(key))))
   .then(()=>self.clients.claim())
 );
});

self.addEventListener('message',event=>{
 if(event.data?.type==='SKIP_WAITING')self.skipWaiting();
});

self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
 if(event.request.mode==='navigate'){
  event.respondWith(fetch(event.request).then(response=>{
   if(response.ok)caches.open(CACHE).then(cache=>cache.put('./index.html',response.clone()));
   return response;
  }).catch(()=>caches.match('./index.html')));
  return;
 }
 event.respondWith(fetch(event.request).then(response=>{
  if(response.ok)caches.open(CACHE).then(cache=>cache.put(event.request,response.clone()));
  return response;
 }).catch(()=>caches.match(event.request)));
});
