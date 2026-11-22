import { useMemo } from 'react';

import type { ProcessorParams } from '../state/processorStore';
import type { ProcessorResponse } from '../types';
import { Plot, PLOT_COLORS } from './Plot';

const COLOR_DESIRED = '#22c55e';
const COLOR_BLOCKER = '#ef4444';
const COLOR_FLOOR_BEFORE = '#f59e0b';
const COLOR_FLOOR_AFTER = '#38bdf8';
const COLOR_CHANNEL = 'rgba(34, 197, 94, 0.08)';

type Trace = Record<string, unknown>;

/**
 * Baseband view at the processor output.  Noise is drawn as rectangles
 * (density x width) so the IF-to-B narrowing is visible without
 * simulating an FFT.  The floor heights are power densities (dBm/Hz)
 * converted back to dBm per 1 kHz bin so the plot stays in dBm.
 */
export function ProcessorChart({
  result,
  params,
}: {
  result: ProcessorResponse;
  params: ProcessorParams;
}) {
  const { data, layout } = useMemo(() => {
    const bHz = params.bandwidth_hz;
    const wIfHz = result.effective_if_bandwidth_hz;
    // Plot window: show at least the IF bandwidth or both sides of fs_bb/2,
    // whichever is wider.
    const halfSpan = Math.max(0.5 * wIfHz, 0.5 * params.baseband_rate_hz);
    const xMinHz = -halfSpan;
    const xMaxHz = halfSpan;

    // Drawing in dBm per 1 kHz bin lets the viewer read both the
    // rectangle heights and the tone markers on the same axis.
    const binHz = 1000;
    const dBOfBin = 10 * Math.log10(binHz / bHz);
    const dBOfBinIf = 10 * Math.log10(binHz / wIfHz);

    const floorBeforeDbm = result.noise_before_filter_dbm + dBOfBinIf; // per 1 kHz
    const floorAfterDbm = result.noise_after_filter_dbm + dBOfBin; // per 1 kHz

    const xMin = xMinHz / 1e3;
    const xMax = xMaxHz / 1e3;

    const data: Trace[] = [];

    // Before-filter noise rectangle across the IF bandwidth.
    const ifLo = Math.max(xMin, (-0.5 * wIfHz) / 1e3);
    const ifHi = Math.min(xMax, (0.5 * wIfHz) / 1e3);
    data.push({
      type: 'scatter',
      mode: 'lines',
      name: `Noise before digital filter (over ${(wIfHz / 1e6).toFixed(1)} MHz)`,
      x: [ifLo, ifLo, ifHi, ifHi],
      y: [-200, floorBeforeDbm, floorBeforeDbm, -200],
      fill: 'toself',
      line: { color: COLOR_FLOOR_BEFORE, width: 1 },
      fillcolor: 'rgba(245, 158, 11, 0.12)',
      hovertemplate: `${floorBeforeDbm.toFixed(1)} dBm / kHz<extra>before filter</extra>`,
    });

    // After-filter noise rectangle across B.
    const bLo = (-0.5 * bHz) / 1e3;
    const bHi = (0.5 * bHz) / 1e3;
    data.push({
      type: 'scatter',
      mode: 'lines',
      name: `Noise after digital filter (over ${(bHz / 1e3).toFixed(0)} kHz)`,
      x: [bLo, bLo, bHi, bHi],
      y: [-200, floorAfterDbm, floorAfterDbm, -200],
      fill: 'toself',
      line: { color: COLOR_FLOOR_AFTER, width: 1.5 },
      fillcolor: 'rgba(56, 189, 248, 0.22)',
      hovertemplate: `${floorAfterDbm.toFixed(1)} dBm / kHz<extra>after filter</extra>`,
    });

    // Desired tone at baseband.
    data.push({
      type: 'scatter',
      mode: 'markers',
      name: 'Desired tone',
      x: [result.desired_baseband_hz / 1e3],
      y: [params.signal_at_adc_dbm],
      marker: { color: COLOR_DESIRED, size: 12, symbol: 'triangle-up' },
      hovertemplate: `desired: %{y:.1f} dBm @ %{x:.1f} kHz<extra></extra>`,
    });

    // Blocker (before + after).
    if (result.blocker_baseband_hz !== null && params.blocker_power_at_adc_dbm !== null) {
      data.push({
        type: 'scatter',
        mode: 'markers',
        name: 'Blocker at ADC',
        x: [result.blocker_baseband_hz / 1e3],
        y: [params.blocker_power_at_adc_dbm],
        marker: { color: COLOR_BLOCKER, size: 10, symbol: 'diamond-open', line: { color: COLOR_BLOCKER, width: 2 } },
        hovertemplate: `blocker (at ADC): %{y:.1f} dBm @ %{x:.1f} kHz<extra></extra>`,
      });
      if (result.blocker_power_in_filter_dbm !== null) {
        data.push({
          type: 'scatter',
          mode: 'markers',
          name: 'Blocker after filter',
          x: [result.blocker_baseband_hz / 1e3],
          y: [result.blocker_power_in_filter_dbm],
          marker: { color: COLOR_BLOCKER, size: 10, symbol: 'diamond' },
          hovertemplate: `blocker (after filter): %{y:.1f} dBm<extra></extra>`,
        });
      }
    }

    const powers: number[] = [
      params.signal_at_adc_dbm,
      floorAfterDbm,
      floorBeforeDbm,
    ];
    if (params.blocker_power_at_adc_dbm !== null) powers.push(params.blocker_power_at_adc_dbm);
    if (result.blocker_power_in_filter_dbm !== null) powers.push(result.blocker_power_in_filter_dbm);

    const yMax = Math.max(...powers.filter((v) => Number.isFinite(v))) + 10;
    const yMin = Math.min(floorBeforeDbm, floorAfterDbm) - 20;

    // Channel shading over +-B/2.
    const shapes: Record<string, unknown>[] = [
      {
        type: 'rect',
        xref: 'x',
        yref: 'paper',
        x0: bLo,
        x1: bHi,
        y0: 0,
        y1: 1,
        fillcolor: COLOR_CHANNEL,
        line: { color: 'rgba(34, 197, 94, 0.4)', width: 1, dash: 'dot' },
        layer: 'below',
      },
    ];

    const annotations: Record<string, unknown>[] = [
      {
        x: 0,
        y: yMax,
        text: `channel: ${(bHz / 1e3).toFixed(0)} kHz`,
        showarrow: false,
        yanchor: 'top',
        yshift: -4,
        font: { color: COLOR_DESIRED, size: 11 },
      },
    ];
    if (wIfHz > bHz) {
      annotations.push({
        x: 0.5 * ifHi,
        y: yMax,
        text: `IF: ${(wIfHz / 1e6).toFixed(1)} MHz`,
        showarrow: false,
        yanchor: 'top',
        yshift: -22,
        font: { color: COLOR_FLOOR_BEFORE, size: 11 },
      });
    }

    const layout = {
      title: { text: '' },
      height: 420,
      margin: { l: 64, r: 24, t: 36, b: 52 },
      paper_bgcolor: PLOT_COLORS.bg,
      plot_bgcolor: PLOT_COLORS.plotBg,
      font: { color: PLOT_COLORS.fg, size: 12 },
      xaxis: {
        title: { text: 'Baseband frequency (kHz)' },
        range: [xMin, xMax],
        gridcolor: PLOT_COLORS.grid,
        zeroline: true,
        zerolinecolor: PLOT_COLORS.grid,
      },
      yaxis: {
        title: { text: 'Power per kHz (dBm/kHz) or tone power (dBm)' },
        range: [yMin, yMax],
        gridcolor: PLOT_COLORS.grid,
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
  }, [result, params]);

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
