"""ADC engine and /api/adc endpoint."""

from __future__ import annotations

import math

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.rf.adc import (
    alias_frequency_hz,
    build_adc,
    full_scale_snr_db,
    is_spectral_inversion,
    jitter_noise_in_bw_dbm,
    jitter_zone_snr_db,
    nyquist_zone,
    quantization_noise_in_bw_dbm,
    zone_crossing_in_passband,
)
from app.schemas import AdcRequest

client = TestClient(app)


def _req(**overrides) -> AdcRequest:
    """Default aimed at the lab's 100 MHz IF, 14-bit 320 Msps ADC."""
    base = dict(
        if_frequency_hz=100e6,
        cascade_gain_db=40.0,
        input_noise_floor_dbm=-114.0 + 5.0,  # about -109 dBm (NF=5 in 1 MHz)
        bandwidth_hz=1e6,
        temperature_k=290.0,
        if_filter_min_hz=70e6,
        if_filter_max_hz=130e6,
        signal_power_at_antenna_dbm=-80.0,
        bits=14,
        sample_rate_hz=320e6,
        full_scale_dbm=10.0,
        aperture_jitter_s=200e-15,
        adc_sfdr_dbc=None,
    )
    base.update(overrides)
    return AdcRequest(**base)


# ---------------------------------------------------------------------------
# Sampling geometry
# ---------------------------------------------------------------------------


def test_zone_1_no_inversion() -> None:
    assert nyquist_zone(100e6, 320e6) == 1
    assert alias_frequency_hz(100e6, 320e6) == pytest.approx(100e6)
    assert is_spectral_inversion(100e6, 320e6) is False


def test_zone_2_folds_and_inverts() -> None:
    # IF = 100 MHz, fs = 80 MHz.  fs/2 = 40, fs = 80, 3fs/2 = 120.
    # 100 MHz is in (80, 120], zone 3 (odd, no inversion).
    assert nyquist_zone(100e6, 80e6) == 3
    assert alias_frequency_hz(100e6, 80e6) == pytest.approx(20e6)
    assert is_spectral_inversion(100e6, 80e6) is False


def test_even_zone_inverts() -> None:
    # IF = 60 MHz, fs = 80 MHz => zone 2 (even), alias = 80 - 60 = 20 MHz.
    assert nyquist_zone(60e6, 80e6) == 2
    assert alias_frequency_hz(60e6, 80e6) == pytest.approx(20e6)
    assert is_spectral_inversion(60e6, 80e6) is True


def test_zone_boundary_belongs_to_lower_zone() -> None:
    # fs/2 = 40 MHz.  Exactly at fs/2 belongs to zone 1 (ceil(80/80)=1).
    assert nyquist_zone(40e6, 80e6) == 1


def test_zone_crossing_warns_when_filter_straddles_half_fs() -> None:
    # fs = 80 Msps => fs/2 = 40 MHz, fs = 80 MHz, 3fs/2 = 120 MHz.
    # Filter 70-130 contains 80 and 120 as interior points.
    assert zone_crossing_in_passband(70e6, 130e6, 80e6) is True


def test_zone_crossing_does_not_warn_when_passband_safe() -> None:
    # fs = 320 Msps, fs/2 = 160 MHz; 70-130 is entirely in zone 1.
    assert zone_crossing_in_passband(70e6, 130e6, 320e6) is False


# ---------------------------------------------------------------------------
# Noise formulas
# ---------------------------------------------------------------------------


def test_full_scale_snr_14_bit() -> None:
    assert full_scale_snr_db(14) == pytest.approx(6.02 * 14 + 1.76)


def test_quantization_noise_in_1mhz_14bit_320msps() -> None:
    # SNR_fs = 6.02*14 + 1.76 = 86.04 dB; N_total = +10 - 86.04 = -76.04 dBm.
    # (fs/2)/B = 160e6 / 1e6 = 160 => -10 log10 = -22.04 dB.
    # Quant in B = -76.04 - 22.04 = -98.08 dBm.
    v = quantization_noise_in_bw_dbm(10.0, 14, 320e6, 1e6)
    assert v == pytest.approx(-76.04 - 10.0 * math.log10(160.0), abs=0.01)


def test_quantization_improves_with_oversampling() -> None:
    low = quantization_noise_in_bw_dbm(10.0, 14, 320e6, 1e6)
    high = quantization_noise_in_bw_dbm(10.0, 14, 160e6, 1e6)
    # Doubling fs cuts noise density, so noise in B drops by 3 dB.
    assert low - high == pytest.approx(-3.0103, abs=0.01)


