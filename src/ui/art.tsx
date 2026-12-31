import { createContext, memo, useContext, useEffect, useId, useMemo, useState, type ReactNode, type SVGProps } from 'react';
import type { Box, Bundle, Point } from '../core/packs/types.ts';
import type { OwnFlag } from '../core/state.ts';
import { boxOf, grow, shaped } from '../core/view.ts';
import { mix } from '../render/colors.ts';
import { readSymbol, tint } from '../render/symbols.ts';
import { packSource } from './bridge.ts';
import { ICONS, type IconName } from './icons.ts';
import type { SceneId } from './stops.ts';

// The interface has no decoration of its own era or country: colours, land, flags and soldiers all come from the campaign.

const NIGHT = '#0d1116';
const GOLD = '#e9bd6c';
const METAL = '#27303b';

/** The campaign whose pictures are shown. */
export const BundleContext = createContext<Bundle | null>(null);

/** Colours shared by all pictures, once per page. */
export function Paints() {
  const folds: [number, string, number][] = [[0, '#000', 0.28], [0.16, '#fff', 0.2], [0.36, '#000', 0.2], [0.56, '#fff', 0.16], [0.78, '#000', 0.22], [1, '#fff', 0.1]];
  return (
    <svg className="paints" width="0" height="0" aria-hidden="true">
      <defs>
        <linearGradient id="gold" x2="0" y2="1"><stop stopColor="#fff0c4" /><stop offset=".45" stopColor="#e6b55f" /><stop offset="1" stopColor="#a8702a" /></linearGradient>
        <linearGradient id="folds" x2="1" y2=".18">{folds.map(([at, color, opacity]) => <stop key={at} offset={at} stopColor={color} stopOpacity={opacity} />)}</linearGradient>
      </defs>
    </svg>
  );
}

export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 512 512" aria-hidden="true"><path d={ICONS[name]} /></svg>;

/** Pictures that were read from the packs, or null for those that are not there. They live as long as their campaign is open. */
const opened = new WeakMap<Bundle, Map<string, string | null>>();

/** A picture from the packs, undefined while it is being read. */
function usePicture(key: string, read: (bundle: Bundle) => Promise<string | null>): string | null | undefined {
  const bundle = useContext(BundleContext);
  const [, setCount] = useState(0);
  if (bundle && !opened.has(bundle)) opened.set(bundle, new Map());
  const known = bundle ? opened.get(bundle) : undefined;
  useEffect(() => {
    if (!bundle || !known || known.has(key)) return;
    let isGone = false;
    const open = async () => {
      known.set(key, await read(bundle));
      if (!isGone) setCount((count) => count + 1);
    };
    void open();
    return () => {
      isGone = true;
    };
    // `key` says what `read` reads.
  }, [bundle, key, known]);
  return known?.get(key);
}

interface SymbolProps { kind: 'buildings' | 'units'; id: string; cloth: string; field: string; className?: string; fallback?: ReactNode }

/** A picture of the symbols pack in the given colours. */
export function PackSymbol({ kind, id, cloth, field, className = '', fallback = null }: SymbolProps) {
  const svg = usePicture(`${kind}/${id}`, ({ symbolsDirs, campaign }) => readSymbol(packSource, symbolsDirs, campaign.era, kind, id));
  const source = useMemo(() => (svg ? `data:image/svg+xml,${encodeURIComponent(tint(svg, cloth, field))}` : ''), [cloth, field, svg]);
  if (svg === null) return fallback;
  return <img className={className} alt="" draggable={false} src={source || undefined} />;
}

/** Goes last into a picture that must not move. Rules about motion inside of a picture do not hear what the player has asked for. */
const STILL = '<style>*{animation:none!important}</style></svg>';

/** The picture of an event in the colours of both countries, or nothing when the pack has none. */
export function EventPicture({ scene, ours, theirs }: { scene: SceneId; ours: string; theirs: string }) {
  const svg = usePicture(`events/${scene}`, ({ symbolsDirs, campaign }) => readSymbol(packSource, symbolsDirs, campaign.era, 'events', scene));
  const source = useMemo(() => {
    if (!svg) return '';
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const picture = tint(svg, ours, theirs);
    return `data:image/svg+xml,${encodeURIComponent(isStill ? picture.replace(/<\/svg>\s*$/, STILL) : picture)}`;
  }, [ours, svg, theirs]);
  return source ? <img alt="" draggable={false} data-scene={scene} src={source} /> : null;
}

/** The engines that the era of the campaign breaks walls with. */
export function SiegeIcon() {
  const bundle = useContext(BundleContext);
  if (!bundle) return null;
  return <PackSymbol className="icon" kind="units" id={`${bundle.balance.siegeClass}-${bundle.campaign.era}`} cloth={GOLD} field={METAL} fallback={<Icon name="catapult" />} />;
}

