import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

// Provider-owned definitions/receipts; pg-boss owns all occurrence and retry state.
// Versioned contracts, transaction boundary and remaining capability gaps: ./README.md.
export class UnsupportedScheduleExpressionError extends Error {}

/** Approved initial capability boundary: pg-boss has no cron jitter equivalent.
 * Eve calls this before preparing a create/update, including inactive definitions.
 */
export function validateScheduleExpression(expression) {
  if(expression.type==='cron'&&expression.jitter!==undefined)
    throw new UnsupportedScheduleExpressionError('Cron jitter is not supported by this PostgreSQL schedule provider. Omit jitter to create or update an ordinary schedule.');
}

const scope = context => [context.target.key, context.collection, context.namespace];
const automaticKey = id => 'automatic/' + id;
const project = row => ({name:row.name,scheduleId:row.id,expression:row.expression,state:row.state,
  createdAt:row.created_at.getTime(),updatedAt:row.updated_at.getTime()});
const envelope = (row, mode) => ({application:row.application,collection:row.collection,namespace:row.namespace,
  scheduleId:row.id,record:{name:row.name,expression:row.expression},payload:row.payload,mode});

/** Original one-shot due time is immutable native-job metadata outside the opaque Eve payload.
 * Native retries change startAfter, so it is not a stable occurrence timestamp. Recurrence/manual
 * paths retain Eve's documented queue-creation fallback when no intended instant is supplied.
 * See README for the pinned Eve fallback and pg-boss retry-copy implementation.
 */
export function scheduleDelivery(job) {
  const {application,collection,namespace,payload,record,scheduleId}=job.data;
  return {application,collection,namespace,payload,occurrence:{scheduleId,name:record.name,
    executionId:job.id,scheduledAt:job.data.scheduledAt??job.createdOn.toISOString()}};
}

/**
 * Connect an already-started pg-boss and a pg Pool to Eve's public provider contract.
 * The caller owns both clients and their shutdown. initialize() provisions provider metadata;
 * queue creation remains the caller's native lifecycle operation. No worker/timer is created here.
 */
