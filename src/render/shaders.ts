/** Places one raster tile, given as a rectangle in world space. */
export const TILE_VERTEX = `#version 300 es
uniform vec4 uTile;      // x, y, w, h in world units
uniform vec3 uView;      // x, y, pixels per unit
uniform vec2 uViewport;  // CSS pixels
out vec2 vCell;          // 0..1 across the tile
void main() {
  vCell = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 screen = (uTile.xy + vCell * uTile.zw - uView.xy) * uView.z / uViewport;
  gl_Position = vec4(screen.x * 2.0 - 1.0, 1.0 - screen.y * 2.0, 0.0, 1.0);
}`;

/** First pass: writes the code under every pixel, base layer in red, provinces and sea zones in green. */
export const CODES_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uCodes;
uniform bool uPlaces;
in vec2 vCell;
out uvec4 outCodes;
void main() {
  ivec2 size = textureSize(uCodes, 0);
  uint code = texelFetch(uCodes, clamp(ivec2(vCell * vec2(size)), ivec2(0), size - 1), 0).r;
  if (uPlaces && code == 0u) discard;
  outCodes = uvec4(code, code, 0u, 0u);
}`;

export const SCREEN_VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Second pass: colours and borders. Borders are found by comparing neighbouring pixels of the first
 * pass, so it does not matter which tile a pixel came from.
 * Base codes: 0 sea, 1 land, 2 and up are neighbouring regions. Province codes: 0 none; those of sea zones carry flag 8.
 */
export const MAP_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uScreen;
uniform usampler2D uState;  // owner, occupier and flags of each province number
uniform sampler2D uBaseColors;
uniform sampler2D uFactionColors;
uniform sampler2D uTints;   // a colour for each province number
uniform bool uTinted;       // whether those are shown instead of the colours of the owners
uniform vec3 uInk;
uniform vec3 uCoast;
uniform vec2 uBorder;       // province and faction border radius in CSS pixels
uniform float uDensity;     // device pixels per CSS pixel
uniform vec2 uStripes;      // where the stripes start on the diagonal, and the height of the canvas in device pixels
uniform vec3 uAttack;
uniform vec3 uMove;
uniform vec3 uGlow;         // the line around the country that is pointed out
uniform vec3 uZoneGlow;     // over the sea zone that is selected
uniform vec3 uGround;       // of the land itself, close by
uniform vec2 uClose;        // how much of that shows, and how much is left of the borders
out vec4 outColor;

const vec2 RING[8] = vec2[8](
  vec2(1.0, 0.0), vec2(0.707, 0.707), vec2(0.0, 1.0), vec2(-0.707, 0.707),
  vec2(-1.0, 0.0), vec2(-0.707, -0.707), vec2(0.0, -1.0), vec2(0.707, -0.707));

uvec2 codesAt(vec2 offset) {
  ivec2 pixel = ivec2(floor(gl_FragCoord.xy + offset * uDensity));
  return texelFetch(uScreen, clamp(pixel, ivec2(0), textureSize(uScreen, 0) - 1), 0).rg;
}
vec3 colorAt(sampler2D table, int index) {
  int width = textureSize(table, 0).x;
  return texelFetch(table, ivec2(index % width, index / width), 0).rgb;
}
uvec4 stateOf(uint code) { return texelFetch(uState, ivec2(int(code) & 255, int(code) >> 8), 0); }
// Diagonal stripes for land under an occupier: 4 pixels wide, 6 apart, fixed to the map.
bool onStripe() {
  vec2 css = vec2(gl_FragCoord.x, uStripes.y - gl_FragCoord.y) / uDensity;
  return mod((css.x + css.y) * 0.70710678 + uStripes.x, 10.0) < 4.0;
}
// Share of samples on the other side of an edge -> line strength, slightly softened.
float strength(int hits) { return min(1.0, float(hits) / 3.0); }

vec3 baseColor(uint code) {
  int coast = 0;
  int border = 0;
  for (int i = 0; i < 8; i++) {
    uint far = codesAt(RING[i] * 2.5).r;
    uint close = codesAt(RING[i] * 0.6).r;
    if (code == 0u && far != 0u) coast++;
    if (code != 0u && close != 0u && close != code) border++;
  }
  vec3 color = mix(colorAt(uBaseColors, int(code)), uCoast, strength(coast) * uClose.y);
  return mix(color, uInk, strength(border) * 0.4 * uClose.y);
}

vec3 provinceColor(uint code) {
  uvec4 state = stateOf(code);
  int province = 0;
  int faction = 0;
  for (int i = 0; i < 8; i++) {
    uint near = codesAt(RING[i] * uBorder.x).g;
    uint wide = codesAt(RING[i] * uBorder.y).g;
    if (near != code) province++;
    if (wide != code && stateOf(wide).rg != state.rg) faction++;
  }
  uint shown = state.g != 0u && onStripe() ? state.g : state.r;
  vec3 plain = uTinted ? texelFetch(uTints, ivec2(int(code) & 255, int(code) >> 8), 0).rgb : colorAt(uFactionColors, int(shown));
  vec3 color = mix(plain, uGround, uClose.x);
  if ((state.b & 1u) != 0u) color = mix(color, uAttack, 0.35);
  if ((state.b & 2u) != 0u) color = mix(color, uMove, 0.35);
  float line = max(strength(province) * 0.33, strength(faction)) * uClose.y;
  if ((state.b & 4u) == 0u) return mix(color, uInk, line);
  int rim = 0;
  for (int i = 0; i < 8; i++) {
    uint beyond = codesAt(RING[i] * 6.0).g;
    if (beyond != code && (stateOf(beyond).b & 4u) == 0u) rim++;
  }
  color = mix(uTinted ? color : mix(color, vec3(1.0), 0.3), uInk, strength(province) * 0.33 * uClose.y);
  return mix(mix(color, uGlow, strength(rim)), uInk, strength(faction) * uClose.y);
}

// A zone looks like any other sea, except while it is a target or selected.
vec3 zoneColor(uint base, uint flags) {
  vec3 color = baseColor(base);
  if (base != 0u) return color;
  if ((flags & 1u) != 0u) color = mix(color, uAttack, 0.35);
  if ((flags & 2u) != 0u) color = mix(color, uMove, 0.35);
  return (flags & 16u) != 0u ? mix(color, uZoneGlow, 0.25) : color;
}

void main() {
  uvec2 codes = codesAt(vec2(0.0));
  uint flags = stateOf(codes.g).b;
  bool isLand = codes.g != 0u && (flags & 8u) == 0u;
  outColor = vec4(isLand ? provinceColor(codes.g) : zoneColor(codes.r, flags), 1.0);
}`;
