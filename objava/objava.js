/* Brza objava – Institut Sveti Ivan Zlatousti
   Izmjene se najprije skupljaju u „Pripremu“ (spremljeno u pregledniku, IndexedDB),
   pregled prikazuje stranicu sa svim izmjenama, a tek „Objavi sve izmjene“ ih šalje na GitHub. */
(function(){
const REPO='institutsvetiivanzlatousti-maker/institut-web',BRANCH='main',DATA='content/sadrzaj.json';
const API='https://api.github.com/repos/'+REPO;
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
let TOKEN='';try{TOKEN=localStorage.getItem('ivz_gh_token')||sessionStorage.getItem('ivz_gh_token')||'';}catch(e){}
let SELT=null,curLang='hr',editMode=true,PAGE_JUMP=null;
let tab='news',img=null,doc=null,EDIT=null,pvReady=false,view=null,timer=null,busy=false,Q=[],LIST=null;
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt=iso=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(iso||'');return m?(+m[3])+'. '+(+m[2])+'. '+m[1]+'.':'';};
const sameItem=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const clean=o=>{Object.keys(o).forEach(k=>{if(o[k]===''||o[k]==null)delete o[k];});return o;};
const KIND={news:['Nova vijest','Ispravak vijesti','Uklanjanje vijesti'],events:['Novo događanje','Ispravak događanja','Uklanjanje događanja'],documents:['Novi dokument','Ispravak dokumenta','Uklanjanje dokumenta']};
const OPTIONAL=['date_end','time','end_time','place','url','image','title_en','description_en','description'];

/* ---------- Strojni prijevod HR → EN (MyMemory, besplatno, bez prijave) ---------- */
const MT_EMAIL='institut.svetiivanzlatousti@gmail.com';
function decodeEnt(s){const t=document.createElement('textarea');t.innerHTML=s;return t.value;}
function chunks(text){const out=[];text.split(/(\n+)/).forEach(seg=>{if(!seg||/^\n+$/.test(seg)||seg.length<=450){out.push(seg);return;}
  let cur='';seg.split(/(?<=[.!?…])\s+/).forEach(sn=>{while(sn.length>450){if(cur){out.push(cur+' ');cur='';}out.push(sn.slice(0,450));sn=sn.slice(450);}if((cur+' '+sn).length>450){out.push(cur+' ');cur=sn;}else cur=cur?cur+' '+sn:sn;});if(cur)out.push(cur);});return out;}
const MT_CACHE={};
async function translate(text){text=String(text||'');if(!text.trim())return '';if(MT_CACHE[text])return MT_CACHE[text];const parts=chunks(text);let res='';
 for(const p of parts){if(!p.trim()){res+=p;continue;}const lead=p.match(/^\s*/)[0],trail=p.match(/\s*$/)[0];
  const r=await fetch('https://api.mymemory.translated.net/get?q='+encodeURIComponent(p.trim())+'&langpair=hr%7Cen&de='+encodeURIComponent(MT_EMAIL));
  const d=await r.json();const st=+d.responseStatus;let t=d.responseData&&d.responseData.translatedText||'';
  if(st!==200||/MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID LANGUAGE PAIR/i.test(t))throw new Error(/ALL AVAILABLE FREE/i.test(t+d.responseDetails)?'Dnevni besplatni prijevodi su potrošeni – pokušajte sutra ili upišite engleski tekst sami.':'Prijevod trenutačno nije dostupan.');
  t=decodeEnt(t);if(/^[A-ZČĆŽŠĐ\s\d.,!?–-]+$/.test(p.trim())&&p.trim().length>3)t=t.toUpperCase();res+=lead+t+trail;}
 MT_CACHE[text]=res;return res;}
let AUTO_EN=true;try{AUTO_EN=localStorage.getItem('ivz_auto_en')!=='0';}catch(e){}
function syncAuto(){$$('.autoEn').forEach(c=>c.checked=AUTO_EN);}
document.addEventListener('change',e=>{if(e.target.classList&&e.target.classList.contains('autoEn')){AUTO_EN=e.target.checked;try{localStorage.setItem('ivz_auto_en',AUTO_EN?'1':'0');}catch(x){}syncAuto();}});
syncAuto();
async function fillEnglish(force){const pairs=[['title','title_en'],['description','description_en']];let did=false;
 for(const [a,b] of pairs){const src=val(a),dst=field(b);if(!dst||!src)continue;if(dst.value.trim()&&!force)continue;dst.value=await translate(src);did=true;}
 if(did){$('#enBox').open=true;send(true);}return did;}
$('#trNow').addEventListener('click',async()=>{const st=$('#status');if(!val('title')&&!val('description')){say(st,'err','Najprije upišite hrvatski tekst.');return;}
 say(st,'info','Prevodim na engleski…');try{await fillEnglish(true);say(st,'ok','Prevedeno ✓ Pregledajte engleski tekst (u pregledu kliknite <b>EN</b>).');}catch(e){say(st,'err',esc(e.message));}});

/* ---------- Spremište pripreme (IndexedDB, uz rezervu u memoriji) ---------- */
const store=(()=>{let dbp=null;
 function db(){return dbp||(dbp=new Promise((res,rej)=>{try{const r=indexedDB.open('ivz-objava',1);r.onupgradeneeded=()=>r.result.createObjectStore('q',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);}catch(e){rej(e);}}));}
 function run(mode,fn){return db().then(d=>new Promise((res,rej)=>{const t=d.transaction('q',mode);const rq=fn(t.objectStore('q'));t.oncomplete=()=>res(rq&&rq.result);t.onerror=()=>rej(t.error);}));}
 return {all:()=>run('readonly',s=>s.getAll()).catch(()=>[]),put:o=>run('readwrite',s=>s.put(o)).catch(()=>{}),del:id=>run('readwrite',s=>s.delete(id)).catch(()=>{}),clear:()=>run('readwrite',s=>s.clear()).catch(()=>{})};})();
const URLS={};function blobUrl(key,blob){return URLS[key]||(URLS[key]=URL.createObjectURL(blob));}
function dropUrls(id){[id+'i',id+'d'].forEach(k=>{if(URLS[k]){URL.revokeObjectURL(URLS[k]);delete URLS[k];}});}
async function qSave(op){const i=Q.findIndex(o=>o.id===op.id);
 if(op.orig)Q.filter(o=>o.id!==op.id&&o.orig&&o.list===op.list&&sameItem(o.orig,op.orig)).forEach(o=>{qDropLocal(o.id);store.del(o.id);});
 if(i>=0){dropUrls(op.id);Q[Q.findIndex(o=>o.id===op.id)]=op;}else Q.push(op);await store.put(op);qBadge();}
function qDropLocal(id){dropUrls(id);Q=Q.filter(o=>o.id!==id);}
async function qDel(id){qDropLocal(id);await store.del(id);qBadge();}
function qBadge(){$('#qTab').innerHTML='Priprema'+(Q.length?'<b class="n">'+Q.length+'</b>':'');}
const izmj=n=>n+' '+(n%10===1&&n%100!==11?'izmjena':(n%10>=2&&n%10<=4&&(n%100<12||n%100>14))?'izmjene':'izmjena');
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);

