import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { handleToolCall } from '../src/tools/dispatcher.js';
import { getTools } from '../src/tools/registry.js';

const fixture = path.resolve(__dirname, '..', 'fixtures', 'sample.sqlite');
const pb = { Z: 82, A: 208 };

async function call(tool: string, args: Record<string, unknown>, fails = false) {
  const result = await handleToolCall(tool, args);
  expect(result.isError ?? false).toBe(fails);
  return JSON.parse(result.content[0]!.text);
}

describe('evaluated data editions', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nds-editions-'));
  const dual = path.join(tempDir, 'dual.sqlite');
  const unlabelled = path.join(tempDir, 'unlabelled.sqlite');

  beforeAll(() => {
    fs.copyFileSync(fixture, dual);
    fs.copyFileSync(fixture, unlabelled);
    execFileSync('sqlite3', [unlabelled, 'DROP TABLE nds_meta;']);
    execFileSync('sqlite3', [dual, `
      CREATE TABLE ame_masses_2020 AS SELECT * FROM ame_masses;
      CREATE TABLE ame_reactions_2020 AS SELECT * FROM ame_reactions;
      CREATE TABLE nubase_2020 AS SELECT * FROM nubase;
      UPDATE nds_meta SET value='AME2026' WHERE key='ame_version';
      UPDATE nds_meta SET value='NUBASE2026' WHERE key='nubase_version';
      UPDATE ame_masses SET mass_excess_keV=-21700 WHERE Z=82 AND A=208;
      UPDATE ame_reactions SET S2n_keV=14000, Qa_keV=510 WHERE Z=82 AND A=208;
      UPDATE nubase SET mass_excess_keV=-21700 WHERE Z=82 AND A=208 AND isomer_index=0;
      DELETE FROM ame_masses WHERE Z=92 AND A=238;
    `]);
  });

  afterEach(() => vi.unstubAllEnvs());
  afterAll(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  it.each([
    ['nds_get_mass', pb, 'mass_excess_keV', -21700, -21748.519],
    ['nds_get_separation_energy', { ...pb, type: 'S2n' }, 'value_keV', 14000, 14105.6489],
    ['nds_get_q_value', { ...pb, type: 'Qa' }, 'value_keV', 510, 516.7129],
  ] as const)('%s routes data by AME edition', async (tool, args, field, latest, legacy) => {
    vi.stubEnv('NDS_DB_PATH', dual);
    expect(await call(tool, args)).toMatchObject({ source: 'AME2026', [field]: latest });
    expect(await call(tool, { ...args, version: 'AME2026' })).toMatchObject({ source: 'AME2026', [field]: latest });
    expect(await call(tool, { ...args, version: 'AME2020' })).toMatchObject({ source: 'AME2020', [field]: legacy });
  });

  it.each([
    ['nds_get_decay', pb],
    ['nds_find_nuclide', pb],
    ['nds_find_nuclide', { element: 'Pb' }],
    ['nds_find_nuclide', { Z: 82 }],
    ['nds_find_nuclide', { A: 208 }],
    ['nds_search', { property: 'mass_excess_keV', min: -21800, max: -21600, Z_min: 82, Z_max: 82 }],
  ] as const)('%s returns the selected NUBASE data for %j', async (tool, args) => {
    vi.stubEnv('NDS_DB_PATH', dual);
    const ground = (row: { Z: number; A: number; isomer_index: number }) => row.Z === 82 && row.A === 208 && row.isomer_index === 0;
    for (const [version, expected] of [[undefined, -21700], ['NUBASE2026', -21700], ['NUBASE2020', -21748.5]] as const) {
      const rows = await call(tool, { ...args, ...(version === undefined ? {} : { version }) });
      expect(rows.find(ground)).toMatchObject({ source: version ?? 'NUBASE2026', mass_excess_keV: expected });
    }
  });

  it('keeps legacy databases queryable and reports unavailable editions', async () => {
    vi.stubEnv('NDS_DB_PATH', fixture);
    expect(await call('nds_get_mass', pb)).toMatchObject({ source: 'AME2020' });
    expect(await call('nds_get_mass', { ...pb, version: 'AME2020' })).toMatchObject({ source: 'AME2020' });
    expect(await call('nds_get_decay', pb)).toMatchObject([{ source: 'NUBASE2020' }, { source: 'NUBASE2020' }]);
    expect(await call('nds_get_mass', { ...pb, version: 'AME2026' }, true)).toMatchObject({
      error: { code: 'INVALID_PARAMS', data: { available_versions: ['AME2020'] } },
    });
    expect(await call('nds_get_decay', { ...pb, version: 'NUBASE2026' }, true)).toMatchObject({
      error: { code: 'INVALID_PARAMS', data: { available_versions: ['NUBASE2020'] } },
    });
    vi.stubEnv('NDS_DB_PATH', unlabelled);
    expect(await call('nds_get_mass', pb)).toMatchObject({ source: 'AME2020' });
  });

  it('returns an edition-specific miss without substituting rows', async () => {
    vi.stubEnv('NDS_DB_PATH', dual);
    const u = { Z: 92, A: 238 };
    expect(await call('nds_get_mass', u, true)).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(await call('nds_get_mass', { ...u, version: 'AME2020' })).toMatchObject({ source: 'AME2020' });
  });

  it('requires edition metadata when the database contains archive tables', async () => {
    const missingVersion = path.join(tempDir, 'missing-version.sqlite');
    fs.copyFileSync(dual, missingVersion);
    execFileSync('sqlite3', [missingVersion, "DELETE FROM nds_meta WHERE key='ame_version';"]);
    vi.stubEnv('NDS_DB_PATH', missingVersion);
    expect(await call('nds_get_mass', pb, true)).toMatchObject({
      error: { code: 'UPSTREAM_ERROR', message: 'No supported edition installed for ame_masses' },
    });
    expect(await call('nds_get_decay', pb)).toMatchObject([{ source: 'NUBASE2026' }, { source: 'NUBASE2026' }]);
  });

  it('exposes edition selectors and the available archive table', async () => {
    vi.stubEnv('NDS_DB_PATH', dual);
    const schemas = Object.fromEntries(getTools('standard').map(tool => [tool.name, tool.inputSchema]));
    expect(schemas.nds_get_mass).toMatchObject({ properties: { version: { enum: ['AME2026', 'AME2020'] } } });
    expect(schemas.nds_get_decay).toMatchObject({ properties: { version: { enum: ['NUBASE2026', 'NUBASE2020'] } } });
    const catalog = await call('nds_catalog', {});
    expect(catalog.quantities).toContainEqual(expect.objectContaining({
      quantity_id: 'atomic_mass',
      default_version: 'AME2026',
      available_versions: ['AME2026', 'AME2020'],
      primary_tables: ['ame_masses', 'ame_masses_2020'],
    }));
    const rows = await call('nds_query', { library: 'nds', table: 'ame_masses_2020', where: { eq: pb }, limit: 1 });
    expect(rows.rows).toMatchObject([{ mass_excess_keV: -21748.519 }]);
  });
});
