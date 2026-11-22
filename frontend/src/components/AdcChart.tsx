import { useMemo } from 'react';

import type { AdcResponse } from '../types';
import { Plot, PLOT_COLORS } from './Plot';

const COLOR_ANALOG = '#38bdf8'; // sky
const COLOR_QUANT = '#f59e0b'; // amber
const COLOR_JITTER = '#a855f7'; // violet
const COLOR_TOTAL = '#22c55e'; // green
const COLOR_FS = '#ef4444'; // red

type Trace = Record<string, unknown>;

export function AdcChart({ result }: { result: AdcResponse }) {
  const { data, layout } = useMemo(() => {
    const curve = result.snr_curve;
    const x = curve.map((p) => p.signal_at_adc_dbm);

    // Trim jitter trace at +inf (user left aperture jitter at 0).
    const finiteJitter = curve
      .map((p) => p.snr_jitter_db)
      .map((v) => (Number.isFinite(v) ? v : null));

    const data: Trace[] = [
      {
        type: 'scatter',
        mode: 'lines',
        name: 'Analog-noise-only SNR',
        x,
        y: curve.map((p) => p.snr_analog_db),
        line: { color: COLOR_ANALOG, width: 1.8, dash: 'dash' },
        hovertemplate: '%{x:.1f} dBm → %{y:.1f} dB<extra>analog</extra>',
      },
      {
        type: 'scatter',
        mode: 'lines',
        name: 'Quantization-only SNR',
        x,
        y: curve.map((p) => p.snr_quantization_db),
        line: { color: COLOR_QUANT, width: 1.8, dash: 'dash' },
        hovertemplate: '%{x:.1f} dBm → %{y:.1f} dB<extra>quantization</extra>',
      },
      {
        type: 'scatter',
        mode: 'lines',
        name: 'Jitter-only SNR',
        x,
        y: finiteJitter,
        line: { color: COLOR_JITTER, width: 1.8, dash: 'dash' },
        connectgaps: false,
        hovertemplate: '%{x:.1f} dBm → %{y:.1f} dB<extra>jitter</extra>',
      },
      {
        type: 'scatter',
        mode: 'lines',
        name: 'Combined SNR',
        x,
        y: curve.map((p) => p.snr_total_db),
        line: { color: COLOR_TOTAL, width: 2.6 },
        hovertemplate: '%{x:.1f} dBm → %{y:.1f} dB<extra>combined</extra>',
      },
      {
        type: 'scatter',
        mode: 'markers',
        name: 'Operating point',
        x: [result.signal_at_adc_dbm],
        y: [result.snr_in_channel_db],
        marker: {
          color: COLOR_TOTAL,
          size: 12,
          symbol: 'circle',
          line: { color: PLOT_COLORS.fg, width: 1 },
        },
        hovertemplate: `signal ${result.signal_at_adc_dbm.toFixed(1)} dBm<br>SNR ${result.snr_in_channel_db.toFixed(1)} dB<extra>operating</extra>`,
      },
    ];

    // Full-scale marker.
    const yMin = Math.min(
      ...curve.map((p) => p.snr_analog_db),
      ...curve.map((p) => p.snr_quantization_db),
      ...curve.map((p) => (Number.isFinite(p.snr_jitter_db) ? p.snr_jitter_db : 0)),
      0,
    ) - 5;
    const yMax = Math.max(
      ...curve.map((p) => p.snr_analog_db),
      ...curve.map((p) => p.snr_quantization_db),
      ...curve.map((p) => (Number.isFinite(p.snr_jitter_db) ? p.snr_jitter_db : 0)),
    ) + 5;

    const fsX = x[x.length - 1];
    const shapes: Record<string, unknown>[] = [
      {
        type: 'line',
        x0: fsX,
        x1: fsX,
        y0: yMin,
        y1: yMax,
        line: { color: COLOR_FS, width: 1.5, dash: 'dot' },
      },
    ];
    const annotations: Record<string, unknown>[] = [
      {
        x: fsX,
        y: yMax,
        text: 'full scale',
        showarrow: false,
        xanchor: 'right',
        yanchor: 'top',
        xshift: -4,
        yshift: -4,
        font: { color: COLOR_FS, size: 11 },
      },
    ];

    const layout = {
      title: { text: '' },
      height: 420,
      margin: { l: 64, r: 24, t: 36, b: 52 },
      paper_bgcolor: PLOT_COLORS.bg,
      plot_bgcolor: PLOT_COLORS.plotBg,
      font: { color: PLOT_COLORS.fg, size: 12 },
      xaxis: {
        title: { text: 'Tone power at ADC input (dBm)' },
        gridcolor: PLOT_COLORS.grid,
        zeroline: false,
      },
      yaxis: {
        title: { text: 'In-channel SNR (dB)' },
        range: [yMin, yMax],
        gridcolor: PLOT_COLORS.grid,
        zeroline: false,
      },
      legend: {
        orientation: 'h',
        y: 1.04,
        yanchor: 'bottom',
        x: 0,
        font: { size: 11 },
      },
      hovermode: 'closest',
      shapes,
      annotations,
    };

    return { data, layout };
  }, [result]);

  return (
    <Plot
      data={data}
      layout={layout}
      config={{ displaylogo: false, responsive: true, modeBarButtonsToRemove: ['lasso2d', 'select2d'] }}
      useResizeHandler
      style={{ width: '100%' }}
    />
  );
}
