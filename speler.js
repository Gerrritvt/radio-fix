// Eigen speler voor toestellen waar de app het volume van een gewone <audio>-stream niet kan regelen.
//
// Waarom: op een iPhone (elke browser, want ze draaien allemaal op WebKit) is audio.volume alleen-lezen,
// en Web Audio krijgt van een live Icecast-stream in <audio> geen geluid door (WebKit-bug 180696). Dan
// speelt de stream gewoon door op normaal volume en hoort de herkenning niets: reclame bleef hard.
//
// Deze speler haalt de MP3-stream daarom zelf op (fetch), pakt hem uit (lib/mpg123-decoder, WebAssembly)
// en geeft het geluid als stukjes door aan Web Audio (`out`). Volume en herkenning in app.js werken dan
// precies zoals op Android. Net als <audio> begint hij vooraan in de ~22 s die Icecast bij het verbinden
// meestuurt, dus de vertragingen in config.js kloppen ook hier.
(() => {
  "use strict";

  const PIECE_SEC = 0.2;        // zoveel geluid per stukje (minder stukjes = minder werk)
  const START_SEC = 0.25;       // zo ver vooruit begint het eerste stukje
  const REBUFFER_SEC = 1;       // buffer leeg geraakt: zoveel opnieuw opbouwen
  const STALL_MS = 10000;       // zo lang geen data: opnieuw verbinden
  const MAX_AHEAD_SEC = 90;     // zoveel klaargezet = het geluid staat stil (bijv. een telefoongesprek)

  let decoderLoading = null;
  function loadDecoder() {
    decoderLoading = decoderLoading || new Promise((ok, fail) => {
      if (typeof WebAssembly !== "object") return fail(new Error("geen WebAssembly"));
      const s = document.createElement("script");
      s.charset = "UTF-8";
      s.src = "lib/mpg123-decoder.min.js?v=" + window.RADIO_CONFIG.assetVersion;
      s.onload = () => (window["mpg123-decoder"] ? ok(window["mpg123-decoder"].MPEGDecoder) : fail(new Error("decoder ontbreekt")));
      s.onerror = () => { decoderLoading = null; s.remove(); fail(new Error("decoder niet geladen")); };
      document.head.append(s);
    });
    return decoderLoading;
  }

  class StreamPlayer {
    // out: AudioNode waar het geluid heen gaat. onStart(verbondenOp): eerste geluid na (opnieuw) verbinden.
    constructor({ ctx, out, url, onStart, onLost }) {
      Object.assign(this, { ctx, out, url, onStart, onLost });
      this.stopped = false;
      this.fails = 0;
      this.sources = new Set();
      this.resetClock();
    }

    resetClock() {
      this.nextTime = 0;        // ctx-tijd waarop het volgende stukje begint
      this.total = 0;           // seconden geluid klaargezet sinds het verbinden
    }

    // Seconden van de stream die al te horen waren (zoals audio.currentTime).
    time() {
      if (!this.nextTime) return 0;
      return Math.min(this.total, this.total - (this.nextTime - this.ctx.currentTime));
    }

    // Lukt als het eerste geluid klaarstaat; mislukt als de decoder niet laadt of er binnen maxMs niets komt.
    start(maxMs = 15000) {
      return new Promise((ok, fail) => {
        const timer = setTimeout(() => fail(new Error("geen geluid ontvangen")), maxMs);
        this.started = () => { clearTimeout(timer); ok(); };
        this.cancel = (err) => { clearTimeout(timer); fail(err); };
        loadDecoder().then((Decoder) => this.run(Decoder), this.cancel);
      });
    }

    stop() {
      this.stopped = true;
      if (this.cancel) this.cancel(new Error("gestopt"));
      clearTimeout(this.retry);
      if (this.wake) this.wake();
      if (this.ctrl) this.ctrl.abort();
      this.silence();
    }

    // Alles wat klaarstaat weggooien.
    silence() {
      for (const s of this.sources) { s.onended = null; try { s.stop(); } catch {} s.disconnect(); }
      this.sources.clear();
      this.resetClock();
    }

    async run(Decoder) {
      while (!this.stopped) {
        try { await this.connect(Decoder); } catch (err) { if (!this.stopped) console.warn("Stream onderbroken", err); }
        if (this.stopped) return;
        if (this.restart) { this.restart = false; continue; }
        // Wat klaarstaat speelt gewoon door (~22 s); ondertussen opnieuw verbinden: 1, 2, 4, 8, max 15 s.
        if (this.onLost) this.onLost();
        const wait = Math.min(15, 2 ** this.fails++) * 1000;
        await new Promise((ok) => { this.wake = ok; this.retry = setTimeout(ok, wait); });
      }
    }

    // Meteen opnieuw verbinden in plaats van wachten (bijv. het scherm gaat weer aan).
    hurry() { if (this.wake) this.wake(); }

    // Weggooien wat klaarstaat en meteen een nieuwe verbinding (reclame vooraf, zie beginSync in app.js).
    again() {
      this.restart = !!this.ctrl && !this.ctrl.signal.aborted;      // anders wordt er al opnieuw verbonden
      this.silence();
      if (this.restart) this.ctrl.abort(); else this.hurry();
    }

    async connect(Decoder) {
      const ctrl = this.ctrl = new AbortController();
      const begun = Date.now();
      let last = begun, decoder = null, first = true;
      const dog = setInterval(() => { if (Date.now() - last > STALL_MS) ctrl.abort(); }, 2000);
      try {
        decoder = new Decoder({ enableGapless: false });
        await decoder.ready;
        const res = await fetch(this.url + "?t=" + begun, { cache: "no-store", signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error("HTTP " + res.status);
        const reader = res.body.getReader();
        let parts = [], samples = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) throw new Error("stream gestopt");
          if (this.stopped) return;
          last = Date.now();
          const d = decoder.decode(value);
          if (d.samplesDecoded) { parts.push(d.channelData); samples += d.samplesDecoded; }
          if (samples < PIECE_SEC * (d.sampleRate || 48000)) continue;
          if (first) {
            // Nieuwe verbinding: die begint weer ~22 s achter live, dus op dezelfde plek als waar we waren.
            first = false;
            this.silence();
            this.fails = 0;
          }
          const fresh = !this.nextTime;
          this.schedule(parts, samples, d.sampleRate);
          parts = []; samples = 0;
          if (fresh) { if (this.onStart) this.onStart(begun); this.started(); }
          if (this.nextTime - this.ctx.currentTime > MAX_AHEAD_SEC) {
            // Het geluid staat stil terwijl de stream doorloopt: buffer niet vol laten lopen.
            this.silence();
            throw new Error("geluid staat stil");
          }
        }
      } finally {
        clearInterval(dog);
        ctrl.abort();
        if (decoder) try { decoder.free(); } catch {}
      }
    }

    schedule(parts, samples, rate) {
      const ctx = this.ctx, buf = ctx.createBuffer(2, samples, rate);
      let at = 0;
      for (const [l, r] of parts) {
        buf.getChannelData(0).set(l, at);
        buf.getChannelData(1).set(r || l, at);
        at += l.length;
      }
      const t = ctx.currentTime;
      if (!this.nextTime) this.nextTime = t + START_SEC;
      else if (this.nextTime < t + 0.01) this.nextTime = t + REBUFFER_SEC;     // hapering: we lopen nu verder achter
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.out);
      src.onended = () => { this.sources.delete(src); src.disconnect(); };
      src.start(this.nextTime);
      this.sources.add(src);
      this.nextTime += samples / rate;
      this.total += samples / rate;
    }
  }

  window.RadioSpeler = { StreamPlayer, loadDecoder };
})();
