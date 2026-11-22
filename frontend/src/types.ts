// Types that mirror the backend Pydantic schemas.
// Keep in sync with backend/app/schemas.py.

export type ComponentType =
  | 'amplifier'
  | 'lna'
  | 'filter'
  | 'attenuator'
  | 'mixer';

export interface BaseComponent {
  id: string;
  name: string;
  freq_min_hz: number | null;
  freq_max_hz: number | null;
  notes: string;
}

export interface AmplifierComponent extends BaseComponent {
  type: 'amplifier';
  gain_db: number;
  nf_db: number;
  iip3_dbm: number | null;
  oip3_dbm: number | null;
  ip1db_in_dbm: number | null;
  op1db_dbm: number | null;
}

export interface LnaComponent extends BaseComponent {
  type: 'lna';
  gain_db: number;
  nf_db: number;
  iip3_dbm: number | null;
  oip3_dbm: number | null;
  ip1db_in_dbm: number | null;
  op1db_dbm: number | null;
}

export interface FilterComponent extends BaseComponent {
  type: 'filter';
  insertion_loss_db: number;
  passband_min_hz: number | null;
  passband_max_hz: number | null;
  stopband_rejection_db: number | null;
  nf_db: number | null;
}

export interface AttenuatorComponent extends BaseComponent {
  type: 'attenuator';
  attenuation_db: number;
  nf_db: number | null;
}

export interface MixerComponent extends BaseComponent {
  type: 'mixer';
  conversion_gain_db: number;
  nf_db: number;
  iip3_dbm: number | null;
  oip3_dbm: number | null;
  ip1db_in_dbm: number | null;
  op1db_dbm: number | null;
  lo_frequency_hz: number;
  sideband: 'lower' | 'upper';
  lo_power_dbm: number | null;
  lo_rf_isolation_db: number | null;
}

export type RfComponent =
  | AmplifierComponent
  | LnaComponent
  | FilterComponent
  | AttenuatorComponent
  | MixerComponent;

export interface ReceiverConfig {
  name: string;
  description: string;
  components: RfComponent[];
  bandwidth_hz: number;
  temperature_k: number;
  source_frequency_hz: number | null;
  illustrative: boolean;
}

export interface StageResult {
  index: number;
  id: string;
  name: string;
  type: string;
  gain_db: number;
  nf_db: number;
  iip3_dbm: number | null;
  oip3_dbm: number | null;
  cumulative_gain_db: number;
  cumulative_nf_db: number;
  cumulative_iip3_dbm: number | null;
  cumulative_oip3_dbm: number | null;
  frequency_in_hz: number | null;
  frequency_out_hz: number | null;
  nf_contribution_db: number;
}

export interface CascadeTotals {
  gain_db: number;
  nf_db: number;
  iip3_dbm: number | null;
  oip3_dbm: number | null;
  noise_floor_dbm: number;
  sfdr3_db: number | null;
  compression_dr_db: number | null;
  input_p1db_estimate_dbm: number | null;
  input_p1db_limiting_stage_id: string | null;
  mds_dbm: number;
  bandwidth_hz: number;
  temperature_k: number;
}

export interface ApiWarning {
  severity: 'info' | 'warning' | 'error';
  message: string;
  stage_id: string | null;
}

export interface CascadeResponse {
  stages: StageResult[];
  totals: CascadeTotals;
  warnings: ApiWarning[];
}

export type LineCategory =
  | 'desired'
  | 'im3'
  | 'im2'
  | 'lo_harmonic'
  | 'mixer_spur'
  | 'noise_marker';

export interface SpectrumLine {
  frequency_hz: number;
  power_dbm: number;
  category: LineCategory;
  label: string;
  illustrative: boolean;
  in_trace_span: boolean;
}

export interface SpectrumTrace {
  frequencies_hz: number[];
  powers_dbm: number[];
  noise_floor_dbm: number;
  rbw_hz: number;
}

export interface SpectrumSide {
  lines: SpectrumLine[];
  trace: SpectrumTrace;
  noise_floor_dbm: number;
}

export interface SpectrumResponse {
  rf: SpectrumSide;
  if: SpectrumSide;
  noise_floor_dbm: number;
  warnings: ApiWarning[];
}

export interface MixerSpurEntry {
  m: number;
  n: number;
  suppression_dbc: number;
}

export interface SpectrumRequest {
  f1_hz: number;
  f2_hz: number;
  p1_dbm: number;
  p2_dbm: number;
  lo_hz: number;
  sideband: 'lower' | 'upper';
  iip3_dbm: number;
  iip2_dbm: number | null;
  gain_db: number;
  nf_db: number;
  bandwidth_hz: number;
  temperature_k: number;
  rbw_hz: number | null;
  include_mixer_spurs: boolean;
  mixer_spur_order_max: number;
  lo_power_dbm: number | null;
  lo_rf_isolation_db: number | null;
  lo_if_isolation_db: number | null;
  spur_table: MixerSpurEntry[] | null;
}

export interface Ip3CurvePoint {
  pin_dbm: number;
  fundamental_out_dbm: number;
  im3_out_dbm: number;
}

export interface Ip3CurveResponse {
  points: Ip3CurvePoint[];
  iip3_dbm: number;
  oip3_dbm: number;
  noise_floor_in_dbm: number;
  noise_floor_out_dbm: number;
  sfdr3_db: number;
  pin_at_im3_eq_noise_dbm: number;
  valid_region_max_dbm: number;
  valid_region_source: 'ip1db' | 'iip3_minus_10';
  gain_db: number;
}

