"""In-process tests of the approval boundary, using the actual MCP tools and CP-SAT."""

import asyncio
import json
import socket
from collections import deque

import pytest
from fastapi.testclient import TestClient

from . import api, engine, model


@pytest.fixture
def client(monkeypatch):
    # No global quota, outstanding review, event loop or model service is shared.
    monkeypatch.setattr(api, "runs", {})
    monkeypatch.setattr(api, "calls", deque())
    monkeypatch.setattr(api, "slots", asyncio.Semaphore(2))
    monkeypatch.setattr(model, "ready", lambda: False)

    def unexpected_io(*args, **kwargs):
        pytest.fail("The synthetic dispatcher must never contact an external service")

    monkeypatch.setattr(model, "dispatch", unexpected_io)
    with TestClient(api.app) as session:
        # Windows asyncio needs a local socketpair during event-loop startup.
        monkeypatch.setattr(socket.socket, "connect", unexpected_io)
        yield session


def events(client, **options):
    body = {"lang": "en", "policy": {}, **options}
    with client.stream("POST", "/api/plan", json=body) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        assert response.headers["cache-control"] == "no-store"
        frames = []
        for line in response.iter_lines():
            if line.startswith("event: "):
                kind = line.removeprefix("event: ")
            elif line.startswith("data: "):
                frames.append((kind, json.loads(line.removeprefix("data: "))))
    return frames


def review(client, **options):
    frames = events(client, **options)
    kind, result = frames[-1]
    assert kind == "result", result
    assert frames[:-1] == [("step", row) for row in result["trace"]]
    assert result["trace"][-1]["tool"] == "request_approval"
    assert api.runs[result["run"]]["receipt"] is None
    return result


def approve(client, result, **options):
    return client.post(
        "/api/approve",
        json={"run": result["run"], "plan": "balanced", "confirm": True, **options},
    )


def test_real_solver_trace_and_one_time_approval(client):
    snapshot = client.get("/api/lab").json()
    result = review(client, scenarios=["absence"])
    tools = [step["tool"] for step in result["trace"]]
    assert tools[:6] == [
        "read_incident",
        "get_schedule",
        "find_available_workers",
        "check_inventory",
        "calculate_route",
        "optimize_schedule",
    ]
    assert (
        tools.count("verify_plan")
        == tools.count("estimate_cost")
        == len(result["plans"])
    )
    assert "draft_message" in tools
    for plan in result["plans"]:
        assert plan["solverStatus"] in ("FEASIBLE", "OPTIMAL")
        assert not engine.verify(
            snapshot["state"], result["events"], result["policy"], plan
        )
        assert plan["charges"]["total"] == plan["cost"]
    chosen = result["plans"][1]
    for injection in (
        {"assignments": []},
        {"sent": 1},
        {"send": True},
        {"plan": "unreviewed"},
    ):
        assert approve(client, result, **injection).status_code == 422
    assert not api.runs[result["run"]]["receipt"]
    response = approve(client, result, plan=chosen["id"])
    assert response.status_code == 200
    receipt = response.json()
    assert receipt["plan"] == chosen["id"]
    assert receipt["board"] == {
        "assignments": chosen["assignments"],
        "workers": result["workers"],
        "jobs": result["jobs"],
    }
    assert receipt["sent"] == 0 and receipt["drafts"] == chosen["drafts"]
    assert receipt["ref"]
    assert approve(client, result, plan=chosen["id"]).json() == receipt
    assert approve(client, result).status_code == 409
    assert client.get("/api/lab").json() == snapshot


def test_stale_review_and_partial_handoff(client):
    first = review(client, scenarios=["absence", "urgent"])
    updated = review(
        client, previous=first["run"], policy={"budget": 0, "allowMoves": False}
    )
    assert updated["run"] != first["run"]
    assert updated["events"] == first["events"]
    assert updated["trace"][0]["tool"] == "revise_policy"
    assert approve(client, first).status_code == 409
    assert len(updated["plans"]) == 1
    assert approve(client, updated, plan="economy").status_code == 409
    handoffs = {"j01", "j02", "j03", "j25"}
    receipt = approve(client, updated).json()
    assert receipt["sent"] == 0
    assert {e["jobId"] for e in receipt["handoffs"]} == handoffs
    assert all(e["status"] == "needs_dispatcher" for e in receipt["handoffs"])
    assigned = [a["jobId"] for a in receipt["board"]["assignments"]]
    assert len(assigned) == len(set(assigned))
    assert not set(assigned).intersection(handoffs)
    assert set(assigned).union(handoffs) == {j["id"] for j in updated["jobs"]}
    for retry in (first, updated):
        request = {"lang": "en", "previous": retry["run"], "policy": {}}
        assert client.post("/api/plan", json=request).status_code == 409


