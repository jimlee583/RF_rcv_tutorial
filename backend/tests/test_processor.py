"""Digital-processor engine and /api/processor endpoint."""

from __future__ import annotations

import math

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.rf.processor import (
    analog_processing_gain_db,
    blocker_baseband_hz,
    blocker_in_channel,
    build_processor,
    digital_processing_gain_db,
    tune_to_baseband_hz,
)
from app.schemas import ProcessorRequest

client = TestClient(app)


def _req(**overrides) -> ProcessorRequest:
    """Default: ADC at 320 Msps, 100 MHz IF (zone 1, no inversion),
    cascade noise -69 dBm in 1 MHz, quant -98 dBm, jitter negligible,
    signal -40 dBm at ADC, IF filter 60 MHz wide (70-130 MHz)."""
    base = dict(
        sample_rate_hz=320e6,
        alias_hz=100e6,
        spectral_inversion=False,
        analog_noise_in_channel_dbm=-69.0,
        quantization_noise_in_channel_dbm=-98.0,
        jitter_noise_in_channel_dbm=-120.0,
        signal_at_adc_dbm=-40.0,
        bandwidth_hz=1e6,
        if_filter_bandwidth_hz=60e6,
        nco_offset_hz=0.0,
        blocker_offset_hz=None,
        blocker_power_at_adc_dbm=None,
        digital_filter_stopband_rejection_db=60.0,
        baseband_rate_hz=4e6,
    )
    base.update(overrides)
    return ProcessorRequest(**base)


# ---------------------------------------------------------------------------
# NCO / baseband geometry
# ---------------------------------------------------------------------------


def test_tune_to_baseband_centers_desired_tone_at_dc() -> None:
    assert tune_to_baseband_hz(100e6, 0.0) == pytest.approx(0.0)


def test_mistune_moves_desired_tone() -> None:
    # Positive NCO offset: tone sits at -offset at baseband.
    assert tune_to_baseband_hz(100e6, 50e3) == pytest.approx(-50e3)


def test_blocker_baseband_no_inversion() -> None:
    assert blocker_baseband_hz(1e6, False, 0.0) == pytest.approx(1e6)


def test_blocker_baseband_with_inversion_flips_sign() -> None:
    assert blocker_baseband_hz(1e6, True, 0.0) == pytest.approx(-1e6)


def test_blocker_in_channel_edge_cases() -> None:
    # inside +-500 kHz of DC
    assert blocker_in_channel(100e3, 1e6) is True
    # just outside
    assert blocker_in_channel(600e3, 1e6) is False
    # right at the edge
    assert blocker_in_channel(500e3, 1e6) is True


# ---------------------------------------------------------------------------
# Processing gains
# ---------------------------------------------------------------------------


def test_analog_processing_gain_60mhz_vs_1mhz() -> None:
    v = analog_processing_gain_db(60e6, 1e6)
    assert v == pytest.approx(10.0 * math.log10(60.0), abs=0.01)


def test_analog_processing_gain_zero_when_if_narrower_than_b() -> None:
    assert analog_processing_gain_db(500e3, 1e6) == 0.0


def test_digital_processing_gain_320msps_1mhz() -> None:
    # fs/2 = 160e6; 160 / 1 = 160.
    v = digital_processing_gain_db(320e6, 1e6)
    assert v == pytest.approx(10.0 * math.log10(160.0), abs=0.01)


# ---------------------------------------------------------------------------
# Full build
# ---------------------------------------------------------------------------


def test_filter_removes_analog_noise_between_b_and_wif() -> None:
    resp = build_processor(_req())
    # Analog noise before = -69 + 10 log10(60) = -69 + 17.78 = -51.22 dBm.
    assert resp.analog_noise_before_filter_dbm == pytest.approx(
        -69.0 + 10.0 * math.log10(60.0), abs=0.01
    )
    # Analog noise after = -69 dBm (digital filter is B wide).
    assert resp.analog_noise_after_filter_dbm == pytest.approx(-69.0, abs=0.01)


def test_blocker_inside_channel_is_unchanged() -> None:
    # Blocker 100 kHz off-tune at -30 dBm sits inside +-500 kHz.
    resp = build_processor(_req(blocker_offset_hz=100e3, blocker_power_at_adc_dbm=-30.0))
    assert resp.blocker_in_channel is True
    assert resp.blocker_power_in_filter_dbm == pytest.approx(-30.0, abs=0.01)


def test_blocker_outside_channel_gets_stopband_rejection() -> None:
    resp = build_processor(
        _req(
            blocker_offset_hz=5e6,
            blocker_power_at_adc_dbm=-20.0,
            digital_filter_stopband_rejection_db=70.0,
        )
    )
    assert resp.blocker_in_channel is False
    assert resp.blocker_power_in_filter_dbm == pytest.approx(-20.0 - 70.0, abs=0.01)


def test_fs_bb_not_greater_than_b_errors() -> None:
    resp = build_processor(_req(baseband_rate_hz=1e6))
    assert any(w.severity == "error" for w in resp.warnings)


def test_inversion_warning_and_blocker_flip() -> None:
    resp = build_processor(
        _req(
            spectral_inversion=True,
            blocker_offset_hz=2e6,
            blocker_power_at_adc_dbm=-30.0,
        )
    )
    assert resp.blocker_baseband_hz == pytest.approx(-2e6, abs=0.01)
    assert any("inverted" in w.message for w in resp.warnings)


def test_decimation_ratio() -> None:
    resp = build_processor(_req(baseband_rate_hz=4e6))
    assert resp.decimation_ratio == pytest.approx(80.0)


def test_snr_improves_after_filter() -> None:
    resp = build_processor(_req())
    assert resp.snr_after_filter_db > resp.snr_before_filter_db


# ---------------------------------------------------------------------------
# HTTP endpoint
# ---------------------------------------------------------------------------


def test_processor_endpoint_round_trip() -> None:
    body = _req().model_dump()
    r = client.post("/api/processor", json=body)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["desired_baseband_hz"] == 0.0
    assert data["blocker_in_channel"] is False  # no blocker
