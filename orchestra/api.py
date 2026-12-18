"""Loopback-only review service. All writes go to an expiring synthetic session."""

from __future__ import annotations

import asyncio
import json
import mimetypes
import secrets
import time
from collections import deque
from copy import deepcopy
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import agent, engine, model, tools

app = FastAPI(
    title="Orchestra AI · review", docs_url=None, redoc_url=None, openapi_url=None
)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
)
# Single review process, no user accounts or customer data. Capability IDs are
# unguessable, never stored in URLs and expire after an hour or 64 revisions.
runs = {}
calls = deque()
slots = asyncio.Semaphore(2)


@app.middleware("http")
async def local_policy(request: Request, call_next):
    if request.url.path.startswith("/api/"):
        if request.method == "POST":
            if request.headers.get("origin", str(request.base_url).rstrip("/")) != str(
                request.base_url
            ).rstrip("/"):
                raise_error = 403
            elif (
                request.headers.get("content-type", "").split(";")[0]
                != "application/json"
            ):
                raise_error = 415
            elif (
                not request.headers.get("content-length", "").isdigit()
                or int(request.headers["content-length"]) > 32000
            ):
                raise_error = 413
            else:
                raise_error = None
            if raise_error:
                from fastapi.responses import Response

                return Response(status_code=raise_error)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response
    return await call_next(request)


def limit():
    t = time.monotonic()
    while calls and calls[0] < t - 60:
        calls.popleft()
    if len(calls) >= 30 or slots.locked():
        raise HTTPException(429, "busy")
    calls.append(t)


def bootstrap():
    state = engine.initial_state()
    return {
        "state": {**state, **engine.route_totals(state)},
        "scenarios": engine.scenarios(),
    }


@app.get("/api/lab")
def lab():
    return {**bootstrap(), "modelReady": model.ready()}


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Run(Strict):
    lang: Literal["en", "he"]
    message: str = Field(default="", max_length=600)
    scenarios: list[str] = Field(default_factory=list, max_length=6)
    policy: tools.Policy
    previous: str | None = None


class Approval(Strict):
    run: str
    plan: Literal["balanced", "economy", "service"]
    confirm: Literal[True]

    @field_validator("confirm", mode="before")
    @classmethod
    def explicit_confirmation(cls, value):
        if value is not True:
            raise ValueError("Approval requires a boolean true")
        return value


class Intake(Strict):
    text: str = Field(min_length=15, max_length=2500)
    lang: Literal["en", "he"]
    answers: list[str] = Field(default_factory=list, max_length=6)
    rate: int = Field(ge=1, le=10000, default=250)


def get_run(key):
    item = runs.get(key)
    if not item or time.monotonic() - item["start"] > 3600:
        raise HTTPException(410, "expired")
    return item


def wire(event, data):
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, separators=(',', ':'))}\n\n"


@app.post("/api/plan")
async def plan(request: Run):
    if bool(request.message.strip()) == bool(request.scenarios) and not (
        request.previous and not request.message and not request.scenarios
    ):
        raise HTTPException(422, "incident")
    parent = get_run(request.previous) if request.previous else None
    if parent and (parent["receipt"] or parent["replaced"]):
        raise HTTPException(409, "stale")
    limit()
    earlier = parent["result"]["events"] if parent else []
    preview = None
    if parent and not request.message and not request.scenarios:
        suggestion = parent["result"].get("recovery")
        if suggestion and suggestion["policy"] == request.policy.model_dump():
            preview = parent.get("candidate")

    async def stream():
        queue = asyncio.Queue()

        def notify(row):
            queue.put_nowait(wire("step", row))

        async def execute():
            t = time.monotonic()
            try:
                async with slots:
                    result = await agent.run(
                        request.message,
                        request.scenarios,
                        earlier,
                        request.policy.model_dump(),
                        request.lang,
                        notify,
                        recovered=preview,
                    )
                if parent:
                    if parent["receipt"] or parent["replaced"]:
                        raise agent.Clarify("stale")
                    parent["replaced"] = True
                key = secrets.token_urlsafe(28)
                result.update(run=key, ms=round((time.monotonic() - t) * 1000))
                if len(runs) >= 64:
                    runs.pop(next(iter(runs)))
                runs[key] = {
                    "candidate": result.pop("_candidate", None),
                    "result": result,
                    "receipt": None,
                    "start": t,
                    "replaced": False,
                }
                queue.put_nowait(wire("result", result))
            except (agent.Clarify, model.Offline) as problem:
                queue.put_nowait(wire("failure", str(problem)))
            except Exception:
                import logging

                logging.getLogger(__name__).exception("Planner error")
                queue.put_nowait(wire("failure", "planning"))
            finally:
                queue.put_nowait(None)

        task = asyncio.create_task(execute())
        try:
            while (event := await queue.get()) is not None:
                yield event
        finally:
            task.cancel()

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.post("/api/approve")
async def approve(payload: Approval):
    item = get_run(payload.run)
    if item["replaced"]:
        raise HTTPException(409, "stale")
    if item["receipt"]:
        if item["receipt"]["plan"] != payload.plan:
            raise HTTPException(409, "already applied")
        return item["receipt"]
    result = item["result"]
    plan = next((p for p in result["plans"] if p["id"] == payload.plan), None)
    if not plan or engine.verify(
        engine.initial_state(), result["events"], result["policy"], plan
    ):
        raise HTTPException(409, "invalid plan")
    # The submitted body never contains the assignment data. Apply exactly
    # the reviewed version, including explicit handoffs for unresolved jobs.
    new_state = {
        "workers": result["workers"],
        "jobs": result["jobs"],
        "assignments": deepcopy(plan["assignments"]),
    }
    queue = [
        {"jobId": e["jobId"], "status": "needs_dispatcher"} for e in plan["unassigned"]
    ]
    active = {a["jobId"] for a in new_state["assignments"]}
    expected = {j["id"] for j in new_state["jobs"]}
    if active | {e["jobId"] for e in queue} != expected:
        raise HTTPException(409, "incomplete handoff")
    item["receipt"] = {
        "plan": payload.plan,
        "ref": secrets.token_hex(4).upper(),
        "board": new_state,
        "handoffs": queue,
        "drafts": plan["drafts"],
        "sent": 0,
    }
    return item["receipt"]


@app.post("/api/intake")
async def intake(request: Intake):
    from .intake import analyze

    limit()
    async with slots:
        try:
            return await asyncio.to_thread(
                analyze, request.text, request.lang, request.answers, request.rate
            )
        except model.Offline as exc:
            raise HTTPException(503, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc


# GitHub Pages remains static. The review server serves the very same build
# with the private endpoints above mounted before the static catch-all.
dist = Path(__file__).resolve().parent.parent / "dist"
if dist.is_dir():
    # Windows registry entries can override the .js MIME type with text/plain.
    mimetypes.add_type("text/javascript", ".js")
    mimetypes.add_type("text/css", ".css")
    mimetypes.add_type("image/svg+xml", ".svg")
    app.mount("/", StaticFiles(directory=dist, html=True), name="portfolio")
