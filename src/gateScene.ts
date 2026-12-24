import doorColour from "./assets/door-colour.webp";
import doorRelief from "./assets/door-relief.webp";
import gateColour from "./assets/gate-colour.webp";
import gateRelief from "./assets/gate-relief.webp";

/*
 * The palace gate, drawn as one lit relief. Scene units: x runs from the middle of the gate,
 * y down from the top of the wall, which is 832 units high. The maps come from tools/bake_gate.py.
 */
const WALL = 832;
const SEAL_Y = 560;

const VERTEX = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size; uniform vec2 origin; uniform float scale, time, open, flame;
uniform vec2 torch;
uniform sampler2D gateR, gateC, doorR, doorC;
out vec4 result;

const float WALL = ${WALL}.;
const vec3 FIRE = vec3(1., .56, .22), HALL = vec3(1., .66, .28), MOON = vec3(.34, .5, .9);

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
/* Distance from the edge of the gateway; negative inside it. */
float arch(vec2 p){ return (p.y < 420. ? length(p - vec2(0., 420.)) : abs(p.x)) - 190.; }

/* A map stacks slope x, slope y and height, one above the other. */
vec3 relief(sampler2D map, vec2 uv){
  uv.y = clamp(uv.y, .002, .998);
  return vec3(texture(map, vec2(uv.x, uv.y/3.)).r, texture(map, vec2(uv.x, (uv.y+1.)/3.)).r, texture(map, vec2(uv.x, (uv.y+2.)/3.)).r);
}
vec2 wallUV(vec2 p){ float x = abs(p.x); x = x > 1024. ? mod(x, 2048.) : x; x = x > 1024. ? 2048. - x : x; return vec2(1. - x/1024., p.y/WALL); }
float heightAt(vec2 p){ if (p.y < 0. || p.y > WALL) return 0.; return texture(gateR, vec2(wallUV(p).x, (clamp(p.y/WALL, .002, .998)+2.)/3.)).r * 100.; }

/* How much of the light reaches this point past the raised stone. */
float shadow(vec2 p, float h, vec3 l){
  float lit = 1.; vec2 d = l.xy - p; float dh = l.z - h;
  float reach = min(1., 90. / max(length(d), 1.));
  for (int i = 1; i <= 9; i++){ float t = float(i)/9. * reach; lit = min(lit, 1. - clamp((heightAt(p + d*t) - h - dh*t - 1.5) * .16, 0., 1.)); }
  return lit;
}
vec3 shade(vec3 colour, vec3 n, vec3 pos, vec3 light, vec3 tint, float range, float gloss){
  vec3 l = light - pos; float dist = length(l); l /= dist;
  float fall = 1. / (1. + dist*dist/(range*range));
  vec3 h = normalize(l + vec3(0,0,1));
  return tint * fall * (colour * max(dot(n, l), 0.) + gloss * pow(max(dot(n, h), 0.), 36.) * (.25 + colour));
}

vec3 sky(vec2 p, float top){
  float up = clamp(-p.y / max(top, 1.), 0., 1.);
  vec3 c = mix(vec3(.050, .070, .16), vec3(.008, .016, .055), pow(up, .7));
  c += vec3(.20, .085, .035) * exp(-max(-p.y, 0.)/110.) * .55;
  vec2 g = p / 26.; vec2 cell = floor(g); float r = hash(cell);
  if (r > .82){ vec2 at = vec2(hash(cell + 3.1), hash(cell + 7.7))*.7 + .15; float d = length(fract(g) - at);
    c += vec3(.85, .9, 1.) * smoothstep(.09, .0, d) * (r - .82) * 5. * (.65 + .35*sin(time*1.4 + r*300.)); }
  return c;
}

