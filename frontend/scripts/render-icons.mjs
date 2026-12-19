// Renders the colour-glass project icons 07–12 as animated WebPs and still PNGs.
//
//   node scripts/render-icons.mjs                 render all six into public/icons
//   node scripts/render-icons.mjs 09 11           render only the icons whose name contains 09 or 11
//   node scripts/render-icons.mjs --preview DIR   write frames 0, 15, 30 and 45 of each icon to DIR as PNGs, nothing else
//
// No extra dependencies: headless Chrome (through the installed `playwright` package) runs a
// WebGL2 signed-distance ray marcher, and `img2webp` (brew install webp) assembles the frames.
// Frames are rendered at 768 px with 2×2 samples per pixel and averaged down to 384 px.
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdir, rm, writeFile, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const FRAMES = 60
const FRAME_MS = 60
const SIZE = 384
const icons = ['07-helix-twist', '08-binding-pocket', '09-sample-droplet', '10-crystal-gem', '11-gyro-rings', '12-molecule-trio']

const fragment = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uT;      // 0..1 over one loop
uniform int uIcon;
out vec4 outColor;
const float PI = 3.14159265359;

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float smin(float a, float b, float k) { float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.); return length(pa - ba * h) - r; }
float sdTorus(vec3 p, float R, float r) { return length(vec2(length(p.xy) - R, p.z)) - r; }
float sdOcta(vec3 p, float s) { p = abs(p); return (p.x + p.y + p.z - s) * .57735027; }
float sdRoundCone(vec3 p, float r1, float r2, float h) {
  float b = (r1 - r2) / h, a = sqrt(1. - b * b);
  vec2 q = vec2(length(p.xz), p.y);
  float k = dot(q, vec2(-b, a));
  if (k < 0.) return length(q) - r1;
  if (k > a * h) return length(q - vec2(0., h)) - r2;
  return dot(q, vec2(a, b)) - r1;
}

// Every angle below is a whole multiple of the loop (or of a symmetry of the shape), so frame 60 equals frame 0.
float map(vec3 p) {
  float a = uT * 2. * PI;
  if (uIcon == 0) { // helix twist: two strands of beads, half a turn per loop (the pair is two-fold symmetric)
    p.xy *= rot(.32);
    p.xz *= rot(a * .5);
    float d = 1e5;
    for (int i = 0; i < 8; i++) {
      float f = float(i) / 7.;
      float y = mix(-.84, .84, f);
      float ang = y * 2.5;
      float r = .185 - .035 * abs(f - .5) * 2.;
      vec3 c = vec3(.37 * cos(ang), y, .37 * sin(ang));
      d = smin(d, length(p - c) - r, .14);
      d = smin(d, length(p - vec3(-c.x, c.y, -c.z)) - r, .14);
    }
    return d;
  }
  if (uIcon == 1) { // binding pocket: a shell with a bite, and a key sphere bobbing in and out
    p.xz *= rot(.28 * sin(a));
    p.yz *= rot(.10 * cos(a));
    vec3 c = vec3(-.13, -.11, 0.);
    vec3 dir = normalize(vec3(.62, .56, .5));
    float body = smax(length(p - c) - .68, -(length(p - (c + dir * .68)) - .41), .08);
    float key = length(p - (c + dir * (.72 + .30 * (.5 - .5 * cos(a))))) - .215;
    return min(body, key);
  }
  if (uIcon == 2) { // sample droplet: a teardrop with an inner bubble, wobbling
    float s = sin(a);
    p.xy *= rot(.09 * s);
    p.y += .03;
    p.y /= 1. + .05 * cos(a);
    p.xz /= 1. - .03 * cos(a);
    float body = sdRoundCone(p - vec3(0., -.36, 0.), .57, .04, 1.2);
    vec3 bc = vec3(.17 * cos(a), -.40 + .08 * sin(a), .17 * sin(a));
    return max(body, -(length(p - bc) - .15)) * .9;
  }
  if (uIcon == 3) { // crystal gem: a rounded octahedron, a quarter turn per loop (four-fold symmetric), and a satellite
    vec3 q = p;
    q.yz *= rot(.38 + .10 * sin(a));
    q.xy *= rot(.16);
    q.xz *= rot(a * .25 + .45);
    q.y /= 1.28;
    float gem = (sdOcta(q, .54) - .075) * .8;
    vec3 sc = vec3(.84 * cos(a), .16 + .26 * sin(a), .84 * sin(a));
    vec3 s = p - sc;
    s.xz *= rot(a + .3);
    s.yz *= rot(.6);
    return min(gem, sdOcta(s, .12) - .04);
  }
  if (uIcon == 4) { // gyro rings: two nested tori turning on different axes around a core
    p.yz *= rot(.22);
    p.xy *= rot(-.25);
    vec3 q1 = p; q1.yz *= rot(a * .5 + 1.05);
    vec3 q2 = p; q2.xz *= rot(-a * .5 + .55);
    float d = sdTorus(q1, .80, .105);
    d = min(d, sdTorus(q2, .53, .105));
    return min(d, length(p) - .20);
  }
  // molecule trio: three spheres on smooth bonds, half a turn per loop (mirror-symmetric pair)
  p.yz *= rot(.16 * sin(a) + .12);
  p.xz *= rot(a * .5 + .35);
  vec3 A = vec3(0., .24, 0.), B = vec3(-.58, -.36, 0.), C = vec3(.58, -.36, 0.);
  float d = length(p - A) - .40;
  d = smin(d, length(p - B) - .29, .09);
  d = smin(d, length(p - C) - .29, .09);
  d = smin(d, sdCapsule(p, A, B, .125), .10);
  d = smin(d, sdCapsule(p, A, C, .125), .10);
  return d;
}