/** Plain designs for countries without a picture of their flag: `dark` and `light` are shades of the colour of the country. */
const DESIGNS: ((dark: string, light: string) => ReactNode)[] = [
  (dark, light) => <><path fill={dark} d="M0 0H90V18H0ZM0 42H90V60H0Z" /><path fill={light} d="M0 18H90V22H0ZM0 38H90V42H0Z" /></>,
  (dark) => <path fill={dark} fillRule="evenodd" d="M0 0H90V60H0ZM10 10V50H80V10Z" />,
  (dark, light) => <><path fill={dark} d="M0 0H30V60H0Z" /><path fill={light} d="M60 0H90V60H60Z" /></>,
  (dark) => <circle fill={dark} cx="45" cy="30" r="17" />,
  (dark, light) => <><path fill={dark} d="M0 60L90 0V60Z" /><path fill={light} d="M0 60L90 0V9L13 60ZM0 60V51L77 0H90Z" /></>,
  (dark) => <path fill={dark} d="M0 21H90V39H0Z" />,
  (dark, light) => <><path fill={dark} d="M45 6L81 30L45 54L9 30Z" /><path fill={light} d="M45 19L62 30L45 41L28 30Z" /></>,
  (dark) => <path fill={dark} d="M0 0H45V30H90V60H45V30H0Z" />,
  (dark, light) => <><path fill={dark} d="M0 0L42 30L0 60Z" /><path fill={light} d="M42 27H90V33H42Z" /></>,
  (dark, light) => <><path fill={dark} d="M0 0H90V30H0Z" /><path fill={light} d="M0 27H90V33H0Z" /></>,
];

const asDataUrl = (bytes: Uint8Array, type: string): Promise<string | null> => new Promise((done) => {
  const reader = new FileReader();
  reader.onload = () => done(typeof reader.result === 'string' ? reader.result : null);
  reader.onerror = () => done(null);
  reader.readAsDataURL(new Blob([new Uint8Array(bytes)], { type }));
});

/** A picture of the packs as it is, by its path. */
async function readImage(path: string | undefined): Promise<string | null> {
  const bytes = path ? await packSource.readBytes(path) : null;
  if (!path || !bytes) return null;
  const kind = path.split('.').at(-1)?.toLowerCase() ?? '';
  return asDataUrl(bytes, `image/${{ svg: 'svg+xml', jpg: 'jpeg' }[kind] ?? kind}`);
}

/** A picture of the stories, such as "backs/village", for use within an svg. */
export function StoryPicture({ name, ...place }: { name: string } & SVGProps<SVGImageElement>) {
  const image = usePicture(`stories/${name}`, ({ stories }) => readImage(stories?.pictures[name]));
  return image ? <image href={image} {...place} /> : null;
}

/** Emblems are drawn on 512 by 512 and stand in the middle of the cloth. */
const EMBLEM_PLACE = `translate(27 12) scale(${36 / 512})`;

/** What the player has put on the cloth. Whatever the kit no longer has is left out. */
function OwnCloth({ color, flag }: { color: string; flag: OwnFlag }) {
  const kit = useContext(BundleContext)?.flagKit;
  const design = kit?.designs.find(({ id }) => id === flag.design);
  const emblem = kit?.emblems.find(({ id }) => id === flag.emblem);
  return (
    <>
      <rect width="90" height="60" fill={color} />
      {design?.d && <path fill={flag.second} fillRule="evenodd" d={design.d} />}
      {emblem && <path fill={flag.ink} fillRule="evenodd" transform={EMBLEM_PLACE} d={emblem.d} />}
    </>
  );
}

/** The flag of a country: its `own`, the picture the campaign brings along, or a plain one in the colour of the country. */
export function Flag({ id, color, index, own }: { id: string; color: string; index: number; own?: OwnFlag | undefined }) {
  const image = usePicture(`flags/${id}`, ({ flags }) => readImage(flags[id]));
  const design = DESIGNS[Math.max(0, index) % DESIGNS.length];
  return (
    <svg className="flag" viewBox="-5 -5 100 70" aria-hidden="true">
      <rect x="-5" y="-5" width="100" height="70" rx="3" fill="#0b0e12" />
      <rect x="-3.5" y="-3.5" width="97" height="67" rx="2" fill="url(#gold)" />
      <rect x="-1" y="-1" width="92" height="62" fill="#0b0e12" />
      {own && <OwnCloth color={color} flag={own} />}
      {!own && image && <image href={image} width="90" height="60" preserveAspectRatio="xMidYMid slice" />}
      {!own && image === null && <><rect width="90" height="60" fill={color} />{design?.(mix(color, '#10151b', 0.62), mix(color, '#ffffff', 0.62))}</>}
      <rect width="90" height="60" fill="url(#folds)" />
    </svg>
  );
}