/* The lit hall beyond the doors: arches repeating into the distance. */
vec3 hall(vec2 p){
  vec2 c = p - vec2(0., 640.);
  float glow = exp(-dot(c, c) / 42000.);
  vec3 col = mix(vec3(.09, .035, .012), HALL * .85, glow);
  float k = 1.;
  for (int i = 0; i < 5; i++){ k *= 1.28; vec2 q = c*k + vec2(0., 640.);
    float d = arch(q); float edge = smoothstep(0., 5., d);
    col = mix(col, col * (.34 + .1*float(i)) , edge * .75);
    col += HALL * exp(-abs(d)/4.) * .16; }
  float a = atan(c.x, -c.y); col += HALL * glow * .35 * noise(vec2(a*7., time*.25));
  return col * (.25 + .95*open);
}

void main(){
  vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 p = (px - origin) / scale;
  float top = origin.y / scale;
  vec3 torchPos = vec3(torch, 150.);
  vec3 torchTint = FIRE * 4.3 * flame;
  vec3 hallTint = HALL * 2.6 * open;
  float edge = arch(p);
  vec3 col;

  if (p.y > WALL){
    /* Threshold paving, carved with the interlaced circles used on Assyrian palace floors. */
    float fy = p.y - WALL; float persp = 1. + fy/260.;
    vec2 g = vec2(p.x/persp, 900.*(1. - 1./persp)) / 62.;
    float line = 1.;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++){ vec2 q = fract(g) - vec2(i, j) - .5; line = min(line, abs(length(q) - .707)); }
    float carve = smoothstep(.0, .055, line);
    float n = noise(p*.09)*.5 + noise(p*.5)*.3;
    vec3 stone = vec3(.42, .33, .22) * (.55 + .45*carve) * (.72 + n*.5);
    float far = 1. / (1. + pow(length((p - vec2(torch.x, max(torch.y, WALL - 40.))) / vec2(1., .6)) / 330., 2.));
    col = stone * (vec3(.05, .07, .13) + FIRE * far * 1.2 * flame);
    float beam = smoothstep(120., -60., abs(p.x) - 170. - fy*.75) * exp(-fy/240.);
    col += stone * HALL * beam * 1.25 * open;
    col += HALL * beam * open * .10 * exp(-fy/90.);
    col *= .45 + .55*smoothstep(0., 26., fy);
  } else {
    float gateway = smoothstep(1., -1., edge);
    vec3 r = p.y < 0. ? vec3(0.) : relief(gateR, wallUV(p));
    bool solid = p.y >= 0. && r.z > .02;
    if (solid && edge > -1.){
      float side = p.x > 0. ? -1. : 1.;
      vec2 slope = (r.xy - .5) * 6.; slope.x *= side;
      vec3 n = normalize(vec3(-slope, 1.35));
      float h = r.z * 100.;
      vec3 c = texture(gateC, wallUV(p)).rgb; c *= c;
      float sat = (max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))) / max(max(c.r, max(c.g, c.b)), .01);
      float blue = smoothstep(0., .12, c.b - c.r);
      float gloss = .04 + .5*max(blue, smoothstep(.75, .95, sat)*.7);
      vec3 pos = vec3(p, h);
      col = c * (vec3(.040, .058, .115) + MOON * .20 * max(dot(n, normalize(vec3(-.5, -.75, .5))), 0.));
      col += shade(c, n, pos, torchPos, torchTint, 190., gloss) * mix(.22, 1., shadow(p, h, torchPos));
      col += shade(c, n, pos, vec3(0., 560., 70.), hallTint, 130., gloss) * open;
      col *= 1. - .5*exp(-max(edge, 0.)/5.);
    } else if (edge < 1.){
      col = hall(p);
      float turn = open * 1.32, wide = 190. * cos(turn), s = (190. - abs(p.x)) / wide;
      float shrink = 1. - .20 * sin(turn) * s;
      float y = ${SEAL_Y}. + (p.y - ${SEAL_Y}.) / shrink;
      if (s < 1. && y > 230. && y < WALL){
        vec2 uv = vec2(s, (y - 230.)/602.);
        vec3 d = relief(doorR, uv); float side = p.x > 0. ? -1. : 1.;
        vec2 slope = (d.xy - .5) * 6.; slope.x *= side;
        vec3 n = normalize(vec3(-slope, 1.35)); float a = -turn * side;
        n = vec3(n.x*cos(a) + n.z*sin(a), n.y, -n.x*sin(a) + n.z*cos(a));
        vec3 c = texture(doorC, uv).rgb; c *= c; float metal = smoothstep(.10, .24, c.r);
        vec3 pos = vec3(p, -30. - 190.*s*sin(turn) + d.z*60.);
        vec3 leaf = c * vec3(.050, .062, .11) + shade(c, n, pos, torchPos, torchTint, 210., .08 + 1.1*metal);
        leaf += c * HALL * open * 1.4 * s;
        leaf *= .45 + .55*smoothstep(0., 34., -edge);
        leaf *= 1. - .6*smoothstep(.985, 1., s) * (1. - open);
        col = leaf;
      }
      col = mix(texture(gateC, wallUV(vec2(p.x + sign(p.x)*4., p.y))).rgb * .05, col, smoothstep(0., 2.5, -edge));
    } else col = sky(p, top);
  }

  /* The torch flame, drifting sparks and the haze around the open gate. */
  vec2 f = p - torch; float lick = noise(vec2(f.x*.06, f.y*.03 + time*3.2));
  vec2 body = vec2(f.x*(1. + .012*max(-f.y, 0.)) + (lick - .5)*(8. - f.y*.28)*step(f.y, 12.), f.y);
  float fl = exp(-dot(body*vec2(.13, body.y < 0. ? .042 : .13), body*vec2(.13, body.y < 0. ? .042 : .13)));
  col += (vec3(1.5, .85, .30)*fl + vec3(1.2, 1., .6)*pow(fl, 5.)) * flame * .95;
  col += FIRE * .085 * flame * exp(-length(f)/130.);
  for (int i = 0; i < 12; i++){ float k = float(i); float life = fract(time*(.14 + .05*hash(vec2(k, 1.))) + hash(vec2(k, 2.)));
    vec2 at = torch + vec2(sin(life*7. + k*2.4)*(14. + 34.*life) + (hash(vec2(k, 3.)) - .5)*30., -30. - life*260.);
    col += FIRE * 1.6 * (1. - life) * smoothstep(3.2, .6, length(p - at)) * flame; }
  col += HALL * open * .09 * exp(-length((p - vec2(0., 600.))*vec2(1., .8))/230.);

  vec2 v = px/size - .5; col *= 1. - .55*dot(v, v);
  col = col*(2.51*col + .03)/(col*(2.43*col + .59) + .14);
  col = pow(clamp(col, 0., 1.), vec3(1./2.2));
  result = vec4(col + (hash(px + fract(time)) - .5)/255., 1.);
}`;

export type Layout = { x: number; y: number; scale: number };
export type Scene = { point: (x: number, y: number) => void; open: () => void; destroy: () => void };

/** Where the door seal sits, in CSS pixels, for a box of this size. */
export function layoutFor(width: number, height: number, zoom = 1): Layout & { originY: number } {
  const scale = Math.min(width / 1120, height / 1370);
  const spare = height / scale - WALL;
  const originY = (spare * (width < height ? 0.56 : 0.7)) * scale;
  const z = scale * zoom;
  const y = originY + SEAL_Y * scale;
  return { x: width / 2, y, scale: z, originY: y - SEAL_Y * z };
}

export async function createScene(canvas: HTMLCanvasElement, still: boolean, onFail: () => void): Promise<Scene | null> {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const images = await Promise.all([gateRelief, gateColour, doorRelief, doorColour].map(async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; }));
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(shader)); return null; }
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = Object.fromEntries(["size", "origin", "scale", "time", "open", "flame", "torch"].map((n) => [n, at(n)]));
  ["gateR", "gateC", "doorR", "doorC"].forEach((name, i) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    const relief = i % 2 === 0;
    gl.texImage2D(gl.TEXTURE_2D, 0, relief ? gl.R8 : gl.RGB8, relief ? gl.RED : gl.RGB, gl.UNSIGNED_BYTE, images[i]!);
    // Colour maps shrink cleanly with mipmaps; the stacked relief maps would bleed into each other.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, relief ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (!relief) gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(at(name), i);
  });

  let width = 0, height = 0, frame = 0, opening = 0, isOpen = false, visible = true, dead = false, last = 0, clock = 0, quality = 1.5;
  let pointer: { x: number; y: number } | null = null, touchedAt = -9;
  const torch = { x: -300, y: 330 };
  let slow = 0;

  const draw = (now: number) => {
    frame = 0;
    if (dead || !visible || document.hidden) { last = 0; return; }
    const step = last ? Math.min((now - last) / 1000, 0.05) : 0;
    // Drop the resolution on devices that cannot keep up.
    if (last && now - last > 40) { if (++slow > 20 && quality > 0.7) { quality *= 0.75; slow = 0; resize(); } } else slow = Math.max(0, slow - 1);
    last = now; clock += step;
    if (isOpen) opening = still ? 1 : Math.min(1, opening + step / 2.4);
    const eased = opening * opening * (3 - 2 * opening);
    const box = layoutFor(width, height, 1 + 0.10 * eased);
    // Left alone, the torch wanders along the wall by itself.
    const idle = !pointer || clock - touchedAt > 6;
    const goal = idle ? { x: Math.sin(clock * 0.33 + 4.2) * 400, y: 440 + Math.sin(clock * 0.51) * 130 } : { x: (pointer!.x - box.x) / box.scale, y: (pointer!.y - box.originY) / box.scale };
    const pull = still ? 1 : 1 - Math.exp(-step * (idle ? 1.6 : 9));
    torch.x += (goal.x - torch.x) * pull; torch.y += (goal.y - torch.y) * pull;
    const ratio = canvas.width / width;
    gl.uniform2f(u.size!, canvas.width, canvas.height);
    gl.uniform2f(u.origin!, box.x * ratio, box.originY * ratio);
    gl.uniform1f(u.scale!, box.scale * ratio);
    gl.uniform1f(u.time!, still ? 1 : clock);
    gl.uniform1f(u.open!, eased);
    gl.uniform1f(u.flame!, still ? 1 : 0.93 + 0.05 * Math.sin(clock * 11) + 0.04 * Math.sin(clock * 17.3 + 1));
    gl.uniform2f(u.torch!, torch.x, torch.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!still) schedule();
  };
  const schedule = () => { if (!frame && !dead) frame = requestAnimationFrame(draw); };
  const resize = () => {
    width = canvas.clientWidth; height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, quality);
    canvas.width = Math.max(1, Math.round(width * ratio)); canvas.height = Math.max(1, Math.round(height * ratio));
    gl.viewport(0, 0, canvas.width, canvas.height);
    schedule();
  };
  const sizes = new ResizeObserver(resize); sizes.observe(canvas);
  const seen = new IntersectionObserver(([e]) => { visible = e!.isIntersecting; schedule(); }); seen.observe(canvas);
  const wake = () => schedule();
  document.addEventListener("visibilitychange", wake);
  const lost = (e: Event) => { e.preventDefault(); dead = true; onFail(); };
  canvas.addEventListener("webglcontextlost", lost);
  resize();
  return {
    point: (x, y) => { pointer = { x, y }; touchedAt = clock; schedule(); },
    open: () => { isOpen = true; schedule(); },
    destroy: () => {
      dead = true; cancelAnimationFrame(frame); sizes.disconnect(); seen.disconnect();
      document.removeEventListener("visibilitychange", wake); canvas.removeEventListener("webglcontextlost", lost);
    },
  };
}
