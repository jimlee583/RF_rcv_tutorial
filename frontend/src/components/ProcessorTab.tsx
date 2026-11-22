import type { ReactNode } from 'react';

import { formatDb, formatDbm, formatHz } from '../format';
import type { AdcStore } from '../state/adcStore';
import type { ProcessorParams, ProcessorStore } from '../state/processorStore';
import { LINKED_FIELDS } from '../state/processorStore';
import { NumberField } from './NumberField';
import { ProcessorChart } from './ProcessorChart';
import { Tooltip } from './Tooltip';
import { WarningList } from './WarningList';

const LINKED_SET: ReadonlySet<string> = new Set(LINKED_FIELDS);

export function ProcessorTab({
  adc,
  processor,
}: {
  adc: AdcStore;
  processor: ProcessorStore;
}) {
  const { state, effective, setParams, setLinked, loadPreset } = processor;
  const p = effective;
  const locked = (field: keyof ProcessorParams) =>
    state.linked && LINKED_SET.has(field as string);
  const result = state.result;
  const adcResult = adc.state.result;

  return (
    <div>
      <div className="callout">
        <strong>What the digital side does.</strong> A complex NCO tunes
        the desired alias to DC, a brick-wall channel filter of width B
        keeps only the channel, and decimation drops the sample rate to
        fs_bb. The oversampled white noises (quantization, jitter) drop
        by 10 log10((fs/2)/B); the analog noise was already limited to
        the IF filter width, so the filter only trims the extra noise
        between B and W_if. A blocker outside the digital channel is
        knocked down by the filter stopband; a blocker inside it is
        untouched - the IF filter should have caught it.
      </div>

      <div className="panel">
        <h2>
          Scenario
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={() => loadPreset('blocker_rejected')}
              title="Blocker 5 MHz off tune - caught by the digital filter"
            >
              Blocker outside B
            </button>
            <button
              onClick={() => loadPreset('blocker_in_channel')}
              title="Blocker inside +-B/2 - filter does nothing"
            >
              Blocker inside B
            </button>
            <button
              onClick={() => loadPreset('nco_edge')}
              title="NCO mistuned by B/2 so the desired sits on the filter edge"
            >
              NCO on edge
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
            Follow the ADC tab
          </label>
        </div>
        {state.linked && adcResult && (
          <div style={{ color: 'var(--fg-dim)', fontSize: '0.85em', marginTop: 6 }}>
            Using alias {formatHz(adcResult.alias_hz)}
            {adcResult.spectral_inversion ? ' (spectrum inverted)' : ''}, signal
            {' '}{formatDbm(adcResult.signal_at_adc_dbm, 1)}, analog noise{' '}
            {formatDbm(adcResult.analog_noise_in_channel_dbm, 1)} in B,
            quantization {formatDbm(adcResult.quantization_noise_in_channel_dbm, 1)},
            jitter {formatDbm(adcResult.jitter_noise_in_channel_dbm, 1)}. Untick
            to edit here.
          </div>
        )}
        {state.linked && !adcResult && (
          <div style={{ color: 'var(--fg-dim)', fontSize: '0.85em', marginTop: 6 }}>
            Waiting for the ADC tab to produce a result...
          </div>
        )}
      </div>

      <div className="panel">
        <h2>Digital filter and decimation</h2>
        <div className="form-row">
          <NumberField
            label="Channel bandwidth"
            help="Width B of the digital channel filter.  Every noise term is reported in B after the filter."
            value={p.bandwidth_hz}
            scale={1e3}
            unit="kHz"
            min={0.001}
            disabled={locked('bandwidth_hz')}
            onChange={(v) => v !== null && setParams({ bandwidth_hz: v })}
          />
          <NumberField
            label="IF filter width"
            help="Width of the last analog IF filter.  Sets 'before the digital filter' noise and the analog processing gain."
            value={p.if_filter_bandwidth_hz}
            scale={1e6}
            unit="MHz (blank = use B)"
            nullable
            min={0.001}
            disabled={locked('if_filter_bandwidth_hz')}
            onChange={(v) => setParams({ if_filter_bandwidth_hz: v })}
          />
          <NumberField
            label="Output sample rate"
            help="fs_bb after decimation.  Must be greater than B."
            value={p.baseband_rate_hz}
            scale={1e3}
            unit="kHz"
            min={0.001}
            onChange={(v) => v !== null && setParams({ baseband_rate_hz: v })}
          />
          <NumberField
            label="NCO offset"
            help="Digital NCO mistune away from the alias.  0 tunes the desired tone to DC."
            value={p.nco_offset_hz}
            scale={1e3}
            unit="kHz"
            onChange={(v) => v !== null && setParams({ nco_offset_hz: v })}
          />
          <NumberField
            label="Filter stopband rejection"
            help="Illustrative digital filter stopband rejection.  Applied to any blocker outside +-B/2."
            value={p.digital_filter_stopband_rejection_db}
            unit="dB"
            min={0}
            onChange={(v) => v !== null && setParams({ digital_filter_stopband_rejection_db: v })}
          />
        </div>
      </div>

      <div className="panel">
        <h2>Blocker at the ADC input</h2>
        <div className="form-row">
          <NumberField
            label="Blocker offset"
            help="Blocker offset from the desired tone at the ADC input.  Inversion flips the sign at baseband."
            value={p.blocker_offset_hz}
            scale={1e3}
            unit="kHz (blank = no blocker)"
            nullable
            onChange={(v) => setParams({ blocker_offset_hz: v })}
          />
          <NumberField
            label="Blocker power"
            help="Blocker power at the ADC input."
            value={p.blocker_power_at_adc_dbm}
            unit="dBm (blank = no blocker)"
            nullable
            onChange={(v) => setParams({ blocker_power_at_adc_dbm: v })}
          />
        </div>
      </div>

      {!state.linked && (
        <div className="panel">
          <h2>ADC hand-off (edit directly)</h2>
          <div className="form-row">
            <NumberField
              label="Sample rate"
              help="fs"
              value={p.sample_rate_hz}
              scale={1e6}
              unit="Msps"
              min={0.001}
              disabled={locked('sample_rate_hz')}
              onChange={(v) => v !== null && setParams({ sample_rate_hz: v })}
            />
            <NumberField
              label="Alias"
              help="IF folded into [0, fs/2]"
              value={p.alias_hz}
              scale={1e6}
              unit="MHz"
              min={0}
              disabled={locked('alias_hz')}
              onChange={(v) => v !== null && setParams({ alias_hz: v })}
            />
            <NumberField
              label="Signal at ADC"
              value={p.signal_at_adc_dbm}
              help="Desired tone power at the ADC input."
              unit="dBm"
              disabled={locked('signal_at_adc_dbm')}
              onChange={(v) => v !== null && setParams({ signal_at_adc_dbm: v })}
            />
            <NumberField
              label="Analog noise in B"
              value={p.analog_noise_in_channel_dbm}
              help="Cascade output noise floor in B."
              unit="dBm"
              disabled={locked('analog_noise_in_channel_dbm')}
              onChange={(v) => v !== null && setParams({ analog_noise_in_channel_dbm: v })}
            />
            <NumberField
              label="Quantization noise in B"
              value={p.quantization_noise_in_channel_dbm}
              help="From the ADC tab."
              unit="dBm"
              disabled={locked('quantization_noise_in_channel_dbm')}
              onChange={(v) => v !== null && setParams({ quantization_noise_in_channel_dbm: v })}
            />
            <NumberField
              label="Jitter noise in B"
              value={p.jitter_noise_in_channel_dbm}
              help="From the ADC tab."
              unit="dBm"
              disabled={locked('jitter_noise_in_channel_dbm')}
              onChange={(v) => v !== null && setParams({ jitter_noise_in_channel_dbm: v })}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85em', margin: 0 }}>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={p.spectral_inversion}
                disabled={locked('spectral_inversion')}
                onChange={(e) => setParams({ spectral_inversion: e.target.checked })}
              />
              Spectral inversion (even Nyquist zone)
            </label>
          </div>
        </div>
      )}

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
              label={<Tooltip label="SNR before filter">Signal minus total noise over the IF bandwidth.</Tooltip>}
              value={formatDb(result.snr_before_filter_db, 1)}
            />
            <Metric
              label={<Tooltip label="SNR after filter">Signal minus total noise in B.</Tooltip>}
              value={formatDb(result.snr_after_filter_db, 1)}
            />
            <Metric
              label={<Tooltip label="Analog gain">10 log10(W_if / B).</Tooltip>}
              value={`${result.analog_processing_gain_db.toFixed(1)} dB`}
            />
            <Metric
              label={<Tooltip label="Digital gain">10 log10((fs/2) / B) for the oversampled ADC noises.</Tooltip>}
              value={`${result.digital_processing_gain_db.toFixed(1)} dB`}
            />
            <Metric
              label={<Tooltip label="Decimation">fs / fs_bb.</Tooltip>}
              value={`${result.decimation_ratio.toFixed(1)}x`}
            />
            <Metric
              label={<Tooltip label="Blocker">Where the blocker lands relative to the channel.</Tooltip>}
              value={result.blocker_baseband_hz === null ? 'none' : result.blocker_in_channel ? 'in channel' : 'outside B'}
            />
            <Metric label="Status" value={state.loading ? 'Updating...' : 'Up to date'} />
          </div>

          <NoiseTable result={result} />

          <div className="panel">
            <h2>Baseband spectrum</h2>
            <ProcessorChart result={result} params={p} />
            <div className="legend" style={{ marginTop: 8 }}>
              <span>
                <span className="swatch" style={{ background: 'rgba(245, 158, 11, 0.6)' }} />
                Noise floor before digital filter
              </span>
              <span>
                <span className="swatch" style={{ background: 'rgba(56, 189, 248, 0.6)' }} />
                Noise floor after digital filter
              </span>
              <span>
                <span className="swatch" style={{ background: 'rgba(34, 197, 94, 0.4)' }} />
                Digital channel (B)
              </span>
              <span>
                <span className="swatch" style={{ background: '#22c55e' }} />
                Desired tone
              </span>
              <span>
                <span className="swatch" style={{ background: '#ef4444' }} />
                Blocker (open = at ADC, filled = after filter)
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
          {state.loading ? 'Computing processor response...' : 'Waiting for processor response...'}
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

function NoiseTable({ result }: { result: import('../types').ProcessorResponse }) {
  const row = (
    label: string,
    before: number,
    after: number,
    note: string,
  ) => (
    <tr>
      <td>{label}</td>
      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
        {formatDbm(before, 1)}
      </td>
      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
        {formatDbm(after, 1)}
      </td>
      <td style={{ color: 'var(--fg-dim)' }}>{note}</td>
    </tr>
  );
  return (
    <div className="panel">
      <h2>Noise before vs after the digital channel filter</h2>
      <table className="component-table" style={{ width: '100%' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left' }}>Term</th>
            <th style={{ textAlign: 'right' }}>Before (in IF BW)</th>
            <th style={{ textAlign: 'right' }}>After (in B)</th>
            <th style={{ textAlign: 'left' }}>Notes</th>
          </tr>
        </thead>
        <tbody>
          {row(
            'Analog (cascade)',
            result.analog_noise_before_filter_dbm,
            result.analog_noise_after_filter_dbm,
            'Density unchanged; the digital filter removes the piece between B and W_if.',
          )}
          {row(
            'Quantization',
            result.quant_noise_before_filter_dbm,
            result.quant_noise_after_filter_dbm,
            'Same density as inside the IF; the oversampling benefit is already in the "after" column.',
          )}
          {row(
            'Jitter',
            result.jitter_noise_before_filter_dbm,
            result.jitter_noise_after_filter_dbm,
            'White over fs/2; the filter keeps only the B slice.',
          )}
          {row(
            'Combined',
            result.noise_before_filter_dbm,
            result.noise_after_filter_dbm,
            'Power sum of the three terms.',
          )}
          {result.blocker_power_in_filter_dbm !== null && (
            <tr>
              <td>Blocker</td>
              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                --
              </td>
              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {formatDbm(result.blocker_power_in_filter_dbm, 1)}
              </td>
              <td style={{ color: 'var(--fg-dim)' }}>
                {result.blocker_in_channel
                  ? 'Inside +-B/2: the digital filter does not touch it.'
                  : 'Outside B: knocked down by the filter stopband.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