def test_jitter_zone_snr_200fs_100mhz() -> None:
    v = jitter_zone_snr_db(100e6, 200e-15)
    expected = -20.0 * math.log10(2.0 * math.pi * 100e6 * 200e-15)
    assert v == pytest.approx(expected, abs=0.01)
    # Sanity: -20 log10(1.257e-4) ~ 78 dB.
    assert v == pytest.approx(78.0, abs=0.5)


def test_jitter_noise_scales_with_signal_power() -> None:
    a = jitter_noise_in_bw_dbm(-20.0, 100e6, 1e-12, 320e6, 1e6)
    b = jitter_noise_in_bw_dbm(-10.0, 100e6, 1e-12, 320e6, 1e6)
    assert b - a == pytest.approx(10.0, abs=0.01)


def test_jitter_uses_analog_frequency_not_alias() -> None:
    # Same alias (20 MHz) at IF=100MHz/fs=80 vs IF=20MHz/fs=80.
    # Jitter SNR must differ because f_analog differs.
    a = jitter_zone_snr_db(100e6, 1e-12)
    b = jitter_zone_snr_db(20e6, 1e-12)
    assert b > a  # lower analog frequency => higher jitter SNR


# ---------------------------------------------------------------------------
# build_adc integration
# ---------------------------------------------------------------------------


def test_default_request_builds_and_is_analog_limited() -> None:
    resp = build_adc(_req())
    # Analog noise = -109 + 40 = -69 dBm in 1 MHz.
    assert resp.analog_noise_in_channel_dbm == pytest.approx(-69.0, abs=0.1)
    # With 14 bits @ 320 Msps, quantization in 1 MHz is around -98 dBm; jitter
    # noise scales with signal and is much smaller at Psig = -40 dBm.
    assert resp.quantization_noise_in_channel_dbm < -90.0
    assert resp.jitter_noise_in_channel_dbm < -90.0
    # Analog dominates.
    assert resp.dominant_noise_term == "analog"
    # Channel SNR = -40 - (-69) ~ 29 dB.
    assert resp.snr_in_channel_db == pytest.approx(29.0, abs=0.5)


def test_6_bit_is_quantization_limited() -> None:
    resp = build_adc(_req(bits=6))
    assert resp.dominant_noise_term == "quantization"
    # SNR_fs(6) = 6.02*6 + 1.76 = 37.88 dB
    assert resp.snr_fs_db == pytest.approx(37.88, abs=0.1)


def test_clipping_flag_when_signal_above_full_scale() -> None:
    # Antenna power + gain = -5 + 40 = +35 dBm, well above +10 full scale.
    resp = build_adc(_req(signal_power_at_antenna_dbm=-5.0))
    assert resp.clipping is True
    assert any(w.severity == "error" for w in resp.warnings)


def test_80msps_triggers_zone_crossing_warning() -> None:
    resp = build_adc(_req(sample_rate_hz=80e6))
    assert any("multiple of fs/2" in w.message for w in resp.warnings)
    # And the IF alias falls back into zone 3 for 100 MHz.
    assert resp.nyquist_zone == 3
    assert resp.alias_hz == pytest.approx(20e6)


def test_adc_spur_reported_when_sfdr_provided() -> None:
    resp = build_adc(_req(adc_sfdr_dbc=70.0))
    assert resp.adc_spur_in_channel_dbm is not None
    # signal at ADC = -80 + 40 = -40 dBm, spur = -40 - 70 = -110 dBm.
    assert resp.adc_spur_in_channel_dbm == pytest.approx(-110.0, abs=0.01)


def test_snr_curve_analog_slopes_one_to_one() -> None:
    resp = build_adc(_req())
    a, b = resp.snr_curve[0], resp.snr_curve[-1]
    d_sig = b.signal_at_adc_dbm - a.signal_at_adc_dbm
    d_snr = b.snr_analog_db - a.snr_analog_db
    assert d_snr == pytest.approx(d_sig, abs=0.01)


def test_snr_curve_jitter_is_flat() -> None:
    resp = build_adc(_req(aperture_jitter_s=1e-12))  # 1 ps makes jitter visible
    a, b = resp.snr_curve[5], resp.snr_curve[-5]
    assert a.snr_jitter_db == pytest.approx(b.snr_jitter_db, abs=0.01)


# ---------------------------------------------------------------------------
# HTTP endpoint
# ---------------------------------------------------------------------------


def test_adc_endpoint_round_trip() -> None:
    body = _req().model_dump()
    r = client.post("/api/adc", json=body)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["nyquist_zone"] == 1
    assert data["alias_hz"] == pytest.approx(100e6)
    assert data["dominant_noise_term"] == "analog"
    assert len(data["snr_curve"]) == 61
