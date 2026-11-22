// Processor tab state.  Follows the ADC tab's result (sample rate,
// alias, inversion, the three noise terms, signal at ADC) and the
// cascade channel bandwidth and IF filter width.  The scenario is a
// desired tone plus an optional blocker at an offset.

import { useCallback, useEffect, useMemo, useReducer } from 'react';

import { api } from '../api';
import type {
  AdcResponse,
  CascadeResponse,
  FilterComponent,
  ProcessorRequest,
  ProcessorResponse,
  ReceiverConfig,
} from '../types';

export type ProcessorParams = ProcessorRequest;

/** Defaults that match the lab's 320 Msps / 100 MHz IF / 1 MHz B scenario. */
export const DEFAULT_PARAMS: ProcessorParams = {
  sample_rate_hz: 320e6,
  alias_hz: 100e6,
  spectral_inversion: false,
  analog_noise_in_channel_dbm: -69.0,
  quantization_noise_in_channel_dbm: -98.0,
  jitter_noise_in_channel_dbm: -120.0,
  signal_at_adc_dbm: -40.0,
  bandwidth_hz: 1e6,
  if_filter_bandwidth_hz: 60e6,
  nco_offset_hz: 0.0,
  blocker_offset_hz: 5e6,
  blocker_power_at_adc_dbm: -30.0,
  digital_filter_stopband_rejection_db: 60.0,
  baseband_rate_hz: 4e6,
};

/** Fields that follow the ADC and the cascade when linked. */
export const LINKED_FIELDS = [
  'sample_rate_hz',
  'alias_hz',
  'spectral_inversion',
  'analog_noise_in_channel_dbm',
  'quantization_noise_in_channel_dbm',
  'jitter_noise_in_channel_dbm',
  'signal_at_adc_dbm',
  'bandwidth_hz',
  'if_filter_bandwidth_hz',
] as const satisfies readonly (keyof ProcessorParams)[];

export type LinkedField = (typeof LINKED_FIELDS)[number];

export type ProcessorPreset =
  | 'blocker_rejected'
  | 'blocker_in_channel'
  | 'nco_edge';

interface State {
  params: ProcessorParams;
  linked: boolean;
  result: ProcessorResponse | null;
  loading: boolean;
  error: string | null;
}

type Action =
  | { type: 'SET_PARAMS'; patch: Partial<ProcessorParams> }
  | { type: 'SET_LINKED'; linked: boolean; snapshot: Partial<ProcessorParams> }
  | { type: 'LOAD_PRESET'; preset: ProcessorPreset }
  | { type: 'FETCH_START' }
  | { type: 'FETCH_SUCCESS'; result: ProcessorResponse }
  | { type: 'FETCH_ERROR'; error: string };

const initial: State = {
  params: DEFAULT_PARAMS,
  linked: true,
  result: null,
  loading: false,
  error: null,
};

function applyPreset(params: ProcessorParams, preset: ProcessorPreset): ProcessorParams {
  switch (preset) {
    case 'blocker_rejected':
      return {
        ...params,
        blocker_offset_hz: 5e6,
        blocker_power_at_adc_dbm: -30,
        nco_offset_hz: 0,
      };
    case 'blocker_in_channel':
      // Blocker inside +-B/2 - the digital filter does nothing.
      return {
        ...params,
        blocker_offset_hz: Math.max(100e3, 0.1 * params.bandwidth_hz),
        blocker_power_at_adc_dbm: -40,
        nco_offset_hz: 0,
      };
    case 'nco_edge':
      // NCO mistuned by B/2 so the desired sits on the channel edge.
      return {
        ...params,
        blocker_offset_hz: null,
        blocker_power_at_adc_dbm: null,
        nco_offset_hz: 0.5 * params.bandwidth_hz,
      };
  }
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'SET_PARAMS':
      return { ...state, params: { ...state.params, ...action.patch } };
    case 'SET_LINKED':
      return {
        ...state,
        linked: action.linked,
        params: { ...state.params, ...action.snapshot },
      };
    case 'LOAD_PRESET':
      return { ...state, params: applyPreset(state.params, action.preset) };
    case 'FETCH_START':
      return { ...state, loading: true, error: null };
    case 'FETCH_SUCCESS':
      return { ...state, loading: false, result: action.result };
    case 'FETCH_ERROR':
      return { ...state, loading: false, error: action.error };
    default:
      return state;
  }
}

