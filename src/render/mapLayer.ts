import type { Game } from '../core/game.ts';
import type { Raster } from '../core/packs/types.ts';
import { levelWeights, type View } from '../core/view.ts';
import { mix, ringAround, RINGS } from './colors.ts';
import { CODES_FRAGMENT, MAP_FRAGMENT, SCREEN_VERTEX, TILE_VERTEX } from './shaders.ts';

const STATE_SIZE = 256; // 256 x 256 covers every uint16 province number
const COLOR_WIDTH = 256;
const [ATTACK, MOVE, COUNTRY, SEA, CHOSEN] = [1, 2, 4, 8, 16]; // as in the shader
const STRIPE_PERIOD = 10; // CSS pixels, as in the shader
const BASE_CODES = 256;
/** Close by, the colour of a country steps back behind the land itself. */
export const GROUND = { color: '#d8cca6', share: 0.6, /** When the colours are there to be read, as of a map of stability. */ tintedShare: 0.3 };
/** How much of the land itself is seen, `close`: how near the view is to the close level, from 0 to 1. */
export const groundShare = (close: number, isTinted: boolean): number => close * (isTinted ? GROUND.tintedShare : GROUND.share);
/** How strongly a target of the next click is tinted, and a country that is pointed out is lightened, as in the shader. */
export const TINT = { target: 0.35, country: 0.3 };

/** Provinces and sea zones to point out: the selected one, those the next click may choose, those `chosen` so far, and all that belong to one `country`. */
export interface Marks { selected: number | null; targets: ReadonlySet<number>; tone: 'attack' | 'move'; chosen?: ReadonlySet<number> | undefined; country?: number | null }

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

interface Resources {
  gl: WebGL2RenderingContext;
  codes: WebGLProgram;
  map: WebGLProgram;
  /** The code under every pixel of the canvas; resized with it. */
  screen: { texture: WebGLTexture; buffer: WebGLFramebuffer; width: number; height: number };
  tiles: { raster: Raster; texture: WebGLTexture }[];
  state: WebGLTexture;
  factionColors: WebGLTexture;
  baseColors: WebGLTexture;
  /** A colour for every province number, for the maps that do not show countries. */
  tints: WebGLTexture;
}

