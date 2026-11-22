"""ADC noise, folding, and SNR calculations.

This module is the hand-off from the analog cascade into the digital
domain.  The ADC is NOT a Friis stage: its noise mechanisms (uniform
quantization noise, aperture-jitter phase noise, full-scale clipping)
do not compose with cumulative gain or NF, so adding the ADC to the
cascade would make the small-signal model wrong.  Instead this module
takes the cascade's output level and noise floor as inputs and reports
the SNR available in the receiver channel bandwidth after sampling.

All formulas are closed-form and follow the usual textbook model
(Walden, Kester):

    SNR_fs (dB) = 6.02 N + 1.76   (full-scale sine, uniform N-bit
                                   quantization, noise flat over fs/2)

    Quantization noise in B
                 = P_fs - SNR_fs - 10 log10((fs/2) / B)

    Jitter SNR in the Nyquist zone
                 = -20 log10(2 pi f_in t_j)   (f_in = analog input
                                               frequency, not the alias)

    Jitter noise in B
                 = P_sig - SNR_jitter_zone - 10 log10((fs/2) / B)

The analog noise in B is whatever the cascade reports at the ADC input;
oversampling does not reduce it because the IF filter already limited
that noise to the channel bandwidth.
"""

from __future__ import annotations

import math

from app.rf.jammer import power_sum_dbm
from app.schemas import AdcRequest, AdcResponse, AdcSnrCurvePoint, Warning


# ---------------------------------------------------------------------------
# Sampling geometry
# ---------------------------------------------------------------------------


def nyquist_zone(frequency_hz: float, sample_rate_hz: float) -> int:
    """1-based Nyquist zone containing ``frequency_hz``.

    Zone 1 = [0, fs/2], zone 2 = (fs/2, fs], zone 3 = (fs, 3fs/2], ...
    DC (frequency_hz = 0) lives in zone 1.
    """
    if sample_rate_hz <= 0:
        raise ValueError("sample_rate_hz must be > 0")
    if frequency_hz < 0:
        raise ValueError("frequency_hz must be >= 0")
    if frequency_hz == 0.0:
        return 1
    return max(1, int(math.ceil(2.0 * frequency_hz / sample_rate_hz)))


def alias_frequency_hz(frequency_hz: float, sample_rate_hz: float) -> float:
    """Image of ``frequency_hz`` folded into the first Nyquist zone [0, fs/2]."""
    if sample_rate_hz <= 0:
        raise ValueError("sample_rate_hz must be > 0")
    zone = nyquist_zone(frequency_hz, sample_rate_hz)
    half = 0.5 * sample_rate_hz
    if zone % 2 == 1:
        # Odd zones: alias = f - (zone - 1) * fs/2
        return frequency_hz - (zone - 1) * half
    # Even zones: alias = zone * fs/2 - f
    return zone * half - frequency_hz


def is_spectral_inversion(frequency_hz: float, sample_rate_hz: float) -> bool:
    """Even Nyquist zones invert the spectrum at baseband."""
    return nyquist_zone(frequency_hz, sample_rate_hz) % 2 == 0


def zone_crossing_in_passband(
    passband_min_hz: float | None,
    passband_max_hz: float | None,
    sample_rate_hz: float,
) -> bool:
    """True when some multiple of fs/2 falls inside the IF passband.

    When this is true the "all the noise under the signal in B comes
    from the cascade alone" assumption fails - energy from the half of
    the passband on the other side of fs/2 aliases on top of the half
    containing the desired signal, and this lab does not model that.
    """
    if (
        passband_min_hz is None
        or passband_max_hz is None
        or sample_rate_hz <= 0
    ):
        return False
    if passband_min_hz > passband_max_hz:
        return False
    half = 0.5 * sample_rate_hz
    # The multiples of fs/2 that could fall inside the passband.
    k_min = int(math.floor(passband_min_hz / half))
    k_max = int(math.ceil(passband_max_hz / half))
    for k in range(k_min, k_max + 1):
        edge = k * half
        if passband_min_hz < edge < passband_max_hz:
            return True
    return False


# ---------------------------------------------------------------------------
# Noise terms
# ---------------------------------------------------------------------------


def full_scale_snr_db(bits: int) -> float:
    """Full-scale sine SNR for an ideal N-bit converter."""
    if bits <= 0:
        raise ValueError("bits must be > 0")
    return 6.02 * bits + 1.76


