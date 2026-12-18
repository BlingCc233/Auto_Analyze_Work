import { readFile } from "node:fs/promises";
import path from "node:path";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { readDate, selectClockEvidence } from "../src/time-evidence.js";
import yaml from "js-yaml";
import * as ort from "./inference-runtime.mjs";
import { facilityLetterStrips } from './facility-lettering.mjs';

const DET_SIZE = 1280;
const REC_HEIGHT = 48;
const REC_WIDTH = 320;
let runtimePromise;
let sceneRuntimePromise;
async function loadSceneRuntime(root) {
  const roots=[path.join(root,'scene-ocr'),path.join(root,'resources','scene-ocr')];
  for(const directory of roots){try{const config=yaml.load(await readFile(path.join(directory,'inference.yml'),'utf8'));const rec=await ort.InferenceSession.create(path.join(directory,'inference.onnx'),{executionProviders:['wasm']});return {rec,dictionary:config.PostProcess.character_dict};}catch{}}
  return null;
}

function wasmError(code, message) {
  return Object.assign(new Error(message), { code });
}

function decodeImage(buffer, mimeType) {
  if (mimeType === "image/png") {
    const image = PNG.sync.read(buffer);
    return { width: image.width, height: image.height, data: image.data };
  }
  const image = jpeg.decode(buffer, {
    formatAsRGBA: true,
    tolerantDecoding: true,
    useTArray: true
  });
  return { width: image.width, height: image.height, data: image.data };
}

function bilinearPixel(image, x, y, channel) {
  const left = Math.max(0, Math.min(image.width - 1, Math.floor(x)));
  const top = Math.max(0, Math.min(image.height - 1, Math.floor(y)));
  const right = Math.min(image.width - 1, left + 1);
  const bottom = Math.min(image.height - 1, top + 1);
  const xWeight = x - left;
  const yWeight = y - top;
  const offset = (px, py) => (py * image.width + px) * 4 + channel;
  const topValue = image.data[offset(left, top)] * (1 - xWeight)
    + image.data[offset(right, top)] * xWeight;
  const bottomValue = image.data[offset(left, bottom)] * (1 - xWeight)
    + image.data[offset(right, bottom)] * xWeight;
  return topValue * (1 - yWeight) + bottomValue * yWeight;
}

function detTensor(image) {
  const scale = Math.min(1, DET_SIZE / Math.max(image.width, image.height));
  const width = Math.max(32, Math.round(image.width * scale / 32) * 32);
  const height = Math.max(32, Math.round(image.height * scale / 32) * 32);
  const data = new Float32Array(3 * width * height);
  const means = [0.485, 0.456, 0.406];
  const stds = [0.229, 0.224, 0.225];
  const sourceChannels = [2, 1, 0];
  for (let y = 0; y < height; y += 1) {
    const sourceY = (y + 0.5) * image.height / height - 0.5;
    for (let x = 0; x < width; x += 1) {
      const sourceX = (x + 0.5) * image.width / width - 0.5;
      const target = y * width + x;
      for (let channel = 0; channel < 3; channel += 1) {
        const value = bilinearPixel(image, sourceX, sourceY, sourceChannels[channel]) / 255;
        data[channel * width * height + target] = (value - means[channel]) / stds[channel];
      }
    }
  }
  return {
    tensor: new ort.Tensor("float32", data, [1, 3, height, width]),
    width,
    height
  };
}

