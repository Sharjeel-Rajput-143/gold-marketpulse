type Kind='lines'|'news'|'table'|'chart'|'metrics'|'outlook'|'orderflow'|'strategies'|'code';
const widths=['78%','94%','62%','86%','44%','72%'];
const block=(width:string,height?:number)=> <span className="skeleton" style={{width,height}}/>;
function Lines({count=3}:{count?:number}){return <div className="mp-sk-lines">{Array.from({length:count},(_,i)=><div key={i}>{block(widths[i%widths.length])}</div>)}</div>;}
function Chart(){return <div className="mp-sk-chart"><div className="mp-sk-chart-head">{block('28%',22)}{block('18%',12)}</div><div className="mp-sk-chart-body">{block('100%')}</div><div className="mp-sk-chart-head">{block('14%',10)}{block('14%',10)}{block('14%',10)}</div></div>;}
function Metrics({count=4}:{count?:number}){return <div className="mp-sk-metrics">{Array.from({length:count},(_,i)=><div className="mp-sk-metric" key={i}>{block('54%',10)}{block('72%',26)}{block('85%',10)}</div>)}</div>;}
function Table({count=5}:{count?:number}){return <div className="mp-sk-table">{Array.from({length:count},(_,i)=><div className="mp-sk-row" key={i}>{block('80%',13)}{block('92%',13)}{block('58%',13)}{block('74%',13)}</div>)}</div>;}
export default function LoadingSkeleton({kind='lines',count=3,label='Loading data'}:{kind?:Kind;count?:number;label?:string}){
 return <div className={'mp-skeleton mp-sk-'+kind} role="status" aria-busy="true" aria-label={label}><div aria-hidden="true" className="mp-sk-content">
 {kind==='lines'||kind==='code'?<Lines count={kind==='code'?10:count}/>:kind==='news'?Array.from({length:count},(_,i)=><div className="mp-sk-story" key={i}>{block('28%',10)}{block('88%',18)}{block('61%',15)}<div className="mp-sk-chart-head">{block('21%',18)}{block('24%',18)}</div></div>):kind==='table'?<Table count={count}/>:kind==='chart'?<Chart/>:kind==='metrics'?<Metrics count={count}/>:<><Metrics count={kind==='strategies'?8:4}/><div className="mp-sk-panels"><div className="mp-sk-panel"><Chart/></div><div className="mp-sk-panel"><Table count={4}/></div></div></>}
 </div></div>;
}
