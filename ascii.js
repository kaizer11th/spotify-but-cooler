// GPU ASCII renderer: the scene (snow night or cover art) is computed per character cell.
const CHARS = ' .·:-=+*oxsS#%@';

const VS = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;

const FS = `#version 300 es
precision highp float;
uniform vec2 res, cell; uniform float time, play, fade;
uniform sampler2D atlas, coverA, coverB, words;
uniform float lyr, dpr; uniform vec3 pal[3];
out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }

float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+1.),f.x), f.y); }
float fbm(vec2 p){ return noise(p)*.55+noise(p*2.1)*.3+noise(p*4.3)*.15; }
float pine(vec2 p, float n, float base, float tall){
  float m=0.;
  for(int k=-1;k<=1;k++){
    float id=floor(p.x*n)+float(k);
    float H=tall*(.55+.7*h(vec2(id,n))), y=(p.y-base)/H;
    float x=abs(p.x-(id+.2+.6*h(vec2(n,id)))/n);
    float w=H*.27*(1.-y)*(1.-.5*fract(y*7.))+.0012*noise(p*220.);
    if(y<1.) m=max(m, y<0.?1.:smoothstep(.0015,-.0015,x-w));
  }
  return m;
}
vec3 night(vec2 uv){
  float ar=res.x/res.y; vec2 p=vec2(uv.x*ar,uv.y);
  vec3 c=mix(vec3(.55,.30,.62),vec3(.19,.10,.42),smoothstep(.2,.55,uv.y));
  c=mix(c,vec3(.03,.02,.12),smoothstep(.5,1.,uv.y));
  float wave=uv.y-.72-.09*sin(p.x*1.8+time*.08)-.08*fbm(vec2(p.x*1.5,time*.04));
  c+=vec3(.25,.22,.65)*exp(-abs(wave)*13.)*(.25+.55*noise(vec2(p.x*22.+time*.2,time*.1)));
  c+=step(.9985,h(floor(p*330.)))*smoothstep(.45,.8,uv.y)*.8;
  float m=length(p-vec2(ar*.7,.76));
  c+=vec3(.6,.48,.8)*(exp(-m*10.)*.55+exp(-m*3.)*.15);
  c=mix(c,vec3(1.,.95,.98)-.14*fbm(p*38.),smoothstep(.062,.059,m));
  for(int i=0;i<2;i++){
    float f=float(i), top=.45-f*.1+(fbm(vec2(p.x*(2.+f)+f*9.,f))-.5)*.34;
    if(uv.y<top){
      float cap=smoothstep(.09,0.,top-uv.y+.05*fbm(p*vec2(30.,12.)));
      c=mix(mix(vec3(.31,.18,.52),vec3(.18,.10,.37),f), vec3(.72,.62,.9)-f*.2, cap);
      c=mix(c,vec3(.45,.29,.62),smoothstep(.34,.2,uv.y)*.7);
    }
  }
  c=mix(c,vec3(.15,.08,.32),pine(p,17.,.23,.12));
  float g=.17+.045*sin(p.x*1.6+1.)+.012*sin(p.x*5.);
  if(uv.y<g) c=mix(vec3(.19,.14,.42),vec3(.76,.69,.96),pow(uv.y/g,1.6))+(fbm(p*14.)-.5)*.08;
  vec2 k=p-vec2(ar*.3,g+.02);
  c+=vec3(1.,.55,.25)*exp(-length(k*vec2(1.,2.4))*11.)*.45;
  if(abs(k.x)<.055 && k.y>-.02 && k.y<.045) c=vec3(.15,.06,.15)+.03*step(.5,fract(k.y*130.));
  float roof=.098-abs(k.x)*.72;
  if(k.y>=.042 && k.y<roof) c=mix(vec3(.42,.32,.65),vec3(.95,.90,1.),smoothstep(.016,.002,roof-k.y));
  if(abs(abs(k.x)-.026)<.011 && abs(k.y-.012)<.015) c=vec3(1.,.78,.4)*(.95+.05*sin(time*3.));
  c=mix(c,vec3(.07,.03,.17),pine(p,7.,.02+.05*abs(uv.x-.5),.27*smoothstep(.18,.45,abs(uv.x-.36))));
  return c;
}
float snow(vec2 px){
  float s=0., unit=res.y/900.;
  for(int i=0;i<4;i++){
    float f=float(i);
    vec2 q=px/(unit*(38.+f*26.));
    q.y+=time*(.55+f*.12); q.x+=sin(time*.3+q.y*.7+f*2.)*.4;
    vec2 id=floor(q), d=fract(q)-.5-(vec2(h(id+f),h(id+9.+f))-.5)*.6;
    s=max(s, step(.6,h(id+3.7+f))*smoothstep(.045+f*.022,.0,length(d))*(.45+f*.17));
  }
  return s;
}
// cover fills the screen at pixel resolution; a slow drift brings the whole artwork into view
vec3 samp(sampler2D t, vec2 q){
  float lod=max(0.,log2(float(textureSize(t,0).x)/max(res.x,res.y)));
  vec3 c=textureLod(t,q,lod).rgb;
  return clamp(c+(c-textureLod(t,q,lod+1.3).rgb)*.35,0.,1.);
}
vec3 art(vec2 uv){
  float big=max(res.x,res.y);
  vec2 q=(uv-.5)*res/big+.5+(1.-res/big)*.5*sin(time*.1);
  return mix(samp(coverA,q),samp(coverB,q),smoothstep(0.,1.,fade));
}
float glyph(float gi, vec2 f, vec2 size){
  return textureLod(atlas,vec2((gi+clamp(f.x,.06,.94))/${CHARS.length}.,f.y),max(0.,log2(32./size.x)-.7)).r;
}
void main(){
  vec2 px=gl_FragCoord.xy, uv=px/res;
  vec2 size=play>.5 ? floor(cell*1.5) : cell;
  vec2 id=floor(px/size), cuv=(id+.5)*size/res;
  vec3 n=play<1.?night(cuv):vec3(0);
  vec3 cc=play>.5?art(cuv):n;
  vec3 c=play>0.?mix(n,art(uv),play):n;
  float gi=floor(clamp(pow(lum(cc),.6)*14.+h(id)*1.6-.8,2.,14.)+.5);
  float ink=glyph(gi,fract(px/size),size);
  vec3 col=mix(c,cc,.2*play)*mix(.8+.5*ink, .76+.85*ink, play);
  if(play<1.) col=mix(col,vec3(.97,.94,1.),snow(px)*(1.-play));
  col*=mix(.75,1.,smoothstep(1.1,.3,length(uv-.5)));

  if(lyr>0.){
    float m=texture(words,uv).r;
    if(m>0.){
      vec2 lc=max(vec2(3,4),floor(vec2(2.6,3.6)*dpr));
      float g=glyph(10.+floor(h(floor(px/lc))*4.99),fract(px/lc),lc);
      float back=play>.5 ? (lum(art(vec2(.06,.2)))+lum(art(vec2(.16,.2)))+lum(art(vec2(.26,.2))))/3. : .2;
      vec3 text=back>.62 ? vec3(.07,.03,.12)+pal[1]*.12 : mix(vec3(1),pal[2],.12);
      col=mix(col, text*(back>.62 ? 1.1-.3*g : .9+.25*g), m*lyr);
    }
  }

  // one soft comet of light travelling round the screen edge
  float dx=min(px.x,res.x-px.x), dy=min(px.y,res.y-px.y);
  float s=dy<dx ? (px.y<res.y*.5 ? px.x : res.x+res.y+(res.x-px.x))
                : (px.x>res.x*.5 ? res.x+px.y : 2.*res.x+res.y+(res.y-px.y));
  float t=fract(s/(2.*(res.x+res.y))-time*.09);
  float comet=pow(t,4.)*smoothstep(1.,.93,t);
  vec3 tint=mix(mix(pal[1],pal[0],smoothstep(.2,.7,t)),pal[2],smoothstep(.7,.95,t));
  float near=exp(-min(dx,dy)/(res.y*.014));
  col=1.-(1.-col)*(1.-clamp(tint*near*(.1+1.1*comet),0.,1.));
  o=vec4(col,1);
}`;

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
  if (!gl) return { setCover() {}, setPlaying() {}, setColors() {}, setWords() {} }; // CSS gradient stays visible

  const sh = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog); gl.useProgram(prog);
  const u = n => gl.getUniformLocation(prog, n);
  const U = { res: u('res'), cell: u('cell'), time: u('time'), play: u('play'), fade: u('fade'), lyr: u('lyr'), dpr: u('dpr'), pal: u('pal') };

  const texture = (src, mip) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };

  const a = document.createElement('canvas'); a.width = CHARS.length * 32; a.height = 48;
  const x = a.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, a.width, a.height);
  x.fillStyle = '#fff'; x.font = 'bold 38px Consolas, Menlo, monospace';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  [...CHARS].forEach((ch, i) => x.fillText(ch, i * 32 + 16, 25, 31));
  const atlas = texture(a, true);
  const blank = new ImageData(1, 1);
  let covers = [texture(blank, true), texture(blank, true)];
  let words = texture(blank, true), lyr = 0, lyrTarget = 0;
  const pad = document.createElement('canvas'), pen = pad.getContext('2d');
  let pal = [139,92,246, 76,29,149, 196,165,255].map(v => v / 255), palTarget = [...pal];
  ['atlas', 'coverA', 'coverB', 'words'].forEach((n, i) => gl.uniform1i(u(n), i));

  let play = 0, target = 0, fade = 1, time = 0, last = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2), small = innerWidth < 760;
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.dpr, dpr);
    gl.uniform2f(U.cell, Math.max(3, Math.round(3 * dpr)), Math.max(4, Math.round(4 * dpr)));
  };
  addEventListener('resize', resize); resize();

  const frame = now => {
    requestAnimationFrame(frame);
    // no frame cap: requestAnimationFrame follows the monitor's refresh rate, and motion is timed by dt
    const dt = Math.min((now - last) / 1000, .1); last = now;
    if (!still.matches) time += dt;
    play += Math.sign(target - play) * Math.min(dt / 1.4, Math.abs(target - play));
    fade = Math.min(1, fade + dt / 1.6);
    lyr += (lyrTarget - lyr) * Math.min(1, dt * 6);
    pal = pal.map((v, i) => v + (palTarget[i] - v) * Math.min(1, dt * 2));
    gl.uniform1f(U.lyr, lyr < .01 ? 0 : lyr); gl.uniform3fv(U.pal, pal);
    [atlas, ...covers, words].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.uniform1f(U.time, time); gl.uniform1f(U.play, play); gl.uniform1f(U.fade, fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  requestAnimationFrame(frame);

  return {
    setCover(img) {
      gl.deleteTexture(covers[0]);
      covers = [covers[1], texture(img, true)];
      fade = 0;
    },
    setPlaying(on) { target = on ? 1 : 0; },
    setColors(list) { palTarget = list.flatMap(c => c.match(/\d+/g).map(v => v / 255)); },
    // draw the words sung so far; an empty string clears them
    setWords(line, count, font) {
      lyrTarget = count ? 1 : 0;
      if (!count) return;
      pad.width = canvas.width; pad.height = canvas.height;
      const dpr = canvas.width / innerWidth, size = Math.round((innerWidth < 760 ? 22 : 30) * dpr);
      const left = 30 * dpr, max = innerWidth < 760 ? pad.width - 2 * left : pad.width * .34;
      pen.fillStyle = '#000'; pen.fillRect(0, 0, pad.width, pad.height);
      pen.font = font.replace('SIZE', size + 'px'); pen.fillStyle = '#fff'; pen.textBaseline = 'alphabetic';
      // lay out the whole line first so words never jump, then draw only those already sung
      const rows = [[]];
      for (const w of line.split(' ')) {
        const row = rows.at(-1);
        if (row.length && pen.measureText([...row, w].join(' ')).width > max) rows.push([w]); else row.push(w);
      }
      let left_ = count;
      const base = pad.height - (innerWidth < 760 ? 200 : 104) * dpr;
      rows.forEach((row, i) => {
        const part = row.slice(0, Math.max(0, left_)); left_ -= row.length;
        pen.fillText(part.join(' '), left, base - (rows.length - 1 - i) * size * 1.3, max);
      });
      gl.deleteTexture(words); words = texture(pad, true);
    }
  };
}

// Three vivid, distinct colours from the cover, for the edge light
export function palette(img) {
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data, bins = new Map();
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const key = (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6);
    const e = bins.get(key) || [0, 0, 0, 0, 0];
    e[0] += r; e[1] += g; e[2] += b; e[3]++; e[4] += 1 + sat / 24;
    bins.set(key, e);
  }
  const out = [];
  for (const e of [...bins.values()].sort((p, q) => q[4] - p[4])) {
    const rgb = [0, 1, 2].map(i => e[i] / e[3]);
    const boost = 230 / Math.max(90, ...rgb);
    const col = rgb.map(v => Math.min(255, Math.round(v * boost)));
    if (out.every(o => Math.hypot(...o.map((v, i) => v - col[i])) > 70)) out.push(col);
    if (out.length === 3) break;
  }
  while (out.length < 3) out.push(out[0] || [139, 92, 246]);
  return out.map(v => `rgb(${v})`);
}
