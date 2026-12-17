// Zero-dependency type sanity: core modules load and export documented shapes.
const checks=[['../src/core/devices',['classifyDevice','normalizeDevice']],['../src/core/routing',['buildRoutes','validateRoutes']],['../src/core/mixer',['DelayLine','RingBuffer','mixBuffers']],['../src/core/latency',['computeAlignment','bufferProfile']],['../src/core/engine',['BroadcastEngine']],['../src/core/backends',['parsePactlSinks','platformCapabilities']],['../src/core/presets',['makePreset','builtinScenes']],['../src/core/store',['JsonStore']]];
let bad=0;for(const[m,keys]of checks){const mod=require(m);for(const k of keys)if(typeof mod[k]!=='function'){bad++;console.error(m,k);}}
console.log(`typecheck: ${checks.length} modules, ${bad} problems`);process.exit(bad?1:0);