def quantization_noise_in_bw_dbm(
    full_scale_dbm: float, bits: int, sample_rate_hz: float, bandwidth_hz: float
) -> float:
    """Quantization noise inside ``bandwidth_hz``.

    Assumes uniform quantization with white noise flat over [0, fs/2].
    The noise density is total/(fs/2); the power in B is density * B.
    """
    if sample_rate_hz <= 0 or bandwidth_hz <= 0:
        raise ValueError("sample_rate_hz and bandwidth_hz must be > 0")
    snr_fs = full_scale_snr_db(bits)
    n_total_dbm = full_scale_dbm - snr_fs
    return n_total_dbm - 10.0 * math.log10((sample_rate_hz * 0.5) / bandwidth_hz)


def jitter_zone_snr_db(if_frequency_hz: float, aperture_jitter_s: float) -> float:
    """Jitter-limited SNR in the Nyquist zone.

    Returns +inf when the jitter is 0 (no limit) or the IF is 0 (no slew).
    """
    if if_frequency_hz <= 0 or aperture_jitter_s <= 0:
        return float("inf")
    return -20.0 * math.log10(2.0 * math.pi * if_frequency_hz * aperture_jitter_s)


def jitter_noise_in_bw_dbm(
    signal_at_adc_dbm: float,
    if_frequency_hz: float,
    aperture_jitter_s: float,
    sample_rate_hz: float,
    bandwidth_hz: float,
) -> float:
    """Jitter noise power in ``bandwidth_hz`` at this signal level.

    Jitter error is proportional to the slew rate of the input, so the
    jitter noise power scales with signal power.  The total jitter
    noise spread over fs/2 is signal_power - SNR_jitter_zone; the
    portion in B is that minus 10 log10((fs/2)/B).
    """
    if aperture_jitter_s <= 0 or if_frequency_hz <= 0:
        return float("-inf")
    snr_zone = jitter_zone_snr_db(if_frequency_hz, aperture_jitter_s)
    if not math.isfinite(snr_zone):
        return float("-inf")
    n_total_dbm = signal_at_adc_dbm - snr_zone
    return n_total_dbm - 10.0 * math.log10((sample_rate_hz * 0.5) / bandwidth_hz)


def dominant_term(
    analog_dbm: float, quant_dbm: float, jitter_dbm: float
) -> str:
    """Return which of {'analog', 'quantization', 'jitter'} is the largest noise term."""
    terms = {
        "analog": analog_dbm,
        "quantization": quant_dbm,
        "jitter": jitter_dbm,
    }
    return max(terms, key=lambda k: terms[k])


# ---------------------------------------------------------------------------
# Top-level build
# ---------------------------------------------------------------------------


