import {NextResponse,type NextRequest} from 'next/server';
import {membershipRequired,currentMember} from './lib/membership';
import {activeUntil} from './lib/membership-core';
export async function proxy(req:NextRequest){
 if(!membershipRequired())return NextResponse.next();
 try{
  const member=await currentMember(req);
  if(!member)return NextResponse.redirect(new URL('/join',req.url));
  if(!activeUntil(member.expires_at))return NextResponse.redirect(new URL('/account',req.url));
  const response=NextResponse.next();response.headers.set('Cache-Control','private, no-store');return response;
 }catch{return NextResponse.redirect(new URL('/account',req.url));}
}
export const config={matcher:['/','/markets/:path*','/news/:path*','/calendar/:path*','/alerts/:path*','/gold-outlook/:path*','/sessions/:path*','/strategies/:path*','/orderflow/:path*','/scripts/:path*']};
