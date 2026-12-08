"""POST /api/sleeve/predict - called by the NestJS server only (INTERNAL_API_SECRET)."""

from __future__ import annotations

from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.security import check_internal_secret
from app.sleeve.assistant import answer as assistant_answer
from app.sleeve.features import session_features
from app.sleeve.metrics import analyze_session
from app.sleeve.model import TrainingError, predict as ml_predict, train as ml_train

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
    # Trained activity model (JSON from /sleeve/train), sent by the server.
    model: Optional[dict[str, Any]] = None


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
    body = req.model_dump()
    result = analyze_session(body)
    feats = session_features(body)
    result["features"] = feats
    ml = ml_predict(req.model, feats) if req.model else None
    if ml:
        ml["matches_label"] = ml["predicted_activity"] == req.activity
    result["ml"] = ml
    return result


class TrainSample(BaseModel):
    sessionId: str
    activity: str
    features: list[list[float]]


class TrainRequest(BaseModel):
    samples: list[TrainSample] = Field(default_factory=list, max_length=5000)


@router.post("/sleeve/train", dependencies=[Depends(check_internal_secret)])
def sleeve_train(req: TrainRequest):
    try:
        return ml_train([s.model_dump() for s in req.samples])
    except TrainingError as e:
        raise HTTPException(status_code=422, detail=str(e))


class AssistantRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=500)
    who: str = Field("", max_length=120)
    points: list[dict[str, Any]] = Field(default_factory=list, max_length=2000)
    latest: Optional[dict[str, Any]] = None


@router.post("/sleeve/assistant", dependencies=[Depends(check_internal_secret)])
def sleeve_assistant(req: AssistantRequest):
    """ATHLIXIR's own assistant model - no external LLM."""
    return assistant_answer(req.question, req.points, req.latest, req.who)