/* ---------- GitHub ---------- */
async function gh(path,opt){opt=opt||{};const r=await fetch(API+path,{method:opt.method||'GET',body:opt.body,cache:'no-store',headers:Object.assign({'Authorization':'Bearer '+TOKEN,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},opt.body?{'Content-Type':'application/json'}:{})});
 if(!r.ok){let t='';try{t=(await r.json()).message||'';}catch(e){}const e=new Error(t||('HTTP '+r.status));e.status=r.status;throw e;}return r.json();}
function bin2b64(u8){let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s);}
const txt2b64=t=>bin2b64(new TextEncoder().encode(t));
async function blob2b64(b){return bin2b64(new Uint8Array(await b.arrayBuffer()));}
async function readData(path){const j=await gh('/contents/'+(path||DATA)+'?ref='+BRANCH);const raw=atob(j.content.replace(/\s/g,''));return {sha:j.sha,data:JSON.parse(new TextDecoder().decode(Uint8Array.from(raw,c=>c.charCodeAt(0))))};}
async function putFile(path,b64,msg,sha){return gh('/contents/'+path.split('/').map(encodeURIComponent).join('/'),{method:'PUT',body:JSON.stringify(Object.assign({message:msg,content:b64,branch:BRANCH},sha?{sha}:{}))});}
async function changeData(fn,msg,path){for(let n=0;n<3;n++){const {sha,data}=await readData(path);const res=fn(data);
  try{await putFile(path||DATA,txt2b64(JSON.stringify(data,null,2)+'\n'),msg,sha);return res;}catch(e){if((e.status===409||e.status===422)&&n<2)continue;throw e;}}}
function errText(e){if(e.status===401)return 'Ključ ne vrijedi ili je istekao. Kliknite „Odjava“ i upišite novi ključ.';
 if(e.status===403||e.status===404)return 'Ključ nema dopuštenje za pisanje. Na GitHubu provjerite: repozitorij institut-web, Contents: Read and write.';
 if(e.status===413)return 'Datoteka je prevelika.';if(!navigator.onLine)return 'Nema internetske veze.';return 'Greška: '+e.message;}
function say(el,cls,html){el.className='status show '+cls;el.innerHTML=html;}

/* ---------- Prijava ---------- */
function showApp(){$('#loginBox').hidden=true;$('#appBox').hidden=false;$('#logout').hidden=false;}
function showLogin(){$('#loginBox').hidden=false;$('#appBox').hidden=true;$('#logout').hidden=true;}
function keep(t,remember){try{localStorage.removeItem('ivz_gh_token');sessionStorage.removeItem('ivz_gh_token');(remember?localStorage:sessionStorage).setItem('ivz_gh_token',t);}catch(e){}}
async function useToken(t,remember){TOKEN=t;const r=await gh('');if(r.permissions&&r.permissions.push===false)throw Object.assign(new Error(''),{status:403});await readData();keep(t,remember);showApp();send(true);}
$('#loginBtn').addEventListener('click',async()=>{const t=$('#tokenIn').value.trim();if(!t){say($('#loginStatus'),'err','Upišite ključ.');return;}
 say($('#loginStatus'),'info','Provjeravam…');try{await useToken(t,true);$('#tokenIn').value='';$('#loginStatus').className='status';}catch(e){TOKEN='';say($('#loginStatus'),'err',esc(errText(e)));}});
