import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createEventPublisher } from './events.mjs';

/** Native SDK owns protocol/transport. This owner closes listener, streams and storage. */
export async function serveEvents({store,destination,event}) {
  const done=Promise.withResolvers();let publisher,handle;const errors=[];
  const stop=()=>done.resolve(),fail=error=>done.reject(error);
  process.stdin.once('end',stop);process.stdout.once('error',fail);
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try {
    publisher=await createEventPublisher({store,destination,event});
    publisher.server.server.onclose=stop;
    handle=serveStdio(()=>publisher.server,{legacy:'reject',onerror:fail});
    await Promise.race([done.promise,publisher.failure.then(error=>{throw error;})]);
  }catch(error){errors.push(error);}
  finally{
    if(handle)try{await handle.close();}catch(error){errors.push(error);}
    if(publisher)try{await publisher.close();}catch(error){errors.push(error);}
    try{await store.close();}catch(error){errors.push(error);}
    process.stdin.off('end',stop);process.stdout.off('error',fail);process.off('SIGINT',stop);process.off('SIGTERM',stop);
  }
  if(errors.length===1)throw errors[0];
  if(errors.length)throw new AggregateError(errors,'Events operation or cleanup failed.');
  event('notification.events_closed',{pid:process.pid});
}