export interface Ip3CurveRequest {
  iip3_dbm: number;
  gain_db: number;
  nf_db: number;
  bandwidth_hz: number;
  temperature_k: number;
  ip1db_in_dbm: number | null;
  pin_min_dbm: number;
  pin_max_dbm: number | null;
  num_points: number;
}

// ---------------------------------------------------------------------------
// Jammer
// ---------------------------------------------------------------------------

export interface JammerNoiseSource {
  p_dbm: number;
  f_center_hz: number;
  bandwidth_hz: number;
}

export interface JammerCwTone {
  f_hz: number;
  p_dbm: number;
}

export interface JammerRequest {
  desired_f_hz: number;
  desired_p_dbm: number;
  required_snr_db: number;
  iip3_dbm: number;
  nf_db: number;
  bandwidth_hz: number;
  temperature_k: number;
  input_p1db_dbm: number | null;
  agc_backoff_db: number;
  preselect_passband_min_hz: number | null;
  preselect_passband_max_hz: number | null;
  preselect_stopband_rejection_db: number | null;
  preselect_label: string;
  noise: JammerNoiseSource | null;
  cw_tones: JammerCwTone[] | null;
}

export interface JammerIm3Product {
  frequency_hz: number;
  power_dbm: number;
  label: string;
  valid: boolean;
}

export interface JammerScenario {
  label: string;
  agc_on: boolean;
  pad_db: number;
  nf_db: number;
  iip3_dbm: number;
  input_p1db_dbm: number | null;
  thermal_floor_dbm: number;
  /** null when no jammer power lands inside the receiver channel. */
  jammer_in_channel_dbm: number | null;
  effective_floor_dbm: number;
  desired_power_dbm: number;
  snr_db: number;
  snr_margin_db: number;
  /** null when there is no jammer at all. */
  front_end_power_dbm: number | null;
  p1db_headroom_db: number | null;
  compressing: boolean;
  gain_reduction_db: number;
  cw_tones: JammerCwTone[];
  im3_products: JammerIm3Product[];
  im3_valid: boolean;
}

export interface JammerResponse {
  scenario_off: JammerScenario;
  scenario_on: JammerScenario | null;
  thermal_floor_dbm: number;
  preselect_attenuation_db_noise: number;
  warnings: ApiWarning[];
}

// ---------------------------------------------------------------------------
// ADC
// ---------------------------------------------------------------------------

export interface AdcRequest {
  if_frequency_hz: number;
  cascade_gain_db: number;
  input_noise_floor_dbm: number;
  bandwidth_hz: number;
  temperature_k: number;
  if_filter_min_hz: number | null;
  if_filter_max_hz: number | null;
  signal_power_at_antenna_dbm: number;
  bits: number;
  sample_rate_hz: number;
  full_scale_dbm: number;
  aperture_jitter_s: number;
  adc_sfdr_dbc: number | null;
}

export interface AdcSnrCurvePoint {
  signal_at_adc_dbm: number;
  snr_analog_db: number;
  snr_quantization_db: number;
  snr_jitter_db: number;
  snr_total_db: number;
  clipped: boolean;
}

export interface AdcResponse {
  nyquist_zone: number;
  alias_hz: number;
  spectral_inversion: boolean;
  signal_at_adc_dbm: number;
  loading_dbfs: number;
  clipping: boolean;
  analog_noise_in_channel_dbm: number;
  quantization_noise_in_channel_dbm: number;
  jitter_noise_in_channel_dbm: number;
  channel_noise_dbm: number;
  dominant_noise_term: 'analog' | 'quantization' | 'jitter';
  snr_fs_db: number;
  jitter_snr_zone_db: number;
  snr_in_channel_db: number;
  adc_spur_in_channel_dbm: number | null;
  snr_curve: AdcSnrCurvePoint[];
  warnings: ApiWarning[];
}

// ---------------------------------------------------------------------------
// Processor
// ---------------------------------------------------------------------------

export interface ProcessorRequest {
  sample_rate_hz: number;
  alias_hz: number;
  spectral_inversion: boolean;
  analog_noise_in_channel_dbm: number;
  quantization_noise_in_channel_dbm: number;
  jitter_noise_in_channel_dbm: number;
  signal_at_adc_dbm: number;
  bandwidth_hz: number;
  if_filter_bandwidth_hz: number | null;
  nco_offset_hz: number;
  blocker_offset_hz: number | null;
  blocker_power_at_adc_dbm: number | null;
  digital_filter_stopband_rejection_db: number;
  baseband_rate_hz: number;
}

export interface ProcessorResponse {
  desired_baseband_hz: number;
  blocker_baseband_hz: number | null;
  blocker_in_channel: boolean;
  decimation_ratio: number;
  effective_if_bandwidth_hz: number;
  analog_noise_before_filter_dbm: number;
  analog_noise_after_filter_dbm: number;
  quant_noise_before_filter_dbm: number;
  quant_noise_after_filter_dbm: number;
  jitter_noise_before_filter_dbm: number;
  jitter_noise_after_filter_dbm: number;
  noise_before_filter_dbm: number;
  noise_after_filter_dbm: number;
  analog_processing_gain_db: number;
  digital_processing_gain_db: number;
  blocker_power_in_filter_dbm: number | null;
  snr_before_filter_db: number;
  snr_after_filter_db: number;
  warnings: ApiWarning[];
}
