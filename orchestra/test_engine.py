"""Numerical and adversarial checks for the service-day optimizer."""

import json
from collections import Counter
from copy import deepcopy

import pytest

from . import engine


@pytest.fixture(scope="module")
def state():
    return engine.initial_state()


def test_original_day_balances(state):
    assert len(state["workers"]) == 8
    assert len(state["jobs"]) == len(state["assignments"]) == 24
    assert set(Counter(a["workerId"] for a in state["assignments"]).values()) == {3}
    assert all(
        32.75 < point["lat"] < 32.88 and 34.95 < point["lng"] < 35.1
        for point in state["workers"] + state["jobs"]
    )
    assert engine.route_totals(state) == {"travel": 360, "overtime": 0}
    original = {
        **engine.route_totals(state),
        "assignments": state["assignments"],
        "unassigned": [],
        "changed": 0,
        "cost": 0,
    }
    assert engine.verify(state, [], {}, original) == []


@pytest.mark.parametrize("scenario", engine.scenarios(), ids=lambda s: s["id"])
def test_examples_are_distinct_and_valid(state, scenario):
    before = deepcopy(state)
    events = scenario["events"]
    result = engine.optimize(state, events, {})
    assert state == before
    assert json.loads(json.dumps(result)) == result
    top = result["plans"][0]
    assert top["id"] == "balanced"
    assert 1 <= len(result["plans"]) <= 3
    unique = set()
    for plan in result["plans"]:
        assert not engine.verify(state, events, {}, plan)
        assert plan["solverStatus"] in ("FEASIBLE", "OPTIMAL")
        choices = frozenset((a["jobId"], a["workerId"]) for a in plan["assignments"])
        assert choices not in unique
        unique.add(choices)
        assert plan["travel"] == sum(
            a["travel"] + a["returnTravel"] for a in plan["assignments"]
        )
        new = sum(a["jobId"] == "j25" for a in plan["assignments"])
        assert plan["cost"] == (
            40 * plan["changed"]
            + 2 * plan["overtime"]
            + 60 * new
            + max(0, plan["travel"] - 360)
        )
        assert plan["cost"] <= 500
    assignments = {a["jobId"]: a for a in top["assignments"]}
    if scenario["id"] == "absence":
        assert len(result["plans"]) >= 2
        assert not any(a["workerId"] == "w1" for a in assignments.values())
        assert top["changed"] >= 3
    elif scenario["id"] == "urgent":
        assert assignments["j25"]["start"] + 75 <= 725
    elif scenario["id"] == "inventory":
        assert all(
            a["workerId"] != "w3" for a in (assignments["j07"], assignments["j08"])
        )
    elif scenario["id"] == "cancel":
        assert "j05" not in assignments and top["cost"] == 0
        assert len(result["jobs"]) == 23
    elif scenario["id"] == "traffic":
        assert top["travel"] > 360 and top["changed"] >= 1
    elif scenario["id"] == "shortage":
        urgent = next(a for a in top["unassigned"] if a["jobId"] == "j25")
        assert "part" in urgent["reason"]["en"] and "חלק" in urgent["reason"]["he"]
        return
    assert not top["unassigned"]


def test_combined_traffic_applies_to_new_call_regardless_of_order(state):
    events = [{"type": "traffic", "minutes": 17}, {"type": "urgent"}]
    normal = engine.apply_events(state, events)
    reversed_order = engine.apply_events(state, events[::-1])
    assert normal == reversed_order
    assert normal["jobs"][-1]["delay"] == 17
    before = state["jobs"][0]
    assert (
        engine.travel_minutes(before, normal["jobs"][0])
        == engine.travel_minutes(before, before) + 17
    )


def test_locked_schedule_preserves_every_surviving_booking(state):
    policy = {"allowMoves": False, "allowOvertime": False, "budget": 0}
    events = [{"type": "absence"}, {"type": "urgent"}]
    result = engine.optimize(state, events, policy)
    plan = result["plans"][0]
    assert not engine.verify(state, events, policy, plan)
    assert plan["changed"] == plan["cost"] == plan["overtime"] == 0
    assert {a["jobId"] for a in plan["unassigned"]} == {"j01", "j02", "j03", "j25"}
    assert plan["assignments"] == state["assignments"][3:]


def test_all_crew_absent_still_returns_a_complete_audit(state):
    events = [{"type": "absence", "workerId": w["id"]} for w in state["workers"]]
    result = engine.optimize(state, events, {})
    assert len(result["plans"]) == 1
    plan = result["plans"][0]
    assert len(plan["unassigned"]) == 24 and not plan["assignments"]
    assert not engine.verify(state, events, {}, plan)


def test_overtime_includes_drive_back_to_base(state):
    w, j = deepcopy(state["workers"][0]), deepcopy(state["jobs"][0])
    j["start"] = 495
    w["shiftEnd"] = j["start"] + j["duration"]
    single = {"workers": [w], "jobs": [j], "assignments": [state["assignments"][0]]}
    plan = engine.optimize(single, [], {})["plans"][0]
    assert plan["overtime"] == 10 and plan["cost"] == 20
    assert not engine.verify(single, [], {}, plan)
    for policy in ({"allowOvertime": False}, {"budget": 19}):
        assert engine.optimize(single, [], policy)["plans"][0]["unassigned"]
        assert engine.verify(single, [], policy, plan)


def test_stock_is_consumed_once_per_job(state):
    day = deepcopy(state)
    day["jobs"] = [day["jobs"][0], day["jobs"][2]]
    day["workers"] = [day["workers"][0]]
    day["assignments"] = []
    day["jobs"][1]["part"] = "splice"
    assert day["workers"][0]["stock"]["splice"] == 1
    plan = engine.optimize(day, [], {})["plans"][0]
    assert [a["jobId"] for a in plan["unassigned"]] == ["j03"]
    assert not engine.verify(day, [], {}, plan)


def test_approval_rejects_corruption(state):
    plan = {
        **engine.route_totals(state),
        "assignments": deepcopy(state["assignments"]),
        "unassigned": [],
        "changed": 0,
        "cost": 0,
    }
    for key in ("travel", "changed", "cost", "overtime"):
        assert engine.verify(state, [], {}, {**plan, key: 99})
    for edit in (
        {"workerId": "w5"},
        {"travel": 0},
        {"start": 0},
        {"jobId": "j24"},
        {"start": 495.0},
        {"workerId": "w9"},
        {"jobId": "fake"},
    ):
        altered = deepcopy(plan)
        altered["assignments"][0].update(edit)
        assert engine.verify(state, [], {}, altered)
    for event in ({"type": "absence"}, {"type": "cancel"}, {"type": "inventory"}):
        assert engine.verify(state, [event], {}, plan)


@pytest.mark.parametrize(
    "event",
    [
        {"type": "traffic", "minutes": 61},
        {"type": "traffic", "minutes": True},
        {"type": "absence", "workerId": "w19"},
        {"type": "cancel", "jobId": "j37"},
        {"type": "approve"},
    ],
)
def test_unrecognized_operations_fail_closed(state, event):
    with pytest.raises(ValueError):
        engine.apply_events(state, [event])