vec3 normalAt(vec3 p) {
  vec2 e = vec2(.0015, 0.);
  return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx)));
}

// sgn = 1 marches through air to the next surface; sgn = -1 marches through glass to where it ends.
float march(vec3 ro, vec3 rd, float t, float tMax, float sgn) {
  for (int i = 0; i < 110; i++) {
    float d = sgn * map(ro + rd * t);
    if (d < .0007) return t;
    t += d * .9;
    if (t > tMax) break;
  }
  return -1.;
}

// Teal on the left through green and yellow to coral on the right, as in icons 01–06.
vec3 gradient(vec3 p) {
  float g = clamp(.5 + p.x * .56 + p.y * .10, 0., 1.);
  vec3 teal = vec3(.05, .68, .74), green = vec3(.36, .80, .52), yellow = vec3(.99, .80, .26), coral = vec3(.99, .38, .44);
  vec3 c = mix(teal, green, smoothstep(0., .36, g));
  c = mix(c, yellow, smoothstep(.30, .64, g));
  return mix(c, coral, smoothstep(.58, 1., g));
}

// A soft-edged rectangular light, like a window reflected in the glass.
float windowLight(vec3 r, vec3 dir, vec2 size, float soft) {
  vec3 right = normalize(cross(vec3(0., 1., 0.), dir));
  vec3 up = cross(dir, right);
  float facing = dot(r, dir);
  vec2 q = vec2(dot(r, right), dot(r, up)) / max(facing, .05);
  vec2 edge = smoothstep(size + soft, size - soft, abs(q));
  return edge.x * edge.y * smoothstep(.2, .5, facing);
}

struct Layer { vec3 body; vec3 gloss; float alpha; float tExit; };

Layer shadeLayer(vec3 ro, vec3 rd, float t) {
  vec3 p = ro + rd * t;
  vec3 n = normalAt(p);
  float tb = march(ro, rd, t + .03, 9., -1.);
  if (tb < 0.) tb = t + .03;
  vec3 pb = ro + rd * tb;
  vec3 nb = normalAt(pb);
  float ndv = max(dot(n, -rd), 0.);
  float fresnel = pow(1. - ndv, 3.);
  float thickness = clamp((tb - t) / .9, 0., 1.);

  // Colour is the glass tint seen through the front face, mixed with the tint where the ray leaves.
  vec3 body = mix(gradient(p), gradient(pb), .4);
  body = mix(vec3(1.), body, .80 + .20 * thickness);
  body *= .90 + .14 * max(dot(n, normalize(vec3(-.35, .8, .45))), 0.);
  // The far wall (or an inner bubble) shows as a soft darker line where it turns away from the eye.
  float backEdge = pow(1. - abs(dot(nb, rd)), 3.);
  body *= 1. - .34 * backEdge * smoothstep(.02, .18, tb - t);
  // Slightly darker, more saturated rim.
  float rim = smoothstep(.45, 1., 1. - ndv);
  body = mix(body, body * body * .74, rim * .85);

  vec3 r = reflect(rd, n);
  float key = windowLight(r, normalize(vec3(-.50, .62, .60)), vec2(.30, .17), .05);
  float fill = windowLight(r, normalize(vec3(.62, -.30, .72)), vec2(.10, .22), .06) * .45;
  float strip = windowLight(r, normalize(vec3(.15, .95, .28)), vec2(.55, .08), .05) * .35;
  vec3 rb = reflect(rd, -nb);
  float inner = windowLight(rb, normalize(vec3(-.50, .62, .60)), vec2(.34, .20), .08) * .30;
  float gloss = clamp(key + fill + strip, 0., 1.) * .95 + inner + fresnel * .22;

  Layer l;
  l.body = body;
  l.gloss = vec3(gloss);
  l.alpha = clamp(.86 + .14 * max(fresnel, gloss), 0., 1.);
  l.tExit = tb;
  return l;
}

