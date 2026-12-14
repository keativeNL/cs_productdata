/** Exacte headers van de PIM-export. Niet hernoemen: de export schrijft dezelfde headers terug. */
export const COL = {
  id: '<ID>',
  geblokkeerd: 'Geblokkeerd',
  inactief: 'Inactief',
  model: 'Model',
  active: 'Cloudsuite Variant Active',
  attributen: 'Cloudsuite Variant Attributen',
  filters: 'Cloudsuite Variant Filters',
  groupBy: 'Cloudsuite Variant Group by',
  naam: 'Cloudsuite Variant Naam',
  uniqueSearch: 'Cloudsuite Variant Unique Search',
  prijs: 'Huidige Artikelprijs Verkoop',
} as const;

export const STANDARD_HEADERS: string[] = Object.values(COL);
export const REQUIRED_HEADERS: string[] = [COL.id, COL.model];

/** Variantvelden die bij "lege variantvelden" (D2b) samen leeg zijn. */
export const VARIANT_CORE = [COL.active, COL.attributen, COL.groupBy] as const;

/** Variantvelden die bij D2b-optie "overnemen van meerderheid" gekopieerd worden. */
export const VARIANT_FIELDS = [COL.active, COL.attributen, COL.filters, COL.groupBy, COL.naam, COL.uniqueSearch] as const;

export const GROUP_BY_VARIANT = 'group_by_variant';
export const GROUP_BY_ATTRIBUTES = 'group_by_attributes';
