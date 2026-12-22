import { NOISE } from './common.ts'

/**
 * 座標の約束: 盤面の位置はマスを単位とし、下向きを y の正とする。
 * 途中のテクスチャはすべて v = 0 を盤面の上端にそろえ、最後に画面へ出すときだけ上下を返す。
 */
const BOARD = /* glsl */ `
uniform vec2 uSize;     // 盤面の大きさ(マス)
uniform float uMargin;  // 盤面の外側に見せる岩盤の幅(マス)
`

const TO_CLIP = /* glsl */ `
${BOARD}
vec4 toClip(vec2 p) { return vec4((p + uMargin) / (uSize + 2. * uMargin) * 2. - 1., 0., 1.); }
`

// ---------------------------------------------------------------- 光

export const LIGHT_VERT = /* glsl */ `
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 iLight; // xy: 位置, z: 届く距離, w: 影を付けるなら 1
layout(location = 2) in vec3 iColor;
${TO_CLIP}
out vec2 vP;
flat out vec4 vLight;
flat out vec3 vColor;
void main() {
  vP = iLight.xy + (aPos * 2. - 1.) * iLight.z;
  vLight = iLight;
  vColor = iColor;
  gl_Position = toClip(vP);
}
`

/** 火から届く光。ブロックの表面は照らし、その奥には影を落とす。 */
export const LIGHT_FRAG = /* glsl */ `
in vec2 vP;
flat in vec4 vLight;
flat in vec3 vColor;
out vec4 o;
uniform vec2 uSize;
uniform sampler2D uOcc; // r: 光を遮るマスなら 1。外周に 1 マスの縁が付く
float solid(vec2 p) {
  ivec2 c = ivec2(clamp(floor(p) + 1., vec2(0.), uSize + 1.));
  return texelFetch(uOcc, c, 0).r;
}
void main() {
  vec2 d = vLight.xy - vP;
  float r = length(d), reach = vLight.z;
  if (r >= reach) discard;
  float f = 1. - r / reach;
  float a = f * f / (1. + r * r * .11);
  if (vLight.w > .5) {
    vec2 dir = d / max(r, 1e-4);
    const float SKIP = .8, STEP = .45;
    int steps = int(ceil(max(r - SKIP - .35, 0.) / STEP));
    float t = SKIP, pass = 1.;
    for (int i = 0; i < 30; i++) {
      if (i >= steps) break;
      pass *= 1. - .46 * solid(vP + dir * t);
      t += STEP;
    }
    a *= pass;
  }
  o = vec4(vColor * a, 0.);
}
`

// ---------------------------------------------------------------- 盤面

