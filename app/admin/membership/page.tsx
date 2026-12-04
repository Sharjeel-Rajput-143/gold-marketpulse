'use client';
import {AdminShell,useLoad,type Call} from '../shell';
import LoadingSkeleton from '../../loading-skeleton';
type Data={configured:boolean;checkout:boolean;stats?:{users:number;active:number;paidOrders:number;grossUsdt:number}};
function Summary({call}:{call:Call}){
 const {data,error,load,busy}=useLoad<Data>(call,'/api/admin/membership');
 if(!data)return <article>{error?<p className="warning">{error}</p>:<LoadingSkeleton kind="metrics"/>}<button onClick={load}>Retry</button></article>;
 return <><article><h2>Membership operations</h2><p>{data.configured?'Database configured':'Database setup required'} · {data.checkout?'Merchant checkout configured':'Payments disabled'}</p><button disabled={busy} onClick={load}>Refresh</button></article>{data.stats&&<section className="statgrid">{[['Registered members',data.stats.users],['Active members',data.stats.active],['Confirmed orders',data.stats.paidOrders],['Gross USDT',data.stats.grossUsdt]].map(([label,n])=><article key={label}><small>{label}</small><h2>{n}</h2></article>)}</section>}<p>Confirmed gross payments, before refunds, fees and taxes. No simulated revenue.</p></>;
}
export default function AdminMembership(){return <AdminShell title="Membership" sub="Accounts and confirmed crypto payments" active="/admin/membership">{({call})=><Summary call={call}/>}</AdminShell>;}
