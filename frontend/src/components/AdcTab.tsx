import type { ReactNode } from 'react';

import { formatDb, formatDbm, formatHz } from '../format';
import type { AdcParams, AdcStore } from '../state/adcStore';
import { LINKED_FIELDS } from '../state/adcStore';
import type { ReceiverStore } from '../state/receiverStore';
import { AdcChart } from './AdcChart';
import { NumberField } from './NumberField';
import { Tooltip } from './Tooltip';
import { WarningList } from './WarningList';

const LINKED_SET: ReadonlySet<string> = new Set(LINKED_FIELDS);

const DOMINANT_LABEL = {
  analog: 'Analog noise (cascade)',
  quantization: 'Quantization',
  jitter: 'Aperture jitter',
} as const;

export function AdcTab({
  store,
  adc,
}: {
  store: ReceiverStore;
  adc: AdcStore;
}) {
  const { state, effective, setParams, setLinked, loadPreset } = adc;
  const p = effective;
  const locked = (field: keyof AdcParams) =>
    state.linked && LINKED_SET.has(field as string);
  const cascadeTotals = store.state.result?.totals ?? null;
  const result = state.result;

  return (
    <div>
      <div className="callout">
        <strong>What the ADC adds.</strong> The converter contributes three
        noise mechanisms the analog cascade does not model: uniform
        quantization noise (spread over fs/2, so only the slice in B
        counts), aperture-jitter phase noise (proportional to the signal
        power and to the analog IF, not the alias), and hard clipping at
        full scale. The analog noise from the cascade is already
        band-limited to B; oversampling does not reduce it.
      </div>

      <div className="panel">
        <h2>
          Scenario
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={() => loadPreset('lab_default')}
              title="14-bit 320 Msps, 200 fs jitter"
            >
              Lab default
            </button>
            <button
              onClick={() => loadPreset('quantization_limited')}
              title="6-bit converter so quantization dominates"
            >
              6-bit
            </button>
            <button
              onClick={() => loadPreset('jitter_limited')}
              title="5 ps aperture jitter makes jitter the limit"
            >
              5 ps jitter
            </button>
            <button
              onClick={() => loadPreset('zone_crossing')}
              title="80 Msps forces the 70-130 MHz IF filter across fs/2"
            >
              80 Msps
            </button>
          </span>
        </h2>
        <div className="form-row">
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85em', margin: 0 }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={state.linked}
              onChange={(e) => setLinked(e.target.checked)}
            />
            Follow the Receiver cascade tab
          </label>
        </div>
        {state.linked && (
          <div style={{ color: 'var(--fg-dim)', fontSize: '0.85em', marginTop: 6 }}>
            Using IF {formatHz(p.if_frequency_hz)}, cascade gain{' '}
            {formatDb(p.cascade_gain_db, 1)}, input noise floor{' '}
            {formatDbm(p.input_noise_floor_dbm, 1)}, bandwidth{' '}
            {p.bandwidth_hz ? `${(p.bandwidth_hz / 1e3).toFixed(0)} kHz` : '--'}, IF
            filter{' '}
            {p.if_filter_min_hz !== null && p.if_filter_max_hz !== null
              ? `${formatHz(p.if_filter_min_hz)} - ${formatHz(p.if_filter_max_hz)}`
              : 'none'}
            . Untick to edit here.
          </div>
        )}
        {!state.linked && cascadeTotals && (
          <div style={{ color: 'var(--fg-dim)', fontSize: '0.85em', marginTop: 6 }}>
            Cascade reference: gain {formatDb(cascadeTotals.gain_db, 1)}, floor{' '}
            {formatDbm(cascadeTotals.noise_floor_dbm, 1)}.
          </div>
        )}
      </div>

      <div className="panel">
        <h2>Analog hand-off</h2>
        <div className="form-row">
          <NumberField
            label="IF frequency"
            help="Last analog-stage IF.  Sets the Nyquist zone, the alias, and the jitter SNR (slew rate goes with f, not with the alias)."
            value={p.if_frequency_hz}
            scale={1e6}
            unit="MHz"
            min={0.000001}
            disabled={locked('if_frequency_hz')}
            onChange={(v) => v !== null && setParams({ if_frequency_hz: v })}
          />
          <NumberField
            label="Cascade gain"
            help="Total gain from the antenna to the ADC input.  Sets the tone power seen by the ADC."
            value={p.cascade_gain_db}
            unit="dB"
            disabled={locked('cascade_gain_db')}
            onChange={(v) => v !== null && setParams({ cascade_gain_db: v })}
          />
          <NumberField
            label="Input noise floor"
            help="Cascaded input-referred noise floor kTB+NF.  Analog noise at the ADC = this + gain."
            value={p.input_noise_floor_dbm}
            unit="dBm"
            disabled={locked('input_noise_floor_dbm')}
            onChange={(v) => v !== null && setParams({ input_noise_floor_dbm: v })}
          />
          <NumberField
            label="Channel bandwidth"
            help="Receiver noise bandwidth B.  Every ADC noise term is reported in this bandwidth."
            value={p.bandwidth_hz}
            scale={1e3}
            unit="kHz"
            min={0.001}
            disabled={locked('bandwidth_hz')}
            onChange={(v) => v !== null && setParams({ bandwidth_hz: v })}
          />
          <NumberField
            label="IF filter min"
            help="Lower edge of the last analog IF filter.  Only used to warn when the passband crosses a multiple of fs/2."
            value={p.if_filter_min_hz}
            scale={1e6}
            unit="MHz (blank = none)"
            nullable
            disabled={locked('if_filter_min_hz')}
            onChange={(v) => setParams({ if_filter_min_hz: v })}
          />
          <NumberField
            label="IF filter max"
            help="Upper edge of the last analog IF filter."
            value={p.if_filter_max_hz}
            scale={1e6}
            unit="MHz (blank = none)"
            nullable
            disabled={locked('if_filter_max_hz')}
            onChange={(v) => setParams({ if_filter_max_hz: v })}
          />
        </div>
      </div>

      <div className="panel">
        <h2>Signal and ADC</h2>
        <div className="form-row">
          <NumberField
            label="Signal at antenna"
            help="Desired signal power at the antenna.  Signal at the ADC = antenna + cascade gain."
            value={p.signal_power_at_antenna_dbm}
            unit="dBm"
            onChange={(v) => v !== null && setParams({ signal_power_at_antenna_dbm: v })}
          />
          <NumberField
            label="Bits"
            help="Converter resolution N.  Full-scale sine SNR = 6.02 N + 1.76 dB over fs/2."
            value={p.bits}
            unit="bits"
            step="1"
            min={1}
            onChange={(v) => v !== null && setParams({ bits: Math.round(v) })}
          />
          <NumberField
            label="Sample rate"
            help="Sampling rate fs.  Oversampling (fs/2 > B) drops white ADC noise in B by 10 log10((fs/2)/B)."
            value={p.sample_rate_hz}
            scale={1e6}
            unit="Msps"
            min={0.001}
            onChange={(v) => v !== null && setParams({ sample_rate_hz: v })}
          />
          <NumberField
            label="Full-scale power"
            help="Full-scale sine power at the ADC input.  +10 dBm is about 2 Vpp into 50 ohm."
            value={p.full_scale_dbm}
            unit="dBm"
            onChange={(v) => v !== null && setParams({ full_scale_dbm: v })}
          />
          <NumberField
            label="Aperture jitter"
            help="Clock aperture jitter t_j (rms).  Jitter SNR in fs/2 = -20 log10(2 pi f_IF t_j)."
            value={p.aperture_jitter_s}
            scale={1e-15}
            unit="fs"
            min={0}
            onChange={(v) => v !== null && setParams({ aperture_jitter_s: v })}
          />
          <NumberField
            label="ADC SFDR (datasheet)"
            help="Spurious-free dynamic range from the ADC datasheet, in dBc.  Optional; used to report the ADC spur level in the channel."
            value={p.adc_sfdr_dbc}
            unit="dBc (blank = unused)"
            nullable
            min={0}
            onChange={(v) => setParams({ adc_sfdr_dbc: v })}
          />
        </div>
      </div>

      {state.error && (
        <div className="warn-item error" style={{ marginBottom: 12 }}>
          <strong>ERROR: </strong>
          {state.error}
        </div>
      )}

      {result ? (
        <>
          <div className="summary-strip" style={{ borderRadius: 8, marginBottom: 12 }}>
            <Metric
              label={<Tooltip label="Signal at ADC">Antenna power + cascade gain.</Tooltip>}
              value={formatDbm(result.signal_at_adc_dbm, 1)}
            />
            <Metric
              label={<Tooltip label="Loading">Signal below full scale (dBFS).</Tooltip>}
              value={`${result.loading_dbfs.toFixed(1)} dBFS`}
            />
            <Metric
              label={<Tooltip label="Nyquist zone">1-based zone of the IF.</Tooltip>}
              value={`${result.nyquist_zone}${result.spectral_inversion ? ' (inverted)' : ''}`}
            />
            <Metric
              label={<Tooltip label="Alias">IF folded into [0, fs/2].</Tooltip>}
              value={formatHz(result.alias_hz)}
            />
            <Metric
              label={<Tooltip label="SNR in channel">Signal minus the power sum of the three noises in B.</Tooltip>}
              value={formatDb(result.snr_in_channel_db, 1)}
            />
            <Metric
              label={<Tooltip label="Dominant">Largest of the three noise terms.</Tooltip>}
              value={DOMINANT_LABEL[result.dominant_noise_term]}
            />
            <Metric label="Status" value={state.loading ? 'Updating...' : 'Up to date'} />
          </div>

          <NoiseStrip result={result} />

          <div className="panel">
            <h2>SNR vs tone power at the ADC</h2>
            <AdcChart result={result} />
            <div className="legend" style={{ marginTop: 8 }}>
              <span>
                <span className="swatch" style={{ background: '#38bdf8' }} />
                Analog (slopes 1 dB/dB)
              </span>
              <span>
                <span className="swatch" style={{ background: '#f59e0b' }} />
                Quantization (slopes 1 dB/dB)
              </span>
              <span>
                <span className="swatch" style={{ background: '#a855f7' }} />
                Jitter (flat; noise scales with signal)
              </span>
              <span>
                <span className="swatch" style={{ background: '#22c55e' }} />
                Combined (power sum)
              </span>
              <span>
                <span className="swatch" style={{ background: '#ef4444' }} />
                Full scale (clipping)
              </span>
            </div>
          </div>

          <div className="panel">
            <h2>Notes</h2>
            <WarningList warnings={result.warnings} />
            {!result.warnings.length && (
              <div style={{ color: 'var(--fg-dim)' }}>No warnings for this setup.</div>
            )}
          </div>
        </>
      ) : (
        <div className="panel">
          {state.loading ? 'Computing ADC response...' : 'Waiting for ADC response...'}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div className="metric">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

function NoiseStrip({ result }: { result: import('../types').AdcResponse }) {
  return (
    <div className="panel">
      <h2>Noise terms in B</h2>
      <table className="component-table" style={{ width: '100%' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left' }}>Term</th>
            <th style={{ textAlign: 'right' }}>Power in B (dBm)</th>
            <th style={{ textAlign: 'left' }}>Notes</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Analog (cascade)</td>
            <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {formatDbm(result.analog_noise_in_channel_dbm, 1)}
            </td>
            <td style={{ color: 'var(--fg-dim)' }}>
              Cascade output floor = input kTB + NF + cascade gain.  Already
              band-limited; oversampling does not change it.
            </td>
          </tr>
          <tr>
            <td>Quantization</td>
            <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {formatDbm(result.quantization_noise_in_channel_dbm, 1)}
            </td>
            <td style={{ color: 'var(--fg-dim)' }}>
              P_fs - (6.02 N + 1.76) - 10 log10((fs/2)/B).  Full-scale SNR =
              {' '}{result.snr_fs_db.toFixed(1)} dB.
            </td>
          </tr>
          <tr>
            <td>Aperture jitter</td>
            <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {formatDbm(result.jitter_noise_in_channel_dbm, 1)}
            </td>
            <td style={{ color: 'var(--fg-dim)' }}>
              Zone SNR {Number.isFinite(result.jitter_snr_zone_db)
                ? `${result.jitter_snr_zone_db.toFixed(1)} dB`
                : '+inf'}{' '}
              at f_IF; scales with signal power.
            </td>
          </tr>
          <tr>
            <td>
              <strong>Combined</strong>
            </td>
            <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              <strong>{formatDbm(result.channel_noise_dbm, 1)}</strong>
            </td>
            <td style={{ color: 'var(--fg-dim)' }}>Power sum of the three.</td>
          </tr>
          {result.adc_spur_in_channel_dbm !== null && (
            <tr>
              <td>ADC spur (datasheet SFDR)</td>
              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {formatDbm(result.adc_spur_in_channel_dbm, 1)}
              </td>
              <td style={{ color: 'var(--fg-dim)' }}>
                signal - SFDR_dBc.  Compare to the channel noise to see which
                limits detection.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