export const SCENE_FRAG = /* glsl */ `
precision highp sampler2DArray;
in vec2 vUv;
out vec4 o;
${BOARD}
uniform float uTime;
uniform float uCollapse;    // 突破したあと、残ったブロックが崩れる進み具合
uniform float uEnter;       // 層に入ったときに、周りが見えてくる進み具合
uniform vec2 uFocus;        // 崩れと出現の中心
uniform vec3 uAmbient;
uniform vec3 uGroundTint;
uniform vec3 uWallTint;
uniform vec3 uFlame;
uniform vec2 uLightTexel;
uniform sampler2D uGrid;    // r: 種類 + 模様 * 32, g: 耐久の割合, b: 光った直後, a: 燃え具合
uniform sampler2D uOcc;     // r: 光を遮るか, g: 岩盤か。外周に 1 マスの縁が付く
uniform sampler2D uLight;
uniform sampler2D uGround;
uniform sampler2D uWall;
uniform sampler2D uNormal;
uniform sampler2DArray uTile;
uniform sampler2DArray uShape;
uniform sampler2D uBossColor;
uniform sampler2D uBossShape;
uniform vec4 uBoss;         // 番人のいる範囲。z が 0 ならいない
uniform vec4 uBossState;    // x: 耐久の割合, y: 光った直後, z: 登場の進み具合, w: 熱
${NOISE}

float lum(vec3 c) { return dot(c, vec3(.3, .5, .2)); }
vec3 lin(vec3 c) { return c * c; }

void main() {
  vec2 p = vUv * (uSize + 2. * uMargin) - uMargin;
  vec2 ddx = dFdx(p), ddy = dFdy(p);
  bool inside = p.x >= 0. && p.y >= 0. && p.x < uSize.x && p.y < uSize.y;
  vec2 cellPos = floor(p);
  vec4 cell = inside ? texelFetch(uGrid, ivec2(cellPos), 0) : vec4(1. / 255., 1., 0., 0.);
  int code = int(cell.r * 255. + .5);
  int kind = code & 31, variant = code >> 5;

  vec2 occ = texture(uOcc, (p + 1.) / (uSize + 2.)).rg;
  vec4 g = texture(uGround, vUv);
  vec4 nn = texture(uNormal, vUv) * 2. - 1.;
  vec3 col = lin(g.rgb * uGroundTint) * (1. - .72 * smoothstep(.04, .52, occ.r));
  vec2 n = nn.xy * .8;
  float gloss = g.a, em = 0.;
  vec3 glow = vec3(0.);

  float wall = smoothstep(.47, .53, occ.g);
  if (wall > 0.) {
    vec4 w = texture(uWall, vUv);
    float edge = smoothstep(.5, .78, occ.g);
    vec2 slope = vec2(
      texture(uOcc, (p + 1. + vec2(.12, 0.)) / (uSize + 2.)).g - texture(uOcc, (p + 1. - vec2(.12, 0.)) / (uSize + 2.)).g,
      texture(uOcc, (p + 1. + vec2(0., .12)) / (uSize + 2.)).g - texture(uOcc, (p + 1. - vec2(0., .12)) / (uSize + 2.)).g);
    col = mix(col, lin(w.rgb * uWallTint) * mix(1.5, .8, edge), wall);
    n = mix(n, nn.zw - slope * 2.4 * (1. - edge), wall);
    gloss = mix(gloss, w.a, wall);
  }

  // 抜け穴
  if (kind == 15) {
    vec2 q = p - cellPos - .5;
    float r = length(q), a = atan(q.y, q.x);
    float arm = sin(a * 3. + r * 16. - uTime * 3.) * .5 + .5;
    float m = smoothstep(.5, .42, r);
    vec3 hue = variant == 0 ? vec3(.3, .9, 1.) : vec3(1., .45, .9);
    col = mix(col, vec3(.004), m);
    glow += hue * m * (arm * smoothstep(.0, .35, r) * .55 + smoothstep(.36, .43, r) * 1.1);
  }

  // ブロック
  bool block = kind >= 2 && kind != 13 && kind != 15 && kind != 16;
  if (block) {
    vec2 f = p - cellPos - .5;
    float far = distance(cellPos + .5, uFocus) / 26.;
    float lost = clamp(uCollapse * 2. - far - hash21(cellPos) * .25, 0., 1.);
    float born = smoothstep(0., 1., clamp(uEnter * 2.2 - far * 1.2, 0., 1.));
    float scale = born * (1. - lost * lost);
    // 当たった直後は、わずかに縮んで戻る
    scale *= 1. - cell.b * .07;
    if (scale > .02) {
      f = rot(lost * (hash21(cellPos + 3.) - .5) * 2.) * f / scale;
      if (max(abs(f.x), abs(f.y)) < .5) {
        float layer = float(kind * 4 + variant);
        vec4 t = textureGrad(uTile, vec3(f + .5, layer), ddx, ddy);
        vec4 s = textureGrad(uShape, vec3(f + .5, layer), ddx, ddy);
        float crack = 0.;
        if (cell.g < .985) {
          float v = textureGrad(uShape, vec3(f + .5, float(18 * 4 + variant)), ddx, ddy).z;
          float left = cell.g * .92 + .04;
          crack = smoothstep(left, left + .16, v);
        }
        vec3 c = lin(t.rgb) * (1. - crack * .86);
        c += cell.b * mix(vec3(1.), uFlame, .5) * .55;
        float pulse = .82 + .18 * sin(uTime * 2.1 + hash21(cellPos) * 6.283);
        float a = t.a;
        col = mix(col, c, a);
        n = mix(n, (s.xy * 2. - 1.) * 1.5 * (1. - crack * .5), a);
        gloss = mix(gloss, s.w, a);
        glow = mix(glow, lin(t.rgb) * s.z * pulse * (kind == 14 ? 1.5 : kind == 10 ? .62 : 1.05), a);
        // 燃えているブロック
        if (cell.a > 0.) {
          vec2 q = f * 2.4 + vec2(0., uTime * 1.5) + cellPos * 3.1;
          float heat = fbm(q + fbm(q * 1.7) * .9);
          float fire = smoothstep(.36, .8, heat + cell.a * .12 - length(f) * .2) * a;
          glow += mix(vec3(.75, .07, .01), vec3(1., .5, .1), fire) * fire * 1.05;
          col *= 1. - a * .45;
        }
      }
    }
  }

  // 番人の面
  if (uBoss.z > 0.) {
    vec2 b = (p - uBoss.xy) / uBoss.zw;
    float rise = uBossState.z;
    if (b.x > 0. && b.y > 0. && b.x < 1. && b.y < 1.) {
      vec4 t = textureGrad(uBossColor, b, ddx / uBoss.zw, ddy / uBoss.zw);
      vec4 s = textureGrad(uBossShape, b, ddx / uBoss.zw, ddy / uBoss.zw);
      float hurt = 1. - uBossState.x;
      vec2 q = p * .95 + fbm(p * 2.) * .5;
      vec3 v = voronoi(q), v2 = voronoi(q * 2.1 + 9.);
      float reach = hurt * 1.15 - v.z * .35 - .06;
      float crack = smoothstep(.1, .015, v.y) * smoothstep(0., .22, reach)
                  + smoothstep(.09, .02, v2.y) * smoothstep(.45, .9, hurt) * .7;
      crack = min(crack, 1.);
      float a = t.a * smoothstep(0., .5, rise);
      vec3 c = lin(t.rgb) * (1. - crack * .8) * mix(.2, 1., rise);
      c += uBossState.y * mix(vec3(1.), uFlame, .5) * .3;
      col = mix(col, c, a);
      n = mix(n, (s.xy * 2. - 1.) * 1.8, a);
      gloss = mix(gloss, s.w, a);
      float breath = .8 + .2 * sin(uTime * 1.6);
      vec3 inner = lin(t.rgb) * s.z * (1.5 * breath + uBossState.w) * smoothstep(.4, 1., rise);
      inner += crack * hurt * vec3(1., .3, .08) * .55;
      glow = mix(glow, inner, a);
    }
  }

  // 火の光で照らす。光が強くなっていく方向を、光の来る向きとみなす。
  vec3 L = texture(uLight, vUv).rgb;
  float l = lum(L);
  vec2 dir = vec2(
    lum(texture(uLight, vUv + vec2(uLightTexel.x, 0.)).rgb) - lum(texture(uLight, vUv - vec2(uLightTexel.x, 0.)).rgb),
    lum(texture(uLight, vUv + vec2(0., uLightTexel.y)).rgb) - lum(texture(uLight, vUv - vec2(0., uLightTexel.y)).rgb));
  dir = clamp(dir / (l * .35 + .006), -1.6, 1.6);
  vec3 N = normalize(vec3(n, 1.));
  vec3 ld = normalize(vec3(dir, .75));
  float diff = max(dot(N, ld), 0.) * 1.25;
  float spec = pow(max(dot(N, normalize(ld + vec3(0., 0., 1.))), 0.), mix(10., 70., gloss)) * gloss;
  float sky = .8 + .5 * dot(n, vec2(-.45, -.75));
  vec3 lit = col * (uAmbient * sky + L * diff) + L * spec * .32 + glow;
  float reveal = smoothstep(0., 1., clamp(uEnter * 2.4 - distance(p, uFocus) / 26., 0., 1.));
  o = vec4(lit * mix(.0, 1., reveal), 1.);
}
`

