/**
 * Runs once when the Next.js server starts. Starts the NQ autopilot (only when NQ_AUTOSTART is set) and the Gold PAPER scalper worker
 * (which does nothing until a paper session is started, and can never place an order).
 * Needs a long-running server process (next start / a VPS / launchd), not serverless functions.
 */
export async function register(){
 if(process.env.NEXT_RUNTIME!=='nodejs')return;
 const {startAutopilot}=await import('./lib/nq-live');
 startAutopilot();
 const {startScalperWorker}=await import('./lib/gold/worker');
 startScalperWorker();
}
