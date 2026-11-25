import { useState } from 'react';

import { formatDb } from '../format';
import { NumberField } from './NumberField';

/**
 * Combine three SNRs that share one signal and one bandwidth.
 * Uncorrelated noise powers add, so the linear SNRs combine as
 * 1/SNR = 1/SNR_th + 1/SNR_q + 1/SNR_j.
 */
interface Terms {
  thermal: number | null;
  quantization: number | null;
  jitter: number | null;
}

const LAB_DEFAULT: Terms = {
  // Lab ADC at −40 dBm into the converter: analog floor −69 dBm,
  // quantization −98.08 dBm, jitter −140.06 dBm, all in 1 MHz.
  thermal: 29,
  quantization: 58.08,
  jitter: 100.06,
};

const EQUAL: Terms = {
  thermal: 60,
  quantization: 60,
  jitter: 60,
};

const ROWS: { key: keyof Terms; label: string }[] = [
  { key: 'thermal', label: 'Thermal (analog)' },
  { key: 'quantization', label: 'Quantization' },
  { key: 'jitter', label: 'Aperture jitter' },
];

/** N/S for an SNR given in dB. This is the reciprocal of the linear SNR. */
function noiseOverSignal(snrDb: number): number {
  return 10 ** (-snrDb / 10);
}

function formatSci(value: number): string {
  if (!Number.isFinite(value)) return '--';
  return value.toExponential(3);
}

function formatShare(fraction: number): string {
  const percent = fraction * 100;
  if (percent > 0 && percent < 0.01) return '< 0.01%';
  return `${percent.toFixed(2)}%`;
}

export function AdcSnrSum() {
  const [terms, setTerms] = useState<Terms>(LAB_DEFAULT);

  const entered = ROWS.flatMap((row) => {
    const snrDb = terms[row.key];
    if (snrDb === null || !Number.isFinite(snrDb)) return [];
    return [{ ...row, snrDb, inv: noiseOverSignal(snrDb) }];
  });
  const invSum = entered.reduce((sum, row) => sum + row.inv, 0);
  const combinedDb = invSum > 0 ? -10 * Math.log10(invSum) : null;
  const worstDb =
    entered.length > 0 ? Math.min(...entered.map((row) => row.snrDb)) : null;
  const worstLabels = entered
    .filter((row) => row.snrDb === worstDb)
    .map((row) => row.label.toLowerCase());

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <h2>
        Evaluate the sum
        <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setTerms(LAB_DEFAULT)}>
            Lab default
          </button>
          <button type="button" onClick={() => setTerms(EQUAL)}>
            Three equal SNRs
          </button>
        </span>
      </h2>
      <p style={{ marginTop: 0 }}>
        Enter each SNR in the same bandwidth, referred to the same signal.
        Leave a box blank to drop that mechanism.
      </p>
      <div className="form-row">
        <NumberField
          label="Thermal SNR"
          help="Signal at the ADC minus the analog noise in B. Rises 1 dB per dB of signal. The lab default is 29 dB (−40 dBm signal, −69 dBm analog floor)."
          value={terms.thermal}
          unit="dB"
          nullable
          onChange={(v) => setTerms((prev) => ({ ...prev, thermal: v }))}
        />
        <NumberField
          label="Quantization SNR"
          help="SNR_fs plus the loading below full scale, plus 10 log10((fs/2)/B). Rises 1 dB per dB of signal. The lab default in 1 MHz is 58.08 dB."
          value={terms.quantization}
          unit="dB"
          nullable
          onChange={(v) => setTerms((prev) => ({ ...prev, quantization: v }))}
        />
        <NumberField
          label="Jitter SNR"
          help="−20 log10(2 π f_IF t_j) plus 10 log10((fs/2)/B). Flat versus signal power. The lab default in 1 MHz is 100.06 dB."
          value={terms.jitter}
          unit="dB"
          nullable
          onChange={(v) => setTerms((prev) => ({ ...prev, jitter: v }))}
        />
      </div>

      {combinedDb === null || worstDb === null ? (
        <p style={{ color: 'var(--fg-dim)', marginBottom: 0 }}>
          Enter at least one SNR.
        </p>
      ) : (
        <>
          <table className="components">
            <thead>
              <tr>
                <th>Term</th>
                <th style={{ textAlign: 'right' }}>SNR (dB)</th>
                <th style={{ textAlign: 'right' }}>10^(−SNR/10)</th>
                <th style={{ textAlign: 'right' }}>Share of the noise</th>
              </tr>
            </thead>
            <tbody>
              {entered.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td style={{ textAlign: 'right' }}>{row.snrDb.toFixed(2)}</td>
                  <td style={{ textAlign: 'right' }}>{formatSci(row.inv)}</td>
                  <td style={{ textAlign: 'right' }}>
                    {formatShare(row.inv / invSum)}
                  </td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>Sum of reciprocals</strong>
                </td>
                <td />
                <td style={{ textAlign: 'right' }}>
                  <strong>{formatSci(invSum)}</strong>
                </td>
                <td />
              </tr>
              <tr>
                <td>
                  <strong>Combined SNR</strong>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <strong>{formatDb(combinedDb, 2)}</strong>
                </td>
                <td style={{ textAlign: 'right' }}>
                  −10 log10({formatSci(invSum)})
                </td>
                <td />
              </tr>
            </tbody>
          </table>
          <p style={{ marginBottom: 0 }}>
            {entered.length === 1
              ? 'One term is entered, so the combined SNR is that term.'
              : worstLabels.length > 1
                ? `The worst terms are tied at ${worstDb.toFixed(2)} dB. Together the noises cost ${(worstDb - combinedDb).toFixed(2)} dB.`
                : `The worst term is ${worstLabels[0]} at ${worstDb.toFixed(2)} dB. The other noises cost ${(worstDb - combinedDb).toFixed(2)} dB.`}
          </p>
        </>
      )}
    </div>
  );
}