$('#tokenIn').addEventListener('keydown',e=>{if(e.key==='Enter')$('#loginBtn').click();});
$('#pinBtn').addEventListener('click',async()=>{const pin=$('#pinIn').value.trim();const st=$('#loginStatus');if(!pin){say(st,'err','Upišite PIN.');return;}
 $('#pinBtn').disabled=true;say(st,'info','Provjeravam…');
 try{const r=await fetch('/api/prijava',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lozinka:pin})});let d={};try{d=await r.json();}catch(e){}
  if(r.status===401){say(st,'err','Pogrešan PIN.');$('#pinIn').select();return;}
  if(r.status===429){say(st,'err','Previše pogrešnih pokušaja. Pričekajte 15 minuta pa pokušajte ponovno.');return;}
  if(!r.ok||!d.kljuc){say(st,'err','Prijava PIN-om još nije postavljena u Netlifyju (vidi UPUTE.md). Do tada se prijavite <a href="#" class="toTok">GitHub ključem</a>.');$$('.toTok').forEach(a=>a.addEventListener('click',ev=>{ev.preventDefault();showTokenMode(true);}));return;}
  await useToken(d.kljuc,$('#remember').checked);$('#pinIn').value='';st.className='status';}
 catch(e){TOKEN='';say(st,'err',esc(e.status?errText(e):'Nema veze s poslužiteljem. Provjerite internet i pokušajte ponovno.'));}
 finally{$('#pinBtn').disabled=false;}});
$('#pinIn').addEventListener('keydown',e=>{if(e.key==='Enter')$('#pinBtn').click();});
function showTokenMode(on){$('#tokenMode').hidden=!on;$('#pinMode').hidden=on;$('#loginStatus').className='status';(on?$('#tokenIn'):$('#pinIn')).focus();}
$('#toToken').addEventListener('click',e=>{e.preventDefault();showTokenMode(true);});
$('#toPin').addEventListener('click',e=>{e.preventDefault();showTokenMode(false);});
$('#logout').addEventListener('click',()=>{if(!confirm('Odjaviti se? Sljedeći put ćete trebati ponovno upisati PIN.'+(Q.length?'\n\nPripremljene izmjene ostaju spremljene.':'')))return;try{localStorage.removeItem('ivz_gh_token');sessionStorage.removeItem('ivz_gh_token');}catch(e){}TOKEN='';showLogin();});

/* ---------- Obrazac ---------- */
const FORM_TABS=['news','events','documents'];
const PAGES=[['pocetna','Naslovnica'],['o-institutu','O Institutu'],['studij-duhovnosti','Studij'],['projekti','Projekti'],['prica-pored-grica','Priča pored Griča'],['novosti','Novosti'],['dokumenti','Dokumenti'],['donacije','Donacije'],['kontakt','Kontakt'],['privatnost','Privatnost']];
const PAGE_NAME=Object.fromEntries(PAGES.concat([['podnozje','Podnožje'],['izbornik','Izbornik']]));
function field(k){return $$('#form [data-k="'+k+'"]').find(el=>!el.closest('[data-for]')||el.closest('[data-for]').dataset.for.split(' ').includes(tab));}
function val(k){const el=field(k);return el?el.value.trim():'';}
function setTab(t){tab=t;$$('.tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===t)));
 const isForm=FORM_TABS.includes(t);$('#form').hidden=!isForm;$('#listBox').hidden=t!=='list';$('#queueBox').hidden=t!=='queue';$('#pageBox').hidden=t!=='page';
 if(t==='list')loadList();if(t==='queue')renderQueue();if(t==='page'&&!(view&&view.startsWith('@')))PAGE_JUMP='pocetna';$('#pvHint').innerHTML=t==='page'?'Prijeđite mišem preko teksta i <b>kliknite ga</b> da ga promijenite. Promijenjeni tekstovi označeni su zlatnim okvirom; posjetitelji ih još ne vide.':'Ovo je prava stranica sa svim pripremljenim izmjenama (okvir <b>U PRIPREMI</b>); ono što upravo pišete označeno je okvirom <b>OVO PIŠETE</b>. Posjetitelji ništa od toga još ne vide.';
 if(isForm){$$('#form [data-for]').forEach(el=>el.hidden=!el.dataset.for.split(' ').includes(t));
  $('#formTitle').textContent=KIND[t][EDIT?1:0];$('#descLabel').textContent=t==='documents'?'Kratki opis (nije obavezno)':'Tekst';
  if(t==='news'&&!field('date').value)field('date').value=today();
  }
 setViews();send(true);}
$$('.tabs button').forEach(b=>b.addEventListener('click',()=>{const t=b.dataset.tab;if(FORM_TABS.includes(t)&&EDIT&&EDIT.list!==t)clearForm();setTab(t);}));
function clearForm(){EDIT=null;$('#editing').classList.remove('show');$$('#form [data-k]').forEach(el=>{if(el.tagName==='SELECT')el.selectedIndex=Math.max(0,[...el.options].findIndex(o=>o.defaultSelected));else el.value='';});
 setImg(null);setDoc(null);$('#publish').textContent='Dodaj u pripremu';}
$('#cancelEdit').addEventListener('click',()=>{clearForm();setTab(tab);});

/* slika */
function setImg(o){if(img&&img.own)URL.revokeObjectURL(img.url);img=o;
 $('#imgInfo').innerHTML=o?'<img src="'+esc(o.url)+'" alt=""/>'+(o.blob?'Fotografija · '+Math.round(o.blob.size/1024)+' kB':'Postojeća fotografija'):'<b>Kliknite ili povucite sliku ovamo</b><br/>Slika se sama smanji na prikladnu veličinu.';
 $('#imgRm').hidden=!o;send();}
async function prepImage(file){const bmp=await createImageBitmap(file);const s=Math.min(1,1800/Math.max(bmp.width,bmp.height));const c=document.createElement('canvas');c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);
 const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0,c.width,c.height);return await new Promise(r=>c.toBlob(r,'image/jpeg',.86));}