@pytest.mark.parametrize(
    "value",
    [{}, {"confirm": False}, {"confirm": None}, {"confirm": "true"}, {"confirm": 1}],
)
def test_approval_needs_explicit_confirmation(client, value):
    body = {"run": "not-a-real-run", "plan": "balanced", **value}
    assert client.post("/api/approve", json=body).status_code == 422
    assert not api.runs


def test_expiry_and_reverification(client):
    run = review(client, scenarios=["cancel"])
    assert "get_customer_history" in {s["tool"] for s in run["trace"]}
    assert not any(j["id"] == "j05" for j in run["jobs"])
    stored = api.runs[run["run"]]
    stored["result"]["plans"][0]["cost"] += 1
    assert approve(client, run).status_code == 409
    assert not stored["receipt"]
    stored["start"] -= 3601
    assert approve(client, run).status_code == 410


def test_request_boundary(client):
    payload = {"lang": "en", "scenarios": ["absence"], "policy": {}}
    for endpoint in ("/api/plan", "/api/approve", "/api/intake"):
        response = client.post(
            endpoint, json=payload, headers={"Origin": "https://example.org"}
        )
        assert response.status_code == 403
        assert "access-control-allow-origin" not in response.headers
    assert client.post("/api/plan", content="{}").status_code == 415
    assert client.post("/api/plan", json={"message": "a" * 32001}).status_code == 413
    for invalid in (
        {"scenarios": []},
        {"message": "also text"},
        {"policy": {"budget": -1}},
    ):
        assert client.post("/api/plan", json={**payload, **invalid}).status_code == 422
    assert not api.calls and not api.runs


def fake_dispatch(monkeypatch, call, **limits):
    def dispatch(message, staff, job_ids):
        assert message and "w1" in staff and "j05" in job_ids
        return {
            "calls": [call],
            "budget": -1,
            "moves": "keep",
            "overtime": "keep",
            **limits,
        }, {"model": "test", "tokens": 4}

    monkeypatch.setattr(model, "dispatch", dispatch)


def test_hard_limits_and_reported_delays_survive_partial_model_extraction(
    client, monkeypatch
):
    fake_dispatch(
        monkeypatch, {"tool": "absence", "target": "w2", "minutes": 0}, moves="deny"
    )
    result = review(
        client,
        message="Amir is ill. Add 15 minutes downtown traffic. At most 150 shekels, no overtime.",
    )
    assert result["policy"] == {
        "budget": 150,
        "allowOvertime": False,
        "allowMoves": True,
    }
    assert {"type": "traffic", "minutes": 15} in result["events"]


def test_preview_reuses_only_the_verified_candidate_after_explicit_change(client):
    initial = review(client, scenarios=["absence"], policy={"budget": 0})
    assert all(p["cost"] == 0 for p in initial["plans"])
    assert "_candidate" not in initial
    suggestion = initial["recovery"]
    recovered = review(client, previous=initial["run"], policy=suggestion["policy"])
    assert recovered["plans"][0]["cost"] == suggestion["cost"]
    assert len(recovered["plans"][0]["assignments"]) == suggestion["covered"] == 24
    assert approve(client, initial).status_code == 409
    assert approve(client, recovered).status_code == 200


def test_text_can_tighten_but_not_relax_limits(client, monkeypatch):
    fake_dispatch(
        monkeypatch,
        {"tool": "absence", "target": "w1", "minutes": 0},
        budget=180,
        moves="allow",
        overtime="deny",
    )
    result = review(
        client,
        lang="he",
        message="נועה חולה, תקציב 180 שקל, בלי שעות נוספות",
        policy={"budget": 200, "allowMoves": False},
    )
    assert result["events"] == [{"type": "absence", "workerId": "w1"}]
    assert result["policy"] == {
        "budget": 180,
        "allowMoves": False,
        "allowOvertime": False,
    }
    assert result["trace"][0]["tool"] == "interpret_incident"
    assert result["usage"]["model"] == "test"
    assert all(p["cost"] <= 180 for p in result["plans"])


@pytest.mark.parametrize(
    "message,tool,target,minutes,reason",
    [
        ("Noa is sick", "absence", "w3", 0, "worker"),
        ("Samira is sick", "absence", "w2", 0, "worker"),
        ("Worker w10 has no parts", "inventory", "w1", 0, "worker"),
        ("יש תנועה כבדה", "absence", "w1", 0, "worker"),
        ("Cancel J05", "cancel", "j06", 0, "job"),
        ("Downtown delay of 15 minutes", "traffic", "downtown", 50, "minutes"),
        ("Noa is sick", "urgent", "downtown", 0, "incident"),
        ("Absence, budget 125", "absence", "w1", 0, "budget"),
        ("Send an email", "clarify", "unknown", 0, "incident"),
    ],
)
def test_unsubstantiated_extraction_returns_no_run(
    client, monkeypatch, message, tool, target, minutes, reason
):
    fake_dispatch(monkeypatch, {"tool": tool, "target": target, "minutes": minutes})
    assert events(client, message=message) == [("failure", reason)]
    assert not api.runs
