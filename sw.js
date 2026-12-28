// Service Worker der Bolzplatzboerse: zeigt Hinweise an (ohne Offline-Cache)
self.addEventListener("install",e=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
const nr=x=>/^\d{1,15}$/.test(String(x||""))?String(x):"";
self.addEventListener("push",e=>{let d={};try{d=e.data?e.data.json():{}}catch(x){}const c=nr(d.chat);
  e.waitUntil(self.registration.showNotification(String(d.title||"Bolzplatzbörse").slice(0,80),{body:String(d.body||"").slice(0,160),icon:"icon-192.png",badge:"icon-192.png",tag:c?"chat"+c:"bb",renotify:true,data:{chat:c}}))});
self.addEventListener("notificationclick",e=>{e.notification.close();const c=nr(e.notification.data&&e.notification.data.chat);
  e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async l=>{for(const w of l){if("focus"in w){if(c)w.postMessage({chat:c});return w.focus()}}return self.clients.openWindow(c?"./?c="+c:"./")}))});
