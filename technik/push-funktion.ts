// Bolzplatzbörse: schickt eine Nachricht aufs Handy. Name der Funktion: push
const U = Deno.env.get("SUPABASE_URL");
let K = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
try { K = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || K; } catch (_) { /* alter Schlüssel reicht */ }
const db = async (f: string, b: unknown) => {
  const h: Record<string, string> = { apikey: K, "Content-Type": "application/json" };
  if (K.startsWith("ey")) h.Authorization = "Bearer " + K;
  const r = await fetch(U + "/rest/v1/rpc/" + f, { method: "POST", headers: h, body: JSON.stringify(b) });
  if (!r.ok) throw new Error("Datenbank " + r.status);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
};
const b64 = (x: string | ArrayBuffer) =>
  btoa(typeof x === "string" ? x : String.fromCharCode(...new Uint8Array(x)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
// Holt die drei Angaben aus dem Text, auch wenn davor oder dahinter noch etwas steht
function lesen(roh: string) {
  const f = (n: string) => (new RegExp('"' + n + '"\\s*:\\s*"([^"]+)"').exec(roh) || [])[1] || "";
  if (roh.includes('"project_info"')) throw new Error("Das ist google-services.json, es muss die Datei mit firebase-adminsdk sein");
  const k = f("private_key"), e = f("client_email").replace(/\s/g, ""), p = f("project_id").replace(/\s/g, "");
  if (!k || !e || !p) throw new Error("Es fehlt: " + [k ? "" : "private_key", e ? "" : "client_email", p ? "" : "project_id"].filter(Boolean).join(", "));
  if (!k.includes("END PRIVATE KEY")) throw new Error("Der Schlüssel ist abgeschnitten");
  return { client_email: e, project_id: p, private_key: k.replace(/\\n/g, "\n"), nr: f("private_key_id").slice(0, 6) };
}
let tok = "", bis = 0;
async function google(sa: { client_email: string; private_key: string }) {
  const t = Math.floor(Date.now() / 1000);
  if (tok && t < bis) return tok;
  let key: CryptoKey;
  try {
    const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
    key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch (_) { throw new Error("Im Schlüssel fehlt ein Stück"); }
  const s = b64('{"alg":"RS256","typ":"JWT"}') + "." + b64(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: t, exp: t + 3600,
  }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(s));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + s + "." + b64(sig),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("Google lehnt den Schlüssel ab, vermutlich ist er gelöscht (" + (j.error || r.status) + ")");
  tok = j.access_token; bis = t + 3000;
  return tok;
}
// ---------- iPhone und Browser: Web Push (verschlüsselt, RFC 8291 und 8292) ----------
const te = new TextEncoder();
const u8 = (x: string) => Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const cat = (...a: Uint8Array[]) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { r.set(x, i); i += x.length; } return r; };
const EC = { name: "ECDH", namedCurve: "P-256" }, ES = { name: "ECDSA", namedCurve: "P-256" };
// Nur an echte Push-Dienste schicken, nie an fremde Adressen
const ERLAUBT = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
type Paar = { o: string; g: JsonWebKey };
let paar: Paar | null = null;
// Das Schlüsselpaar macht sich die Funktion beim ersten Mal selbst. Es verlässt die Datenbank nicht.
async function schluessel(): Promise<Paar> {
  if (paar) return paar;
  let d = await db("push_schluessel_holen", {});
  if (!d || !d.o) {
    const k = await crypto.subtle.generateKey(ES, true, ["sign", "verify"]) as CryptoKeyPair;
    d = await db("push_schluessel_holen", { o: b64(await crypto.subtle.exportKey("raw", k.publicKey)), g: await crypto.subtle.exportKey("jwk", k.privateKey) });
  }
  if (!d || !d.o) throw new Error("Schlüssel fehlt");
  return paar = d;
}
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) {
  const k = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, k, n * 8));
}
async function verschluesseln(p256dh: string, auth: string, text: string) {
  const pub = u8(p256dh), eph = await crypto.subtle.generateKey(EC, true, ["deriveBits"]) as CryptoKeyPair;
  const mein = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const dort = await crypto.subtle.importKey("raw", pub as BufferSource, EC, false, []);
  const geteilt = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: dort }, eph.privateKey, 256));
  const ikm = await hkdf(u8(auth), geteilt, cat(te.encode("WebPush: info\0"), pub, mein), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const ak = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  const z = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource }, ak, cat(te.encode(text), new Uint8Array([2])) as BufferSource));
  return cat(salt, new Uint8Array([0, 0, 16, 0, mein.length]), mein, z);
}
// Gibt true zurück, wenn das Gerät nicht mehr erreichbar ist
async function webSenden(t: string, d: { titel: string; text: string; chat: number }): Promise<boolean> {
  let s: { e: string; p: string; a: string }, u: URL;
  try { s = JSON.parse(t.slice(4)); u = new URL(s.e); if (u8(s.p).length !== 65 || u8(s.a).length !== 16) return true; } catch (_) { return true; }
  if (u.protocol !== "https:" || u.port || !ERLAUBT.test(u.hostname)) return true;
  const k = await schluessel();
  const j = b64('{"typ":"JWT","alg":"ES256"}') + "." + b64(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: "mailto:infobolzplatzboerse@gmx.de" }));
  const pk = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: k.g.x, y: k.g.y, d: k.g.d }, ES, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pk, te.encode(j));
  const r = await fetch(u.href, {
    method: "POST", redirect: "error",
    headers: { Authorization: "vapid t=" + j + "." + b64(sig) + ", k=" + k.o, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high", Topic: "chat" + d.chat },
    body: await verschluesseln(s.p, s.a, JSON.stringify({ title: d.titel, body: d.text, chat: String(d.chat) })) as BodyInit,
  });
  if (!r.ok) console.log("Web Push", u.hostname, r.status, (await r.text()).slice(0, 200));
  return r.status === 404 || r.status === 410;
}
Deno.serve(async (req: Request) => {
  try {
    const roh = Deno.env.get("FIREBASE_SA") || "";
    if (req.method !== "POST") {
      let a = "", w = "";
      try { const x = lesen(roh); try { await google(x); a = "bereit"; } catch (e) { a = (e as Error).message + ". Schlüssel-Nummer: " + x.nr; } } catch (e) { a = roh ? (e as Error).message : "FIREBASE_SA fehlt"; }
      try { await schluessel(); w = "bereit"; } catch (_) { w = "noch nicht bereit, bitte zuerst den SQL-Text ausführen"; }
      return new Response("Android: " + a + "\niPhone und Browser: " + w, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    const id = Number((await req.json()).id);
    if (!Number.isSafeInteger(id) || id < 1) return new Response("id fehlt", { status: 400 });
    const d = await db("push_daten", { m: id });
    if (!d) return new Response("nichts zu tun");
    const weg: string[] = [], web = d.tokens.filter((t: string) => t.startsWith("web:")), android = d.tokens.filter((t: string) => !t.startsWith("web:"));
    const jobs = web.map(async (t: string) => { try { if (await webSenden(t, d)) weg.push(t); } catch (e) { console.log("Web Push Fehler", String(e)); } });
    if (android.length) jobs.push((async () => {
      try {
        const sa = lesen(roh), g = await google(sa);
        await Promise.all(android.map(async (t: string) => {
          const r = await fetch("https://fcm.googleapis.com/v1/projects/" + sa.project_id + "/messages:send", {
            method: "POST", headers: { Authorization: "Bearer " + g, "Content-Type": "application/json" },
            body: JSON.stringify({ message: {
              token: t, notification: { title: d.titel, body: d.text }, data: { chat: String(d.chat) },
              android: { priority: "HIGH", notification: { channel_id: "nachrichten", tag: "chat" + d.chat } },
            } }),
          });
          if (!r.ok) {
            const f = await r.text();
            console.log("FCM", r.status, f.slice(0, 300));
            if (r.status === 404 || f.includes("UNREGISTERED")) weg.push(t);
          }
        }));
      } catch (e) { console.log("Android Fehler", String(e)); }
    })());
    await Promise.all(jobs);
    if (weg.length) await db("push_weg", { t: weg });
    return new Response("ok");
  } catch (e) {
    console.log("Fehler", String(e));
    return new Response("Fehler", { status: 500 });
  }
});
