const test=require('node:test'),assert=require('node:assert');
const D=require('../src/core/devices'),R=require('../src/core/routing'),M=require('../src/core/mixer'),
L=require('../src/core/latency'),P=require('../src/core/presets'),B=require('../src/core/backends'),
{BroadcastEngine}=require('../src/core/engine'),S=require('../src/core/store');
const dev=(id,extra={})=>D.normalizeDevice({id,name:id,...extra});

test('classify bluetooth',()=>assert.equal(D.classifyDevice('Galaxy Buds','bluez_output.x'),'bluetooth'));
test('classify usb dac',()=>assert.equal(D.classifyDevice('USB DAC',''),'usb'));
test('classify hdmi',()=>assert.equal(D.classifyDevice('HDMI Monitor',''),'hdmi'));
test('classify analog',()=>assert.equal(D.classifyDevice('Realtek Speakers',''),'analog'));
test('classify virtual',()=>assert.equal(D.classifyDevice('EchoAura Broadcast','echoaura_broadcast'),'virtual'));
test('normalize clamps volume',()=>assert.equal(dev('a',{volume:9}).volume,1.5));
test('normalize clamps delay',()=>assert.equal(dev('a',{delayMs:9999}).delayMs,1000));
test('normalize requires id',()=>assert.throws(()=>D.normalizeDevice({})));
test('normalize default latency bluetooth',()=>assert.equal(dev('a',{kind:'bluetooth'}).latencyMs,180));
test('dedupe devices',()=>assert.equal(D.dedupeDevices([{id:'a'},{id:'a'},{id:'b'}]).length,2));
test('sort enabled bluetooth first',()=>{const s=D.sortDevices([dev('spk',{kind:'analog'}),dev('buds',{kind:'bluetooth',enabled:true})]);assert.equal(s[0].id,'buds');});
test('bluetooth warning 3',()=>assert.match(D.bluetoothWarning([1,2,3].map(i=>dev('b'+i,{kind:'bluetooth',enabled:true}))),/stutter/));
test('bluetooth warning none',()=>assert.equal(D.bluetoothWarning([dev('b',{kind:'bluetooth',enabled:true})]),null));
test('estimate latency analog',()=>assert.equal(D.estimateLatencyMs('analog'),10));

test('routes only enabled connected',()=>assert.equal(R.buildRoutes([dev('a',{enabled:true}),dev('b')]).length,1));
test('routes by source broadcast',()=>{const r=R.buildRoutes([dev('a',{enabled:true}),dev('b',{enabled:true})]);assert.equal(R.isBroadcast(r),true);});
test('routes per app',()=>{const r=R.buildRoutes([dev('a',{enabled:true,source:'app:vlc'}),dev('b',{enabled:true,source:'app:spotify'})]);assert.equal(R.routesBySource(r).size,2);});
test('validate unknown device',()=>assert.ok(R.validateRoutes([{deviceId:'x',source:'global'}],[dev('a')],[]).length));
test('validate unknown source',()=>assert.ok(R.validateRoutes([{deviceId:'a',source:'app:no'}],[dev('a')],[]).length));
test('validate duplicate route',()=>assert.ok(R.validateRoutes([{deviceId:'a',source:'global'},{deviceId:'a',source:'global'}],[dev('a')],[]).length));
test('validate ok',()=>assert.deepEqual(R.validateRoutes([{deviceId:'a',source:'global'}],[dev('a')],[]),[]));
test('describe route global',()=>assert.match(R.describeRoute({deviceId:'a',source:'global'},[dev('a')],[]),/All PC sound/));
test('tab support chrome',()=>assert.equal(R.tabRoutingSupport('Chrome').level,'per-tab-process'));
test('tab support firefox',()=>assert.equal(R.tabRoutingSupport('Firefox').level,'per-app'));
test('normalize app',()=>assert.equal(R.normalizeApp({name:'VLC',pid:42}).pid,42));

