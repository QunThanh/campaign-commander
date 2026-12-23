import { importMockup } from '../helpers/imported.ts';

export default function setup(): void {
  process.env.IMPORTED_PACKS = importMockup();
}
