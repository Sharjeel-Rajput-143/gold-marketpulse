import type {MetadataRoute} from 'next';
export default function manifest():MetadataRoute.Manifest{return {name:'Blue Shark Market Pulse',short_name:'Blue Shark',start_url:'/',scope:'/',display:'standalone',background_color:'#0a101b',theme_color:'#0a101b',icons:[{src:'/brand-icon/192',sizes:'192x192',type:'image/png'},{src:'/brand-icon/512',sizes:'512x512',type:'image/png'}]};}
