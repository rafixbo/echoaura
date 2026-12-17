const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
let files=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory()&&e.name!=='node_modules')walk(p);else if(p.endsWith('.js'))files.push(p);}})('.');
let bad=0;for(const f of files){try{execFileSync(process.execPath,['--check',f],{stdio:'pipe'});}catch(e){bad++;console.error(f,e.stderr.toString());}
 const t=fs.readFileSync(f,'utf8'); if(/\bTODO\b|console\.log\(/.test(t)&&!f.split(/[\\/]/).includes('scripts')){bad++;console.error('lint:',f);}}
console.log(`lint: ${files.length} files checked, ${bad} problems`);process.exit(bad?1:0);