/** Colours provinces and draws borders on the GPU. Cost does not depend on the number of provinces. */
export class MapLayer {
  private readonly canvas: HTMLCanvasElement;
  private readonly game: Game;
  private readonly stateData = new Uint16Array(STATE_SIZE * STATE_SIZE * 4);
  private resources: Resources | null;
  private uploaded: { revision: number; marks: Marks; tints: readonly string[] | null } | null = null;
  private uploadedTints: readonly string[] | null = null;
  /** The line around the country that is pointed out. */
  private ring: string = RINGS[0];
  private palette = '';
  private redraw: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, game: Game) {
    this.canvas = canvas;
    this.game = game;
    this.resources = this.create();
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  /** `tints`: a colour for every province instead of that of its owner, or null. */
  draw(view: View, marks: Marks, tints: readonly string[] | null, dpr: number): void {
    this.redraw = () => this.draw(view, marks, tints, dpr);
    const { resources, canvas } = this;
    if (!resources || view.w <= 0 || view.h <= 0) return;
    const { gl } = resources;
    const width = Math.round(view.w * dpr);
    const height = Math.round(view.h * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    this.uploadPalette(resources);
    this.uploadState(resources, marks, tints);
    this.uploadTints(resources, tints);

    gl.viewport(0, 0, width, height);
    this.drawCodes(resources, view, width, height);
    this.drawMap(resources, view, tints !== null, dpr);
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.resources?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.resources = null;
    this.redraw = null;
  }

  private readonly onLost = (event: Event): void => {
    // Without this the browser never restores the context.
    event.preventDefault();
    this.resources = null;
  };

  private readonly onRestored = (): void => {
    this.uploaded = null;
    this.uploadedTints = null;
    this.palette = '';
    this.resources = this.create();
    this.redraw?.();
  };

  private create(): Resources {
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Máy này không hỗ trợ WebGL2 nên không vẽ được bản đồ.');
    const { bundle } = this.game;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    // Rows of 16-bit values are not padded to 4 bytes.
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindVertexArray(gl.createVertexArray());

    const tiles = bundle.rasters.map((raster) => {
      const { file, cols, rows } = raster.tile;
      if (cols > limit || rows > limit) throw new Error(`Ảnh ${file} (${cols} × ${rows}) lớn hơn mức ${limit} mà card đồ hoạ này cho phép. Hãy chia thành nhiều ô.`);
      const texture = this.texture(gl);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, cols, rows, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, raster.data);
      return { raster, texture };
    });

    const state = this.texture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16UI, STATE_SIZE, STATE_SIZE, 0, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, null);

    const tints = this.texture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, STATE_SIZE, STATE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    const { campaign, map, style } = bundle;
    const baseColors = Array.from({ length: BASE_CODES }, (_, code) => (code === 0 ? style.sea : style.land));
    for (const region of map.regions) baseColors[region.code] = campaign.regionColors[region.id] ?? style.land;
    return {
      gl,
      tiles,
      state,
      tints,
      codes: this.program(gl, TILE_VERTEX, CODES_FRAGMENT),
      map: this.program(gl, SCREEN_VERTEX, MAP_FRAGMENT),
      screen: { texture: this.texture(gl), buffer: gl.createFramebuffer(), width: 0, height: 0 },
      baseColors: this.colorTable(gl, baseColors),
      factionColors: this.colorTable(gl, [style.unowned]),
    };
  }

  private texture(gl: WebGL2RenderingContext): WebGLTexture {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private colorTable(gl: WebGL2RenderingContext, colors: string[]): WebGLTexture {
    const rows = Math.max(1, Math.ceil(colors.length / COLOR_WIDTH));
    const data = new Uint8Array(COLOR_WIDTH * rows * 4);
    colors.forEach((color, i) => data.set([...channels(color), 255], i * 4));
    const texture = this.texture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, COLOR_WIDTH, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return texture;
  }

  private program(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Không tạo được shader.');
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Shader lỗi: ${gl.getShaderInfoLog(shader)}`);
    }
    gl.linkProgram(program);
    return program;
  }

  /** Countries come from the game, not the campaign: small powers are added when it starts. */
  private uploadPalette(resources: Resources): void {
    const { bundle, state } = this.game;
    const colors = [bundle.style.unowned, ...state.factions.map((faction) => faction.color)];
    if (colors.join() === this.palette) return;
    this.palette = colors.join();
    resources.gl.deleteTexture(resources.factionColors);
    resources.factionColors = this.colorTable(resources.gl, colors);
  }

  private uploadTints(resources: Resources, tints: readonly string[] | null): void {
    if (!tints || tints === this.uploadedTints) return;
    this.uploadedTints = tints;
    const { gl, tints: texture } = resources;
    const data = new Uint8Array(STATE_SIZE * STATE_SIZE * 4);
    this.game.bundle.map.provinces.forEach(({ px }, i) => {
      const color = tints[i];
      if (color) data.set([...channels(color), 255], px * 4);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, STATE_SIZE, STATE_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  /** One ring that can be seen on all land of a country. */
  private ringOf(country: number | null, tints: readonly string[] | null): string {
    const { state: { owner, factions } } = this.game;
    const color = country === null ? undefined : factions[country]?.color;
    if (country === null || !color) return RINGS[0];
    if (!tints) return ringAround([mix(color, '#ffffff', TINT.country)]);
    const land = tints.filter((_, province) => owner[province] === country + 1);
    return land.length > 0 ? ringAround(land) : RINGS[0];
  }

  private uploadState({ gl, state }: Resources, marks: Marks, tints: readonly string[] | null): void {
    const { revision, state: { owner, occupier }, bundle } = this.game;
    const { uploaded } = this;
    /** Provinces have a line around them when selected, zones another shade, which comes from here. */
    const zoneOf = ({ selected }: Marks) => (selected !== null && selected >= owner.length ? selected : null);
    const isSame = uploaded?.revision === revision && uploaded.tints === tints && uploaded.marks.targets === marks.targets && uploaded.marks.tone === marks.tone && uploaded.marks.country === marks.country;
    if (isSame && zoneOf(uploaded.marks) === zoneOf(marks)) return;
    this.uploaded = { revision, marks, tints };
    this.ring = this.ringOf(marks.country ?? null, tints);
    const target = marks.tone === 'attack' ? ATTACK : MOVE;
    const country = (marks.country ?? -1) + 1;
    bundle.map.provinces.forEach((province, i) => {
      const at = province.px * 4;
      this.stateData[at] = owner[i] ?? 0;
      this.stateData[at + 1] = occupier[i] ?? 0;
      this.stateData[at + 2] = (marks.targets.has(i) ? target : 0) | (country > 0 && owner[i] === country ? COUNTRY : 0);
    });
    bundle.map.seas.forEach(({ px }, i) => {
      const zone = owner.length + i;
      this.stateData[px * 4 + 2] = SEA | (marks.targets.has(zone) ? target : 0) | (marks.selected === zone ? CHOSEN : 0);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, STATE_SIZE, STATE_SIZE, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, this.stateData);
  }

  private drawCodes({ gl, codes, screen, tiles }: Resources, view: View, width: number, height: number): void {
    const at = (name: string) => gl.getUniformLocation(codes, name);
    gl.activeTexture(gl.TEXTURE0);
    if (screen.width !== width || screen.height !== height) {
      gl.bindTexture(gl.TEXTURE_2D, screen.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16UI, width, height, 0, gl.RG_INTEGER, gl.UNSIGNED_SHORT, null);
      Object.assign(screen, { width, height });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, screen.buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, screen.texture, 0);
    gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.useProgram(codes);
    gl.uniform3f(at('uView'), view.x, view.y, view.k);
    gl.uniform2f(at('uViewport'), view.w, view.h);
    gl.uniform1i(at('uCodes'), 0);
    // Provinces last: at the coast they go before the zones.
    for (const layer of ['base', 'seas', 'provinces'] as const) {
      const isBase = layer === 'base';
      gl.uniform1i(at('uPlaces'), isBase ? 0 : 1);
      gl.colorMask(isBase, !isBase, false, false);
      for (const { raster: { tile }, texture } of tiles) {
        if (tile.layer !== layer) continue;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform4f(at('uTile'), tile.x, tile.y, tile.w, tile.h);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private drawMap({ gl, map, screen, state, baseColors, factionColors, tints }: Resources, view: View, isTinted: boolean, dpr: number): void {
    const { style, map: { zoom } } = this.game.bundle;
    const { close } = levelWeights(view.k, zoom);
    const at = (name: string) => gl.getUniformLocation(map, name);
    gl.useProgram(map);
    gl.uniform3fv(at('uGround'), channels(GROUND.color).map((c) => c / 255));
    // The overlay draws borders close by, since the codes are too coarse there.
    gl.uniform2f(at('uClose'), groundShare(close, isTinted), 1 - close);
    gl.uniform1i(at('uTinted'), isTinted ? 1 : 0);
    gl.uniform3fv(at('uInk'), channels(style.ink).map((c) => c / 255));
    gl.uniform3fv(at('uCoast'), channels(style.coast).map((c) => c / 255));
    gl.uniform2f(at('uBorder'), style.provinceBorderPx, style.factionBorderPx);
    gl.uniform1f(at('uDensity'), dpr);
    gl.uniform3fv(at('uAttack'), channels(style.enemyColor).map((c) => c / 255));
    gl.uniform3fv(at('uMove'), channels(style.clothColor).map((c) => c / 255));
    gl.uniform3fv(at('uGlow'), channels(this.ring).map((c) => c / 255));
    gl.uniform3fv(at('uZoneGlow'), channels(RINGS[0]).map((c) => c / 255));
    // Worked out here because far from the origin the shader's numbers are too coarse.
    gl.uniform2f(at('uStripes'), ((view.x + view.y) * view.k * Math.SQRT1_2) % STRIPE_PERIOD, screen.height);
    const textures = { uScreen: screen.texture, uState: state, uBaseColors: baseColors, uFactionColors: factionColors, uTints: tints };
    Object.entries(textures).forEach(([name, texture], unit) => {
      gl.uniform1i(at(name), unit);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
