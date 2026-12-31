// Guarda la app en el teléfono para que funcione sin conexión
const V='progreso-c9b338be',FILES=["./", "index.html", "styles.css", "body.js", "calc.js", "import.js", "app.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "data/exercises.json"];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!=='compartido').map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.origin!==location.origin)return;
 if(e.request.method==='POST'&&u.pathname.endsWith('/compartir'))return e.respondWith((async()=>{const f=(await e.request.formData()).get('archivo');if(f)await(await caches.open('compartido')).put('archivo',new Response(await f.text()));return Response.redirect('./?compartido',303)})());
 if(e.request.method==='GET')e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)));});
