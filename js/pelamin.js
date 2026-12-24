/* Pelamin bergerak: bunga bergoyang, pengantin beralun dan berkelip.
   Setiap <img data-sway> dilukis semula pada satu kanvas WebGL. Tanpa WebGL, atau bila pengguna
   memilih kurang pergerakan, gambar biasa kekal dipaparkan. */
(() => {
  const hero = document.querySelector('.hero');
  const canvas = document.getElementById('pelamin');
  if (!hero || !canvas || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // preserveDrawingBuffer: gambar terakhir kekal walaupun animasi terhenti, supaya pengantin tidak hilang
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) return;

  const VS = `
    attribute vec2 p; varying vec2 uv;
    uniform vec4 box; uniform vec2 view; uniform float t, kind, seed; uniform vec2 px;
    vec2 turn(vec2 q, vec2 c, float a, float w){ vec2 d=(q-c)*px; float s=sin(a*w), k=cos(a*w); return c+vec2(d.x*k-d.y*s, d.x*s+d.y*k)/px; }
    void main(){
      uv = p; vec2 q = p; float h = 1.0 - p.y;
      if (kind < 0.5) {                       /* bunga */
        float g = sin(t*1.15+seed) + .45*sin(t*2.3+seed*1.7);
        q.x += g * .030 * h*h + .006*sin(t*2.0 + p.y*14.0 + seed);
        q.y += .005*sin(t*1.7 + p.x*11.0 + seed);
      } else if (kind < 1.5) {                /* pengantin */
        float groom = smoothstep(.485, .555, p.x);
        float tilt = mix(sin(t*.95), sin(t*.80+1.9), groom);
        vec2 neck = mix(vec2(.385,.345), vec2(.677,.268), groom);
        float head = 1.0 - smoothstep(neck.y-.035, neck.y+.035, p.y);
        q = turn(q, neck, radians(mix(1.9, 1.8, groom))*tilt, head);
        q.x += (.011*sin(t*.8 + groom*.9)) * h*h;           /* badan beralun */
        q.y -= .0035*sin(t*1.6 + groom*1.5) * smoothstep(.1,.75,h); /* nafas */
        float veil = smoothstep(.22, .0, p.x) * smoothstep(.35,.7,p.y);
        q.x += veil*(.016*sin(t*1.3 - p.y*6.0) + .006*sin(t*2.4 - p.y*11.0));
      } else if (kind < 2.5) {                /* bunga gantung */
        float a = .035*sin(t*.9+seed);
        q = turn(q, vec2(.5,.0), a, 1.0);
        q.x += .006*sin(t*2.1 + p.y*12.0 + seed);
      }
      vec2 s = (box.xy + q*box.zw)/view;
      gl_Position = vec4(s.x*2.0-1.0, 1.0-s.y*2.0, 0.0, 1.0);
    }`;
  const FS = `
    precision highp float; varying vec2 uv; uniform sampler2D tex; uniform float kind, blinkA, blinkB; uniform vec2 px;
    vec4 lid(vec4 c, vec2 e, vec2 r, float slope, float b, vec3 skin){
      vec2 d = uv*px - e; d.y -= d.x*slope; vec2 n = d/r; float in_ = 1.0 - smoothstep(.82,1.05,length(n));
      float edge = -1.05 + 1.65*b + .30*b*(1.0-n.x*n.x);
      float cover = in_ * (1.0 - smoothstep(edge-.06, edge+.06, n.y)) * step(.02,b);
      c.rgb = mix(c.rgb, skin, cover);
      float line = in_ * (1.0 - smoothstep(.10,.24,abs(n.y-edge))) * step(.02,b);
      c.rgb = mix(c.rgb, vec3(.20,.12,.13), line);
      return c;
    }
    void main(){
      vec4 c = texture2D(tex, uv);
      if (kind > .5 && kind < 1.5) {
        c = lid(c, vec2(278.6,209.0), vec2(21.5,15.2), 0.05, blinkA, vec3(0.988,0.896,0.818));
        c = lid(c, vec2(331.6,217.4), vec2(17.8,14.6), 0.12, blinkA, vec3(0.988,0.896,0.818));
        c = lid(c, vec2(487.8,125.4), vec2(14.6,9.4), -0.15, blinkB, vec3(0.990,0.875,0.767));
        c = lid(c, vec2(542.4,114.6), vec2(14.6,9.2), -0.08, blinkB, vec3(0.990,0.875,0.767));
      }
      gl_FragColor = c;
    }`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(pr)); return; }
  gl.useProgram(pr);
  const U = {};
  ['box', 'view', 't', 'kind', 'seed', 'px', 'blinkA', 'blinkB'].forEach(n => { U[n] = gl.getUniformLocation(pr, n); });

  const NX = 28, NY = 56, v = [];
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
    const a = x / NX, b = y / NY, c = (x + 1) / NX, d = (y + 1) / NY;
    v.push(a, b, c, b, a, d, a, d, c, b, c, d);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

  const KIND = { bunga: 0, orang: 1, gantung: 2, diam: 3 };
  const imgs = [...hero.querySelectorAll('img[data-sway]')];
  const cache = new Map();
  let items = [], W = 0, H = 0, raf = 0, last = 0, visible = true;

  function texture(img) {
    if (cache.has(img.src)) return cache.get(img.src);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(a => gl.texParameteri(gl.TEXTURE_2D, a[0], a[1]));
    cache.set(img.src, t);
    return t;
  }
  // Kanvas berhenti sebelum kad kiraan di telefon (--kaki); lapisan legap di atas kanvas boleh memotong gambar
  let HT = 0;
  function layout() {
    HT = hero.clientHeight;
    W = hero.clientWidth; H = Math.round(HT - (parseFloat(getComputedStyle(hero).getPropertyValue('--kaki')) || 0));
    if (!W || !H) return;
    const k = Math.min(2, devicePixelRatio || 1);
    canvas.width = W * k; canvas.height = H * k; canvas.style.height = H + 'px';
    gl.viewport(0, 0, canvas.width, canvas.height);
    const o = hero.getBoundingClientRect();
    items = imgs.map((img, i) => {
      const r = img.getBoundingClientRect();
      return { t: texture(img), kind: KIND[img.dataset.sway], seed: i * 1.9, flip: img.classList.contains('flip'), x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height, px: [img.naturalWidth, img.naturalHeight] };
    });
  }
  // Kelipan pantas setiap beberapa saat
  const blink = (t, every, at) => { const d = Math.abs(((t + at) % every) - .11); return Math.max(0, 1 - Math.max(0, d - .03) / .09); };
  function draw(t) {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(U.view, W, H);
    gl.uniform1f(U.t, t);
    gl.uniform1f(U.blinkA, blink(t, 3.7, 1.4));
    gl.uniform1f(U.blinkB, blink(t, 4.6, .5));
    items.forEach(m => {
      gl.bindTexture(gl.TEXTURE_2D, m.t);
      m.flip ? gl.uniform4f(U.box, m.x + m.w, m.y, -m.w, m.h) : gl.uniform4f(U.box, m.x, m.y, m.w, m.h);
      gl.uniform2f(U.px, m.px[0], m.px[1]);
      gl.uniform1f(U.kind, m.kind);
      gl.uniform1f(U.seed, m.seed);
      gl.drawArrays(gl.TRIANGLES, 0, NX * NY * 6);
    });
  }
  // Jika peranti gagal melukis (kanvas kosong), tunjuk gambar biasa supaya pengantin sentiasa nampak
  let semak = 0;
  function kosong() {
    const m = items.find(x => x.kind === 1), k = canvas.width / W, px = new Uint8Array(4);
    gl.readPixels(Math.round((m.x + m.w * .68) * k), Math.round(canvas.height - (m.y + m.h * .45) * k), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px[3] < 200;
  }
  // Gambar biasa dipaparkan dahulu. Kanvas menggantikannya hanya selepas langsir pembuka tiada
  // dan beberapa bingkai benar-benar dilukis di skrin, supaya pengantin tidak pernah kosong.
  let bingkai = 0;
  const statik = () => { bingkai = 0; hero.classList.remove('hidup'); };
  function tukar(now) {
    if (document.getElementById('pintu')) return statik();
    hero.classList.add('lukis');
    if (++bingkai < 4 || now < semak) return;
    semak = now + (hero.classList.contains('hidup') ? 2000 : 0);
    if (kosong()) statik(); else hero.classList.add('hidup');
  }
  function loop(now) {
    raf = 0;
    if (!visible || document.hidden || !hero.offsetParent) return;
    if (hero.clientWidth !== W || hero.clientHeight !== HT) { layout(); last = 0; }
    if (now - last > 30) { last = now; draw(now / 1000); tukar(now); }
    raf = requestAnimationFrame(loop);
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(loop); };

  Promise.all(imgs.map(i => i.decode())).then(() => {
    layout();
    draw(0);
    new IntersectionObserver(e => { visible = e[0].isIntersecting; if (visible) wake(); }).observe(hero);
    // Lukis semula serta-merta bila laman kembali kelihatan (tukar aplikasi, butang kembali)
    const segar = () => { if (!document.hidden && hero.clientWidth) { layout(); draw(performance.now() / 1000); statik(); wake(); } };
    document.addEventListener('visibilitychange', segar);
    addEventListener('pageshow', segar);
    new ResizeObserver(() => { if (hero.clientWidth) { layout(); draw(performance.now() / 1000); wake(); } }).observe(hero);
    canvas.addEventListener('webglcontextlost', statik);
    window.__pelamin = { draw, layout };
    wake();
  }).catch(e => console.warn('Pelamin statik:', e));
})();
