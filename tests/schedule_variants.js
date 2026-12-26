// Run from the repository root with jsc tests/schedule_variants.js
// These synthetic counterexamples reuse the original schedule and pay figures.
// They are a development test, not a blind benchmark or a real-world frequency estimate.
load('engine.js');
(function () {
  'use strict';
  function requireTrue(condition, message) { if (!condition) throw Error(message); }
  function minute(time) { var p = time.split(':'); return +p[0]*60 + +p[1]; }
  function checkCase(worker, replies) {
    var answers = {}, result;
    for (var i=0; i<=5; i++) {
      result = ShiftProof.investigate(worker, answers);
      if (!result.next || i===5) break;
      var key=result.next.key;
      answers[key]=replies[key] == null ? 'unavailable' : replies[key];
    }
    return {verdict: result.conclusion, checks: Object.keys(answers)};
  }
  function claimsShort(v) {
    return (v.type==='supported'||v.type==='partial') && v.owedCents>0;
  }
  var originals=JSON.parse(read('tests/heldout_fresh_8080.json')).filter(function(c){return c.truth.family==='autobreak';});
  requireTrue(originals.length===50,'Expected 50 cases');
  var control=0, falseAlerts=0, unresolved=0, byDays={}, falseIds=[];
  originals.forEach(function(c) {
    var before=checkCase(c.worker,c.oracle).verdict;
    if(claimsShort(before) && before.owedCents===c.truth.owed_cents) control++;
    var w=JSON.parse(JSON.stringify(c.worker)), actual=c.oracle.dailyPaid.split(',').map(function(x){return Math.round(Number(x)*60);});
    // In the altered world the worker followed the schedule except that they
    // left early on the affected shifts. Actual worked minutes equal paid minutes.
    w.recordSource='schedule';
    var replies={dailyPaid:c.oracle.dailyPaid, breakLine:'no', extraDay:'no', rateLines:c.oracle.rateLines};
    var changes=0, mins=0;
    w.shifts.forEach(function(s,i){
      var planned=(minute(s.out)-minute(s.in)+1440)%1440-(s.breakMin||0);
      var delta=planned-actual[i];
      requireTrue(delta===0 || delta===30, c.id+' unexpected time change');
      if(delta) changes++;
      replies['myEvidence:'+i]=delta?'contradicts':'confirms';
      mins+=actual[i];
    });
    requireTrue(w.stub.otHours===0 && mins<=2400 && !w.rateChange, c.id+' outside scope');
    requireTrue(Math.round(w.stub.regHours*60)===mins && Math.round(w.stub.gross*100)===Math.round(mins*Math.round(w.rate*100)/60), c.id+' stub does not match actual work');
    var r=checkCase(w,replies), row=byDays[changes] || (byDays[changes]={n:0,alerts:0});
    row.n++;
    if(claimsShort(r.verdict)){falseIds.push(c.id); falseAlerts++;row.alerts++;}
    else if(r.verdict.type!=='noGap' && r.verdict.type!=='supported') unresolved++;
  });
  print('Original controls with correct positive amount: '+control+'/50');
  print('Correctly paid schedule variants flagged short: '+falseAlerts+'/50. Unresolved: '+unresolved);
  print('By number of shortened shifts: '+JSON.stringify(byDays));
  print('False shortfall IDs: '+falseIds.join(', '));
  var d={rate:16.48,workweekStart:0,recordSource:'memory',period:{start:'2027-01-10',end:'2027-01-16'},
    shifts:[{date:'2027-01-11',in:'16:00',out:'21:00'},{date:'2027-01-13',in:'16:00',out:'21:30'},
      {date:'2027-01-15',in:'17:00',out:'22:00'},{date:'2027-01-16',in:'09:00',out:'15:00',breakMin:30}],
    stub:{regHours:19.5,otHours:0,gross:321.36}};
  var partial=ShiftProof.investigate(d,{dailyPaid:'4.5,?,?,?'}).conclusion;
  // Paid 4 hours on Wed. The note said 5.5h. A corrected punch can say 5h.
  // The binary answer alone cannot distinguish an accurate stub from a 1h gap.
  var conflict=ShiftProof.investigate(d,{dailyPaid:'5,4,5,5.5','myEvidence:1':'contradicts'}).conclusion;
  print('Only Monday known. Expected unresolved: '+JSON.stringify(partial));
  print('Wednesday proof differs, exact time unknown. Expected unresolved: '+JSON.stringify(conflict));
  requireTrue(falseAlerts===0 && !claimsShort(partial) && conflict.type!=='supported' && conflict.type!=='noGap',
     'Premature conclusion(s). Keep unresolved if evidence is insufficient. Review controls to avoid blanket abstention.');
})();
