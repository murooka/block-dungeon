import { NOISE } from './common.ts'

/** ひび割れを焼き込む層の番号。ブロックの種類の番号の続きに置く。 */
export const CRACK_KIND = 18

const HEAD = /* glsl */ `
in vec2 vUv;
layout(location = 0) out vec4 oColor; // rgb: 色, a: 形
layout(location = 1) out vec4 oShape; // xy: 法線, z: 発光, w: 光沢
uniform int uKind;
uniform float uSeed;
${NOISE}
struct Tile { float d; float h; vec3 col; float em; float gloss; };
float bev(float d, float w) { float t = 1. - clamp(-d / w, 0., 1.); return 1. - t * t; }
float band(float d, float w) { return smoothstep(w, w * .3, abs(d)); }
vec3 pal(float t) { return .62 + .38 * cos(6.283 * (t + vec3(.0, .33, .67))); }
`

const TAIL = /* glsl */ `
void main() {
  vec2 p = toLocal(vUv);
  Tile t = tile(p);
  float e = uEps;
  float hx = tile(p + vec2(e, 0.)).h - t.h;
  float hy = tile(p + vec2(0., e)).h - t.h;
  vec2 n = clamp(-vec2(hx, hy) / e * .16, -1., 1.);
  float a = smoothstep(uEps * 1.2, -uEps * .4, t.d);
  oColor = vec4(t.col, a);
  oShape = vec4(n * .5 + .5, t.em, t.gloss);
}
`