export function pgBossScheduleProvider({boss,pool,queue}) {
  const read = async (client,context,name,lock=false) => {
    const {rows}=await client.query(`SELECT * FROM jobber_schedule.schedule_definitions
      WHERE application=$1 AND collection=$2 AND namespace=$3 AND name=$4${lock?' FOR UPDATE':''}`,[...scope(context),name]);
    return rows[0]??null;
  };
  const requireDefinition = async(client,context,name) => {
    const row=await read(client,context,name,true);
    if(!row)throw new Error(`Schedule ${JSON.stringify(name)} was not found.`);
    return row;
  };
  // One checked-out client owns BEGIN, provider rows, native {db} operations and COMMIT.
  // ON CONFLICT arbitrates concurrent receipt ownership; a separate public call is new intent.
  async function transaction(operation) {
    const client=await pool.connect();
    let failure;
    try {
      await client.query('BEGIN');
      const outcome=await operation(client);
      await client.query('COMMIT');
      return outcome;
    }catch(error){
      failure=error;
      try{await client.query('ROLLBACK');}catch(rollbackError){throw new AggregateError([error,rollbackError],'Schedule operation failed and rollback also failed.');}
      throw error;
    }finally{client.release(failure);}
  }
  async function mutate(context,kind,operation) {
    return transaction(async client=>{
      const keys=[...scope(context),context.operationId];
      const claim=await client.query(`INSERT INTO jobber_schedule.schedule_operations
        (application,collection,namespace,operation_id,kind) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT DO NOTHING RETURNING operation_id`,[...keys,kind]);
      let outcome;
      if(claim.rows.length===0){
        const {rows}=await client.query(`SELECT kind,result FROM jobber_schedule.schedule_operations
          WHERE application=$1 AND collection=$2 AND namespace=$3 AND operation_id=$4`,keys);
        if(rows.length!==1||rows[0].result===null)throw new Error('Management receipt has no committed result.');
        if(rows[0].kind!==kind)throw new Error('Management operation ID was reused for a different control.');
        outcome=rows[0].result;
      }else{
        const db={executeSql:(text,values)=>client.query(text,values)};
        outcome=await operation(client,db);
        await client.query(`UPDATE jobber_schedule.schedule_operations SET result=$5::jsonb
          WHERE application=$1 AND collection=$2 AND namespace=$3 AND operation_id=$4`,[...keys,JSON.stringify(outcome)]);
      }
      return outcome;
    });
  }

  // Only an authenticated startup ownership read supplies legacyTask. The
  // old app is stopped. Keep the original transport key for already admitted
  // jobs and native recurrences. See DAILY-WAKE-UP.md for the upgrade boundary.
  async function shareExistingTasks(context,legacyTask){
    await transaction(async client=>{
      const keys=scope(context);
      const {rows:other}=await client.query(`SELECT namespace FROM jobber_schedule.schedule_defaults
        WHERE application=$1 AND collection=$2 AND namespace<>$3 AND purpose='daily-wake-up'`,keys);
      if(other.length)throw new Error('Another schedule namespace owns a heartbeat. Verify the original installation before initializing.');
      const {rows}=await client.query(`SELECT id,payload->'eve' AS identity,
          payload#>'{envelope,principal}' AS principal,payload#>>'{envelope,scope}' AS scope
        FROM jobber_schedule.schedule_definitions WHERE application=$1 AND collection=$2
          AND namespace<>$3 FOR UPDATE`,keys);
      const moved=[];
      for(const row of rows){
        if(!legacyTask(row.principal,row.scope))continue;
        if(row.identity?.application!==keys[0]||row.identity.collection!==keys[1]||row.identity.version!==3)
          throw new Error('Cannot verify the application and collection for an earlier schedule. Check the original installation.');
        moved.push(row.id);
      }
      if(moved.length)await client.query(`UPDATE jobber_schedule.schedule_definitions
        SET previous_namespace=namespace,namespace=$3
        WHERE application=$1 AND collection=$2 AND namespace<>$3 AND id=ANY($4::uuid[])`,[...keys,moved]);
    });
  }

  // A queued job is immutable. Only the self-control handle follows the
  // definition to its new namespace, never a task with a similar label.
  async function resolveAssignment(job){
    const raw=scheduleDelivery(job);
    const {rows:[row]}=await pool.query(`SELECT state,namespace FROM jobber_schedule.schedule_definitions
      WHERE id=$1 AND application=$2 AND collection=$3 AND name=$4
        AND (namespace=$5 OR previous_namespace=$5)`,[raw.occurrence.scheduleId,raw.application,raw.collection,raw.occurrence.name,raw.namespace]);
    return {input:row?{...raw,namespace:row.namespace}:raw,eligible:Boolean(row&&(job.data.mode==='manual'||row.state==='active'))};
  }
  async function schedule(row,db){
    await boss.schedule(queue,row.expression.cron,envelope(row,'automatic'),{
      db,key:row.id,singletonKey:automaticKey(row.id),tz:row.expression.timezone,missed:'once'});
  }
  async function singleInstant(client,row){
    // Eve's unzoned local minute needs an explicit IANA-zone conversion, not a JS local date.
    const {rows:[{instant}]}=await client.query('SELECT $1::timestamp AT TIME ZONE $2 AS instant',
      [row.expression.at,row.expression.timezone??'UTC']);
    return instant;
  }
  async function createSingle(client,row,db,resuming=false){
    const instant=await singleInstant(client,row);
    // Recovery has a new native retention window, like resume; intended time remains original.
    const startAfter=resuming?(await client.query('SELECT GREATEST($1::timestamptz,now()) AS instant',[instant])).rows[0].instant:instant;
    const jobId=await boss.send(queue,{...envelope(row,'automatic'),scheduledAt:instant.toISOString()},
      {db,startAfter,singletonKey:automaticKey(row.id)});
    if(jobId===null)throw new Error('Native queue did not accept the automatic one-shot occurrence.');
    await client.query('UPDATE jobber_schedule.schedule_definitions SET automatic_job_id=$2,due_at=$3 WHERE id=$1',[row.id,jobId,instant]);
    if(row.state==='inactive')await boss.cancel(queue,jobId,{db});
    return jobId;
  }
  async function updateSingle(client,row,db){
    // Native cancel locks unfinished work before inspecting its attempt metadata. A read before
    // cancel/update could race a claim/failure and overwrite a newly queued retry. See README.
    await boss.cancel(queue,row.automatic_job_id,{db});
    const [job]=await boss.findJobs(queue,{id:row.automatic_job_id,db});
    if(!job)return createSingle(client,row,db,true);
    if(job.state!=='cancelled')throw new Error(`The automatic one-shot occurrence could not be edited: native cancellation left it in ${job.state} state.`);
    // Attempted occurrences retain their original envelope/time; changed work is a new native ID.
    // Cancellation cannot undo an already-in-progress callback or session.
    if(job.startedOn!==null)return createSingle(client,row,db,true);
    const resumed=await boss.resume(queue,row.automatic_job_id,{db});
    if(resumed.affected!==1)throw new Error('The unattempted one-shot occurrence could not be resumed for editing.');
    const instant=await singleInstant(client,row);
    const edited=await boss.update(queue,{...envelope(row,'automatic'),scheduledAt:instant.toISOString()},
      {db,id:row.automatic_job_id,startAfter:instant});
    if(edited.updated!==1)throw new Error('The unattempted one-shot occurrence could not be updated.');
    if(row.state==='inactive')await boss.cancel(queue,row.automatic_job_id,{db});
    await client.query('UPDATE jobber_schedule.schedule_definitions SET due_at=$2 WHERE id=$1',[row.id,instant]);
  }
  async function cancelAutomatic(row,db){
    await boss.unschedule(queue,row.id,{db});
    // The exclusive automatic key permits at most one unfinished job. Native cancel can also
    // cancel a job claimed between lookup and cancellation; it cannot undo callback effects.
    const pending=await boss.findJobs(queue,{key:automaticKey(row.id),queued:true,db});
    return pending.length?await boss.cancel(queue,pending.map(job=>job.id),{db}):null;
  }
  async function setState(context,name,state){
    const outcome=await mutate(context,state,async(client,db)=>{
      const current=await requireDefinition(client,context,name);
      const {rows:[row]}=await client.query(`UPDATE jobber_schedule.schedule_definitions
        SET state=$2,updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,[current.id,state]);
      const cancellation=state==='inactive'?await cancelAutomatic(row,db):null;
      let resumption=null;
      if(state==='active'){
        if(row.expression.type==='cron')await schedule(row,db);
        else if(current.state!=='active'){
          resumption=await boss.resume(queue,row.automatic_job_id,{db});
          if(resumption.affected===0){
            const [existing]=await boss.findJobs(queue,{id:row.automatic_job_id,db});
            if(!existing)resumption.replacementJobId=await createSingle(client,row,db,true);
            else resumption.existingState=existing.state;
          }
        }
      }
      return {value:project(row),cancellation,resumption};
    });
    return outcome.value;
  }
  async function createDefinition(client,db,context,input){
    const {rows:[row]}=await client.query(`INSERT INTO jobber_schedule.schedule_definitions
      (id,application,collection,namespace,name,expression,payload,state)
      VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,'active') RETURNING *`,
      [randomUUID(),...scope(context),input.name,JSON.stringify(input.expression),JSON.stringify(input.payload)]);
    if(row.expression.type==='cron')await schedule(row,db);
    else await createSingle(client,row,db);
    return {value:project(row)};
  }
  const provider={
    kind:'pg-boss',
    validateExpression:validateScheduleExpression,
    async create(context,input){
      validateScheduleExpression(input.expression);
      const outcome=await mutate(context,'create',(client,db)=>createDefinition(client,db,context,input));
      return outcome.value;
    },
    async get(context,name){const row=await read(pool,context,name);return row?project(row):null;},
    async list(context,query){
      // Eve specifies 1..100 and its reference provider defaults to 20. The extra indexed row
      // determines whether another page exists; payloads never cross the public read boundary.
      const limit=query.limit??20;
      if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error('Eve schedule list limit must be an integer from 1 through 100.');
      const {rows}=await pool.query(`SELECT id,name,expression,state,created_at,updated_at
        FROM jobber_schedule.schedule_definitions WHERE application=$1 AND collection=$2 AND namespace=$3
        AND ($4::text IS NULL OR name>$4) ORDER BY name LIMIT $5`,[...scope(context),query.cursor??null,limit+1]);
      return {data:rows.slice(0,limit).map(project),cursor:rows.length>limit?rows[limit-1].name:null};
    },
    disable:(context,name)=>setState(context,name,'inactive'),
    enable:(context,name)=>setState(context,name,'active'),
    async invoke(context,name){
      await mutate(context,'invoke',async(client,db)=>{
        const row=await requireDefinition(client,context,name);
        const jobId=await boss.send(queue,envelope(row,'manual'),{db,singletonKey:'manual/'+row.id+'/'+context.operationId});
        if(jobId===null)throw new Error('Native queue did not accept the manual occurrence.');
        return {value:null,jobId};
      });
    },
    async update(context,name,patch){
      if(patch.expression!==undefined)validateScheduleExpression(patch.expression);
      const outcome=await mutate(context,'update',async(client,db)=>{
        const current=await requireDefinition(client,context,name);
        const {rows:[row]}=await client.query(`UPDATE jobber_schedule.schedule_definitions
          SET expression=$2::jsonb,payload=$3::jsonb,updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,
          [current.id,JSON.stringify(patch.expression===undefined?current.expression:patch.expression),
            JSON.stringify(patch.payload===undefined?current.payload:patch.payload)]);
        if(current.expression.type===row.expression.type){
          if(row.expression.type==='single')await updateSingle(client,row,db);
          else if(row.state==='active')await schedule(row,db);
        }else{
          await cancelAutomatic(current,db);
          if(row.expression.type==='single')await createSingle(client,row,db);
          else{
            await client.query('UPDATE jobber_schedule.schedule_definitions SET automatic_job_id=NULL,due_at=NULL WHERE id=$1',[row.id]);
            if(row.state==='active')await schedule(row,db);
          }
        }
        return {value:project(row)};
      });
      return outcome.value;
    },
    async delete(context,name){
      const outcome=await mutate(context,'delete',async(client,db)=>{
        const row=await read(client,context,name,true);
        if(!row)return {value:false};
        const cancellation=await cancelAutomatic(row,db);
        await client.query('DELETE FROM jobber_schedule.schedule_definitions WHERE id=$1',[row.id]);
        // A scoped miss is ambiguous. Record evidence only for the exact default
        // alongside its successful deletion, in this same provider transaction.
        await client.query(`UPDATE jobber_schedule.schedule_defaults SET removed_at=clock_timestamp()
          WHERE application=$1 AND collection=$2 AND namespace=$3 AND purpose='daily-wake-up'
          AND creation->>'scheduleId'=$4 AND creation->>'name'=$5`,[...scope(context),row.id,row.name]);
        return {value:true,cancellation};
      });
      return outcome.value;
    },
  };
  return {
    provider,
    // This application-owned alias is separate from Eve's retry operation IDs.
    // Keep its original identity after deletion; initialization must not resurrect
    // a deliberately removed default. The caller reads current state through Eve.
    async readDailyWakeUpOwnership(context,legacyTask){
      if(legacyTask)await shareExistingTasks(context,legacyTask);
      const {rows}=await pool.query(`SELECT creation,removed_at FROM jobber_schedule.schedule_defaults
        WHERE application=$1 AND collection=$2 AND namespace=$3 AND purpose=$4`,[...scope(context),'daily-wake-up']);
      if(rows.length===0)return null;
      if(rows[0].creation===null)throw new Error('Wake-up ownership has no committed creation.');
      return {...rows[0].creation,removedAt:rows[0].removed_at};
    },
    async taskPayload(id){
      const {rows}=await pool.query('SELECT payload FROM jobber_schedule.schedule_definitions WHERE id=$1',[id]);
      return rows[0]?.payload.envelope.payload ?? null;
    },
    async initializeDailyWakeUp(context,input){
      const keys=[...scope(context),'daily-wake-up'];
      const readDefault=async client=>{
        const {rows}=await client.query(`SELECT creation FROM jobber_schedule.schedule_defaults
          WHERE application=$1 AND collection=$2 AND namespace=$3 AND purpose=$4`,keys);
        if(rows.length===0)return null;
        if(rows[0].creation===null)throw new Error('Wake-up ownership has no committed creation.');
        return rows[0].creation;
      };
      const existing=await readDefault(pool);
      if(existing!==null)return existing;
      validateScheduleExpression(input.expression);
      const outcome=await mutate(context,'create',async(client,db)=>{
        const claim=await client.query(`INSERT INTO jobber_schedule.schedule_defaults
          (application,collection,namespace,purpose) VALUES ($1,$2,$3,$4)
          ON CONFLICT DO NOTHING RETURNING purpose`,keys);
        if(claim.rows.length===0)return {value:await readDefault(client)};
        const created=await createDefinition(client,db,context,input);
        await client.query(`UPDATE jobber_schedule.schedule_defaults SET creation=$5::jsonb
          WHERE application=$1 AND collection=$2 AND namespace=$3 AND purpose=$4`,[...keys,JSON.stringify(created.value)]);
        return created;
      });
      return outcome.value;
    },
    async initialize(){
      await pool.query(`CREATE SCHEMA IF NOT EXISTS jobber_schedule;
        CREATE TABLE IF NOT EXISTS jobber_schedule.schedule_definitions (
          id uuid PRIMARY KEY, application text NOT NULL, collection text NOT NULL, namespace text NOT NULL,
          name text NOT NULL, expression jsonb NOT NULL, payload jsonb NOT NULL, state text NOT NULL,
          automatic_job_id uuid, due_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          UNIQUE(application,collection,namespace,name));
        CREATE TABLE IF NOT EXISTS jobber_schedule.schedule_operations (
          application text NOT NULL, collection text NOT NULL, namespace text NOT NULL, operation_id text NOT NULL,
          kind text NOT NULL, result jsonb, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          PRIMARY KEY(application,collection,namespace,operation_id));
        CREATE TABLE IF NOT EXISTS jobber_schedule.schedule_defaults (
          application text NOT NULL, collection text NOT NULL, namespace text NOT NULL,
          purpose text NOT NULL, creation jsonb,
          PRIMARY KEY(application,collection,namespace,purpose));
        ALTER TABLE jobber_schedule.schedule_definitions ADD COLUMN IF NOT EXISTS previous_namespace text;
        ALTER TABLE jobber_schedule.schedule_defaults ADD COLUMN IF NOT EXISTS removed_at timestamptz;`);
    },
    async savedJob(id){const rows=await boss.findJobs(queue,{id});return rows[0]??null;},
    async delivery(job){return (await resolveAssignment(job)).input;},
    async verifyDelivery(input){
      const job=await this.savedJob(input.occurrence.executionId);
      if(!job||job.state!=='active')return false;
      const current=await resolveAssignment(job);
      return current.eligible&&isDeepStrictEqual(current.input,input);
    },
  };
}