/** Width of the picture by its height, how much of the map lies around the land, and how much more of it on the left, where the name covers it. */
const LORD_LAND = { shape: 2.27, around: 0.25, left: 0.25 };

/** The land of a lord on the first day in its colour, with what lies around it. */
export const LordLand = memo(function LordLand({ lord, capital }: { lord: string; capital: number }) {
  const bundle = useContext(BundleContext);
  const picture = useMemo(() => {
    if (!bundle) return null;
    const { campaign, map, outlines } = bundle;
    const lands = map.provinces.map(({ id }) => ({ id, rings: outlines[id] ?? [], isOwn: campaign.owners[id] === lord, box: boxOf((outlines[id] ?? []).flat()) }));
    const land = boxOf(lands.flatMap(({ isOwn, rings }) => (isOwn ? rings.flat() : [])));
    if (!land) return null;
    const [x0, y0, x1, y1] = shaped(grow(land, LORD_LAND.around), LORD_LAND.shape);
    const x = x0 - (x1 - x0) * LORD_LAND.left;
    const isSeen = ([left, top, right, bottom]: Box) => right > x && left < x1 && bottom > y0 && top < y1;
    const pathOf = (rings: readonly Point[][]) => rings.map((ring) => `M${ring.map((point) => point.join(' ')).join('L')}Z`).join('');
    return { field: { x, y: y0, width: x1 - x, height: y1 - y0 }, paths: lands.flatMap(({ id, rings, isOwn, box }) => (box && isSeen(box) ? [{ id, isOwn, d: pathOf(rings) }] : [])) };
  }, [bundle, lord]);
  const seat = bundle?.map.provinces[capital];
  if (!bundle || !picture || !seat) return null;
  const { field, paths } = picture;
  const color = bundle.campaign.factions.find(({ id }) => id === lord)?.color ?? bundle.style.unowned;
  return (
    <svg className="land" viewBox={Object.values(field).join(' ')} preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      {paths.map(({ id, isOwn, d }) => <path key={id} d={d} fill={isOwn ? color : '#313c48'} stroke="#141a21" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />)}
      <circle cx={seat.x} cy={seat.y} r={field.width / 85} fill="#fff" stroke="#141a21" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
});

/** Where pictures stand in the top of a panel, on a drawing of 416 by 110. */
const LAND = { x: 258, y: 11, w: 112, h: 86 };

/** The outlines of some provinces, fitted into the picture. Points that would fall on the same spot are left out. */
function landPath(rings: readonly Point[][]): string {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) {
    for (const [x, y] of ring) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  const scale = Math.min(LAND.w / (x1 - x0), LAND.h / (y1 - y0));
  if (!Number.isFinite(scale)) return '';
  const [left, top] = [LAND.x + (LAND.w - (x1 - x0) * scale) / 2, LAND.y + (LAND.h - (y1 - y0) * scale) / 2];
  return rings.map((ring) => {
    const points = ring.map(([x, y]) => `${(left + (x - x0) * scale).toFixed(1)} ${(top + (y - y0) * scale).toFixed(1)}`);
    return `M${points.filter((point, i) => point !== points[i - 1]).join('L')}Z`;
  }).join('');
}

/** The top of a panel: the colour of a country, with its land or its soldiers on the right. */
export function Banner({ color, land, children }: { color: string; land?: readonly number[]; children?: ReactNode }) {
  const bundle = useContext(BundleContext);
  const fade = useId();
  const provinces = land?.join() ?? '';
  const path = useMemo(() => {
    if (!bundle || !provinces) return '';
    return landPath(provinces.split(',').flatMap((index) => bundle.outlines[bundle.map.provinces[Number(index)]?.id ?? ''] ?? []));
  }, [bundle, provinces]);
  return (
    <div className="banner" aria-hidden="true">
      <svg viewBox="0 0 416 110" preserveAspectRatio="xMaxYMid slice">
        <defs>
          <linearGradient id={fade}><stop stopColor={mix(color, NIGHT, 0.86)} /><stop offset=".5" stopColor={mix(color, NIGHT, 0.72)} /><stop offset="1" stopColor={mix(color, NIGHT, 0.42)} /></linearGradient>
        </defs>
        <path fill={`url(#${fade})`} d="M0 0H416V110H0Z" />
        <path fill="#fff" opacity=".045" d="M250 0H416V110H190ZM320 0H416V110H260Z" />
        {path && <path fill={mix(color, NIGHT, 0.08)} stroke={NIGHT} strokeWidth="1.4" strokeLinejoin="round" d={path} />}
      </svg>
      {children}
    </div>
  );
}
