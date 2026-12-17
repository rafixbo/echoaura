const http=require('http'),fs=require('fs'),path=require('path');
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.json':'application/json','.png':'image/png'};
http.createServer((req,res)=>{let p=req.url==='/'?'index.html':req.url.slice(1);const f=path.join(__dirname,'..','demo',p);
 if(!fs.existsSync(f)){res.writeHead(404);return res.end('not found');}
 res.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);}).listen(4173,()=>console.log('demo http://localhost:4173'));
