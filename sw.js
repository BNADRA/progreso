// Guarda la app en el teléfono para que funcione sin conexión
const V='progreso-665382f8',FILES=["./", "index.html", "styles.css", "calc.js", "import.js", "app.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "exercises.json", "media.json", "media-1.bin", "media-2.bin"];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!=='compartido').map(x=>caches.delete(x)))).then(()=>clients.claim())));
// Las imágenes viajan juntas en unos pocos paquetes (media-N.bin); aquí se sacan una a una
let MEDIA;const PAQ={};
const dato=async f=>(await caches.match(f,{ignoreSearch:true}))||fetch(f);
async function imagen(nombre){MEDIA||=dato('media.json').then(r=>r.json());const x=(await MEDIA)[nombre];if(!x)return new Response('',{status:404});
 PAQ[x[0]]||=dato('media-'+x[0]+'.bin').then(r=>r.blob());return new Response((await PAQ[x[0]]).slice(x[1],x[1]+x[2],'image/webp'),{headers:{'Content-Type':'image/webp'}})}
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.origin!==location.origin)return;
 const m=u.pathname.match(/\/m\/([^\/]+)$/);if(m)return e.respondWith(imagen(m[1]));
 if(e.request.method==='POST'&&u.pathname.endsWith('/compartir'))return e.respondWith((async()=>{const f=(await e.request.formData()).get('archivo');if(f)await(await caches.open('compartido')).put('archivo',new Response(await f.text()));return Response.redirect('./?compartido',303)})());
 if(e.request.method==='GET')e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)));});
