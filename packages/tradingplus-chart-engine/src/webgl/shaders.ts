export const VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 aColor;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

export const FS = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 fragColor;
void main() {
  fragColor = vColor;
}`

// Instanced candles: per-bar data lives in a persistent GPU buffer; pan/zoom only change uniforms.
// Time is split into hi/lo float32 parts (hi = multiple of 65536) relative to the first bar, so
// x stays exact for any zoom; prices are stored relative to a base price.
export const VS_C = `#version 300 es
layout(location=0) in vec2 aT;
layout(location=1) in vec4 aP;
layout(location=2) in float aUp;
uniform vec2 uL;
uniform float uSpan;
uniform vec2 uView;
uniform float uBot;
uniform float uPSpan;
uniform float uBodyW;
uniform int uMode;
uniform vec4 uCol[4];
out vec4 vColor;
const vec2 C[6] = vec2[6](vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0));
float py(float p) {
  return uView.y - ((p - uBot) / uPSpan) * uView.y;
}
float rnd(float v) {
  return floor(v + 0.5);
}
void main() {
  float xPx = ((aT.x - uL.x) + (aT.y - uL.y)) / uSpan * uView.x;
  bool up = aUp > 0.5;
  float xr = rnd(xPx);
  float left = xr - floor(uBodyW * 0.5);
  float right = left + max(1.0, rnd(uBodyW));
  if (uMode == 0) {
    float xc = (floor((left + right - 1.0) * 0.5) + 0.5) / uView.x * 2.0 - 1.0;
    float yPx = gl_VertexID == 0 ? rnd(py(aP.y)) : rnd(py(aP.z));
    gl_Position = vec4(xc, 1.0 - yPx / uView.y * 2.0, 0.0, 1.0);
    vColor = up ? uCol[2] : uCol[3];
  } else {
    float top = rnd(py(max(aP.x, aP.w)));
    float bottom = rnd(py(min(aP.x, aP.w)));
    float bodyPx = max(1.0, bottom - top);
    vec2 c = C[gl_VertexID];
    float xp = mix(left, right, c.x);
    float yp = top + c.y * bodyPx;
    gl_Position = vec4(xp / uView.x * 2.0 - 1.0, 1.0 - yp / uView.y * 2.0, 0.0, 1.0);
    vColor = up ? uCol[0] : uCol[1];
  }
}`
