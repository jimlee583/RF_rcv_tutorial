"""Digital receiver processor: complex NCO, channel filter, decimation.

Picks up from the ADC tab.  The ADC has already turned the IF into a
first-Nyquist-zone alias plus three in-channel noise terms (analog,
quantization, jitter).  This module tunes a complex NCO so the desired
alias lands at DC, applies a brick-wall digital channel filter of
width B, and decimates to ``fs_bb``.

The math is closed form.  The two ideas being taught:

1. Oversampled white noise terms (quantization, jitter) drop by
   ``10 log10((fs/2) / B)`` once the digital filter keeps only the
   fraction inside B.  This is the "digital processing gain" for the
   ADC noise mechanisms.

2. Analog noise was already band-limited by the IF filter.  The
   digital filter removes the piece between B and W_if; its density
   does not change.  That is the "analog processing gain" against the
   wide IF, ``10 log10(W_if / B)``, and it is usually small compared
   with the ADC oversampling benefit.

The blocker handling is deliberately simple: a blocker whose baseband
frequency lies inside +-B/2 is untouched; a blocker outside the
channel is reduced by a user-entered stopband rejection (same
"illustrative, not a filter synthesis" convention as the preselect in
the Jammer tab).
"""

from __future__ import annotations

import math

from app.rf.jammer import power_sum_dbm
from app.schemas import ProcessorRequest, ProcessorResponse, Warning


# ---------------------------------------------------------------------------
# NCO / blocker baseband math
# ---------------------------------------------------------------------------


def tune_to_baseband_hz(
    alias_hz: float,
    nco_offset_hz: float,
) -> float:
    """Desired tone frequency at baseband after a complex NCO at ``alias + offset``.

    When ``nco_offset_hz`` is 0 the NCO is tuned exactly to the alias
    and the desired tone lands at DC.  Any mistune falls through as a
    residual baseband offset of ``-nco_offset_hz``.
    """
    return -nco_offset_hz


def blocker_baseband_hz(
    blocker_offset_hz: float,
    spectral_inversion: bool,
    nco_offset_hz: float,
) -> float:
    """Blocker baseband frequency after NCO + inversion.

    ``blocker_offset_hz`` is the blocker offset from the desired tone at
    the ADC input.  The digital sign flips in even Nyquist zones
    (spectral inversion).  Any NCO mistune shifts the blocker along
    with the desired tone.
    """
    sign = -1.0 if spectral_inversion else 1.0
    return sign * blocker_offset_hz - nco_offset_hz


def blocker_in_channel(baseband_hz: float, bandwidth_hz: float) -> bool:
    """True when ``baseband_hz`` lies inside +-B/2."""
    return abs(baseband_hz) <= 0.5 * bandwidth_hz


# ---------------------------------------------------------------------------
# Processing gains
# ---------------------------------------------------------------------------


def analog_processing_gain_db(if_filter_bandwidth_hz: float, bandwidth_hz: float) -> float:
    """Noise drop from an IF wider than the digital channel, in dB.

    Returns 0 when the IF filter is already at or narrower than B.
    """
    if if_filter_bandwidth_hz <= bandwidth_hz:
        return 0.0
    return 10.0 * math.log10(if_filter_bandwidth_hz / bandwidth_hz)


def digital_processing_gain_db(sample_rate_hz: float, bandwidth_hz: float) -> float:
    """Noise drop for oversampled white noise filtered down to ``bandwidth_hz``, in dB.

    Equals ``10 log10((fs/2) / B)``.  Returns 0 when fs/2 <= B.
    """
    half = 0.5 * sample_rate_hz
    if half <= bandwidth_hz:
        return 0.0
    return 10.0 * math.log10(half / bandwidth_hz)


# ---------------------------------------------------------------------------
# Top-level build
# ---------------------------------------------------------------------------


def _add_db(dbm: float, gain_db: float) -> float:
    """Add a dB quantity to a dBm quantity, preserving -inf."""
    if not math.isfinite(dbm):
        return dbm
    return dbm + gain_db