test('db to gain 0db',()=>assert.equal(M.dbToGain(0),1));
test('gain to db',()=>assert.ok(Math.abs(M.gainToDb(0.5)+6.02)<0.01));
test('percent to gain clamp',()=>assert.equal(M.percentToGain(300),1.5));
test('apply gain',()=>assert.deepEqual([...M.applyGain(new Float32Array([0.5]),0.5)],[0.25]));
test('apply gain muted',()=>assert.deepEqual([...M.applyGain(new Float32Array([0.5]),1,true)],[0]));
test('soft clip',()=>assert.equal(M.softClip(2),1));
test('mix buffers',()=>assert.deepEqual([...M.mixBuffers([new Float32Array([0.2,0.1]),new Float32Array([0.3])])],[0.5,0.10000000149011612].map(x=>Math.fround(x))));
test('delay line zero delay',()=>{const d=new M.DelayLine(48000,100,1);assert.deepEqual([...d.process(new Float32Array([1,2]))],[1,2]);});
test('delay line delays',()=>{const d=new M.DelayLine(1000,1000,1);d.setDelayMs(2);const out=d.process(new Float32Array([1,0,0,0]));assert.equal(out[2],1);});
test('delay clamp',()=>{const d=new M.DelayLine();d.setDelayMs(9999);assert.equal(d.delayMs,1000);});
test('ring buffer push pull',()=>{const r=new M.RingBuffer(4);r.push(new Float32Array([1,2,3]));assert.deepEqual([...r.pull(2)],[1,2]);});
test('ring buffer drops oldest',()=>{const r=new M.RingBuffer(2);r.push(new Float32Array([1,2,3]));assert.equal(r.dropped,1);assert.deepEqual([...r.pull(2)],[2,3]);});
test('ring fill ratio',()=>{const r=new M.RingBuffer(4);r.push(new Float32Array([1,2]));assert.equal(r.fillRatio,0.5);});
test('drift correction sign',()=>assert.ok(M.driftCorrectionPpm(0.9)>0&&M.driftCorrectionPpm(0.1)<0));
test('resample identity',()=>assert.deepEqual([...M.resampleLinear(new Float32Array([1,2]),1)],[1,2]));
test('peak and rms',()=>{assert.equal(M.peakLevel(new Float32Array([0.2,-0.7])),Math.fround(0.7));assert.ok(M.rmsLevel(new Float32Array([1,1]))===1);});

test('alignment delays fast device',()=>{const a=L.computeAlignment([dev('bt',{enabled:true,latencyMs:200}),dev('usb',{enabled:true,latencyMs:20})]);assert.equal(a.delays.usb,180);assert.equal(a.delays.bt,0);});
test('apply alignment syncs',()=>{const ds=L.applyAlignment([dev('bt',{enabled:true,latencyMs:200}),dev('usb',{enabled:true,latencyMs:20})]);assert.equal(L.syncSpreadMs(ds),0);});
test('sync quality',()=>assert.equal(L.syncQuality(5),'excellent'));
test('sync quality bad',()=>assert.equal(L.syncQuality(200),'out of sync'));
test('estimate from measurement',()=>assert.equal(L.estimateFromMeasurement(240,40),200));
test('buffer profiles',()=>assert.ok(L.bufferProfile('stable').elasticMs>L.bufferProfile('latency').elasticMs));
test('buffer profile fallback',()=>assert.equal(L.bufferProfile('nope').label,L.bufferProfile('balanced').label));

test('preset roundtrip',()=>{const p=P.makePreset('Movie',[dev('a',{enabled:true,volume:0.5})]);assert.equal(P.parsePreset(P.serializePreset(p)).name,'Movie');});
test('preset apply disables others',()=>{const p=P.makePreset('X',[dev('a',{enabled:true})]);const out=P.applyPreset(p,[dev('a'),dev('b',{enabled:true})]);assert.equal(out[1].enabled,false);});
test('builtin scenes',()=>assert.equal(P.builtinScenes().length,4));
test('preset slug',()=>assert.equal(P.slug('Movie Night!'),'movie-night'));
test('preset invalid',()=>assert.throws(()=>P.parsePreset('{"x":1}')));

