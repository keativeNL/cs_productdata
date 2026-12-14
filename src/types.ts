export interface SourceData {
  headers: string[];
  /** Ruwe celwaarden, in de kolomvolgorde van `headers`. Alles is tekst. */
  rows: string[][];
  colIndex: Record<string, number>;
  fileName?: string;
  exportDate?: string;
  /** Optionele extra kolommen die herkend zijn (§6.1). */
  extraCols: { parent?: string; erp?: string; klant?: string; name?: string };
  warnings: string[];
  /** Herkend scheidingsteken van de bron (voor de CSV-export). */
  delimiter?: string;
}

export interface PositionError {
  position: number;
  key?: string;
  message: string;
}

export interface ParsedCause {
  groupBy?: { values: string[]; messages: string[] };
  name?: string[];
  overrule?: string[];
  attributes?: { positions: number; errors: PositionError[] };
  products?: { positions: number; errors: PositionError[] };
  unknown: Record<string, unknown>;
  jsonError?: string;
}

export interface LogEntry {
  /** Uniek binnen de log (regelnummer, 1-based). */
  line: number;
  variant: string;
  variantRaw: string;
  encodingFixed: boolean;
  causeRaw: string;
  cause: ParsedCause;
}

export type MatchKind = 'exact' | 'leadingZero' | 'caseInsensitive' | 'none';

export interface MatchResult {
  kind: MatchKind;
  /** De Model-waarde zoals die in de bron staat. */
  model?: string;
  rows: number[];
}

export type ActieBij = 'PIM-data' | 'Integratie' | 'Cloudsuite' | 'Productfeed' | 'Controleren';
export type Ernst = 'fout' | 'waarschuwing' | 'info';

export type FindingType =
  | 'D1'
  | 'D2'
  | 'D3'
  | 'D4'
  | 'D5'
  | 'D6'
  | 'D7-active'
  | 'D7-leadingZero'
  | 'D7-specialChars'
  | 'D7-whitespace'
  | 'caseMatch'
  | 'noMatch'
  | 'unknown';

export interface Finding {
  type: FindingType;
  ernst: Ernst;
  titel: string;
  uitleg: string;
  actieBij: ActieBij;
  itemIds: string[];
  /** Detector-specifieke gegevens voor de detailweergave. */
  data?: Record<string, unknown>;
}

export interface Cluster {
  label: string;
  groupBy: string;
  attributes: string;
  rows: number[];
  prefixes: Record<string, number>;
}

export type SharedLevel = 'zeker' | 'waarschijnlijk' | null;

export interface SharedModelResult {
  level: SharedLevel;
  reason: string;
  /** Clusters waarop gesplitst wordt (bij `zeker` op prefix/parent, anders op Group by + Attributen). */
  clusters: Cluster[];
  /** Rijen zonder variantvelden (Active, Attributen, Group by leeg). */
  emptyRows: number[];
}

export interface MissingProduct {
  key: string;
  position: number;
  inSource: boolean;
  inModel: boolean;
  geblokkeerd?: string;
  inactief?: string;
  active?: string;
  model?: string;
  status: string;
}

export type ErrorKind = 'Group_by' | 'Naam' | 'Overrule' | 'Attribuut' | 'Producten' | 'Onbekend';

export interface Analysis {
  /** Stabiele sleutel voor UI-status: de Model-waarde (of de log-variant als er geen match is). */
  key: string;
  entry: LogEntry;
  match: MatchResult;
  findings: Finding[];
  errorKinds: ErrorKind[];
  actieBij: ActieBij[];
  shared: SharedModelResult;
  missing: MissingProduct[];
}

export interface AttributeMapEntry {
  fix: string | null;
  reden: string;
  actieBij?: ActieBij;
}
export type AttributeMap = Record<string, AttributeMapEntry>;