// ---------------------------------------------------------------- 軌跡

export const TRAIL_VERT = /* glsl */ `
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 iSeg;   // 始点と終点
layout(location = 2) in vec2 iStyle; // x: 半径, y: 強さ
layout(location = 3) in vec3 iColor;
${TO_CLIP}
out vec2 vP;
flat out vec4 vSeg;
flat out vec2 vStyle;
flat out vec3 vColor;
void main() {
  vec2 d = iSeg.zw - iSeg.xy;
  float len = length(d);
  vec2 u = len > 1e-4 ? d / len : vec2(1., 0.);
  vec2 v = vec2(-u.y, u.x);
  vec2 q = aPos * 2. - 1.;
  vP = (iSeg.xy + iSeg.zw) * .5 + u * q.x * (len * .5 + iStyle.x) + v * q.y * iStyle.x;
  vSeg = iSeg;
  vStyle = iStyle;
  vColor = iColor;
  gl_Position = toClip(vP);
}
`

export const TRAIL_FRAG = /* glsl */ `
in vec2 vP;
flat in vec4 vSeg;
flat in vec2 vStyle;
flat in vec3 vColor;
out vec4 o;
void main() {
  vec2 a = vP - vSeg.xy, b = vSeg.zw - vSeg.xy;
  float t = clamp(dot(a, b) / max(dot(b, b), 1e-6), 0., 1.);
  float d = length(a - b * t) / vStyle.x;
  float f = max(1. - d, 0.);
  o = vec4(vColor * vStyle.y * f * f * (1. + 2. * f * f), 0.);
}
`