/** ブロック 1 マスぶんの見た目 */
export const TILE_FRAG = /* glsl */ `
${HEAD}
const float uEps = 1. / 64.;
vec2 toLocal(vec2 uv) { return uv - .5; }

Tile soil(vec2 p) {
  vec2 q = p + uSeed * 3.7;
  float n = fbm(q * 5.), g = fbm(q * 13.);
  Tile t;
  t.d = sdBox(p, vec2(.478), .13) + (n - .47) * .12;
  vec3 v = voronoi(q * 4.5);
  float pebble = smoothstep(.34, .2, v.x) * step(.6, v.z);
  t.h = bev(t.d, .2) * .8 + g * .2 + pebble * .16;
  t.col = mix(vec3(.33, .21, .13), vec3(.6, .42, .26), g * .8 + n * .35);
  t.col = mix(t.col, vec3(.66, .6, .52), pebble * .7);
  t.em = 0.;
  t.gloss = .06;
  return t;
}

Tile rockTile(vec2 p) {
  vec2 q = p + uSeed * 5.1;
  Tile t;
  t.d = sdBox(p, vec2(.482), .07) + (fbm(q * 4.) - .47) * .07;
  vec3 v = voronoi(q * 2.7);
  float g = fbm(q * 14.);
  t.h = bev(t.d, .13) * .65 + v.z * .32 + smoothstep(0., .1, v.y) * .12 + g * .08;
  t.col = mix(vec3(.34, .36, .42), vec3(.68, .67, .66), v.z * .55 + g * .5);
  t.em = 0.;
  t.gloss = .22;
  return t;
}

Tile steelTile(vec2 p) {
  vec2 q = p + uSeed * 2.3;
  Tile t;
  t.d = sdBox(p, vec2(.487), .04);
  float inner = sdBox(p, vec2(.345), .05);
  float brushed = noise(vec2(q.x * 4., q.y * 70.));
  vec2 c = abs(p) - .415;
  float rivet = smoothstep(.05, .03, length(c));
  float groove = band(abs(p.x) - abs(p.y), .03) * step(inner, 0.);
  t.h = bev(t.d, .06) * .6 - smoothstep(.015, -.03, inner) * .22 - groove * .12 + rivet * .25;
  t.col = mix(vec3(.34, .42, .5), vec3(.66, .75, .82), brushed * .55 + .2) * (1. - groove * .4);
  t.col = mix(t.col, vec3(.75, .8, .85), rivet);
  t.em = 0.;
  t.gloss = 1.;
  return t;
}

Tile vineTile(vec2 p) {
  Tile t;
  float base = sdBox(p, vec2(.44), .2) + (fbm(p * 6. + uSeed) - .5) * .2;
  t.d = base;
  t.h = bev(base, .3) * .12;
  t.col = vec3(.09, .19, .1);
  // 外側から内側へ、葉を重ねていく
  for (int i = 0; i < 14; i++) {
    float k = float(i);
    float a = k * 2.399 + uSeed * 2.3;
    float r = .36 * sqrt(1. - k / 14.);
    vec2 c = vec2(cos(a), sin(a)) * r;
    vec2 l = rot(-a + 1.57 + (hash11(k + uSeed) - .5) * 1.1) * (p - c);
    l /= mix(.95, 1.3, hash11(k * 1.7 + uSeed));
    float leaf = max(length(l - vec2(.11, 0.)), length(l + vec2(.11, 0.))) - .19;
    if (leaf < 0.) {
      float rib = band(l.x, .012);
      t.h = .2 + k * .045 + bev(leaf, .08) * .22 - rib * .06;
      float tone = hash11(k * 3.3 + uSeed);
      t.col = mix(vec3(.15, .4, .17), vec3(.5, .74, .3), tone) * (.62 + bev(leaf, .1) * .45);
      t.col += rib * vec3(.1, .14, .05);
    }
    t.d = min(t.d, leaf);
  }
  t.em = 0.;
  t.gloss = .22;
  return t;
}

Tile thornTile(vec2 p) {
  Tile t;
  float r = length(p), a = atan(p.y, p.x) + uSeed * 1.9;
  float k = 6. + floor(hash11(uSeed) * 3.);
  float s = abs(fract(a / 6.283 * k) - .5) * 2.;
  float s2 = abs(fract(a / 6.283 * (k - 1.) + .4) - .5) * 2.;
  float outer = mix(.2, .54, pow(1. - s, 1.7));
  float inner = mix(.12, .36, pow(1. - s2, 1.8));
  t.d = (r - outer) * .55;
  float top = step(r, inner);
  float n = fbm(p * 10. + uSeed);
  t.h = clamp(1. - r / outer, 0., 1.) * .7 + top * clamp(1. - r / inner, 0., 1.) * .6 + n * .1;
  vec3 body = mix(vec3(.2, .04, .1), vec3(.56, .13, .22), n + top * .2);
  float tip = max(smoothstep(.3, .46, r), top * smoothstep(.2, .34, r));
  t.col = mix(body, vec3(1., .82, .72), tip * .85);
  t.em = 0.;
  t.gloss = .5;
  return t;
}

Tile sporeTile(vec2 p) {
  Tile t;
  vec2 q = p + uSeed * 1.3;
  t.d = length(p) - .43 + (fbm(q * 5.) - .5) * .2;
  t.h = fbm(q * 9.) * .2;
  t.col = mix(vec3(.13, .1, .17), vec3(.27, .22, .29), fbm(q * 7.));
  t.em = 0.;
  t.gloss = .3;
  // 大きな傘を中央に、小さな傘を周りに置く
  for (int i = 0; i < 5; i++) {
    float k = float(i), a = k * 1.257 + uSeed * 1.9;
    float rad = i == 4 ? .29 : mix(.15, .21, hash11(k + uSeed));
    vec2 c = i == 4 ? vec2(.02, -.02) : vec2(cos(a), sin(a)) * .29;
    vec2 l = p - c;
    float d = length(l) - rad;
    if (d < 0.) {
      float dome = sqrt(max(0., 1. - dot(l, l) / (rad * rad)));
      t.h = .2 + k * .12 + dome * .55;
      vec3 v = voronoi(l * 8.5 + k * 5. + uSeed);
      float spot = smoothstep(.3, .2, v.x) * step(.3, v.z);
      t.col = mix(vec3(.36, .13, .46), vec3(.74, .32, .78), dome);
      t.col = mix(t.col, vec3(.82, 1., .5), spot);
      t.em = spot * .5;
    }
    t.d = min(t.d, d);
  }
  return t;
}

Tile barrel(vec2 p, bool hell) {
  Tile t;
  vec2 q = p + uSeed;
  float r = length(p);
  t.d = r - .465;
  float plank = band(fract(p.x * 5.5 + .5) - .5, .07);
  float grain = noise(vec2(q.x * 30., q.y * 4.));
  float ring = smoothstep(.035, .02, abs(r - .42));
  float hoop = smoothstep(.02, .01, abs(abs(p.y) - .22)) * step(r, .4);
  t.h = bev(t.d, .05) * .5 - plank * .12 + ring * .16 + hoop * .08 - smoothstep(.4, .3, r) * .1;
  vec3 wood = mix(vec3(.4, .23, .11), vec3(.66, .42, .22), grain);
  if (hell) wood = mix(vec3(.1, .07, .08), vec3(.25, .14, .13), grain);
  t.col = wood * (1. - plank * .5);
  t.col = mix(t.col, vec3(.3, .3, .34), max(ring, hoop) * .9);
  t.em = 0.;
  t.gloss = .2 + ring * .6;
  float mark = abs(p.x) + abs(p.y) - .2;
  if (hell) {
    vec3 v = voronoi(q * 3.4);
    float crack = smoothstep(.07, .0, v.y) * step(r, .4);
    t.col = mix(t.col, vec3(1., .36, .08), crack);
    t.em = crack * .95;
    if (mark < 0.) { t.col = vec3(1., .55, .15); t.em = .75 * smoothstep(0., -.08, mark); }
  } else if (mark < 0.) {
    t.col = mix(vec3(.86, .16, .1), vec3(1., .9, .7), smoothstep(-.03, -.02, -abs(mark + .05)));
    t.h += .05;
  }
  return t;
}

Tile crystalTile(vec2 p) {
  Tile t;
  float a = atan(p.y, p.x) + uSeed * 1.1, n = 6.;
  float k = floor(.5 + a / (6.283 / n));
  float poly = cos(k * 6.283 / n - a) * length(p);
  t.d = poly - .42;
  float table = smoothstep(.215, .205, poly);
  t.h = clamp((.42 - poly) * 2.6, 0., .56) + table * .02;
  float f = hash11(k + uSeed * 7.);
  t.col = mix(pal(k / n + uSeed * .13), vec3(1.), .35 + table * .3);
  t.em = .34 + f * .36 + table * .2;
  t.gloss = 1.;
  return t;
}

Tile chestTile(vec2 p) {
  Tile t;
  vec2 q = p - vec2(0., .01);
  t.d = sdBox(q, vec2(.455, .39), .07);
  float plank = band(fract(q.y * 6. + .1) - .5, .06);
  float lid = band(q.y + .06, .02);
  float strap = smoothstep(.055, .045, abs(abs(q.x) - .27));
  float rim = smoothstep(-.06, -.05, t.d);
  float lockD = sdBox(q - vec2(0., -.03), vec2(.075, .095), .03);
  float lock = smoothstep(.01, -.01, lockD);
  float gold = max(max(strap, rim), lock);
  float grain = noise(vec2(p.x * 5., p.y * 40.) + uSeed);
  t.h = bev(t.d, .06) * .5 - plank * .06 - lid * .12 + gold * .14 + lock * .12;
  t.col = mix(vec3(.38, .19, .09), vec3(.6, .33, .15), grain) * (1. - plank * .35 - lid * .5);
  t.col = mix(t.col, vec3(1., .78, .3), gold);
  float key = smoothstep(.022, .014, length(q - vec2(0., -.04)));
  t.col = mix(t.col, vec3(.15, .08, .03), key);
  t.em = gold * .14 + lock * (1. - key) * .4;
  t.gloss = .2 + gold * .8;
  return t;
}

Tile mossTile(vec2 p) {
  Tile t = soil(p);
  vec2 q = p + uSeed * 2.1;
  vec3 v = voronoi(q * 5.5);
  float tuft = smoothstep(.62, .1, v.x) * smoothstep(.02, -.08, t.d);
  t.h = t.h * .5 + tuft * .5;
  t.col = mix(t.col * .6, mix(vec3(.16, .5, .36), vec3(.55, 1., .72), v.z), smoothstep(.1, .5, tuft));
  t.em = pow(tuft, 2.) * (.35 + v.z * .5);
  t.gloss = .15;
  return t;
}

Tile sealTile(vec2 p) {
  Tile t;
  vec2 q = p + uSeed;
  t.d = sdBox(p, vec2(.47), .14);
  float g = fbm(q * 9.);
  t.h = bev(t.d, .1) * .7 + g * .12;
  t.col = mix(vec3(.2, .19, .27), vec3(.38, .36, .47), g);
  float r = length(p), rune = band(r - .3, .035);
  for (int i = 0; i < 3; i++) {
    vec2 l = rot(float(i) * 2.0944 + .5236) * p;
    rune = max(rune, band(l.y - .15, .028) * step(abs(l.x), .26));
  }
  rune = max(rune, smoothstep(.07, .05, r));
  t.h -= rune * .14;
  t.col = mix(t.col, vec3(.56, .68, 1.), rune);
  t.em = rune;
  t.gloss = .3;
  return t;
}

Tile iceTile(vec2 p) {
  Tile t;
  vec2 q = p + uSeed * 4.3;
  t.d = sdBox(p, vec2(.485), .08);
  vec3 v = voronoi(q * 2.2);
  float crack = smoothstep(.05, .0, v.y);
  float g = fbm(q * 4.);
  t.h = bev(t.d, .16) * .6 + v.z * .14 - crack * .06;
  t.col = mix(vec3(.36, .6, .82), vec3(.84, .95, 1.), g * .8 + bev(t.d, .3) * -.2 + .2);
  t.col = mix(t.col, vec3(1.), crack * .6);
  t.em = .05 + crack * .06;
  t.gloss = 1.;
  return t;
}

Tile crackTile(vec2 p) {
  Tile t;
  vec2 q = p + uSeed * 9.1 + (fbm(p * 6. + uSeed) - .5) * .25;
  vec3 v = voronoi(q * 3.);
  vec3 w = voronoi(q * 6.5 + 3.);
  float big = smoothstep(.09, .01, v.y), small = smoothstep(.1, .02, w.y);
  t.d = -1.;
  t.h = 0.;
  t.col = vec3(0.);
  // 値が大きいところほど、耐久が減り始めてすぐにひびが入る
  t.em = max(big * (.55 + .45 * smoothstep(.55, .1, length(p))), small * .5);
  t.gloss = 0.;
  return t;
}

Tile tile(vec2 p) {
  if (uKind == 2) return soil(p);
  if (uKind == 3) return rockTile(p);
  if (uKind == 4) return steelTile(p);
  if (uKind == 5) return vineTile(p);
  if (uKind == 6) return thornTile(p);
  if (uKind == 7) return sporeTile(p);
  if (uKind == 8) return barrel(p, false);
  if (uKind == 9) return barrel(p, true);
  if (uKind == 10) return crystalTile(p);
  if (uKind == 11) return chestTile(p);
  if (uKind == 12) return mossTile(p);
  if (uKind == 14) return sealTile(p);
  if (uKind == 17) return iceTile(p);
  if (uKind == ${CRACK_KIND}) return crackTile(p);
  Tile t;
  t.d = 1.;
  t.h = 0.;
  t.col = vec3(0.);
  t.em = 0.;
  t.gloss = 0.;
  return t;
}
${TAIL}
`

