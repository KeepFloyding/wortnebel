const CACHE='wortnebel-offline-v4-1-brand-1';
const ASSETS=['./','./index.html','./styles.css','./app.js','./model.js','./scheduler.js','./dictionary.js','./offline-dictionary.js','./manifest.webmanifest','./icon.svg','./wortnebel-logo.svg','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./favicon.ico'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>(k.startsWith('wordnest-offline-')||k.startsWith('wortnebel-offline-'))&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;e.respondWith(fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cp));}return r;}).catch(()=>caches.match(e.request)));});