const pactl=`Sink #1\n\tName: bluez_output.AA_BB.1\n\tDescription: Galaxy Buds\n\tState: RUNNING\n\tSample Specification: s16le 2ch 48000Hz\n\tMute: no\n\tVolume: front-left: 52428 /  80% / -5.81 dB\nSink #2\n\tName: alsa_output.pci.analog-stereo\n\tDescription: Built-in Audio\n\tState: IDLE\n\tSample Specification: s32le 2ch 44100Hz\n\tMute: yes\n`;
test('parse pactl sinks',()=>{const d=B.parsePactlSinks(pactl);assert.equal(d.length,2);assert.equal(d[0].kind,'bluetooth');assert.equal(d[0].volume,0.8);});
test('parse pactl muted',()=>assert.equal(B.parsePactlSinks(pactl)[1].muted,true));
test('linux combine command',()=>{const c=B.linuxCombineCommand([dev('a',{enabled:true}),dev('b',{enabled:true})]);assert.ok(c.join(' ').includes('slaves=a,b'));assert.ok(c.includes('latency_compensate=true'));});
test('linux combine needs two',()=>assert.equal(B.linuxCombineCommand([dev('a',{enabled:true})]),null));
test('linux volume command',()=>assert.deepEqual(B.linuxVolumeCommand(dev('a',{volume:0.5})),['pactl','set-sink-volume','a','50%']));
test('linux mute command',()=>assert.equal(B.linuxMuteCommand(dev('a',{muted:true}))[3],'1'));
test('linux move app',()=>assert.deepEqual(B.linuxMoveAppCommand(7,'echoaura_broadcast'),['pactl','move-sink-input','7','echoaura_broadcast']));
const inputs=`Sink Input #12\n\tSink: 1\n\tProperties:\n\t\tapplication.name = "Firefox"\n\t\tapplication.process.id = "1234"\n`;
test('parse sink inputs',()=>{const a=B.parsePactlSinkInputs(inputs);assert.equal(a[0].name,'Firefox');assert.equal(a[0].pid,1234);});
test('windows helper args',()=>assert.equal(B.windowsHelperArgs('list-devices')[0],'list-devices'));
test('windows helper rejects',()=>assert.throws(()=>B.windowsHelperArgs('rm')));
test('parse windows devices',()=>assert.equal(B.parseWindowsDevices('{"devices":[{"id":"x","name":"AirPods"}]}')[0].kind,'bluetooth'));
test('capabilities windows',()=>assert.equal(B.platformCapabilities('win32').broadcast,true));
test('capabilities linux',()=>assert.equal(B.platformCapabilities('linux').perApp,true));
test('capabilities mac honest',()=>assert.equal(B.platformCapabilities('darwin').broadcast,'aggregate-device'));

