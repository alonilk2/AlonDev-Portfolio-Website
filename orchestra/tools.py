"""Bounded MCP tools. The agent and a standalone stdio server share the same registry.
All tool calls are pure: the only write path is the separate operator approval endpoint.
"""

from typing import Literal

from mcp.server.mcpserver import MCPServer
from pydantic import BaseModel, ConfigDict, Field

from . import engine

server = MCPServer("Orchestra · Haifa field service")


class Event(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    type: Literal["absence", "urgent", "traffic", "cancel", "inventory"]
    workerId: str | None = Field(default=None, pattern=r"^w[1-8]$")
    jobId: str | None = Field(default=None, pattern=r"^j[0-9]{2}$")
    minutes: int | None = Field(default=None, ge=1, le=60)


class Policy(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    budget: int = Field(default=500, ge=0, le=2000)
    allowMoves: bool = True
    allowOvertime: bool = True


def apply(events: list[Event]):
    if len(events) > 8:
        raise ValueError("Event limit")
    return engine.apply_events(
        engine.initial_state(), [e.model_dump(exclude_none=True) for e in events]
    )


@server.tool(structured_output=True)
def get_schedule() -> dict[str, object]:
    """Read the synthetic shift, original customer windows, priorities and travel totals."""
    state = engine.initial_state()
    return {**state, **engine.route_totals(state)}


@server.tool(structured_output=True)
def get_customer_history(jobId: str) -> dict[str, object]:
    """Look up an original service commitment by visit identifier."""
    state = engine.initial_state()
    return {
        "visit": next(j for j in state["jobs"] if j["id"] == jobId),
        "booked": next(a for a in state["assignments"] if a["jobId"] == jobId),
    }


@server.tool(structured_output=True)
def check_inventory(events: list[Event]) -> dict[str, object]:
    """Get van stocks after all reported changes."""
    return {w["id"]: w["stock"] for w in apply(events)["workers"] if not w["absent"]}


@server.tool(structured_output=True)
def find_available_workers(events: list[Event]) -> dict[str, object]:
    """List qualified active workers for each job, before overlap and stock checks."""
    result = apply(events)
    return {
        job["id"]: [
            w["id"]
            for w in result["workers"]
            if not w["absent"] and job["skill"] in w["skills"]
        ]
        for job in result["jobs"]
    }


@server.tool(structured_output=True)
def calculate_route(events: list[Event]) -> dict[str, object]:
    """Estimate minutes from active depots to each location, including downtown delays."""
    result = apply(events)
    return {
        w["id"]: {j["id"]: engine.travel_minutes(w, j) for j in result["jobs"]}
        for w in result["workers"]
        if not w["absent"]
    }


@server.tool(structured_output=True)
def optimize_schedule(events: list[Event], policy: Policy) -> dict[str, object]:
    """Search alternative plans under timing, equipment, staffing and cost limits."""
    if not 1 <= len(events) <= 8:
        raise ValueError("One to eight events required")
    return engine.optimize(
        engine.initial_state(),
        [e.model_dump(exclude_none=True) for e in events],
        policy.model_dump(),
    )


@server.tool(structured_output=True)
def estimate_cost(
    extraTravel: int, overtime: int, changed: int, urgent: int
) -> dict[str, object]:
    """Explain incremental ILS charges from a proposed allocation."""
    costs = {
        "travel": max(0, extraTravel),
        "overtime": overtime * engine.OVERTIME_RATE,
        "changes": changed * engine.CHANGE_FEE,
        "dispatch": urgent * engine.URGENT_FEE,
    }
    return {**costs, "total": sum(costs.values())}


@server.tool(structured_output=True)
def draft_message(
    jobId: str, area: str, hour: str, name: str, lang: Literal["he", "en"]
) -> dict[str, object]:
    """Compose a local dispatch notification. No message leaves the sandbox."""
    msg = (
        f"שלום, הצענו לשבץ את {name} לקריאה {jobId.upper()} באזור {area} בשעה {hour}. האם המועד מתאים?"
        if lang == "he"
        else f"Hello, can {name} visit {area} at {hour} for request {jobId.upper()}? Please confirm."
    )
    return {"jobId": jobId, "message": msg}


if __name__ == "__main__":
    server.run()
