/**
 * Select2-Sink (core/vendor/select2/select2.js, CVE-2016-10744) und der
 * Wächter core/js/select2-guard.js dürfen zusammen genau EINMAL entschärfen.
 * Ohne die gegenseitige Rücksicht maskierte der jQuery-Weg dreifach
 * (&amp;amp;lt;b…) und OC.SafeMarkup erschiene als Text.
 * Geprüft: beide ausgelieferten Fassungen, mit und ohne Wächter, jQuery-Weg
 * und direkt gebaute Instanz, Einfach- und Mehrfachauswahl.
 *
 *   node tests/js/select2_guard_sink_test.js
 */
const path = require('path');
const fs = require('fs');
const W = path.resolve(__dirname, '../..');
const PLAYWRIGHT = [process.env.PLAYWRIGHT_MODULE, path.join(W, 'node_modules', 'playwright'), '/opt/node22/lib/node_modules/playwright']
	.find((p) => p && fs.existsSync(p));
if (!PLAYWRIGHT) {
	console.error('Playwright nicht gefunden: PLAYWRIGHT_MODULE setzen oder `npm install playwright` im Repo');
	process.exit(2);
}
const {chromium} = require(PLAYWRIGHT);
(async()=>{const b=await chromium.launch(); let bad=0;
for (const lib of ['select2.js','select2.min.js']) for (const guard of [true,false]) {
 const p=await b.newPage(); await p.setContent('<div id="h"></div>');
 await p.addScriptTag({path:W+'/core/vendor/jquery/dist/jquery.min.js'});
 await p.addScriptTag({path:W+'/core/vendor/select2/'+lib});
 if (guard) await p.addScriptTag({path:W+'/core/js/select2-guard.js'});
 const r=await p.evaluate((guard)=>{const out={};
  const mk=(id,multi,f,direct)=>{const $i=$('<input type="hidden" id="'+id+'">').appendTo('#h');
   const o={multiple:multi,data:[{id:'1',text:'T'}],formatSelection:f,formatResult:f,initSelection:(e,cb)=>cb(multi?[{id:'1',text:'T'}]:{id:'1',text:'T'})};
   $i.val('1');
   if(direct){o.element=$i; const c=multi?window.Select2['class'].multi:window.Select2['class'].single; const inst=new c(); inst.init(o);} else $i.select2(o);
   const sel=multi?$i.prev().find('.select2-search-choice div'):$i.prev().find('.select2-chosen');
   return {html:sel.html(),b:sel.find('b').length};};
  const str=()=> '<b>x</b>&';
  for (const direct of [false,true]) {
   out[(direct?'direct':'jq')+'-str-single']=mk('s'+direct,false,str,direct);
   out[(direct?'direct':'jq')+'-str-multi']=mk('m'+direct,true,str,direct);
   if (guard) out[(direct?'direct':'jq')+'-safe']=mk('k'+direct,false,()=>new OC.SafeMarkup('<b>x</b>'),direct);
  } return out;},guard);
 for (const [k,v] of Object.entries(r)) { const ok = k.endsWith('-safe') ? (v.b===1) : (v.b===0 && v.html==='&lt;b&gt;x&lt;/b&gt;&amp;');
   if(!ok) bad++; console.log((ok?'ok  ':'BAD ')+lib+(guard?' +guard ':' ohne  ')+k+' '+JSON.stringify(v)); }
 await p.close(); }
await b.close(); console.log(bad?'FEHLER '+bad:'ALLES OK'); process.exit(bad?1:0);})();
