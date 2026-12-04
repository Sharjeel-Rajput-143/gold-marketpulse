import Link from 'next/link';
import ThemeToggle from '../theme-toggle';
import Brand from '../brand';
import {membershipRequired} from '../../lib/membership';
export const dynamic='force-dynamic';
const features=[['Live markets','Gold and Bitcoin charts with M1/M2 candle streams.'],['Strategy library','Rule-based scalping, trend, momentum and breakout setups.'],['Economic intelligence','Upcoming releases, headlines and conditional market impact.'],['Session analysis','Asian and New York ranges and market context.'],['Order flow','Public exchange depth and aggressive trade activity.'],['Measured performance','Recorded outcomes, coverage and unverified accuracy where samples are insufficient.']];
export default function Join(){
 const required=membershipRequired();
 return <main className="smp-public"><header className="smp-top"><Brand href="/join"/><div className="smp-actions"><ThemeToggle/><Link href="/account">Sign in</Link></div></header>
 <section className="smp-hero"><div><small className="smp-eyebrow">MARKET INTELLIGENCE TERMINAL</small><h1>Trade with context.<br/>Research with confidence.</h1><p>One platform for live charts, economic events and transparent, rule-based trading methodologies.</p><div className="smp-actions"><Link className="smp-primary" href="/account">Get Pro access</Link>{!required&&<Link href="/">Explore free preview ↗</Link>}</div><small>Research only · No guaranteed returns or verified accuracy claim.</small></div>
 <article className="smp-plan"><small>BLUESHARK PRO</small><div className="smp-price">$4.99 <span>/ 30 days</span></div><p>4.99 USDT per 30-day membership. Manual renewal, no automatic charge.</p><ul>{['Full market research dashboard','Live charts and strategy setups','News and session intelligence','Alerts and order flow','Ad-free experience'].map(x=><li key={x}>✓ {x}</li>)}</ul><Link className="smp-primary" href="/account">Create an account</Link><small>Binance Pay pending merchant activation · Bybit planned. Downloadable script licenses are separate.</small></article></section>
 <section><h2>Everything you need to research a setup</h2><div className="smp-featuregrid">{features.map(([title,detail])=><article key={title}><h3>{title}</h3><p>{detail}</p></article>)}</div></section>
 <section className="smp-methods"><h2>Global trading methodologies</h2><p>Explore independently implemented price action, moving average, RSI/MACD, VWAP and opening-range methods. Available strategies are labelled with their validation status. Not affiliated with or endorsed by any trader or broker.</p><p><Link href={required?'/account':'/'} className="text-link">Explore BlueShark's methodology library ↗</Link></p></section>
 <footer>Gold uses PAXG proxy candles, not broker quotes. Signals are experimental. <Link href="/membership-info">Membership information</Link></footer></main>;
}
