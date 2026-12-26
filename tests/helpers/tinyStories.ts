import type { Files } from './tinyPacks.ts';

const scene = { back: 'lang', figures: [{ id: 'nguoi', x: 800, y: 800, height: 200 }] };
const shared = (id: string, stage: string) => ({
  id, stage, openings: [`Mở đầu ${id}.`], question: `Hỏi ${id}?`, scene,
  options: [
    { id: 'mot', text: 'Một', told: `Bạn chọn một ở ${id}.`, boon: 'kho' },
    { id: 'hai', text: 'Hai', told: `Bạn chọn hai ở ${id}.`, boon: 'trai' },
  ],
});

/** Five stories for the tiny campaign, the second one with a story of its own for the lord "do". */
export const tinyStories = (): any => ({
  stories: [
    { ...shared('cha-me', 'birth'), openings: ['Đêm mưa.', 'Đêm trăng.'] },
    shared('choi', 'childhood'),
    { ...shared('co-lau', 'childhood'), only: ['do'], options: [...shared('co-lau', 'childhood').options, { id: 'co', text: 'Bẻ lau làm cờ', told: 'Bạn bẻ lau làm cờ.', boon: 'kho', note: { kind: 'chronicle', source: 'Sách A' } }] },
    shared('hoc', 'youth'), shared('quan', 'rise'), shared('loan', 'eve'),
  ],
  eve: { scene, text: 'Loạn lạc nổi lên.' },
});
export const tinyHeroes = (): any => ({ heroes: { do: { about: ['Người Đỏ.'], history: ['Mất sớm.'] }, xanh: { about: ['Người Xanh.'], history: ['Sống lâu.'] } }, history: ['Rồi đất nước yên.'] });

/** The tiny packs with stories. */
export function withStories(files: Files, stories = tinyStories(), heroes = tinyHeroes()): Files {
  const campaign = JSON.parse(String(files['campaigns/thu/campaign.json']));
  return {
    ...files,
    'campaigns/thu/campaign.json': JSON.stringify({ ...campaign, stories: 'chuyen' }),
    'stories/chuyen/pack.json': JSON.stringify({ id: 'chuyen', type: 'stories', name: 'Chuyện', format: 1 }),
    'stories/chuyen/stories.json': JSON.stringify(stories), 'stories/chuyen/heroes.json': JSON.stringify(heroes),
    'stories/chuyen/backs/lang.svg': '<svg viewBox="0 0 1 1"/>', 'stories/chuyen/figures/nguoi.svg': '<svg viewBox="0 0 1 1"/>',
  };
}
