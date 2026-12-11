import { MainMenuItemDefinition } from './menuRegistry';

/**
 * Normalizes Vietnamese text by removing combining diacritical marks,
 * converting đ/Đ -> d, trimming leading/trailing spaces, and lowercasing.
 */
export function normalizeVietnameseSearchText(input: string): string {
  return input
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

/**
 * Filters Main Menu Items by title and description (case-insensitive & diacritic-insensitive)
 * while strictly preserving the prescribed Figma source order without relevance reordering.
 */
export function filterMainMenuItems(
  items: MainMenuItemDefinition[],
  rawQuery: string
): MainMenuItemDefinition[] {
  const normalizedQuery = normalizeVietnameseSearchText(rawQuery);
  if (!normalizedQuery) {
    return items;
  }

  return items.filter((item) => {
    const normalizedTitle = normalizeVietnameseSearchText(item.title);
    const normalizedDescription = normalizeVietnameseSearchText(item.description);
    return (
      normalizedTitle.includes(normalizedQuery) ||
      normalizedDescription.includes(normalizedQuery)
    );
  });
}
