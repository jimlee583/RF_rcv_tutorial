"""ADC endpoint."""

from __future__ import annotations

from fastapi import APIRouter

from app.rf.adc import build_adc
from app.schemas import AdcRequest, AdcResponse

router = APIRouter(prefix="/api", tags=["adc"])


@router.post("/adc", response_model=AdcResponse)
def adc(req: AdcRequest) -> AdcResponse:
    return build_adc(req)
