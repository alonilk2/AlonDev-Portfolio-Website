"""Orchestra's synthetic Haifa service day. All times are local minutes from midnight.

Travel is a deterministic estimate, not a live traffic feed. Every route leaves
and returns to the technician's base. A service must finish inside its window.
"""

from collections import Counter, defaultdict
from copy import deepcopy
from math import asin, ceil, cos, radians, sin, sqrt

from ortools.sat.python import cp_model

MAX_OVERTIME = 60
CHANGE_FEE = 40
URGENT_FEE = 60
OVERTIME_RATE = 2


def _text(en, he):
    return {"en": en, "he": he}


def scenarios():
    return [
        {
            "id": "absence",
            "title": _text("Sick day", "היעדרות מהעבודה"),
            "message": _text(
                "Noa called in sick. Cover her three visits today.",
                "נועה חולה היום. מצאו מחליפים לשלוש הקריאות שלה.",
            ),
            "events": [{"type": "absence", "workerId": "w1"}],
        },
        {
            "id": "urgent",
            "title": _text("Fiber outage", "תקלה דחופה בסיב"),
            "message": _text(
                "A downtown office lost its fiber connection. Fix it by 12:05.",
                "משרד בעיר התחתית נותק מהסיב. צריך לסיים את התיקון עד 12:05.",
            ),
            "events": [{"type": "urgent"}],
        },
        {
            "id": "inventory",
            "title": _text("Parts missing", "חוסר בחלקים"),
            "message": _text(
                "Maya's van has no replacement parts. Keep her available for diagnostics.",
                "הרכב של מאיה נשאר בלי חלפים. אפשר לשבץ אותה לבדיקות.",
            ),
            "events": [{"type": "inventory", "workerId": "w3"}],
        },
        {
            "id": "cancel",
            "title": _text("Cancellation", "ביטול ביקור"),
            "message": _text(
                "The customer canceled visit J05. Recalculate the routes.",
                "הלקוח ביטל את הביקור J05. חשבו מחדש את המסלולים.",
            ),
            "events": [{"type": "cancel", "jobId": "j05"}],
        },
        {
            "id": "traffic",
            "title": _text("Roadworks", "עבודות בכביש"),
            "message": _text(
                "Add 20 minutes to each trip to a customer in the downtown zone.",
                "הוסיפו 20 דקות לכל נסיעה ללקוח באזור העיר התחתית.",
            ),
            "events": [{"type": "traffic", "minutes": 20}],
        },
        {
            "id": "shortage",
            "title": _text("No splice kits", "אזלו ערכות הסיבים"),
            "message": _text(
                "Noa and Maya are out, Sami has no parts, and a fiber outage just came in.",
                "נועה ומאיה נעדרות, לסמי אין חלפים והתקבלה קריאת סיב דחופה.",
            ),
            "events": [
                {"type": "absence", "workerId": "w1"},
                {"type": "absence", "workerId": "w3"},
                {"type": "inventory", "workerId": "w6"},
                {"type": "urgent"},
            ],
        },
    ]


