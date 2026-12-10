// Starts Next bound to this computer only. Set BIND_HOST (for example 0.0.0.0) to deliberately expose it to the network.
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';

const [command='start',...rest]=process.argv.slice(2);
const host=process.env.BIND_HOST||'127.0.0.1';
const next=createRequire(import.meta.url).resolve('next/dist/bin/next');
const child=spawn(process.execPath,[next,command,'-H',host,...rest],{stdio:'inherit'});
for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.on(signal,()=>child.kill(signal));
child.on('exit',(code,signal)=>process.exit(code??(signal?1:0)));