/** テクスチャを色に掛けて、そのまま描く */
export const COPY_FRAG = /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform float uGain;
void main() { o = vec4(texture(uTex, vUv).rgb * uGain, 0.); }
`

/** 1 色で塗る。軌跡を薄めるために、合成の方法と組み合わせて使う。 */
export const FLAT_FRAG = /* glsl */ `
out vec4 o;
uniform vec4 uColor;
void main() { o = uColor; }
`

// ---------------------------------------------------------------- 粒子

/** 粒子の形。SPRITE_FRAG の分岐と番号をそろえる。 */
export const SHAPE = {
  glow: 0,
  core: 1,
  spark: 2,
  ring: 3,
  shade: 4,
  chip: 5,
  smoke: 6,
  bolt: 7,
  star: 8,
} as const

export const SPRITE_VERT = /* glsl */ `
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 iBox;   // xy: 位置, zw: 半分の大きさ
layout(location = 2) in vec4 iStyle; // x: 回転, y: 形, z: 形ごとの値, w: 強さ
layout(location = 3) in vec3 iColor;
${TO_CLIP}
out vec2 vQ;
flat out vec4 vStyle;
flat out vec3 vColor;
void main() {
  vec2 q = aPos * 2. - 1.;
  float c = cos(iStyle.x), s = sin(iStyle.x);
  vec2 e = q * iBox.zw;
  vQ = q;
  vStyle = iStyle;
  vColor = iColor;
  gl_Position = toClip(iBox.xy + vec2(c * e.x - s * e.y, s * e.x + c * e.y));
}
`

/** 加算の粒子はアルファを 0 で、覆い隠す粒子はアルファ付きで出す */
export const SPRITE_FRAG = /* glsl */ `
in vec2 vQ;
flat in vec4 vStyle;
flat in vec3 vColor;
out vec4 o;
uniform float uTime;
uniform vec2 uResolution;
uniform sampler2D uLight;
${NOISE}
void main() {
  int shape = int(vStyle.y + .5);
  float v = vStyle.z, power = vStyle.w;
  float r = length(vQ);
  if (shape == 0) {
    float f = max(1. - r, 0.);
    o = vec4(vColor * power * f * f * f, 0.);
  } else if (shape == 1) {
    float body = smoothstep(1., .82, r);
    float rim = smoothstep(.35, 1., r);
    vec3 c = mix(vec3(1., .98, .94), vColor, rim * .75);
    o = vec4(c * body * power, body);
  } else if (shape == 2) {
    float f = max(1. - abs(vQ.y), 0.) * smoothstep(-1., .7, vQ.x) * smoothstep(1., .85, vQ.x);
    o = vec4(mix(vColor, vec3(1.), f * .5) * f * f * power, 0.);
  } else if (shape == 3) {
    float w = mix(.32, .05, v);
    float f = smoothstep(w, 0., abs(r - (1. - w))) * step(r, 1.);
    o = vec4(vColor * f * power, 0.);
  } else if (shape == 4) {
    // 影。揺らめく黒い霧に、二つの目が浮かぶ
    float a = atan(vQ.y, vQ.x);
    float wob = fbm(vec2(a * 1.4 + v * 9., uTime * .9 + v * 5.)) * .5;
    float body = smoothstep(1., .35, r + wob * .55 + max(vQ.y, 0.) * .12);
    vec2 e = vec2(abs(vQ.x) - .23, vQ.y + .1);
    float blink = smoothstep(.02, .06, abs(fract(uTime * .19 + v) - .5));
    float eye = smoothstep(.16, .09, length(e * vec2(1., 1.7 / max(blink, .12))));
    vec3 c = mix(vec3(.006, .004, .016), vec3(.05, .03, .11), wob);
    o = vec4(c * body * .92 + vec3(.72, .5, 1.) * eye * 1.3 * power, body * .92 * power);
  } else if (shape == 5) {
    vec2 q = abs(vQ);
    float body = smoothstep(1., .86, max(q.x, q.y) + min(q.x, q.y) * v * .5);
    vec3 L = texelFetch(uLight, ivec2(gl_FragCoord.xy * vec2(textureSize(uLight, 0)) / uResolution), 0).rgb;
    o = vec4(vColor * vColor * (L * 1.3 + .05 + power * .2), 1.) * body * min(power * 2., 1.);
  } else if (shape == 6) {
    float f = smoothstep(1., .0, r + fbm(vQ * 1.6 + v * 11.) * .7 - .25);
    o = vec4(vColor * f * power, f * power * .5);
  } else if (shape == 7) {
    // 稲妻。横方向へ伸びる折れ線
    float x = (vQ.x * .5 + .5);
    float pin = x * (1. - x) * 4.;
    float y = (noise(vec2(x * 7. + v * 40., v * 91.)) - .5) * 1.1 + (noise(vec2(x * 23. + v * 17., v * 13.)) - .5) * .45;
    float d = abs(vQ.y - y * pin);
    float f = .035 / (d + .02);
    o = vec4(mix(vColor, vec3(1.), .45) * f * power * smoothstep(1., .7, abs(vQ.y)), 0.);
  } else {
    // 四方へ伸びるきらめき
    vec2 q = abs(vQ);
    float f = max(1. - r, 0.) * (.02 / (q.x * q.y + .02));
    o = vec4(vColor * f * power, 0.);
  }
}
`

// ---------------------------------------------------------------- 仕上げ

/** 縮小しながらぼかす。最初の 1 回だけ、明るい部分を取り出す。 */
export const DOWN_FRAG = /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThreshold;
vec3 at(vec2 d) { return min(texture(uTex, vUv + d * uTexel).rgb, vec3(24.)); }
void main() {
  vec3 c = at(vec2(0.)) * .25;
  c += (at(vec2(1., 1.)) + at(vec2(-1., 1.)) + at(vec2(1., -1.)) + at(vec2(-1., -1.))) * .125;
  c += (at(vec2(2., 0.)) + at(vec2(-2., 0.)) + at(vec2(0., 2.)) + at(vec2(0., -2.))) * .0625;
  if (uThreshold > 0.) {
    float b = max(c.r, max(c.g, c.b));
    float soft = clamp(b - uThreshold * .5, 0., uThreshold);
    c *= max(soft * soft / (2. * uThreshold), b - uThreshold) / max(b, 1e-4);
  }
  o = vec4(c, 0.);
}
`