def build_processor(req: ProcessorRequest) -> ProcessorResponse:
    warnings: list[Warning] = []

    if req.baseband_rate_hz <= req.bandwidth_hz:
        warnings.append(
            Warning(
                severity="error",
                message=(
                    "Output sample rate fs_bb ({:.3f} MHz) is not greater than "
                    "the channel bandwidth B ({:.3f} MHz).  Decimation would "
                    "alias the desired channel onto itself."
                ).format(req.baseband_rate_hz / 1e6, req.bandwidth_hz / 1e6),
            )
        )

    w_if = req.if_filter_bandwidth_hz if req.if_filter_bandwidth_hz is not None else req.bandwidth_hz
    if w_if < req.bandwidth_hz:
        warnings.append(
            Warning(
                severity="warning",
                message=(
                    "IF filter width ({:.3f} MHz) is narrower than the digital channel ({:.3f} MHz); "
                    "using B instead of W_if for 'before filter' noise."
                ).format(w_if / 1e6, req.bandwidth_hz / 1e6),
            )
        )
        w_if = req.bandwidth_hz

    # --- Noise before/after digital filter ------------------------------
    # Every white-noise term here has the same density on both sides of
    # the digital filter, so each one scales by the (W_if / B) ratio -
    # that ratio is both the "analog processing gain" against the wide
    # IF and the amount of quant/jitter noise the digital filter removes.
    g_analog = analog_processing_gain_db(w_if, req.bandwidth_hz)
    # "Digital processing gain" against the full sampling band for the
    # oversampled noises.  This is the number the ADC noise already
    # includes; it is reported here for the readout.
    g_dig = digital_processing_gain_db(req.sample_rate_hz, req.bandwidth_hz)

    analog_before = _add_db(req.analog_noise_in_channel_dbm, g_analog)
    analog_after = req.analog_noise_in_channel_dbm
    quant_before = _add_db(req.quantization_noise_in_channel_dbm, g_analog)
    quant_after = req.quantization_noise_in_channel_dbm
    jitter_before = _add_db(req.jitter_noise_in_channel_dbm, g_analog)
    jitter_after = req.jitter_noise_in_channel_dbm

    noise_before = power_sum_dbm([analog_before, quant_before, jitter_before])
    noise_after = power_sum_dbm([analog_after, quant_after, jitter_after])

    # --- Frequency plan at baseband -------------------------------------
    desired_bb = tune_to_baseband_hz(req.alias_hz, req.nco_offset_hz)

    blocker_bb: float | None = None
    blocker_inside = False
    blocker_in_filter_dbm: float | None = None
    if req.blocker_offset_hz is not None and req.blocker_power_at_adc_dbm is not None:
        blocker_bb = blocker_baseband_hz(
            req.blocker_offset_hz, req.spectral_inversion, req.nco_offset_hz
        )
        blocker_inside = blocker_in_channel(blocker_bb, req.bandwidth_hz)
        if blocker_inside:
            blocker_in_filter_dbm = req.blocker_power_at_adc_dbm
        else:
            blocker_in_filter_dbm = (
                req.blocker_power_at_adc_dbm - req.digital_filter_stopband_rejection_db
            )
            # Warn when a blocker outside B is still inside W_if: the user may expect
            # the analog filter to have handled it already.
            if abs(blocker_bb) <= 0.5 * w_if:
                warnings.append(
                    Warning(
                        severity="info",
                        message=(
                            "Blocker sits outside B but inside the IF filter.  The "
                            "digital channel filter attenuates it by the stopband "
                            "rejection, down to {:.1f} dBm."
                        ).format(blocker_in_filter_dbm),
                    )
                )
            else:
                warnings.append(
                    Warning(
                        severity="info",
                        message=(
                            "Blocker sits outside the IF filter as well.  In a real "
                            "receiver the analog filter already attenuated it; this lab "
                            "treats the ADC input power as given."
                        ),
                    )
                )

    # --- SNR -----------------------------------------------------------
    snr_before_db = req.signal_at_adc_dbm - noise_before
    snr_after_db = req.signal_at_adc_dbm - noise_after

    decimation_ratio = req.sample_rate_hz / req.baseband_rate_hz

    if req.spectral_inversion:
        warnings.append(
            Warning(
                severity="info",
                message=(
                    "ADC is sampling in an even Nyquist zone.  The baseband spectrum "
                    "is inverted; blocker offsets flip sign."
                ),
            )
        )

    return ProcessorResponse(
        desired_baseband_hz=desired_bb,
        blocker_baseband_hz=blocker_bb,
        blocker_in_channel=blocker_inside,
        decimation_ratio=decimation_ratio,
        effective_if_bandwidth_hz=w_if,
        analog_noise_before_filter_dbm=analog_before,
        analog_noise_after_filter_dbm=analog_after,
        quant_noise_before_filter_dbm=quant_before,
        quant_noise_after_filter_dbm=quant_after,
        jitter_noise_before_filter_dbm=jitter_before,
        jitter_noise_after_filter_dbm=jitter_after,
        noise_before_filter_dbm=noise_before,
        noise_after_filter_dbm=noise_after,
        analog_processing_gain_db=g_analog,
        digital_processing_gain_db=g_dig,
        blocker_power_in_filter_dbm=blocker_in_filter_dbm,
        snr_before_filter_db=snr_before_db,
        snr_after_filter_db=snr_after_db,
        warnings=warnings,
    )