async function takeImage(file){if(!file)return;if(!/^image\//.test(file.type)&&!/\.(jpe?g|png|webp|heic|gif)$/i.test(file.name)){alert('Odaberite sliku (JPG, PNG ili WebP).');return;}
 $('#imgInfo').textContent='Pripremam sliku…';try{const b=await prepImage(file);setImg({blob:b,url:URL.createObjectURL(b),own:true});}catch(e){setImg(null);alert('Ovaj format slike preglednik ne može otvoriti. Spremite sliku kao JPG ili PNG pa pokušajte ponovno.');}}
$('#imgIn').addEventListener('change',e=>{takeImage(e.target.files[0]);e.target.value='';});
$('#imgRm').addEventListener('click',()=>setImg(null));
/* dokument */
const DOC_EXT=/\.(pdf|docx?|xlsx?|odt|ods|pptx?)$/i;
function setDoc(o){if(doc&&doc.own)URL.revokeObjectURL(doc.url);doc=o;
 $('#docInfo').innerHTML=o?'<b>'+esc(o.name)+'</b>'+(o.blob?' · '+(o.blob.size>1048576?(o.blob.size/1048576).toFixed(1)+' MB':Math.round(o.blob.size/1024)+' kB'):' (postojeća datoteka)')+'<br/>Kliknite za drugu datoteku.':'<b>Kliknite ili povucite datoteku ovamo</b>';send();}
function takeDoc(file){if(!file)return;if(!DOC_EXT.test(file.name)){alert('Dopušteni su PDF, Word, Excel, PowerPoint i OpenOffice dokumenti.');return;}
 if(file.size>40*1048576){alert('Datoteka je veća od 40 MB. Smanjite je (npr. spremite PDF u manjoj kvaliteti) pa pokušajte ponovno.');return;}
 const ext=file.name.match(DOC_EXT)[1].toLowerCase();setDoc({blob:file,name:file.name,ext,url:URL.createObjectURL(file),own:true});
 if(!field('title').value)field('title').value=file.name.replace(DOC_EXT,'').replace(/[_-]+/g,' ').trim();send();}
$('#docIn').addEventListener('change',e=>{takeDoc(e.target.files[0]);e.target.value='';});
[['#imgDrop',f=>takeImage(f)],['#docDrop',f=>takeDoc(f)]].forEach(([s,fn])=>{const d=$(s);['dragenter','dragover'].forEach(t=>d.addEventListener(t,e=>{e.preventDefault();d.classList.add('over');}));['dragleave','drop'].forEach(t=>d.addEventListener(t,e=>{e.preventDefault();d.classList.remove('over');}));d.addEventListener('drop',e=>fn(e.dataTransfer.files[0]));});

/* ---------- Pregled ---------- */
function views(){if(tab==='news')return [['pocetna','Naslovnica'],['novosti','Novosti']];
 if(tab==='documents')return [['dokumenti','Dokumenti']];
 if(tab==='events'){const c=val('category');if(c==='Nastava Studija')return [['studij-duhovnosti|cal','Kalendar nastave']];const v=[['novosti|list','Popis događanja'],['novosti|cal','Kalendar']];if(c==='Priča pored Griča')v.unshift(['prica-pored-grica','Priča pored Griča']);return v;}
 return [['pocetna','Naslovnica'],['novosti','Novosti'],['novosti|cal','Kalendar'],['prica-pored-grica','Priča pored Griča'],['dokumenti','Dokumenti']];}
function setViews(){if(tab==='page'){const cur=(view&&view.startsWith('@'))?view.slice(1):'pocetna';view='@'+cur;
  $('#views').innerHTML='<select id="pageSel" aria-label="Stranica">'+PAGES.map(([id,n])=>'<option value="'+id+'"'+(id===cur?' selected':'')+'>'+n+'</option>').join('')+'</select>';
  $('#views').insertAdjacentHTML('beforeend','<span class="seg" style="margin-left:8px"><button type="button" data-em="1" aria-pressed="'+editMode+'">Klikom uređujem</button><button type="button" data-em="0" aria-pressed="'+!editMode+'">Pregledavam</button></span>');
  $('#pageSel').addEventListener('change',e=>{view='@'+e.target.value;PAGE_JUMP=e.target.value;send(true);});
  $$('[data-em]').forEach(b=>b.addEventListener('click',()=>{editMode=b.dataset.em==='1';setViews();send(true);}));return;}
 const v=views();if(!view||!v.some(x=>x[0]===view))view=v[0][0];
 $('#views').innerHTML=v.map(x=>'<button type="button" data-v="'+x[0]+'" aria-pressed="'+(x[0]===view)+'">'+esc(x[1])+'</button>').join('');
 $$('#views button').forEach(b=>b.addEventListener('click',()=>{view=b.dataset.v;setViews();send(true);}));}
function draft(placeholder){const it={};const t=val('title');
 if(tab==='news')Object.assign(it,{title:t||(placeholder?'Naslov vijesti':''),date:val('date')||today(),description:val('description'),url:val('url')});
 if(tab==='events')Object.assign(it,{title:t||(placeholder?'Naziv događanja':''),category:val('category'),date:val('date')||today(),date_end:val('date_end'),time:val('time'),end_time:val('end_time'),place:val('place'),description:val('description'),url:val('url')});
 if(tab==='documents')Object.assign(it,{title:t||(placeholder?'Naziv dokumenta':''),category:val('category'),year:val('year'),description:val('description')});
 it.title_en=val('title_en');it.description_en=val('description_en');return clean(it);}
function pvOp(o){if(o.kind==='remove')return {list:o.list,replace:o.orig};const it=Object.assign({},o.item);
 if(o.list!=='documents'&&o.img&&o.img.blob)it.image=blobUrl(o.id+'i',o.img.blob);
 if(o.list==='documents'&&o.doc&&o.doc.blob)it.file=blobUrl(o.id+'d',o.doc.blob)+'#f.'+o.doc.ext;
 return {list:o.list,item:it,replace:o.kind==='edit'?o.orig:null};}
function currentPv(){if(!FORM_TABS.includes(tab))return null;if(!(val('title')||val('description')||img||doc||EDIT))return null;
 const it=draft(true);if(tab!=='documents'&&img)it.image=img.url;
 if(tab==='documents')it.file=doc?(doc.blob?doc.url+'#f.'+doc.ext:doc.path):'https://example.com/dokument.pdf';
 return {list:tab,item:it,replace:EDIT&&EDIT.orig?EDIT.orig:null,cur:true};}
function textMap(){const m={hr:{},en:{}};Q.filter(o=>o.kind==='text').forEach(o=>{m[o.lang][o.key]=o.value;});
 if(tab==='page'&&SELT){const v=$('#txtVal').value;if(v!==SELT.value||m[SELT.lang][SELT.key]!==undefined)m[SELT.lang][SELT.key]=v;}return m;}
function send(now){clearTimeout(timer);timer=setTimeout(()=>{if(!pvReady)return;const ops=Q.filter(o=>o.kind!=='text'&&!(EDIT&&EDIT.qid===o.id)).map(pvOp);const c=currentPv();if(c)ops.push(c);
  let page,v;if(tab==='page'){page=PAGE_JUMP||undefined;PAGE_JUMP=null;v='list';}else{[page,v]=view.split('|');}
  const w=$('#pv').contentWindow;if(w)w.postMessage({type:'pregled',ops,texts:textMap(),lang:curLang,edit:tab==='page'&&editMode,sel:tab==='page'&&SELT?SELT.key:null,scroll:tab!=='page',list:FORM_TABS.includes(tab)?tab:null,page,view:v||'list'},location.origin);},now?0:250);}
$('#form').addEventListener('input',e=>{if(e.target.dataset.k==='category')setViews();send();});
$('#form').addEventListener('change',()=>send());
window.addEventListener('message',e=>{if(e.origin!==location.origin||!e.data)return;const m=e.data;
 if(m.type==='pregled-spreman'){pvReady=true;if(tab==='page'&&!PAGE_JUMP)PAGE_JUMP=view&&view.startsWith('@')?view.slice(1):'pocetna';send(true);}
 if(m.type==='stranica'){curLang=m.lang||curLang;if(m.page&&tab==='page'){view='@'+m.page;const s=$('#pageSel');if(s)s.value=m.page;}}
 if(m.type==='odabrano')selectText(m);
 if(m.type==='odabrana-objava'){if(!['news','events','documents'].includes(m.list))return;const q=Q.find(o=>o.list===m.list&&o.kind==='edit'&&sameItem(o.orig,m.item));if(q){editQueued(q);return;}editPublished(m.list,m.item);}});
$$('[data-dev]').forEach(b=>b.addEventListener('click',()=>{$$('[data-dev]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));$('#stage').classList.toggle('phone',b.dataset.dev==='phone');}));

/* ---------- Dodavanje u pripremu ---------- */
$('#form').addEventListener('submit',async e=>{e.preventDefault();const st=$('#status');
 if(!val('title')){say(st,'err','Upišite naslov.');field('title').focus();return;}
 if(tab==='events'&&!val('date')){say(st,'err','Upišite datum događanja.');field('date').focus();return;}
 if(tab==='events'&&val('date_end')&&val('date_end')<val('date')){say(st,'err','„Do datuma“ ne može biti prije početnog datuma.');return;}
 if(tab==='documents'&&!doc){say(st,'err','Dodajte datoteku dokumenta.');return;}
 const u=val('url');if(u&&!/^https?:\/\//i.test(u)){say(st,'err','Poveznica mora počinjati s https://');return;}
 let trWarn='';if(AUTO_EN&&((val('title')&&!val('title_en'))||(val('description')&&!val('description_en')))){say(st,'info','Prevodim na engleski…');try{await fillEnglish(false);}catch(err){trWarn=err.message;}}
 const it=draft(false);const op={id:(EDIT&&EDIT.qid)||newId(),kind:EDIT&&EDIT.orig?'edit':'add',list:tab,item:it,orig:EDIT&&EDIT.orig||null,img:null,doc:null,t:Date.now()};
 if(tab!=='documents'&&img){if(img.blob)op.img={blob:img.blob};else it.image=img.path;}
 if(tab==='documents'){if(doc.blob)op.doc={blob:doc.blob,ext:doc.ext,name:doc.name};else it.file=doc.path;}
 await qSave(op);const was=!!EDIT;clearForm();setTab(tab);
 say(st,trWarn?'info':'ok','<b>'+(was?'Ispravak spremljen':'Dodano')+' u pripremu ✓</b>'+(trWarn?' <br/>Engleski prijevod nije napravljen: '+esc(trWarn)+'<br/>':(AUTO_EN&&it.title_en?' S engleskim prijevodom.':''))+' Još ništa nije javno. Možete dodati još objava, a kad budete spremni, otvorite <a href="#" id="goQ">Pripremu ('+Q.length+')</a> i kliknite <b>Objavi sve izmjene</b>.');
 $('#goQ').addEventListener('click',ev=>{ev.preventDefault();setTab('queue');});});

/* ---------- Tekstovi stranice ---------- */
function where(o){return (PAGE_NAME[o.page]||o.page||'Stranica')+(o.section?' › '+o.section:'');}
function selectText(m){if(tab!=='page'){tab='page';setTab('page');}const q=Q.find(o=>o.kind==='text'&&o.lang===m.lang&&o.key===m.key);
 const qe=Q.find(o=>o.kind==='text'&&o.lang==='en'&&o.key===m.key);
 SELT={key:m.key,lang:m.lang,value:q?q.before:m.value,block:m.block,page:m.page,section:m.section,en:qe?qe.before:(m.valueEn||'')};curLang=m.lang;
 $('#enTxtBox').hidden=!(m.lang==='hr'&&qe);$('#txtValEn').value=qe?qe.value:'';$('#autoEnTxtRow').hidden=m.lang!=='hr';
 $('#txtNone').hidden=true;$('#txtEdit').hidden=false;$('#txtWhere').innerHTML=esc(where(SELT))+'<b>'+(m.lang==='en'?'EN':'HR')+'</b>';
 const ta=$('#txtVal');ta.value=q?q.value:m.value;ta.style.minHeight=m.block||ta.value.length>120?'220px':'90px';$('#blkHelp').hidden=!m.block;
 $('#txtReset').hidden=!q;$('#txtStatus').className='status';ta.focus();send(true);}
$('#txtVal').addEventListener('input',()=>send());$('#txtValEn').addEventListener('input',()=>{});
$('#txtSave').addEventListener('click',async()=>{if(!SELT)return;const v=$('#txtVal').value;const id='t|'+SELT.lang+'|'+SELT.key;
 if(v.trim()===''){say($('#txtStatus'),'err','Tekst ne može biti prazan.');return;}
 if(v===SELT.value){await qDel(id);say($('#txtStatus'),'info','Tekst je isti kao na stranici – nema izmjene.');send(true);return;}
 await qSave({id,kind:'text',lang:SELT.lang,key:SELT.key,value:v,before:SELT.value,block:SELT.block,page:SELT.page,section:SELT.section,t:Date.now()});
 let enNote='';if(SELT.lang==='hr'){const box=$('#enTxtBox');let en=box.hidden?'':$('#txtValEn').value.trim();
  if(!en&&AUTO_EN){say($('#txtStatus'),'info','Prevodim na engleski…');try{en=await translate(v);}catch(e){enNote='<br/>Engleski prijevod nije napravljen: '+esc(e.message);}}
  if(en){await qSave({id:'t|en|'+SELT.key,kind:'text',lang:'en',key:SELT.key,value:en,before:SELT.en,block:SELT.block,page:SELT.page,section:SELT.section,t:Date.now()});box.hidden=false;$('#txtValEn').value=en;enNote=' Engleski prijevod je dodan (pogledajte ga klikom na <b>EN</b> u pregledu).';}}
 $('#txtReset').hidden=false;say($('#txtStatus'),'ok','<b>Spremljeno u pripremu ✓</b>'+enNote+' Kliknite sljedeći tekst ili otvorite <a href="#" id="goQ3">Pripremu ('+Q.length+')</a>.');$('#goQ3').addEventListener('click',e=>{e.preventDefault();setTab('queue');});send(true);});
$('#txtReset').addEventListener('click',async()=>{if(!SELT)return;await qDel('t|'+SELT.lang+'|'+SELT.key);if(SELT.lang==='hr'){await qDel('t|en|'+SELT.key);$('#enTxtBox').hidden=true;}$('#txtVal').value=SELT.value;$('#txtReset').hidden=true;say($('#txtStatus'),'info','Vraćeno kako je bilo na stranici.');send(true);});
function editPublished(k,x){clearForm();EDIT={list:k,orig:x,qid:null};fillForm(k,x);if(x.image)setImg({path:x.image,url:x.image});if(x.file)setDoc({path:x.file,name:x.file.split('/').pop(),ext:(x.file.match(DOC_EXT)||[,''])[1]});markEditing('Ispravljate objavu koja je već na stranici. Ispravak ide u pripremu.');}

/* ---------- Priprema ---------- */
function opMeta(o){const x=o.item||o.orig||{};return o.list==='documents'?[x.category,x.year].filter(Boolean).join(' · '):fmt(x.date)+(x.category?' · '+x.category:'');}
function renderQueue(){const box=$('#queueInner');
 if(!Q.length){box.innerHTML='<p class="lead">Nema pripremljenih izmjena. Napišite vijest, događanje ili dokument i kliknite <b>Dodaj u pripremu</b>.</p>';$('#queueActions').hidden=true;return;}
 box.innerHTML=Q.map(o=>{if(o.kind==='text')return '<div class="item"><div><span class="badge ed">Tekst stranice · '+(o.lang==='en'?'EN':'HR')+'</span><b>'+esc(o.value.replace(/[*#\[\]]/g,'').slice(0,90))+'</b><small>'+esc(where(o))+'</small></div><button type="button" data-qt="'+o.id+'">Uredi</button><button type="button" class="del" data-qd="'+o.id+'">Izbaci</button></div>';
  const k=o.kind==='add'?0:o.kind==='edit'?1:2;const x=o.item||o.orig;
  return '<div class="item"><div><span class="badge'+(k===2?' rem':k===1?' ed':'')+'">'+KIND[o.list][k]+'</span><b>'+esc(x.title)+'</b><small>'+esc(opMeta(o))+((o.img||o.doc)?' · s datotekom':'')+'</small></div>'+
  (o.kind!=='remove'?'<button type="button" data-qe="'+o.id+'">Uredi</button>':'')+'<button type="button" class="del" data-qd="'+o.id+'">Izbaci</button></div>';}).join('');
 $('#queueActions').hidden=false;$('#publishAll').textContent='Objavi sve izmjene ('+Q.length+')';
 $$('[data-qe]').forEach(b=>b.addEventListener('click',()=>editQueued(Q.find(o=>o.id===b.dataset.qe))));
 $$('[data-qt]').forEach(b=>b.addEventListener('click',()=>{const o=Q.find(x=>x.id===b.dataset.qt);curLang=o.lang;view='@'+(PAGES.some(p=>p[0]===o.page)?o.page:'pocetna');PAGE_JUMP=view.slice(1);selectText({key:o.key,lang:o.lang,value:o.before,block:o.block,page:o.page,section:o.section});}));
 $$('[data-qd]').forEach(b=>b.addEventListener('click',async()=>{await qDel(b.dataset.qd);renderQueue();send(true);}));}
function fillForm(list,it){tab=list;if(list==='documents'&&it.year)yearOptions(it.year);setTab(list);['title','category','date','date_end','time','end_time','place','year','description','url','title_en','description_en'].forEach(k=>{const el=field(k);if(el&&it[k]!=null)el.value=it[k];});}
function editQueued(o){clearForm();EDIT={list:o.list,orig:o.orig,qid:o.id};fillForm(o.list,o.item);
 if(o.img&&o.img.blob)setImg({blob:o.img.blob,url:URL.createObjectURL(o.img.blob),own:true});else if(o.item.image)setImg({path:o.item.image,url:o.item.image});
 if(o.doc&&o.doc.blob)setDoc({blob:o.doc.blob,name:o.doc.name,ext:o.doc.ext,url:URL.createObjectURL(o.doc.blob),own:true});else if(o.item.file)setDoc({path:o.item.file,name:o.item.file.split('/').pop(),ext:(o.item.file.match(DOC_EXT)||[,''])[1]});
 markEditing(o.kind==='edit'?'Uređujete pripremljeni ispravak.':'Uređujete pripremljenu objavu.');}
function markEditing(t){$('#editingTxt').textContent=t;$('#editing').classList.add('show');$('#formTitle').textContent=KIND[tab][EDIT&&EDIT.orig?1:0];$('#publish').textContent='Spremi u pripremu';setViews();send(true);$('.panel').scrollTop=0;window.scrollTo(0,0);}
$('#discardAll').addEventListener('click',async()=>{if(!confirm('Odbaciti sve pripremljeno ('+izmj(Q.length)+')? Ništa od toga neće biti objavljeno.'))return;Q.forEach(o=>dropUrls(o.id));Q=[];await store.clear();qBadge();renderQueue();send(true);});
function slug(s){return String(s).toLowerCase().replace(/đ/g,'d').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50)||'objava';}
const rnd=()=>Math.random().toString(36).slice(2,6);
$('#publishAll').addEventListener('click',async()=>{if(busy||!Q.length)return;const st=$('#queueStatus');
 if(!confirm('Objaviti '+(Q.length===1?'1 izmjenu':izmj(Q.length))+'? Za 1–2 minute bit će vidljive svima.'))return;
 busy=true;$('#publishAll').disabled=true;
 try{for(const o of Q){
   if(o.img&&o.img.blob){say(st,'info','Učitavam fotografiju: '+esc(o.item.title)+'…');const p='uploads/'+(o.item.date||today()).slice(0,10)+'-'+slug(o.item.title)+'-'+rnd()+'.jpg';await putFile(p,await blob2b64(o.img.blob),'Fotografija: '+o.item.title);o.item.image='/'+p;o.img=null;await store.put(o);}
   if(o.doc&&o.doc.blob){say(st,'info','Učitavam dokument: '+esc(o.item.title)+'… (veće datoteke mogu potrajati)');const p='uploads/dokumenti/'+slug(o.item.title)+'-'+rnd()+'.'+o.doc.ext;await putFile(p,await blob2b64(o.doc.blob),'Dokument: '+o.item.title);o.item.file='/'+p;o.doc=null;await store.put(o);}}
  const tops=Q.filter(o=>o.kind==='text');for(const lg of ['hr','en']){const L=tops.filter(o=>o.lang===lg);if(!L.length)continue;say(st,'info','Spremam tekstove stranice ('+lg.toUpperCase()+')…');
   await changeData(d=>{L.forEach(o=>{const [g,k]=o.key.split('.');d[g]=d[g]&&typeof d[g]==='object'?d[g]:{};d[g][k]=o.value;});},'Tekstovi stranice ('+lg.toUpperCase()+'): '+L.length,lg==='en'?'content/tekstovi.en.json':'content/tekstovi.json');
   for(const o of L)await qDel(o.id);}
  say(st,'info','Spremam izmjene na stranicu…');let skipped=[];
  const nDone=tops.length;const DQ=Q.filter(o=>o.kind!=='text');const done=!DQ.length?[]:await changeData(d=>{skipped=[];const ok=[];DQ.forEach(o=>{const L=Array.isArray(d[o.list])?d[o.list]:(d[o.list]=[]);
    if(o.kind==='add'){L.unshift(clean(Object.assign({},o.item)));ok.push(o);return;}
    const i=L.findIndex(x=>sameItem(x,o.orig));if(i<0){skipped.push(o);return;}
    if(o.kind==='remove')L.splice(i,1);else{const n=Object.assign({},o.orig,o.item);OPTIONAL.forEach(k=>{if(!(k in o.item))delete n[k];});L[i]=n;}ok.push(o);});return ok;},
   'Objava izmjena ('+DQ.length+'): '+DQ.map(o=>(o.item||o.orig).title).join('; ').slice(0,200));
  const probe=done.find(o=>o.item)||done[0];for(const o of done)await qDel(o.id);
  say(st,'ok','<b>Objavljeno ✓</b> '+izmj(done.length+nDone)+' – vidljivo svima za 1–2 minute. <span id="live">Provjeravam…</span>'+
   (skipped.length?'<br/><br/><b>Nije objavljeno ('+skipped.length+'):</b> '+skipped.map(o=>'„'+esc(o.orig.title)+'“').join(', ')+' – te su objave u međuvremenu promijenjene ili obrisane, pa su ostale u pripremi. Izbacite ih i napravite ispravak ponovno.':''));
  renderQueue();if(probe)waitLive(probe);else{const el=document.getElementById('live');if(el)el.textContent='';}}
 catch(err){say(st,'err',esc(errText(err))+'<br/>Pripremljene izmjene su sačuvane; pokušajte ponovno.');}
 finally{busy=false;$('#publishAll').disabled=false;}});
async function waitLive(o){const end=Date.now()+5*60e3;while(Date.now()<end){await new Promise(r=>setTimeout(r,12000));try{const d=await fetch('/content/sadrzaj.json?t='+Date.now(),{cache:'no-store'}).then(r=>r.json());const L=d[o.list]||[];
  const ok=o.item?L.some(x=>x.title===o.item.title):!L.some(x=>sameItem(x,o.orig));
  if(ok){const el=document.getElementById('live');if(el)el.innerHTML='<b>Sada je vidljivo na stranici.</b> <a href="/" target="_blank" rel="noopener">Otvori ↗</a>';pvReady=false;$('#pv').contentWindow.location.reload();return;}}catch(e){}}
 const el=document.getElementById('live');if(el)el.textContent='Ako se izmjene ne pojave ni za nekoliko minuta, osvježite stranicu.';}

/* ---------- Objavljeno ---------- */
async function loadList(){const box=$('#listInner');box.textContent='Učitavam…';try{LIST=(await readData()).data;renderList();}catch(e){box.innerHTML='';say($('#listStatus'),'err',esc(errText(e)));}}
function renderList(){const d=LIST;const by=(a,b)=>String(b.date||b.year||'').localeCompare(String(a.date||a.year||''));
 const groups=[['news','Vijesti',x=>fmt(x.date)],['events','Događanja',x=>fmt(x.date)+(x.category?' · '+x.category:'')],['documents','Dokumenti',x=>[x.category,x.year].filter(Boolean).join(' · ')]];
 $('#listInner').innerHTML=groups.map(([k,n,meta])=>{const arr=(d[k]||[]).map((x,i)=>({x,i})).sort((a,b)=>by(a.x,b.x)).slice(0,15);
  return '<h3>'+n+'</h3>'+(arr.length?arr.map(({x,i})=>{const q=Q.find(o=>o.list===k&&o.orig&&sameItem(o.orig,x));
   return '<div class="item"><div>'+(q?'<span class="badge'+(q.kind==='remove'?' rem':' ed')+'">U pripremi: '+(q.kind==='remove'?'uklanjanje':'ispravak')+'</span>':'')+'<b>'+esc(x.title)+'</b><small>'+esc(meta(x))+'</small></div><button type="button" data-ed="'+k+':'+i+'">Ispravi</button>'+(q&&q.kind==='remove'?'':'<button type="button" class="del" data-del="'+k+':'+i+'">Ukloni</button>')+'</div>';}).join(''):'<p class="lead">Nema objava.</p>');}).join('');
 $$('[data-ed]').forEach(b=>b.addEventListener('click',()=>{const [k,i]=b.dataset.ed.split(':');const x=LIST[k][+i];const q=Q.find(o=>o.list===k&&o.kind==='edit'&&sameItem(o.orig,x));
  if(q){editQueued(q);return;}editPublished(k,x);}));
 $$('[data-del]').forEach(b=>b.addEventListener('click',async()=>{const [k,i]=b.dataset.del.split(':');const x=LIST[k][+i];
  await qSave({id:newId(),kind:'remove',list:k,item:null,orig:x,img:null,doc:null,t:Date.now()});renderList();send(true);
  say($('#listStatus'),'ok','„'+esc(x.title)+'“ označeno za uklanjanje i dodano u <a href="#" id="goQ2">Pripremu ('+Q.length+')</a>. Sa stranice nestaje tek kad objavite izmjene.');$('#goQ2').addEventListener('click',ev=>{ev.preventDefault();setTab('queue');});}));}

/* ---------- Godine dokumenata ---------- */
function yearOptions(extra){const sel=$('#yearSel');const cur=sel.value;const now=new Date().getFullYear();const ys=new Set();for(let y=now+1;y>=2024;y--)ys.add(String(y));if(extra)ys.add(String(extra));
 sel.innerHTML=[...ys].sort().reverse().map(y=>'<option'+(y===String(now)?' selected':'')+'>'+y+'</option>').join('');if(cur&&ys.has(cur))sel.value=cur;}
yearOptions();

/* ---------- Pokretanje ---------- */
store.all().then(all=>{Q=(all||[]).sort((a,b)=>a.t-b.t);qBadge();if(tab==='queue')renderQueue();send(true);});
if(TOKEN)showApp();else showLogin();
setTab('news');
})();
