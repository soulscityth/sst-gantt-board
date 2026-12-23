/* node dev/test_rules.js: allowed and forbidden writes against
   dev/firebase-rules.json, through rules_sim.js (a simulator, not Firebase) */
const {rulesCanWrite} = require("./rules_sim.js"), rules = require("./firebase-rules.json");
const E = {PALM:"napat.kijsana@gmail.com", SIN:"chirasin.ch@gmail.com", KK:"kwanchanok.son@gmail.com", KANTA:"thanaphat.sngn@gmail.com", TT:"tangwanit.tan@gmail.com", X:"stranger@example.com"};
const NOW = 1800000000000, H = 3600000, D = "2027-01-15";
let fails = 0, n = 0;
const clone = x => JSON.parse(JSON.stringify(x));
function put(root, path, v){ const s = path.split("/"); let o = root; s.slice(0,-1).forEach(k => o = o[k] = (o[k] && typeof o[k] === "object") ? o[k] : {}); if(v === null) delete o[s[s.length-1]]; else o[s[s.length-1]] = v; }
function t(want, name, who, db, writes, verified = true){
  const a = clone(db), w = {}; Object.keys(writes).forEach(k => { w["v2/"+k] = writes[k]; put(a, "v2/"+k, writes[k]); });
  const got = !rulesCanWrite(rules, db, a, Object.keys(w), who && {token:{email:E[who], email_verified:verified}}, NOW).length;
  n++; if(got !== want){ fails++; console.log("FAIL", want ? "should allow:" : "should refuse:", name); }
}
const yes = (...a) => t(true, ...a), no = (...a) => t(false, ...a);
const att = (o = {}) => ({id:"KK_"+D, code:"KK", date:D, in:NOW-9*H, ...o});
const req = (o = {}) => ({id:"r1", type:"ot", code:"KK", date:D, from:"18:00", to:"20:00", reason:"x", status:"pending", approver:"SIN", createdBy:"KK", createdAt:NOW, ...o});
const db = (a, r, more = {}) => ({v2:{...(a ? {attendance:{[a.id]:a}} : {}), ...(r ? {requests:{r1:r}} : {}), ...more}});
const A = "attendance/KK_"+D, old = NOW-5*H;

yes("clock in now", "KK", db(), {[A]:att({in:NOW})});
no("clock in with an invented time", "KK", db(), {[A]:att({in:NOW-H})});
no("clock in for somebody else", "TT", db(), {[A]:att({in:NOW})});
no("id and date disagree", "KK", db(), {[A]:att({in:NOW, date:"2027-01-16"})});
no("signed out", null, db(), {[A]:att({in:NOW})});
no("stranger", "X", db(), {[A]:att({in:NOW})});
no("unverified email", "KK", db(), {[A]:att({in:NOW})}, false);
yes("clock out now", "KK", db(att()), {[A+"/out"]:NOW});
no("clock out later than now", "KK", db(att()), {[A+"/out"]:NOW+H});
no("move own clock-in", "KK", db(att()), {[A+"/in"]:NOW-12*H});
no("move own clock-out", "KK", db(att({out:old})), {[A+"/out"]:NOW});
no("replace own record", "KK", db(att({out:old})), {[A]:att({in:NOW-12*H, out:NOW})});
no("delete own record", "KK", db(att()), {[A]:null});
no("director deletes a record", "SIN", db(att()), {[A]:null});
no("director moves own clock-in", "SIN", db({...att(), id:"SIN_"+D, code:"SIN"}), {["attendance/SIN_"+D+"/in"]:NOW-12*H});
no("director moves a clock-in with no request", "SIN", db(att()), {[A+"/in"]:NOW-12*H});
yes("give a reason", "KK", db(att({out:old})), {[A+"/reason"]:"x"});
yes("say the late part was not work", "KK", db(att({out:old})), {[A+"/noWork"]:true});
yes("enter breaks the same day", "KK", db(att({out:old})), {[A+"/breaks"]:[{s:"12:00",e:"12:30"}], [A+"/breakNone"]:null});
no("enter breaks a day later", "KK", db(att({in:NOW-40*H, out:NOW-30*H})), {[A+"/breaks"]:[{s:"12:00",e:"12:10"}]});
no("change breaks after a correction", "KK", db(att({out:old, fixedBy:"r9"})), {[A+"/breakNone"]:true});
no("mark own day as seen", "KK", db(att({out:old})), {[A+"/ackBy"]:"SIN", [A+"/ackAt"]:NOW});
yes("director marks as seen", "SIN", db(att({out:old, reason:"x"})), {[A+"/ackBy"]:"SIN", [A+"/ackAt"]:NOW});
no("director marks as seen in another name", "SIN", db(att({out:old, reason:"x"})), {[A+"/ackBy"]:"PALM", [A+"/ackAt"]:NOW});

const act = (o = {}) => ({id:"a1", code:"KK", date:D, t:"break", at:NOW, ...o});
yes("log an activity", "KK", db(att()), {"acts/a1":act()});
no("activity with an invented time", "KK", db(att()), {"acts/a1":act({at:NOW-H})});
no("activity after clock-out", "KK", db(att({out:old})), {"acts/a1":act()});
no("activity with no clock-in", "KK", db(), {"acts/a1":act()});
no("delete an activity", "KK", db(att(), null, {acts:{a1:act()}}), {"acts/a1":null});
no("move an activity", "KK", db(att(), null, {acts:{a1:act({at:old})}}), {"acts/a1/at":NOW});
no("activity for somebody else", "TT", db(att()), {"acts/a1":act()});

