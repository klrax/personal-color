// The app's TFLite models on the Mac (B9, dev only): a Model (src/pipeline/landmarks.ts) that answers
// from a cache of outputs made by tools/models/run_models.py. An input tensor not in the cache is
// saved for that script and the call throws MissingModelOutputs; a run catches it per photo, and
// `npm run models:fill` repeats until nothing is missing. The tensors are the ones the app makes, so
// all pre- and post-processing stays the app's own code.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Model } from '../../src/pipeline/landmarks';

export type ModelName = 'detector' | 'landmarker';

export class MissingModelOutputs extends Error {
  constructor(readonly file: string) {
    super(`No cached model output for ${file}: run \`npm run models:fill\``);
  }
}

type ModelsJson = Record<ModelName, { outputs: { name: string; length: number }[] }>;

export function cachedModel(cache: string, name: ModelName): Model {
  // Output names and lengths, written by run_models.py on its first run.
  const outputs = () => {
    const file = join(cache, 'models.json');
    if (!existsSync(file)) throw new MissingModelOutputs(file);
    return (JSON.parse(readFileSync(file, 'utf8')) as ModelsJson)[name].outputs;
  };
  return {
    get outputs() {
      return outputs();
    },
    runSync([input]) {
      const bytes = new Uint8Array(input);
      const file = `${name}-${createHash('sha256').update(bytes).digest('hex')}.bin`;
      const cached = join(cache, 'out', file);
      if (!existsSync(cached)) {
        mkdirSync(join(cache, 'in'), { recursive: true });
        writeFileSync(join(cache, 'in', file), bytes);
        throw new MissingModelOutputs(file);
      }
      const values = new Float32Array(new Uint8Array(readFileSync(cached)).buffer); // copy: aligned
      let end = 0;
      return outputs().map(({ length }) => {
        end += length;
        return values.slice(end - length, end).buffer;
      });
    },
  };
}
