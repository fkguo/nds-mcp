/**
 * AME2020 and AME2026 atomic mass table parser.
 *
 * Fixed-width ASCII format.
 * Header: 36 lines (including ruler + column header).
 * Data starts at line 37.
 *
 * The AME2026 distribution retains the AME2020 format description in
 * the file headers, but the data rows use narrower fields.
 *
 * # in place of decimal point → estimated value (is_estimated = 1).
 * * in place of value → not calculable (NULL).
 */

export interface AmeMassRow {
  Z: number;
  A: number;
  N: number;
  element: string;
  mass_excess_keV: number | null;
  mass_excess_unc_keV: number | null;
  binding_energy_per_A_keV: number | null;
  binding_energy_per_A_unc_keV: number | null;
  beta_decay_energy_keV: number | null;
  beta_decay_energy_unc_keV: number | null;
  atomic_mass_micro_u: number | null;
  atomic_mass_unc_micro_u: number | null;
  is_estimated: boolean;
}

const AME_MASS_HEADER_LINES = 36;

export type AmeEdition = 2020 | 2026;

const MASS_COLUMNS = {
  2020: {
    massExcess: [28, 42], massExcessUnc: [42, 54],
    bindingPerA: [54, 67], bindingPerAUnc: [68, 78],
    betaDecay: [81, 94], betaDecayUnc: [94, 105],
    atomicMassInt: [106, 109], atomicMassFrac: [110, 123], atomicMassUnc: [123, 135],
  },
  2026: {
    massExcess: [28, 41], massExcessUnc: [41, 53],
    bindingPerA: [53, 64], bindingPerAUnc: [64, 73],
    betaDecay: [75, 86], betaDecayUnc: [86, 95],
    atomicMassInt: [96, 99], atomicMassFrac: [100, 112], atomicMassUnc: [112, 123],
  },
} as const;

function parseAmeValue(raw: string): { value: number | null; estimated: boolean } {
  const s = raw.trim();
  if (s === '' || s === '*' || s.includes('*')) {
    return { value: null, estimated: false };
  }
  const estimated = s.includes('#');
  const cleaned = s.replace(/#/g, '.');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) {
    return { value: null, estimated };
  }
  return { value: n, estimated };
}

export function parseAmeMasses(content: string, edition: AmeEdition = 2020): AmeMassRow[] {
  const lines = content.split('\n');
  const rows: AmeMassRow[] = [];
  const columns = MASS_COLUMNS[edition];

  for (let i = AME_MASS_HEADER_LINES; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim().length === 0) continue;

    const N = parseInt(line.substring(4, 9).trim(), 10);
    const Z = parseInt(line.substring(9, 14).trim(), 10);
    const A = parseInt(line.substring(14, 19).trim(), 10);
    const element = line.substring(20, 23).trim();

    if (isNaN(Z) || isNaN(A) || isNaN(N)) continue;

    const readValue = ([start, end]: readonly [number, number]) => parseAmeValue(line.substring(start, end));
    const massExcess = readValue(columns.massExcess);
    const massExcessUnc = readValue(columns.massExcessUnc);
    const bePerA = readValue(columns.bindingPerA);
    const bePerAUnc = readValue(columns.bindingPerAUnc);
    const betaDecay = readValue(columns.betaDecay);
    const betaDecayUnc = readValue(columns.betaDecayUnc);

    const [atomicMassIntStart, atomicMassIntEnd] = columns.atomicMassInt;
    const atomicMassIntStr = line.substring(atomicMassIntStart, atomicMassIntEnd).trim();
    const atomicMassFrac = readValue(columns.atomicMassFrac);
    const atomicMassUnc = readValue(columns.atomicMassUnc);

    let atomicMassMicroU: number | null = null;
    if (atomicMassIntStr && atomicMassFrac.value !== null) {
      const intPart = parseInt(atomicMassIntStr, 10);
      if (!isNaN(intPart)) {
        atomicMassMicroU = intPart * 1_000_000 + atomicMassFrac.value;
      }
    }

    const isEstimated = massExcess.estimated || massExcessUnc.estimated ||
      bePerA.estimated || bePerAUnc.estimated ||
      betaDecay.estimated || betaDecayUnc.estimated ||
      atomicMassFrac.estimated || atomicMassUnc.estimated;

    rows.push({
      Z,
      A,
      N,
      element,
      mass_excess_keV: massExcess.value,
      mass_excess_unc_keV: massExcessUnc.value,
      binding_energy_per_A_keV: bePerA.value,
      binding_energy_per_A_unc_keV: bePerAUnc.value,
      beta_decay_energy_keV: betaDecay.value,
      beta_decay_energy_unc_keV: betaDecayUnc.value,
      atomic_mass_micro_u: atomicMassMicroU,
      atomic_mass_unc_micro_u: atomicMassUnc.value,
      is_estimated: isEstimated,
    });
  }

  return rows;
}

