/* A small evaluator for dev/firebase-rules.json, enough to run the app's tests
   under the real rule set. It is not Firebase: publish-time syntax checks and
   anything outside the operators these rules use still need the real console.
   canWrite(rules, before, after, paths, auth, now) -> [] or the denied paths */
(function(g){
  function Snap(root, path){ this.r = root; this.p = path; }
  Snap.prototype = {
    val: function(){ var n = this.r; for(var i=0;i<this.p.length;i++){ if(n === null || typeof n !== "object") return null; n = n[this.p[i]]; if(n === undefined) return null; } return n === undefined ? null : n; },
    exists: function(){ return this.val() !== null; },
    child: function(q){ if(typeof q !== "string") throw new Error("child() needs a string"); return new Snap(this.r, this.p.concat(q.split("/").filter(Boolean))); },
    parent: function(){ return new Snap(this.r, this.p.slice(0,-1)); }
  };
  var cache = {};
  function run(expr, vars){
    var names = Object.keys(vars), key = names.join()+expr;
    /* rules compare strictly, and an ordering between unlike types is an error */
    var js = cache[key] || (cache[key] = new Function(names.join(","), "return ("+expr
      .replace(/\.matches\((\/.*?\/)\)/g, ".match($1)").replace(/ == /g, " === ").replace(/ != /g, " !== ")
      .replace(/(\S*\.child\('[^']+'\)\.val\(\)) > (now - \d+|root\.child\('[^']+'\)\.val\(\))/g, "gt($1, $2)")+")"));
    try{ return !!js.apply(null, names.map(function(n){ return vars[n]; })); }catch(e){ return false; }
  }
  function gt(a, b){ if(a === null || typeof a !== typeof b) throw new Error("type"); return a > b; }
  g.rulesCanWrite = function(rules, before, after, paths, auth, now){
    return paths.filter(function(path){
      var segs = path.split("/").filter(Boolean), node = rules.rules, vars = {auth:auth, now:now, gt:gt, root:new Snap(before, [])}, granted = false, valid = true;
      for(var i=0;i<=segs.length;i++){
        if(node[".write"] !== undefined || node[".validate"] !== undefined){
          vars.data = new Snap(before, segs.slice(0,i)); vars.newData = new Snap(after, segs.slice(0,i));
          if(node[".write"] !== undefined && run(node[".write"], vars)) granted = true;
          if(node[".validate"] !== undefined && vars.newData.exists() && !run(node[".validate"], vars)) valid = false;
        }
        if(i === segs.length) break;
        var next = node[segs[i]];
        if(!next){ var w = Object.keys(node).filter(function(k){ return k[0] === "$"; })[0]; if(!w) break; vars[w] = segs[i]; next = node[w]; }
        node = next;
      }
      return !(granted && valid);
    });
  };
})(typeof window === "undefined" ? module.exports : window);