function connectedBoxes(probabilities, width, height) {
  const visited = new Uint8Array(width * height);
  const boxes = [];
  const threshold = 0.2;
  const neighbors = [-1, 1, -width, width];
  for (let start = 0; start < probabilities.length; start += 1) {
    if (visited[start] || probabilities[start] < threshold) continue;
    const queue = [start];
    visited[start] = 1;
    let cursor = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let score = 0;
    let count = 0;
    while (cursor < queue.length) {
      const index = queue[cursor++];
      const x = index % width;
      const y = Math.floor(index / width);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      score += probabilities[index];
      count += 1;
      for (const offset of neighbors) {
        const next = index + offset;
        if (
          next < 0
          || next >= probabilities.length
          || visited[next]
          || probabilities[next] < threshold
          || (offset === -1 && x === 0)
          || (offset === 1 && x === width - 1)
        ) continue;
        visited[next] = 1;
        queue.push(next);
      }
    }
    const boxWidth = maxX - minX + 1;
    const boxHeight = maxY - minY + 1;
    if (count < 10 || boxWidth < 3 || boxHeight < 3 || score / count < 0.4) continue;
    const padX = Math.max(2, Math.round(boxWidth * 0.2));
    const padY = Math.max(2, Math.round(boxHeight * 0.2));
    boxes.push({
      x1: Math.max(0, minX - padX),
      y1: Math.max(0, minY - padY),
      x2: Math.min(width - 1, maxX + padX),
      y2: Math.min(height - 1, maxY + padY),
      score: score / count
    });
  }
  return boxes.sort((left, right) => left.y1 - right.y1 || left.x1 - right.x1);
}

function cropImage(image, box, detWidth, detHeight) {
  const x1 = Math.max(0, Math.floor(box.x1 * image.width / detWidth));
  const y1 = Math.max(0, Math.floor(box.y1 * image.height / detHeight));
  const x2 = Math.min(image.width, Math.ceil((box.x2 + 1) * image.width / detWidth));
  const y2 = Math.min(image.height, Math.ceil((box.y2 + 1) * image.height / detHeight));
  return { image, x1, y1, x2, y2 };
}

function recTensor(crop, recWidth=REC_WIDTH) {
  const sourceWidth = Math.max(1, crop.x2 - crop.x1);
  const sourceHeight = Math.max(1, crop.y2 - crop.y1);
  const contentWidth = Math.max(
    1,
    Math.min(recWidth, Math.ceil(REC_HEIGHT * sourceWidth / sourceHeight))
  );
  const data = new Float32Array(3 * REC_HEIGHT * recWidth);
  for (let y = 0; y < REC_HEIGHT; y += 1) {
    const sourceY = crop.y1 + (y + 0.5) * sourceHeight / REC_HEIGHT - 0.5;
    for (let x = 0; x < contentWidth; x += 1) {
      const sourceX = crop.x1 + (x + 0.5) * sourceWidth / contentWidth - 0.5;
      const target = y * recWidth + x;
      for (let channel = 0; channel < 3; channel += 1) {
        const value = bilinearPixel(crop.image, sourceX, sourceY, 2 - channel) / 255;
        data[channel * REC_HEIGHT * recWidth + target] = (value - 0.5) / 0.5;
      }
    }
  }
  return new ort.Tensor("float32", data, [1, 3, REC_HEIGHT, recWidth]);
}

function ctcDecode(output, dictionary) {
  const [, steps, classes] = output.dims;
  let previous = -1;
  let text = "";
  let score = 0;
  let count = 0;
  for (let step = 0; step < steps; step += 1) {
    const offset = step * classes;
    let best = 0;
    let probability = output.data[offset];
    for (let index = 1; index < classes; index += 1) {
      if (output.data[offset + index] > probability) {
        best = index;
        probability = output.data[offset + index];
      }
    }
    if (best !== 0 && best !== previous && dictionary[best - 1]) {
      text += dictionary[best - 1];
      score += probability;
      count += 1;
    }
    previous = best;
  }
  return { text: text.trim(), score: count ? score / count : 0 };
}

