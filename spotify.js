// Bewaarde nummers in een Spotify-lijst zetten (v24). Alles loopt rechtstreeks tussen deze telefoon en Spotify: er is geen eigen
// server. Spotify wil daarvoor een eigen "app" (Client ID, geen geheim) van de gebruiker zelf; de uitleg staat in index.html (#spSetup).
// Inloggen gaat met PKCE: naar accounts.spotify.com, terug met ?code=..., en die code inwisselen voor een sleutel. Een sleutel
// werkt een uur en wordt vanzelf ververst; na een half jaar wil Spotify dat je opnieuw inlogt (regel van juni 2026).
// Adressen volgens de Spotify-documentatie van februari 2026: POST /me/playlists, POST /playlists/{id}/items, zoeken met limit <= 10.
// Alleen nummers.js gebruikt dit. Heeft niets met het geluid te maken.
window.RadioSpotify = (() => {
  "use strict";
  const ACCOUNTS = "https://accounts.spotify.com", API = "https://api.spotify.com/v1";
  const KEY = "radiofix.spotify", LIST_NAME = "Radio Fix";
  const SCOPES = "playlist-modify-private playlist-modify-public";

  // { clientId, access, expires, refresh, pending: { state, verifier }, list: { id, url } }
  let s = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  const save = () => localStorage.setItem(KEY, JSON.stringify(s));
  const redirectUri = new URL("./", location.href.split(/[?#]/)[0]).href;      // moet precies zo bij Spotify staan
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  // Fouten met een tekst die je zo kunt laten zien.
  const fail = (text, extra) => Object.assign(new Error(text), { shown: true }, extra);

  // ---------- koppelen ----------
  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const random = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
  async function link(clientId) {
    const id = (clientId || s.clientId || "").trim();
    if (!/^[0-9a-z]{32}$/i.test(id)) throw fail("Dat lijkt geen Client ID. Het zijn 32 letters en cijfers.");
    const verifier = random(48), state = random(12);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    s = { ...s, clientId: id, pending: { state, verifier } };
    save();
    location.assign(`${ACCOUNTS}/authorize?` + new URLSearchParams({ response_type: "code", client_id: id, scope: SCOPES,
      redirect_uri: redirectUri, state, code_challenge_method: "S256", code_challenge: b64url(hash) }));
  }

  async function tokens(body) {
    let res;
    try {
      res = await fetch(`${ACCOUNTS}/api/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: s.clientId, ...body }) });
    } catch { throw fail("Geen verbinding met Spotify. Probeer het straks nog eens."); }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.access_token) {
      if (json.error === "invalid_grant" && body.grant_type === "refresh_token") {
        delete s.access; delete s.refresh; save();
        throw fail("Je koppeling met Spotify is verlopen. Koppel opnieuw.");
      }
      throw fail(`Spotify gaf een fout bij het inloggen (${json.error_description || json.error || res.status}).`);
    }
    s.access = json.access_token;
    s.expires = Date.now() + (Number(json.expires_in) || 3600) * 1000;
    if (json.refresh_token) s.refresh = json.refresh_token;      // anders blijft de oude gelden
    save();
  }

  // Net terug van Spotify? Dan staat er ?code=... of ?error=... in de link. true = gekoppeld, null = niets aan de hand.
  const back = new URLSearchParams(location.search);
  const isBack = back.has("state") && (back.has("code") || back.has("error"));
  if (isBack) {                        // meteen uit de link halen: de code werkt maar één keer
    const url = new URL(location.href);
    for (const k of ["code", "state", "error"]) url.searchParams.delete(k);
    history.replaceState(history.state, "", url);
  }
  async function finish() {
    if (!isBack) return null;
    const p = s.pending;
    delete s.pending;
    save();
    if (!p || p.state !== back.get("state")) throw fail("Koppelen lukte niet. Probeer het nog een keer.");
    if (back.has("error")) throw fail(back.get("error") === "access_denied" ? "Je hebt Spotify geen toestemming gegeven." : `Spotify gaf een fout (${back.get("error")}).`);
    await tokens({ grant_type: "authorization_code", code: back.get("code"), redirect_uri: redirectUri, code_verifier: p.verifier });
    return true;
  }

  // ---------- opdrachten aan Spotify ----------
  async function api(method, path, body, tries = 4) {
    if (!s.refresh && !s.access) throw fail("Nog niet gekoppeld met Spotify.");
    if (s.refresh && Date.now() > s.expires - 60e3) await tokens({ grant_type: "refresh_token", refresh_token: s.refresh });
    let res;
    try {
      res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${s.access}`, ...(body && { "Content-Type": "application/json" }) },
        body: body && JSON.stringify(body) });
    } catch { throw fail("Geen verbinding met Spotify. Probeer het straks nog eens."); }
    if (res.ok) return res.json().catch(() => ({}));
    if (res.status === 401 && s.refresh && tries > 1) { s.expires = 0; return api(method, path, body, 1); }
    if (res.status === 429 && tries > 1) {
      const wait = Number(res.headers.get("Retry-After")) || 2;
      if (wait <= 20) { await sleep(wait * 1000 + 200); return api(method, path, body, tries - 1); }
    }
    const detail = ((await res.json().catch(() => ({}))).error || {}).message || "";
    const text = res.status === 429 ? "Spotify heeft het even te druk. Probeer het over een paar minuten nog eens."
      : res.status === 401 ? "Spotify herkent de koppeling niet meer. Koppel opnieuw."
      : res.status === 403 ? `Spotify staat dit niet toe${detail ? ` ("${detail}")` : ""}. Controleer of je Premium hebt en koppel opnieuw.`
      : `Spotify gaf een fout (${res.status}${detail ? `, ${detail}` : ""}).`;
    throw fail(text, { status: res.status });
  }

  // ---------- het goede nummer vinden ----------
  // De schrijfwijze verschilt: "(JUST LIKE) STARTING OVER" bij Arrow is bij Spotify "(Just Like) Starting Over - Remastered 2010".
  // Vergelijken op losse woorden, zonder haakjes, toevoegingen en accenten. Artiest én titel moeten kloppen: liever niet gevonden dan
  // een verkeerd nummer in je lijst.
  const flat = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’`´]/g, "").replace(/&/g, " and ");
  const words = (x) => flat(x).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const short = (title) => title.replace(/\s*[([].*?[)\]]/g, " ").replace(/\s+-\s+.*$/, "").trim() || title;
  const SMALL = new Set(["the", "de", "het", "and", "en", "a", "an", "ft", "feat", "featuring", "with", "x", "vs"]);
  const OTHER = /\b(karaoke|tribute|cover|instrumental|live|remix|acoustic|demo|sped up|slowed)\b/i;
  const inside = (a, b) => a.length > 0 && a.every((w) => b.includes(w));
  function score(song, track) {
    const main = (x) => { const w = words(x), m = w.filter((y) => !SMALL.has(y)); return m.length ? m : w; };
    const a = main(short(song.title)), b = main(short(track.name));
    const same = a.join(" ") === b.join(" ") || a.join("") === b.join("");
    if (!same && !inside(a, b) && !inside(b, a)) return 0;
    const wanted = main(song.artist), got = track.artists.flatMap((x) => main(x.name));
    const hits = wanted.filter((w) => got.includes(w)).length;
    const artistOk = hits > 0 && (hits / wanted.length >= 0.5 || track.artists.some((x) => inside(main(x.name), wanted)));
    if (!artistOk && wanted.join("") !== got.join("")) return 0;
    // Andere uitvoering dan op de radio? Alleen als er niets beters is.
    const odd = `${track.name} ${track.album ? track.album.name : ""}`.match(OTHER) && !OTHER.test(song.title);
    return (same ? 4 : 2) + Math.min(1, hits / wanted.length) - (odd ? 1.5 : 0);
  }
  async function findTrack(song) {
    const title = short(song.title), artist = song.artist.replace(/\s*[([].*?[)\]]/g, " ").split(/\s+(?:ft\.?|feat\.?|featuring)\s+/i)[0].trim();
    const plain = (x) => x.replace(/["“”]/g, "");
    let best = null, top = 0;
    for (const q of [`track:${plain(title)} artist:${plain(artist)}`, plain(`${artist} ${title}`)]) {
      const json = await api("GET", "/search?" + new URLSearchParams({ q, type: "track", limit: 10 }));
      for (const t of (json.tracks && json.tracks.items) || []) {
        const n = t && t.uri && t.artists ? score(song, t) : 0;
        if (n > top) { top = n; best = t; }
      }
      if (top >= 4) break;
    }
    return best && best.uri;
  }

  // ---------- in de lijst zetten ----------
  // songs: [{ artist, title, uri?, list?, miss? }] uit nummers.js, oudste eerst. uri = gevonden nummer, list = lijst waar het al in staat,
  // miss = niet gevonden. Wordt hier bijgewerkt; changed() bewaart het steeds, zodat je na een fout verder kunt waar je was.
  async function newList() {
    const made = await api("POST", "/me/playlists", { name: LIST_NAME, public: false, description: "Nummers die ik hoorde op de radio" });
    s.list = { id: made.id, url: (made.external_urls && made.external_urls.spotify) || `https://open.spotify.com/playlist/${made.id}` };
    save();
  }
  const inList = (song) => !!(s.list && song.list === s.list.id);
  async function add(songs, changed, progress) {
    const todo = songs.filter((x) => !inList(x) && !x.miss);
    let added = 0, missing = 0;
    for (const [i, song] of todo.entries()) {
      progress(i + 1, todo.length);
      if (song.uri) continue;
      song.uri = await findTrack(song) || "";
      song.miss = !song.uri;
      if (song.miss) missing++;
      changed();
    }
    const found = todo.filter((x) => x.uri);
    if (found.length && !s.list) await newList();
    for (let i = 0; i < found.length; i += 100) {
      const part = found.slice(i, i + 100), uris = [...new Set(part.map((x) => x.uri))];
      try { await api("POST", `/playlists/${s.list.id}/items`, { uris }); } catch (err) {
        if (err.status !== 404 || i) throw err;
        await newList();               // de lijst bestaat niet meer: een nieuwe
        await api("POST", `/playlists/${s.list.id}/items`, { uris });
      }
      for (const x of part) x.list = s.list.id;
      added += part.length;
      changed();
    }
    return { added, missing };
  }

  return { redirectUri, link, finish, add, inList, findTrack, score,
    get linked() { return !!s.refresh; },
    get clientId() { return s.clientId || ""; },
    get url() { return s.list ? s.list.url : ""; },
    unlink() { s = {}; localStorage.removeItem(KEY); } };
})();
