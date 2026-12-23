#!/usr/bin/env python3
"""Writes dev/firebase-rules.json, the whole Realtime Database rule set.

People are tied to their Google account here, not through v2/team: everyone on
the team can edit v2/team, so reading it would let one person become another.
A new starter, a new email or a new code means editing TEAM and republishing.

Usage: python3 dev/build_rules.py
"""
import json, os

TEAM = [  # code, account, director
    ("PALM", "napat.kijsana@gmail.com", True),
    ("SIN", "chirasin.ch@gmail.com", True),
    ("KK", "kwanchanok.son@gmail.com", False),
    ("KANTA", "thanaphat.sngn@gmail.com", False),
    ("TT", "tangwanit.tan@gmail.com", False),
]
BOSSES = [c for c, _, b in TEAM if b]

def any_of(xs): return "(" + " || ".join(xs) + ")"
def all_of(xs): return "(" + " && ".join(xs) + ")"
def is_(email): return "auth.token.email == '%s'" % email
def new(f): return "newData.child('%s').val()" % f
def old(f): return "data.child('%s').val()" % f
def same(*fs): return all_of("%s == %s" % (old(f), new(f)) for f in fs)
def eq(f, v): return "%s == %s" % (new(f), v)

SIGNED = "auth != null && "
VERIFIED = "auth != null && auth.token.email_verified == true && "
EVERYONE = any_of(is_(e) for _, e, _ in TEAM)
DIRECTORS = any_of(is_(e) for _, e, b in TEAM if b)
team = {".write": SIGNED + EVERYONE}
directors = {".write": SIGNED + DIRECTORS}

# Closing a pay period moves this date; nothing dated on or before it can change.
UNTIL = "root.child('v2/payperiods/lock/until')"
OPEN = "(!%s.exists() || %s > %s.val())" % (UNTIL, new("date"), UNTIL)
DATED = new("date") + ".matches(/^20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]$/)"

# ---- attendance: a punch is stamped by the server, once, and then fixed ----
def once(f): return any_of([same(f), "(!data.child('%s').exists() && %s)" % (f, eq(f, "now"))])
BREAKS = ["breakNone"] + ["breaks/%d/%s" % (i, k) for i in range(4) for k in "se"]
FEW = "!newData.child('breaks/4').exists()"

def own_punch(code):
    return all_of([
        eq("code", "'%s'" % code), "newData.child('in').exists()", once("in"), once("out"),
        same("fixedBy", "ackBy", "ackAt", "orig/in", "orig/out"), FEW,
        any_of([same(*BREAKS), "(!data.child('fixedBy').exists() && newData.child('out').exists() && %s > now - 43200000)" % new("out")]),
    ])

REQ = "newData.parent().parent().child('requests').child(%s)" % new("fixedBy")
def boss_punch(code):
    """for somebody else: mark a day as seen, or apply a correction that the
    same write (or an earlier one) approved"""
    seen = all_of(["data.exists()", same("in", "out", "date", "reason", "noWork", "fixedBy", "orig/in", "orig/out", *BREAKS),
                   eq("ackBy", "'%s'" % code), eq("ackAt", "now")])
    r = lambda f: REQ + ".child('%s').val()" % f
    fix = all_of(["newData.child('fixedBy').exists()", "%s == 'fix'" % r("type"), "%s == 'approved'" % r("status"),
                  "%s == %s" % (r("code"), new("code")), "%s == %s" % (r("date"), new("date")),
                  "%s == '%s'" % (r("decidedBy"), code), "%s == now" % r("decidedAt"),
                  "(!data.child('in').exists() || %s == %s || (data.child('orig/in').exists() && %s == %s))" % (new("orig/in"), old("in"), new("orig/in"), old("orig/in"))])
    return all_of(["%s != '%s'" % (new("code"), code), FEW, any_of([seen, fix])])

attendance = {"$id": {".write": VERIFIED + "newData.exists() && %s && $id == %s + '_' + %s && %s && " % (DATED, new("code"), new("date"), OPEN) +
    any_of([all_of([is_(e), own_punch(c)]) for c, e, _ in TEAM] + [all_of([is_(e), boss_punch(c)]) for c, e, b in TEAM if b])}}