vec4 trace(vec2 uv) {
  vec3 ro = vec3(0., 0., 5.5);
  vec3 rd = normalize(vec3(uv * 1.5, -5.5));
  float t = march(ro, rd, 3.6, 7.6, 1.);
  if (t < 0.) return vec4(0.);
  Layer front = shadeLayer(ro, rd, t);
  vec3 col = front.body;
  vec3 gloss = front.gloss;
  // One more piece of glass behind the first shows through it.
  float t2 = march(ro, rd, front.tExit + .04, 7.6, 1.);
  if (t2 > 0.) {
    Layer back = shadeLayer(ro, rd, t2);
    col = mix(col, back.body * .92, .34);
    gloss += back.gloss * .28;
  }
  col = col + gloss * (1. - col * .15);
  return vec4(clamp(col, 0., 1.), front.alpha);
}

void main() {
  vec4 sum = vec4(0.);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    vec2 px = gl_FragCoord.xy + (vec2(float(i), float(j)) - .5) * .5;
    vec4 c = trace((px / uRes) * 2. - 1.);
    sum += vec4(c.rgb * c.a, c.a);
  }
  sum *= .25;
  outColor = sum.a > 0. ? vec4(sum.rgb / sum.a, sum.a) : vec4(0.);
}`

const page_html = `<!doctype html><canvas id="gl" width="${SIZE * 2}" height="${SIZE * 2}"></canvas><canvas id="out" width="${SIZE}" height="${SIZE}"></canvas>`

/** Runs in the page: compiles the shader once and exposes window.renderFrame(icon, t) -> PNG data URL. */
function setup({ fragment, size }) {
  const big = size * 2
  const gl = document.getElementById('gl').getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true })
  if (!gl) throw new Error('WebGL2 is not available in this browser')
  const compile = (type, source) => {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
    return shader
  }
  const program = gl.createProgram()
  gl.attachShader(program, compile(gl.VERTEX_SHADER, '#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }'))
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const location = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(location)
  gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0)
  gl.viewport(0, 0, big, big)
  gl.disable(gl.BLEND)
  gl.uniform2f(gl.getUniformLocation(program, 'uRes'), big, big)
  const uT = gl.getUniformLocation(program, 'uT')
  const uIcon = gl.getUniformLocation(program, 'uIcon')
  const pixels = new Uint8Array(big * big * 4)
  const context = document.getElementById('out').getContext('2d')
  const image = context.createImageData(size, size)
  window.renderFrame = (icon, t) => {
    gl.uniform1f(uT, t)
    gl.uniform1i(uIcon, icon)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.readPixels(0, 0, big, big, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    // Average each 2×2 block with alpha weighting, flipping rows because WebGL's origin is bottom-left.
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const i = ((big - 1 - (y * 2 + dy)) * big + x * 2 + dx) * 4
        const alpha = pixels[i + 3]
        r += pixels[i] * alpha; g += pixels[i + 1] * alpha; b += pixels[i + 2] * alpha; a += alpha
      }
      const o = (y * size + x) * 4
      image.data[o] = a ? r / a : 0; image.data[o + 1] = a ? g / a : 0; image.data[o + 2] = a ? b / a : 0; image.data[o + 3] = a / 4
    }
    context.putImageData(image, 0, 0)
    return document.getElementById('out').toDataURL('image/png')
  }
  return gl.getParameter(gl.VERSION)
}

const args = process.argv.slice(2)
const previewAt = args.indexOf('--preview')
const previewDir = previewAt >= 0 ? args.splice(previewAt, 2)[1] : null
const selected = args.length ? icons.filter(name => args.some(arg => name.includes(arg))) : icons
const work = join(process.env.ICON_TMP || tmpdir(), 'biosensor-icon-frames')
const png = dataUrl => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage()
  await page.setContent(page_html)
  console.log('Renderer:', await page.evaluate(setup, { fragment, size: SIZE }))
  for (const name of selected) {
    const index = icons.indexOf(name)
    if (previewDir) {
      await mkdir(previewDir, { recursive: true })
      for (const frame of [0, 15, 30, 45]) await writeFile(join(previewDir, `${name}-${String(frame).padStart(2, '0')}.png`), png(await page.evaluate(([icon, t]) => window.renderFrame(icon, t), [index, frame / FRAMES])))
      console.log('Preview', name)
      continue
    }
    const dir = join(work, name)
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    const files = []
    for (let frame = 0; frame < FRAMES; frame++) {
      const file = join(dir, `${String(frame).padStart(3, '0')}.png`)
      await writeFile(file, png(await page.evaluate(([icon, t]) => window.renderFrame(icon, t), [index, frame / FRAMES])))
      files.push(file)
    }
    const webp = join(root, 'public/icons/animated', `${name}.webp`)
    execFileSync('img2webp', ['-loop', '0', '-d', String(FRAME_MS), '-lossy', '-q', '80', '-m', '4', ...files, '-o', webp], { stdio: 'ignore' })
    await copyFile(files[0], join(root, 'public/icons/still', `${name}.png`))
    console.log('Rendered', name)
  }
} finally {
  await browser.close()
}
