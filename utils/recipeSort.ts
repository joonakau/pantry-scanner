export type SortOption = 'match' | 'fastest' | 'slowest' | 'alpha_fi' | 'popular';

export const SORT_OPTIONS: { key: SortOption; label: string }[] = [
  { key: 'match', label: 'Osumat' },
  { key: 'fastest', label: 'Nopein' },
  { key: 'slowest', label: 'Hitaampi' },
  { key: 'alpha_fi', label: 'A–Ö' },
  { key: 'popular', label: 'Suosituimmat' },
];

export function getRecipeMinutes(recipe: any): number | null {
  const candidates = [
    recipe?.total_time,
    recipe?.cooking_time,
    recipe?.cook_time,
    recipe?.prep_time,
    recipe?.prep_minutes,
    recipe?.duration_minutes,
  ];
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
    if (typeof val === 'string' && val.trim()) {
      const parsed = Number(val.replace(/[^\d.]/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return null;
}

export function getMatchScore(recipe: any, activeTags: string[]): number {
  if (!activeTags.length) return 0;
  const tagSet = new Set(activeTags.map((t) => t.toLowerCase()));
  const hero = Array.isArray(recipe?.hero_ingredients) ? recipe.hero_ingredients : [];
  const all = Array.isArray(recipe?.all_ingredients) ? recipe.all_ingredients : [];

  let score = 0;
  for (const item of hero) {
    if (tagSet.has(String(item).toLowerCase())) score += 2;
  }
  for (const item of all) {
    if (tagSet.has(String(item).toLowerCase())) score += 1;
  }
  return score;
}

export function sortRecipes(recipes: any[], sortBy: SortOption, activeTags: string[] = []) {
  const copy = [...recipes];

  copy.sort((a, b) => {
    if (sortBy === 'fastest') {
      const aMin = getRecipeMinutes(a);
      const bMin = getRecipeMinutes(b);
      if (aMin === null && bMin === null) return 0;
      if (aMin === null) return 1;
      if (bMin === null) return -1;
      return aMin - bMin;
    }

    if (sortBy === 'slowest') {
      const aMin = getRecipeMinutes(a);
      const bMin = getRecipeMinutes(b);
      if (aMin === null && bMin === null) return 0;
      if (aMin === null) return 1;
      if (bMin === null) return -1;
      return bMin - aMin;
    }

    if (sortBy === 'alpha_fi') {
      const titleA = String(a?.title ?? a?.name ?? '');
      const titleB = String(b?.title ?? b?.name ?? '');
      return titleA.localeCompare(titleB, 'fi', { sensitivity: 'base' });
    }

    if (sortBy === 'popular') {
      const popA = Number(a?.virality_score ?? 0);
      const popB = Number(b?.virality_score ?? 0);
      return popB - popA;
    }

    const matchDiff = getMatchScore(b, activeTags) - getMatchScore(a, activeTags);
    if (matchDiff !== 0) return matchDiff;
    return Number(b?.virality_score ?? 0) - Number(a?.virality_score ?? 0);
  });

  return copy;
}