# ---- camp-day activities: append only ----
ATT = "root.child('v2/attendance/' + %s + '_' + %s)" % (new("code"), new("date"))
acts = {"$id": {".write": VERIFIED + "!data.exists() && newData.exists() && %s && %s && %s && " % (DATED, OPEN, eq("at", "now")) +
    "%s.child('in').exists() && !%s.child('out').exists() && " % (ATT, ATT) +
    any_of(all_of([is_(e), eq("code", "'%s'" % c)]) for c, e, _ in TEAM)}}

# ---- requests: what was asked never changes, only its status moves ----
FIXED = ["id", "type", "code", "date", "dateTo", "from", "to", "leave", "reason", "detail", "evidence", "approver", "createdBy",
         "createdAt", "ordered", "late", "clash", "workInjury", "birthDate", "breaks/0/s", "breaks/0/e"]
def went(a, b): return "%s == '%s' && %s == '%s'" % (old("status"), a, new("status"), b)
def req_rule(code, boss):
    me = "'%s'" % code
    other = [b for b in BOSSES if b != code]
    create = ["!data.exists()", eq("createdAt", "now"), eq("createdBy", me), "!newData.child('decidedBy').exists()"]
    out = [
        all_of(create + [eq("code", me), eq("status", "'pending'"), any_of(eq("approver", "'%s'" % b) for b in other)]),
        all_of([same(*FIXED), same("decidedBy", "decidedAt"), eq("createdBy", me), any_of([went("pending", "cancelled"), went("consent", "cancelled")])]),
        all_of([same(*FIXED), eq("code", me), eq("consentAt", "now"), any_of([
            went("consent", "declined"), "(%s && %s == %s && %s)" % (went("consent", "approved"), new("decidedBy"), new("approver"), eq("decidedAt", "now"))])]),
    ]
    if boss:
        order = ["!data.exists()", eq("createdAt", "now"), eq("createdBy", me), eq("approver", me), eq("ordered", "true"), "%s != %s" % (new("code"), me)]
        out += [
            all_of(order + [any_of([eq("status", "'consent'"), "(%s && %s && %s)" % (eq("status", "'approved'"), eq("type", "'early'"), eq("decidedBy", me))])]),
            all_of([same(*FIXED), eq("approver", me), "%s != %s" % (new("code"), me), any_of([went("pending", "approved"), went("pending", "rejected")]),
                    eq("decidedBy", me), eq("decidedAt", "now")]),
        ]
    return any_of(out)
requests = {"$id": {".write": VERIFIED + "newData.exists() && %s && %s && " % (DATED, OPEN) +
    any_of(all_of([is_(e), req_rule(c, b)]) for c, e, b in TEAM)}}

kept = {"$id": {".write": VERIFIED + "newData.exists() && " + DIRECTORS}}     # directors, no deleting

by_blank = "(!data.child('by').exists() || data.child('by').val() == '' || %s)" % DIRECTORS[1:-1]
hours = {"$id": {".write": SIGNED + EVERYONE + " && " + by_blank,
                 ".validate": "!newData.child('by').exists() || newData.child('by').val() == '' || " + DIRECTORS[1:-1]}}

rules = {"rules": {
    ".read": "auth != null && auth.token.email_verified == true && " + EVERYONE,
    "gcal_sync": team,
    "v2": {
        **{k: team for k in ("meta", "team", "boards", "sections", "tasks", "customers", "staff", "trips", "trips_months")},
        "goals": directors, "schedules": directors, "holidays": directors,
        "attendance": attendance, "acts": acts, "requests": requests,       # phase 2
        "payperiods": kept,                                                  # phase 3
        "camps": kept, "leavebal": kept,                                     # phase 4: night rosters, carried-over leave
        "hours": hours,
        "archive": {"tasks": team, "hours": hours},
    },
}}
if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "firebase-rules.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(rules, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("wrote", out, os.path.getsize(out), "bytes")
