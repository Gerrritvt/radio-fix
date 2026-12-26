// Feestje bij een favoriet (v18): de foto van wie dit nummer koos komt groot in beeld, met confetti, en vliegt
// daarna klein naar de "Nu"-kaart. Alleen beeld: heeft geen invloed op het geluid. top2000.js bepaalt wanneer.
// Tikken = meteen klein. Staat "minder beweging" aan op het toestel, dan komt de foto rustig in beeld, zonder confetti.
(() => {
  "use strict";
  const BIG_MS = 4600, FLY_MS = 800;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };

  // Foto van iemand; lukt die niet, dan de eerste letter op een gekleurde cirkel.
  function face(p) {
    const box = el("span", "face"), img = el("img");
    box.style.setProperty("--f1", p.colors[0]);
    box.style.setProperty("--f2", p.colors[1]);
    img.alt = "";
    img.addEventListener("error", () => { box.classList.add("no-photo"); box.replaceChildren(p.name[0]); });
    img.src = p.photo;
    box.append(img);
    box.ready = img.decode ? img.decode().catch(() => {}) : Promise.resolve();
    return box;
  }

  // ---------- confetti ----------
  const GRAVITY = 900;
  function confetti(canvas, colors) {
    const g = canvas.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1);
    const W = innerWidth, H = innerHeight, bits = [];
    canvas.width = W * dpr; canvas.height = H * dpr;
    let raf = 0, last = 0;
    const rnd = (a, b) => a + Math.random() * (b - a);
    function burst(x, y, n, angle, spread, power) {
      for (let i = 0; i < n; i++) {
        const a = angle + rnd(-spread, spread), v = power * rnd(.45, 1), r = Math.random();
        bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: rnd(7, 13), rot: rnd(0, 6.3), spin: rnd(-7, 7), flip: rnd(0, 6.3), flap: rnd(5, 12),
          color: colors[Math.floor(Math.random() * colors.length)], shape: r < .1 ? "★" : r < .2 ? "♪" : r < .35 ? "o" : "" });
      }
      if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
    }
    function frame(t) {
      const dt = last ? Math.min(.05, (t - last) / 1000) : .016;
      last = t;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i], drag = Math.exp(-1.9 * dt);
        b.vx *= drag; b.vy = b.vy * drag + GRAVITY * dt;
        b.x += (b.vx + Math.sin(b.flip) * 26) * dt; b.y += b.vy * dt;
        b.rot += b.spin * dt; b.flip += b.flap * dt;
        if (b.y > H + 30) { bits.splice(i, 1); continue; }
        g.save();
        g.translate(b.x, b.y); g.rotate(b.rot); g.fillStyle = b.color;
        if (b.shape === "o") { g.beginPath(); g.arc(0, 0, b.size * .42, 0, 6.3); g.fill(); }
        else if (b.shape) { g.font = `${b.size * 2}px sans-serif`; g.textAlign = "center"; g.fillText(b.shape, 0, b.size * .6); }
        else { g.scale(1, Math.cos(b.flip)); g.fillRect(-b.size / 2, -b.size / 3, b.size, b.size * .66); }
        g.restore();
      }
      raf = bits.length ? requestAnimationFrame(frame) : 0;
    }
    return { burst, stop: () => { cancelAnimationFrame(raf); bits.length = 0; } };
  }

  // ---------- het feestje ----------
  let party = null;   // { minimize, end } zolang er iets groot in beeld is

  // people: [{ name, photo, colors }], names: "Golan & Jur", mini: element in de kaart met dezelfde gezichten,
  // example: uitproberen met ?feest=... (dit nummer speelt nu niet).
  function show({ people, names, title, artist, pos, mini, example }) {
    stop();
    const still = calm(), timers = [];
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    const big = people.map(face), colors = [...new Set([...people.flatMap((p) => p.colors), "#ffffff", "#ffd34d", "#ff5a36"])];
    const canvas = el("canvas"), bg = el("div", "feest-bg"), rays = el("div", "feest-rays");
    const letters = [...names].map((c) => el("i", "", c === " " ? "\u00a0" : c));
    const song = el("p", "feest-song", el("b", "", title), el("span", "", `${artist} · nr. ${pos}`));
    const top = el("p", "feest-top", example ? "★ Voorbeeld ★" : "★ Favoriet van ★"), name = el("p", "feest-name" + (names.length > 7 ? " long" : ""), ...letters);
    const pics = el("div", `feest-pics n${big.length}`, ...big);
    const box = el("div", "feest", bg, rays, el("div", "feest-mid", pics, top, name, song), canvas);
    box.setAttribute("aria-hidden", "true");      // de kaart zelf vertelt het al
    box.style.setProperty("--f1", people[0].colors[0]);
    box.style.setProperty("--f2", people[people.length - 1].colors[1]);
    mini.classList.add("waiting");
    const me = party = { minimize, end };
    let paper = null, flying = false;

    function end() {
      if (party === me) party = null;
      timers.forEach(clearTimeout);
      if (paper) paper.stop();
      document.removeEventListener("visibilitychange", onHide);
      box.remove();
      mini.classList.remove("waiting");
    }
    const onHide = () => { if (document.visibilityState !== "visible") end(); };
    document.addEventListener("visibilitychange", onHide);
    box.addEventListener("click", () => minimize());

    // Wachten tot de foto's er zijn (hoogstens 4 s), dan pas beginnen.
    Promise.race([Promise.all(big.map((b) => b.ready)), new Promise((ok) => setTimeout(ok, 4000))]).then(() => { if (party === me) begin(); });

    function begin() {
      document.body.append(box);
      bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: "both" });
      later(BIG_MS, minimize);
      if (still) { box.firstChild.nextSibling.remove(); pics.parentNode.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, fill: "both" }); return; }

      rays.animate([{ opacity: 0, scale: .3 }, { opacity: 1, scale: 1 }], { duration: 900, easing: "ease-out", fill: "both" });
      // Gezichten springen van onderen het beeld in, en deinen daarna mee.
      big.forEach((b, i) => {
        const side = big.length === 1 ? 0 : i ? 1 : -1, tilt = side * 5;
        b.animate([
          { transform: `translate(${side * 60}vw, 90vh) rotate(${side * 40 || -25}deg) scale(.5)`, offset: 0, easing: "cubic-bezier(.2,.8,.3,1)" },
          { transform: `translate(0, -7vh) rotate(${tilt + 5}deg) scale(1.1)`, offset: .55, easing: "ease-in-out" },
          { transform: `translate(0, 1.5vh) rotate(${tilt - 3}deg) scale(.96)`, offset: .8, easing: "ease-in-out" },
          { transform: `rotate(${tilt}deg)`, offset: 1 }], { duration: 950, delay: 120 + i * 160, fill: "both" });
        const beat = i % 2 ? -1 : 1;
        later(1250, () => b.animate([{ transform: `rotate(${tilt}deg)` }, { transform: `translateY(-2.2%) rotate(${tilt + 5 * beat}deg) scale(1.03)` },
          { transform: `rotate(${tilt}deg)` }, { transform: `translateY(-2.2%) rotate(${tilt - 5 * beat}deg) scale(1.03)` }, { transform: `rotate(${tilt}deg)` }],
        { duration: 1060, iterations: Infinity, easing: "ease-in-out" }));
      });
      const up = (e, delay, from = 24) => e.animate([{ opacity: 0, transform: `translateY(${from}px)` }, { opacity: 1, transform: "none" }], { duration: 420, delay, easing: "cubic-bezier(.2,.9,.3,1.2)", fill: "both" });
      up(top, 650);
      letters.forEach((l, i) => l.animate([{ opacity: 0, transform: "translateY(60%) scale(.3) rotate(-20deg)" }, { opacity: 1, transform: "translateY(-14%) scale(1.15) rotate(4deg)", offset: .6 }, { opacity: 1, transform: "none" }],
        { duration: 520, delay: 780 + i * 55, easing: "ease-out", fill: "both" }));
      up(song, 1300);

      paper = confetti(canvas, colors);
      const W = innerWidth, H = innerHeight, power = Math.min(3600, H * 3.3);
      const cannons = (n) => { paper.burst(0, H, n, -1.18, .3, power); paper.burst(W, H, n, -1.96, .3, power); };
      later(620, () => { cannons(50); paper.burst(W / 2, H * .38, 45, -1.57, 3.14, power * .32); });
      later(1900, () => cannons(38));
      later(2900, () => cannons(30));
    }

    // Klein worden: elk gezicht vliegt naar zijn plek in de kaart.
    function minimize() {
      if (flying || !box.isConnected) return;
      flying = true;
      const out = (e, ms = 380) => e.animate([{ opacity: getComputedStyle(e).opacity }, { opacity: 0 }], { duration: ms, fill: "forwards" });
      [top, name, song].forEach((e) => out(e, 260));
      out(rays); out(bg, 600);
      const goals = [...mini.children];
      if (still || goals.length !== big.length) { out(pics); later(600, end); return; }
      big.forEach((b, i) => {
        const now = getComputedStyle(b).transform;
        b.getAnimations().forEach((a) => a.cancel());
        const a = b.getBoundingClientRect(), z = goals[i].getBoundingClientRect();
        const dx = z.left + z.width / 2 - a.left - a.width / 2, dy = z.top + z.height / 2 - a.top - a.height / 2, s = z.width / a.width;
        b.animate([{ transform: now === "none" ? "translate(0, 0)" : now, easing: "cubic-bezier(.4,0,.6,1)" },
          { transform: `translate(${dx * .25}px, ${dy * .1 + 20}px) rotate(-8deg) scale(${1 + (s - 1) * .3})`, offset: .4, easing: "cubic-bezier(.4,0,.2,1)" },
          { transform: `translate(${dx}px, ${dy}px) scale(${s})` }], { duration: FLY_MS, delay: i * 90, fill: "forwards" });
      });
      later(FLY_MS + (big.length - 1) * 90, () => {
        mini.classList.remove("waiting");
        pics.style.visibility = "hidden";
        [...mini.children].forEach((m) => m.animate([{ transform: "scale(1)" }, { transform: "scale(1.3) rotate(6deg)" }, { transform: "scale(.94)" }, { transform: "none" }], { duration: 480, easing: "ease-out" }));
        const z = mini.getBoundingClientRect();
        paper.burst(z.left + z.width / 2, z.top + z.height / 2, 26, -1.57, 3.14, 420);
      });
      box.style.pointerEvents = "none";            // de knoppen eronder doen het meteen weer
      later(FLY_MS + 1700, end);
    }
  }
  function stop() { if (party) party.end(); }

  window.RadioFeest = { face, show, stop };
})();