def build_adc(req: AdcRequest) -> AdcResponse:
    warnings: list[Warning] = []

    # ---- Frequency plan -----------------------------------------------
    zone = nyquist_zone(req.if_frequency_hz, req.sample_rate_hz)
    alias = alias_frequency_hz(req.if_frequency_hz, req.sample_rate_hz)
    inversion = is_spectral_inversion(req.if_frequency_hz, req.sample_rate_hz)

    # ---- Signal level at the ADC --------------------------------------
    signal_at_adc_dbm = req.signal_power_at_antenna_dbm + req.cascade_gain_db
    loading_dbfs = signal_at_adc_dbm - req.full_scale_dbm
    clipping = signal_at_adc_dbm >= req.full_scale_dbm

    # ---- Noise terms in B ---------------------------------------------
    analog_noise_in_channel_dbm = req.input_noise_floor_dbm + req.cascade_gain_db
    quant_noise_in_channel_dbm = quantization_noise_in_bw_dbm(
        req.full_scale_dbm, req.bits, req.sample_rate_hz, req.bandwidth_hz
    )
    jitter_noise_in_channel_dbm = jitter_noise_in_bw_dbm(
        signal_at_adc_dbm,
        req.if_frequency_hz,
        req.aperture_jitter_s,
        req.sample_rate_hz,
        req.bandwidth_hz,
    )
    channel_noise_dbm = power_sum_dbm(
        [
            analog_noise_in_channel_dbm,
            quant_noise_in_channel_dbm,
            jitter_noise_in_channel_dbm,
        ]
    )
    dom = dominant_term(
        analog_noise_in_channel_dbm,
        quant_noise_in_channel_dbm,
        jitter_noise_in_channel_dbm,
    )

    snr_in_channel_db = signal_at_adc_dbm - channel_noise_dbm

    # ---- Reference numbers -------------------------------------------
    snr_fs = full_scale_snr_db(req.bits)
    jitter_snr_zone = jitter_zone_snr_db(
        req.if_frequency_hz, req.aperture_jitter_s
    )

    # ---- Spur limit ---------------------------------------------------
    adc_spur_dbm: float | None = None
    if req.adc_sfdr_dbc is not None:
        adc_spur_dbm = signal_at_adc_dbm - req.adc_sfdr_dbc

    # ---- SNR curve (SNR vs tone power at the ADC) ---------------------
    # Sweep from full scale down to 60 dB below it, 61 points.
    curve: list[AdcSnrCurvePoint] = []
    hi = req.full_scale_dbm
    lo = hi - 60.0
    n_points = 61
    for i in range(n_points):
        pin = lo + (hi - lo) * i / (n_points - 1)
        n_analog = analog_noise_in_channel_dbm
        n_quant = quant_noise_in_channel_dbm
        n_jitter = jitter_noise_in_bw_dbm(
            pin,
            req.if_frequency_hz,
            req.aperture_jitter_s,
            req.sample_rate_hz,
            req.bandwidth_hz,
        )
        n_total = power_sum_dbm([n_analog, n_quant, n_jitter])
        curve.append(
            AdcSnrCurvePoint(
                signal_at_adc_dbm=pin,
                snr_analog_db=pin - n_analog,
                snr_quantization_db=pin - n_quant,
                snr_jitter_db=(
                    pin - n_jitter if math.isfinite(n_jitter) else float("inf")
                ),
                snr_total_db=pin - n_total,
                clipped=pin >= req.full_scale_dbm,
            )
        )

    # ---- Warnings ----------------------------------------------------
    if clipping:
        warnings.append(
            Warning(
                severity="error",
                message=(
                    "Signal at the ADC input ({:.1f} dBm) is at or above full scale "
                    "({:.1f} dBm): the converter is clipping and the SNR numbers no "
                    "longer apply."
                ).format(signal_at_adc_dbm, req.full_scale_dbm),
            )
        )
    elif loading_dbfs > -1.0:
        warnings.append(
            Warning(
                severity="warning",
                message=(
                    "Signal is within 1 dB of full scale.  Add analog backoff or a "
                    "digital pad to leave headroom for crest factor and blockers."
                ),
            )
        )
    elif loading_dbfs < -30.0:
        warnings.append(
            Warning(
                severity="info",
                message=(
                    "Signal sits more than 30 dB below full scale.  Quantization "
                    "noise is wasted - consider less analog gain or a smaller-full-scale ADC."
                ),
            )
        )

    if zone_crossing_in_passband(
        req.if_filter_min_hz, req.if_filter_max_hz, req.sample_rate_hz
    ):
        warnings.append(
            Warning(
                severity="warning",
                message=(
                    "The IF filter passband crosses a multiple of fs/2.  Energy "
                    "from the far side of the zone boundary aliases on top of the "
                    "desired side, and this lab does not model that aliased noise."
                ),
            )
        )

    if req.aperture_jitter_s == 0:
        warnings.append(
            Warning(
                severity="info",
                message="Aperture jitter is 0 - the jitter SNR curve is flat at +inf.",
            )
        )

    return AdcResponse(
        nyquist_zone=zone,
        alias_hz=alias,
        spectral_inversion=inversion,
        signal_at_adc_dbm=signal_at_adc_dbm,
        loading_dbfs=loading_dbfs,
        clipping=clipping,
        analog_noise_in_channel_dbm=analog_noise_in_channel_dbm,
        quantization_noise_in_channel_dbm=quant_noise_in_channel_dbm,
        jitter_noise_in_channel_dbm=jitter_noise_in_channel_dbm,
        channel_noise_dbm=channel_noise_dbm,
        dominant_noise_term=dom,  # type: ignore[arg-type]
        snr_fs_db=snr_fs,
        jitter_snr_zone_db=jitter_snr_zone,
        snr_in_channel_db=snr_in_channel_db,
        adc_spur_in_channel_dbm=adc_spur_dbm,
        snr_curve=curve,
        warnings=warnings,
    )