test('engine start requires device',()=>{const e=new BroadcastEngine();e.setDevices([dev('a')]);assert.throws(()=>e.start());});
test('engine broadcast frame to all',()=>{const e=new BroadcastEngine();e.setDevices([dev('a',{enabled:true}),dev('b',{enabled:true})]);e.start();assert.equal(Object.keys(e.processFrame('global',new Float32Array([0.5]))).length,2);});
test('engine per-app frame only routed',()=>{const e=new BroadcastEngine();e.setApps([{id:'app:vlc',name:'VLC'}]);e.setDevices([dev('a',{enabled:true,source:'app:vlc'}),dev('b',{enabled:true})]);e.start();assert.deepEqual(Object.keys(e.processFrame('app:vlc',new Float32Array([0.5]))),['a']);});
test('engine volume applied',()=>{const e=new BroadcastEngine({masterVolume:1});e.setDevices([dev('a',{enabled:true,volume:0.5})]);e.start();assert.equal(e.processFrame('global',new Float32Array([1])).a[0],0.5);});
test('engine muted silent',()=>{const e=new BroadcastEngine();e.setDevices([dev('a',{enabled:true,muted:true})]);e.start();assert.equal(e.processFrame('global',new Float32Array([1])).a[0],0);});
test('engine auto align status',()=>{const e=new BroadcastEngine();e.setDevices([dev('bt',{enabled:true,latencyMs:200}),dev('usb',{enabled:true,latencyMs:20})]);e.autoAlign();assert.equal(e.status().syncSpreadMs,0);});
test('engine update device',()=>{const e=new BroadcastEngine();e.setDevices([dev('a')]);assert.equal(e.updateDevice('a',{volume:0.3}).volume,0.3);});
test('engine stop',()=>{const e=new BroadcastEngine();e.setDevices([dev('a',{enabled:true})]);e.start();assert.equal(e.stop().running,false);});
test('engine reconnect event',()=>{const e=new BroadcastEngine();e.setDevices([dev('a',{enabled:true})]);e.start();let seen=0;e.on('device-reconnected',()=>seen++);e.setDevices([dev('a',{enabled:true}),dev('b',{enabled:true})]);assert.equal(seen,1);});
test('settings merge defaults',()=>assert.equal(S.mergeSettings({theme:'dark'}).bufferProfile,'balanced'));
test('store remember recall',()=>{const fs=require('fs'),os=require('os'),path=require('path');const f=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'ea-')),'s.json');const st=new S.JsonStore(f);st.rememberDevice(dev('a',{enabled:true,volume:0.4}));assert.equal(new S.JsonStore(f).recallDevice(dev('a')).volume,0.4);});

const WH=require('../src/core/windows-helper');
const {EventEmitter}=require('node:events');
test('windows start command only enabled connected',()=>{
  const cmd=WH.buildStartCommand([dev('a',{enabled:true,volume:0.5,delayMs:30}),dev('b'),dev('c',{enabled:true,connected:false})]);
  assert.deepEqual(cmd,{cmd:'start',devices:[{id:'a',volume:0.5,muted:false,delayMs:30}]});
});
test('windows start command requires a device',()=>assert.throws(()=>WH.buildStartCommand([dev('a')]),/enable at least one/));
test('windows volume and delay commands',()=>{
  assert.deepEqual(WH.buildVolumeCommand(dev('a',{volume:0.3,muted:true})),{cmd:'set-volume',id:'a',volume:0.3,muted:true});
  assert.deepEqual(WH.buildDelayCommand(dev('a',{delayMs:120})),{cmd:'set-delay',id:'a',delayMs:120});
});
test('parse helper event',()=>{
  assert.equal(WH.parseHelperEvent('{"event":"started","devices":["a"]}').event,'started');
  assert.equal(WH.parseHelperEvent('not json'),null);
  assert.equal(WH.parseHelperEvent('{"nope":1}'),null);
});
function fakeHelper(replyLines){
  return (cmd,args)=>{
    assert.deepEqual(args,['serve']);
    const child=new EventEmitter();
    child.stdout=new EventEmitter(); child.stdout.setEncoding=()=>{};
    child.stderr=new EventEmitter(); child.stderr.setEncoding=()=>{};
    child.stdin={write(line){ child.sent=(child.sent||[])+line;
      for(const r of replyLines) setImmediate(()=>child.stdout.emit('data',r+'\n')); }};
    child.kill=()=>{};
    return child;
  };
}
test('helper client start resolves on started event',async()=>{
  const client=new WH.WindowsHelperClient('helper.exe',fakeHelper(['{"event":"ready"}','{"event":"started","devices":["a"],"skippedDefault":1}']));
  const event=await client.start([dev('a',{enabled:true})]);
  assert.deepEqual(event.devices,['a']);
  assert.match(client.child.sent,/"cmd":"start"/);
});
test('helper client surfaces real helper errors',async()=>{
  const client=new WH.WindowsHelperClient('helper.exe',fakeHelper(['{"event":"error","message":"only the Windows default output was enabled"}']));
  await assert.rejects(()=>client.start([dev('a',{enabled:true})]),/default output/);
});

