import OpenCC from "./vendor/opencc-js/t2cn.mjs";
const convertChinese=OpenCC.Converter({from:"t",to:"cn"});
export const simplifyChinese=value=>convertChinese(String(value??""));
// VoicePocket pure browser helpers. Ported user-facing ideas from the portfolio
// speech quality audit, timestamp retrieval and noise-robustness projects.
export const TARGET_RATE=16000;
export const MAX_SECONDS=20*60;
export const MAX_BYTES=80*1024*1024;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export function rms(x){if(!x.length)return 0;let s=0;for(const v of x)s+=v*v;return Math.sqrt(s/x.length)}
export function dbfs(v){return 20*Math.log10(Math.max(1e-9,v))}
export function mixMono(channels){
 if(!channels.length||!channels[0].length||channels.some(c=>c.length!==channels[0].length))throw Error("音频声道为空或长度不一致");
 const out=new Float32Array(channels[0].length);
 for(const channel of channels)for(let i=0;i<out.length;i++)out[i]+=channel[i]/channels.length;
 return out;
}
export function inspectAudio(channels,rate){
 if(!Number.isFinite(rate)||rate<=0)throw Error("采样率无效");
 const mono=mixMono(channels);let peak=0,clipped=0,total=0;
 for(const c of channels)for(const v of c){const a=Math.abs(v);peak=Math.max(peak,a);if(a>=.995)clipped++;total++}
 const win=Math.max(1,Math.round(rate*.25));let quietSamples=0;
 for(let i=0;i<mono.length;i+=win){const end=Math.min(i+win,mono.length);let sum=0;for(let j=i;j<end;j++)sum+=mono[j]*mono[j];if(dbfs(Math.sqrt(sum/(end-i)))<-48)quietSamples+=end-i}
 const volume=dbfs(rms(mono)),clipRate=clipped/total,quietRate=quietSamples/mono.length;
 const flags=[];
 if(clipRate>.0005)flags.push({kind:"warn",title:"可能有爆音",detail:"部分采样点接近音量上限；已削波的声音无法靠增益恢复。" });
 if(peak<.06||volume<-37)flags.push({kind:"warn",title:"声音偏小",detail:"可以试用清晰试听（增益有限制）或重新录制。" });
 if(quietRate>.48)flags.push({kind:"info",title:"安静片段较多",detail:"可能是讲话间的停顿，也可能是录音空白，建议试听检查。" });
 if(quietRate>.95)flags.push({kind:"warn",title:"几乎听不到声音",detail:"请确认麦克风与音频文件，避免产生错误转写。" });
 if(!flags.length)flags.push({kind:"ok",title:"未发现明显音量异常",detail:"仅检查解码后的音量、削波和安静片段，不代表语音一定清晰。" });
 return {mono,duration:mono.length/rate,channels:channels.length,sampleRate:rate,peak,rmsDb:volume,clipRate,quietRate,flags};
}
export function bins(samples,count=160){
 const n=Math.max(1,Math.min(count,Math.max(1,samples.length))),out=[];
 for(let b=0;b<n;b++){const lo=Math.floor(b*samples.length/n),hi=Math.floor((b+1)*samples.length/n);let low=0,high=0;for(let j=lo;j<hi;j++){low=Math.min(low,samples[j]);high=Math.max(high,samples[j])}out.push([low,high])}return out;
}
export function enhance(samples,rate){
 // High-pass at 80 Hz to reduce rumble; peak-normalize with at most 3x gain.
 const out=new Float32Array(samples.length),rc=1/(2*Math.PI*80),a=rc/(rc+1/rate);
 let prevX=0,prevY=0,peak=0;
 for(let i=0;i<samples.length;i++){const x=samples[i],y=a*(prevY+x-prevX);out[i]=y;peak=Math.max(peak,Math.abs(y));prevX=x;prevY=y}
 const gain=peak>0?Math.min(3,.88/peak):1;
 for(let i=0;i<out.length;i++)out[i]*=gain;
 return out;
}
function rng(seed){let t=seed>>>0;return ()=>{t|=0;t=t+0x6D2B79F5|0;let x=Math.imul(t^t>>>15,1|t);x=x+Math.imul(x^x>>>7,61|x)^x;return ((x^x>>>14)>>>0)/4294967296}}
export function addNoise(samples,snrDb=10,seed=42){
 const random=rng(seed),out=new Float32Array(samples.length),noise=new Float32Array(samples.length);
 for(let i=0;i<noise.length;i+=2){const r=Math.sqrt(-2*Math.log(Math.max(1e-12,random()))),t=2*Math.PI*random();noise[i]=r*Math.cos(t);if(i+1<noise.length)noise[i+1]=r*Math.sin(t)}
 const amp=rms(samples),nr=rms(noise),scale=nr>0?amp/(nr*10**(snrDb/20)):0;let peak=0;
 for(let i=0;i<out.length;i++){out[i]=samples[i]+noise[i]*scale;peak=Math.max(peak,Math.abs(out[i]))}
 const gain=peak>.98?.98/peak:1;
 if(gain!==1)for(let i=0;i<out.length;i++)out[i]*=gain;
 return {samples:out,gain,snrDb,seed};
}
export function encodeWav(samples,rate=TARGET_RATE){
 const b=new ArrayBuffer(44+samples.length*2),v=new DataView(b),write=(off,s)=>{for(let i=0;i<s.length;i++)v.setUint8(off+i,s.charCodeAt(i))};
 write(0,"RIFF");v.setUint32(4,36+samples.length*2,true);write(8,"WAVE");write(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);write(36,"data");v.setUint32(40,samples.length*2,true);
 for(let i=0;i<samples.length;i++){const x=clamp(samples[i],-1,1);v.setInt16(44+i*2,Math.round(x<0?x*32768:x*32767),true)}return b;
}
export function timeLabel(sec){let n=Math.max(0,Math.floor(Number(sec)||0));const h=Math.floor(n/3600),m=Math.floor(n/60)%60,s=n%60,p=x=>String(x).padStart(2,"0");return (h?h+":":"")+p(m)+":"+p(s)}
export function srtTime(sec){let ms=Math.max(0,Math.round(Number(sec)*1000)),h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60,p=x=>String(x).padStart(2,"0");return p(h)+":"+p(m)+":"+p(s)+","+String(ms%1000).padStart(3,"0")}
const finite=(v)=>typeof v==="number"&&Number.isFinite(v);
export function normalizeSegments(items,duration){
 if(!Array.isArray(items))throw Error("字幕需要包含 segments 数组");
 if(items.length>10000)throw Error("字幕条数过多");
 const rows=[];
 for(const item of items){
  const start=Number(item.start),end=Number(item.end),text=String(item.text??"").trim();
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||start>=duration+.05||end>duration+.25||!text)throw Error("字幕时间或文字无效，请确认与本录音匹配");
  rows.push({start:clamp(start,0,duration),end:clamp(end,0,duration),text:text.slice(0,6000),star:!!item.star,note:String(item.note??"").slice(0,2000),...(typeof item.rawText==="string"?{rawText:item.rawText.slice(0,6000)}:{})});
 }
 return rows.filter(r=>r.end>r.start).sort((a,b)=>a.start-b.start||a.end-b.end).map((r,i)=>({...r,id:"s"+i}));
}
export function asrSegments(result,duration){
 const clean=[];const chunks=Array.isArray(result?.chunks)?result.chunks:[];
 for(let i=0;i<chunks.length;i++){
  const c=chunks[i],ts=c.timestamp||[],start=ts[0],end=finite(ts[1])?ts[1]:chunks[i+1]?.timestamp?.[0]??duration;
  if(!finite(start)||!finite(end)||start<0||start>=duration||end<=start||!String(c.text??"").trim())continue;
  clean.push({start:clamp(start,0,duration),end:clamp(end,0,duration),text:c.text});
 }
 if(clean.length)return {segments:normalizeSegments(clean,duration),estimated:chunks.some(c=>!finite(c.timestamp?.[0])||!finite(c.timestamp?.[1]))};
 const text=String(result?.text??"").trim();return {segments:text&&duration>0?normalizeSegments([{start:0,end:duration,text}],duration):[],estimated:true};
}
function readTime(s){const m=s.trim().match(/^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{3})$/);if(!m||Number(m[2])>=60||Number(m[3])>=60)return NaN;return Number(m[1])*3600+Number(m[2])*60+Number(m[3])+Number(m[4])/1000}
export function parseSrt(text,duration){
 const blocks=String(text).replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").trim().split(/\n\s*\n/),out=[];
 for(const block of blocks){const lines=block.split("\n"),i=lines.findIndex(l=>l.includes("-->"));if(i<0)throw Error("字幕格式无效：缺少时间范围");const [a,b]=lines[i].split("-->");out.push({start:readTime(a),end:readTime(b.trim().split(/\s+/)[0]),text:lines.slice(i+1).join(" ").trim()})}
 return normalizeSegments(out,duration);
}
const norm=s=>simplifyChinese(String(s??"").normalize("NFKC")).toLowerCase();
export function searchSegments(segments,query="",starOnly=false){
 const terms=norm(query).trim().split(/\s+/).filter(Boolean);
 return segments.filter(s=>(!starOnly||s.star)&&terms.every(t=>norm(s.text+" "+s.note).includes(t)));
}
export function makeSrt(segments){return segments.map((s,i)=>String(i+1)+"\n"+srtTime(s.start)+" --> "+srtTime(s.end)+"\n"+s.text).join("\n\n")+"\n"}
export function makeText(segments,notesOnly=false){return segments.filter(s=>!notesOnly||s.star||s.note).map(s=>"["+timeLabel(s.start)+"–"+timeLabel(s.end)+"] "+s.text+(s.note?"\n笔记："+s.note:"")).join("\n\n")+"\n"}
