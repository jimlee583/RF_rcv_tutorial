"""Digital processor endpoint."""

from __future__ import annotations

from fastapi import APIRouter

from app.rf.processor import build_processor
from app.schemas import ProcessorRequest, ProcessorResponse

router = APIRouter(prefix="/api", tags=["processor"])


@router.post("/processor", response_model=ProcessorResponse)
def processor(req: ProcessorRequest) -> ProcessorResponse:
    return build_processor(req)
