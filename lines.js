/* Contour lines around the name, after the projection at Eboran Galerie.
   1. The name and the photo are stamped into a small mask.
   2. From that mask we measure, for every point, how far away the nearest edge is.
   3. A shader draws a pair of lines at regular distances and lets them travel outwards. */
{
const stage = document.querySelector('.open');
const canvas = stage && stage.querySelector('canvas');
const gl = canvas && canvas.getContext('webgl2', {alpha: true, antialias: false});

if (gl) {
  const LINE = getComputedStyle(document.documentElement).getPropertyValue('--lines').trim()
    .match(/[\da-f]{2}/gi).map(v => parseInt(v, 16)/255);   // set in style.css, six-digit hex
  const spacing = () => innerWidth > 760 ? 34 : 22;   // pixels between pairs
  const SPEED = 7;                               // pixels per second
  const CELL = 2.5;                              // mask resolution in pixels
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const vs = `#version 300 es
  in vec2 p; out vec2 uv; void main(){ uv = p*.5+.5; uv.y = 1.-uv.y; gl_Position = vec4(p,0,1); }`;
  const fs = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D field; uniform vec2 size; uniform float t, gap, speed; uniform vec3 ink, mouse;
  float h(vec2 p){ p = fract(p*vec2(.1031,.1030)); p += dot(p, p.yx+33.33); return fract((p.x+p.y)*p.x); }
  float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
  float stroke(float x, float w, float a){ return 1.-smoothstep(w-a, w+a, abs(x)); }
  void main(){
    vec2 px = uv*size;
    float d = texture(field, uv).r;
    if (d < 0.) { o = vec4(0); return; }
    float far = smoothstep(0., 170., d);
    float w = d + far*(70.*(n(px*.0055+t*.03)-.5) + 26.*(n(px*.013-t*.04)-.5));
    vec2 m = px-mouse.xy;
    w -= mouse.z*54.*exp(-dot(m,m)/15000.)*smoothstep(0.,60.,d);
    float ph = w - t*speed;
    float g = clamp(length(vec2(dFdx(w), dFdy(w)))/fwidth(px.x), .14, 1.6);
    float thick = mix(2.6, .8, smoothstep(0., 330., d));
    float x = abs((fract(ph/gap)-.5)*gap);
    float a = stroke((x-gap*.147)/g, thick*(.45+gap*.0162), .5);      // constant line width, however steep the field is
    a *= smoothstep(gap*.2, gap*.38, d);
    o = vec4(ink*a, a);
  }`;
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);

  if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(prog, 0, 'p');
    gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
    const u = name => gl.getUniformLocation(prog, name);
    const uSize = u('size'), uTime = u('t'), uMouse = u('mouse'), uGap = u('gap');
    gl.uniform3fv(u('ink'), LINE); gl.uniform1f(u('speed'), SPEED);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
                          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, k, v);

    // exact squared distance along one row or column (Felzenszwalb & Huttenlocher)
    const pass = (f, n, start, step) => {
      const v = new Int32Array(n), z = new Float64Array(n + 1), row = new Float64Array(n);
      for (let i = 0; i < n; i++) row[i] = f[start + i*step];
      let k = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < n; q++) {
        let s;
        do { const r = v[k]; s = (row[q] + q*q - row[r] - r*r) / (2*q - 2*r); } while (s <= z[k] && --k > -1);
        k++; v[k] = q; z[k] = s; z[k+1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < n; q++) { while (z[k+1] < q) k++; f[start + q*step] = (q - v[k])**2 + row[v[k]]; }
    };

    const blur = (a, w, h, r) => {
      const b = new Float32Array(a.length);
      for (const [n, m, s, l] of [[w, h, 1, w], [h, w, w, 1]]) {
        for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let k = -r; k <= r; k++) sum += a[j*l + Math.min(n-1, Math.max(0, i+k))*s];
          b[j*l + i*s] = sum / (2*r + 1);
        }
        a.set(b);
      }
    };

    const measure = () => {
      const box = stage.getBoundingClientRect();
      const w = Math.ceil(box.width/CELL), h = Math.ceil(box.height/CELL);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d', {willReadFrequently: true});
      const place = el => { const r = el.getBoundingClientRect(); return [(r.left-box.left)/CELL, (r.top-box.top)/CELL, r.width/CELL, r.height/CELL]; };
      const photo = place(stage.querySelector('.shot')); x.fillRect(...photo);
      const [l, t, lw] = place(stage.querySelector('h1 svg')), s = lw/3289;
      x.setTransform(s, 0, 0, s, l - 43*s, t + 14*s);
      x.fill(new Path2D(stage.querySelector('#skili').getAttribute('d')));

      const px = x.getImageData(0, 0, w, h).data, d2 = new Float64Array(w*h), inside = new Uint8Array(w*h);
      for (let i = 0; i < w*h; i++) { inside[i] = px[i*4+3] > 127; d2[i] = inside[i] ? 0 : 1e9; }
      for (let i = 0; i < w; i++) pass(d2, h, i, w);
      for (let j = 0; j < h; j++) pass(d2, w, j*w, 1);
      const d = Float32Array.from(d2, v => Math.sqrt(v)*CELL), soft = d.slice();
      for (let i = 0; i < 3; i++) blur(soft, w, h, 9);
      for (let i = 0; i < w*h; i++) {
        if (inside[i]) { d[i] = -CELL; continue; }
        const k = Math.min(1, Math.max(0, (d[i]-12)/70)); d[i] += (soft[i]-d[i])*k*k*(3-2*k);
      }
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(box.width*dpr); canvas.height = Math.round(box.height*dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(uGap, spacing());
      gl.uniform2f(uSize, box.width, box.height);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, d);
    };

    const mouse = {x: 0, y: 0, on: 0, to: 0};
    stage.addEventListener('pointermove', e => {
      const b = stage.getBoundingClientRect(); mouse.x = e.clientX-b.left; mouse.y = e.clientY-b.top; mouse.to = 1;
    });
    stage.addEventListener('pointerleave', () => { mouse.to = 0; });

    let seen = true, frame = 0;
    const draw = now => {
      frame = 0;
      mouse.on += (mouse.to-mouse.on)*.07;
      gl.uniform1f(uTime, still.matches ? 4 : now/1000);
      gl.uniform3f(uMouse, mouse.x, mouse.y, still.matches ? 0 : mouse.on);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (seen && !still.matches) frame = requestAnimationFrame(draw);
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(draw); };
    new ResizeObserver(() => { measure(); wake(); }).observe(stage);
    document.fonts.ready.then(() => { measure(); wake(); });
    addEventListener('load', () => { measure(); wake(); });
    new IntersectionObserver(e => { seen = e[0].isIntersecting; if (seen) wake(); }).observe(stage);
    still.addEventListener('change', wake);
  }
}
}