export function deriveFromAdc(
  config: ReceiverConfig | null,
  cascadeResult: CascadeResponse | null,
  adcResult: AdcResponse | null,
): Partial<Pick<ProcessorParams, LinkedField>> {
  const out: Partial<Pick<ProcessorParams, LinkedField>> = {};
  if (adcResult) {
    out.alias_hz = adcResult.alias_hz;
    out.spectral_inversion = adcResult.spectral_inversion;
    out.analog_noise_in_channel_dbm = adcResult.analog_noise_in_channel_dbm;
    out.quantization_noise_in_channel_dbm =
      adcResult.quantization_noise_in_channel_dbm;
    out.jitter_noise_in_channel_dbm = adcResult.jitter_noise_in_channel_dbm;
    out.signal_at_adc_dbm = adcResult.signal_at_adc_dbm;
  }
  if (cascadeResult) {
    out.bandwidth_hz = cascadeResult.totals.bandwidth_hz;
  }
  if (config) {
    const filters = config.components.filter(
      (c): c is FilterComponent => c.type === 'filter',
    );
    const ifFilter = filters[filters.length - 1];
    if (
      ifFilter &&
      ifFilter.passband_min_hz !== null &&
      ifFilter.passband_max_hz !== null
    ) {
      out.if_filter_bandwidth_hz =
        ifFilter.passband_max_hz - ifFilter.passband_min_hz;
    } else {
      out.if_filter_bandwidth_hz = null;
    }
  }
  return out;
}

export interface ProcessorStore {
  state: State;
  effective: ProcessorParams;
  setParams: (patch: Partial<ProcessorParams>) => void;
  setLinked: (linked: boolean) => void;
  loadPreset: (preset: ProcessorPreset) => void;
}

export function useProcessorStore(
  config: ReceiverConfig | null,
  cascadeResult: CascadeResponse | null,
  adcResult: AdcResponse | null,
  adcSampleRateHz: number,
): ProcessorStore {
  const [state, dispatch] = useReducer(reducer, initial);

  // Sample rate comes from the ADC *parameters* (not the response, since
  // the response does not echo fs).  Pulled out separately so changes to
  // fs flow through immediately.
  const derived = useMemo(
    () => ({
      ...deriveFromAdc(config, cascadeResult, adcResult),
      sample_rate_hz: adcSampleRateHz,
    }),
    [config, cascadeResult, adcResult, adcSampleRateHz],
  );

  const effective = useMemo<ProcessorParams>(
    () => (state.linked ? { ...state.params, ...derived } : state.params),
    [state.params, state.linked, derived],
  );

  useEffect(() => {
    if (state.linked && !adcResult) return;
    const handle = setTimeout(async () => {
      dispatch({ type: 'FETCH_START' });
      try {
        const result = await api.processor(effective);
        dispatch({ type: 'FETCH_SUCCESS', result });
      } catch (err) {
        dispatch({ type: 'FETCH_ERROR', error: (err as Error).message });
      }
    }, 150);
    return () => clearTimeout(handle);
  }, [effective, state.linked, adcResult]);

  const setLinked = useCallback(
    (linked: boolean) => {
      dispatch({ type: 'SET_LINKED', linked, snapshot: linked ? {} : derived });
    },
    [derived],
  );

  return {
    state,
    effective,
    setParams: useCallback((patch) => dispatch({ type: 'SET_PARAMS', patch }), []),
    setLinked,
    loadPreset: useCallback(
      (preset) => dispatch({ type: 'LOAD_PRESET', preset }),
      [],
    ),
  };
}
