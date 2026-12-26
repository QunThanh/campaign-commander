import { useContext } from 'react';
import type { Figure, SceneParts } from '../core/packs/stories.ts';
import { BundleContext, StoryPicture } from './art.tsx';

const FIELD = { width: 1600, height: 900 };
/** Wide enough for every figure: the picture keeps its shape and stands in the middle of it. */
const ROOM = 4000;

const Standing = ({ id, x, y, height, isTurned }: Figure) => (
  <g transform={`translate(${x} ${y})${isTurned ? ' scale(-1 1)' : ''}`}>
    <StoryPicture name={`figures/${id}`} x={-ROOM / 2} y={-height} width={ROOM} height={height} preserveAspectRatio="xMidYMax meet" />
  </g>
);

/** Where only the middle of the picture is seen, the figures move together around a point on the ground, so that nobody is cut off. */
const NARROW = 'translate(775 810) scale(.64) translate(-800 -810)';

/** The picture of a story: one of its own when the pack has it, otherwise figures in front of a back. `isNarrow` when it is shown higher than wide. */
export function Scene({ id, parts, isNarrow = false }: { id: string; parts: SceneParts; isNarrow?: boolean }) {
  const pictures = useContext(BundleContext)?.stories?.pictures ?? {};
  const own = `scenes/${id}`;
  return (
    <svg className="scene" viewBox={`0 0 ${FIELD.width} ${FIELD.height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {pictures[own] && <StoryPicture name={own} {...FIELD} preserveAspectRatio="xMidYMid slice" />}
      {!pictures[own] && <StoryPicture name={`backs/${parts.back}`} {...FIELD} preserveAspectRatio="xMidYMid slice" />}
      {!pictures[own] && <g transform={isNarrow ? NARROW : undefined}>{parts.figures.map((figure, i) => <Standing key={i} {...figure} />)}</g>}
    </svg>
  );
}
