"""Interpret one incident, gather evidence, solve and verify before requesting approval."""

import re
from time import monotonic

from . import engine, model, tools


class Clarify(ValueError):
    pass


def interpret(message, state, policy):
    staff = {w["id"]: w["name"] for w in state["workers"]}
    ids = [j["id"] for j in state["jobs"]]
    response, usage = model.dispatch(message, staff, ids)
    text = message.lower()

    def said(rx):
        return re.search(rx, text, flags=re.IGNORECASE)

    updated = policy.copy()
    # An inferred suggestion may tighten, but never silently relax, an operator's limits.
    if said(
        r"\bbudget|\bcost|\bshekels?\b|\bils\b|₪|תקציב|שקל|עלות|(?<!\w)ש[״\x22]?ח(?!\w)"
    ):
        cap = response.get("budget")
        currency = r'(?:₪|שקל(?:ים)?|ש[״"]?ח|shekels?\b|ils\b)'
        bound = said(
            rf"(?<![\d.,])(\d{{1,5}})\s*{currency}|{currency}\s*(\d{{1,5}})(?![\d.,])"
        )
        if bound:
            cap = int(bound[1] or bound[2])
        if said(r"בלי עלות|ללא עלות|no (?:extra )?cost|zero (?:extra )?cost"):
            cap = 0
        if (
            type(cap) is int
            and 0 <= cap <= 2000
            and (
                said(rf"(?<!\d){cap}(?!\d)")
                or (cap == 0 and said("ללא עלות|בלי עלות|no cost|zero"))
            )
        ):
            updated["budget"] = min(cap, policy["budget"])
        else:
            raise Clarify("budget")
    if said("overtime|שעות נוספות") and (
        response.get("overtime") == "deny"
        or said("without overtime|no overtime|בלי שעות נוספות|ללא שעות נוספות")
    ):
        updated["allowOvertime"] = False
    if said(
        "להזיז|לשנות תור|לשנות ביקור|הזזת|reschedul|move|change.*(visit|appoint)|bookings"
    ) and (
        response.get("moves") == "deny"
        or said("לא להזיז|בלי להזיז|בלי לשנות|don't move|do not move|no reschedul")
    ):
        updated["allowMoves"] = False
    events = []
    for call in response.get("calls", []):
        kind = call["tool"]
        target = call["target"]
        event = {"type": kind}
        if kind in ("absence", "inventory"):
            if target not in staff or not any(
                said(rf"(?<!\w){'[ול]?' if s[0] >= 'א' else ''}{re.escape(s)}(?!\w)")
                for s in [target, *staff[target].values()]
            ):
                raise Clarify("worker")
            event["workerId"] = target
        elif kind == "traffic":
            minutes = call["minutes"]
            if not (1 <= minutes <= 60 and said(rf"(?<!\d){minutes}(?!\d)")):
                raise Clarify("minutes")
            event["minutes"] = minutes
        elif kind == "cancel":
            if target not in ids or not said(
                rf"(?<![a-z0-9])j0?{int(target[1:])}(?![a-z0-9])"
            ):
                raise Clarify("job")
            event["jobId"] = target
        elif kind == "urgent":
            if not said("fiber|fibre|סיב|אופט"):
                raise Clarify("incident")
        else:
            raise Clarify("incident")
        if event not in events:
            events.append(event)
    # Cross-check explicit delays even when another event dominated extraction.
    if said(r"תנועה|פקק|עיכוב|עומס|נסיעה|traffic|delay|roadwork"):
        duration = said(r"(?<!\d)(\d+)[ -]*(?:דקות|min(?:ute)?s?\b)")
        if duration:
            if not 1 <= int(duration[1]) <= 60:
                raise Clarify("minutes")
            events = [e for e in events if e["type"] != "traffic"]
            events.append({"type": "traffic", "minutes": int(duration[1])})
    if not events and updated == policy:
        raise Clarify("incident")
    return events, updated, usage


def clock(minute):
    return f"{minute // 60:02}:{minute % 60:02}"


