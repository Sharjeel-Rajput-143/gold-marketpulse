import Link from 'next/link';
export default function Brand({href='/',className='',onClick}:{href?:string;className?:string;onClick?:()=>void}){
 return <Link href={href} className={'bs-brand '+className} aria-label="BlueShark MarketPulse" onClick={onClick}><img src="/blueshark-mark.svg" width="40" height="40" alt=""/><span className="bs-wordmark"><strong>BlueShark</strong><small>MARKETPULSE</small></span></Link>;
}