async function loadRuntime(root) {
  const detRoot = path.join(root, "ocr", "models", "PP-OCRv6_tiny_det");
  const recRoot = path.join(root, "ocr", "models", "PP-OCRv6_tiny_rec");
  const localDetRoot = path.join(root, "resources", "ppocrv6", "PP-OCRv6_tiny_det");
  const localRecRoot = path.join(root, "resources", "ppocrv6", "PP-OCRv6_tiny_rec");
  const resolveRoot = async (preferred, local) => {
    try {
      await readFile(path.join(preferred, "model.onnx"));
      return preferred;
    } catch {
      return local;
    }
  };
  const actualDetRoot = await resolveRoot(detRoot, localDetRoot);
  const actualRecRoot = await resolveRoot(recRoot, localRecRoot);
  const config = yaml.load(await readFile(path.join(actualRecRoot, "inference.yml"), "utf8"));
  const dictionary = config?.PostProcess?.character_dict;
  if (!Array.isArray(dictionary) || !dictionary.length) {
    throw wasmError("PPOCRV6_START_FAILED", "PP-OCRv6字符表无效");
  }
  ort.env.wasm.numThreads = 1;
  const [det, rec] = await Promise.all([
    ort.InferenceSession.create(path.join(actualDetRoot, "model.onnx"), {
      executionProviders: ["wasm"]
    }),
    ort.InferenceSession.create(path.join(actualRecRoot, "model.onnx"), {
      executionProviders: ["wasm"]
    })
  ]);
  return { det, rec, dictionary };
}

async function recognizeRegion(runtime, image) {
  const prepared = detTensor(image);
  const outputs = await runtime.det.run({ x: prepared.tensor });
  const probability = outputs[runtime.det.outputNames[0]];
  const boxes = connectedBoxes(probability.data, probability.dims[3], probability.dims[2]);
  const lines = [];
  for (const box of boxes.slice(0, 100)) {
    const crop = cropImage(image, box, prepared.width, prepared.height);
    const recOutputs = await runtime.rec.run({ x: recTensor(crop) });
    const decoded = ctcDecode(recOutputs[runtime.rec.outputNames[0]], runtime.dictionary);
    if (!decoded.text || decoded.score < 0.25) continue;
    lines.push({
      text: decoded.text,
      score: decoded.score,
      x: crop.x1,
      y: crop.y1,
      width: crop.x2 - crop.x1,
      height: crop.y2 - crop.y1
    });
  }
  return lines;
}

async function recognizeDirectCrop(runtime, image, {
  x1,
  y1,
  x2,
  y2
}) {
  const crop = {
    image,
    x1: Math.max(0, Math.floor(image.width * x1)),
    y1: Math.max(0, Math.floor(image.height * y1)),
    x2: Math.min(image.width, Math.ceil(image.width * x2)),
    y2: Math.min(image.height, Math.ceil(image.height * y2))
  };
  const outputs = await runtime.rec.run({ x: recTensor(crop) });
  const decoded = ctcDecode(outputs[runtime.rec.outputNames[0]], runtime.dictionary);
  if (!decoded.text || decoded.score < 0.25) return null;
  return {
    text: decoded.text,
    score: decoded.score,
    x: crop.x1,
    y: crop.y1
  };
}

function cropWatermarkClock(image, {
  x1 = 0,
  y1 = 0.50,
  x2 = 0.42,
  y2 = 0.68
} = {}) {
  const left = Math.max(0, Math.floor(image.width * x1));
  const top = Math.max(0, Math.floor(image.height * y1));
  const right = Math.min(image.width, Math.ceil(image.width * x2));
  const bottom = Math.min(image.height, Math.ceil(image.height * y2));
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const sourceStart = ((y + top) * image.width + left) * 4;
    data.set(image.data.subarray(sourceStart, sourceStart + width * 4), y * width * 4);
  }
  return { width, height, data };
}