const R = "requests/r1", say = (s, by, k = "decided") => ({[R+"/status"]:s, [R+"/"+k+"By"]:by, [R+"/"+k+"At"]:NOW});
yes("file a request", "KK", db(), {[R]:req()});
no("file as already approved", "KK", db(), {[R]:req({status:"approved"})});
no("file for somebody else", "TT", db(), {[R]:req()});
no("file with a back-dated stamp", "KK", db(), {[R]:req({createdAt:old})});
no("name a non-director as approver", "KK", db(), {[R]:req({approver:"TT"})});
no("name yourself as approver", "SIN", db(), {[R]:req({code:"SIN", createdBy:"SIN"})});
yes("director files own, to the other", "SIN", db(), {[R]:req({code:"SIN", createdBy:"SIN", approver:"PALM"})});
no("approve own request", "KK", db(null, req()), say("approved", "SIN"));
no("director approves own request", "SIN", db(null, req({code:"SIN", createdBy:"SIN", approver:"PALM"})), say("approved", "PALM"));
yes("approver approves", "SIN", db(null, req()), say("approved", "SIN"));
yes("approver rejects", "SIN", db(null, req()), say("rejected", "SIN"));
no("other director approves", "PALM", db(null, req()), say("approved", "PALM"));
no("approver changes the hours while approving", "SIN", db(null, req()), {...say("approved", "SIN"), [R+"/to"]:"23:00"});
no("overturn a decision", "SIN", db(null, req({status:"approved", decidedBy:"SIN", decidedAt:old})), say("rejected", "SIN"));
yes("withdraw", "KK", db(null, req()), {[R+"/status"]:"cancelled"});
no("withdraw once approved", "KK", db(null, req({status:"approved"})), {[R+"/status"]:"cancelled"});
no("change the hours after filing", "KK", db(null, req()), {[R+"/to"]:"23:00"});
no("delete a request", "KK", db(null, req()), {[R]:null});
no("director deletes a request", "SIN", db(null, req()), {[R]:null});
const order = o => req({createdBy:"SIN", ordered:true, status:"consent", ...o});
yes("director asks for OT", "SIN", db(), {[R]:order()});
no("director orders OT without consent", "SIN", db(), {[R]:order({status:"approved", decidedBy:"SIN"})});
yes("director orders an early start", "SIN", db(), {[R]:order({type:"early", status:"approved", decidedBy:"SIN", decidedAt:NOW})});
no("director orders own OT", "SIN", db(), {[R]:order({code:"SIN"})});
no("staff order OT", "TT", db(), {[R]:order({createdBy:"TT", approver:"TT"})});
yes("employee consents", "KK", db(null, order()), {[R+"/consentAt"]:NOW, ...say("approved", "SIN")});
yes("employee declines", "KK", db(null, order()), {[R+"/status"]:"declined", [R+"/consentAt"]:NOW});
no("director consents for the employee", "SIN", db(null, order()), {[R+"/consentAt"]:NOW, ...say("approved", "SIN")});
no("employee stretches the hours while consenting", "KK", db(null, order()), {[R+"/consentAt"]:NOW, [R+"/to"]:"23:00", ...say("approved", "SIN")});

const fixReq = req({type:"fix", from:"09:00", to:"18:00"}), fixed = att({in:NOW-10*H, out:NOW-H, fixedBy:"r1", orig:{in:NOW-9*H, out:0}});
yes("approve a correction and apply it", "SIN", db(att(), fixReq), {...say("approved", "SIN"), [A]:fixed});
yes("approve a correction for a day with no record", "SIN", db(null, fixReq), {...say("approved", "SIN"), [A]:att({in:NOW-10*H, out:NOW-H, fixedBy:"r1"})});
no("apply a correction and drop the original time", "SIN", db(att(), fixReq), {...say("approved", "SIN"), [A]:att({in:NOW-10*H, out:NOW-H, fixedBy:"r1"})});
no("apply a correction that is still pending", "SIN", db(att(), fixReq), {[A]:fixed});
no("apply an old correction again with other times", "SIN", db(att(), {...fixReq, status:"approved", decidedBy:"SIN", decidedAt:old}), {[A]:fixed});
no("employee applies own correction", "KK", db(att(), fixReq), {...say("approved", "SIN"), [A]:fixed});

const lock = d => ({payperiods:{lock:{id:"lock", until:d}}});
no("clock in inside a closed period", "KK", db(null, null, lock("2027-01-25")), {[A]:att({in:NOW})});
yes("clock in after the closed period", "KK", db(null, null, lock("2027-01-14")), {[A]:att({in:NOW})});
no("file into a closed period", "KK", db(null, null, lock(D)), {[R]:req()});
no("approve into a closed period", "SIN", db(null, req(), lock(D)), say("approved", "SIN"));
no("director corrects a closed period", "SIN", db(att(), fixReq, lock(D)), {...say("approved", "SIN"), [A]:fixed});
for(const p of ["payperiods/lock", "camps/c1", "leavebal/KK_2028"]){
  yes("director writes "+p, "PALM", db(), {[p]:{id:"x"}}); no("staff write "+p, "KK", db(), {[p]:{id:"x"}}); no("director deletes "+p, "PALM", {v2:{[p.split("/")[0]]:{[p.split("/")[1]]:{id:"x"}}}}, {[p]:null});
}
yes("director edits the schedule", "SIN", db(), {"schedules/2027-01":{month:"2027-01"}}); no("staff edit the schedule", "KK", db(), {"schedules/2027-01":{month:"2027-01"}});
yes("staff edit a task", "KK", db(), {"tasks/t1":{id:"t1"}}); no("stranger edits a task", "X", db(), {"tasks/t1":{id:"t1"}});
no("unknown path", "SIN", db(), {"nothing/x":1});
console.log(fails ? fails+" of "+n+" FAILED" : "all "+n+" rule checks passed"); process.exit(fails ? 1 : 0);