/** 拡大しながら足し合わせる */
export const UP_FRAG = /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uGain;
vec3 at(vec2 d) { return texture(uTex, vUv + d * uTexel).rgb; }
void main() {
  vec3 c = at(vec2(0.)) * 4.;
  c += (at(vec2(1., 0.)) + at(vec2(-1., 0.)) + at(vec2(0., 1.)) + at(vec2(0., -1.))) * 2.;
  c += at(vec2(1., 1.)) + at(vec2(-1., 1.)) + at(vec2(1., -1.)) + at(vec2(-1., -1.));
  o = vec4(c / 16. * uGain, 0.);
}
`

export const FINAL_VERT = /* glsl */ `
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() { vUv = vec2(aPos.x, 1. - aPos.y); gl_Position = vec4(aPos * 2. - 1., 0., 1.); }
`

export const FINAL_FRAG = /* glsl */ `
in vec2 vUv;
out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uShake;
uniform float uLevel;   // 灯りの残りの割合
uniform float uFade;    // 全体の明るさ。0 で真っ暗
uniform float uTime;
uniform float uBloomGain;
uniform vec3 uFlash;    // 灯りを失ったときに、画面の縁をにじませる色
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 tone(vec3 x) {
  x *= .92;
  return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
}
void main() {
  vec2 uv = vUv + uShake;
  vec3 c = texture(uScene, uv).rgb + texture(uBloom, uv).rgb * uBloomGain;
  vec2 q = vUv - .5;
  float edge = dot(q, q);
  c *= 1. - edge * mix(2.1, .7, uLevel);
  c += uFlash * smoothstep(.08, .5, edge);
  c = tone(c * uFade);
  c = sqrt(c);
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.) - .5) / 200.;
  o = vec4(c, 1.);
}
`
