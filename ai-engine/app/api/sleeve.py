"""POST /api/sleeve/predict - called by the NestJS server only (INTERNAL_API_SECRET)."""

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.security import check_internal_secret
from app.sleeve.metrics import analyze_session

router = APIRouter()

MAX_SECONDS = 120


class LegData(BaseModel):
    deviceName: Optional[str] = None
    emgFs: float = Field(1000, gt=0, le=4000)
    emg: list[float] = Field(default_factory=list)
    accFs: float = Field(200, gt=0, le=3200)
    acc: list[list[float]] = Field(default_factory=list)
    startOffsetMs: float = 0


class Legs(BaseModel):
    L: Optional[LegData] = None
    R: Optional[LegData] = None


class SleevePredictRequest(BaseModel):
    activity: Literal["running", "walking", "jumps", "drills", "other"] = "other"
    muscle: Optional[str] = None
    startedAt: Optional[str] = None
    durationSec: Optional[float] = None
    simulated: bool = False
    firmwareVersion: Optional[int] = None
    legs: Legs


@router.post("/sleeve/predict", dependencies=[Depends(check_internal_secret)])
def sleeve_predict(req: SleevePredictRequest):
    legs = req.legs
    if legs.L is None and legs.R is None:
        raise HTTPException(status_code=400, detail="At least one leg is required.")
    for leg in (legs.L, legs.R):
        if leg is None:
            continue
        if len(leg.emg) > leg.emgFs * MAX_SECONDS + leg.emgFs or len(leg.acc) > leg.accFs * MAX_SECONDS + leg.accFs:
            raise HTTPException(status_code=413, detail=f"Session longer than {MAX_SECONDS} s.")
        if any(len(row) != 3 for row in leg.acc):
            raise HTTPException(status_code=400, detail="acc rows must be [x, y, z].")
    return analyze_session(req.model_dump())
