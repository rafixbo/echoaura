const fs=require('fs'),path=require('path');
fs.rmSync('demo',{recursive:true,force:true});fs.mkdirSync('demo',{recursive:true});
for(const f of ['index.html','styles.css','app.js','icon.svg','manifest.json','social-preview.png'])fs.copyFileSync(path.join('src/renderer',f),path.join('demo',f));
console.log('build: demo bundle written to demo/');
