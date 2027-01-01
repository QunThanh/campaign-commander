import { TOWN_LOTS, type Bundle } from '../../core/packs/types.ts';
import type { TownItem } from '../scene.ts';
import { drawFarm } from './farm.ts';
import type { Harbour } from './job.ts';
import type { Look } from './looks/look.ts';
import { around, at, box, disc, faint, shape, SHADOW, stroke, TAU, type Context } from './pen.ts';
import type { TownPictures } from './pictures.ts';
import { GATES, houseCount, type House, type Tree } from './plan.ts';
import type { ReadyPlan } from './planner.ts';
import { drawSoftGround, drawVeil } from './veil.ts';

export interface Town {
  item: TownItem;
  plan: ReadyPlan;
  /** People of the province that has most of them. */
  most: number;
  harbour: Harbour | null;
  /** Pixels of the window for each length of the town. */
  scale: number;
}

/** Below this, lines would be thinner than a pixel. */
const FINE_FROM = 0.9;
const LOT_REACH = 62;
/** Between the streets, the first one to the right of the northern gate. */
const LOTS = Array.from({ length: TOWN_LOTS }, (_, i) => {
  const angle = ((i + 0.5) * TAU) / TOWN_LOTS - TAU / 4;
  return { x: Math.cos(angle) * LOT_REACH, y: Math.sin(angle) * LOT_REACH };
});
/** The buildings a town has room for besides the one in the middle, by lot. */
export const lotsOf = ({ units, balance }: Pick<Bundle, 'units' | 'balance'>): string[] => units.buildings.filter(({ id, isInside }) => isInside && id !== balance.buildings.citadel).map(({ id }) => id).slice(0, TOWN_LOTS);

const PLAIN_SITE = { x: -20, w: 40, h: 38 };
const CITADEL_SITE = { x: -27, w: 54, h: 52 };
const PORT_SITE = { x: -38, w: 40, h: 68 };
const HALF_BUILT = 0.4; // how strong a wall or a moat shows while it is being built

/** A building site: bare earth, the ground plan, and the timber that already stands. */
function drawSite(c: Context, { x, w, h }: typeof PLAIN_SITE, drawPlan: () => void): void {
  shape(c, box(x, -h / 2, w, h), '#b99f76', 0);
  faint(c, 0.3, drawPlan);
  stroke(c, box(x, -h / 2, w, h), '#6a5030', 0.7, { dash: [2.4, 1.6], isClosed: true });
  c.lineWidth = 0.55;
  c.beginPath();
  const [x0, y0, span, rise] = [x + w * 0.14, -h * 0.34, w * 0.5, h * 0.5];
  for (let i = 0; i <= 5; i++) { const px = x0 + (i * span) / 5; c.moveTo(px, y0 - 1.5); c.lineTo(px, y0 + rise + 1.5); }
  for (let i = 0; i <= 4; i++) { const py = y0 + (i * rise) / 4; c.moveTo(x0 - 1.5, py); c.lineTo(x0 + span + 1.5, py); }
  c.stroke();
  // Stacks of beams beside it.
  for (let i = 0; i < 3; i++) for (let n = 0; n < 4; n++) shape(c, box(x + w * 0.74, -h * 0.3 + i * h * 0.24 + n * 1.3, w * 0.18, 1), '#a07d4e', 0.2);
}

function drawRoads(c: Context, roads: ReadyPlan['roads'], layers: Look['roads']): void {
  c.lineJoin = c.lineCap = 'round';
  for (const [color, width, dash = []] of layers) for (const road of roads) {
    const [first, last] = [road[0], road.at(-1)];
    if (!first || !last || road.length < 2) continue;
    c.beginPath();
    c.moveTo(...first);
    road.slice(1, -1).forEach(([x, y], i) => {
      const [nx, ny] = road[i + 2] ?? last;
      c.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    });
    c.lineTo(...last);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  }
  c.lineCap = 'butt';
}

