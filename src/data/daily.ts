// Daily pick fallback: one title a day, the same for everyone, changing at
// midnight New York time, cycling through the rotation in daily-picks.ts. The
// stats Worker normally decides the day's pick (a Rising pick when a title's
// opens jumped, otherwise this same rotation); see worker/pick.ts.
import { games } from './games';
import { dailyOrder } from './daily-picks';

const onShelf = new Set(games.map((g) => g.slug));
export const dailyPool: string[] = dailyOrder.filter((s) => onShelf.has(s));
