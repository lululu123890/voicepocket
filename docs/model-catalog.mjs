// Fixed, public multilingual Whisper ONNX checkpoints. Weights, not runtime, in decimal MB.
export const MODELS=Object.freeze({
 tiny:Object.freeze({name:"快速",key:"tiny",repo:"onnx-community/whisper-tiny",revision:"ff4177021cc41f7db950912b73ea4fdf7d01d8e7",mb:41}),
 base:Object.freeze({name:"均衡",key:"base",repo:"onnx-community/whisper-base",revision:"27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c",mb:77}),
 small:Object.freeze({name:"细致",key:"small",repo:"onnx-community/whisper-small",revision:"36050c46d777d46dc4b5f43f6d90574fc38f8732",mb:249})
});
export const DEFAULT_MODEL="base";
export function chooseModel(key){return Object.hasOwn(MODELS,key)?MODELS[key]:MODELS[DEFAULT_MODEL]}
