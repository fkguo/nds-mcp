import { invalidParams, McpError, sqlite3JsonQuery, sqlStringLiteral, upstreamError } from '../shared/index.js';

export const AME_VERSIONS = ['AME2026', 'AME2020'] as const;
export const NUBASE_VERSIONS = ['NUBASE2026', 'NUBASE2020'] as const;
export type AmeVersion = typeof AME_VERSIONS[number];
export type NubaseVersion = typeof NUBASE_VERSIONS[number];

const EVALUATIONS = {
  ame_masses: { versions: AME_VERSIONS, metaKey: 'ame_version', archive: 'ame_masses_2020' },
  ame_reactions: { versions: AME_VERSIONS, metaKey: 'ame_version', archive: 'ame_reactions_2020' },
  nubase: { versions: NUBASE_VERSIONS, metaKey: 'nubase_version', archive: 'nubase_2020' },
} as const;

type EvaluationTable = keyof typeof EVALUATIONS;
type EvaluationVersion<T extends EvaluationTable> = (typeof EVALUATIONS)[T]['versions'][number];
type Edition<T extends EvaluationTable> = {
  table: T | (typeof EVALUATIONS)[T]['archive'];
  version: EvaluationVersion<T>;
};

const ARCHIVE_TABLES = Object.values(EVALUATIONS).map(({ archive }) => archive);
const TABLE_NAMES = [...Object.keys(EVALUATIONS), ...ARCHIVE_TABLES].map(sqlStringLiteral).join(', ');
const META_KEYS = [...new Set(Object.values(EVALUATIONS).map(({ metaKey }) => metaKey))].map(sqlStringLiteral).join(', ');

const TABLES_SQL = `
  SELECT name AS key, NULL AS value FROM sqlite_schema
  WHERE type IN ('table', 'view')
    AND name IN (${TABLE_NAMES})`;

async function readEvaluationLayout(dbPath: string): Promise<Map<string, string | null>> {
  const sql = `${TABLES_SQL}
    UNION ALL SELECT key, value FROM nds_meta WHERE key IN (${META_KEYS})`;
  const rows = await sqlite3JsonQuery(dbPath, sql).catch((err: unknown) => {
    if (err instanceof McpError && /no such table: nds_meta\b/.test(String((err.data as { stderr?: string })?.stderr))) {
      return sqlite3JsonQuery(dbPath, TABLES_SQL);
    }
    throw err;
  });
  return new Map((rows as { key: string; value: string | null }[]).map(({ key, value }) => [key, value]));
}

function installedEditions<T extends EvaluationTable>(layout: Map<string, string | null>, table: T): Edition<T>[] {
  const { versions: [latest, legacy], metaKey, archive } = EVALUATIONS[table];
  const hasArchive = ARCHIVE_TABLES.some(name => layout.has(name));
  const current = layout.get(metaKey) ?? (hasArchive ? null : legacy);
  if (!layout.has(table) || (current !== latest && current !== legacy)) return [];

  const editions: Edition<T>[] = [{ table, version: current }];
  if (current === latest && layout.has(archive)) editions.push({ table: archive, version: legacy });
  return editions;
}

export async function listEvaluationEditions(dbPath?: string): Promise<{
  ame_masses: Edition<'ame_masses'>[];
  ame_reactions: Edition<'ame_reactions'>[];
  nubase: Edition<'nubase'>[];
}> {
  const layout = dbPath ? await readEvaluationLayout(dbPath) : new Map<string, string | null>();
  return {
    ame_masses: installedEditions(layout, 'ame_masses'),
    ame_reactions: installedEditions(layout, 'ame_reactions'),
    nubase: installedEditions(layout, 'nubase'),
  };
}

export async function resolveEvaluationTable<T extends EvaluationTable>(
  dbPath: string,
  table: T,
  version?: EvaluationVersion<T>,
): Promise<Edition<T>> {
  const layout = await readEvaluationLayout(dbPath);
  const editions = installedEditions(layout, table);
  if (editions.length === 0) {
    throw upstreamError(`No supported edition installed for ${table}`, {
      installed_version: layout.get(EVALUATIONS[table].metaKey) ?? null,
    });
  }
  const edition = version === undefined ? editions[0] : editions.find(e => e.version === version);
  if (!edition) {
    throw invalidParams(`${version} is not installed for ${table}`, {
      available_versions: editions.map(e => e.version),
    });
  }
  return edition;
}