/** 番人の面。左右対称の石の仮面として描く。 */
export const BOSS_FRAG = /* glsl */ `
${HEAD}
const float uEps = 1. / 200.;
vec2 toLocal(vec2 uv) { return (uv - .5) * vec2(1.2, 1.); }
float tri(vec2 p, vec2 s) { // 下向きの三角形
  p.x = abs(p.x);
  return max(p.y - s.y * (1. - p.x / s.x), -p.y) * .7;
}
void carve(inout Tile t, float d, vec3 col, float em, float depth) {
  float m = smoothstep(.008, -.008, d);
  t.h -= m * depth;
  t.col = mix(t.col, col, m);
  t.em = mix(t.em, em, m);
}
void lift(inout Tile t, float d, vec3 tint, float height, float w) {
  float m = smoothstep(0., -.006, d);
  t.h += bev(d, w) * height * m;
  t.col = mix(t.col, t.col * tint, m);
}

Tile tile(vec2 p) {
  Tile t;
  vec2 s = vec2(abs(p.x), p.y);
  float n = fbm(p * 7. + float(uKind) * 3.), g = fbm(p * 24.);
  vec3 dark = vec3(.03, .02, .03);
  t.em = 0.;
  t.gloss = .25;
  if (uKind == 0) { // 岩面
    t.d = sdBox(p, vec2(.56, .46), .1) + (n - .5) * .07;
    vec3 v = voronoi(p * 4.);
    t.h = bev(t.d, .1) * .6 + v.z * .1 + g * .05;
    t.col = mix(vec3(.38, .36, .36), vec3(.66, .62, .57), v.z * .5 + g * .5);
    lift(t, sdBox(s - vec2(.22, -.2), vec2(.24, .07), .03), vec3(1.1), .3, .06);
    lift(t, sdBox(p - vec2(0., .0), vec2(.065, .17), .04), vec3(1.1), .32, .06);
    carve(t, sdBox(s - vec2(.24, -.06), vec2(.1, .05), .02), vec3(1., .74, .3), 1., .3);
    carve(t, sdBox(p - vec2(0., .29), vec2(.27, .035), .02), dark, 0., .35);
  } else if (uKind == 1 || uKind == 9) { // 鋼面。9 は口を開けた姿
    t.d = sdBox(p, vec2(.57, .47), .05);
    float br = noise(vec2(p.x * 6., p.y * 120.));
    t.h = bev(t.d, .035) * .5;
    t.col = mix(vec3(.3, .37, .44), vec3(.62, .7, .77), br * .6 + n * .3);
    t.gloss = 1.;
    lift(t, sdBox(s - vec2(.29, -.12), vec2(.23, .2), .03), vec3(1.05), .16, .02);
    lift(t, length(s - vec2(.52, -.42)) - .025, vec3(1.3), .2, .02);
    lift(t, length(s - vec2(.52, .42)) - .025, vec3(1.3), .2, .02);
    carve(t, sdBox(s - vec2(.29, -.12), vec2(.15, .028), .01), vec3(.4, .9, 1.), 1., .25);
    float mouth = sdBox(p - vec2(0., .24), vec2(.34, .14), .02);
    if (uKind == 1) {
      float bars = band(fract(p.y * 16.) - .5, .12);
      carve(t, mouth, t.col * (.55 + .5 * (1. - bars)), 0., .1 + bars * .1);
    } else {
      float heat = smoothstep(.02, -.12, mouth);
      carve(t, mouth, mix(vec3(1., .35, .1), vec3(1., .85, .5), heat), .6 + heat * .4, .4);
    }
  } else if (uKind == 2) { // 樹面
    float wave = sin(atan(p.y, p.x) * 9. + n * 4.) * .02;
    t.d = sdBox(p, vec2(.54, .45), .2) + wave;
    float rings = sin(length(p * vec2(.8, 1.) + n * .07) * 70.);
    t.h = bev(t.d, .12) * .6 + rings * .035 + g * .05;
    t.col = mix(vec3(.3, .19, .1), vec3(.6, .42, .24), rings * .25 + .5 + g * .2);
    lift(t, length((s - vec2(.25, -.07)) * vec2(1., 1.2)) - .15, vec3(.85), .2, .06);
    carve(t, length(s - vec2(.25, -.06)) - .075, vec3(.55, 1., .4), 1., .3);
    carve(t, length((p - vec2(0., .25)) * vec2(.55, 1.)) - .085, dark, 0., .4);
    for (int i = 0; i < 6; i++) {
      vec2 l = rot(-.9 + float(i) * .12) * (s - vec2(.06 + float(i) * .1, -.44 + float(i) * .012));
      float leaf = max(length(l - vec2(0., .07)), length(l + vec2(0., .07))) - .12;
      if (leaf < 0.) { t.col = mix(vec3(.16, .44, .16), vec3(.5, .78, .3), bev(leaf, .05)); t.h = .9 + bev(leaf, .05) * .2; }
      t.d = min(t.d, leaf);
    }
  } else if (uKind == 3) { // 茨面
    float a = atan(p.y, p.x * .85);
    float sp = pow(1. - abs(fract(a / 6.283 * 18.) - .5) * 2., 1.6);
    float r = length(p * vec2(.85, 1.));
    t.d = (r - mix(.36, .5, sp)) * .7;
    t.h = bev(r - .4, .16) * .6 + sp * step(.36, r) * .2 + g * .08;
    t.col = mix(vec3(.24, .06, .12), vec3(.62, .17, .25), n + g * .3);
    t.col = mix(t.col, vec3(1., .85, .75), smoothstep(.4, .5, r));
    vec2 e = rot(-.5) * (s - vec2(.17, -.07));
    carve(t, sdBox(e, vec2(.1, .032), .02), vec3(1., .28, .25), 1., .3);
    float zig = abs(fract(p.x * 9.) - .5) * .07;
    carve(t, max(abs(p.y - .18 + zig) - .025, abs(p.x) - .2), dark, 0., .3);
  } else if (uKind == 4) { // 沼面
    float body = length((p - vec2(0., .07)) * vec2(.8, 1.12)) - .43;
    float bulge = length(s - vec2(.3, -.26)) - .17;
    t.d = min(body, bulge) + (n - .5) * .03;
    vec3 w = voronoi(p * 9.);
    float wart = smoothstep(.3, .1, w.x) * step(.55, w.z);
    t.h = max(bev(body, .2) * .6, bev(bulge, .15) * .75) + wart * .14;
    t.col = mix(vec3(.2, .26, .13), vec3(.5, .56, .26), n * .8 + wart * .4);
    t.gloss = .7;
    carve(t, length(s - vec2(.3, -.27)) - .1, vec3(1., .92, .35), 1., .05);
    carve(t, length((s - vec2(.3, -.27)) * vec2(3.2, 1.)) - .075, dark, 0., .02);
    float smile = p.y - .2 + p.x * p.x * .55;
    carve(t, max(abs(smile) - .035, abs(p.x) - .38), dark, 0., .35);
  } else if (uKind == 5) { // 氷面
    vec3 v = voronoi(p * 3.4 + 2.);
    t.d = sdBox(p, vec2(.54, .44), .06) + (v.z - .5) * .08;
    t.h = bev(t.d, .1) * .5 + v.z * .34 + smoothstep(0., .06, v.y) * .08;
    t.col = mix(vec3(.34, .56, .78), vec3(.88, .97, 1.), v.z * .7 + n * .3);
    t.gloss = 1.;
    t.em = .06;
    vec2 e = s - vec2(.22, -.08);
    carve(t, (abs(e.x) * 1.9 + abs(e.y) - .13) * .5, vec3(.75, .95, 1.), 1., .3);
    float teeth = tri(vec2(fract(p.x * 7. + .5) - .5, (p.y - .2) * 7.) / 7., vec2(.06, .16));
    carve(t, max(sdBox(p - vec2(0., .27), vec2(.3, .08), .01), -teeth), vec3(.02, .06, .12), 0., .35);
  } else if (uKind == 6) { // 炎面
    float lick = (noise(vec2(p.x * 9., 3.)) * .22 + noise(vec2(p.x * 21., 8.)) * .08) * smoothstep(.1, -.4, p.y);
    t.d = sdBox(p + vec2(0., -.06), vec2(.53, .4), .16) - lick * .9 + .04;
    vec3 v = voronoi(p * 6.);
    float crack = smoothstep(.07, .0, v.y);
    t.h = bev(t.d, .12) * .6 + v.z * .12 - crack * .08;
    t.col = mix(vec3(.16, .08, .08), vec3(.4, .2, .16), v.z);
    t.col = mix(t.col, vec3(1., .4, .08), crack);
    t.em = crack * .7;
    float top = smoothstep(-.28, -.5, p.y);
    t.col = mix(t.col, vec3(1., .6, .18), top);
    t.em = max(t.em, top * .9);
    vec2 e = rot(-.35) * (s - vec2(.24, -.02));
    carve(t, max(sdBox(e, vec2(.12, .07), .01), -(e.y + .06 - abs(e.x) * .2)), vec3(1., .86, .4), 1., .25);
    float zig = abs(fract(p.x * 6.) - .5) * .1;
    carve(t, max(abs(p.y - .27 + zig) - .05, abs(p.x) - .3), vec3(1., .5, .12), .9, .3);
  } else if (uKind == 7) { // 影面
    float r = length(p * vec2(.86, 1.));
    t.d = r - .42 + (n - .5) * .13;
    t.h = bev(t.d, .3) * .4 + n * .1;
    t.col = mix(vec3(.05, .04, .09), vec3(.17, .13, .27), n);
    t.gloss = .1;
    carve(t, length((s - vec2(.19, -.05)) * vec2(1., .8)) - .1, vec3(.86, .78, 1.), .95, .2);
    carve(t, length(s - vec2(.17, -.03)) - .035, dark, 0., .1);
  } else { // 光喰い
    float a = atan(p.y, p.x * .9), r = length(p * vec2(.88, 1.));
    float sp = pow(1. - abs(fract(a / 6.283 * 14.) - .5) * 2., 1.3);
    t.d = (r - mix(.42, .5, sp)) * .75;
    float swirl = sin(a * 5. + r * 30. + n * 3.);
    t.h = bev(r - .46, .2) * .5 + swirl * .05;
    t.col = mix(vec3(.05, .03, .07), vec3(.2, .1, .22), swirl * .3 + .5);
    float tooth = pow(1. - abs(fract(a / 6.283 * 16. + .5) - .5) * 2., 1.) * .11;
    float ring = abs(r - .29);
    carve(t, r - .31, dark, 0., .3);
    if (r < .31 && r > .31 - tooth) { t.col = vec3(.95, .9, .82); t.h += .3; }
    carve(t, r - .165, vec3(1., .5, .75), .9, -.2);
    carve(t, r - .1, vec3(1., .93, .85), 1., 0.);
    carve(t, length(p * vec2(3.4, 1.)) - .09, dark, 0., 0.);
  }
  return t;
}
${TAIL}
`

