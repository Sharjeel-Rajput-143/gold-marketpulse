import './style.css';
import SoundGate from './sound-gate';
export const viewport={width:'device-width',initialScale:1,viewportFit:'cover' as const,themeColor:[{media:'(prefers-color-scheme: dark)',color:'#0a101b'},{media:'(prefers-color-scheme: light)',color:'#f3f6fb'}]};
export const metadata={title:'Blue Shark Market Pulse | Market intelligence',description:'BTC and gold news monitoring',applicationName:'Blue Shark Market Pulse',manifest:'/manifest.webmanifest',icons:{icon:'/brand-icon/64',apple:'/brand-icon/180'},appleWebApp:{capable:true,title:'Blue Shark',statusBarStyle:'default'}};
// Runs before first paint so the saved (or system) theme is applied with no flash. Static string, no user input.
const THEME_SCRIPT="(function(){var d=document.documentElement;try{var t=localStorage.getItem('mp-theme');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';d.dataset.theme=t;}catch(e){d.dataset.theme='dark';}})();";
export default function Layout({children}:{children:React.ReactNode}){
 return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:THEME_SCRIPT}}/></head><body>{children}<SoundGate/></body></html>;
}
