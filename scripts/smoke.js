const {BroadcastEngine}=require('../src/core/engine');
const e=new BroadcastEngine();
e.setDevices([{id:'bt1',name:'Buds',kind:'bluetooth',enabled:true,latencyMs:200},{id:'bt2',name:'Speaker',kind:'bluetooth',enabled:true,latencyMs:230}]);
e.autoAlign();e.start();
const out=e.processFrame('global',new Float32Array([0.5,-0.5,0.25,-0.25]));
console.log('smoke status',JSON.stringify(e.status()));
console.log('smoke frames',Object.keys(out).join(','));
if(Object.keys(out).length!==2)process.exit(1);