/** 地面と岩盤。マスの継ぎ目が出ないよう、盤面全体を 1 枚に焼き込む。 */
export const GROUND_FRAG = /* glsl */ `
in vec2 vUv;
layout(location = 0) out vec4 oGround; // rgb: 色, a: 光沢
layout(location = 1) out vec4 oWall;
layout(location = 2) out vec4 oNormal; // xy: 地面の法線, zw: 岩盤の法線
uniform vec2 uSize;
uniform float uSeed;
${NOISE}
float groundH(vec2 p) {
  vec3 v = voronoi(p * .75 + uSeed);
  return smoothstep(0., .12, v.y) * .4 + v.z * .15 + fbm(p * 3.) * .35;
}
float wallH(vec2 p) {
  vec3 v = voronoi(p * .85 + uSeed + 40.);
  return smoothstep(0., .22, v.y) * .5 + v.z * .5 + fbm(p * 2.4) * .5;
}
void main() {
  vec2 p = vUv * uSize;
  float e = .05;
  vec3 v = voronoi(p * .75 + uSeed);
  float g = fbm(p * 5. + 3.), slab = smoothstep(0., .1, v.y);
  vec3 ground = mix(vec3(.2, .19, .19), vec3(.33, .31, .3), g * .7 + v.z * .4) * mix(.5, 1., slab);
  vec3 w = voronoi(p * .85 + uSeed + 40.);
  float wg = fbm(p * 4. + 9.);
  vec3 wall = mix(vec3(.13, .12, .14), vec3(.3, .28, .3), w.z * .6 + wg * .5) * mix(.55, 1., smoothstep(0., .16, w.y));
  float h = groundH(p), k = wallH(p);
  vec2 n = -vec2(groundH(p + vec2(e, 0.)) - h, groundH(p + vec2(0., e)) - h) / e * .35;
  vec2 m = -vec2(wallH(p + vec2(e, 0.)) - k, wallH(p + vec2(0., e)) - k) / e * .45;
  oGround = vec4(ground, .12);
  oWall = vec4(wall, .2);
  oNormal = vec4(clamp(n, -1., 1.) * .5 + .5, clamp(m, -1., 1.) * .5 + .5);
}
`