def initial_state():
    # Approximate neighborhood coordinates. The people and calls are fictional.
    staff = [
        ("Noa", "נועה", 32.8185, 34.9990, 475, 975, {"splice": 1, "router": 2}),
        ("Amir", "אמיר", 32.8310, 34.9780, 450, 960, {"router": 2, "camera": 2}),
        ("Maya", "מאיה", 32.8080, 34.9970, 480, 1000, {"splice": 2, "battery": 2}),
        ("Daniel", "דניאל", 32.8025, 34.9860, 465, 975, {"battery": 2, "router": 2}),
        ("Roni", "רוני", 32.7900, 34.9610, 480, 1010, {"router": 1, "camera": 2}),
        ("Sami", "סמי", 32.7730, 35.0460, 450, 960, {"splice": 2, "camera": 2}),
        ("Lior", "ליאור", 32.8240, 35.0640, 465, 985, {"battery": 2, "camera": 2}),
        ("Yael", "יעל", 32.8410, 35.0870, 480, 1015, {"battery": 2, "router": 2}),
    ]
    skill = {
        "splice": "fiber",
        "router": "network",
        "camera": "security",
        "battery": "power",
    }
    workers = [
        {
            "id": f"w{i}",
            "name": _text(en, he),
            "lat": lat,
            "lng": lng,
            "shiftStart": start,
            "shiftEnd": end,
            "stock": stock,
            "absent": False,
            "skills": [skill[part] for part in stock],
        }
        for i, (en, he, lat, lng, start, end, stock) in enumerate(staff, 1)
    ]
    areas = {
        "port": _text("Downtown", "העיר התחתית"),
        "hadar": _text("Hadar", "הדר"),
        "bat": _text("Bat Galim", "בת גלים"),
        "german": _text("German Colony", "המושבה הגרמנית"),
        "carmel": _text("Carmel Center", "מרכז הכרמל"),
        "neve": _text("Neve Sha'anan", "נווה שאנן"),
        "matam": _text("Matam", "מת״ם"),
        "tirat": _text("Tirat Carmel", "טירת כרמל"),
        "nesher": _text("Nesher", "נשר"),
        "haim": _text("Kiryat Haim", "קריית חיים"),
        "motzkin": _text("Kiryat Motzkin", "קריית מוצקין"),
        "bialik": _text("Kiryat Bialik", "קריית ביאליק"),
        "yam": _text("Kiryat Yam", "קריית ים"),
    }
    tasks = {
        "splice": _text("Fiber repair", "תיקון סיב"),
        "router": _text("Router replacement", "החלפת נתב"),
        "camera": _text("Camera installation", "התקנת מצלמה"),
        "battery": _text("UPS battery swap", "החלפת סוללת אל־פסק"),
        "fiber": _text("Optical signal test", "בדיקת אות אופטי"),
        "network": _text("Wi-Fi survey", "בדיקת כיסוי אלחוטי"),
        "security": _text("Camera alignment", "כיוון מצלמות"),
        "power": _text("Backup power test", "בדיקת גיבוי חשמל"),
    }
    # Each group of three is the original dispatch sheet for one technician.
    # Area, latitude, longitude, task, booked start, duration, priority.
    visits = [
        ("port", 32.8192, 35.0028, "splice", 495, 85, 2),
        ("hadar", 32.8120, 34.9960, "router", 680, 85, 1),
        ("port", 32.8155, 35.0079, "fiber", 855, 85, 1),
        ("bat", 32.8325, 34.9795, "router", 480, 90, 1),
        ("german", 32.8199, 34.9904, "camera", 660, 100, 2),
        ("bat", 32.8286, 34.9732, "network", 845, 75, 1),
        ("hadar", 32.8075, 35.0007, "battery", 505, 90, 1),
        ("port", 32.8206, 34.9979, "splice", 695, 95, 2),
        ("neve", 32.7948, 35.0149, "power", 875, 85, 1),
        ("carmel", 32.8041, 34.9881, "router", 490, 85, 1),
        ("hadar", 32.8091, 34.9927, "battery", 675, 90, 2),
        ("carmel", 32.7944, 34.9830, "router", 850, 90, 1),
        ("matam", 32.7905, 34.9651, "camera", 510, 95, 2),
        ("tirat", 32.7624, 34.9738, "router", 705, 80, 1),
        ("matam", 32.7885, 34.9607, "security", 885, 75, 1),
        ("nesher", 32.7736, 35.0427, "splice", 475, 85, 1),
        ("neve", 32.7897, 35.0200, "camera", 660, 95, 1),
        ("nesher", 32.7798, 35.0539, "fiber", 840, 90, 2),
        ("haim", 32.8243, 35.0581, "battery", 495, 85, 2),
        ("motzkin", 32.8373, 35.0776, "camera", 675, 95, 1),
        ("haim", 32.8309, 35.0620, "security", 860, 80, 1),
        ("bialik", 32.8375, 35.0907, "router", 505, 95, 2),
        ("yam", 32.8492, 35.0695, "battery", 690, 90, 1),
        ("bialik", 32.8495, 35.0891, "network", 875, 90, 1),
    ]
    jobs, bookings = [], []
    for i, (zone, lat, lng, task, start, duration, priority) in enumerate(visits):
        jid = f"j{i + 1:02d}"
        job = {
            "id": jid,
            "title": tasks[task],
            "lat": lat,
            "lng": lng,
            "area": areas[zone],
            "duration": duration,
            "priority": priority,
            "skill": skill.get(task, task),
            "start": max(450, start - 65),
            "end": start + duration + 65,
            "downtown": zone in ("port", "german"),
        }
        if task in skill:
            job["part"] = task
        jobs.append(job)
        bookings.append(
            {"jobId": jid, "workerId": workers[i // 3]["id"], "start": start}
        )
    assignments, _, _ = _routes(workers, jobs, bookings)
    return deepcopy({"workers": workers, "jobs": jobs, "assignments": assignments})


def _by_id(items):
    return {item["id"]: item for item in items}


def _apply(state, events):
    workers = _by_id(deepcopy(state["workers"]))
    jobs = _by_id(deepcopy(state["jobs"]))
    next_id = (
        max(
            [24]
            + [
                int(jid[1:])
                for jid in jobs
                if jid.startswith("j") and jid[1:].isdigit()
            ]
        )
        + 1
    )
    for event in events:
        kind = event["type"]
        if kind in ("absence", "inventory"):
            wid = event.get("workerId") or ("w1" if kind == "absence" else "w3")
            if wid not in workers:
                raise ValueError(f"Unknown worker: {wid}")
            if kind == "absence":
                workers[wid]["absent"] = True
            else:
                workers[wid]["stock"] = dict.fromkeys(workers[wid]["stock"], 0)
        elif kind == "cancel":
            jid = event.get("jobId") or "j05"
            if jid not in jobs:
                raise ValueError(f"Unknown job: {jid}")
            del jobs[jid]
        elif kind == "urgent":
            jid = f"j{next_id:02d}"
            next_id += 1
            jobs[jid] = {
                "id": jid,
                "title": _text("Urgent fiber outage", "ניתוק סיב דחוף"),
                "lat": 32.8181,
                "lng": 35.0054,
                "area": _text("Downtown", "העיר התחתית"),
                "duration": 75,
                "start": 605,
                "end": 725,
                "priority": 3,
                "skill": "fiber",
                "part": "splice",
                "downtown": True,
                "delay": max(
                    (j.get("delay", 0) for j in jobs.values() if j.get("downtown")),
                    default=0,
                ),
            }
        elif kind == "traffic":
            minutes = event.get("minutes", 20)
            if type(minutes) is not int or not 1 <= minutes <= 60:
                raise ValueError("Traffic delay must be 1–60 minutes")
            for job in jobs.values():
                if job.get("downtown"):
                    job["delay"] = job.get("delay", 0) + minutes
        else:
            raise ValueError(f"Unknown event: {kind}")
    return list(workers.values()), list(jobs.values())


def apply_events(state, events):
    workers, jobs = _apply(state, events)
    return {"workers": workers, "jobs": jobs}


def travel_minutes(a, b):
    # Great-circle distance × 1.3 for street layout at 30 km/h, plus parking.
    lat_a, lat_b = radians(a["lat"]), radians(b["lat"])
    h = (
        sin((lat_b - lat_a) / 2) ** 2
        + cos(lat_a) * cos(lat_b) * sin(radians(b["lng"] - a["lng"]) / 2) ** 2
    )
    km = 2 * 6371 * asin(sqrt(h))
    return 5 * ceil((5 + km * 2.6) / 5) + b.get("delay", 0)


def _routes(workers, jobs, bookings):
    """Recompute travel from ordered stops. Never trust a submitted travel total."""
    work = _by_id(jobs)
    by_worker = defaultdict(list)
    for a in bookings:
        by_worker[a["workerId"]].append(a)
    travel = overtime = 0
    result = []
    for worker in workers:
        stops = sorted(by_worker[worker["id"]], key=lambda a: a["start"])
        prev = worker
        for stop in stops:
            job = work[stop["jobId"]]
            inbound = travel_minutes(prev, job)
            travel += inbound
            result.append({**stop, "travel": inbound, "returnTravel": 0})
            prev = job
        if stops:
            home = travel_minutes(prev, worker)
            result[-1]["returnTravel"] = home
            travel += home
            overtime += max(
                0, stops[-1]["start"] + prev["duration"] + home - worker["shiftEnd"]
            )
    return result, travel, overtime


def route_totals(state):
    _, travel, overtime = _routes(state["workers"], state["jobs"], state["assignments"])
    return {"travel": travel, "overtime": overtime}


def _policy(policy):
    policy = {"budget": 500, "allowMoves": True, "allowOvertime": True, **policy}
    if type(policy["budget"]) is not int or not 0 <= policy["budget"] <= 1_000_000:
        raise ValueError("Budget must be a nonnegative integer in whole shekels")
    if any(type(policy[k]) is not bool for k in ("allowMoves", "allowOvertime")):
        raise ValueError("Policy switches must be boolean")
    return policy


def _previous(state):
    prior = {a["jobId"]: a for a in state["assignments"]}
    _, travel, _ = _routes(state["workers"], state["jobs"], state["assignments"])
    return prior, travel


def _bill(prior, base_travel, work, assignments, travel, overtime):
    moved = urgent = 0
    for a in assignments:
        jid = a["jobId"]
        if jid in prior:
            moved += any(a[key] != prior[jid][key] for key in ("workerId", "start"))
        elif work[jid]["priority"] == 3:
            urgent += 1
    cost = (
        moved * CHANGE_FEE
        + urgent * URGENT_FEE
        + overtime * OVERTIME_RATE
        + max(0, travel - base_travel)
    )
    return moved, cost


def _eligible(worker, job):
    return (
        not worker.get("absent")
        and job["skill"] in worker["skills"]
        and (not job.get("part") or worker["stock"].get(job["part"], 0) > 0)
    )


def _reason(job, workers, prior, policy):
    available = [
        w for w in workers if not w.get("absent") and job["skill"] in w["skills"]
    ]
    if not available:
        return _text(
            "No technician on duty has this skill.", "אין במשמרת צוות עם ההסמכה הנדרשת."
        )
    if not any(_eligible(w, job) for w in available):
        return _text(
            "No qualified technician on duty carries the required part.",
            "לאף איש צוות מוסמך במשמרת אין את החלק הדרוש.",
        )
    if not policy["allowMoves"] and job["id"] in prior:
        return _text(
            "The existing technician and time are locked. Allow moves to reschedule.",
            "השיבוץ והשעה נעולים. אפשרו שינויים כדי לשבץ מחדש.",
        )
    if (
        job["priority"] == 3
        and job["id"] not in prior
        and policy["budget"] < URGENT_FEE
    ):
        return _text(
            f"Dispatch alone costs ₪{URGENT_FEE}, above the budget.",
            f"דמי השיגור לבדם הם ₪{URGENT_FEE}, מעל התקציב.",
        )
    if job["id"] in prior and policy["budget"] < CHANGE_FEE:
        return _text(
            f"A move costs at least ₪{CHANGE_FEE}, above the budget.",
            f"שינוי שיבוץ עולה לפחות ₪{CHANGE_FEE}, מעל התקציב.",
        )
    return _text(
        "No slot selected within the window, available stock, shifts and budget. Review the route.",
        "לא נבחר שיבוץ במסגרת חלון הזמן, המלאי, המשמרות והתקציב. בדקו את המסלול.",
    )


def _model(workers, work, prior, base_travel, policy):
    """Single-depot paths per technician, coupled by a global job and cost model.

    Each selected visit has one incoming and one outgoing leg. A path must
    start at base: strictly increasing service times rule out disconnected
    cycles. Unserved visits stay explicit, so hard policy is never relaxed.
    """
    m = cp_model.CpModel()
    start, missed, changed, displacement, response = {}, {}, [], [], []
    service, drive, extra, dispatch = {}, [], [], []
    cap = MAX_OVERTIME if policy["allowOvertime"] else 0
    for jid, job in work.items():
        lo, hi = job["start"], job["end"] - job["duration"]
        old = prior.get(jid)
        if old and not policy["allowMoves"]:
            lo = hi = old["start"]
        start[jid] = m.new_int_var(lo, hi, f"time_{jid}")
        missed[jid] = m.new_bool_var(f"miss_{jid}")
        choices = []
        for w in workers:
            wid = w["id"]
            if not _eligible(w, job) or (
                old and not policy["allowMoves"] and wid != old["workerId"]
            ):
                continue
            x = service[wid, jid] = m.new_bool_var(f"{wid}_{jid}")
            choices.append(x)
            m.add_hint(x, int(bool(old) and old["workerId"] == wid))
        m.add_exactly_one(choices + [missed[jid]])
        m.add(start[jid] == (old["start"] if old else lo)).only_enforce_if(missed[jid])
        if old:
            m.add_hint(start[jid], old["start"])
            moved = m.new_bool_var(f"moved_{jid}")
            same = service.get((old["workerId"], jid), 0)
            m.add(moved + missed[jid] + same >= 1)
            m.add(start[jid] == old["start"]).only_enforce_if(~moved)
            changed.append(moved)
            delta = m.new_int_var(0, 1440, f"shift_{jid}")
            m.add_abs_equality(delta, start[jid] - old["start"])
            displacement.append(delta)
        elif job["priority"] == 3:
            dispatch.append(1 - missed[jid])
            response.append(start[jid] - lo)

    for w in workers:
        wid = w["id"]
        candidates = [j for j in work if (wid, j) in service]
        if not candidates:
            continue
        for part, quantity in w["stock"].items():
            uses = [service[wid, j] for j in candidates if work[j].get("part") == part]
            if len(uses) > quantity:
                m.add(sum(uses) <= quantity)
        ot = m.new_int_var(0, cap, f"overtime_{wid}")
        extra.append(ot)
        inbound = defaultdict(list)
        outbound = defaultdict(list)
        departures = []
        for j in candidates:
            job = work[j]
            first, last = (
                m.new_bool_var(f"first_{wid}_{j}"),
                m.new_bool_var(f"last_{wid}_{j}"),
            )
            inbound[j].append(first)
            departures.append(first)
            outbound[j].append(last)
            initial = travel_minutes(w, job)
            home = travel_minutes(job, w)
            drive.extend([first * initial, last * home])
            m.add(start[j] >= w["shiftStart"] + initial).only_enforce_if(first)
            m.add(
                start[j] + job["duration"] + home <= w["shiftEnd"] + ot
            ).only_enforce_if(last)
            for k in candidates:
                if j == k:
                    continue
                leg = travel_minutes(job, work[k])
                downtime = job["duration"] + leg
                if job["start"] + downtime + work[k]["duration"] > work[k]["end"]:
                    continue
                arc = m.new_bool_var(f"via_{wid}_{j}_{k}")
                drive.append(arc * leg)
                outbound[j].append(arc)
                inbound[k].append(arc)
                m.add(start[k] >= start[j] + downtime).only_enforce_if(arc)
        m.add_at_most_one(departures)
        for j in candidates:
            m.add(sum(inbound[j]) == service[wid, j])
            m.add(sum(outbound[j]) == service[wid, j])

    more_travel = m.new_int_var(0, policy["budget"], "extra_travel")
    m.add(more_travel >= sum(drive) - base_travel)
    moves, minutes, overtime = sum(changed), sum(drive), sum(extra)
    cost = (
        CHANGE_FEE * moves
        + OVERTIME_RATE * overtime
        + URGENT_FEE * sum(dispatch)
        + more_travel
    )
    m.add(cost <= policy["budget"])
    # Coverage dominates soft preferences. An urgent outage takes precedence
    # over any number of ordinary demo calls. Protect high-priority visits next.
    misses = sum(missed[j] * {1: 10, 2: 11, 3: 1000}[work[j]["priority"]] for j in work)
    delta, wait = sum(displacement), sum(response)
    preference = {
        "balanced": 2 * cost + 5 * overtime + minutes + delta + 2 * wait,
        "economy": 1000 * cost + 2 * minutes + delta + wait,
        "service": delta * 4 + wait * 100 + moves * 10 + minutes + 2 * overtime + cost,
    }
    return m, service, start, missed, misses, preference


def optimize(state, events, policy):
    policy = _policy(policy)
    workers, jobs = _apply(state, events)
    work = _by_id(jobs)
    prior, base_travel = _previous(state)
    m, service, start, missed, misses, preferences = _model(
        workers, work, prior, base_travel, policy
    )
    plans = []
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    # This small routing model has tight booked-time hints. Presolve can
    # spend most of the interactive time limit rebuilding the same arcs.
    solver.parameters.cp_model_presolve = False
    # The deterministic work budget keeps decisions stable across different
    # CPU loads. A separate wall-clock ceiling protects the interactive API.
    solver.parameters.max_deterministic_time = 0.075
    solver.parameters.max_time_in_seconds = 1.5
    solver.parameters.random_seed = 17
    for mode, preference in preferences.items():
        m.minimize(10_000_000 * misses + preference)
        status = solver.solve(m)
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            if not plans:
                raise RuntimeError(
                    f"CP-SAT returned {solver.status_name(status)} without a valid schedule"
                )
            break
        selected = [
            (wid, jid) for (wid, jid), var in service.items() if solver.value(var)
        ]
        bookings = [
            {"workerId": wid, "jobId": jid, "start": solver.value(start[jid])}
            for wid, jid in selected
        ]
        assignments, travel, overtime = _routes(workers, jobs, bookings)
        changed, cost = _bill(prior, base_travel, work, assignments, travel, overtime)
        unassigned = [
            {"jobId": j, "reason": _reason(work[j], workers, prior, policy)}
            for j in work
            if solver.value(missed[j])
        ]
        plans.append(
            {
                "id": mode,
                "assignments": assignments,
                "unassigned": unassigned,
                "cost": cost,
                "changed": changed,
                "overtime": overtime,
                "travel": travel,
                "solverStatus": solver.status_name(status),
            }
        )
        # Other modes must offer a genuinely different allocation, never a
        # trivial one-minute adjustment or an extra missed appointment.
        if not selected:
            break
        m.add(misses <= solver.value(misses))
        m.add(sum(service[key] for key in selected) < len(selected))
    return {"workers": workers, "jobs": jobs, "plans": plans}


def verify(state, events, policy, plan):
    """Independently audit an approval candidate, including all reported metrics."""
    policy = _policy(policy)
    workers, jobs = _apply(state, events)
    staff, work = _by_id(workers), _by_id(jobs)
    prior, base_travel = _previous(state)
    if not isinstance(plan, dict) or any(
        not isinstance(plan.get(k), list) for k in ("assignments", "unassigned")
    ):
        return ["Invalid schedule format"]
    booked, unassigned = plan["assignments"], plan["unassigned"]
    if any(
        not isinstance(a, dict)
        or not isinstance(a.get("jobId"), str)
        or a["jobId"] not in work
        for a in booked + unassigned
    ):
        return ["Unknown, canceled or malformed visit"]
    if any(
        not isinstance(a.get("workerId"), str)
        or a["workerId"] not in staff
        or type(a.get("start")) is not int
        for a in booked
    ):
        return ["Unknown worker or invalid start time"]
    ids = Counter(a["jobId"] for a in booked + unassigned)
    errors = [f"{jid} must occur exactly once" for jid in work if ids[jid] != 1]
    for a in unassigned:
        reason = a.get("reason")
        if not isinstance(reason, dict) or any(
            not isinstance(reason.get(k), str) or not reason[k].strip()
            for k in ("en", "he")
        ):
            errors.append(f"{a['jobId']} has no explanation")

    stops, travel, overtime = _routes(workers, jobs, booked)
    incoming = {a["jobId"]: a for a in booked}
    stock = {wid: Counter(worker["stock"]) for wid, worker in staff.items()}
    available = {wid: worker["shiftStart"] for wid, worker in staff.items()}
    limit = MAX_OVERTIME if policy["allowOvertime"] else 0
    for stop in stops:
        jid, wid, start = stop["jobId"], stop["workerId"], stop["start"]
        visit, w = work[jid], staff[wid]
        finish = start + visit["duration"]
        if w.get("absent"):
            errors.append(f"{wid} is absent")
        if visit["skill"] not in w["skills"]:
            errors.append(f"{wid} lacks the skill for {jid}")
        if part := visit.get("part"):
            stock[wid][part] -= 1
            if stock[wid][part] < 0:
                errors.append(f"{wid} lacks inventory for {jid}")
        if start < visit["start"] or finish > visit["end"]:
            errors.append(f"{jid} outside service window")
        if start < available[wid] + stop["travel"]:
            errors.append(f"{wid} cannot reach {jid} in time")
        if finish + stop["returnTravel"] > w["shiftEnd"] + limit:
            errors.append(f"{wid} exceeds shift limit")
        available[wid] = finish
        for key in ("travel", "returnTravel"):
            if key == "returnTravel" and key not in incoming[jid]:
                continue
            if (
                type(incoming[jid].get(key)) is not int
                or incoming[jid][key] != stop[key]
            ):
                errors.append(f"Incorrect {key} for {jid}")
    moved, cost = _bill(prior, base_travel, work, stops, travel, overtime)
    if not policy["allowMoves"] and moved:
        errors.append("Existing assignments are locked")
    if cost > policy["budget"]:
        errors.append("Budget exceeded")
    for key, expected in {
        "changed": moved,
        "travel": travel,
        "overtime": overtime,
        "cost": cost,
    }.items():
        if type(plan.get(key)) is not int or plan[key] != expected:
            errors.append(f"Incorrect {key} total")
    return errors