const drawHouse = (c: Context, house: House, draw: () => void): void => at(c, house.x, house.y, house.angle, () => { c.scale(house.w / 7, house.h / 4.7); draw(); });
const drawTree = (c: Context, { x, y, r }: Tree, draw: () => void): void => at(c, x, y, 0, () => { c.scale(r / 4, r / 4); draw(); });

function drawStreets(c: Context, color: string): void {
  c.strokeStyle = color;
  c.lineWidth = 5;
  c.beginPath();
  for (const angle of GATES) { c.moveTo(Math.cos(angle) * 33, Math.sin(angle) * 33); c.lineTo(Math.cos(angle) * 97, Math.sin(angle) * 97); }
  c.rect(-33, -32, 66, 64);
  c.stroke();
}

/**
 * Draws a town around (0, 0) in its own lengths, and returns the buildings it has drawn.
 * It only knows what `item` tells: what the player may not know is not in there, so it cannot be drawn under the paper either.
 */
export function drawTown(c: Context, { item, plan, most, harbour, scale }: Town, look: Look, pictures: TownPictures, bundle: Bundle): string[] {
  const { citadel, wall, moat, port, farm } = bundle.balance.buildings;
  const { buildings, isHidden } = item;
  const work = isHidden ? null : item.work;
  const isFine = scale > FINE_FROM;
  const drawn: string[] = [];
  const has = (id: string) => buildings.includes(id);
  const picture = (id: string): boolean => pictures.draw(c, id, scale);
  /** Draws what stands here or is being built, and tells whether there was anything. */
  const place = (id: string, site: typeof PLAIN_SITE): boolean => {
    if (has(id)) {
      if (picture(id)) drawn.push(id);
      return true;
    }
    if (work !== id) return false;
    drawSite(c, site, () => picture(id));
    return true;
  };
  /** The same for what goes around the town. */
  const ring = (id: string, draw: () => void): void => {
    if (has(id)) {
      draw();
      drawn.push(id);
      return;
    }
    if (work === id) faint(c, HALF_BUILT, draw);
  };

  if (farm !== null && (has(farm) || work === farm)) {
    drawFarm(c, plan, has(farm), isFine, () => picture(farm));
    if (has(farm)) drawn.push(farm);
  }
  drawRoads(c, plan.roads, isFine ? look.roads : look.roads.slice(0, 2));
  if (harbour) at(c, ...harbour.at, harbour.angle, () => place(port, PORT_SITE));
  for (const house of plan.houses.slice(0, houseCount(item.people, most))) drawHouse(c, house, () => picture(look.houseOf(house)));
  for (const tree of plan.trees) drawTree(c, tree, () => picture('tree'));
  ring(moat, () => look.moat(c, plan.bends, isFine));

  // Without a wall the town has no edge. What nobody may see gets no ground or streets either.
  const hasWall = has(wall);
  if (hasWall) shape(c, around(101, plan.bends), look.ground, 0);
  if (!hasWall && !isHidden) drawSoftGround(c);
  if (hasWall || !isHidden) drawStreets(c, look.street);
  if (isHidden) drawVeil(c, plan.bends, hasWall);
  if (!isHidden) {
    if (!place(citadel, CITADEL_SITE)) drawWell(c);
    const lots = lotsOf(bundle);
    LOTS.forEach(({ x, y }, i) => at(c, x, y, 0, () => {
      const id = lots[i];
      if (id === undefined || !place(id, PLAIN_SITE)) picture('lawn');
    }));
  }
  ring(wall, () => look.wall(c, hasWall ? item.wall : 100, plan.bends, isFine));
  return drawn;
}

/** Stands in the middle while there is nothing else. */
function drawWell(c: Context): void {
  disc(c, 1, 1, 4.4, SHADOW, 0);
  disc(c, 0, 0, 4.4, '#a89a7e', 0.5);
  disc(c, 0, 0, 2.5, '#5f7c86', 0.4);
}
