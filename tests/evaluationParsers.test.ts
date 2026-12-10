import { describe, expect, it } from 'vitest';
import { parseAmeMasses, parseAmeRct1, parseAmeRct2 } from '../src/ingest/parseAme.js';
import { parseNubase } from '../src/ingest/parseNubase.js';

// Fixed-width examples from the AMDC ASCII tables.
const mass2026 = [
  '  -1    0    1    1 H          7288.97108    0.00001      0.0      0.0   B-      *                1 007825.03191    0.00001',
  '  44  126   82  208 Pb       -21749.925      0.013     7867.460    0.000 B-  -2878.943    2.014 207 976650.496      0.014',
  '0 59  177  118  295 Og   -a  201302#       637#        7076#       2#    B-      *              295 216107#       684#',
];

describe('AME evaluations', () => {
  it('reads the narrower AME2026 atomic mass columns with extrapolated and missing values', () => {
    const rows = parseAmeMasses('\n'.repeat(36) + mass2026.join('\n'), 2026);

    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      Z: 1, A: 1, beta_decay_energy_keV: null, beta_decay_energy_unc_keV: null,
      atomic_mass_micro_u: 1007825.03191, atomic_mass_unc_micro_u: 0.00001,
    });
    expect(rows[1]).toMatchObject({
      Z: 82, A: 208, mass_excess_keV: -21749.925, mass_excess_unc_keV: 0.013,
      binding_energy_per_A_keV: 7867.46, binding_energy_per_A_unc_keV: 0,
      beta_decay_energy_keV: -2878.943, beta_decay_energy_unc_keV: 2.014,
      atomic_mass_micro_u: 207976650.496, atomic_mass_unc_micro_u: 0.014,
      is_estimated: false,
    });
    expect(rows[2]).toMatchObject({
      Z: 118, A: 295, mass_excess_keV: 201302, mass_excess_unc_keV: 637,
      atomic_mass_micro_u: 295216107, atomic_mass_unc_micro_u: 684, is_estimated: true,
    });
  });

  it('reads all six pairs in each AME2026 reaction table', () => {
    const rct1 = [
      '1 A  elt  Z        S(2n)             S(2p)              Q(a)             Q(2B-)            Q(ep)             Q(B- n)',
      '                   (keV)             (keV)              (keV)            (keV)              (keV)             (keV)',
      '0  3 H    1    8481.80    0.00      *                 *            -13717#   2000#        *                 *',
      ' 208 Pb  82   14105.66    0.11  15393.75    7.61    515.28    0.50  -4279.00    1.31 -12592.67    6.05  -9765.84    2.12',
    ].join('\n');
    const rct2 = ' 208 Pb  82    7367.87    0.05   8007.43    0.67 -12093.27   10.11  11214.75    0.53   6936.40    0.52   6185.03    3.63';

    expect(parseAmeRct1(rct1, 2026)).toMatchObject([
      {
        Z: 1, A: 3, S2n_keV: 8481.8, S2n_unc_keV: 0, S2p_keV: null, Qa_keV: null,
        Q2bm_keV: -13717, Q2bm_unc_keV: 2000, Qep_keV: null, Qbn_keV: null,
      },
      {
        Z: 82, A: 208, S2n_keV: 14105.66, S2n_unc_keV: 0.11, S2p_keV: 15393.75, S2p_unc_keV: 7.61,
        Qa_keV: 515.28, Qa_unc_keV: 0.5, Q2bm_keV: -4279, Q2bm_unc_keV: 1.31,
        Qep_keV: -12592.67, Qep_unc_keV: 6.05, Qbn_keV: -9765.84, Qbn_unc_keV: 2.12,
      },
    ]);
    expect(parseAmeRct2(rct2, 2026)).toMatchObject([{
      Z: 82, A: 208, Sn_keV: 7367.87, Sn_unc_keV: 0.05, Sp_keV: 8007.43, Sp_unc_keV: 0.67,
      Q4bm_keV: -12093.27, Q4bm_unc_keV: 10.11, Qda_keV: 11214.75, Qda_unc_keV: 0.53,
      Qpa_keV: 6936.4, Qpa_unc_keV: 0.52, Qna_keV: 6185.03, Qna_unc_keV: 3.63,
    }]);
  });

  it('retains the AME2020 column widths for callers omitting the edition', () => {
    const mass = '  44  126   82  208 Pb       -21748.519       1.148      7867.4530     0.0055  B-  -2878.3680     2.0127  207 976652.005       1.232';
    const rct1 = ' 208 Pb  82   14105.6489    0.1085  15380.7336   20.4098    516.7129    1.1821  -4279.3119    1.2817 -12550.0444   29.8299  -9765.2826    2.1181';
    const rct2 = ' 208 Pb  82    7367.8686    0.0520   8003.0539    5.4026 -12093.1298   10.1210  11215.5815    0.6210   6936.3383    0.5163   6185.6017    3.6990';

    expect(parseAmeMasses('\n'.repeat(36) + mass)).toMatchObject([{
      mass_excess_keV: -21748.519, binding_energy_per_A_unc_keV: 0.0055,
      atomic_mass_micro_u: 207976652.005, atomic_mass_unc_micro_u: 1.232,
    }]);
    expect(parseAmeRct1(rct1)).toMatchObject([{ Qa_keV: 516.7129, Qa_unc_keV: 1.1821 }]);
    expect(parseAmeRct2(rct2)).toMatchObject([{ Sn_keV: 7367.8686, Sn_unc_keV: 0.052 }]);
  });
});

it('reads NUBASE2026 ground and isomeric states with source units and decay branches', () => {
  const nubase = [
    '# NUBASE2026',
    '099 0430   99Tc   -87329.3        0.4                                 211.5   ky 1.1    9/2+*         17               B-=100',
    '099 0431   99Tc m -87186.6        0.4       142.6836     0.0011         6.0066 h 0.0002 1/2-*         17               IT=99.9963 6;B-=0.0037 6',
  ].join('\n');

  expect(parseNubase(nubase)).toMatchObject([
    { Z: 43, A: 99, isomer_index: 0, half_life: '211.5 ky', decay_modes: 'B-=100' },
    {
      Z: 43, A: 99, isomer_index: 1, half_life: '6.0066 h', excitation_energy_keV: 142.6836,
      half_life_seconds: 6.0066 * 3600, half_life_unc_seconds: 0.0002 * 3600,
      spin_parity: '1/2-*', decay_modes: 'IT=99.9963 6;B-=0.0037 6',
    },
  ]);
});