test('endpoint grouping: stereo and hands-free are one physical earbud',()=>{
  assert.equal(D.endpointInfo('Headphones (Galaxy Buds Stereo)').groupKey,'galaxy buds');
  assert.equal(D.endpointInfo('Headset (Galaxy Buds Hands-Free AG Audio)').groupKey,'galaxy buds');
  assert.equal(D.endpointInfo('Headphones (Galaxy Buds Stereo)').endpointRole,'stereo');
  assert.equal(D.endpointInfo('Headset (Galaxy Buds Hands-Free AG Audio)').endpointRole,'hands-free');
});
test('endpoint grouping: virtual cable detected',()=>{
  assert.equal(D.endpointInfo('CABLE Input (VB-Audio Virtual Cable)').isVirtual,true);
  assert.equal(D.endpointInfo('Speakers (Realtek(R) Audio)').isVirtual,false);
});
const budsStereo={id:'st',name:'Headphones (Buds Stereo)',enabled:true};
const budsHandsFree={id:'hf',name:'Headset (Buds Hands-Free AG Audio)',enabled:true};
test('plan: earbud is Windows default, no second copy to sibling endpoint',()=>{
  const plan=WH.planWindowsBroadcast([{...budsStereo,isDefault:true},budsHandsFree,
    {id:'spk',name:'Speakers (Realtek Audio)',enabled:true}]);
  assert.deepEqual(plan.targets.map(d=>d.id),['spk']);
  assert.deepEqual(plan.direct.map(d=>d.id),['st']);
  assert.ok(plan.skipped.some(x=>x.reason==='merged-sibling-endpoint'));
  assert.equal(plan.audibleCapture,false);
});
test('plan: single earbud default only is direct, zero render targets',()=>{
  const plan=WH.planWindowsBroadcast([{...budsStereo,isDefault:true},budsHandsFree]);
  assert.equal(plan.targets.length,0);
  assert.equal(plan.direct.length,1);
});
test('plan: speakers default, earbud gets exactly one stream (stereo)',()=>{
  const plan=WH.planWindowsBroadcast([
    {id:'spk',name:'Speakers (Realtek Audio)',enabled:false,isDefault:true},
    budsHandsFree,budsStereo]);
  assert.deepEqual(plan.targets.map(d=>d.id),['st']);
  assert.equal(plan.audibleCapture,true);
});
test('plan: virtual cable default captures inaudibly, all devices one copy',()=>{
  const plan=WH.planWindowsBroadcast([
    {id:'cable',name:'CABLE Input (VB-Audio Virtual Cable)',enabled:true,isDefault:true},
    budsStereo,budsHandsFree,{id:'spk',name:'Speakers (Realtek Audio)',enabled:true}]);
  assert.equal(plan.virtualCapture,true);
  assert.deepEqual(plan.targets.map(d=>d.id).sort(),['spk','st']);
  assert.equal(plan.direct.length,0);
});
test('plan: duplicate endpoint id opened once',()=>{
  const plan=WH.planWindowsBroadcast([budsStereo,{...budsStereo}]);
  assert.equal(plan.targets.length,1);
  assert.ok(plan.skipped.some(x=>x.reason==='duplicate-endpoint'));
});
test('plan: virtual endpoint is never a render target',()=>{
  const plan=WH.planWindowsBroadcast([
    {id:'cable',name:'CABLE Input (VB-Audio Virtual Cable)',enabled:true},budsStereo]);
  assert.deepEqual(plan.targets.map(d=>d.id),['st']);
});
test('start command excludes direct default group',()=>{
  const cmd=WH.buildStartCommand([{...budsStereo,isDefault:true},budsHandsFree,
    {id:'spk',name:'Speakers (Realtek Audio)',enabled:true,volume:0.5}]);
  assert.deepEqual(cmd.devices.map(d=>d.id),['spk']);
});
