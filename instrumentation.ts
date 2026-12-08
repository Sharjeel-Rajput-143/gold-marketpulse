/**
 * Runs once when the Next.js server starts. Starts the NQ autopilot only when NQ_AUTOSTART is set; otherwise nothing happens.
 * Needs a long-running server process (next start / a VPS / launchd), not serverless functions.
 */
export async function register(){
 if(process.env.NEXT_RUNTIME!=='nodejs')return;
 const {startAutopilot}=await import('./lib/nq-live');
 startAutopilot();
}
