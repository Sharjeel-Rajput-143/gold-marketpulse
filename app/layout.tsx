import './style.css';
import './responsive.css';
import SoundGate from './sound-gate';
import SharkMascot from './shark-mascot';
export const viewport={width:'device-width',initialScale:1,viewportFit:'cover' as const,themeColor:[{media:'(prefers-color-scheme: dark)',color:'#061321'},{media:'(prefers-color-scheme: light)',color:'#f0f7fc'}]};
export const metadata={title:'BlueShark MarketPulse | Market intelligence',description:'Live gold and Bitcoin research, charts, strategies and economic intelligence.'};
// Runs before first paint so the saved (or system) theme is applied with no flash. Static string, no user input.
const THEME_SCRIPT="(function(){var d=document.documentElement;try{var t=localStorage.getItem('mp-theme');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';d.dataset.theme=t;}catch(e){d.dataset.theme='dark';}})();";
export default function Layout({children}:{children:React.ReactNode}){
 return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:THEME_SCRIPT}}/></head><body>{children}<SoundGate/><SharkMascot/></body></html>;
}