async def run(message, selected, earlier, policy, lang, notify, recovered=None):
    trace = []

    def log(tool, args, output, started):
        row = {
            "tool": tool,
            "input": args,
            "output": output,
            "ms": round((monotonic() - started) * 1000),
        }
        trace.append(row)
        notify(row)

    async def invoke(tool, args, summarize=lambda x: x):
        t = monotonic()
        response = await tools.server.call_tool(tool, args)
        data = response.structured_content
        if not isinstance(data, dict):
            raise TypeError("No result from " + tool)
        log(tool, args, summarize(data), t)
        return data

    t = monotonic()
    state = engine.initial_state()
    if not message and not selected and earlier:
        events = []
        usage = {"model": None, "tokens": 0}
        log("revise_policy", {}, policy, t)
    elif selected:
        events = [
            e
            for scenario in engine.scenarios()
            if scenario["id"] in selected
            for e in scenario["events"]
        ]
        if not events or set(selected) - {s["id"] for s in engine.scenarios()}:
            raise Clarify("incident")
        usage = {"model": None, "tokens": 0}
        log("read_incident", {"scenarios": selected}, events, t)
    else:
        import asyncio

        events, policy, usage = await asyncio.to_thread(
            interpret, message, state, policy
        )
        log(
            "interpret_incident",
            {"language": lang},
            {"events": events, "policy": policy, **usage},
            t,
        )
    combined = []
    for event in earlier + events:
        if event not in combined:
            combined.append(event)
    if not combined or len(combined) > 8:
        raise Clarify("incident")
    state = await invoke(
        "get_schedule",
        {},
        lambda s: {
            "visits": len(s["jobs"]),
            "crew": len(s["workers"]),
            "travel": s["travel"],
        },
    )
    args = {"events": combined}
    for event in combined:
        if event["type"] == "cancel":
            await invoke("get_customer_history", {"jobId": event["jobId"]})
    await invoke("find_available_workers", args)
    if any(e["type"] in ("urgent", "absence", "inventory") for e in combined):
        await invoke("check_inventory", args)
    await invoke(
        "calculate_route",
        args,
        lambda values: {
            k: {"nearest": min(v.values()), "furthest": max(v.values())}
            for k, v in values.items()
        },
    )
    result = await invoke(
        "optimize_schedule",
        {**args, "policy": policy},
        lambda result: [
            {
                "id": p["id"],
                "covered": len(p["assignments"]),
                "status": p["solverStatus"],
            }
            for p in result["plans"]
        ],
    )
    # A time-bounded search under a tighter budget can miss a solution it
    # already found. Keep and reverify the exact plan shown in the preview.
    if recovered:
        if engine.verify(state, combined, policy, recovered):
            raise Clarify("stale")
        recovered = {**recovered, "id": "balanced", "solverStatus": "FEASIBLE"}
        others = [
            p
            for p in result["plans"]
            if p["id"] != "balanced"
            and p["assignments"] != recovered["assignments"]
            and len(p["unassigned"]) <= len(recovered["unassigned"])
        ]
        result["plans"] = [recovered, *others]
        log(
            "restore_preview",
            {},
            {"covered": len(recovered["assignments"]), "cost": recovered["cost"]},
            monotonic(),
        )
    prior = {a["jobId"]: a for a in state["assignments"]}
    staff = {w["id"]: w for w in result["workers"]}
    jobs = {j["id"]: j for j in result["jobs"]}
    for plan in result["plans"]:
        t = monotonic()
        errors = engine.verify(state, combined, policy, plan)
        if errors:
            raise RuntimeError("Schedule failed verification")
        log("verify_plan", {"id": plan["id"]}, {"errors": errors}, t)
        charges = await invoke(
            "estimate_cost",
            {
                "extraTravel": plan["travel"] - state["travel"],
                "overtime": plan["overtime"],
                "changed": plan["changed"],
                "urgent": sum(a["jobId"] not in prior for a in plan["assignments"]),
            },
        )
        if charges["total"] != plan["cost"]:
            raise RuntimeError("Bill mismatch")
        plan["charges"] = charges
        plan["drafts"] = []
        for a in plan["assignments"]:
            jid = a["jobId"]
            if jid not in prior or any(
                a[k] != prior[jid][k] for k in ["workerId", "start"]
            ):
                plan["drafts"].append(
                    await invoke(
                        "draft_message",
                        {
                            "jobId": jid,
                            "name": staff[a["workerId"]]["name"][lang],
                            "area": jobs[jid]["area"][lang],
                            "hour": clock(a["start"]),
                            "lang": lang,
                        },
                    )
                )
    # Use actual uncovered visits to ask whether a different policy could
    # restore coverage. This probe has no approval token and cannot be applied.
    reference = max(len(p["assignments"]) for p in result["plans"])
    relaxed = {
        "budget": max(policy["budget"], 500),
        "allowMoves": True,
        "allowOvertime": True,
    }
    if reference < len(result["jobs"]) and relaxed != policy:
        probe = await invoke(
            "optimize_schedule",
            {**args, "policy": relaxed},
            lambda r: {
                "purpose": "counterfactual only",
                "covered": max(len(p["assignments"]) for p in r["plans"]),
            },
        )
        candidate = min(probe["plans"], key=lambda p: (len(p["unassigned"]), p["cost"]))
        if len(candidate["assignments"]) > reference and not engine.verify(
            state, combined, relaxed, candidate
        ):
            result["recovery"] = {
                "covered": len(candidate["assignments"]),
                "cost": candidate["cost"],
                "policy": {
                    "allowMoves": policy["allowMoves"] or bool(candidate["changed"]),
                    "allowOvertime": policy["allowOvertime"]
                    or bool(candidate["overtime"]),
                    "budget": max(policy["budget"], candidate["cost"]),
                },
            }
            result["_candidate"] = candidate
    log(
        "request_approval",
        {},
        {"candidates": [p["id"] for p in result["plans"]]},
        monotonic(),
    )
    return {
        **result,
        "policy": policy,
        "events": combined,
        "usage": usage,
        "trace": trace,
    }