export async function recognizePpOcrWasm(buffer, mimeType, {
  root = path.resolve("."), reviewScene = true
} = {}) {
  const started = performance.now();
  runtimePromise ??= loadRuntime(root).catch((error) => {
    runtimePromise = null;
    throw error;
  });
  const runtime = await runtimePromise;
  const image = decodeImage(buffer, mimeType);
  const [lines, detectedTimeLines, focusedTimeLines, ...directTimeLines] = await Promise.all([
    recognizeRegion(runtime, image),
    recognizeRegion(runtime, cropWatermarkClock(image)),
    // The large clock sits below the date on recent watermark layouts. Keep
    // this crop independent so date/weather text cannot become a clock value.
    recognizeRegion(runtime, cropWatermarkClock(image, {
      x1: 0,
      y1: 0.60,
      x2: 0.14,
      y2: 0.79
    })),
    recognizeDirectCrop(runtime, image, {
      x1: 0,
      y1: 0.61,
      x2: 0.11,
      y2: 0.78
    }),
    recognizeDirectCrop(runtime, image, {
      x1: 0,
      y1: 0.58,
      x2: 0.18,
      y2: 0.79
    }),
    // Older watermark templates place the clock above the recent layout.
    // Keep it after the targeted crops so it can only supply a fallback.
    recognizeDirectCrop(runtime, image, {
      x1: 0,
      y1: 0.56,
      x2: 0.17,
      y2: 0.68
    })
  ]);
  // Small road signs lose detail when the full photo is reduced to DET_SIZE.
  // Overlapping scene crops retain their native resolution and omit the clock.
  for (const [x1,y1,x2,y2] of (image.width >= 1600 && image.width > image.height ? [[0,.16,.55,.62],[.45,.16,1,.62]] : image.width/image.height<1.6 ? [[0,.22,1,.62]] : [])) {
      const scene = cropWatermarkClock(image, { x1, y1, x2, y2 });
      const sceneLines = await recognizeRegion(runtime, scene);
      for (const line of sceneLines) {
        const translated = {...line,x:line.x+Math.floor(image.width*x1),y:line.y+Math.floor(image.height*y1)};
        if (!lines.some(existing=>existing.text===translated.text&&Math.abs(existing.x-translated.x)<40&&Math.abs(existing.y-translated.y)<40)) lines.push(translated);
      }
  }
  if(lines.some(line=>/未授权位置/.test(line.text)) || !lines.some(line=>/(?:收费站|隧道|大[酉西面]山|互助[南东]|平安)/.test(line.text))){
    const scene=cropWatermarkClock(image,{x1:.08,y1:.18,x2:.96,y2:.64});
    const scale=1.5;
    const resized={width:Math.round(scene.width*scale),height:Math.round(scene.height*scale),data:new Uint8Array(Math.round(scene.width*scale)*Math.round(scene.height*scale)*4)};
    for(let y=0;y<resized.height;y++)for(let x=0;x<resized.width;x++)for(let c=0;c<4;c++)resized.data[(y*resized.width+x)*4+c]=bilinearPixel(scene,x/scale,y/scale,c);
    for(const line of await recognizeRegion(runtime,resized)){lines.push({...line,x:line.x/scale+image.width*.08,y:line.y/scale+image.height*.18,source:'scene-detail'});}
  }
  const sceneCharacters=lines.filter(line=>line.y<image.height*.65&&line.y>image.height*.15&&line.height>=image.height*.008&&line.height<image.height*.10&&line.text.length<=8&&/[\u4e00-\u9fff]/.test(line.text));
  const mergedRows=[];
  for(const line of sceneCharacters.sort((a,b)=>a.y-b.y||a.x-b.x)){
    const row=mergedRows.find(row=>Math.abs(row.y-line.y)<Math.max(row.height,line.height)*.55);
    if(row){row.items.push(line);row.height=Math.max(row.height,line.height);}else mergedRows.push({y:line.y,height:line.height,items:[line]});
  }
  for(const row of mergedRows){
    const candidates=row.items.sort((a,b)=>a.x-b.x);const groups=[];
    for(const line of candidates){const group=groups.at(-1);if(group&&line.x-group.at(-1).x-group.at(-1).width<Math.max(line.height,group.at(-1).height)*4&&line.x>group.at(-1).x+2)group.push(line);else groups.push([line]);}
    for(const group of groups.filter(group=>group.length>=2).slice(0,4)){
      const x1=Math.max(0,Math.min(...group.map(p=>p.x))-row.height*.15),y1=Math.max(0,Math.min(...group.map(p=>p.y))-row.height*.12),x2=Math.min(image.width,Math.max(...group.map(p=>p.x+p.width))+row.height*.15),y2=Math.min(image.height,Math.max(...group.map(p=>p.y+p.height))+row.height*.12);
      const output=await runtime.rec.run({x:recTensor({image,x1,y1,x2,y2})});const decoded=ctcDecode(output[runtime.rec.outputNames[0]],runtime.dictionary);
      if(decoded.score>.5)lines.push({text:decoded.text,score:decoded.score,x:x1,y:y1,width:x2-x1,height:y2-y1,source:'merged-scene-sign'});
    }
  }
  if(reviewScene)sceneRuntimePromise ??= loadSceneRuntime(root);
  const sceneRuntime=reviewScene?await sceneRuntimePromise:null;
  if(sceneRuntime){
    for(const strip of facilityLetterStrips(image)){
      const crop={image:strip.image,x1:0,y1:0,x2:strip.image.width,y2:strip.image.height};
      const recWidth=Math.max(160,Math.min(640,Math.ceil(strip.image.width/strip.image.height*48/32)*32));
      const output=await sceneRuntime.rec.run({x:recTensor(crop,recWidth)});
      const decoded=ctcDecode(output[sceneRuntime.rec.outputNames[0]],sceneRuntime.dictionary);
      if(decoded.score>=.75)lines.push({text:decoded.text,score:decoded.score,x:strip.x,y:strip.y,width:strip.width,height:strip.height,source:'facility-lettering'});
    }
    const rows=[];
    for(let y=Math.floor(image.height*.15);y<image.height*.57;y++){
      let count=0,left=image.width,right=0;
      for(let x=Math.floor(image.width*.08);x<image.width*.94;x++){const i=(y*image.width+x)*4,r=image.data[i],g=image.data[i+1],b=image.data[i+2];if(r>95&&r>g*1.22&&r>b*1.16&&r-g>24){count++;left=Math.min(left,x);right=Math.max(right,x);}}
      if(count>=Math.max(4,image.width*.003)){const prior=rows.at(-1);if(prior&&y-prior.y2<Math.max(5,image.height*.003)){prior.y2=y;prior.x1=Math.min(prior.x1,left);prior.x2=Math.max(prior.x2,right);prior.count+=count;}else rows.push({x1:left,x2:right,y1:y,y2:y,count});}
    }
    for(const row of rows.filter(p=>p.y2-p.y1>3&&p.y2-p.y1<image.height*.09&&p.x2-p.x1>20).sort((a,b)=>b.count-a.count).slice(0,5)){
      const pad=Math.max(3,(row.y2-row.y1)*.15),crop={image,x1:Math.max(0,row.x1-pad),x2:Math.min(image.width,row.x2+pad),y1:Math.max(0,row.y1-pad),y2:Math.min(image.height,row.y2+pad)};
      const width=Math.max(160,Math.min(960,Math.ceil((crop.x2-crop.x1)/(crop.y2-crop.y1)*48/32)*32));
      const output=await sceneRuntime.rec.run({x:recTensor(crop,width)}),decoded=ctcDecode(output[sceneRuntime.rec.outputNames[0]],sceneRuntime.dictionary);
      if(decoded.score>.5)lines.push({text:decoded.text,score:decoded.score,x:crop.x1,y:crop.y1,width:crop.x2-crop.x1,height:crop.y2-crop.y1,source:'red-facility-name'});
    }
    const candidates=lines.filter(line=>line.y>image.height*.16&&line.y<image.height*.65&&line.height>image.height*.008&&line.height<image.height*.12&&line.width<image.width*.70&&line.width>image.width*.012&&!/ETC|km|保持|车距|车辆|人工|海拔|星期|[0-9]{3}/i.test(line.text)).sort((a,b)=>b.height-a.height);
    const selected=[];
    for(const line of candidates){if(selected.some(p=>Math.abs(p.x-line.x)<15&&Math.abs(p.y-line.y)<15))continue;selected.push(line);if(selected.length>=18)break;}
    for(const line of selected){const pad=Math.max(2,line.height*.12),crop={image,x1:Math.max(0,line.x-pad),y1:Math.max(0,line.y-pad),x2:Math.min(image.width,line.x+line.width+pad),y2:Math.min(image.height,line.y+line.height+pad)};const output=await sceneRuntime.rec.run({x:recTensor(crop,Math.max(160,Math.min(640,Math.ceil((crop.x2-crop.x1)/(crop.y2-crop.y1)*48/32)*32)))});const decoded=ctcDecode(output[sceneRuntime.rec.outputNames[0]],sceneRuntime.dictionary);if(decoded.score>.5)lines.push({...line,text:decoded.text,score:decoded.score,source:'server-scene-rec'});}
  }
  const timeLines = [
    ...directTimeLines.filter(Boolean).map((line,index)=>({...line,source:`legacy-direct-${index}`})),
    ...focusedTimeLines.map(line=>({...line,source:'focused-detector'})),
    ...detectedTimeLines.map(line=>({...line,source:'watermark-detector'}))
  ];
  const dateAnchor = lines.filter(line=>readDate(line.text) && line.x < image.width*.5).sort((a,b)=>b.score-a.score)[0];
  // 日期和星期行锚定实际时钟位置，避免固定裁剪读到天气或海拔。
  const weekAnchor = lines.find(line=>/星期/.test(line.text)&&line.x<image.width*.4);
  const anchor = dateAnchor || weekAnchor;
  const top = dateAnchor ? dateAnchor.y/image.height-.018 : weekAnchor ? weekAnchor.y/image.height-.07 : .60;
  const right = dateAnchor ? Math.min(.24,Math.max(.09,dateAnchor.x/image.width+.012)) : weekAnchor ? Math.min(.24, Math.max(.09,weekAnchor.x/image.width-.012)) : .17;
  const bottom = dateAnchor ? dateAnchor.y/image.height+.073 : weekAnchor ? weekAnchor.y/image.height+.045 : .72;
  const clockCrop = cropWatermarkClock(image,{x1:0,y1:Math.max(0,top-.02),x2:Math.max(right,.20),y2:Math.min(1,bottom+.01)});
  const zoomLines = await recognizeRegion(runtime,clockCrop);
  for(const line of zoomLines)timeLines.push({...line,source:'adaptive-detector',anchored:Boolean(anchor)});
  for(const [index,padding] of [0,.012].entries()){
    const line=await recognizeDirectCrop(runtime,image,{x1:0,y1:Math.max(0,top-padding),x2:Math.min(.30,right+padding),y2:Math.min(1,bottom+padding)});
    if(line)timeLines.push({...line,source:`adaptive-direct-${index}`,anchored:Boolean(anchor)});
  }
  const preliminary=selectClockEvidence({lines,timeLines,width:image.width,height:image.height});
  if(!preliminary.reliable){
    if(sceneRuntime){
      for(const padding of [0,.012]){
        const crop={image,x1:0,y1:Math.max(0,Math.floor(image.height*(top-padding))),x2:Math.min(image.width,Math.ceil(image.width*(right+padding))),y2:Math.min(image.height,Math.ceil(image.height*(bottom+padding)))};
        const output=await sceneRuntime.rec.run({x:recTensor(crop,320)}),decoded=ctcDecode(output[sceneRuntime.rec.outputNames[0]],sceneRuntime.dictionary);
        if(decoded.text)timeLines.push({...decoded,source:`server-clock-${padding}`,anchored:Boolean(anchor)});
      }
    }
    // 仅对低置信照片再次检测左下水印，保留所有候选给一致性判断。
    const region=cropWatermarkClock(image,{x1:0,y1:.52,x2:.40,y2:.83});
    const extra=await recognizeRegion(runtime,region);
    for(const line of extra){lines.push({...line,x:line.x,y:line.y+Math.floor(image.height*.52),source:'watermark-high-resolution'});}
  }
  return {
    ok: true,
    engine: "ppocrv6-tiny-wasm",
    width: image.width,
    height: image.height,
    lines,
    timeLines,
    confidence: lines.length
      ? lines.reduce((sum, line) => sum + line.score, 0) / lines.length * 100
      : 0,
    durationMs: Math.round(performance.now() - started)
  };
}

export function resetPpOcrWasmForTests() {
  runtimePromise = null;
}
