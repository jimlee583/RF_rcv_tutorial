// ADC tab state.  Lives above the tabs so the converter settings
// survive tab switches.  "Linked" mode overlays the analog hand-off
// (IF, cascade gain, input-referred noise floor, channel bandwidth,
// last IF filter passband) from the Receiver cascade tab.

import { useCallback, useEffect, useMemo, useReducer } from 'react';

import { api } from '../api';
import type {
  AdcRequest,
  AdcResponse,
  CascadeResponse,
  FilterComponent,
  ReceiverConfig,
} from '../types';

export type AdcParams = AdcRequest;

/** Default scenario: 14-bit 320 Msps ADC on the lab's 100 MHz IF. */
export const DEFAULT_PARAMS: AdcParams = {
  if_frequency_hz: 100e6,
  cascade_gain_db: 40.0,
  input_noise_floor_dbm: -114.0 + 5.0, // -114 dBm/MHz + 5 dB NF
  bandwidth_hz: 1_000_000,
  temperature_k: 290,
  if_filter_min_hz: 70e6,
  if_filter_max_hz: 130e6,
  signal_power_at_antenna_dbm: -80,
  bits: 14,
  sample_rate_hz: 320e6,
  full_scale_dbm: 10.0,
  aperture_jitter_s: 200e-15,
  adc_sfdr_dbc: null,
};

/** Fields that follow the cascade when linked. */
export const LINKED_FIELDS = [
  'if_frequency_hz',
  'cascade_gain_db',
  'input_noise_floor_dbm',
  'bandwidth_hz',
  'temperature_k',
  'if_filter_min_hz',
  'if_filter_max_hz',
] as const satisfies readonly (keyof AdcParams)[];

export type LinkedField = (typeof LINKED_FIELDS)[number];

export type AdcPreset =
  | 'lab_default'
  | 'quantization_limited'
  | 'jitter_limited'
  | 'zone_crossing';

interface State {
  params: AdcParams;
  linked: boolean;
  result: AdcResponse | null;
  loading: boolean;
  error: string | null;
}

type Action =
  | { type: 'SET_PARAMS'; patch: Partial<AdcParams> }
  | { type: 'SET_LINKED'; linked: boolean; snapshot: Partial<AdcParams> }
  | { type: 'LOAD_PRESET'; preset: AdcPreset }
  | { type: 'FETCH_START' }
  | { type: 'FETCH_SUCCESS'; result: AdcResponse }
  | { type: 'FETCH_ERROR'; error: string };

const initial: State = {
  params: DEFAULT_PARAMS,
  linked: true,
  result: null,
  loading: false,
  error: null,
};

/** Only mutate converter-side fields; linked fields come from the cascade. */
function applyPreset(params: AdcParams, preset: AdcPreset): AdcParams {
  switch (preset) {
    case 'lab_default':
      return { ...params, bits: 14, sample_rate_hz: 320e6, aperture_jitter_s: 200e-15 };
    case 'quantization_limited':
      return { ...params, bits: 6, sample_rate_hz: 320e6, aperture_jitter_s: 200e-15 };
    case 'jitter_limited':
      // 5 ps aperture jitter shows the flat jitter SNR curve clearly.
      return { ...params, bits: 14, sample_rate_hz: 320e6, aperture_jitter_s: 5e-12 };
    case 'zone_crossing':
      // 80 Msps forces the 70-130 MHz IF filter to straddle fs/2.
      return { ...params, bits: 14, sample_rate_hz: 80e6, aperture_jitter_s: 200e-15 };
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

export function deriveFromCascade(
  config: ReceiverConfig | null,
  result: CascadeResponse | null,
): Partial<Pick<AdcParams, LinkedField>> {
  const out: Partial<Pick<AdcParams, LinkedField>> = {};
  if (config) {
    out.bandwidth_hz = config.bandwidth_hz;
    out.temperature_k = config.temperature_k;
  }
  if (result) {
    out.cascade_gain_db = result.totals.gain_db;
    // input_noise_floor_dbm in the schema is the input-referred cascade
    // noise floor (kTB + NF).  That matches totals.noise_floor_dbm.
    out.input_noise_floor_dbm = result.totals.noise_floor_dbm;
    const lastStage = result.stages[result.stages.length - 1];
    if (lastStage && lastStage.frequency_out_hz !== null) {
      out.if_frequency_hz = lastStage.frequency_out_hz;
    }
  }
  if (config) {
    // Use the LAST filter in the chain as the IF filter (preselect first,
    // IF filter after the mixer, by convention).
    const filters = config.components.filter(
      (c): c is FilterComponent => c.type === 'filter',
    );
    const ifFilter = filters[filters.length - 1];
    if (ifFilter) {
      out.if_filter_min_hz = ifFilter.passband_min_hz;
      out.if_filter_max_hz = ifFilter.passband_max_hz;
    } else {
      out.if_filter_min_hz = null;
      out.if_filter_max_hz = null;
    }
  }
  return out;
}

export interface AdcStore {
  state: State;
  /** Parameters sent to the API (linked fields overlaid when linked). */
  effective: AdcParams;
  setParams: (patch: Partial<AdcParams>) => void;
  setLinked: (linked: boolean) => void;
  loadPreset: (preset: AdcPreset) => void;
}

export function useAdcStore(
  config: ReceiverConfig | null,
  cascadeResult: CascadeResponse | null,
): AdcStore {
  const [state, dispatch] = useReducer(reducer, initial);

  const derived = useMemo(
    () => deriveFromCascade(config, cascadeResult),
    [config, cascadeResult],
  );

  const effective = useMemo<AdcParams>(
    () => (state.linked ? { ...state.params, ...derived } : state.params),
    [state.params, state.linked, derived],
  );

  useEffect(() => {
    if (state.linked && !cascadeResult) return;
    const handle = setTimeout(async () => {
      dispatch({ type: 'FETCH_START' });
      try {
        const result = await api.adc(effective);
        dispatch({ type: 'FETCH_SUCCESS', result });
      } catch (err) {
        dispatch({ type: 'FETCH_ERROR', error: (err as Error).message });
      }
    }, 150);
    return () => clearTimeout(handle);
  }, [effective, state.linked, cascadeResult]);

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
