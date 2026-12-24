const CACHE='justego-shell-v1';
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api/')||url.pathname==='/ws')return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok&&(url.pathname==='/'||url.pathname.startsWith('/assets/')||url.pathname==='/logo.svg')){let copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}return r;}).catch(()=>caches.match(e.request).then(r=>r||new Response('Tarmoq mavjud emas',{status:503}))));
});
