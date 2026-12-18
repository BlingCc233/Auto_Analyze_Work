import * as wasm from 'onnxruntime-web';
import * as os from 'node:os';
let native;
if(process.env.PATROL_OCR_BACKEND !== 'wasm') {
  try { native = await import('onnxruntime-node'); } catch {}
}
export const backend = native ? 'native-cpu' : 'wasm';
export const Tensor = (native || wasm).Tensor;
export const env = wasm.env;
export const InferenceSession = {
  async create(model, options = {}) {
    if(native) {
      try {
        return await native.InferenceSession.create(model, {
          ...options, executionProviders: ['cpu'],
          intraOpNumThreads: Math.min(4, os.availableParallelism?.() || os.cpus().length), interOpNumThreads: 1,
          graphOptimizationLevel: 'all',
        });
      } catch(error) {
        console.warn('原生 OCR 模型加载失败，回退 WASM', error.message);
      }
    }
    wasm.env.wasm.numThreads = 1;
    return wasm.InferenceSession.create(model, {...options, executionProviders:['wasm']});
  },
};
