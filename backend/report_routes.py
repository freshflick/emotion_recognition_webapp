"""Saved-report routes, shared by the CPU control API and the GPU API."""
import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

import storage
from auth import get_current_user

router = APIRouter(prefix="/api/reports")

MAX_MARKS = 1000


class Mark(BaseModel):
    """What a listener decided about one line. Mirrors `Mark` in emotionEngine.ts."""

    model_config = ConfigDict(extra="forbid")

    note: str | None = Field(None, max_length=2000)
    verdict: Literal["right", "wrong"] | None = None
    heard: Literal["happy", "sad", "angry", "neutral"] | None = None
    added: bool | None = None
    hidden: bool | None = None


class ReportPatch(BaseModel):
    """The only parts of a saved report its owner may change."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(None, max_length=120)
    marks: dict[str, Mark] | None = None

    @field_validator("marks")
    @classmethod
    def keyed_by_second(cls, marks):
        if marks is None:
            return marks
        if len(marks) > MAX_MARKS:
            raise ValueError("Too many marks")
        if not all(re.fullmatch(r"\d{1,6}", key) for key in marks):
            raise ValueError("Marks are keyed by the line's start second")
        return marks


@router.get("")
async def list_reports(user: dict = Depends(get_current_user)):
    return storage.get_user_reports(user["sub"])


@router.delete("")
async def delete_reports(body: dict, user: dict = Depends(get_current_user)):
    """
    Delete selected session reports. `body` carries {"ids": [...]}; only rows
    owned by the caller are removed. Local-only sessions (never persisted)
    simply match nothing here, and the frontend drops them from its own store.
    """
    ids = body.get("ids") if isinstance(body, dict) else None
    if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids):
        raise HTTPException(status_code=400, detail='Expected JSON body {"ids": [...]}')
    return {"deleted": storage.delete_user_reports(user["sub"], ids)}


@router.patch("/{report_id}")
async def update_report(
    report_id: UUID, patch: ReportPatch, user: dict = Depends(get_current_user)
):
    """Rename a recording, or save the listener's notes and corrections."""
    changes = patch.model_dump(exclude_unset=True, exclude_none=True)
    if not changes:
        raise HTTPException(status_code=400, detail="Nothing to change")
    if not storage.update_user_report(user["sub"], str(report_id), changes):
        raise HTTPException(status_code=404, detail="Recording not found")
    return {"updated": True}


@router.get("/{report_id}/audio")
async def report_audio(report_id: UUID, user: dict = Depends(get_current_user)):
    """A one-hour link to the recording's audio."""
    url = storage.get_report_audio_url(user["sub"], str(report_id))
    if not url:
        raise HTTPException(status_code=404, detail="No audio was kept for this recording")
    return {"url": url}
