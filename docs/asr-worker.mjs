import {chooseModel} from "./model-catalog.mjs?v=2";
const LIB="https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js";
let pipe=null,api=null,busy=false;
const send=(type,x={})=>self.postMessage({type,...x});
function report(p){if(p.status==="progress")send("progress",{file:String(p.file||"").split("/").at(-1),pct:Number.isFinite(p.progress)?Math.round(p.progress):null});else if(p.status==="initiate")send("status",{message:"正在准备模型文件…"})}
async function load(mode,key){
 const model=chooseModel(key);
 api=await import(LIB);api.env.allowLocalModels=false;api.env.useBrowserCache=true;api.env.backends.onnx.wasm.numThreads=1;api.env.backends.onnx.wasm.proxy=false;
 let choices=mode==="cpu"?["wasm"]:mode==="gpu"?["webgpu"]:["webgpu","wasm"];
 if(mode==="auto"){try{if(!self.navigator.gpu||!(await self.navigator.gpu.requestAdapter()))choices=["wasm"]}catch{choices=["wasm"]}}
 let last;
 for(const device of choices){try{send("status",{message:device==="wasm"?"初始化本机 CPU 模型…":"初始化 WebGPU 模型…"});
  pipe=await api.pipeline("automatic-speech-recognition",model.repo,{device,dtype:"q8",revision:model.revision,progress_callback:report});
  send("ready",{device,model:model.repo,key:model.key});return;
 }catch(e){last=e;pipe=null;if(device==="webgpu"&&choices.length>1)send("status",{message:"WebGPU 初始化失败，尝试 CPU 兼容模式…"})}}
 throw last||Error("无法初始化模型");
}
self.onmessage=async({data:m})=>{
 if(busy||!["load","transcribe"].includes(m?.type))return;busy=true;
 try{if(m.type==="load")await load(m.device,m.model);else{if(!pipe)throw Error("模型尚未加载");if(!(m.audio instanceof Float32Array)||!m.audio.length)throw Error("没有可转写音频");
 send("status",{message:"正在生成转写和时间戳，长录音可能需要几分钟…"});
 const opts={task:"transcribe",return_timestamps:true,chunk_length_s:25,stride_length_s:4};
 if(m.language==="chinese"||m.language==="english")opts.language=m.language;
 const result=await pipe(m.audio,opts);send("result",{result});
 }}catch(e){send("error",{phase:m.type,message:String(e?.message||"本机模型执行失败").slice(0,220)})}finally{busy=false}
};