/**
 * AME reaction-energy table 1 — S(2n), S(2p), Q(α), Q(2β⁻), Q(εp), Q(β⁻n).
 */

export interface AmeRct1Row {
  Z: number;
  A: number;
  element: string;
  S2n_keV: number | null; S2n_unc_keV: number | null;
  S2p_keV: number | null; S2p_unc_keV: number | null;
  Qa_keV: number | null; Qa_unc_keV: number | null;
  Q2bm_keV: number | null; Q2bm_unc_keV: number | null;
  Qep_keV: number | null; Qep_unc_keV: number | null;
  Qbn_keV: number | null; Qbn_unc_keV: number | null;
}

const RCT_COLUMNS = {
  2020: { valueWidth: 12, uncertaintyWidth: 10 },
  2026: { valueWidth: 10, uncertaintyWidth: 8 },
};

function parseRctLine(line: string, edition: AmeEdition): { A: number; element: string; Z: number; values: Array<{ val: number | null; unc: number | null }> } | null {
  const massNumber = line.substring(1, 4).trim();
  const element = line.substring(5, 8).trim();
  const atomicNumber = line.substring(8, 11).trim();

  if (!/^\d+$/.test(massNumber) || !/^\d+$/.test(atomicNumber) || !element) return null;

  const values: Array<{ val: number | null; unc: number | null }> = [];
  const { valueWidth, uncertaintyWidth } = RCT_COLUMNS[edition];
  let offset = 12;
  for (let j = 0; j < 6; j++) {
    const uncertaintyStart = offset + valueWidth;
    const pairEnd = uncertaintyStart + uncertaintyWidth;
    const valStr = line.substring(offset, uncertaintyStart);
    const uncStr = line.substring(uncertaintyStart, pairEnd);
    const v = parseAmeValue(valStr);
    const u = parseAmeValue(uncStr);
    values.push({ val: v.value, unc: u.value });
    offset = pairEnd;
  }

  return { A: Number(massNumber), element, Z: Number(atomicNumber), values };
}

export function parseAmeRct1(content: string, edition: AmeEdition = 2020): AmeRct1Row[] {
  const lines = content.split('\n');
  const rows: AmeRct1Row[] = [];

  for (const line of lines) {
    const parsed = parseRctLine(line, edition);
    if (!parsed) continue;

    rows.push({
      Z: parsed.Z,
      A: parsed.A,
      element: parsed.element,
      S2n_keV: parsed.values[0]!.val, S2n_unc_keV: parsed.values[0]!.unc,
      S2p_keV: parsed.values[1]!.val, S2p_unc_keV: parsed.values[1]!.unc,
      Qa_keV: parsed.values[2]!.val, Qa_unc_keV: parsed.values[2]!.unc,
      Q2bm_keV: parsed.values[3]!.val, Q2bm_unc_keV: parsed.values[3]!.unc,
      Qep_keV: parsed.values[4]!.val, Qep_unc_keV: parsed.values[4]!.unc,
      Qbn_keV: parsed.values[5]!.val, Qbn_unc_keV: parsed.values[5]!.unc,
    });
  }

  return rows;
}

/**
 * AME reaction-energy table 2 — S(n), S(p), Q(4β⁻), Q(d,α), Q(p,α), Q(n,α).
 */

export interface AmeRct2Row {
  Z: number;
  A: number;
  element: string;
  Sn_keV: number | null; Sn_unc_keV: number | null;
  Sp_keV: number | null; Sp_unc_keV: number | null;
  Q4bm_keV: number | null; Q4bm_unc_keV: number | null;
  Qda_keV: number | null; Qda_unc_keV: number | null;
  Qpa_keV: number | null; Qpa_unc_keV: number | null;
  Qna_keV: number | null; Qna_unc_keV: number | null;
}

export function parseAmeRct2(content: string, edition: AmeEdition = 2020): AmeRct2Row[] {
  const lines = content.split('\n');
  const rows: AmeRct2Row[] = [];

  for (const line of lines) {
    const parsed = parseRctLine(line, edition);
    if (!parsed) continue;

    rows.push({
      Z: parsed.Z,
      A: parsed.A,
      element: parsed.element,
      Sn_keV: parsed.values[0]!.val, Sn_unc_keV: parsed.values[0]!.unc,
      Sp_keV: parsed.values[1]!.val, Sp_unc_keV: parsed.values[1]!.unc,
      Q4bm_keV: parsed.values[2]!.val, Q4bm_unc_keV: parsed.values[2]!.unc,
      Qda_keV: parsed.values[3]!.val, Qda_unc_keV: parsed.values[3]!.unc,
      Qpa_keV: parsed.values[4]!.val, Qpa_unc_keV: parsed.values[4]!.unc,
      Qna_keV: parsed.values[5]!.val, Qna_unc_keV: parsed.values[5]!.unc,
    });
  }

  return rows;
}
