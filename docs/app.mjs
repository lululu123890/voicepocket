import {TARGET_RATE,MAX_SECONDS,MAX_BYTES,inspectAudio,bins,enhance,addNoise,encodeWav,timeLabel,normalizeSegments,asrSegments,searchSegments,parseSrt,makeSrt,makeText,simplifyChinese} from "./core.mjs?v=3";
import {chooseModel} from "./model-catalog.mjs?v=2";
const $=id=>document.getElementById(id),audio=$("audio"),canvas=$("wave");
let rec=null,mode="original",versions=[],current=null,onlyStars=false,dirty=false,loading=false,worker=null,ready=false,busy=false,pending=null,stopAt=null,edit=null,toastTimer,loadSerial=0,modelDevice="",loadedModel="";
const modeLabel={original:"原声",enhanced:"清晰试听",noisy:"模拟嘈杂"};
function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
function flash(text){$("toast").textContent=text;$("toast").hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$("toast").hidden=true},2500)}
function notice(text,warn=false){$("notice").textContent=text;$("notice").hidden=!text;$("notice").classList.toggle("warn",warn)}
function status(text,pct=null){$("asrStatus").textContent=text;$("asrProgress").hidden=pct===null;if(pct!==null)$("asrProgress").value=Math.min(100,Math.max(0,pct))}
const chosen=()=>chooseModel($("modelQuality").value);
function modelHint(){const m=chosen();return "点击转写才会下载"+m.name+"模型（权重约 "+m.mb+" MB，另有运行时文件）。"}
function size(n){return n>=1024*1024?(n/1024/1024).toFixed(1)+" MB":(n/1024).toFixed(0)+" KB"}
function canReplace(){return !dirty||window.confirm("当前录音的转写或笔记尚可能需要保留。确定更换？可以先导出文字。")}
function updateDesk(){
 const box=$("deskProgress");box.hidden=!rec;if(!rec)return;
 const version=getVersion(),count=version?.segments.length||0,stars=version?.segments.filter(x=>x.star||x.note).length||0;
 $("deskDuration").textContent=timeLabel(rec.duration);$("deskSegments").textContent=count+" 段";$("deskHighlights").textContent=stars+" 条";
 for(const [id,n,val] of [["transcriptStep",2,count],["highlightStep",3,stars]]){const e=$(id);e.classList.toggle("done",val>0);e.textContent=val>0?"✓":String(n)}
}
function refreshControls(){
 updateDesk();
 $("heroUpload").disabled=busy||loading;$("uploadPick").disabled=busy||loading;$("demoBtn").disabled=busy||loading;$("heroArtDemo").setAttribute("aria-disabled",String(busy||loading));$("clearFile").disabled=busy||loading;$("audioFile").disabled=busy||loading;
 $("transcribe").disabled=!rec||busy||loading;$("stop").hidden=!busy;$("device").disabled=busy||ready;$("language").disabled=busy;$("modelQuality").disabled=busy;
 $("importSubBtn").disabled=!rec||loading;$("addSegment").disabled=!rec;$("versions").disabled=!versions.length;
 if($("releaseModel")){$("releaseModel").hidden=!ready||busy;$("releaseModel").disabled=busy}
 for(const id of ["exportTxt","exportSrt","exportNotes","exportJson"])$(id).disabled=!(getVersion()?.segments.length);
}
function revokeRecording(){
 audio.pause();audio.removeAttribute("src");audio.load();stopAt=null;
 if(rec){for(const v of rec.modes.values())URL.revokeObjectURL(v.url);rec=null}
}
function resetWorkspace(){
 revokeRecording();versions=[];current=null;mode="original";dirty=false;onlyStars=false;$("onlyStars").setAttribute("aria-pressed","false");$("search").value="";$("work").hidden=true;$("dropZone").hidden=false;$("clearFile").hidden=true;if($("replaceFile"))$("replaceFile").hidden=true;notice("");refreshControls();
}
async function fileHash(bytes){if(!crypto.subtle)return null;const h=await crypto.subtle.digest("SHA-256",bytes);return [...new Uint8Array(h)].map(n=>n.toString(16).padStart(2,"0")).join("")}
async function probeDuration(url){
 return new Promise((resolve,reject)=>{const a=new Audio();let timer=setTimeout(()=>finish(null),6000);const finish=d=>{clearTimeout(timer);a.onloadedmetadata=null;a.onerror=null;a.removeAttribute("src");a.load();resolve(d)};a.preload="metadata";a.onloadedmetadata=()=>finish(Number.isFinite(a.duration)?a.duration:null);a.onerror=()=>finish(null);a.src=url});
}
async function decode(bytes){
 let ctx;try{try{ctx=new AudioContext({sampleRate:TARGET_RATE})}catch{ctx=new AudioContext()}
 const buf=await ctx.decodeAudioData(bytes.slice(0));if(!buf.length||buf.duration<=0||!Number.isFinite(buf.duration))throw Error("录音为空");if(buf.duration>MAX_SECONDS+.05)throw Error("录音超过 20 分钟，请截取后再导入。");
 const channels=Array.from({length:buf.numberOfChannels},(_,i)=>buf.getChannelData(i));const quality=inspectAudio(channels,buf.sampleRate);let mono=quality.mono;
 if(buf.sampleRate!==TARGET_RATE){const o=new OfflineAudioContext(1,Math.max(1,Math.round(buf.duration*TARGET_RATE)),TARGET_RATE),src=o.createBufferSource();src.buffer=buf;src.connect(o.destination);src.start();const down=await o.startRendering();mono=Float32Array.from(down.getChannelData(0))}
 return {...quality,mono,rate:TARGET_RATE,duration:mono.length/TARGET_RATE};
 }finally{if(ctx)await ctx.close().catch(()=>{})}
}
async function loadFile(file,demo=null){
 if(!file||loading||busy)return;
 if(file.size<=0||file.size>MAX_BYTES){notice("文件为空或超过 80 MB。请选择较小的音频文件。",true);return}
 if(!canReplace())return;
 loading=true;refreshControls();notice("正在读取录音并检查音质…");let url=null;
 try{
  url=URL.createObjectURL(file);const md=await probeDuration(url);if(md&&md>MAX_SECONDS+.05)throw Error("录音超过 20 分钟，请先截取一段再导入。");
  const bytes=await file.arrayBuffer(),hash=await fileHash(bytes);
  if(rec?.hash&&hash===rec.hash&&!demo){URL.revokeObjectURL(url);url=null;notice("这与当前录音是同一个文件，保留了已有笔记。");return}
  const q=await decode(bytes);
  revokeRecording();versions=[];current=null;onlyStars=false;$("onlyStars").setAttribute("aria-pressed","false");$("search").value="";dirty=false;
  rec={id:++loadSerial,title:demo?.title||file.name,size:file.size,hash,quality:q,mono:q.mono,duration:q.duration,rate:q.rate,modes:new Map([["original",{samples:q.mono,url,bins:bins(q.mono)}]])};url=null;mode="original";stopAt=null;
  $("audioName").textContent=rec.title;$("audioMeta").textContent=timeLabel(rec.duration)+" · "+q.channels+" 声道 · "+size(file.size);
  $("dropZone").hidden=true;$("work").hidden=false;$("clearFile").hidden=false;if($("replaceFile"))$("replaceFile").hidden=false;
  renderQuality();switchMode("original",true);
  if(demo)addVersion("合成示例字幕",normalizeSegments(demo.segments,rec.duration),"示例文字与时间按合成音频标注；不是模型生成。",false);
  else{renderVersions();renderSegments()}
  status(ready?"本机模型已就绪，点击转写即可。":modelHint());
  notice(demo?"已加载合成会议示例。试试搜索「周五」，点击对应的时间回听。":"录音导入成功。可以先试听，再选择自动转写。");
  $("workspaceTitle").scrollIntoView({block:"start",behavior:"smooth"});
 }catch(e){if(url)URL.revokeObjectURL(url);notice("无法读取此录音："+String(e?.message||e).slice(0,140),true)}
 finally{loading=false;refreshControls()}
}
async function loadDemo(){
 if(busy||loading)return;
 try{const [a,j]=await Promise.all([fetch("demo/meeting.wav"),fetch("demo/meeting.json")]);if(!a.ok||!j.ok)throw Error("示例文件无法访问");const m=await j.json();const file=new File([await a.blob()],"meeting-demo.wav",{type:"audio/wav"});$("language").value="chinese";await loadFile(file,m)}catch(e){notice("加载示例失败，请重试或导入自己的音频。",true)}
}
function renderQuality(){const q=rec.quality;$("volumeStat").textContent=q.rmsDb.toFixed(0)+" dB";$("volumeHint").textContent=q.rmsDb<-37?"可能偏小":"解码后平均音量";$("clipStat").textContent=(q.clipRate*100).toFixed(2)+"%";$("clipHint").textContent=q.clipRate>.0005?"建议检查爆音":"近满幅采样";$("quietStat").textContent=Math.round(q.quietRate*100)+"%";
 $("volumeMeter").style.width=Math.max(0,Math.min(100,(q.rmsDb+60)/60*100))+"%";
 $("clipMeter").style.width=Math.min(100,q.clipRate*100)+"%";
 $("quietMeter").style.width=Math.min(100,q.quietRate*100)+"%";
 $("qualityFlags").replaceChildren();for(const f of q.flags){const item=el("div",null,"flag "+f.kind);item.append(el("b",f.title),el("p",f.detail));$("qualityFlags").append(item)}
 $("qualityBadge").textContent=q.flags.some(f=>f.kind==="warn")?"建议试听":"已检查";$("qualityBadge").classList.toggle("warn",q.flags.some(f=>f.kind==="warn"));
}
function getMode(key){
 if(rec.modes.has(key))return rec.modes.get(key);const samples=key==="enhanced"?enhance(rec.mono,rec.rate):addNoise(rec.mono,10,42).samples;
 const variant={samples,url:URL.createObjectURL(new Blob([encodeWav(samples,rec.rate)],{type:"audio/wav"})),bins:bins(samples)};rec.modes.set(key,variant);return variant;
}
let playSerial=0;
function switchMode(key,initial=false){
 if(!rec||!modeLabel[key])return;const next=getMode(key),position=initial?0:audio.currentTime||0,playing=!initial&&!audio.paused;audio.pause();stopAt=null;mode=key;const serial=++playSerial;audio.src=next.url;audio.load();
 audio.addEventListener("loadedmetadata",()=>{if(serial!==playSerial)return;audio.currentTime=Math.min(position,rec?.duration||0);drawWave();if(playing)audio.play().catch(()=>{});syncPlayback()},{once:true});
 for(const b of document.querySelectorAll("[data-mode]"))b.setAttribute("aria-pressed",String(b.dataset.mode===mode));
 $("modeBadge").textContent=modeLabel[mode];$("modeHelp").textContent=key==="original"?"原始试听；导出 WAV 为内部 16k 单声道版本。":key==="enhanced"?"清晰试听：减弱低频轰鸣、适度调节音量，不是真正的语音降噪或爆音修复。":"模拟嘈杂：添加固定随机背景噪声，约 10 dB 人工信噪比，仅用于试听对照。原文件不变。";
 $("seek").max=rec.duration;syncPlayback();drawWave();
}
function drawWave(){
 if(!rec)return;const w=canvas.clientWidth||400,h=canvas.clientHeight||102,d=Math.min(2,devicePixelRatio||1);if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
 const ctx=canvas.getContext("2d");ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);const points=getMode(mode).bins,ratio=Math.min(1,(audio.currentTime||0)/Math.max(.001,rec.duration));const step=w/points.length;
 const night=document.documentElement.dataset.theme==="dark";
 ctx.strokeStyle=night?"#48666e":"#c2ded5";ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();
 for(let i=0;i<points.length;i++){const [low,high]=points[i],x=(i+.5)*step;ctx.strokeStyle=i/points.length<ratio?(night?"#9cf5d9":"#087f76"):(night?"#427b83":"#84bfb2");ctx.lineWidth=Math.max(1,step*.68);ctx.lineCap="round";ctx.beginPath();ctx.moveTo(x,h/2-high*h*.45);ctx.lineTo(x,h/2-low*h*.45);ctx.stroke()}
 const px=ratio*w;ctx.strokeStyle=night?"#ffd089":"#dc994f";ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(px,4);ctx.lineTo(px,h-4);ctx.stroke();ctx.fillStyle=night?"#ffd089":"#dc994f";ctx.beginPath();ctx.arc(Math.max(3,Math.min(w-3,px)),5,3,0,2*Math.PI);ctx.fill();
 $("currentTime").textContent=timeLabel(audio.currentTime);$("duration").textContent=timeLabel(rec.duration);$("seek").value=audio.currentTime||0;
}
function jump(t,play=true,end=null){if(!rec)return;stopAt=end;try{audio.currentTime=Math.max(0,Math.min(t,rec.duration));if(play)audio.play().catch(()=>flash("点击播放器开始播放"))}catch{flash("录音正在准备，请稍后重试")}drawWave()}
audio.addEventListener("timeupdate",()=>{if(stopAt!==null&&audio.currentTime>=stopAt){audio.pause();stopAt=null}drawWave();for(const card of $("segments").querySelectorAll(".segment"))card.classList.toggle("active",audio.currentTime>=Number(card.dataset.start)&&audio.currentTime<Number(card.dataset.end))});
function syncPlayback(){const on=!!rec&&!audio.paused&&!audio.ended;const badge=$("playState");badge.classList.toggle("playing",on);document.querySelector(".wave-wrap")?.classList.toggle("playing",on);$("playLabel").textContent=on?"播放中":audio.currentTime>0?"已暂停":"待播放"}
for(const event of ["play","playing","pause","ended","emptied"])audio.addEventListener(event,syncPlayback);
audio.addEventListener("ended",()=>{stopAt=null});
canvas.addEventListener("click",e=>{if(rec){const r=canvas.getBoundingClientRect();jump((e.clientX-r.left)/r.width*rec.duration,!audio.paused)}});$("seek").oninput=e=>jump(Number(e.target.value),false);
new ResizeObserver(()=>drawWave()).observe(canvas);
for(const b of document.querySelectorAll("[data-mode]"))b.onclick=()=>switchMode(b.dataset.mode);
function getVersion(){return versions.find(v=>v.id===current)}
let versionSerial=0;
function addVersion(label,segments,info,markDirty=true){const id="v"+(++versionSerial);versions.push({id,label,segments,info});current=id;if(markDirty)dirty=true;renderVersions();renderSegments();refreshControls()}
function renderVersions(){$("versions").replaceChildren();if(!versions.length){$("versions").append(el("option","暂无转写"));$("versions").disabled=true;return}for(const v of versions){const o=el("option",v.label);o.value=v.id;$("versions").append(o)}$("versions").value=current;$("versions").disabled=false}
$("versions").onchange=e=>{current=e.target.value;renderSegments();refreshControls()};
function highlighted(text,query){const node=el("p"),words=query.trim().split(/\s+/).filter(Boolean);if(!words.length){node.textContent=text;return node}let re;try{re=new RegExp("("+words.map(w=>w.replace(/[.*+?^$()|[\]\\]/g,"\\$&")).join("|")+")","gi")}catch{node.textContent=text;return node}let prev=0;for(const m of text.matchAll(re)){node.append(document.createTextNode(text.slice(prev,m.index)),el("mark",m[0]));prev=m.index+m[0].length}node.append(document.createTextNode(text.slice(prev)));return node}
function renderSegments(){
 updateDesk();const v=getVersion(),root=$("segments");root.replaceChildren();if(!v){$("transcriptInfo").textContent="先转写录音，或导入已有 SRT / JSON 字幕。";root.append(el("div","文字会出现在这里。点击时间点直接跳到录音。","empty"));return}
 const hits=searchSegments(v.segments,$("search").value,onlyStars),nstars=v.segments.filter(s=>s.star).length;
 $("transcriptInfo").textContent=hits.length+" / "+v.segments.length+" 段 · "+nstars+" 个重点 · "+v.info;
 if(!hits.length){root.append(el("div",v.segments.length?"没有找到匹配文字；试试其他关键词。":"暂无文字。可以手动添加或开始转写。","empty"));return}
 for(const s of hits){
  const card=el("article",null,"segment");card.dataset.start=s.start;card.dataset.end=s.end;
  const head=el("div",null,"segment-head"),time=el("button","▶ "+timeLabel(s.start)+" – "+timeLabel(s.end),"timestamp");time.type="button";time.title="播放此段录音";time.onclick=()=>jump(s.start,true,s.end);
  const actions=el("div",null,"segment-actions"),star=el("button",s.star?"★ 重点":"☆ 标记","mini"),editBtn=el("button","编辑","mini");star.type=editBtn.type="button";star.setAttribute("aria-pressed",String(s.star));star.onclick=()=>{s.star=!s.star;dirty=true;renderSegments()};editBtn.onclick=()=>editSegment(s);
  actions.append(star,editBtn);head.append(time,actions);card.append(head,highlighted(s.text,$("search").value));if(s.note)card.append(el("p","笔记："+s.note,"segment-note"));root.append(card);
 }
}
$("search").oninput=renderSegments;$("onlyStars").onclick=()=>{onlyStars=!onlyStars;$("onlyStars").setAttribute("aria-pressed",String(onlyStars));renderSegments()};
function editSegment(segment=null){if(!rec)return;edit={v:getVersion(),id:segment?.id||null};$("editTitle").textContent=segment?"编辑录音笔记":"手动添加文字";const start=Math.min(audio.currentTime||0,Math.max(0,rec.duration-.1));$("editStart").value=(segment?.start??start).toFixed(2);$("editEnd").value=(segment?.end??Math.min(rec.duration,start+5)).toFixed(2);$("editText").value=segment?.text||"";$("editNote").value=segment?.note||"";$("editError").textContent="";$("editDialog").showModal()}
$("addSegment").onclick=()=>editSegment();
$("editSave").onclick=()=>{
 if(!edit||!rec||!$("editForm").reportValidity())return;
 try{const start=Number($("editStart").value),end=Number($("editEnd").value),text=$("editText").value.trim(),note=$("editNote").value;
 const old=edit.v?.segments.find(s=>s.id===edit.id);const item={start,end,text,note,star:old?.star||false,...(old?.rawText?{rawText:old.rawText}:{})};const list=edit.v?edit.v.segments.filter(s=>s.id!==edit.id):[];const normalized=normalizeSegments([...list,item],rec.duration);
 if(edit.v){edit.v.segments=normalized;current=edit.v.id}else addVersion("手动笔记",normalized,"手动录入，可编辑。");dirty=true;$("editDialog").close();renderSegments();refreshControls();
 }catch(e){$("editError").textContent=e.message||"时间或文本无效"}
};
$("importSubBtn").onclick=()=>$("importSub").click();$("importSub").onchange=async e=>{const f=e.target.files?.[0];e.target.value="";if(!f||!rec)return;try{if(f.size>2*1024*1024)throw Error("字幕文件超过 2 MB");const text=await f.text();const seg=f.name.toLowerCase().endsWith(".srt")?parseSrt(text,rec.duration):normalizeSegments(JSON.parse(text).segments,rec.duration);if(!seg.length)throw Error("字幕为空");addVersion("导入 · "+f.name.slice(0,30),seg,"导入的文字，并非本机模型转写。");flash("字幕已导入")}catch(e){flash("无法导入："+e.message)}};
function download(name,data,type){const blob=data instanceof Blob?data:new Blob([data],{type}),url=URL.createObjectURL(blob),a=el("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1600)}
function prefix(){return (rec?.title||"声笺").replace(/[\\/:*?"<>|]/g,"_").replace(/\.[^.]+$/,"").slice(0,80)}
$("downloadAudio").onclick=()=>{if(!rec)return;download(prefix()+"-"+modeLabel[mode]+".wav",encodeWav(getMode(mode).samples,rec.rate),"audio/wav");flash("导出 16k 单声道 WAV")};
$("exportTxt").onclick=()=>{const v=getVersion();if(v)download(prefix()+".txt",makeText(v.segments),"text/plain;charset=utf-8")};$("exportSrt").onclick=()=>{const v=getVersion();if(v)download(prefix()+".srt",makeSrt(v.segments),"text/plain;charset=utf-8")};$("exportNotes").onclick=()=>{const v=getVersion();if(!v)return;if(!v.segments.some(s=>s.star||s.note)){flash("先标记重点或添加笔记");return}download(prefix()+"-重点.txt",makeText(v.segments,true),"text/plain;charset=utf-8")};$("exportJson").onclick=()=>{const v=getVersion();if(v)download(prefix()+".json",JSON.stringify({recording:rec.title,duration:rec.duration,version:v.label,segments:v.segments},null,2),"application/json")};
function unloadModel(){if(worker)worker.terminate();worker=null;ready=false;busy=false;pending=null;modelDevice="";loadedModel="";$("modelBadge").textContent="无需账号";refreshControls()}
function beginTranscribe(){if(!rec||!pending||pending.recording!==rec.id)return;status("本机 AI 正在转写 "+pending.modeLabel+" · "+chooseModel(pending.model).name+" 版本…");const pcm=getMode(pending.mode).samples.slice();worker.postMessage({type:"transcribe",audio:pcm,language:pending.language},[pcm.buffer])}
function startTranscribe(){
 if(!rec||busy||loading)return;
 pending={recording:rec.id,mode,modeLabel:modeLabel[mode],language:$("language").value,model:chosen().key};busy=true;refreshControls();
 if(ready){beginTranscribe();return}
 if(!window.Worker||!window.isSecureContext||location.protocol==="file:"){unloadModel();status("自动转写需要 HTTPS 或 localhost。仍可导入字幕、检查音质和编辑笔记。");return}
 try{worker=new Worker(new URL("./asr-worker.mjs?v=2",import.meta.url),{type:"module"})}catch(e){unloadModel();status("无法启动模型，仍可使用其它功能。");return}
 worker.onmessage=({data:m})=>{
  if(m.type==="status")status(m.message);
  else if(m.type==="progress")status("正在下载 "+m.file+"（当前文件进度）",m.pct??null);
  else if(m.type==="ready"){ready=true;modelDevice=m.device;loadedModel=m.key||pending?.model||chosen().key;$("modelBadge").textContent=(m.device==="webgpu"?"GPU":"CPU")+" · "+chooseModel(loadedModel).name;beginTranscribe()}
  else if(m.type==="result"){const request=pending;pending=null;busy=false;
   if(rec&&request?.recording===rec.id){const result=asrSegments(m.result,rec.duration);if(request.language==="chinese"){result.segments=result.segments.map(s=>{const text=simplifyChinese(s.text);return text===s.text?s:{...s,text,rawText:s.text}})}if(result.segments.length){const label=request.modeLabel+" · AI 转写（"+chooseModel(request.model).name+"）";addVersion(label,result.segments,"Whisper "+request.model+" 本机转写"+(request.language==="chinese"?"（简体显示）":"")+(result.estimated?"；部分时间范围未精确生成，请回听核对。":"；可编辑修正。"));status("完成：生成 "+result.segments.length+" 段文字。可以搜索、回听和修改。");flash("转写已完成")}else status("模型没有识别到文字。请检查录音、语言选项或换一个试听版本。");}
   refreshControls();}
  else if(m.type==="error"){unloadModel();status("本机转写未完成：网络、设备或内存可能不足。请重试，或切换 CPU；也可导入字幕。");console.warn("Whisper:",m.message);}
 };
 worker.onerror=e=>{e.preventDefault();unloadModel();status("模型运行出错。可重试或导入字幕。")};status("准备下载"+chosen().name+"本机模型（权重约 "+chosen().mb+" MB）…");worker.postMessage({type:"load",device:$("device").value,model:pending.model});
}
$("modelQuality").onchange=()=>{if(ready||worker)unloadModel();status(modelHint())};
$("transcribe").onclick=startTranscribe;$("stop").onclick=()=>{unloadModel();status("已停止，已有录音与笔记不受影响。模型文件由浏览器缓存。")};
if($("releaseModel"))$("releaseModel").onclick=()=>{unloadModel();status("已释放模型，可切换推理设备重新加载。")};
$("heroUpload").onclick=$("uploadPick").onclick=()=>{if(!busy&&!loading)$("audioFile").click()};if($("replaceFile"))$("replaceFile").onclick=()=>$("audioFile").click();
$("audioFile").onchange=e=>{const f=e.target.files?.[0];e.target.value="";if(f)loadFile(f)};
$("demoBtn").onclick=loadDemo;$("heroArtDemo").onclick=loadDemo;$("heroArtDemo").addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();loadDemo()}});$("clearFile").onclick=()=>{if(!busy&&!loading&&canReplace())resetWorkspace()};
const zone=$("dropZone");zone.addEventListener("click",e=>{if(e.target.id!=="uploadPick"&&!loading&&!busy)$("audioFile").click()});zone.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target===zone){e.preventDefault();$("audioFile").click()}});
zone.addEventListener("dragover",e=>{e.preventDefault();zone.classList.add("drag")});zone.addEventListener("dragleave",()=>zone.classList.remove("drag"));zone.addEventListener("drop",e=>{e.preventDefault();zone.classList.remove("drag");const files=e.dataTransfer.files;if(files.length>1)notice("当前小工具一次处理一个录音，请选择其中一个文件。",true);else if(files.length===1)loadFile(files[0])});
refreshControls();

const themeButton=$("themeToggle");
function applyTheme(next,save=true){const dark=next==="dark";document.documentElement.dataset.theme=dark?"dark":"light";themeButton.textContent=dark?"☀ 浅色":"☾ 深色";themeButton.setAttribute("aria-pressed",String(dark));document.querySelector('meta[name="theme-color"]').setAttribute("content",dark?"#0c1420":"#f7f8fb");if(save)try{localStorage.setItem("voicepocket-theme",dark?"dark":"light")}catch{}drawWave()}
let savedTheme="light";try{savedTheme=localStorage.getItem("voicepocket-theme")||"light"}catch{}
applyTheme(savedTheme,false);themeButton.onclick=()=>applyTheme(document.documentElement.dataset.theme==="dark"?"light":"dark");
